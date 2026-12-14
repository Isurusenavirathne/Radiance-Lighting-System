"""
Copyright (c) 2026 Radiance Lighting System Project
Distributed under the terms of the MIT License.
Open-standard DMX512 and Art-Net lighting control platform.
"""
from __future__ import annotations
import copy, json, logging, math, os, threading, time
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import config
from backend.dmx_hal import EnttecOpenDMX, DMX_UNIVERSE_SIZE
from backend.patch_manager import PatchManager

logger = logging.getLogger("engine")

# Dual Merging Protocol Classification:
# HTP (Highest Takes Precedence): Enforced on all intensity/dimmer/blinder channels across overlapping cues.
# LTP (Latest Takes Precedence): Enforced on all attribute channels (pan, tilt, color, gobo, prism, macros).
HTP_TYPES = {"dimmer", "blinder"}
LTP_TYPES = {
    "pan", "tilt", "pan_fine", "tilt_fine",
    "color_wheel", "gobo", "prism", "prism_rot",
    "zoom", "focus", "macro", "speed", "reset", "lamp",
    "red", "green", "blue", "white", "amber", "uv"
}

STORAGE_DIR = Path(__file__).resolve().parent.parent / "storage"
PRESETS_PATH = STORAGE_DIR / "presets.json"
PALETTES_PATH = STORAGE_DIR / "palettes.json"
CUSTOM_FX_PATH = getattr(config, "CUSTOM_FX_PATH", STORAGE_DIR / "custom_fx.json")

# Deterministic Frame Clock: 33.0 Hz (30.3 ms tick)
ENGINE_HZ = float(getattr(config, "ENGINE_FPS", 33.0))

class CrossfadeTask:
    def __init__(self, fixture_id: str, channel_type: str, start_val: int, end_val: int, start_time: float, duration: float, curve: str = "sinusoidal"):
        self.fixture_id = fixture_id
        self.channel_type = channel_type
        self.start_val = start_val
        self.end_val = end_val
        self.start_time = start_time
        self.duration = max(0.0, min(10.0, float(duration)))
        self.curve = curve

    def current_value(self, now: float) -> Tuple[int, bool]:
        if self.duration <= 0.001:
            return self.end_val, True
        elapsed = now - self.start_time
        if elapsed >= self.duration:
            return self.end_val, True
        linear_progress = max(0.0, min(1.0, elapsed / self.duration))
        if self.curve == "sinusoidal":
            # Smooth S-curve (sinusoidal ease-in / ease-out)
            progress = 0.5 * (1.0 - math.cos(linear_progress * math.pi))
        else:
            progress = linear_progress
        val = int(self.start_val + (self.end_val - self.start_val) * progress)
        return max(0, min(255, val)), False

class FXEngine:
    def __init__(self):
        self.wave = "none"
        self.speed_bpm = 0.0
        self.size = 0
        self.phase_spread = 0.0
        self.center_pan = 128
        self.center_tilt = 128
        self.fixture_ids: List[str] = []
        self.custom_fx_map: Dict[str, Dict[str, Any]] = {}
        self.inline_custom_def: Optional[Dict[str, Any]] = None
        self._start_time = time.perf_counter()

    def set_custom_fx_map(self, custom_list: List[Dict[str, Any]]):
        self.custom_fx_map = {str(item["id"]): item for item in (custom_list or []) if item.get("id")}

    def configure(self, fixture_ids: List[str], wave: str, speed_bpm: float, size: int, phase_spread: float, center_pan: int = 128, center_tilt: int = 128, custom_def: Optional[Dict[str, Any]] = None):
        self.fixture_ids = fixture_ids
        self.wave = wave
        self.speed_bpm = speed_bpm
        self.size = size
        self.phase_spread = phase_spread
        self.center_pan = center_pan
        self.center_tilt = center_tilt
        self.inline_custom_def = custom_def
        self._start_time = time.perf_counter()

    def stop(self):
        self.wave = "none"
        self.fixture_ids = []
        self.inline_custom_def = None

    def get_state(self) -> dict:
        return {
            "wave": self.wave,
            "speed_bpm": self.speed_bpm,
            "size": self.size,
            "phase_spread": self.phase_spread,
            "center_pan": self.center_pan,
            "center_tilt": self.center_tilt,
            "fixture_ids": self.fixture_ids
        }

    @staticmethod
    def _hex_to_rgb(hex_str: str) -> Tuple[int, int, int]:
        h = (hex_str or "#ffffff").strip().lstrip("#")
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        if len(h) != 6:
            return (255, 255, 255)
        try:
            return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
        except ValueError:
            return (255, 255, 255)

    @staticmethod
    def _hsv_to_rgb(hue_deg: float) -> Tuple[int, int, int]:
        hue = hue_deg % 360.0
        h_norm = hue / 60.0
        x = 1.0 - abs((h_norm % 2.0) - 1.0)
        if 0 <= h_norm < 1:
            r, g, b = 1.0, x, 0.0
        elif 1 <= h_norm < 2:
            r, g, b = x, 1.0, 0.0
        elif 2 <= h_norm < 3:
            r, g, b = 0.0, 1.0, x
        elif 3 <= h_norm < 4:
            r, g, b = 0.0, x, 1.0
        elif 4 <= h_norm < 5:
            r, g, b = x, 0.0, 1.0
        else:
            r, g, b = 1.0, 0.0, x
        return (int(r * 255), int(g * 255), int(b * 255))

    @staticmethod
    def _eval_wave(shape: str, phase: float, duty_cycle: float = 50.0) -> float:
        """
        Evaluate normalized waveform in [-1.0, +1.0] for the given phase (radians).
        """
        norm = (phase / (2.0 * math.pi)) % 1.0
        shape = (shape or "sin").lower()
        if shape == "sin":
            return math.sin(phase)
        elif shape == "cos":
            return math.cos(phase)
        elif shape == "triangle":
            return 1.0 - 4.0 * abs(norm - 0.5)
        elif shape == "saw_up":
            return (2.0 * norm) - 1.0
        elif shape == "saw_down":
            return 1.0 - (2.0 * norm)
        elif shape == "square":
            duty = max(0.05, min(0.95, float(duty_cycle) / 100.0))
            return 1.0 if norm < duty else -1.0
        elif shape == "bounce":
            return (2.0 * abs(math.sin(phase * 0.5))) - 1.0
        elif shape == "random":
            val = (
                math.sin(phase * 2.3 + 0.5) * 0.45
                + math.sin(phase * 5.7 + 1.3) * 0.35
                + math.sin(phase * 11.1 + 2.7) * 0.20
            )
            return max(-1.0, min(1.0, val))
        return math.sin(phase)

    @staticmethod
    def _compute_phase_offset(idx: int, total: int, spread_rad: float, phase_style: str) -> float:
        style = (phase_style or "linear").lower()
        if style == "symmetrical":
            center = max(0.0, (total - 1) / 2.0)
            return abs(idx - center) * spread_rad
        elif style == "odd_even":
            return (idx % 2) * spread_rad
        elif style == "reverse":
            return max(0, total - 1 - idx) * spread_rad
        return idx * spread_rad

    def get_offsets(self, fixture_id: str, all_fixture_ids: List[str] = None, cell_index: int = 0) -> Dict[str, Any]:
        result = {
            "pan_offset": 0,
            "tilt_offset": 0,
            "dimmer_override": None,
            "dimmer_offset": 0,
            "color_override": None
        }
        if self.wave == "none" or self.wave == "off":
            return result

        fids = self.fixture_ids if self.fixture_ids else (all_fixture_ids or [])
        if self.fixture_ids and fixture_id not in self.fixture_ids:
            return result
        if fids and fixture_id in fids:
            idx = fids.index(fixture_id)
        else:
            idx = 0
        total_fids = max(1, len(fids))

        now = time.perf_counter()
        freq = (self.speed_bpm / 60.0) if self.speed_bpm > 0 else 0.5
        t = now - self._start_time

        # Convert spread: if passed as degrees (e.g. 90), convert to radians
        spread_rad = math.radians(self.phase_spread) if self.phase_spread > 2 * math.pi else float(self.phase_spread)
        
        # Total phase includes fixture index and optional cell index
        phase = 2 * math.pi * freq * t + (idx * spread_rad) + (cell_index * spread_rad)

        # Scale size ratio between 0.05 and 1.0 safely
        size_ratio = float(self.size) / 100.0 if float(self.size) > 1.0 else float(self.size)
        size_ratio = max(0.05, min(1.0, size_ratio))

        # 0. Custom User-Defined FX Resolution (inline preview or saved custom library)
        custom_def = None
        if self.wave == "custom_preview" and self.inline_custom_def:
            custom_def = self.inline_custom_def
        elif self.wave.startswith("custom:"):
            cid = self.wave.split(":", 1)[1]
            custom_def = self.custom_fx_map.get(cid)
        elif self.wave in self.custom_fx_map:
            custom_def = self.custom_fx_map.get(self.wave)

        if custom_def:
            c_phase = 2 * math.pi * freq * t + self._compute_phase_offset(
                idx, total_fids, spread_rad, custom_def.get("phase_style", "linear")
            ) + (cell_index * spread_rad)
            duty = float(custom_def.get("duty_cycle", 50.0))
            w1 = self._eval_wave(custom_def.get("wave_primary", "sin"), c_phase, duty)
            w2 = self._eval_wave(custom_def.get("wave_secondary", "cos"), c_phase, duty)
            attr = (custom_def.get("attribute") or "dimmer").lower()

            if attr == "pan_tilt_2d":
                result["pan_offset"] = int(w1 * size_ratio * 127)
                result["tilt_offset"] = int(w2 * size_ratio * 127)
            elif attr == "pan":
                result["pan_offset"] = int(w1 * size_ratio * 127)
            elif attr == "tilt":
                result["tilt_offset"] = int(w1 * size_ratio * 127)
            elif attr == "dimmer":
                norm01 = (w1 + 1.0) * 0.5
                dim = int((1.0 - size_ratio) * 255 + size_ratio * 255 * norm01) if custom_def.get("wave_primary") == "sin" else int(255 * norm01 * size_ratio)
                result["dimmer_override"] = max(0, min(255, dim))
            elif attr == "color_blend":
                blend = max(0.0, min(1.0, (w1 + 1.0) * 0.5))
                ca = self._hex_to_rgb(custom_def.get("color_a", "#0044ff"))
                cb = self._hex_to_rgb(custom_def.get("color_b", "#00f3ff"))
                r = int(ca[0] * (1.0 - blend) + cb[0] * blend)
                g = int(ca[1] * (1.0 - blend) + cb[1] * blend)
                b = int(ca[2] * (1.0 - blend) + cb[2] * blend)
                result["color_override"] = (r, g, b)
                result["dimmer_override"] = max(25, int(255 * size_ratio))
            elif attr == "rainbow":
                hue = (((w1 + 1.0) * 0.5) * 360.0) % 360.0 if custom_def.get("wave_primary") != "sin" else ((c_phase * (180.0 / math.pi)) % 360.0)
                result["color_override"] = self._hsv_to_rgb(hue)
                result["dimmer_override"] = max(25, int(255 * size_ratio))
            return result

        # 1. Moving Head Pan/Tilt Waves
        if self.wave == "sine":
            result["tilt_offset"] = int(math.sin(phase) * size_ratio * 127)
        elif self.wave == "circle":
            result["pan_offset"] = int(math.cos(phase) * size_ratio * 127)
            result["tilt_offset"] = int(math.sin(phase) * size_ratio * 127)
        elif self.wave == "lissajous":
            result["pan_offset"] = int(math.sin(phase) * size_ratio * 127)
            result["tilt_offset"] = int(math.sin(2 * phase) * size_ratio * 127)
        elif self.wave == "sweep":
            result["pan_offset"] = int(math.sin(phase) * size_ratio * 127)
            result["tilt_offset"] = 0
        elif self.wave in ("ballyhoo", "chaos"):
            result["pan_offset"] = int(math.sin(1.5 * phase) * math.cos(0.5 * phase) * size_ratio * 127)
            result["tilt_offset"] = int(math.cos(1.8 * phase) * size_ratio * 127)
        elif self.wave == "sky_tilt":
            result["pan_offset"] = int(math.sin(0.5 * phase) * size_ratio * 60)
            result["tilt_offset"] = int((-0.5 + 0.5 * math.sin(phase)) * size_ratio * 120)
        elif self.wave in ("center_focus", "focus"):
            sign = 1 if idx % 2 == 0 else -1
            result["pan_offset"] = int(sign * (1.0 - math.cos(phase)) * 0.5 * size_ratio * 90)
            result["tilt_offset"] = int(math.sin(phase) * size_ratio * 40)
        elif self.wave in ("fly_in", "fly_out"):
            norm_t = (phase / (2 * math.pi)) % 1.0
            ease = 1.0 - ((1.0 - norm_t) ** 2)
            result["pan_offset"] = int((0.5 - ease) * size_ratio * 90 * (1 if idx % 2 == 0 else -1))
            result["tilt_offset"] = int((-0.8 + 1.4 * ease) * size_ratio * 120)
        elif self.wave == "can_can":
            sign = 1 if idx % 2 == 0 else -1
            result["pan_offset"] = 0
            result["tilt_offset"] = int(sign * math.sin(phase) * size_ratio * 115)
        elif self.wave == "tilt_saw":
            norm_t = (phase / (2 * math.pi)) % 1.0
            result["tilt_offset"] = int((1.0 - 2.0 * norm_t) * size_ratio * 120)
        elif self.wave == "spiral":
            env = 0.35 + 0.65 * ((math.sin(phase * 0.25) + 1.0) * 0.5)
            result["pan_offset"] = int(math.cos(phase * 2.0) * env * size_ratio * 127)
            result["tilt_offset"] = int(math.sin(phase * 2.0) * env * size_ratio * 127)
        elif self.wave in ("v_formation", "chevron"):
            center = (total_fids - 1) / 2.0
            dist = idx - center
            sym_phase = 2 * math.pi * freq * t + abs(dist) * spread_rad
            result["pan_offset"] = int((dist / max(1.0, center)) * math.sin(sym_phase) * size_ratio * 100)
            result["tilt_offset"] = int(math.cos(sym_phase) * size_ratio * 90)
        elif self.wave == "head_nod":
            norm_t = (phase / (2 * math.pi)) % 1.0
            snap = math.exp(-norm_t * 6.0)
            result["tilt_offset"] = int((snap * 2.0 - 0.6) * size_ratio * 95)

        # 2. Dimmer / Blinder / PAR Intensity Waves
        elif self.wave in ("dimmer_pulse", "pulse"):
            sine_val = (math.sin(phase) + 1.0) / 2.0
            dim = int((1.0 - size_ratio) * 255 + size_ratio * 255 * sine_val)
            result["dimmer_override"] = max(0, min(255, dim))
        elif self.wave in ("dimmer_chase", "chase"):
            chase_val = max(0.0, math.sin(phase)) ** 3
            result["dimmer_override"] = max(0, min(255, int(255 * chase_val * size_ratio)))
        elif self.wave in ("strobe_pulse", "strobe"):
            is_on = (math.sin(phase) > 0.0)
            result["dimmer_override"] = 255 if is_on else 0
        elif self.wave in ("candle", "flicker"):
            noise = (math.sin(phase * 4.7) * 0.4 + math.sin(phase * 9.2) * 0.3 + math.sin(phase * 15.3) * 0.3)
            flicker = 0.65 + 0.35 * noise
            result["dimmer_override"] = max(0, min(255, int(255 * flicker * size_ratio)))
        elif self.wave in ("blinder_hit", "impact"):
            norm_t = (phase / (2 * math.pi)) % 1.0
            decay = max(0.0, 1.0 - norm_t * 3.0) if norm_t < 0.33 else 0.0
            result["dimmer_override"] = int(255 * decay * size_ratio)
        elif self.wave == "heartbeat":
            norm_t = (phase / (2 * math.pi)) % 1.0
            lub = math.exp(-((norm_t - 0.12) ** 2) / 0.0025)
            dub = 0.85 * math.exp(-((norm_t - 0.30) ** 2) / 0.0030)
            beat = min(1.0, lub + dub)
            base = 0.12
            result["dimmer_override"] = max(0, min(255, int(255 * (base + (1.0 - base) * beat) * size_ratio)))
        elif self.wave == "sparkler":
            twinkle = (math.sin(phase * 3.1 + idx * 1.7) * math.cos(phase * 5.3 + idx * 2.9))
            bright = 1.0 if twinkle > 0.58 else (0.18 + 0.15 * max(0.0, twinkle))
            result["dimmer_override"] = max(0, min(255, int(255 * bright * size_ratio)))
        elif self.wave == "square_chase":
            norm_t = (phase / (2 * math.pi)) % 1.0
            result["dimmer_override"] = int(255 * size_ratio) if norm_t < 0.35 else 0
        elif self.wave == "ramp_up_snap":
            norm_t = (phase / (2 * math.pi)) % 1.0
            ramp = norm_t ** 2.2
            result["dimmer_override"] = int(255 * ramp * size_ratio)
        elif self.wave == "lightning_storm":
            bolt = math.sin(phase * 3.7 + idx * 1.9) + math.sin(phase * 7.9 + idx * 4.1) + math.cos(phase * 13.3)
            if bolt > 1.85:
                result["dimmer_override"] = 255
                result["color_override"] = (210, 235, 255)
            else:
                result["dimmer_override"] = int(20 * size_ratio)
                result["color_override"] = (15, 25, 65)
        elif self.wave == "blinder_ripple":
            ripple = max(0.0, math.sin(phase)) ** 2
            result["dimmer_override"] = int(255 * ripple * size_ratio)

        # 3. Color Waves (PARs, Bars, RGB)
        elif self.wave in ("rainbow", "color_rainbow"):
            hue = (phase * (180.0 / math.pi)) % 360.0
            result["color_override"] = self._hsv_to_rgb(hue)
            result["dimmer_override"] = 255
        elif self.wave in ("ocean", "blue_cyan"):
            blend = (math.sin(phase) + 1.0) / 2.0
            r = 0
            g = int(243 * blend * size_ratio)
            b = int(255)
            result["color_override"] = (r, g, b)
            result["dimmer_override"] = 255
        elif self.wave in ("fire", "sunset"):
            blend = (math.sin(phase) + 1.0) / 2.0
            r = 255
            g = int((20 + 130 * blend) * size_ratio)
            b = 0
            result["color_override"] = (r, g, b)
            result["dimmer_override"] = 255
        elif self.wave in ("worship", "lavender"):
            blend = (math.sin(phase) + 1.0) / 2.0
            r = int((138 * blend + 90 * (1 - blend)) * size_ratio)
            g = int((43 * blend + 170 * (1 - blend)) * size_ratio)
            b = 255
            result["color_override"] = (r, g, b)
            result["dimmer_override"] = 255
        elif self.wave in ("dual_color", "dual"):
            is_first = ((math.sin(phase) > 0) != (idx % 2 == 0))
            result["color_override"] = (255, 30, 30) if is_first else (0, 160, 255)
            result["dimmer_override"] = 255
        elif self.wave == "police_chase":
            step = int((phase / math.pi)) % 2
            is_red = (step == 0) if (idx % 2 == 0) else (step == 1)
            flash = 1.0 if ((phase * 4.0) % (2.0 * math.pi)) < math.pi else 0.15
            result["color_override"] = (int(255 * flash), 0, 0) if is_red else (0, 60, int(255 * flash))
            result["dimmer_override"] = 255
        elif self.wave == "aurora":
            b1 = (math.sin(phase) + 1.0) * 0.5
            b2 = (math.cos(phase * 0.7) + 1.0) * 0.5
            r = int(110 * (1.0 - b1) * b2)
            g = int(220 * b1)
            b = int(150 + 105 * (1.0 - b1))
            result["color_override"] = (r, g, b)
            result["dimmer_override"] = 255
        elif self.wave == "holy_gold":
            blend = (math.sin(phase) + 1.0) * 0.5
            r = 255
            g = int(145 + 85 * blend)
            b = int(10 + 150 * (blend ** 2))
            result["color_override"] = (r, g, b)
            result["dimmer_override"] = 255
        elif self.wave == "pastel_dream":
            norm_t = (phase / (2 * math.pi)) % 1.0
            if norm_t < 0.333:
                w = norm_t * 3.0
                r, g, b = int(255 * (1 - w) + 140 * w), int(150 * (1 - w) + 245 * w), int(210 * (1 - w) + 230 * w)
            elif norm_t < 0.666:
                w = (norm_t - 0.333) * 3.0
                r, g, b = int(140 * (1 - w) + 190 * w), int(245 * (1 - w) + 160 * w), int(230 * (1 - w) + 255 * w)
            else:
                w = (norm_t - 0.666) * 3.0
                r, g, b = int(190 * (1 - w) + 255 * w), int(160 * (1 - w) + 150 * w), int(255 * (1 - w) + 210 * w)
            result["color_override"] = (r, g, b)
            result["dimmer_override"] = 255
        elif self.wave == "color_pop_chase":
            active_idx = int((2 * math.pi * freq * t) / max(0.3, spread_rad)) % total_fids
            if idx == active_idx:
                result["color_override"] = (255, 240, 180)
                result["dimmer_override"] = 255
            else:
                result["color_override"] = (25, 65, 220)
                result["dimmer_override"] = int(110 * size_ratio)
        elif self.wave == "rgb_strobe_chase":
            step = int((phase / (2.0 * math.pi / 3.0))) % 3
            if step == 0:
                result["color_override"] = (255, 0, 0)
            elif step == 1:
                result["color_override"] = (0, 255, 0)
            else:
                result["color_override"] = (0, 80, 255)
            result["dimmer_override"] = 255

        return result

class LightingEngine:
    def __init__(self, dmx: EnttecOpenDMX, patch: PatchManager):
        self.dmx = dmx
        self.patch = patch
        self._programmer: Dict[str, Dict[str, int]] = {}
        self._scene_state: Dict[str, Dict[str, int]] = {}
        self._active_scenes: Dict[str, str] = {}
        self._active_switches: Set[str] = set()
        self._crossfades: List[CrossfadeTask] = []
        self._master = 255
        self._strobe_master = 0
        self._blind = False
        self._blackout = False
        self._active_scene_name: Optional[str] = None
        self._locates: Dict[str, float] = {}
        self._direct_dmx: Dict[int, int] = {}
        self._pre_frame = bytearray(DMX_UNIVERSE_SIZE)
        self.fx_engine = FXEngine()
        self._lock = threading.Lock()
        
        self._presets = {}
        self._palettes = {}
        self._custom_fx: List[Dict[str, Any]] = []
        self._load_presets()
        self._load_palettes()
        self._load_custom_fx()
        
        self._running = True
        self._thread = threading.Thread(target=self._engine_loop, daemon=True, name="LightingEngine")
        self._thread.start()

    def _load_presets(self):
        if PRESETS_PATH.exists():
            try:
                with open(PRESETS_PATH, "r", encoding="utf-8") as f:
                    self._presets = json.load(f)
            except Exception as e:
                logger.error(f"Failed to load presets: {e}")

    def _load_palettes(self):
        if PALETTES_PATH.exists():
            try:
                with open(PALETTES_PATH, "r", encoding="utf-8") as f:
                    self._palettes = json.load(f)
            except Exception as e:
                logger.error(f"Failed to load palettes: {e}")

    def _load_custom_fx(self):
        if CUSTOM_FX_PATH.exists():
            try:
                with open(CUSTOM_FX_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, list):
                        self._custom_fx = data
                        self.fx_engine.set_custom_fx_map(self._custom_fx)
            except Exception as e:
                logger.error(f"Failed to load custom FX: {e}")

    def _save_custom_fx(self):
        try:
            os.makedirs(os.path.dirname(CUSTOM_FX_PATH), exist_ok=True)
            with open(CUSTOM_FX_PATH, "w", encoding="utf-8") as f:
                json.dump(self._custom_fx, f, indent=2)
        except Exception as e:
            logger.error(f"Failed to save custom FX: {e}")

    def get_custom_fx(self) -> List[Dict[str, Any]]:
        with self._lock:
            return copy.deepcopy(self._custom_fx)

    def save_custom_fx_item(self, item: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            fx_id = (item.get("id") or "").strip()
            if not fx_id:
                base = "".join(ch if ch.isalnum() else "_" for ch in (item.get("name") or "custom").lower()).strip("_") or "custom"
                fx_id = f"custom_{base}_{int(time.time()) % 10000}"
                item["id"] = fx_id

            existing_idx = next((i for i, x in enumerate(self._custom_fx) if x.get("id") == fx_id), None)
            if existing_idx is not None:
                self._custom_fx[existing_idx] = item
            else:
                self._custom_fx.append(item)
            self.fx_engine.set_custom_fx_map(self._custom_fx)
            self._save_custom_fx()
            return copy.deepcopy(item)

    def delete_custom_fx_item(self, fx_id: str) -> bool:
        with self._lock:
            before = len(self._custom_fx)
            self._custom_fx = [x for x in self._custom_fx if x.get("id") != fx_id]
            if len(self._custom_fx) < before:
                self.fx_engine.set_custom_fx_map(self._custom_fx)
                self._save_custom_fx()
                if self.fx_engine.wave in (fx_id, f"custom:{fx_id}"):
                    self.fx_engine.stop()
                return True
            return False

    def reload_all(self):
        with self._lock:
            self._load_presets()
            self._load_palettes()
            self._load_custom_fx()
            self._programmer.clear()
            self._scene_state.clear()
            self._active_scenes.clear()
            self._active_switches.clear()
            self._crossfades.clear()
            self._direct_dmx.clear()
            self._strobe_master = 0
            self._blackout = False
            self.fx_engine.stop()

    def get_presets(self) -> dict:

        with self._lock:
            return copy.deepcopy(self._presets)

    def get_palettes(self) -> dict:
        with self._lock:
            return copy.deepcopy(self._palettes)

    def activate_scene(self, page: str, scene_name: str, fade_time: float = None):
        with self._lock:
            # Stop any running FX wave/chase and clear manual programmer overrides for a steady clean scene look
            self.fx_engine.stop()
            self._programmer.clear()

            self._active_scenes[page] = scene_name
            self._active_scene_name = scene_name
            page_data = self._presets.get("pages", {}).get(page, {})
            scene_data = page_data.get("scenes", {}).get(scene_name, {})
            if fade_time is None:
                fade_time = scene_data.get("fade_time", 0)

            now = time.time()
            scene_values = scene_data.get("values", {})

            if fade_time and fade_time > 0:
                self._crossfades = [f for f in self._crossfades if not (f.fixture_id in scene_values and f.channel_type in scene_values[f.fixture_id])]
            else:
                self._crossfades.clear()

            for fix_id, channels in scene_values.items():
                if fix_id not in self._scene_state:
                    self._scene_state[fix_id] = {}
                for ch_type, val in channels.items():
                    start_val = self._scene_state[fix_id].get(ch_type, 0)
                    if fade_time and fade_time > 0:
                        self._crossfades.append(CrossfadeTask(fix_id, ch_type, start_val, val, now, fade_time))
                    else:
                        self._scene_state[fix_id][ch_type] = val

            for fix_id in list(self._scene_state.keys()):
                if fix_id not in scene_values:
                    if fade_time and fade_time > 0:
                        for ch_type, val in self._scene_state[fix_id].items():
                            self._crossfades.append(CrossfadeTask(fix_id, ch_type, val, 0, now, fade_time))
                    else:
                        del self._scene_state[fix_id]

            # Launch scene-embedded FX wave if defined
            fx_cfg = scene_data.get("fx")
            if fx_cfg and fx_cfg.get("wave") and fx_cfg.get("wave") not in ("off", "none"):
                target_fids = fx_cfg.get("fixture_ids") or list(scene_values.keys())
                self.fx_engine.configure(
                    fixture_ids=target_fids,
                    wave=fx_cfg["wave"],
                    speed_bpm=float(fx_cfg.get("speed_bpm", 40)),
                    size=int(fx_cfg.get("size", 50)),
                    phase_spread=float(fx_cfg.get("phase_spread", 90)),
                    center_pan=int(fx_cfg.get("center_pan", 128)),
                    center_tilt=int(fx_cfg.get("center_tilt", 128))
                )

    def deactivate_scene(self, page: Optional[str] = None, scene_name: Optional[str] = None, fade_time: float = None):
        with self._lock:
            target_scene = scene_name
            target_page = page
            if not target_scene and page:
                target_scene = self._active_scenes.get(page)
            if not target_scene:
                target_scene = self._active_scene_name
            
            if not target_scene:
                self._scene_state.clear()
                self._active_scenes.clear()
                self._active_scene_name = None
                self.fx_engine.stop()
                return

            if fade_time is None and target_page:
                page_data = self._presets.get("pages", {}).get(target_page, {})
                scene_data = page_data.get("scenes", {}).get(target_scene, {})
                fade_time = scene_data.get("fade_time", 1.0)
            if fade_time is None:
                fade_time = 1.0

            now = time.time()
            self._crossfades.clear()
            if fade_time and fade_time > 0:
                for fix_id in list(self._scene_state.keys()):
                    for ch_type, val in list(self._scene_state[fix_id].items()):
                        if val > 0:
                            self._crossfades.append(CrossfadeTask(fix_id, ch_type, val, 0, now, fade_time))
                        self._scene_state[fix_id][ch_type] = 0
            else:
                self._scene_state.clear()

            if target_page and target_page in self._active_scenes:
                del self._active_scenes[target_page]
            else:
                self._active_scenes.clear()
            self._active_scene_name = None
            self.fx_engine.stop()
            logger.info("Deactivated scene: %s (page: %s)", target_scene, target_page)

    def toggle_scene(self, page: str, scene_name: str, fade_time: float = None) -> bool:
        with self._lock:
            is_active = (self._active_scenes.get(page) == scene_name) or (self._active_scene_name == scene_name)
        if is_active:
            self.deactivate_scene(page, scene_name, fade_time)
            return False
        else:
            self.activate_scene(page, scene_name, fade_time)
            return True

    def clear_all(self):
        with self._lock:
            self._programmer.clear()
            self._scene_state.clear()
            self._active_scenes.clear()
            self._active_switches.clear()
            self._crossfades.clear()
            self._direct_dmx.clear()
            self._active_scene_name = None
            self.fx_engine.stop()
            logger.info("Cleared all programmer, scenes, switches, and FX")

    def activate_switch(self, switch_name: str):
        with self._lock:
            self._active_switches.add(switch_name)

    def deactivate_switch(self, switch_name: str):
        with self._lock:
            self._active_switches.discard(switch_name)

    def toggle_switch(self, switch_name: str) -> bool:
        with self._lock:
            if switch_name in self._active_switches:
                self._active_switches.remove(switch_name)
                return False
            else:
                self._active_switches.add(switch_name)
                return True

    def save_presets(self):
        try:
            with open(PRESETS_PATH, "w", encoding="utf-8") as f:
                json.dump(self._presets, f, indent=2)
        except Exception as e:
            logger.error(f"Failed to save presets: {e}")

    def add_page(self, page_id: str, label: str, fixture_ids: Optional[List[str]] = None) -> bool:
        with self._lock:
            if "pages" not in self._presets:
                self._presets["pages"] = {}
            self._presets["pages"][page_id] = {
                "label": label,
                "fixture_ids": fixture_ids or [],
                "scenes": {},
                "switches": {}
            }
            self.save_presets()
            return True

    def update_page(self, page_id: str, label: str, fixture_ids: List[str]) -> bool:
        with self._lock:
            if "pages" not in self._presets:
                self._presets["pages"] = {}
            if page_id not in self._presets["pages"]:
                self._presets["pages"][page_id] = {
                    "label": label,
                    "fixture_ids": fixture_ids or [],
                    "scenes": {},
                    "switches": {}
                }
            else:
                self._presets["pages"][page_id]["label"] = label
                self._presets["pages"][page_id]["fixture_ids"] = fixture_ids or []
            self.save_presets()
            return True

    def delete_page(self, page_id: str) -> bool:
        with self._lock:
            if page_id == "_ALL":
                return False  # Protected master page
            if "pages" in self._presets and page_id in self._presets["pages"]:
                del self._presets["pages"][page_id]
                self.save_presets()
                return True
            return False

    def capture_current_look(self, fixture_ids: Optional[List[str]] = None, programmer_only: bool = False) -> Dict[str, Dict[str, int]]:
        with self._lock:
            result = {}
            fixtures = self.patch.get_fixtures()
            if fixture_ids is not None:
                fixtures = [f for f in fixtures if f["id"] in fixture_ids]

            for fix in fixtures:
                fid = fix["id"]
                prog_vals = self._programmer.get(fid, {})
                if programmer_only:
                    if prog_vals:
                        result[fid] = dict(prog_vals)
                    continue

                vals = {}
                # 1. Start with active scene state
                if fid in self._scene_state:
                    vals.update(self._scene_state[fid])

                # 2. Overlay switches
                for switch_name in self._active_switches:
                    for page_data in self._presets.get("pages", {}).values():
                        sw_dict = page_data.get("switches", {}).get(switch_name, {}).get("values", {})
                        if fid in sw_dict:
                            for ct, cv in sw_dict[fid].items():
                                if ct not in HTP_TYPES:
                                    vals[ct] = cv
                                else:
                                    vals[ct] = max(vals.get(ct, 0), cv)

                # 3. Programmer has highest priority
                vals.update(prog_vals)

                if vals:
                    result[fid] = vals
                else:
                    resolved = self.patch.get_fixture_resolved(fid)
                    if resolved:
                        prof_chs = resolved.get("profile", {}).get("channels", [])
                        def_vals = {ch.get("type"): ch.get("default_value", 0) for ch in prof_chs if ch.get("type")}
                        if def_vals:
                            result[fid] = def_vals

            return result

    def record_scene(self, page: str, scene_id: str, label: str, color: str = "#58a6ff", fade_time: float = 1.0, is_switch: bool = False, values: Optional[dict] = None) -> bool:
        with self._lock:
            if "pages" not in self._presets:
                self._presets["pages"] = {}
            if page not in self._presets["pages"]:
                self._presets["pages"][page] = {
                    "label": page,
                    "fixture_ids": [],
                    "scenes": {},
                    "switches": {}
                }

            page_data = self._presets["pages"][page]
            target_bucket = "switches" if is_switch else "scenes"
            if target_bucket not in page_data:
                page_data[target_bucket] = {}

            cue_obj = {
                "label": label,
                "color": color or ("#f85149" if is_switch else "#58a6ff"),
                "values": values or {}
            }
            if not is_switch:
                cue_obj["fade_time"] = float(fade_time)

            page_data[target_bucket][scene_id] = cue_obj
            self.save_presets()
            return True

    def update_scene(self, page: str, scene_id: str, label: str, color: str = "#58a6ff", fade_time: float = 1.0, is_switch: bool = False, overwrite_look: bool = False, scope: str = "all_active", values: Optional[dict] = None, fx: Optional[dict] = None) -> bool:
        with self._lock:
            page_data = self._presets.get("pages", {}).get(page)
            if not page_data:
                return False
            target_bucket = "switches" if is_switch else "scenes"
            cues = page_data.get(target_bucket, {})
            if scene_id not in cues:
                return False
            
            cue = cues[scene_id]
            cue["label"] = label
            if color:
                cue["color"] = color
            if not is_switch and fade_time is not None:
                cue["fade_time"] = float(fade_time)
            
            if fx is not None:
                if fx and fx.get("wave") and fx.get("wave") not in ("off", "none"):
                    cue["fx"] = fx
                else:
                    cue.pop("fx", None)

            if values:
                cue["values"] = values
            elif overwrite_look:
                fids = None
                if scope == "all_active":
                    page_fids = page_data.get("fixture_ids", [])
                    if page_fids:
                        fids = page_fids
                prog_only = (scope == "programmer_only")
                cue["values"] = self.capture_current_look(fixture_ids=fids, programmer_only=prog_only)
                
            self.save_presets()
            return True

    def reorder_cues(self, page: str, order: List[str], is_switch: bool = False) -> bool:
        with self._lock:
            page_data = self._presets.get("pages", {}).get(page)
            if not page_data:
                return False
            target_bucket = "switches" if is_switch else "scenes"
            cues = page_data.get(target_bucket, {})
            if not cues:
                return False
            
            new_cues = {}
            for cid in order:
                if cid in cues:
                    new_cues[cid] = cues[cid]
            for cid, val in cues.items():
                if cid not in new_cues:
                    new_cues[cid] = val
                    
            page_data[target_bucket] = new_cues
            self.save_presets()
            return True

    def delete_scene(self, page: str, scene_id: str, is_switch: bool = False) -> bool:
        with self._lock:
            page_data = self._presets.get("pages", {}).get(page)
            if not page_data:
                return False
            target_bucket = "switches" if is_switch else "scenes"
            if scene_id in page_data.get(target_bucket, {}):
                del page_data[target_bucket][scene_id]
                if is_switch:
                    self._active_switches.discard(scene_id)
                else:
                    if self._active_scene_name == scene_id:
                        self._active_scene_name = None
                        self._active_scenes.pop(page, None)
                self.save_presets()
                return True
            return False

    def set_programmer(self, fixture_id: str, channels: dict):
        with self._lock:
            if fixture_id not in self._programmer:
                self._programmer[fixture_id] = {}
            for k, v in channels.items():
                self._programmer[fixture_id][k] = v

    def set_fixture_dimmer(self, fixture_id: str, value: int):
        with self._lock:
            val = max(0, min(255, int(value)))
            if fixture_id not in self._programmer:
                self._programmer[fixture_id] = {}
            self._programmer[fixture_id]["dimmer"] = val

            # When snapping or fading ON (val > 0), ensure warm white / color diodes are open
            if val > 0:
                fix = self.patch.get_fixture_resolved(fixture_id)
                if fix:
                    prof_types = [c.get("type", "") for c in fix.get("profile", {}).get("channels", [])]
                    scene_vals = self._scene_state.get(fixture_id, {})
                    prog_vals = self._programmer[fixture_id]
                    has_explicit = ("amber" in prog_vals or "white" in prog_vals or "red" in prog_vals or 
                                    scene_vals.get("amber", 0) > 0 or scene_vals.get("white", 0) > 0 or scene_vals.get("red", 0) > 0)
                    if not has_explicit:
                        if "amber" in prof_types and "white" in prof_types:
                            self._programmer[fixture_id]["amber"] = 255
                            self._programmer[fixture_id]["white"] = 255
                        elif "amber" in prof_types:
                            self._programmer[fixture_id]["amber"] = 255
                        elif "white" in prof_types:
                            self._programmer[fixture_id]["white"] = 255
                        elif "red" in prof_types:
                            self._programmer[fixture_id]["red"] = 255
                            self._programmer[fixture_id]["green"] = 255
                            self._programmer[fixture_id]["blue"] = 255

    def set_group_dimmer(self, fixture_ids: List[str], value: int):
        val = max(0, min(255, int(value)))
        for fid in fixture_ids:
            self.set_fixture_dimmer(fid, val)

    def set_programmer_batch(self, fixture_ids: List[str], channels: dict):
        with self._lock:
            has_color = any(c in channels for c in ("red", "green", "blue", "white", "amber", "uv"))
            auto_open_dimmer = has_color and "dimmer" not in channels
            for fid in fixture_ids:
                if fid not in self._programmer:
                    self._programmer[fid] = {}
                fix = self.patch.get_fixture_resolved(fid)
                prof_types = [c.get("type", "") for c in fix.get("profile", {}).get("channels", [])] if fix else []
                for k, v in channels.items():
                    self._programmer[fid][k] = v
                    if k == "shutter" and "strobe" in prof_types:
                        self._programmer[fid]["strobe"] = v
                    elif k == "strobe" and "shutter" in prof_types:
                        self._programmer[fid]["shutter"] = v
                if auto_open_dimmer:
                    if fix:
                        if "dimmer" in prof_types and self._programmer[fid].get("dimmer", 0) == 0:
                            self._programmer[fid]["dimmer"] = 255

    def trigger_locate(self, fixture_id: str, duration: float = 5.0):
        with self._lock:
            self._locates[fixture_id] = time.time() + duration
            if fixture_id not in self._programmer:
                self._programmer[fixture_id] = {}
            fix = self.patch.get_fixture_resolved(fixture_id)
            if fix:
                for ch in fix.get("profile", {}).get("channels", []):
                    ct = ch.get("type", "")
                    if ct in ("dimmer", "red", "green", "blue", "white", "amber", "uv"):
                        self._programmer[fixture_id][ct] = 255
                    elif ct == "strobe":
                        self._programmer[fixture_id][ct] = 0
                    elif ct == "shutter":
                        self._programmer[fixture_id][ct] = 255

    def set_direct_dmx_channel(self, channel: int, value: int):
        with self._lock:
            if 1 <= channel <= DMX_UNIVERSE_SIZE:
                self._direct_dmx[channel] = max(0, min(255, value))

    def set_all_dmx_channels(self, value: int):
        with self._lock:
            for ch in range(1, DMX_UNIVERSE_SIZE + 1):
                self._direct_dmx[ch] = max(0, min(255, value))

    def clear_direct_dmx(self):
        with self._lock:
            self._direct_dmx.clear()

    def clear_programmer_fixtures(self, fixture_ids: List[str]):
        with self._lock:
            for fid in fixture_ids:
                self._programmer.pop(fid, None)

    def clear_programmer(self):
        with self._lock:
            self._programmer.clear()
            self._direct_dmx.clear()

    def set_master(self, value: int):
        with self._lock:
            self._master = max(0, min(255, value))

    def get_master(self) -> int:
        with self._lock:
            return self._master

    def set_strobe_master(self, value: int):
        with self._lock:
            self._strobe_master = max(0, min(255, value))

    def get_strobe_master(self) -> int:
        with self._lock:
            return self._strobe_master

    def set_fx_speed(self, speed_bpm: float):
        with self._lock:
            self.fx_engine.speed_bpm = float(speed_bpm)

    def set_fx_size(self, size: int):
        with self._lock:
            self.fx_engine.size = int(size)

    def set_fx_phase(self, phase_spread: float):
        with self._lock:
            self.fx_engine.phase_spread = float(phase_spread)

    def set_blind(self, active: bool):
        with self._lock:
            self._blind = active

    def is_blind(self) -> bool:
        with self._lock:
            return self._blind

    def is_blackout(self) -> bool:
        with self._lock:
            return self._blackout

    def set_blackout(self, active: bool):
        with self._lock:
            self._blackout = bool(active)
            logger.info("Blackout set to %s", self._blackout)

    def toggle_blackout(self) -> bool:
        with self._lock:
            self._blackout = not self._blackout
            logger.info("Blackout toggled to %s", self._blackout)
            return self._blackout

    def blackout(self, active: Optional[bool] = None):
        with self._lock:
            if active is not None:
                self._blackout = bool(active)
            else:
                self._blackout = not self._blackout
            logger.info("Blackout state is now %s", self._blackout)

    def configure_fx(self, fixture_ids: List[str], wave: str, speed_bpm: float, size: int, phase_spread: float, center_pan: int = 128, center_tilt: int = 128, custom_def: Optional[Dict[str, Any]] = None):
        with self._lock:
            self.fx_engine.configure(fixture_ids, wave, speed_bpm, size, phase_spread, center_pan, center_tilt, custom_def=custom_def)

    def stop_fx(self):
        with self._lock:
            self.fx_engine.stop()

    def get_state(self) -> dict:
        with self._lock:
            return {
                "master": self._master,
                "strobe_master": self._strobe_master,
                "blind": self._blind,
                "blackout": self._blackout,
                "active_scene": self._active_scene_name,
                "active_switches": list(self._active_switches),
                "fx": self.fx_engine.get_state(),
                "dmx_connected": self.dmx.connected,
                "dmx_fps": self.dmx.fps
            }

    def get_frame(self) -> list[int]:
        return list(self.dmx.get_frame())

    def get_pre_master_frame(self) -> list[int]:
        with self._lock:
            return list(self._pre_frame)

    def _engine_loop(self):
        while self._running:
            start_t = time.perf_counter()
            with self._lock:
                now = time.time()
                active_fades = []
                for fade in self._crossfades:
                    val, done = fade.current_value(now)
                    if fade.fixture_id not in self._scene_state:
                        self._scene_state[fade.fixture_id] = {}
                    self._scene_state[fade.fixture_id][fade.channel_type] = val
                    if not done:
                        active_fades.append(fade)
                self._crossfades = active_fades

                frame = bytearray(DMX_UNIVERSE_SIZE)
                pre_frame = bytearray(DMX_UNIVERSE_SIZE)
                resolved_fixtures = self.patch.get_all_resolved()

                for fix in resolved_fixtures:
                    fix_id = fix["id"]
                    start_addr = fix.get("start_address", 1)
                    prof = fix.get("profile", {})
                    if not prof:
                        continue
                    channels = prof.get("channels", [])
                    
                    fix_vals = {}
                    for ch in channels:
                        ch_type = ch.get("type", "")
                        dv = ch.get("default_value", 0)
                        # Intensity, color, and shutter channels must ALWAYS default to 0 (dark/closed) unless explicitly activated!
                        if ch_type in HTP_TYPES or ch_type in ("dimmer", "red", "green", "blue", "white", "amber", "uv", "warm_white", "cool_white", "shutter"):
                            fix_vals[ch_type] = 0
                        else:
                            fix_vals[ch_type] = dv

                    scene_fix_vals = None
                    if fix_id in self._scene_state:
                        scene_fix_vals = self._scene_state[fix_id]
                    else:
                        prof_id = fix.get("profile_id", "").upper()
                        cat = (prof.get("category") or "").upper()
                        if "PAR" in prof_id or "PAR" in cat or "WASH" in prof_id:
                            par_ids = [f["id"] for f in resolved_fixtures if "PAR" in f.get("profile_id", "").upper() or "PAR" in (f.get("profile", {}).get("category") or "").upper()]
                            if fix_id in par_ids:
                                p_key = f"par-{par_ids.index(fix_id) + 1}"
                                if p_key in self._scene_state:
                                    scene_fix_vals = self._scene_state[p_key]
                        elif "BEAM" in prof_id or "SPOT" in prof_id or "MOVING" in cat:
                            mh_ids = [f["id"] for f in resolved_fixtures if "BEAM" in f.get("profile_id", "").upper() or "SPOT" in f.get("profile_id", "").upper() or "MOVING" in (f.get("profile", {}).get("category") or "").upper()]
                            if fix_id in mh_ids:
                                m_key = f"mh-{mh_ids.index(fix_id) + 1}"
                                if m_key in self._scene_state:
                                    scene_fix_vals = self._scene_state[m_key]

                    if scene_fix_vals:
                        for ch_type, val in scene_fix_vals.items():
                            fix_vals[ch_type] = val

                    for switch_name in self._active_switches:
                        # Search all pages for the switch
                        for page_data in self._presets.get("pages", {}).values():
                            switch_data = page_data.get("switches", {}).get(switch_name, {})
                            sw_dict = switch_data.get("values", {})
                            s_fix_data = sw_dict.get(fix_id)
                            if not s_fix_data:
                                prof_id = fix.get("profile_id", "").upper()
                                cat = (prof.get("category") or "").upper()
                                if "PAR" in prof_id or "PAR" in cat or "WASH" in prof_id:
                                    par_ids = [f["id"] for f in resolved_fixtures if "PAR" in f.get("profile_id", "").upper() or "PAR" in (f.get("profile", {}).get("category") or "").upper()]
                                    if fix_id in par_ids:
                                        s_fix_data = sw_dict.get(f"par-{par_ids.index(fix_id) + 1}")
                                elif "BEAM" in prof_id or "SPOT" in prof_id or "MOVING" in cat:
                                    mh_ids = [f["id"] for f in resolved_fixtures if "BEAM" in f.get("profile_id", "").upper() or "SPOT" in f.get("profile_id", "").upper() or "MOVING" in (f.get("profile", {}).get("category") or "").upper()]
                                    if fix_id in mh_ids:
                                        s_fix_data = sw_dict.get(f"mh-{mh_ids.index(fix_id) + 1}")

                            if s_fix_data:
                                for ch_type, val in s_fix_data.items():
                                    if ch_type not in HTP_TYPES:
                                        fix_vals[ch_type] = val
                                    else:
                                        fix_vals[ch_type] = max(fix_vals.get(ch_type, 0), val)

                    all_ids = [f["id"] for f in resolved_fixtures]
                    fx_data = self.fx_engine.get_offsets(fix_id, all_ids)
                    if "pan" in fix_vals and fx_data["pan_offset"]:
                        fix_vals["pan"] = max(0, min(255, fix_vals["pan"] + fx_data["pan_offset"]))
                    if "tilt" in fix_vals and fx_data["tilt_offset"]:
                        fix_vals["tilt"] = max(0, min(255, fix_vals["tilt"] + fx_data["tilt_offset"]))
                    if fx_data["dimmer_override"] is not None:
                        fix_vals["dimmer"] = fx_data["dimmer_override"]
                        for k in list(fix_vals.keys()):
                            if k.startswith("dimmer"):
                                fix_vals[k] = fx_data["dimmer_override"]
                    elif fx_data["dimmer_offset"]:
                        fix_vals["dimmer"] = max(0, min(255, fix_vals.get("dimmer", 0) + fx_data["dimmer_offset"]))

                    if fx_data["color_override"]:
                        r, g, b = fx_data["color_override"]
                        if "red" in fix_vals: fix_vals["red"] = r
                        if "green" in fix_vals: fix_vals["green"] = g
                        if "blue" in fix_vals: fix_vals["blue"] = b
                        if "dimmer" in fix_vals and fix_vals["dimmer"] == 0:
                            fix_vals["dimmer"] = 255

                    if fix_id in self._programmer:
                        for ch_type, val in self._programmer[fix_id].items():
                            fix_vals[ch_type] = val

                    # Smart Channel Translation (Translates RGB preset values to Warm White/Cool White/Dimmer for non-RGB fixtures)
                    prof_ch_types = set(c.get("type", "") for c in channels)
                    has_rgb = any(c in prof_ch_types for c in ("red", "green", "blue"))
                    has_amber = "amber" in prof_ch_types
                    has_white = "white" in prof_ch_types
                    has_dimmer = "dimmer" in prof_ch_types

                    if not has_rgb:
                        r = fix_vals.get("red", 0)
                        g = fix_vals.get("green", 0)
                        b = fix_vals.get("blue", 0)
                        w = fix_vals.get("white", 0)
                        amb = fix_vals.get("amber", 0)
                        if r > 0 or g > 0 or b > 0:
                            warm_intensity = max(r, int(g * 0.85))
                            cool_intensity = max(w, b)
                            if has_amber and amb == 0:
                                fix_vals["amber"] = warm_intensity
                            if has_white and w == 0:
                                fix_vals["white"] = cool_intensity
                            if has_dimmer and fix_vals.get("dimmer", 0) == 0:
                                fix_vals["dimmer"] = max(r, g, b, w, amb, warm_intensity, cool_intensity)

                    # Auto-open dimmer & shutter if color/warmth is active and dimmer was 0,
                    # UNLESS the operator explicitly set dimmer to 0 in programmer!
                    explicit_dimmer = self._programmer.get(fix_id, {}).get("dimmer")
                    if explicit_dimmer is not None:
                        fix_vals["dimmer"] = explicit_dimmer
                        if explicit_dimmer == 0:
                            for c in ("red", "green", "blue", "white", "amber", "uv"):
                                if c in fix_vals:
                                    fix_vals[c] = 0
                    else:
                        has_color = any(fix_vals.get(c, 0) > 0 for c in ("red", "green", "blue", "white", "amber", "uv"))
                        if has_color:
                            if "dimmer" in fix_vals and fix_vals["dimmer"] == 0:
                                max_light = max(fix_vals.get(c, 0) for c in ("red", "green", "blue", "white", "amber", "uv"))
                                fix_vals["dimmer"] = max_light
                    # Auto-open mechanical shutter ONLY for actual moving heads with pan/tilt when dimmer > 0!
                    # When dimmer is 0 (or fixture is off/idle/blackout), shutter MUST stay 0 so moving heads do not activate or emit stray light!
                    has_pan_tilt = any(c.get("type") in ("pan", "tilt") for c in channels)
                    if "shutter" in fix_vals and has_pan_tilt:
                        dim_val = fix_vals.get("dimmer", 0)
                        if dim_val > 0:
                            if fix_vals["shutter"] == 0:
                                fix_vals["shutter"] = 255
                        else:
                            fix_vals["shutter"] = 0

                    # Linear Strobe Control (Global Strobe Master & Per-Fixture/Group Strobe)
                    # Linearly ramps blink frequency bit by bit from 0.5 Hz (slow pulse) to 20.0 Hz (fast strobe)
                    fix_strobe = fix_vals.get("strobe", 0)
                    active_strobe = max(self._strobe_master, fix_strobe)

                    if active_strobe > 0:
                        has_strobe_ch = any(c.get("type") in ("shutter", "strobe", "strobe_speed") for c in channels)
                        if has_strobe_ch:
                            # Hardware Strobe: Map 1-255 smoothly into active range (12 to 255)
                            hw_strobe = int(12 + (active_strobe / 255.0) * (255 - 12))
                            for ch_def in channels:
                                ct = ch_def.get("type", "")
                                if ct in ("shutter", "strobe", "strobe_speed"):
                                    fix_vals[ct] = hw_strobe
                        else:
                            # Software Strobe for 3ch PARs without hardware strobe chip:
                            # Frequency increases bit by bit from 0.5 Hz to 20.0 Hz
                            freq = 0.5 + (active_strobe / 255.0) * 19.5
                            is_on = (math.sin(2 * math.pi * freq * now) > 0.0)
                            if "dimmer" in fix_vals:
                                fix_vals["dimmer"] = fix_vals["dimmer"] if is_on else 0

                    # Locate override (5s full highlight)
                    if fix_id in self._locates:
                        if now < self._locates[fix_id]:
                            for ch_def in channels:
                                ct = ch_def.get("type", "")
                                if ct in ("dimmer", "shutter", "red", "green", "blue", "white", "amber", "uv"):
                                    fix_vals[ct] = 255
                                elif ct in ("strobe",):
                                    fix_vals[ct] = 0
                                elif ct in ("pan", "tilt"):
                                    fix_vals[ct] = 128
                        else:
                            self._locates.pop(fix_id, None)

                    dimmer_channel_indices = [idx for idx, c in enumerate(channels) if c.get("type") == "dimmer"]
                    is_multi_dimmer = len(dimmer_channel_indices) > 1

                    for i, ch in enumerate(channels):
                        ch_type = ch.get("type", "")
                        val = fix_vals.get(ch_type, 0)

                        # Support multi-cell fixtures (e.g. 4-cell matrix blinder or pixel battens)
                        if ch_type == "dimmer" and is_multi_dimmer:
                            cell_idx = dimmer_channel_indices.index(i)
                            if self.fx_engine.wave in ("dimmer_chase", "chase", "square_chase", "blinder_ripple", "heartbeat", "ramp_up_snap"):
                                cell_fx = self.fx_engine.get_offsets(fix_id, all_ids, cell_index=cell_idx)
                                if cell_fx["dimmer_override"] is not None:
                                    val = cell_fx["dimmer_override"]
                            elif f"dimmer_{cell_idx+1}" in fix_vals:
                                val = fix_vals[f"dimmer_{cell_idx+1}"]

                        addr = start_addr + i - 1
                        if 0 <= addr < DMX_UNIVERSE_SIZE:
                            pre_frame[addr] = max(0, min(255, val))
                            # Global Grand Master & Latching Dead Blackout (DBO) Scaling
                            grand_scalar = self._master / 255.0
                            if self._blackout:
                                # Latching Dead Blackout (DBO): Instant zero on all intensity/shutter channels
                                if ch_type in HTP_TYPES or ch_type in ("dimmer", "blinder", "shutter") or (not has_dimmer and ch_type in ("red", "green", "blue", "white", "amber", "uv")):
                                    out_val = 0
                                else:
                                    out_val = val
                            elif self._master == 0 and (ch_type in HTP_TYPES or ch_type in ("dimmer", "blinder") or (not has_dimmer and ch_type in ("red", "green", "blue", "white", "amber", "uv"))):
                                out_val = 0
                            elif has_dimmer:
                                if ch_type in HTP_TYPES or ch_type in ("dimmer", "blinder"):
                                    out_val = int(val * grand_scalar)
                                else:
                                    out_val = val
                            elif ch_type in ("red", "green", "blue", "white", "amber", "uv"):
                                # Fixture with no dedicated master dimmer: Grand Master scales active color intensity
                                fix_dim = self._programmer.get(fix_id, {}).get("dimmer", 255)
                                out_val = int(val * (fix_dim / 255.0) * grand_scalar)
                            else:
                                out_val = val
                            frame[addr] = max(0, min(255, out_val))

                # Direct DMX channel test overrides
                if self._direct_dmx:
                    for ch_num, val in self._direct_dmx.items():
                        if 1 <= ch_num <= DMX_UNIVERSE_SIZE:
                            pre_frame[ch_num - 1] = max(0, min(255, val))
                            if self._blackout:
                                frame[ch_num - 1] = 0
                            else:
                                frame[ch_num - 1] = max(0, min(255, val))

                self._pre_frame = pre_frame

            if not self._blind:
                self.dmx.set_frame(frame)

            elapsed = time.perf_counter() - start_t
            sleep_time = (1.0 / ENGINE_HZ) - elapsed
            if sleep_time > 0:
                time.sleep(sleep_time)
