"""
Copyright (c) 2026 Isuru Senavirathna. All rights reserved.
Proprietary software. See LICENSE for details.
Open-standard DMX512 and Art-Net lighting control platform.
"""
from __future__ import annotations
import os
import shutil
import sys
from pathlib import Path

VERSION = "1.0.0"

BASE_DIR = Path(__file__).resolve().parent
IS_FROZEN = bool(getattr(sys, "frozen", False))
RESOURCE_DIR = Path(getattr(sys, "_MEIPASS", BASE_DIR))


def _seed_packaged_storage(source_dir: Path, storage_dir: Path) -> None:
    storage_dir.mkdir(parents=True, exist_ok=True)
    for filename in ("fixtures.db", "profiles.json", "palettes.json"):
        source = source_dir / filename
        if not source.is_file():
            raise FileNotFoundError(f"Bundled storage resource is missing: {source}")
        destination = storage_dir / filename
        if not destination.exists():
            shutil.copy2(source, destination)


if IS_FROZEN:
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        STORAGE_DIR = Path(local_app_data) / "Radiance Lighting System" / "storage"
    else:
        STORAGE_DIR = Path.home() / "AppData" / "Local" / "Radiance Lighting System" / "storage"
    _seed_packaged_storage(RESOURCE_DIR / "storage", STORAGE_DIR)
else:
    STORAGE_DIR = BASE_DIR / "storage"

STATIC_DIR = RESOURCE_DIR / "static"
TEMPLATES_DIR = RESOURCE_DIR / "templates"
FIXTURES_DB_PATH = STORAGE_DIR / "fixtures.db"
PROFILES_PATH = STORAGE_DIR / "profiles.json"
PATCH_PATH = STORAGE_DIR / "patch.json"
PRESETS_PATH = STORAGE_DIR / "presets.json"
PALETTES_PATH = STORAGE_DIR / "palettes.json"
GROUPS_PATH = STORAGE_DIR / "groups.json"
CUSTOM_FX_PATH = STORAGE_DIR / "custom_fx.json"
SETUPS_DIR = STORAGE_DIR / "setups"
INTERFACE_CONFIG_PATH = STORAGE_DIR / "interface_config.json"

# DMX Output Driver: "both", "serial", "artnet", or "virtual" (offline simulation, sends nothing)
DMX_BACKEND = os.environ.get("DMX_BACKEND", "both").lower()

# Art-Net v4 UDP Broadcast Settings
ARTNET_BIND_IP = os.environ.get("ARTNET_BIND_IP", "0.0.0.0")
ARTNET_TARGET_IP = os.environ.get("ARTNET_TARGET_IP", "255.255.255.255")
ARTNET_PORT = int(os.environ.get("ARTNET_PORT", 6454))
ARTNET_NET = int(os.environ.get("ARTNET_NET", 0))          # 0-127
ARTNET_SUBNET = int(os.environ.get("ARTNET_SUBNET", 0))    # 0-15
ARTNET_UNIVERSE = int(os.environ.get("ARTNET_UNIVERSE", 0))# 0-15

# Serial / FTDI Settings
SERIAL_DEVICE_INDEX = int(os.environ.get("SERIAL_DEVICE_INDEX", 0))
SERIAL_BAUD = int(os.environ.get("SERIAL_BAUD", 250000))

# Deterministic Master Frame Clock: 33.0 Hz (30.3 ms tick)
ENGINE_FPS = float(os.environ.get("ENGINE_FPS", 33.0))
TICK_INTERVAL_SEC = 1.0 / ENGINE_FPS

# Grand Master and Blackout Defaults
GRAND_MASTER_DEFAULT = 255
STROBE_MASTER_DEFAULT = 0

# Standard ANSI/ESTA DMX512-A Channel Type Identifiers
STANDARD_CHANNEL_TYPES = {
    "dimmer",
    "shutter",
    "pan",
    "tilt",
    "pan_fine",
    "tilt_fine",
    "red",
    "green",
    "blue",
    "white",
    "amber",
    "uv",
    "color_wheel",
    "gobo",
    "prism",
    "prism_rot",
    "zoom",
    "focus",
    "macro",
    "speed",
    "reset",
    "lamp",
}
