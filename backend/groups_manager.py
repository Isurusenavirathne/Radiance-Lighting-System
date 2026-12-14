"""
Copyright (c) 2026 Radiance Lighting System Project
Distributed under the terms of the MIT License.
Open-standard DMX512 and Art-Net lighting control platform.
"""
from __future__ import annotations
import json
import logging
import threading
import uuid
from pathlib import Path
from typing import List, Dict, Any, Optional

logger = logging.getLogger("groups_manager")

STORAGE_DIR = Path(__file__).resolve().parent.parent / "storage"
GROUPS_PATH = STORAGE_DIR / "groups.json"
PATCH_PATH = STORAGE_DIR / "patch.json"

class GroupsManager:
    def __init__(self):
        self._lock = threading.Lock()
        self._groups: List[Dict[str, Any]] = []
        STORAGE_DIR.mkdir(parents=True, exist_ok=True)
        self._load_groups()

    def _load_groups(self):
        with self._lock:
            if GROUPS_PATH.exists():
                try:
                    with open(GROUPS_PATH, "r", encoding="utf-8") as f:
                        self._groups = json.load(f)
                        return
                except Exception as e:
                    logger.error(f"Failed to load groups: {e}")

            # Create default seed group if none exists
            fixture_ids = []
            if PATCH_PATH.exists():
                try:
                    with open(PATCH_PATH, "r", encoding="utf-8") as pf:
                        patch = json.load(pf)
                        fixture_ids = [fix["id"] for fix in patch if "id" in fix]
                except Exception:
                    pass

            self._groups = [
                {
                    "id": "grp-all",
                    "name": "All Fixtures",
                    "fixture_ids": fixture_ids,
                    "color": "#58a6ff"
                }
            ]
            self._save_groups_unlocked()

    def _save_groups_unlocked(self):
        try:
            with open(GROUPS_PATH, "w", encoding="utf-8") as f:
                json.dump(self._groups, f, indent=2)
        except Exception as e:
            logger.error(f"Failed to save groups: {e}")

    def _get_patched_fixture_ids(self) -> Optional[set]:
        if PATCH_PATH.exists():
            try:
                with open(PATCH_PATH, "r", encoding="utf-8") as pf:
                    patch = json.load(pf)
                    return set(fix["id"] for fix in patch if "id" in fix)
            except Exception:
                pass
        return None

    def get_groups(self) -> List[Dict[str, Any]]:
        with self._lock:
            valid_ids = self._get_patched_fixture_ids()
            if valid_ids is not None:
                modified = False
                for g in self._groups:
                    orig_fids = g.get("fixture_ids", [])
                    cleaned = [fid for fid in orig_fids if fid in valid_ids]
                    if len(cleaned) != len(orig_fids):
                        g["fixture_ids"] = cleaned
                        modified = True
                if modified:
                    self._save_groups_unlocked()
            return [dict(g) for g in self._groups]

    def get_group(self, group_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            for g in self._groups:
                if g.get("id") == group_id:
                    return dict(g)
            return None

    def add_group(self, name: str, fixture_ids: List[str], color: str = "#58a6ff") -> Dict[str, Any]:
        with self._lock:
            group_id = f"grp-{uuid.uuid4().hex[:6]}"
            new_grp = {
                "id": group_id,
                "name": name.strip() or f"Group {len(self._groups) + 1}",
                "fixture_ids": list(fixture_ids or []),
                "color": color or "#58a6ff"
            }
            self._groups.append(new_grp)
            self._save_groups_unlocked()
            return dict(new_grp)

    def update_group(self, group_id: str, name: Optional[str] = None, fixture_ids: Optional[List[str]] = None, color: Optional[str] = None) -> Optional[Dict[str, Any]]:
        with self._lock:
            for g in self._groups:
                if g.get("id") == group_id:
                    if name is not None and name.strip():
                        g["name"] = name.strip()
                    if fixture_ids is not None:
                        g["fixture_ids"] = list(fixture_ids)
                    if color is not None:
                        g["color"] = color
                    self._save_groups_unlocked()
                    return dict(g)
            return None

    def delete_group(self, group_id: str) -> bool:
        with self._lock:
            initial_len = len(self._groups)
            self._groups = [g for g in self._groups if g.get("id") != group_id]
            if len(self._groups) < initial_len:
                self._save_groups_unlocked()
                return True
            return False

    def reload_all(self):
        self._load_groups()

    def set_groups(self, groups_list: List[Dict[str, Any]]):
        with self._lock:
            self._groups = list(groups_list)
            self._save_groups_unlocked()
