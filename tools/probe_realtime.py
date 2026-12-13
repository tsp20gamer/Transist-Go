#!/usr/bin/env python3
"""Measure public Reclaim TGSRTC snapshots. Store summarized evidence only."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import datetime as dt
import hashlib
import json
import math
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE = "https://maps.reclaim.city/tgsrtc/rt/"
ENDPOINTS = ("status", "vehicle_positions", "trip_updates")
UTC = dt.timezone.utc


def fetch(name, contact):
    request = Request(BASE + name + ".json", headers={
        "Accept": "application/json",
        "User-Agent": "TransitGo-feasibility/0.1" + (f" (+{contact})" if contact else ""),
    })
    start = time.monotonic()
    try:
        with urlopen(request, timeout=15) as response:
            raw = response.read(12 * 1024 * 1024 + 1)
            if len(raw) > 12 * 1024 * 1024:
                raise ValueError("payload exceeds 12 MiB")
            received = dt.datetime.now(UTC)
            metadata = {"received_at": received.isoformat(), "http": response.status,
                        "duration_ms": round((time.monotonic() - start) * 1000), "bytes": len(raw),
                        "sha256": hashlib.sha256(raw).hexdigest(),
                        "headers": {k: response.headers[k] for k in
                                    ("Date", "Last-Modified", "Age", "Cache-Control", "ETag",
                                     "Content-Type", "Access-Control-Allow-Origin") if k in response.headers}}
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError("expected a JSON object")
        return metadata, payload
    except HTTPError as error:
        return {"http": error.code, "retry_after": error.headers.get("Retry-After"), "error": str(error)}, None
    except (ValueError, OSError) as error:
        return {"error": str(error)}, None


def point_age(record, now):
    value = record.get("timestamp")
    if isinstance(value, bool) or not isinstance(value, (int, str)):
        return None
    try:
        return now - int(value)
    except ValueError:
        return None


def summary(payload, key, now):
    records = [row[key] for row in payload["entity"] if key in row]
    fields, age_buckets, arrivals = Counter(), Counter(), Counter()
    ages, fresh = [], []
    for record in records:
        pos, vehicle, trip = (record.get(k, {}) for k in ("position", "vehicle", "trip"))
        for name, value in {
            "latitude": pos.get("latitude"), "longitude": pos.get("longitude"),
            "bearing": pos.get("bearing"), "speed": pos.get("speed"),
            "timestamp": record.get("timestamp"), "vehicle.id": vehicle.get("id"),
            "vehicle.label": vehicle.get("label"), "vehicle.licensePlate": vehicle.get("licensePlate"),
            "trip.tripId": trip.get("tripId"), "trip.routeId": trip.get("routeId"),
            "trip.directionId": trip.get("directionId"), "trip.startDate": trip.get("startDate"),
        }.items():
            fields[name] += value is not None
        if key == "vehicle":
            fields["speed_is_zero"] += pos.get("speed") == 0
            coords = (pos.get("latitude"), pos.get("longitude"))
            fields["valid_coordinate_pairs"] += all(
                isinstance(value, (int, float)) and not isinstance(value, bool)
                and math.isfinite(value) and abs(value) <= limit
                for value, limit in zip(coords, (90, 180))
            )
        age = point_age(record, now)
        if age is None:
            age_buckets["missing_or_invalid"] += 1
        else:
            ages.append(age)
            bucket = ("future" if age < 0 else "0-90s" if age <= 90 else
                      "91-300s" if age <= 300 else "301-1800s" if age <= 1800 else ">1800s")
            age_buckets[bucket] += 1
            if 0 <= age <= 90:
                fresh.append(record)
        for stop in record.get("stopTimeUpdate", []):
            arrivals["stops"] += 1
            arrival = stop.get("arrival", {})
            arrivals["with_delay"] += "delay" in arrival
            if "time" in arrival:
                arrivals["with_time"] += 1
                arrivals["time_not_yet_past"] += int(arrival["time"]) >= now

    ages.sort()
    summary = {"header": payload.get("header", {}), "entities_total": len(payload["entity"]),
               "records": len(records), "field_presence": dict(fields),
               "by_timestamp_age": dict(age_buckets), "arrivals": dict(arrivals),
               "age_seconds": {name: ages[int((len(ages) - 1) * q)] for name, q
                               in (("min", 0), ("p50", .5), ("p95", .95), ("max", 1))} if ages else {}}
    if key == "vehicle":
        summary["fresh_vehicle_with_trip"] = sum(bool(v.get("trip", {}).get("tripId")) for v in fresh)
        summary["sample"] = {"fresh_linked": next((v for v in fresh if v.get("trip", {}).get("tripId")), None),
                             "stale": next((v for v in records if (point_age(v, now) or 0) > 1800), None)}
    elif records:
        summary["sample"] = {**records[0], "stopTimeUpdate": records[0].get("stopTimeUpdate", [])[:2]}
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--interval", type=int, default=25)
    parser.add_argument("--contact", help="Public TransitGo URL for the request User-Agent")
    opts = parser.parse_args()
    if not 1 <= opts.rounds <= 12 or opts.interval < 15:
        parser.error("choose 1–12 rounds and an interval of at least 15 seconds")
    with ThreadPoolExecutor(max_workers=3) as pool:
        for i in range(opts.rounds):
            started = time.monotonic()
            results = pool.map(fetch, ENDPOINTS, [opts.contact] * len(ENDPOINTS))
            observation = {}
            for name, (metadata, payload) in zip(ENDPOINTS, results):
                if payload is not None:
                    now = int(dt.datetime.fromisoformat(metadata["received_at"]).timestamp())
                    try:
                        metadata["payload"] = payload if name == "status" else summary(
                            payload, "vehicle" if name == "vehicle_positions" else "tripUpdate", now)
                    except (KeyError, TypeError, ValueError) as error:
                        metadata["parse_error"] = str(error)
                observation[name] = metadata
            print(json.dumps(observation), flush=True)
            if any(v.get("http") in {401, 403, 429} for v in observation.values()):
                break
            if i + 1 < opts.rounds:
                time.sleep(max(0, opts.interval - (time.monotonic() - started)))


if __name__ == "__main__":
    main()
