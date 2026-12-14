"""
Copyright (c) 2026 Radiance Lighting System Project
Distributed under the terms of the MIT License.
Open-standard DMX512 and Art-Net lighting control platform.
"""
from __future__ import annotations
import os
from pathlib import Path

VERSION = "1.0.0"

BASE_DIR = Path(__file__).resolve().parent
STORAGE_DIR = BASE_DIR / "storage"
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
