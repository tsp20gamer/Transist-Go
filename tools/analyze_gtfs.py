#!/usr/bin/env python3
"""Audit local GTFS archives and optionally check a matched Reclaim RT JSON pair."""

import argparse
from collections import Counter
import csv
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile


def table(archive, members, name):
    member = members.get(name + ".txt")
    if member:
        with archive.open(member) as binary:
            with io.TextIOWrapper(binary, encoding="utf-8-sig", newline="") as stream:
                yield from csv.DictReader(stream)


def audit(path, vehicles, updates):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    with ZipFile(path) as archive:
        members = {Path(x).name.lower(): x for x in archive.namelist() if x.lower().endswith(".txt")}
        routes = {r["route_id"]: r for r in table(archive, members, "routes")}
        stops = {r["stop_id"]: r for r in table(archive, members, "stops")}
        trips = {r["trip_id"]: r for r in table(archive, members, "trips")}
        shape_ids = Counter(r["shape_id"] for r in table(archive, members, "shapes"))
        calendar = list(table(archive, members, "calendar"))
        service_ids = {r["service_id"] for r in calendar}
        calendar_date_ids = {r["service_id"] for r in table(archive, members, "calendar_dates")}
        wanted_pairs = {
            (u.get("trip", {}).get("tripId"), str(s.get("stopSequence")), s.get("stopId"))
            for u in updates for s in u.get("stopTimeUpdate", [])
        }
        found_pairs = set()
        errors = Counter()
        previous = {}
        for row in table(archive, members, "stop_times"):
            trip_id, stop_id = row["trip_id"], row["stop_id"]
            errors["stop_time_rows"] += 1
            errors["stop_time_unknown_trip"] += trip_id not in trips
            errors["stop_time_unknown_stop"] += stop_id not in stops
            key = (trip_id, row["stop_sequence"], stop_id)
            if key in wanted_pairs:
                found_pairs.add(key)
            arrival, departure = row.get("arrival_time", ""), row.get("departure_time", "")
            times = [sum(int(x) * unit for x, unit in zip(t.split(":"), (3600, 60, 1))) if t else None
                     for t in (arrival, departure)]
            a, d = times
            errors["stop_times_with_hour_ge_24"] += any(t is not None and t >= 86400 for t in times)
            errors["stop_times_departure_before_arrival"] += a is not None and d is not None and d < a
            earlier = previous.get(trip_id)
            errors["stop_times_backwards_in_file_sequence"] += (
                earlier is not None and a is not None and a < earlier[1]
                and int(row["stop_sequence"]) > earlier[0]
            )
            if d is not None or a is not None:
                previous[trip_id] = int(row["stop_sequence"]), d if d is not None else a

        result = {
            "archive": path.name,
            "bytes": path.stat().st_size,
            "sha256": digest.hexdigest(),
            "archive_members": archive.namelist(),
            "agency": list(table(archive, members, "agency")),
            "feed_info": list(table(archive, members, "feed_info")),
            "calendar": calendar,
            "calendar_dates_service_ids": len(calendar_date_ids),
            "routes": len(routes),
            "stops": len(stops),
            "trips": len(trips),
            "shape_ids": len(shape_ids),
            "shape_points": sum(shape_ids.values()),
            "table_sha256": {name: hashlib.sha256(archive.read(member)).hexdigest()
                             for name, member in members.items() if name in {"routes", "trips", "stops", "stop_times"}},
            "trips_with_shape_id": sum(bool(r.get("shape_id")) for r in trips.values()),
            "trips_with_resolved_shape": sum(r.get("shape_id") in shape_ids for r in trips.values()),
            "route_types": dict(Counter(r["route_type"] for r in routes.values())),
            "route_short_name_unique_nonempty": len({r["route_short_name"] for r in routes.values() if r.get("route_short_name")}),
            "trip_directions": dict(Counter(r.get("direction_id") or "missing" for r in trips.values())),
            "tgc_prefix": {k: sum(repr_id.startswith("tgc-") for repr_id in source)
                           for k, source in (("routes", routes), ("trips", trips), ("stops", stops))},
            "trip_unknown_route": sum(r["route_id"] not in routes for r in trips.values()),
            "trip_unknown_service": sum(r["service_id"] not in service_ids | calendar_date_ids for r in trips.values()),
            "stop_time_audit": dict(errors),
        }

        if vehicles or updates:
            joins = Counter()
            for key, records in (("vehicle", vehicles), ("update", updates)):
                for r in records:
                    desc = r.get("trip", {})
                    trip_id, route_id = desc.get("tripId"), desc.get("routeId")
                    joins[key + "_records"] += 1
                    if trip_id:
                        joins[key + "_has_trip"] += 1
                        joins[key + "_trip_in_static"] += trip_id in trips
                    if route_id:
                        joins[key + "_has_route"] += 1
                        joins[key + "_route_in_static"] += route_id in routes
                    if trip_id in trips and route_id:
                        joins[key + "_route_matches_trip"] += trips[trip_id]["route_id"] == route_id
                        joins[key + "_direction_from_static"] += trips[trip_id].get("direction_id") in {"0", "1"}
                    for s in r.get("stopTimeUpdate", []):
                        joins["update_stop_entries"] += 1
                        joins["update_stop_id_in_static"] += s.get("stopId") in stops
                        joins["update_trip_sequence_stop_match"] += (
                            trip_id, str(s.get("stopSequence")), s.get("stopId")
                        ) in found_pairs
            result["realtime_join"] = dict(joins)
        return result


def read_entities(path, key):
    if path is None:
        return []
    payload = json.loads(path.read_bytes())
    if payload.get("header", {}).get("incrementality") != "FULL_DATASET":
        raise ValueError(f"{path}: expected a full GTFS-RT JSON feed")
    return [r[key] for r in payload["entity"] if key in r]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", nargs="+", type=Path)
    parser.add_argument("--vehicles", type=Path)
    parser.add_argument("--updates", type=Path)
    opts = parser.parse_args()
    vehicles = read_entities(opts.vehicles, "vehicle")
    updates = read_entities(opts.updates, "tripUpdate")
    print(json.dumps([audit(p, vehicles, updates) for p in opts.archives], indent=2))


if __name__ == "__main__":
    main()
