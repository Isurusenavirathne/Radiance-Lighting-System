"""
Copyright (c) 2026 Radiance Lighting System Project
Distributed under the terms of the MIT License.

Builds storage/fixtures.db from the Open Fixture Library (OFL) ONLY.

    python tools/build_fixture_database.py --download      # fetch the latest OFL, then build
    python tools/build_fixture_database.py                 # rebuild from the local data/ofl copy
    python tools/build_fixture_database.py --keep-custom   # keep fixtures you saved yourself

Open Fixture Library: https://github.com/OpenLightingProject/open-fixture-library
(MIT License, Copyright (c) 2017 Florian & Felix Edelmann - see NOTICE.md)
"""
from __future__ import annotations
import argparse
import datetime
import io
import json
import logging
import re
import shutil
import sqlite3
import sys
import urllib.request
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Any, Tuple

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)-7s | %(message)s")
logger = logging.getLogger("build_fixture_db")

ROOT_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = ROOT_DIR / "storage"
DEFAULT_DB_PATH = STORAGE_DIR / "fixtures.db"
DEFAULT_OFL_DIR = ROOT_DIR / "data" / "ofl"

OFL_REPO_URL = "https://github.com/OpenLightingProject/open-fixture-library"
OFL_ZIP_URL = OFL_REPO_URL + "/archive/refs/heads/master.zip"
RADIANCE_VERSION = "1.0.0"

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS fixtures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manufacturer TEXT NOT NULL,
    model TEXT NOT NULL,
    mode_name TEXT NOT NULL,
    channel_count INTEGER NOT NULL,
    category TEXT NOT NULL,
    profile_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mfr_model ON fixtures (manufacturer, model);
CREATE INDEX IF NOT EXISTS idx_category ON fixtures (category);
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


# ---------------------------------------------------------------------------
# OFL channel normalisation
# ---------------------------------------------------------------------------

def normalize_ofl_channel(ch_name: str, ch_def: Optional[Dict], is_fine: bool = False) -> str:
    n = ch_name.lower().strip()

    if is_fine:
        if "pan" in n: return "pan_fine"
        if "tilt" in n: return "tilt_fine"
        if "dimmer" in n or "intensity" in n: return "dimmer"
        if "red" in n: return "red"
        if "green" in n: return "green"
        if "blue" in n: return "blue"
        if "white" in n: return "white"
        return "macro"

    c_type = ""
    c_color = ""
    if ch_def:
        cap = ch_def.get("capability")
        caps = ch_def.get("capabilities", [])
        primary = cap or (caps[0] if caps else {})
        c_type = primary.get("type", "")
        c_color = (primary.get("color") or "").lower()

    if c_type in ("Pan", "PanContinuous"):
        return "pan_fine" if "fine" in n else "pan"
    if c_type in ("Tilt", "TiltContinuous"):
        return "tilt_fine" if "fine" in n else "tilt"
    if c_type == "Intensity":
        return "dimmer"
    if c_type == "ColorIntensity":
        if "red" in c_color or "red" in n: return "red"
        if "green" in c_color or "green" in n: return "green"
        if "blue" in c_color or "blue" in n: return "blue"
        if any(w in c_color or w in n for w in ("white", "cw", "ww", "warm", "cool")): return "white"
        if "amber" in c_color or "amber" in n: return "amber"
        if "uv" in c_color or "uv" in n: return "uv"
        return "color_wheel"
    if c_type in ("ShutterStrobe", "StrobeSpeed", "StrobeDuration"):
        return "shutter"
    if c_type in ("WheelSlot", "WheelRotation", "WheelShake", "WheelSlotRotation"):
        if "gobo" in n: return "gobo"
        if "color" in n: return "color_wheel"
        if "prism" in n: return "prism"
        return "macro"
    if c_type == "Prism": return "prism"
    if c_type == "PrismRotation": return "prism_rot"
    if c_type in ("Zoom", "BeamAngle"): return "zoom"
    if c_type == "Focus": return "focus"
    if c_type in ("PanTiltSpeed", "Speed", "EffectSpeed", "Time"): return "speed"
    if c_type == "Maintenance": return "reset"
    if c_type in ("ColorPreset", "ColorTemperature"): return "color_wheel"

    # Keyword fallbacks
    if "pan" in n and "fine" in n: return "pan_fine"
    if "tilt" in n and "fine" in n: return "tilt_fine"
    if "pan" in n: return "pan"
    if "tilt" in n: return "tilt"
    if "dimmer" in n or "intensity" in n or n == "master": return "dimmer"
    if "shutter" in n or "strobe" in n: return "shutter"
    if "red" in n: return "red"
    if "green" in n: return "green"
    if "blue" in n: return "blue"
    if any(w in n for w in ("white", "ww", "cw", "warm", "cool")): return "white"
    if "amber" in n: return "amber"
    if "uv" in n or "blacklight" in n: return "uv"
    if "gobo" in n: return "gobo"
    if "prism rot" in n or "prism_rot" in n: return "prism_rot"
    if "prism" in n: return "prism"
    if "zoom" in n: return "zoom"
    if "focus" in n: return "focus"
    if "speed" in n or "rate" in n: return "speed"
    if "reset" in n: return "reset"
    if "color" in n: return "color_wheel"

    return "macro"


def parse_angle(val_str: Any) -> Optional[float]:
    if not val_str:
        return None
    m = re.search(r"(-?\d+(?:\.\d+)?)", str(val_str))
    return float(m.group(1)) if m else None


def resolve_matrix_pixels(matrix_def: Dict, repeat_for: Any) -> List[str]:
    if isinstance(repeat_for, list):
        return [str(x) for x in repeat_for]

    if not matrix_def:
        return ["1"]

    pkeys = matrix_def.get("pixelKeys", [])
    flat_keys = []

    def flatten(elem):
        if isinstance(elem, list):
            for sub in elem:
                flatten(sub)
        elif elem is not None:
            flat_keys.append(str(elem))

    flatten(pkeys)
    if flat_keys:
        return flat_keys

    pgroups = matrix_def.get("pixelGroups", {})
    if isinstance(repeat_for, str) and repeat_for in pgroups:
        return [str(x) for x in pgroups[repeat_for]]

    return ["1"]


def determine_ofl_category(channels: List[Dict], raw_cats: List[str], model_name: str) -> str:
    m = model_name.lower()
    types = {ch["type"] for ch in channels}

    if "moving head" in raw_cats or "scanner" in raw_cats or ("pan" in types and "tilt" in types):
        return "moving_head"
    if "laser" in raw_cats or "laser" in m:
        return "laser"
    if "smoke" in raw_cats or "fog" in raw_cats or "hazer" in raw_cats or "fog" in m or "haze" in m:
        return "fog"
    if "blinder" in raw_cats or "blinder" in m:
        return "blinder"
    if any(c in raw_cats for c in ("color changer", "pixel bar", "strobe", "dimmer", "flower", "stand")):
        return "par"
    if any(t in types for t in ("red", "green", "blue", "white", "amber", "uv")):
        return "par"
    return "other"


# ---------------------------------------------------------------------------
# OFL download
# ---------------------------------------------------------------------------

def download_ofl(dest: Path) -> str:
    """Download the latest OFL snapshot from GitHub and unpack fixtures/ into `dest`.
    Returns the commit hash of the snapshot."""
    logger.info(f"Downloading latest Open Fixture Library from {OFL_ZIP_URL} ...")
    with urllib.request.urlopen(OFL_ZIP_URL, timeout=180) as resp:
        data = resp.read()

    zf = zipfile.ZipFile(io.BytesIO(data))
    commit = zf.comment.decode("utf-8", "ignore").strip() or "unknown"
    names = zf.namelist()
    root = names[0].split("/")[0]
    prefix = f"{root}/fixtures/"

    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True, exist_ok=True)
    dest_resolved = dest.resolve()

    count = 0
    for name in names:
        if not name.startswith(prefix) or name.endswith("/"):
            continue
        out_path = (dest / Path(*name[len(prefix):].split("/"))).resolve()
        if dest_resolved not in out_path.parents:  # zip-slip guard
            continue
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(zf.read(name))
        count += 1

    license_name = f"{root}/LICENSE"
    if license_name in names:
        (dest / "OFL-LICENSE.txt").write_bytes(zf.read(license_name))

    (dest / "SOURCE.txt").write_text(
        "Open Fixture Library snapshot used to build storage/fixtures.db\n"
        f"repository : {OFL_REPO_URL}\n"
        f"commit     : {commit}\n"
        f"downloaded : {datetime.date.today().isoformat()}\n"
        "license    : MIT (see OFL-LICENSE.txt)\n",
        encoding="utf-8",
    )
    logger.info(f"Unpacked {count} OFL files (commit {commit}) into {dest}")
    return commit


def read_source_info(ofl_dir: Path) -> Dict[str, str]:
    info: Dict[str, str] = {}
    src = ofl_dir / "SOURCE.txt"
    if src.exists():
        for line in src.read_text(encoding="utf-8").splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                info[k.strip()] = v.strip()
    return info


# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------

def init_database(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.executescript(SCHEMA_SQL)
    conn.commit()
    return conn


def read_custom_rows(db_path: Path) -> List[Tuple]:
    """Fixtures the user saved themselves through the profile builder (ids start with CUSTOM_)."""
    rows: List[Tuple] = []
    try:
        conn = sqlite3.connect(str(db_path))
        for mfg, model, mode, ch_count, cat, pj in conn.execute(
            "SELECT manufacturer, model, mode_name, channel_count, category, profile_json FROM fixtures"
        ):
            try:
                if str(json.loads(pj).get("id", "")).startswith("CUSTOM_"):
                    rows.append((mfg, model, mode, ch_count, cat, pj))
            except Exception:
                continue
        conn.close()
    except Exception as e:
        logger.warning(f"Could not read custom fixtures from old database: {e}")
    return rows


def remove_database_files(db_path: Path) -> None:
    for suffix in ("", "-wal", "-shm"):
        p = Path(str(db_path) + suffix)
        if p.exists():
            p.unlink()


def extract_ofl_fixtures(conn: sqlite3.Connection, ofl_dir: Path) -> int:
    """
    Extracts all fixtures and operating modes from the Open Fixture Library (OFL) dataset
    and compiles them into normalized SQLite profiles.
    """
    if not ofl_dir.exists() or not ofl_dir.is_dir():
        logger.error(f"OFL directory not found: {ofl_dir}  (run with --download)")
        return 0

    mfr_path = ofl_dir / "manufacturers.json"
    if not mfr_path.exists():
        logger.error(f"OFL manufacturers.json not found: {mfr_path}")
        return 0

    try:
        with open(mfr_path, "r", encoding="utf-8") as f:
            manufacturers = json.load(f)
    except Exception as e:
        logger.error(f"Failed to read OFL manufacturers.json: {e}")
        return 0

    cur = conn.cursor()
    total_modes = 0
    skipped = 0

    for mfr_key, mfr_data in manufacturers.items():
        if mfr_key.startswith("$") or not isinstance(mfr_data, dict):
            continue
        mfr_name = mfr_data.get("name", mfr_key)
        mfr_folder = ofl_dir / mfr_key
        if not mfr_folder.is_dir():
            continue

        for fix_path in sorted(mfr_folder.glob("*.json")):
            try:
                with open(fix_path, "r", encoding="utf-8") as f:
                    fix_data = json.load(f)

                model_name = fix_data.get("name", fix_path.stem)
                raw_cats = [c.lower() for c in fix_data.get("categories", [])]

                avail_ch = fix_data.get("availableChannels", {})
                template_ch = fix_data.get("templateChannels", {})
                matrix_def = fix_data.get("matrix", {})
                phys = fix_data.get("physical", {})

                # Pan / Tilt degrees
                pan_max = 540
                tilt_max = 270
                if "Pan" in avail_ch:
                    pcap = avail_ch["Pan"].get("capability", {})
                    s = parse_angle(pcap.get("angleStart"))
                    e = parse_angle(pcap.get("angleEnd"))
                    if s is not None and e is not None:
                        pan_max = int(abs(e - s))
                if "Tilt" in avail_ch:
                    tcap = avail_ch["Tilt"].get("capability", {})
                    s = parse_angle(tcap.get("angleStart"))
                    e = parse_angle(tcap.get("angleEnd"))
                    if s is not None and e is not None:
                        tilt_max = int(abs(e - s))
                if "panMax" in phys:
                    try: pan_max = int(phys["panMax"])
                    except (ValueError, TypeError): pass
                if "tiltMax" in phys:
                    try: tilt_max = int(phys["tiltMax"])
                    except (ValueError, TypeError): pass

                beam_angle = 15
                if "lens" in phys and "degreesMinMax" in phys["lens"]:
                    dm = phys["lens"]["degreesMinMax"]
                    if isinstance(dm, list) and len(dm) > 0:
                        try: beam_angle = int(dm[-1])
                        except (ValueError, TypeError): pass

                # Build channel lookup map including fine aliases
                ch_lookup = {}
                for ch_name, ch_def in avail_ch.items():
                    ch_lookup[ch_name] = (ch_name, ch_def, False)
                    for fine_alias in ch_def.get("fineChannelAliases", []):
                        ch_lookup[fine_alias] = (fine_alias, ch_def, True)

                # Process modes
                for mode_idx, mode in enumerate(fix_data.get("modes", [])):
                    mode_name = mode.get("name", f"Mode {mode_idx+1}").strip()
                    raw_channels = mode.get("channels", [])
                    expanded_channels = []

                    for ch_item in raw_channels:
                        if ch_item is None:
                            expanded_channels.append(("Reserved", None, False))
                        elif isinstance(ch_item, str):
                            if ch_item in ch_lookup:
                                expanded_channels.append(ch_lookup[ch_item])
                            else:
                                expanded_channels.append((ch_item, template_ch.get(ch_item), False))
                        elif isinstance(ch_item, dict) and ch_item.get("insert") == "matrixChannels":
                            repeat_for = ch_item.get("repeatFor", [])
                            pixel_keys = resolve_matrix_pixels(matrix_def, repeat_for)
                            tmpl_keys = ch_item.get("templateChannels", [])
                            ch_order = ch_item.get("channelOrder", "perPixel")

                            if ch_order == "perPixel":
                                for pkey in pixel_keys:
                                    for tmpl in tmpl_keys:
                                        inst_name = (tmpl or "Reserved").replace("$pixelKey", pkey)
                                        expanded_channels.append((inst_name, template_ch.get(tmpl), False))
                            else:
                                for tmpl in tmpl_keys:
                                    for pkey in pixel_keys:
                                        inst_name = (tmpl or "Reserved").replace("$pixelKey", pkey)
                                        expanded_channels.append((inst_name, template_ch.get(tmpl), False))
                        else:
                            expanded_channels.append((str(ch_item), None, False))

                    ch_count = len(expanded_channels)
                    if ch_count == 0:
                        continue

                    norm_channels = []
                    for ch_idx, (cname, cdef, is_fine) in enumerate(expanded_channels):
                        norm_type = normalize_ofl_channel(cname, cdef, is_fine)
                        def_val = 0
                        if norm_type in ("pan", "tilt"):
                            def_val = 128
                        elif norm_type == "shutter":
                            def_val = 255
                        elif norm_type == "dimmer":
                            def_val = 0

                        norm_channels.append({
                            "offset": ch_idx,
                            "name": cname,
                            "type": norm_type,
                            "default_value": def_val,
                            "min": 0,
                            "max": 255
                        })

                    cat = determine_ofl_category(norm_channels, raw_cats, model_name)

                    clean_mfr = re.sub(r'[^A-Z0-9]+', '_', mfr_name.upper()).strip('_')
                    clean_model = re.sub(r'[^A-Z0-9]+', '_', model_name.upper()).strip('_')
                    clean_mode = re.sub(r'[^A-Z0-9]+', '_', mode_name.upper()).strip('_')
                    prof_id = f"OFL_{clean_mfr}_{clean_model}_{clean_mode}_{ch_count}CH"

                    profile_json = json.dumps({
                        "id": prof_id,
                        "name": model_name,
                        "manufacturer": mfr_name,
                        "model": model_name,
                        "mode_name": mode_name,
                        "channel_count": ch_count,
                        "category": cat,
                        "pan_max": pan_max,
                        "tilt_max": tilt_max,
                        "beam_angle": beam_angle,
                        "channels": norm_channels
                    })

                    cur.execute(
                        "INSERT INTO fixtures (manufacturer, model, mode_name, channel_count, category, profile_json) VALUES (?, ?, ?, ?, ?, ?)",
                        (mfr_name, model_name, mode_name, ch_count, cat, profile_json)
                    )
                    total_modes += 1

            except Exception as e:
                skipped += 1
                logger.warning(f"Skipping {fix_path.name}: {e}")
                continue

    conn.commit()
    logger.info(f"Extracted and indexed {total_modes} modes from the Open Fixture Library"
                + (f" ({skipped} fixture files skipped)" if skipped else "") + ".")
    return total_modes


def write_meta(conn: sqlite3.Connection, commit: str, ofl_modes: int) -> None:
    meta = {
        "source": "Open Fixture Library",
        "source_url": OFL_REPO_URL,
        "source_license": "MIT",
        "ofl_commit": commit,
        "ofl_modes": str(ofl_modes),
        "built_at": datetime.datetime.now().isoformat(timespec="seconds"),
        "radiance_version": RADIANCE_VERSION,
    }
    conn.executemany("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", list(meta.items()))
    conn.commit()


def verify_ofl_only(conn: sqlite3.Connection) -> Tuple[bool, int]:
    """Provenance audit: every row must be an OFL profile (or a user-saved CUSTOM_ fixture)."""
    bad = 0
    for (pj,) in conn.execute("SELECT profile_json FROM fixtures"):
        try:
            pid = str(json.loads(pj).get("id", ""))
        except Exception:
            pid = ""
        if not (pid.startswith("OFL_") or pid.startswith("CUSTOM_")):
            bad += 1
    return bad == 0, bad


def main():
    parser = argparse.ArgumentParser(description="Build the Radiance fixture database (SQLite) from the Open Fixture Library")
    parser.add_argument("--db-path", default=str(DEFAULT_DB_PATH), help="Target SQLite file path")
    parser.add_argument("--ofl-dir", default=str(DEFAULT_OFL_DIR), help="Folder holding the OFL fixtures (manufacturers.json + one folder per manufacturer)")
    parser.add_argument("--download", action="store_true", help="Download the latest Open Fixture Library snapshot first")
    parser.add_argument("--keep-custom", action="store_true", help="Carry over fixtures you saved yourself (CUSTOM_ ids) into the rebuilt database")
    args = parser.parse_args()

    db_path = Path(args.db_path)
    ofl_dir = Path(args.ofl_dir)

    if args.download:
        try:
            commit = download_ofl(ofl_dir)
        except Exception as e:
            logger.error(f"Download failed: {e}")
            sys.exit(1)
    else:
        commit = read_source_info(ofl_dir).get("commit", "unknown")

    custom_rows: List[Tuple] = []
    if db_path.exists():
        if args.keep_custom:
            custom_rows = read_custom_rows(db_path)
        try:
            remove_database_files(db_path)
        except PermissionError:
            logger.error("Cannot replace the database because it is in use. Close the Radiance console and try again.")
            sys.exit(1)

    conn = init_database(db_path)
    ofl_count = extract_ofl_fixtures(conn, ofl_dir)
    if ofl_count == 0:
        conn.close()
        logger.error("No fixtures were built - check the OFL folder or run with --download.")
        sys.exit(1)

    if custom_rows:
        conn.executemany(
            "INSERT INTO fixtures (manufacturer, model, mode_name, channel_count, category, profile_json) VALUES (?, ?, ?, ?, ?, ?)",
            custom_rows,
        )
        conn.commit()
        logger.info(f"Kept {len(custom_rows)} custom fixture(s) you saved earlier.")

    write_meta(conn, commit, ofl_count)

    total_modes, total_mfgs, total_models = conn.execute(
        "SELECT COUNT(*), COUNT(DISTINCT manufacturer), COUNT(DISTINCT model) FROM fixtures"
    ).fetchone()
    ok, bad = verify_ofl_only(conn)
    conn.close()

    logger.info(f"SUCCESS: Radiance fixture database built at {db_path} - {total_modes} modes "
                f"({total_models} models, {total_mfgs} manufacturers), OFL commit {commit}.")
    if ok:
        logger.info("PROVENANCE CHECK PASSED: every fixture comes from the Open Fixture Library (or is your own custom fixture).")
    else:
        logger.error(f"PROVENANCE CHECK FAILED: {bad} row(s) are not OFL fixtures.")
        sys.exit(2)


if __name__ == "__main__":
    main()
