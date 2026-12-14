"""
Copyright (c) 2026 Radiance Lighting System Project
Distributed under the terms of the MIT License.
Open-standard DMX512 and Art-Net lighting control platform.
"""
from __future__ import annotations
import json, logging, os, threading
from pathlib import Path
from typing import Optional, List, Dict, Any

logger = logging.getLogger("patch_manager")

STORAGE_DIR = Path(__file__).resolve().parent.parent / "storage"
PROFILES_PATH = STORAGE_DIR / "profiles.json"
PATCH_PATH = STORAGE_DIR / "patch.json"

class PatchManager:
    def __init__(self):
        self._profiles: Dict[str, Any] = {}
        self._fixtures: List[Dict[str, Any]] = []
        self._lock = threading.Lock()
        os.makedirs(STORAGE_DIR, exist_ok=True)
        self._load_profiles()
        self._load_patch()

    @property
    def profiles_file(self) -> Path:
        return PROFILES_PATH

    @property
    def patch_file(self) -> Path:
        return PATCH_PATH

    def reload_all(self):
        with self._lock:
            self._load_profiles()
            self._load_patch()

    def reload_profiles(self):
        with self._lock:
            self._load_profiles()


    def _load_profiles(self):
        if PROFILES_PATH.exists():
            try:
                with open(PROFILES_PATH, "r", encoding="utf-8") as f:
                    self._profiles = json.load(f)
            except Exception as e:
                logger.error(f"Failed to load profiles: {e}")

    def _load_patch(self):
        if PATCH_PATH.exists():
            try:
                with open(PATCH_PATH, "r", encoding="utf-8") as f:
                    self._fixtures = json.load(f)
            except Exception as e:
                logger.error(f"Failed to load patch: {e}")

    def _save_profiles(self):
        try:
            with open(PROFILES_PATH, "w", encoding="utf-8") as f:
                json.dump(self._profiles, f, indent=2)
        except Exception as e:
            logger.error(f"Failed to save profiles: {e}")

    def _save_patch(self):
        try:
            with open(PATCH_PATH, "w", encoding="utf-8") as f:
                json.dump(self._fixtures, f, indent=2)
        except Exception as e:
            logger.error(f"Failed to save patch: {e}")

    def get_profiles(self) -> Dict[str, Any]:
        with self._lock:
            return dict(self._profiles)

    def get_profile(self, profile_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            return self._profiles.get(profile_id)

    def add_profile(self, profile_id: str, profile_data: dict) -> bool:
        if "name" not in profile_data or "channel_count" not in profile_data or "channels" not in profile_data:
            return False
        with self._lock:
            self._profiles[profile_id] = profile_data
            self._save_profiles()
        return True

    def get_fixtures(self) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._fixtures)

    def get_fixture(self, fixture_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            for fix in self._fixtures:
                if fix.get("id") == fixture_id:
                    return fix
            return None

    def next_available_address(self, footprint: int) -> int:
        with self._lock:
            if not self._fixtures:
                return 1
            for addr in range(1, 513 - footprint):
                if not self._check_collision_unlocked(addr, footprint):
                    return addr
            return 1

    def find_collisions(self, start: int, footprint: int, exclude_id: str = None) -> List[Dict[str, Any]]:
        end = start + footprint - 1
        collided = []
        for fix in self._fixtures:
            if fix.get("id") == exclude_id:
                continue
            fix_start = fix.get("start_address", 1)
            prof = self._profiles.get(fix.get("profile_id", ""))
            if not prof:
                continue
            fix_footprint = prof.get("channel_count", 1)
            fix_end = fix_start + fix_footprint - 1
            if max(start, fix_start) <= min(end, fix_end):
                collided.append({
                    "id": fix.get("id"),
                    "name": fix.get("name", "Unknown"),
                    "start": fix_start,
                    "end": fix_end
                })
        return collided

    def _check_collision_unlocked(self, start: int, footprint: int, exclude_id: str = None) -> bool:
        return len(self.find_collisions(start, footprint, exclude_id)) > 0

    def _check_collision(self, start: int, footprint: int, exclude_id: str = None) -> bool:
        with self._lock:
            return self._check_collision_unlocked(start, footprint, exclude_id)

    def add_fixture(self, profile_id: str, name: str = None, start_address: int = None) -> Dict[str, Any]:
        with self._lock:
            if profile_id not in self._profiles:
                return {"error": f"Profile '{profile_id}' not found"}
            prof = self._profiles[profile_id]
            footprint = prof.get("channel_count", 1)
            
            if start_address is None:
                if not self._fixtures:
                    start_address = 1
                else:
                    for addr in range(1, 513 - footprint):
                        if not self._check_collision_unlocked(addr, footprint):
                            start_address = addr
                            break
                    else:
                        start_address = 1
            
            if not (1 <= start_address <= 512):
                return {"error": f"Start address {start_address} is invalid (must be 1–512)"}
                
            if start_address + footprint - 1 > 512:
                return {"error": f"Fixture footprint ({footprint} channels) starting at address {start_address} exceeds DMX universe limit (max 512)"}

            collisions = self.find_collisions(start_address, footprint)
            if collisions:
                coll_str = ", ".join(f"'{c['name']}' (channels {c['start']}–{c['end']})" for c in collisions)
                next_free = self.next_available_address(footprint)
                return {
                    "error": f"Address collision! Channels {start_address}–{start_address + footprint - 1} overlap with {coll_str}. Next available free address is {next_free}."
                }

            fix_id = f"fix-{len(self._fixtures) + 1}-{os.urandom(2).hex()}"
            fixture = {
                "id": fix_id,
                "profile_id": profile_id,
                "name": name or f"Fixture {len(self._fixtures) + 1}",
                "start_address": start_address
            }
            self._fixtures.append(fixture)
            self._save_patch()
            return {"success": True, "fixture": fixture}

    def clear_patch(self) -> bool:
        with self._lock:
            self._fixtures.clear()
            self._save_patch()
            return True

    def remove_fixture(self, fixture_id: str) -> bool:
        with self._lock:
            for i, fix in enumerate(self._fixtures):
                if fix.get("id") == fixture_id:
                    self._fixtures.pop(i)
                    self._save_patch()
                    return True
            return False

    def update_fixture(self, fixture_id: str, name: Optional[str] = None, profile_id: Optional[str] = None, start_address: Optional[int] = None) -> Dict[str, Any]:
        with self._lock:
            target_fix = None
            for fix in self._fixtures:
                if fix.get("id") == fixture_id:
                    target_fix = fix
                    break
            if not target_fix:
                return {"error": f"Fixture '{fixture_id}' not found"}

            new_profile_id = profile_id if profile_id else target_fix.get("profile_id")
            if new_profile_id not in self._profiles:
                return {"error": f"Profile '{new_profile_id}' not found"}

            prof = self._profiles[new_profile_id]
            footprint = prof.get("channel_count", 1)

            new_addr = start_address if start_address is not None else target_fix.get("start_address", 1)
            try:
                new_addr = int(new_addr)
            except (ValueError, TypeError):
                return {"error": f"Invalid start address '{new_addr}'"}

            if not (1 <= new_addr <= 512):
                return {"error": f"Start address {new_addr} is invalid (must be 1–512)"}

            if new_addr + footprint - 1 > 512:
                return {"error": f"Fixture footprint ({footprint} channels) starting at address {new_addr} exceeds DMX universe limit (max 512)"}

            collisions = self.find_collisions(new_addr, footprint, exclude_id=fixture_id)
            if collisions:
                coll_str = ", ".join(f"'{c['name']}' (channels {c['start']}–{c['end']})" for c in collisions)
                return {
                    "error": f"Address collision! Channels {new_addr}–{new_addr + footprint - 1} overlap with {coll_str}."
                }

            if name is not None and name.strip():
                target_fix["name"] = name.strip()
            target_fix["profile_id"] = new_profile_id
            target_fix["start_address"] = new_addr

            self._save_patch()
            return {"success": True, "fixture": target_fix}


    def get_fixture_resolved(self, fixture_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            for fix in self._fixtures:
                if fix.get("id") == fixture_id:
                    prof = self._profiles.get(fix.get("profile_id", ""))
                    resolved = dict(fix)
                    resolved["profile"] = prof
                    return resolved
            return None

    def get_all_resolved(self) -> List[Dict[str, Any]]:
        with self._lock:
            resolved = []
            for fix in self._fixtures:
                prof = self._profiles.get(fix.get("profile_id", ""))
                r = dict(fix)
                r["profile"] = prof
                if prof:
                    r["profile_name"] = prof.get("name", fix.get("profile_id", ""))
                    r["channel_count"] = prof.get("channel_count", 0)
                    r["channels"] = prof.get("channels", [])
                else:
                    r["profile_name"] = "Unknown"
                    r["channel_count"] = 0
                    r["channels"] = []
                resolved.append(r)
            return resolved
