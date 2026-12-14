"""
Copyright (c) 2026 Radiance Lighting System Project
Distributed under the terms of the MIT License.
Open-standard DMX512 and Art-Net lighting control platform.
"""
from __future__ import annotations
import json
import logging
import sqlite3
import threading
from pathlib import Path
from typing import Dict, List, Optional, Any

import config

logger = logging.getLogger("fixture_manager")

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
"""

class FixtureManager:
    """
    Open-standard SQLite Fixture Database Manager.
    Provides sub-5ms indexed lookups, profile retrieval, and custom profile persistence.
    """
    def __init__(self, db_path: Optional[Path] = None):
        self.db_path = db_path or getattr(config, "FIXTURES_DB_PATH", Path(__file__).resolve().parent.parent / "storage" / "fixtures.db")
        self._lock = threading.Lock()
        self._ensure_db()

    def _ensure_db(self):
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._get_connection() as conn:
            conn.executescript(SCHEMA_SQL)
            conn.commit()

    def _get_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = NORMAL")
        return conn

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            try:
                with self._get_connection() as conn:
                    cur = conn.cursor()
                    cur.execute("SELECT COUNT(*), COUNT(DISTINCT manufacturer) FROM fixtures")
                    row = cur.fetchone()
                    total_fixtures = row[0] if row else 0
                    total_mfgs = row[1] if row else 0
                    return {
                        "available": total_fixtures > 0,
                        "total_fixtures": total_fixtures,
                        "total_manufacturers": total_mfgs
                    }
            except Exception as e:
                logger.error(f"Error reading database status: {e}")
                return {"available": False, "total_fixtures": 0, "total_manufacturers": 0}

    def search_fixtures(
        self,
        query: str = "",
        category: str = "",
        manufacturer: str = "",
        limit: int = 50,
        group_models: bool = True
    ) -> List[Dict[str, Any]]:
        with self._lock:
            try:
                with self._get_connection() as conn:
                    cur = conn.cursor()
                    if group_models:
                        sql = """
                        SELECT MIN(id) AS id, manufacturer, model,
                               CASE WHEN COUNT(*) > 1 THEN COUNT(*) || ' modes' ELSE MIN(mode_name) END AS mode_name,
                               MIN(channel_count) AS channel_count,
                               category
                        FROM fixtures WHERE 1=1
                        """
                    else:
                        sql = "SELECT id, manufacturer, model, mode_name, channel_count, category FROM fixtures WHERE 1=1"
                    params: List[Any] = []

                    if query.strip():
                        term = f"%{query.strip()}%"
                        sql += " AND (model LIKE ? OR manufacturer LIKE ?)"
                        params.extend([term, term])

                    if category.strip() and category.lower() != "all":
                        sql += " AND category = ?"
                        params.append(category.strip().lower())

                    if manufacturer.strip():
                        sql += " AND manufacturer LIKE ?"
                        params.append(f"%{manufacturer.strip()}%")

                    if group_models:
                        sql += " GROUP BY manufacturer, model"

                    sql += " ORDER BY CASE WHEN manufacturer IN ('ADJ', 'American DJ', 'Chauvet', 'Chauvet DJ', 'Chauvet Professional', 'Martin', 'Robe', 'Elation', 'Cameo', 'Stairville', 'Clay Paky', 'Shehds', 'Generic') THEN 0 ELSE 1 END, manufacturer, model LIMIT ?"
                    params.append(limit)

                    cur.execute(sql, params)
                    rows = cur.fetchall()
                    return [dict(r) for r in rows]
            except Exception as e:
                logger.error(f"Error querying fixtures: {e}")
                return []

    def get_modes_for_model(self, manufacturer: str, model: str) -> List[Dict[str, Any]]:
        with self._lock:
            try:
                with self._get_connection() as conn:
                    cur = conn.cursor()
                    cur.execute(
                        "SELECT id, manufacturer, model, mode_name, channel_count, category, profile_json FROM fixtures WHERE manufacturer = ? AND model = ? ORDER BY channel_count ASC",
                        (manufacturer.strip(), model.strip())
                    )
                    rows = cur.fetchall()
                    if not rows:
                        cur.execute(
                            "SELECT id, manufacturer, model, mode_name, channel_count, category, profile_json FROM fixtures WHERE manufacturer LIKE ? AND model LIKE ? ORDER BY channel_count ASC",
                            (f"%{manufacturer.strip()}%", f"%{model.strip()}%")
                        )
                        rows = cur.fetchall()

                    res = []
                    for r in rows:
                        item = dict(r)
                        item["profile"] = json.loads(item["profile_json"])
                        res.append(item)
                    return res
            except Exception as e:
                logger.error(f"Error retrieving modes for {manufacturer} {model}: {e}")
                return []

    def get_fixture_by_id(self, fixture_id: int) -> Optional[Dict[str, Any]]:
        with self._lock:
            try:
                with self._get_connection() as conn:
                    cur = conn.cursor()
                    cur.execute("SELECT id, manufacturer, model, mode_name, channel_count, category, profile_json FROM fixtures WHERE id = ?", (fixture_id,))
                    row = cur.fetchone()
                    if not row:
                        return None
                    
                    data = dict(row)
                    data["profile"] = json.loads(data["profile_json"])
                    return data
            except Exception as e:
                logger.error(f"Error retrieving fixture {fixture_id}: {e}")
                return None

    def get_manufacturers(self) -> List[Dict[str, Any]]:
        with self._lock:
            try:
                with self._get_connection() as conn:
                    cur = conn.cursor()
                    cur.execute("SELECT manufacturer AS name, COUNT(*) AS count FROM fixtures GROUP BY manufacturer ORDER BY count DESC, name ASC")
                    rows = cur.fetchall()
                    return [dict(r) for r in rows]
            except Exception as e:
                logger.error(f"Error listing manufacturers: {e}")
                return []

    def save_custom_fixture(self, profile_data: Dict[str, Any]) -> Optional[int]:
        mfg = profile_data.get("manufacturer", "Custom").strip()
        model = profile_data.get("model", profile_data.get("name", "Custom Fixture")).strip()
        mode_name = profile_data.get("mode_name", "Standard").strip()
        channels = profile_data.get("channels", [])
        ch_count = profile_data.get("channel_count", len(channels))
        category = profile_data.get("category", "other").strip().lower()

        clean_data = {
            "id": f"CUSTOM_{mfg.upper()}_{model.upper()}_{ch_count}CH".replace(" ", "_"),
            "manufacturer": mfg,
            "model": model,
            "mode_name": mode_name,
            "channel_count": ch_count,
            "category": category,
            "pan_max": profile_data.get("pan_max", 540),
            "tilt_max": profile_data.get("tilt_max", 270),
            "beam_angle": profile_data.get("beam_angle", 15),
            "channels": channels
        }

        profile_json = json.dumps(clean_data)

        with self._lock:
            try:
                with self._get_connection() as conn:
                    cur = conn.cursor()
                    cur.execute(
                        "INSERT INTO fixtures (manufacturer, model, mode_name, channel_count, category, profile_json) VALUES (?, ?, ?, ?, ?, ?)",
                        (mfg, model, mode_name, ch_count, category, profile_json)
                    )
                    conn.commit()
                    inserted_id = cur.lastrowid
                    logger.info(f"Custom fixture saved with ID {inserted_id} ({mfg} {model})")
                    return inserted_id
            except Exception as e:
                logger.error(f"Failed to save custom fixture: {e}")
                return None
