from datetime import date, datetime
from functools import lru_cache
from importlib import import_module
import time

from fastapi import APIRouter, HTTPException, Request
from .corridor import inventory, connections, ordered_calls, approaching, distance, distance_to_shape
from .db import connect, active_services, IST
from .providers import StaticGTFSProvider, freshness

router = APIRouter(prefix="/api/local")


def context():
    return import_module("backend.app")


@router.get("/inventory")
def local_inventory():
    data = inventory()
    return {k: v for k, v in data.items() if k != "trips"}


@lru_cache(maxsize=128)
def cached_connections(origin, destination, day):
    with connect() as db:
        return connections(db, origin, destination, day)


@router.get("/connections")
def local_connections(origin: str, destination: str, day: date | None = None):
    ids = {s["stop_id"] for group in inventory()["targets"].values() for s in group}
    if origin not in ids or destination not in ids or origin == destination:
        raise HTTPException(400, "Select two different verified corridor stops")
    return cached_connections(origin, destination, day or datetime.now(IST).date())


@lru_cache(maxsize=128)
def shape_vertices(shape_id):
    with connect() as db:
        return [(float(p[0]),float(p[1])) for p in db.execute(
            "SELECT shape_pt_lon,shape_pt_lat FROM shapes WHERE shape_id=?", (shape_id,))]


def relevant_vehicles(provider, db, origin=None, destination=None):
    if not provider:
        return []
    provider.hydrate()
    matcher = StaticGTFSProvider(db)
    data = inventory()
    predictions = provider.predictions()
    active = active_services(db, datetime.now(IST).date())
    output = []
    for v in provider.vehicles.values():
        trip = data["trips"].get(v.get("trip_id"))
        if not trip or trip["service_id"] not in active or len(trip["targets"]) < 2 or not matcher.match(v):
            continue
        if origin and destination and not ordered_calls(trip, origin, destination):
            continue
        shape = shape_vertices(trip["shape_id"])
        if v["lat"] is None or v["lon"] is None:
            continue
        shape_distance = distance_to_shape([v["lon"],v["lat"]],shape)
        if shape_distance > 250:
            continue
        category, age = freshness(v.get("timestamp"))
        observed = {**v, "freshness": category, "age": age,
                    "match": matcher.match(v), "shape_distance_metres":round(shape_distance), "approach": None, "next_predicted_stop": None}
        allowed = {(s["stop_id"], int(s["stop_sequence"])): s for s in trip["stops"]}
        eta = [p for p in predictions if p["service_date"] == datetime.now(IST).strftime("%Y%m%d") and p["trip_id"] == trip["trip_id"]
               and str(p.get("vehicle_id")) == v["id"]
               and (p.get("stopId"), p.get("stopSequence")) in allowed]
        if category != "LIVE" or not provider.healthy() or not v.get("service_date"):
            eta = []
        else:
            eta = [p for p in eta if p["service_date"] == v["service_date"]]
        if eta:
            first = min(eta, key=lambda p: int(p["stopSequence"]))
            observed["next_predicted_stop"] = {**allowed[(first["stopId"], first["stopSequence"])],
                                               "predicted_at": first["predicted_at"]}
        if category == "LIVE" and provider.healthy() and origin and v["lat"] is not None and v["lon"] is not None:
            shape = shape_vertices(trip["shape_id"])
            # Require a supplied route shape and proximity to its sampled vertices.
            if shape and shape_distance <= 150:
                observed["approach"] = approaching(v, trip, origin)
        output.append(observed)
    return output




@router.get("/vehicles")
def local_vehicles(request: Request, origin: str | None = None, destination: str | None = None):
    parent = context()
    parent.private_access(request)
    with connect() as db:
        items = relevant_vehicles(parent.provider, db, origin, destination)
    return {"mode": "private" if parent.PRIVATE else "schedule", "vehicles": items,
            "live_available": bool(parent.provider and parent.provider.healthy()),
            "as_of": time.time()}
