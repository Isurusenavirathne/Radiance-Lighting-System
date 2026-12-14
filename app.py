"""
Copyright (c) 2026 Radiance Lighting System Project
Distributed under the terms of the MIT License.
Open-standard DMX512 and Art-Net lighting control platform.
"""
from __future__ import annotations
import asyncio, json, logging, os, re, time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Set, Dict, Any, Optional, List

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
import uvicorn

import config
from backend.dmx_hal import EnttecOpenDMX
from backend.engine import LightingEngine
from backend.patch_manager import PatchManager
from backend.groups_manager import GroupsManager
from backend.fixture_manager import FixtureManager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(name)-14s | %(levelname)-7s | %(message)s"
)
logger = logging.getLogger("app")

class SuppressInvalidHTTPFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        return "Invalid HTTP request" not in record.getMessage()

logging.getLogger("uvicorn.error").addFilter(SuppressInvalidHTTPFilter())

dmx: Optional[EnttecOpenDMX] = None
engine: Optional[LightingEngine] = None
patch_mgr: Optional[PatchManager] = None
groups_mgr: Optional[GroupsManager] = None
fixture_mgr: Optional[FixtureManager] = None

class ConnectionManager:
    def __init__(self):
        self.active_connections: Set[WebSocket] = set()

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.add(websocket)

    def disconnect(self, websocket: WebSocket):
        self.active_connections.discard(websocket)

    async def broadcast(self, message: dict):
        dead_connections = set()
        for connection in list(self.active_connections):  # snapshot: the set can change while we await
            try:
                await connection.send_json(message)
            except Exception:
                dead_connections.add(connection)
        for dead in dead_connections:
            self.disconnect(dead)

manager = ConnectionManager()

async def dmx_broadcast_loop():
    while True:
        try:
            if engine and dmx:
                frame = engine.get_frame()
                pre_frame = engine.get_pre_master_frame()
                await manager.broadcast({"type": "dmx_frame", "data": frame, "pre_data": pre_frame})
        except Exception as e:  # never let one bad frame kill the live monitor
            logger.error(f"DMX broadcast loop error (continuing): {e}")
        await asyncio.sleep(0.1)

async def status_broadcast_loop():
    while True:
        try:
            if engine and dmx:
                state = engine.get_state()
                state["connected"] = dmx.connected
                state["dmx_fps"] = round(dmx.fps, 1)
                state["backend"] = dmx.backend_name
                state["output_mode"] = getattr(dmx, "_mode", "artnet")
                await manager.broadcast({"type": "status", "data": state})
        except Exception as e:  # never let one bad status update kill the status feed
            logger.error(f"Status broadcast loop error (continuing): {e}")
        await asyncio.sleep(0.5)

@asynccontextmanager
async def lifespan(app: FastAPI):
    global dmx, engine, patch_mgr, groups_mgr, fixture_mgr
    
    # Silence harmless Windows WinError 10054 when browser tabs are refreshed
    try:
        loop = asyncio.get_running_loop()
        def _silence_winerror(lp, ctx):
            exc = ctx.get("exception")
            msg = ctx.get("message", "")
            err_str = f"{exc} {msg}"
            if isinstance(exc, (ConnectionResetError, OSError)) or any(code in err_str for code in ("10054", "64", "10053")):
                return
            lp.default_exception_handler(ctx)
        loop.set_exception_handler(_silence_winerror)
    except Exception:
        pass

    patch_mgr = PatchManager()
    groups_mgr = GroupsManager()
    fixture_mgr = FixtureManager()
    dmx = EnttecOpenDMX(0)
    engine = LightingEngine(dmx, patch_mgr)
    dmx.start()
    
    asyncio.create_task(dmx_broadcast_loop())
    asyncio.create_task(status_broadcast_loop())
    
    yield
    
    engine._running = False
    dmx.stop()

app = FastAPI(title="Radiance Lighting System", version=config.VERSION, lifespan=lifespan)

@app.middleware("http")
async def no_cache_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response

app.mount("/static", StaticFiles(directory="static"), name="static")

class PatchFixtureReq(BaseModel):
    profile_id: str
    name: Optional[str] = None
    start_address: Optional[int] = None

class UpdateFixtureReq(BaseModel):
    id: str
    name: Optional[str] = None
    profile_id: Optional[str] = None
    start_address: Optional[int] = None


class ProfileReq(BaseModel):
    id: str
    name: str
    manufacturer: str
    channel_count: int
    channels: list[dict]

class SceneReq(BaseModel):
    page: str
    scene_name: str
    fade_time: Optional[float] = None

class SwitchReq(BaseModel):
    switch_name: str
    active: bool

class MasterReq(BaseModel):
    value: int

class BlindReq(BaseModel):
    active: bool

class BlackoutReq(BaseModel):
    active: Optional[bool] = None

class FXReq(BaseModel):
    wave: str
    speed_bpm: float
    size: int
    phase_spread: float
    fixture_ids: Optional[List[str]] = None
    custom_def: Optional[Dict[str, Any]] = None

class CustomFXReq(BaseModel):
    id: Optional[str] = None
    name: str
    description: Optional[str] = ""
    category: Optional[str] = "movers"
    attribute: Optional[str] = "pan_tilt_2d"
    wave_primary: Optional[str] = "sin"
    wave_secondary: Optional[str] = "cos"
    phase_style: Optional[str] = "linear"
    speed_bpm: Optional[float] = 60.0
    size: Optional[int] = 50
    phase_spread: Optional[float] = 90.0
    duty_cycle: Optional[float] = 50.0
    color_a: Optional[str] = "#0044ff"
    color_b: Optional[str] = "#00f3ff"

class ProgrammerReq(BaseModel):
    fixture_id: str
    channels: Dict[str, int]

class UpdateCueReq(BaseModel):
    page: str
    scene_id: str
    label: str
    color: Optional[str] = "#58a6ff"
    fade_time: Optional[float] = 1.0
    is_switch: bool = False
    overwrite_look: bool = False
    scope: Optional[str] = "all_active"
    values: Optional[dict] = None
    fx: Optional[dict] = None

class ReorderReq(BaseModel):
    page: str
    order: List[str]
    is_switch: Optional[bool] = False

class InterfaceConfigReq(BaseModel):
    mode: str
    target_ip: Optional[str] = "255.255.255.255"
    port: Optional[int] = 6454
    net: Optional[int] = 0
    subnet: Optional[int] = 0
    universe: Optional[int] = 0
    serial_index: Optional[int] = 0
    com_port: Optional[str] = "AUTO"

@app.get("/")
def get_index():
    with open("templates/index.html", "r", encoding="utf-8") as f:
        return HTMLResponse(content=f.read())

@app.get("/api/patch")
def get_patch():
    return JSONResponse(patch_mgr.get_all_resolved())

@app.post("/api/patch")
def add_fixture(req: PatchFixtureReq):
    res = patch_mgr.add_fixture(req.profile_id, req.name, req.start_address)
    if "error" in res:
        return JSONResponse({"error": res["error"]}, status_code=400)
    return JSONResponse(res.get("fixture", res))

@app.post("/api/patch/update")
def update_fixture_post(req: UpdateFixtureReq):
    res = patch_mgr.update_fixture(req.id, req.name, req.profile_id, req.start_address)
    if "error" in res:
        return JSONResponse({"error": res["error"]}, status_code=400)
    return JSONResponse(res.get("fixture", res))

@app.put("/api/patch/{fixture_id}")
def update_fixture_put(fixture_id: str, req: UpdateFixtureReq):
    req_id = fixture_id or req.id
    res = patch_mgr.update_fixture(req_id, req.name, req.profile_id, req.start_address)
    if "error" in res:
        return JSONResponse({"error": res["error"]}, status_code=400)
    return JSONResponse(res.get("fixture", res))

@app.delete("/api/patch/all")
def clear_all_patch():
    patch_mgr.clear_patch()
    return JSONResponse({"success": True})

@app.delete("/api/patch/{fixture_id}")
def remove_fixture(fixture_id: str):
    if fixture_id == "all":
        patch_mgr.clear_patch()
        return JSONResponse({"success": True})
    success = patch_mgr.remove_fixture(fixture_id)
    return JSONResponse({"success": success})

@app.get("/api/profiles")
def get_profiles():
    return JSONResponse(patch_mgr.get_profiles())

@app.post("/api/profiles")
def add_profile(req: ProfileReq):
    success = patch_mgr.add_profile(req.id, req.model_dump())
    if not success:
        return JSONResponse({"error": "Failed to add profile"}, status_code=400)
    return JSONResponse({"success": True})

# -------------------------------------------------------------
# 🌐 Radiance Fixture Database (SQLite Open-Standard Engine)
# -------------------------------------------------------------
@app.get("/api/fixtures/status")
@app.get("/api/library/status")
def fixture_status():
    if not fixture_mgr:
        return JSONResponse({"available": False, "total_manufacturers": 0, "total_fixtures": 0})
    return JSONResponse(fixture_mgr.get_status())

@app.get("/api/fixtures/manufacturers")
@app.get("/api/library/manufacturers")
def fixture_manufacturers():
    if not fixture_mgr:
        return JSONResponse([])
    return JSONResponse(fixture_mgr.get_manufacturers())

@app.get("/api/fixtures/search")
@app.get("/api/library/search")
def fixture_search(q: str = "", category: str = "", mfg: str = "", limit: int = 50):
    if not fixture_mgr:
        return JSONResponse([])
    return JSONResponse(fixture_mgr.search_fixtures(query=q, category=category, manufacturer=mfg, limit=limit))

@app.get("/api/fixtures/{fixture_id}")
def fixture_details_by_id(fixture_id: int):
    if not fixture_mgr:
        return JSONResponse({"error": "Fixture database uninitialized"}, status_code=500)
    details = fixture_mgr.get_fixture_by_id(fixture_id)
    if not details:
        return JSONResponse({"error": f"Fixture ID {fixture_id} not found"}, status_code=404)
    return JSONResponse(details)

@app.get("/api/library/fixture")
def library_fixture_details(mfg: str, model: str):
    if not fixture_mgr:
        return JSONResponse({"error": "Fixture database uninitialized"}, status_code=500)
    matching = fixture_mgr.get_modes_for_model(mfg, model)
    if not matching:
        return JSONResponse({"error": "Fixture not found"}, status_code=404)

    modes = []
    for m in matching:
        prof = m.get("profile", {})
        modes.append({
            "id": m["id"],
            "mode_name": m["mode_name"],
            "channel_count": m["channel_count"],
            "category": m["category"],
            "channels": prof.get("channels", []),
            "pan_max": prof.get("pan_max", 540),
            "tilt_max": prof.get("tilt_max", 270),
            "beam_angle": prof.get("beam_angle", 15)
        })

    primary = matching[0]
    return JSONResponse({
        "id": primary["id"],
        "manufacturer": primary["manufacturer"],
        "model": primary["model"],
        "lamp_type": primary["category"],
        "modes": modes
    })

class CustomFixtureReq(BaseModel):
    manufacturer: str = "Custom"
    model: str
    mode_name: str = "Standard"
    category: str = "other"
    pan_max: int = 540
    tilt_max: int = 270
    beam_angle: int = 15
    channels: list[dict] = []

@app.post("/api/fixtures/custom")
def save_custom_fixture(req: CustomFixtureReq):
    if not fixture_mgr:
        return JSONResponse({"error": "Fixture database uninitialized"}, status_code=500)
    fix_id = fixture_mgr.save_custom_fixture(req.model_dump())
    if not fix_id:
        return JSONResponse({"error": "Failed to save custom fixture"}, status_code=500)
    return JSONResponse({"success": True, "fixture_id": fix_id})

class PatchFromDatabaseReq(BaseModel):
    fixture_id: int
    name: Optional[str] = None
    start_address: Optional[int] = None

@app.post("/api/fixtures/patch")
def patch_from_database(req: PatchFromDatabaseReq):
    if not fixture_mgr or not patch_mgr:
        return JSONResponse({"error": "Managers uninitialized"}, status_code=500)

    fix_record = fixture_mgr.get_fixture_by_id(req.fixture_id)
    if not fix_record:
        return JSONResponse({"error": f"Fixture ID {req.fixture_id} not found"}, status_code=404)

    prof = fix_record.get("profile", {})
    if "name" not in prof:  # add_profile() rejects profiles without a name
        prof["name"] = fix_record["model"]
    profile_id = prof.get("id") or f"FIX_{req.fixture_id}"
    patch_mgr.add_profile(profile_id, prof)

    name = req.name or f"{fix_record['manufacturer']} {fix_record['model']}"
    res = patch_mgr.add_fixture(profile_id=profile_id, name=name, start_address=req.start_address)
    return JSONResponse(res)

class LibraryImportReq(BaseModel):
    manufacturer: str
    model: str
    mode_index: int = 0
    patch_fixture: bool = False
    name: Optional[str] = None
    start_address: Optional[int] = None

@app.post("/api/library/import")
def library_import(req: LibraryImportReq):
    if not fixture_mgr or not patch_mgr:
        return JSONResponse({"error": "Managers uninitialized"}, status_code=500)
    
    matching = fixture_mgr.get_modes_for_model(req.manufacturer, req.model)
    if not matching:
        return JSONResponse({"error": f"Fixture '{req.model}' not found in database"}, status_code=404)
    
    idx = max(0, min(len(matching) - 1, req.mode_index))
    target = matching[idx]
    profile_def = target["profile"]
    profile_id = profile_def.get("id") or f"FIX_{target['id']}"
    if "name" not in profile_def:
        profile_def["name"] = target["model"]

    patch_mgr.add_profile(profile_id, profile_def)

    patched_fix = None
    if req.patch_fixture:
        fix_name = req.name or f"{req.manufacturer} {req.model}"
        patched_res = patch_mgr.add_fixture(
            profile_id=profile_id,
            name=fix_name,
            start_address=req.start_address
        )
        if "error" in patched_res:
            return JSONResponse({"success": True, "profile_id": profile_id, "patch_error": patched_res["error"]})
        patched_fix = patched_res.get("fixture", patched_res)

    return JSONResponse({
        "success": True,
        "profile_id": profile_id,
        "channel_count": target["channel_count"],
        "profile": profile_def,
        "patched": patched_fix
    })

class GroupReq(BaseModel):
    name: str
    fixture_ids: list[str] = []
    color: Optional[str] = "#58a6ff"

class UpdateGroupReq(BaseModel):
    id: str
    name: Optional[str] = None
    fixture_ids: Optional[list[str]] = None
    color: Optional[str] = "#58a6ff"

@app.get("/api/groups")
def get_groups_endpoint():
    if not groups_mgr:
        return JSONResponse([])
    return JSONResponse(groups_mgr.get_groups())

@app.post("/api/groups")
def create_group_endpoint(req: GroupReq):
    if not groups_mgr:
        return JSONResponse({"error": "Groups manager uninitialized"}, status_code=500)
    res = groups_mgr.add_group(req.name, req.fixture_ids, req.color)
    return JSONResponse(res)

@app.post("/api/groups/update")
def update_group_post_endpoint(req: UpdateGroupReq):
    if not groups_mgr:
        return JSONResponse({"error": "Groups manager uninitialized"}, status_code=500)
    res = groups_mgr.update_group(req.id, req.name, req.fixture_ids, req.color)
    if not res:
        return JSONResponse({"error": "Group not found"}, status_code=404)
    return JSONResponse(res)

@app.put("/api/groups/{group_id}")
def update_group_put_endpoint(group_id: str, req: UpdateGroupReq):
    if not groups_mgr:
        return JSONResponse({"error": "Groups manager uninitialized"}, status_code=500)
    gid = group_id or req.id
    res = groups_mgr.update_group(gid, req.name, req.fixture_ids, req.color)
    if not res:
        return JSONResponse({"error": "Group not found"}, status_code=404)
    return JSONResponse(res)

@app.delete("/api/groups/{group_id}")
def delete_group_endpoint(group_id: str):
    if not groups_mgr:
        return JSONResponse({"error": "Groups manager uninitialized"}, status_code=500)
    success = groups_mgr.delete_group(group_id)
    return JSONResponse({"success": success})

@app.get("/api/presets")
def get_presets():
    return JSONResponse(engine.get_presets())

@app.post("/api/presets/scene")
def activate_scene(req: SceneReq):
    engine.activate_scene(req.page, req.scene_name, req.fade_time)
    return JSONResponse({"success": True})

@app.post("/api/presets/scene/deactivate")
def deactivate_scene_endpoint(req: SceneReq):
    engine.deactivate_scene(req.page, req.scene_name, req.fade_time)
    return JSONResponse({"success": True})

@app.post("/api/presets/scene/toggle")
def toggle_scene_endpoint(req: SceneReq):
    is_active = engine.toggle_scene(req.page, req.scene_name, req.fade_time)
    return JSONResponse({"success": True, "active": is_active})

@app.post("/api/engine/clear_all")
def clear_all_endpoint():
    engine.clear_all()
    return JSONResponse({"success": True})

class CreatePageReq(BaseModel):
    page_id: str
    label: str
    fixture_ids: Optional[list[str]] = None

class UpdatePageReq(BaseModel):
    page_id: str
    label: str
    fixture_ids: list[str]

class RecordCueReq(BaseModel):
    page: str
    name: Optional[str] = None
    label: str
    color: Optional[str] = "#58a6ff"
    fade_time: Optional[float] = 1.0
    is_switch: bool = False
    scope: Optional[str] = "all_active"
    values: Optional[Dict[str, Dict[str, int]]] = None

@app.post("/api/presets/page")
def create_page(req: CreatePageReq):
    success = engine.add_page(req.page_id, req.label, req.fixture_ids)
    return JSONResponse({"success": success})

@app.post("/api/presets/page/update")
def update_page(req: UpdatePageReq):
    success = engine.update_page(req.page_id, req.label, req.fixture_ids)
    return JSONResponse({"success": success})

@app.delete("/api/presets/page/{page_id}")
def delete_page(page_id: str):
    if page_id == "_ALL":
        return JSONResponse({"error": "Cannot delete master page"}, status_code=400)
    success = engine.delete_page(page_id)
    return JSONResponse({"success": success})

@app.post("/api/presets/record")
def record_preset(req: RecordCueReq):
    fids = None
    programmer_only = (req.scope == "programmer_only")
    if req.scope == "all_active":
        page_data = engine.get_presets().get("pages", {}).get(req.page, {})
        page_fids = page_data.get("fixture_ids", [])
        if page_fids and len(page_fids) > 0:
            fids = page_fids
    
    if req.values:
        captured_values = req.values
    else:
        captured_values = engine.capture_current_look(fixture_ids=fids, programmer_only=programmer_only)
    
    cue_id = req.name
    if not cue_id or not cue_id.strip():
        base = req.label.strip().lower()
        cue_id = re.sub(r'[^a-zA-Z0-9_]+', '_', base).strip('_')
        if not cue_id:
            cue_id = f"cue_{int(time.time())}"

    success = engine.record_scene(
        page=req.page,
        scene_id=cue_id,
        label=req.label,
        color=req.color or ("#f85149" if req.is_switch else "#58a6ff"),
        fade_time=req.fade_time if req.fade_time is not None else 1.0,
        is_switch=req.is_switch,
        values=captured_values
    )
    return JSONResponse({
        "success": success,
        "page": req.page,
        "cue_id": cue_id,
        "is_switch": req.is_switch,
        "values": captured_values
    })

@app.delete("/api/presets/scene/{page_id}/{scene_name}")
def delete_scene_endpoint(page_id: str, scene_name: str, is_switch: bool = False):
    success = engine.delete_scene(page_id, scene_name, is_switch)
    return JSONResponse({"success": success})

@app.post("/api/presets/scene/update")
def update_scene_endpoint(req: UpdateCueReq):
    success = engine.update_scene(
        page=req.page,
        scene_id=req.scene_id,
        label=req.label,
        color=req.color,
        fade_time=req.fade_time,
        is_switch=req.is_switch,
        overwrite_look=req.overwrite_look,
        scope=req.scope,
        values=req.values,
        fx=req.fx
    )
    return JSONResponse({"success": success})

@app.post("/api/presets/reorder")
def reorder_presets_endpoint(req: ReorderReq):
    success = engine.reorder_cues(req.page, req.order, req.is_switch)
    return JSONResponse({"success": success})

@app.get("/api/engine/live_look")
def get_live_look(page: Optional[str] = None, scope: str = "all_active"):
    fids = None
    programmer_only = (scope == "programmer_only")
    if scope == "all_active" and page:
        page_data = engine.get_presets().get("pages", {}).get(page, {})
        page_fids = page_data.get("fixture_ids", [])
        if page_fids and len(page_fids) > 0:
            fids = page_fids
    vals = engine.capture_current_look(fixture_ids=fids, programmer_only=programmer_only)
    return JSONResponse(vals)

@app.post("/api/presets/switch")
def set_switch(req: SwitchReq):
    if req.active:
        engine.activate_switch(req.switch_name)
    else:
        engine.deactivate_switch(req.switch_name)
    return JSONResponse({"success": True})

@app.get("/api/palettes")
def get_palettes():
    return JSONResponse(engine.get_palettes())

@app.post("/api/locate/{fixture_id}")
def locate_fixture(fixture_id: str):
    fix = patch_mgr.get_fixture_resolved(fixture_id)
    if not fix:
        return JSONResponse({"error": "Fixture not found"}, status_code=404)
    engine.trigger_locate(fixture_id, 5.0)
    return JSONResponse({"success": True})

class DirectDMXReq(BaseModel):
    channel: int
    value: int

@app.post("/api/dmx/channel")
def set_direct_dmx(req: DirectDMXReq):
    engine.set_direct_dmx_channel(req.channel, req.value)
    return JSONResponse({"success": True})

@app.post("/api/dmx/clear")
def clear_direct_dmx():
    engine.clear_direct_dmx()
    return JSONResponse({"success": True})

@app.post("/api/dmx/all")
def set_all_dmx(req: MasterReq):
    engine.set_all_dmx_channels(req.value)
    return JSONResponse({"success": True})

@app.post("/api/engine/master")
def set_master(req: MasterReq):
    engine.set_master(req.value)
    return JSONResponse({"success": True})

@app.post("/api/engine/blackout")
def blackout_endpoint(req: Optional[BlackoutReq] = None):
    if req and req.active is not None:
        engine.set_blackout(req.active)
    else:
        engine.toggle_blackout()
    return JSONResponse({"success": True, "blackout": engine.is_blackout()})

@app.post("/api/engine/blind")
def set_blind(req: BlindReq):
    engine.set_blind(req.active)
    return JSONResponse({"success": True})

@app.post("/api/engine/fx")
def set_fx(req: FXReq):
    fids = req.fixture_ids if (req.fixture_ids and len(req.fixture_ids) > 0) else [f["id"] for f in patch_mgr.get_fixtures()]
    engine.configure_fx(fids, req.wave, req.speed_bpm, req.size, req.phase_spread, custom_def=req.custom_def)
    return JSONResponse({"success": True})

@app.post("/api/engine/fx/stop")
def stop_fx():
    engine.stop_fx()
    return JSONResponse({"success": True})

@app.get("/api/fx/custom")
def get_custom_fx():
    return JSONResponse(engine.get_custom_fx())

@app.post("/api/fx/custom")
def save_custom_fx(req: CustomFXReq):
    item = engine.save_custom_fx_item(req.model_dump())
    return JSONResponse({"success": True, "fx": item})

@app.delete("/api/fx/custom/{fx_id}")
def delete_custom_fx(fx_id: str):
    success = engine.delete_custom_fx_item(fx_id)
    return JSONResponse({"success": success})

@app.post("/api/fx/trigger")
def trigger_fx_http(req: FXReq):
    fids = req.fixture_ids if (req.fixture_ids and len(req.fixture_ids) > 0) else [f["id"] for f in patch_mgr.get_fixtures()]
    engine.configure_fx(fids, req.wave, req.speed_bpm, req.size, req.phase_spread, custom_def=req.custom_def)
    return JSONResponse({"success": True, "wave": req.wave})

@app.post("/api/engine/programmer")
def set_programmer(req: ProgrammerReq):
    engine.set_programmer(req.fixture_id, req.channels)
    return JSONResponse({"success": True})

@app.post("/api/engine/programmer/clear")
def clear_programmer():
    engine.clear_programmer()
    return JSONResponse({"success": True})

@app.post("/api/engine/reload")
def reload_engine():
    engine.reload_all()
    patch_mgr.reload_all()
    if groups_mgr:
        groups_mgr.reload_all()
    return JSONResponse({"success": True})

STORAGE_DIR = Path(__file__).resolve().parent / "storage"
SETUPS_DIR = STORAGE_DIR / "setups"
SETUPS_DIR.mkdir(parents=True, exist_ok=True)
PROFILES_PATH = STORAGE_DIR / "profiles.json"
PATCH_PATH = STORAGE_DIR / "patch.json"
PRESETS_PATH = STORAGE_DIR / "presets.json"
PALETTES_PATH = STORAGE_DIR / "palettes.json"
GROUPS_PATH = STORAGE_DIR / "groups.json"

class SaveSetupReq(BaseModel):
    name: str

class LoadSetupReq(BaseModel):
    filename: str

def _setup_path(filename: str) -> Optional[Path]:
    """Resolve a setup filename strictly inside SETUPS_DIR.
    Blocks path traversal ("../", absolute paths) and anything that is not a .json file."""
    name = Path(str(filename).replace("\\", "/")).name
    if not name or name in (".", "..") or not name.lower().endswith(".json"):
        return None
    candidate = (SETUPS_DIR / name).resolve()
    if candidate.parent != SETUPS_DIR.resolve():
        return None
    return candidate

class ImportShowfileReq(BaseModel):
    name: Optional[str] = "Imported Setup"
    patch: Optional[list] = None
    presets: Optional[dict] = None
    profiles: Optional[dict] = None
    palettes: Optional[dict] = None
    groups: Optional[list] = None

def get_current_showfile_data(name: str = "Current Showfile") -> dict:
    patch_data = patch_mgr.get_fixtures()
    presets_data = engine.get_presets()
    profiles_data = patch_mgr.get_profiles()
    palettes_data = engine.get_palettes()
    groups_data = groups_mgr.get_groups() if groups_mgr else []
    return {
        "version": "1.0",
        "name": name,
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "patch": patch_data,
        "presets": presets_data,
        "profiles": profiles_data,
        "palettes": palettes_data,
        "groups": groups_data
    }

def apply_showfile_data(data: dict) -> dict:
    if "patch" in data and isinstance(data["patch"], list):
        with open(PATCH_PATH, "w", encoding="utf-8") as f:
            json.dump(data["patch"], f, indent=2)
    if "presets" in data and isinstance(data["presets"], dict):
        with open(PRESETS_PATH, "w", encoding="utf-8") as f:
            json.dump(data["presets"], f, indent=2)
    if "profiles" in data and isinstance(data["profiles"], dict):
        with open(PROFILES_PATH, "w", encoding="utf-8") as f:
            json.dump(data["profiles"], f, indent=2)
    if "palettes" in data and isinstance(data["palettes"], dict):
        with open(PALETTES_PATH, "w", encoding="utf-8") as f:
            json.dump(data["palettes"], f, indent=2)
    if "groups" in data and isinstance(data["groups"], list):
        with open(GROUPS_PATH, "w", encoding="utf-8") as f:
            json.dump(data["groups"], f, indent=2)

    patch_mgr.reload_all()
    engine.reload_all()
    if groups_mgr:
        groups_mgr.reload_all()

    fixtures = patch_mgr.get_fixtures()
    presets = engine.get_presets()
    pages = presets.get("pages", {})
    total_cues = sum(len(p.get("scenes", {})) + len(p.get("switches", {})) for p in pages.values())

    return {
        "success": True,
        "fixture_count": len(fixtures),
        "page_count": len(pages),
        "cue_count": total_cues
    }

@app.get("/api/setup/export")
def export_setup():
    return JSONResponse(get_current_showfile_data())

@app.post("/api/setup/import")
def import_setup(req: ImportShowfileReq):
    data = req.model_dump()
    res = apply_showfile_data(data)
    return JSONResponse(res)

@app.get("/api/setups")
def list_setups():
    SETUPS_DIR.mkdir(parents=True, exist_ok=True)
    results = []
    for p in SETUPS_DIR.glob("*.json"):
        try:
            with open(p, "r", encoding="utf-8") as f:
                d = json.load(f)
                name = d.get("name", p.stem)
                created_at = d.get("created_at", time.ctime(p.stat().st_mtime))
                fixtures = d.get("patch", [])
                pages = d.get("presets", {}).get("pages", {})
                cue_count = sum(len(page.get("scenes", {})) + len(page.get("switches", {})) for page in pages.values())
                results.append({
                    "filename": p.name,
                    "name": name,
                    "created_at": created_at,
                    "fixture_count": len(fixtures) if isinstance(fixtures, list) else 0,
                    "page_count": len(pages) if isinstance(pages, dict) else 0,
                    "cue_count": cue_count,
                    "size_bytes": p.stat().st_size
                })
        except Exception as e:
            logger.error(f"Error reading setup {p.name}: {e}")
    results.sort(key=lambda x: x["created_at"], reverse=True)
    return JSONResponse(results)

@app.post("/api/setups/save")
def save_setup(req: SaveSetupReq):
    name = req.name.strip()
    if not name:
        return JSONResponse({"error": "Setup name cannot be empty"}, status_code=400)
    
    SETUPS_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r'[^\w\s-]', '', name).strip().replace(' ', '_') or "setup"
    filename = f"{safe_name}.json"
    file_path = SETUPS_DIR / filename

    data = get_current_showfile_data(name)
    try:
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        return JSONResponse({"success": True, "filename": filename, "name": name})
    except Exception as e:
        return JSONResponse({"error": f"Failed to save setup: {e}"}, status_code=500)

@app.post("/api/setups/load")
def load_setup(req: LoadSetupReq):
    filename = req.filename
    file_path = _setup_path(filename)
    if file_path is None or not file_path.exists():
        return JSONResponse({"error": f"Setup file '{filename}' not found"}, status_code=404)
    
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        res = apply_showfile_data(data)
        res["name"] = data.get("name", filename)
        return JSONResponse(res)
    except Exception as e:
        return JSONResponse({"error": f"Failed to load setup: {e}"}, status_code=500)

@app.delete("/api/setups/{filename}")
def delete_setup(filename: str):
    file_path = _setup_path(filename)
    if file_path is not None and file_path.exists():
        try:
            file_path.unlink()
            return JSONResponse({"success": True})
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)
    return JSONResponse({"error": "File not found"}, status_code=404)

# -------------------------------------------------------------
# 🔌 DMX Output Interface & Hardware Manager
# -------------------------------------------------------------
@app.get("/api/interface/status")
def get_interface_status():
    if not dmx:
        return JSONResponse({"error": "DMX HAL not initialized"}, status_code=500)
    return JSONResponse(dmx.get_interface_status())

@app.post("/api/interface/configure")
def configure_interface(req: InterfaceConfigReq):
    if not dmx:
        return JSONResponse({"error": "DMX HAL not initialized"}, status_code=500)
    status = dmx.configure_output(
        mode=req.mode,
        target_ip=req.target_ip or "255.255.255.255",
        port=req.port if req.port is not None else 6454,
        net=req.net if req.net is not None else 0,
        subnet=req.subnet if req.subnet is not None else 0,
        universe=req.universe if req.universe is not None else 0,
        serial_index=req.serial_index if req.serial_index is not None else 0,
        com_port=req.com_port or "AUTO"
    )
    return JSONResponse(status)

@app.post("/api/interface/test_packet")
def send_interface_test_packet():
    if not dmx:
        return JSONResponse({"error": "DMX HAL not initialized"}, status_code=500)
    res = dmx.send_test_packet()
    return JSONResponse(res)


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            try:
                msg = json.loads(data)
                mtype = msg.get("type")
                action = msg.get("action")

                if mtype in ("programmer_batch", "set_fixture_attributes") or action == "set_fixture_attributes":
                    fids = msg.get("fixture_ids", [])
                    attrs = msg.get("attributes", {})
                    channels = dict(attrs)
                    if "pan" in channels and isinstance(channels["pan"], (int, float)) and channels["pan"] > 255:
                        p = int(channels["pan"])
                        channels["pan"] = (p >> 8) & 0xFF
                        channels["pan_fine"] = p & 0xFF
                    if "tilt" in channels and isinstance(channels["tilt"], (int, float)) and channels["tilt"] > 255:
                        t = int(channels["tilt"])
                        channels["tilt"] = (t >> 8) & 0xFF
                        channels["tilt_fine"] = t & 0xFF
                    engine.set_programmer_batch(fids, channels)
                elif mtype == "programmer":
                    fid = msg.get("fixture_id")
                    channels = msg.get("channels") or {}
                    if fid and isinstance(channels, dict):
                        engine.set_programmer(fid, channels)
                elif mtype == "pan_tilt":
                    fid = msg["fixture_id"]
                    pan = msg.get("pan", 32768)
                    tilt = msg.get("tilt", 32768)
                    engine.set_programmer(fid, {"pan": (pan >> 8) & 0xff, "pan_fine": pan & 0xff, "tilt": (tilt >> 8) & 0xff, "tilt_fine": tilt & 0xff})
                elif mtype == "color":
                    fid = msg["fixture_id"]
                    c = {"red": int(msg.get("red", 0)), "green": int(msg.get("green", 0)), "blue": int(msg.get("blue", 0))}
                    if "white" in msg: c["white"] = int(msg["white"])
                    engine.set_programmer(fid, c)
                elif mtype == "dimmer":
                    fid = msg["fixture_id"]
                    engine.set_fixture_dimmer(fid, int(msg["value"]))
                elif mtype == "group_dimmer":
                    fids = msg.get("fixture_ids")
                    gid = msg.get("group_id")
                    val = int(msg.get("value", 0))
                    if not fids and gid and groups_mgr:
                        grp = groups_mgr.get_group(gid)
                        if grp:
                            fids = grp.get("fixture_ids", [])
                    if fids:
                        engine.set_group_dimmer(fids, val)
                elif mtype == "master":
                    engine.set_master(msg["value"])
                elif mtype == "scene":
                    fade = msg.get("fade_time")
                    if fade is not None:
                        try: fade = float(fade)
                        except (ValueError, TypeError): fade = None
                    engine.activate_scene(msg["page"], msg["name"], fade_time=fade)
                    state = engine.get_state()
                    state["connected"] = dmx.connected
                    state["dmx_fps"] = round(dmx.fps, 1)
                    await manager.broadcast({"type": "status", "data": state})
                elif mtype == "scene_deactivate":
                    fade = msg.get("fade_time")
                    if fade is not None:
                        try: fade = float(fade)
                        except (ValueError, TypeError): fade = None
                    engine.deactivate_scene(msg.get("page"), msg.get("name"), fade_time=fade)
                    state = engine.get_state()
                    state["connected"] = dmx.connected
                    state["dmx_fps"] = round(dmx.fps, 1)
                    await manager.broadcast({"type": "status", "data": state})
                elif mtype == "scene_toggle":
                    fade = msg.get("fade_time")
                    if fade is not None:
                        try: fade = float(fade)
                        except (ValueError, TypeError): fade = None
                    engine.toggle_scene(msg["page"], msg["name"], fade_time=fade)
                    state = engine.get_state()
                    state["connected"] = dmx.connected
                    state["dmx_fps"] = round(dmx.fps, 1)
                    await manager.broadcast({"type": "status", "data": state})
                elif mtype in ("clear_all", "all_clear"):
                    engine.clear_all()
                    state = engine.get_state()
                    state["connected"] = dmx.connected
                    state["dmx_fps"] = round(dmx.fps, 1)
                    await manager.broadcast({"type": "status", "data": state})
                elif mtype == "switch":
                    if msg.get("active", False):
                        engine.activate_switch(msg["name"])
                    else:
                        engine.deactivate_switch(msg["name"])
                elif mtype == "blackout":
                    if "active" in msg:
                        engine.set_blackout(bool(msg["active"]))
                    else:
                        engine.toggle_blackout()
                    state = engine.get_state()
                    state["connected"] = dmx.connected
                    state["dmx_fps"] = round(dmx.fps, 1)
                    await manager.broadcast({"type": "status", "data": state})
                elif mtype == "locate":
                    fid = msg["fixture_id"]
                    engine.trigger_locate(fid, 5.0)
                elif mtype == "direct_dmx":
                    ch = int(msg.get("channel", 1))
                    val = int(msg.get("value", 0))
                    engine.set_direct_dmx_channel(ch, val)
                elif mtype == "all_dmx":
                    val = int(msg.get("value", 255))
                    engine.set_all_dmx_channels(val)
                elif mtype == "clear_direct_dmx":
                    engine.clear_direct_dmx()
                elif mtype == "blind":
                    engine.set_blind(msg.get("active", False))
                elif mtype == "fx":
                    fids = msg.get("fixture_ids") or [f["id"] for f in patch_mgr.get_fixtures()]
                    engine.configure_fx(
                        fids,
                        msg["wave"],
                        float(msg.get("speed_bpm", 60)),
                        float(msg.get("size", 50)),
                        float(msg.get("phase_spread", 90)),
                        custom_def=msg.get("custom_def")
                    )
                elif mtype == "fx_speed":
                    engine.set_fx_speed(float(msg["value"]))
                elif mtype == "fx_size":
                    engine.set_fx_size(int(msg["value"]))
                elif mtype == "fx_phase":
                    engine.set_fx_phase(float(msg["value"]))
                elif mtype == "strobe_master":
                    engine.set_strobe_master(int(msg["value"]))
                elif mtype == "fx_stop":
                    engine.stop_fx()
                elif mtype == "programmer_clear":
                    engine.clear_programmer()
            except Exception as e:
                logger.error(f"WS error processing message: {e}")
    except WebSocketDisconnect:
        manager.disconnect(websocket)

if __name__ == "__main__":
    uvicorn.run("app:app", host="0.0.0.0", port=5000, log_level="info")
