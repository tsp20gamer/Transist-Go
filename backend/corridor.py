"""Dataset-backed local corridor inventory and timetable connections."""
import bisect
import json
import math
from collections import defaultdict
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path

from .db import ROOT, IST, active_services, connect

INVENTORY = ROOT / "data/corridor/inventory.json"
CANDIDATES = ["272GB", "272GS", "272I", "189M/272I", "227", "227G", "24S/273"]
TARGETS = {
    "Shapur Nagar": ("shapur nagar", "shahpur nagar"),
    "Jeedimetla": ("jeedimetla twd", "jeedimetla sub", "jeedimetla bus", "jeedimetla village"),
    "Suraram": ("suraram x road", "suraram colony", "suraram village", "suraram rajiv"),
    "Bahadurpally X Road": ("bahadurpally x road", "bahadur pally x road"),
    "Bahadurpally": ("bahadurpally twd",),
    "Maisammaguda": ("maisammaguda",),
    "Dulapally": ("doolapally village", "gandhi statue dulapally"),
    "Kompally": ("kompally twd",),
    "Cineplanet Kompally": ("cineplanet", "cine planet"),
}


def target_for(stop):
    name = " ".join(stop["stop_name"].lower().split())
    lat, lon = float(stop["stop_lat"]), float(stop["stop_lon"])
    if not (17.48 <= lat <= 17.60 and 78.39 <= lon <= 78.53):
        return None
    return next((target for target, aliases in TARGETS.items()
                 if any(name.startswith(alias) for alias in aliases)), None)


def build_inventory(db, day=None):
    day = day or datetime.now(IST).date()
    stops = {r["stop_id"]: dict(r) for r in db.execute("SELECT * FROM stops")}
    groups = {target: [] for target in TARGETS}
    for stop in stops.values():
        target = target_for(stop)
        if target:
            groups[target].append(stop)
    stop_group = {s["stop_id"]: name for name, rows in groups.items() for s in rows}
    identifiers = list(stop_group)
    placeholders = ",".join("?" for _ in identifiers)
    trip_ids = {r[0] for r in db.execute(
        f"SELECT DISTINCT trip_id FROM stop_times WHERE stop_id IN ({placeholders})", identifiers)}
    services = active_services(db, day)
    variants = {}
    trips = {}
    for tid in sorted(trip_ids):
        row = db.execute("""SELECT t.*,r.route_short_name,r.route_long_name FROM trips t
                          JOIN routes r USING(route_id) WHERE trip_id=?""", (tid,)).fetchone()
        t = dict(row)
        sequence = [dict(r) for r in db.execute("""SELECT st.stop_id,st.stop_sequence,st.arrival_time,
             st.departure_time,st.arrival_secs,st.departure_secs,s.stop_name,s.stop_lat,s.stop_lon
             FROM stop_times st JOIN stops s USING(stop_id)
             WHERE trip_id=? ORDER BY CAST(stop_sequence AS INTEGER)""", (tid,))]
        for stop in sequence:
            stop["target"] = stop_group.get(stop["stop_id"])
        hits = [s for s in sequence if s["target"]]
        t["stops"] = sequence
        t["targets"] = list(dict.fromkeys(s["target"] for s in hits))
        t["active_on_date"] = t["service_id"] in services
        trips[tid] = t
        variant = variants.setdefault(t["route_id"], {
            "route_id": t["route_id"], "name": t["route_short_name"],
            "description": t["route_long_name"], "trip_ids": [], "targets": set(),
        })
        variant["trip_ids"].append(tid)
        variant["targets"].update(t["targets"])
    for variant in variants.values():
        variant["targets"] = sorted(variant["targets"])
        variant["relevant"] = len(variant["targets"]) >= 2
    candidates = []
    for name in CANDIDATES:
        all_routes = [dict(r) for r in db.execute("SELECT * FROM routes WHERE upper(route_short_name)=?", (name,))]
        for route in all_routes:
            route["corridor_targets"] = variants.get(route["route_id"], {}).get("targets", [])
            route["eligible"] = len(route["corridor_targets"]) >= 2
            route["reason"] = "Ordered trip stop verification required for each requested journey" if route["eligible"] else "Fewer than two priority targets in this variant"
        candidates.append({"name": name, "found": bool(all_routes), "variants": all_routes})
    return {
        "name": "TransitGo Local", "generated_at": datetime.now(IST).isoformat(),
        "service_date": day.isoformat(), "dataset": dict(db.execute("SELECT key,value FROM metadata")),
        "targets": groups, "candidates": candidates, "variants": list(variants.values()), "trips": trips,
        "notes": [
            "Names are search targets, not a single route. Each directional stop is retained separately.",
            "Cineplanet has no exact named stop in this release. No stop or landmark coordinate is invented.",
            "Frequency, first and last buses are scheduled claims for the selected service date.",
        ],
    }


@lru_cache(maxsize=1)
def inventory():
    return json.loads(INVENTORY.read_text())


def ordered_calls(trip, origin, destination):
    stops = trip["stops"]
    return [(a, b) for a in stops for b in stops
            if a["stop_id"] == origin and b["stop_id"] == destination
            and int(a["stop_sequence"]) < int(b["stop_sequence"])]


def leg(trip, a, b, midnight):
    start = a["departure_secs"]
    end = b["arrival_secs"] if b["arrival_secs"] is not None else b["departure_secs"]
    if start is None or end is None or end < start:
        return None
    return {
        "trip_id": trip["trip_id"], "route_id": trip["route_id"], "route": trip["route_short_name"],
        "origin": a, "destination": b, "departure": start, "arrival": end,
        "departure_at": (midnight + timedelta(seconds=start)).isoformat(),
        "arrival_at": (midnight + timedelta(seconds=end)).isoformat(),
        "stops": [s for s in trip["stops"] if int(a["stop_sequence"]) <= int(s["stop_sequence"]) <= int(b["stop_sequence"])],
    }


def connections(db, origin, destination, day, after=0, allow_transfers=True):
    """Exact stop IDs and service day, one transfer at the same physical GTFS stop."""
    active = active_services(db, day)
    midnight = datetime.combine(day, datetime.min.time(), IST)
    trips = [t for t in inventory()["trips"].values() if t["service_id"] in active]
    direct = []
    first_legs, second_legs = defaultdict(list), defaultdict(list)
    for t in trips:
        for a, b in ordered_calls(t, origin, destination):
            item = leg(t, a, b, midnight)
            if item and item["departure"] >= after:
                direct.append(item)
        if not allow_transfers:
            continue
        origin_calls = [s for s in t["stops"] if s["stop_id"] == origin]
        destination_calls = [s for s in t["stops"] if s["stop_id"] == destination]
        for a in origin_calls:
            for b in t["stops"]:
                if int(b["stop_sequence"]) > int(a["stop_sequence"]):
                    item = leg(t, a, b, midnight)
                    if item and item["departure"] >= after:
                        first_legs[b["stop_id"]].append(item)
        for b in destination_calls:
            for a in t["stops"]:
                if int(a["stop_sequence"]) < int(b["stop_sequence"]):
                    item = leg(t, a, b, midnight)
                    if item:
                        second_legs[a["stop_id"]].append(item)
    direct.sort(key=lambda x: x["departure"])
    transfers = []
    for stop_id in first_legs.keys() & second_legs.keys():
        onward = sorted(second_legs[stop_id], key=lambda x: x["departure"])
        times = [x["departure"] for x in onward]
        for a in first_legs[stop_id]:
            index = bisect.bisect_left(times, a["arrival"] + 120)
            if index < len(onward):
                b = onward[index]
                wait = b["departure"] - a["arrival"]
                if wait <= 1800 and a["trip_id"] != b["trip_id"] and b["arrival"] > a["departure"]:
                    transfers.append({"legs": [a, b], "transfer_stop": a["destination"],
                                      "wait_seconds": wait, "arrival": b["arrival"]})
    # The same two trips can share several transfer stops. Keep one option
    # per trip pair, preferring the shortest scheduled wait.
    unique = {}
    for item in transfers:
        key = tuple(leg["trip_id"] for leg in item["legs"])
        if key not in unique or item["wait_seconds"] < unique[key]["wait_seconds"]:
            unique[key] = item
    transfers = list(unique.values())
    transfers.sort(key=lambda x: (x["arrival"], x["legs"][0]["departure"]))
    # Do not count duplicate scheduled departure times as extra frequency.
    times = sorted({x["departure"] for x in direct})
    gaps = sorted(b-a for a, b in zip(times, times[1:]))
    return {
        "service_date": day.isoformat(), "origin": origin, "destination": destination,
        "direct": direct[:100], "direct_total": len(direct), "transfers": transfers[:12],
        "summary": {"first": direct[0]["departure_at"] if direct else None,
                    "last": direct[-1]["departure_at"] if direct else None,
                    "unique_departures": len(times),
                    "median_headway_minutes": round(gaps[len(gaps)//2]/60, 1) if gaps else None},
        "transfer_policy": "Same stop_id; 2–30 minute scheduled transfer. Connection performance requires field validation.",
    }


def distance(a, b):
    lat1, lon1 = math.radians(float(a[1])), math.radians(float(a[0]))
    lat2, lon2 = math.radians(float(b[1])), math.radians(float(b[0]))
    value = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 12742000 * math.asin(min(1, math.sqrt(value)))


def approaching(vehicle, trip, stop_id):
    """Conservative stop-order projection; ambiguous/crossing paths stay unavailable."""
    if vehicle.get("lat") is None or vehicle.get("lon") is None or not vehicle.get("trip_id") == trip["trip_id"]:
        return None
    if vehicle.get("speed") is None or vehicle["speed"] <= 0 or vehicle.get("bearing") is None:
        return None
    p = [vehicle["lon"], vehicle["lat"]]
    stops = trip["stops"]
    target_indices = [i for i, s in enumerate(stops) if s["stop_id"] == stop_id]
    if len(target_indices) != 1:
        return None
    # A fresh vehicle fix is checked against the actual shape by the caller.
    segments = []
    for i, (a,b) in enumerate(zip(stops, stops[1:])):
        x1, y1 = float(a["stop_lon"]), float(a["stop_lat"])
        x2, y2 = float(b["stop_lon"]), float(b["stop_lat"])
        dx, dy = (x2-x1)*math.cos(math.radians(y1)), y2-y1
        px, py = (p[0]-x1)*math.cos(math.radians(y1)), p[1]-y1
        norm = dx*dx+dy*dy
        if not norm:
            continue
        fraction = max(0, min(1, (px*dx+py*dy)/norm))
        projected = [x1+(x2-x1)*fraction, y1+(y2-y1)*fraction]
        segments.append((distance(p,projected), i, fraction))
    if not segments:
        return None
    segments.sort()
    best = segments[0]
    if best[0] > 150 or (len(segments)>1 and segments[1][0]-best[0]<20 and abs(segments[1][1]-best[1])>1):
        return None
    a, b = stops[best[1]], stops[best[1]+1]
    dy = float(b["stop_lat"])-float(a["stop_lat"])
    dx = (float(b["stop_lon"])-float(a["stop_lon"]))*math.cos(math.radians(float(a["stop_lat"])))
    heading = math.degrees(math.atan2(dx,dy)) % 360
    if abs((vehicle["bearing"]-heading+180)%360-180) > 75:
        return None
    index = target_indices[0]
    if best[1] + best[2] >= index or index == 0:
        return None
    return {"approaching": True, "basis": "Estimated progress from reported GPS projected onto ordered stop segments",
            "next_stop": None, "target_stop_id": stop_id}


if __name__ == "__main__":
    with connect() as db:
        data = build_inventory(db)
    INVENTORY.parent.mkdir(parents=True, exist_ok=True)
    INVENTORY.write_text(json.dumps(data, separators=(",", ":")))
    print(json.dumps({"trips":len(data["trips"]), "variants":len(data["variants"]), "targets":{k:len(v) for k,v in data["targets"].items()}}))


def distance_to_shape(point, coordinates):
    """Distance to supplied line segments; the returned projection is never displayed."""
    if not coordinates:
        return float("inf")
    scale = math.cos(math.radians(point[1]))
    best = distance(point, coordinates[0])
    for a, b in zip(coordinates, coordinates[1:]):
        dx, dy = (b[0]-a[0])*scale, b[1]-a[1]
        px, py = (point[0]-a[0])*scale, point[1]-a[1]
        length = dx*dx+dy*dy
        fraction = max(0,min(1,(px*dx+py*dy)/length)) if length else 0
        projected = [a[0]+(b[0]-a[0])*fraction,a[1]+(b[1]-a[1])*fraction]
        best = min(best,distance(point,projected))
    return best
