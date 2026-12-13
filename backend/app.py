import asyncio
import math
import os
import time
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from .db import ROOT, connect, departures
from .providers import ReclaimProvider, StaticGTFSProvider, freshness, THRESHOLDS

PRIVATE = os.getenv("TRANSITGO_MODE", "schedule") == "private"
TOKEN = os.getenv("TRANSITGO_PILOT_TOKEN", "")
if PRIVATE and len(TOKEN) < 24:
    raise RuntimeError("Private evaluation requires TRANSITGO_PILOT_TOKEN with at least 24 characters")
provider = ReclaimProvider() if PRIVATE else None
if provider:
    from .shared_cache import LeaseOnlyCache
    provider.shared = LeaseOnlyCache(ROOT / "data/provider-coordination.sqlite")


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(provider.run()) if PRIVATE and provider else None
    intelligence_task = None
    if PRIVATE and os.getenv("TRANSITGO_EXPERIMENTAL", "0") == "1":
        from .intelligence.service import service
        processor = service()
        async def process_snapshots():
            while True:
                if provider.received_at:
                    await asyncio.to_thread(processor.observe_snapshot, dict(provider.vehicles), provider.received_at)
                await asyncio.sleep(5)
        intelligence_task = asyncio.create_task(process_snapshots())
    yield
    if intelligence_task:
        intelligence_task.cancel()
        await asyncio.gather(intelligence_task, return_exceptions=True)
    if task:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await provider.client.aclose()


app = FastAPI(title="TransitGo", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)
from .security import Hardening, error_response
if os.getenv("TRANSITGO_REQUEST_LOGS", "0") == "1":
    import logging
    logging.basicConfig(level=logging.INFO,format="%(message)s")
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
app.add_middleware(Hardening)

@app.exception_handler(StarletteHTTPException)
async def safe_http_error(request, exc):
    # No echoed identifiers, submitted values or upstream error bodies.
    return error_response(exc.status_code, request.state.request_id, headers=exc.headers)

@app.exception_handler(RequestValidationError)
async def safe_validation_error(request, exc):
    return error_response(422, request.state.request_id)

@app.get('/health/live')
def health_live():
    return {'status':'ok'}

@app.get('/health/ready')
def health_ready():
    try:
        with connect() as db:
            ready=bool(db.execute("SELECT value FROM metadata WHERE key='sha256'").fetchone())
    except Exception:
        ready=False
    if not ready:raise HTTPException(503,'Static dataset unavailable')
    return {'status':'ready','mode':'private' if PRIVATE else 'schedule'}


def private_access(request: Request):
    if not PRIVATE and provider is not None:
        raise HTTPException(503, "Operating mode requires a restart")
    if PRIVATE and not secrets.compare_digest(request.headers.get("X-Pilot-Token", "").encode(), TOKEN.encode()):
        raise HTTPException(401, "Private evaluation requires its access token")


def database():
    with connect() as db:
        yield db


def rows(cursor):
    return [dict(r) for r in cursor]


@app.get("/api/status")
def status(db=Depends(database), access=Depends(private_access)):
    counts = provider.distribution() if provider else {k: 0 for k in ("LIVE", "DELAYED", "STALE", "LAST KNOWN", "UNKNOWN")}
    matcher = StaticGTFSProvider(db)
    return {
        "mode": "private" if PRIVATE else "schedule", "thresholds": THRESHOLDS,
        "live_available": bool(provider and provider.healthy()),
        "circuit_state": provider.circuit_state if provider else "disabled",
        "attempts": provider.attempts if provider else 0,
        "successful_requests": provider.successes if provider else 0,
        "retry_seconds": provider.next_retry_seconds if provider else None,
        "total": len(provider.vehicles) if provider else 0, "freshness": counts,
        "matched": sum(bool(matcher.match(v)) for v in provider.vehicles.values()) if provider else 0,
        "predictions": len(provider.predictions()) if provider else 0,
        "retrieved_at": provider.received_at if provider else None,
        "last_success": provider.last_success if provider else None,
        "latency_ms": provider.latency_ms if provider else None,
        "failures": provider.failures if provider else 0, "error": provider.error if provider else None,
        "feed_time": provider.header_time if provider else None,
        "dataset": dict(db.execute("SELECT key,value FROM metadata")),
        "routes": db.execute("SELECT COUNT(*) FROM routes").fetchone()[0],
        "stops": db.execute("SELECT COUNT(*) FROM stops").fetchone()[0],
    }


@app.get("/api/search")
def search(q: str = Query("", max_length=80), kind: str = "all", db=Depends(database)):
    value = "%" + q.strip() + "%"
    result = []
    if kind in ("all", "routes"):
        result += [{**r, "kind": "route", "id": r["route_id"], "name": r["route_short_name"] or r["route_long_name"] or r["route_id"]}
                   for r in rows(db.execute("SELECT * FROM routes WHERE route_short_name LIKE ? OR route_long_name LIKE ? OR route_id LIKE ? LIMIT 35", (value, value, value)))]
    if kind in ("all", "stops"):
        result += [{**r, "kind": "stop", "id": r["stop_id"], "name": r["stop_name"]}
                   for r in rows(db.execute("SELECT * FROM stops WHERE stop_name LIKE ? LIMIT 35", (value,)))]
    if kind == "trips":
        result += [{**r, "kind": "trip", "id": r["trip_id"], "name": r.get("trip_headsign") or r["trip_id"]}
                   for r in rows(db.execute("SELECT * FROM trips WHERE trip_id LIKE ? OR trip_headsign LIKE ? LIMIT 35", (value, value)))]
    return result


@app.get("/api/stops/nearby")
def nearby(lat: float = Query(17.385, ge=-90, le=90), lon: float = Query(78.4867, ge=-180, le=180), db=Depends(database)):
    candidates = rows(db.execute("SELECT * FROM stops WHERE CAST(stop_lat AS REAL) BETWEEN ? AND ? AND CAST(stop_lon AS REAL) BETWEEN ? AND ?", (lat - .05, lat + .05, lon - .06, lon + .06)))
    for r in candidates:
        dlat, dlon = math.radians(float(r["stop_lat"]) - lat), math.radians(float(r["stop_lon"]) - lon)
        a = math.sin(dlat/2)**2 + math.cos(math.radians(lat))*math.cos(math.radians(float(r["stop_lat"])))*math.sin(dlon/2)**2
        r["distance_m"] = round(6371000 * 2 * math.asin(min(1, math.sqrt(a))))
    return sorted(candidates, key=lambda r: r["distance_m"])[:40]


@app.get("/api/stops/{stop_id}/departures")
def stop_departures(stop_id: str, request: Request, db=Depends(database), access=Depends(private_access)):
    scheduled = departures(db, stop_id)
    verified = {}
    if provider:
        from .api_v1 import arrivals
        for item in arrivals(request, stop_id, 30)["arrivals"]:
            prediction = item["provider_prediction"]
            if prediction:
                verified[(item["trip_id"],item["service_date"],item["stop_sequence"])] = prediction["predicted_arrival"]
    for row in scheduled:
        row["predicted_at"] = verified.get((row["trip_id"],row["service_date"],row["stop_sequence"]))
    return scheduled


@app.get("/api/trips/{trip_id}")
def trip(trip_id: str, db=Depends(database)):
    row = db.execute("SELECT * FROM trips WHERE trip_id=?", (trip_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Trip unavailable")
    stops = rows(db.execute("SELECT s.*,st.stop_sequence,st.arrival_time,st.departure_time FROM stop_times st JOIN stops s USING(stop_id) WHERE trip_id=? ORDER BY CAST(stop_sequence AS INTEGER)", (trip_id,)))
    shape = rows(db.execute("SELECT shape_pt_lon,shape_pt_lat FROM shapes WHERE shape_id=? ORDER BY CAST(shape_pt_sequence AS INTEGER)", (row["shape_id"],)))
    return {"trip": dict(row), "stops": stops, "coordinates": [[float(p["shape_pt_lon"]), float(p["shape_pt_lat"])] for p in shape]}


@app.get("/api/routes/{route_id}")
def route(route_id: str, db=Depends(database)):
    r = db.execute("SELECT * FROM routes WHERE route_id=?", (route_id,)).fetchone()
    if not r:
        raise HTTPException(404, "Route unavailable")
    trips = rows(db.execute("SELECT * FROM trips WHERE route_id=? LIMIT 60", (route_id,)))
    return {"route": dict(r), "trips": trips, "journey": trip(trips[0]["trip_id"], db) if trips else None}


@app.get("/api/vehicles")
def vehicles(categories: str = "LIVE", q: str = Query("", max_length=80), db=Depends(database), access=Depends(private_access)):
    if not provider:
        return []
    provider.hydrate()
    matcher = StaticGTFSProvider(db)
    output = []
    for v in provider.vehicles.values():
        label, age = freshness(v["timestamp"])
        if label not in categories.split(",") or v["lat"] is None or v["lon"] is None:
            continue
        if label == "LIVE" and not provider.healthy():
            continue
        if q and q.lower() not in f'{v["registration"]} {v["route_id"]}'.lower():
            continue
        match = matcher.match(v)
        output.append({**v, "freshness": label, "age": age, "match": match})
    return output


@app.get("/api/vehicles/{vehicle_id}")
def vehicle(vehicle_id: str, db=Depends(database), access=Depends(private_access)):
    if provider:
        provider.hydrate()
    v = provider.vehicles.get(vehicle_id) if provider else None
    if not v:
        raise HTTPException(404, "Vehicle unavailable")
    match = StaticGTFSProvider(db).match(v)
    predictions = [p for p in provider.predictions() if str(p.get("vehicle_id")) == vehicle_id and p["trip_id"] == v["trip_id"]
                   and v.get("service_date") and p["service_date"] == v["service_date"]]
    # Legacy clients use the same strict source/GPS/geometry eligibility as v1.
    if predictions:
        from .intelligence.service import service
        from .intelligence.gps import GPSProcessor
        from .planner_api import eligible_prediction
        matcher = service().matcher
        quality = matcher.associate(GPSProcessor().process(v), infer=False)
        static = matcher.trip(v["trip_id"]) if match else None
        if quality["association_method"] != "source_confirmed" or freshness(v["timestamp"])[0] != "LIVE" or not static:
            predictions = []
        else:
            from datetime import datetime
            from .db import IST
            day = datetime.strptime(v["service_date"], "%Y%m%d").date()
            midnight = datetime.combine(day,datetime.min.time(),IST).timestamp()
            coordinates = matcher.geometry.shape(static["shape_id"])[:,:2].tolist()
            valid = []
            for prediction in predictions:
                stop = next((s for s in static["stops"] if str(s["stop_sequence"])==str(prediction.get("stopSequence")) and s["stop_id"]==prediction.get("stopId")),None)
                if not stop or stop.get("arrival_secs") is None:continue
                leg = {"trip_id":v["trip_id"],"route_id":v["route_id"],"service_date":v["service_date"],"from_sequence":int(static["stops"][0]["stop_sequence"]),"to_sequence":int(stop["stop_sequence"]),"to":{"stop_id":stop["stop_id"]},"arrival":datetime.fromtimestamp(midnight+stop["arrival_secs"],IST).isoformat()}
                if eligible_prediction(v,prediction,leg,coordinates):valid.append(prediction)
            predictions = valid
    journey = trip(v["trip_id"], db) if match else None
    if journey:
        allowed = {(str(p.get("stopSequence")), p.get("stopId")): p["predicted_at"] for p in predictions}
        for stop in journey["stops"]:
            stop["predicted_at"] = allowed.get((stop["stop_sequence"], stop["stop_id"]))
    label, age = freshness(v["timestamp"])
    return {**v, "freshness": label, "age": age, "match": match, "journey": journey}


from .api_v1 import router as v1_router
app.include_router(v1_router)

from .planner_api import router as planner_router
app.include_router(planner_router)

from .local_api import router as local_router
app.include_router(local_router)
def platform_openapi():
    if app.openapi_schema:
        return app.openapi_schema
    from fastapi.openapi.utils import get_openapi
    schema = get_openapi(title="TransitGo", version="1.1", description="Schedule-first transport APIs. Private mode requires X-Pilot-Token for live/diagnostic/journey endpoints. Experimental predictions are not independently validated.", routes=app.routes)
    schema.setdefault("components", {}).setdefault("securitySchemes", {})["PilotToken"] = {"type":"apiKey","in":"header","name":"X-Pilot-Token","description":"User-generated private evaluation token; never embed in public clients or URLs."}
    for path, operations in schema["paths"].items():
        if path.startswith("/api/v1/") and ("vehicles" in path or "arrivals" in path or path.endswith("/status") or path == "/api/v1/journeys"):
            for operation in operations.values():
                if isinstance(operation, dict):operation["security"] = [{"PilotToken": []}] if PRIVATE else []
    schema['components']['schemas']['ApiError']={'type':'object','required':['api_version','error','detail'],'properties':{'api_version':{'const':'1'},'detail':{'type':'string'},'error':{'type':'object','required':['code','message','request_id'],'properties':{'code':{'type':'string'},'message':{'type':'string'},'request_id':{'type':'string'}}}}}
    for path, operations in schema['paths'].items():
        if path.startswith('/api/v1/'):
            for operation in operations.values():
                if isinstance(operation,dict):
                    for status in (400,401,404,422,429,500,503):
                        operation.setdefault('responses',{})[str(status)]={'description':'Safe TransitGo error; retry policy follows status/Retry-After.','content':{'application/json':{'schema':{'$ref':'#/components/schemas/ApiError'}}}}
    app.openapi_schema = schema
    return schema
app.openapi = platform_openapi

dist = ROOT / "frontend/dist"
if dist.exists():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}")
    def frontend(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "Unknown API route")
        target = (dist / path).resolve()
        if target.is_relative_to(dist.resolve()) and target.is_file():
            return FileResponse(target)
        return FileResponse(dist / "index.html")
