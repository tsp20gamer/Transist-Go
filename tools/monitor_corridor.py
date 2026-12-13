"""Bounded private evaluation. No credentials needed for Reclaim public GETs.
Run from TransitGo with PYTHONPATH=. python tools/monitor_corridor.py.
"""
import argparse
import asyncio
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import time

from backend.corridor import inventory
from backend.db import ROOT, connect
from backend.local_api import relevant_vehicles
from backend.providers import ReclaimProvider, timestamp


async def monitor(rounds, interval, output):
    provider = ReclaimProvider(cache_path=ROOT/"data/realtime-cache.sqlite")
    previous = {}
    previous_ids = set()
    target_trips = {t["trip_id"] for t in inventory()["trips"].values() if len(t["targets"]) >= 2}
    output.parent.mkdir(parents=True, exist_ok=True)
    try:
        with output.open("a") as stream:
            for index in range(rounds):
                await provider.refresh()
                with connect() as db:
                    vehicles = relevant_vehicles(provider, db)
                counts = Counter(v["freshness"] for v in vehicles)
                current_ids = {v["id"] for v in vehicles}
                intervals = []
                for vehicle in vehicles:
                    current = timestamp(vehicle["timestamp"])
                    last = previous.get(vehicle["id"])
                    if current and last and current > last:
                        intervals.append(current-last)
                    if current:
                        previous[vehicle["id"]] = current
                record = {
                    "observed_at":datetime.now(timezone.utc).isoformat(),
                    "test_type":"actual public HTTPS GET through production provider",
                    "association_policy":"Exact trip/route match, two priority targets, active service, GPS within 250 m of the supplied trip shape",
                    "healthy":provider.healthy(), "error":provider.error,
                    "circuit_state":provider.circuit_state,
                    "last_success":provider.last_success,"latency_ms":provider.latency_ms,
                    "upstream_attempts":provider.attempts,"successful_refreshes":provider.successes,
                    "http_requests":provider.http_requests,"http_successes":provider.http_successes,
                    "successful_request_rate":provider.http_successes/provider.http_requests if provider.http_requests else None,
                    "total_source_vehicles":len(provider.vehicles),
                    "relevant_vehicles":len(vehicles),"matched_trips":len({v["trip_id"] for v in vehicles}),
                    "freshness":{k:counts[k] for k in ("LIVE","DELAYED","STALE","LAST KNOWN","UNKNOWN")},
                    "gps_update_intervals_seconds":intervals,
                    "absent_since_previous_sample":sorted(previous_ids-current_ids),
                    "matched_vehicle_samples":[{k:v[k] for k in ("id","registration","trip_id","route_id","timestamp","lat","lon","freshness","shape_distance_metres")} for v in vehicles],
                    "missing_timestamp":sum(v["timestamp"] is None for v in vehicles),
                    "missing_coordinates":sum(v["lat"] is None or v["lon"] is None for v in vehicles),
                    "eligible_predictions":sum(p["trip_id"] in target_trips for p in provider.predictions()),
                    "caveat":"Counts describe only reliably matched corridor trips; unmatched buses cannot establish coverage.",
                }
                previous_ids = current_ids
                stream.write(json.dumps(record)+"\n")
                stream.flush()
                print(json.dumps(record),flush=True)
                if index+1<rounds:
                    await asyncio.sleep(max(interval,provider.next_retry_seconds)+1)
    finally:
        await provider.client.aclose()


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds",type=int,default=3)
    parser.add_argument("--interval",type=int,default=35)
    parser.add_argument("--output",type=Path,default=ROOT/"evidence/step03/corridor-gps.jsonl")
    args=parser.parse_args()
    if not 1<=args.rounds<=2880 or args.interval<30:
        parser.error("Use 1–2880 rounds with at least 30 seconds between rounds.")
    asyncio.run(monitor(args.rounds,args.interval,args.output))
