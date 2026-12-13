#!/usr/bin/env python3
"""Build deterministic compressed TransitGo schedule assets from pinned static GTFS."""

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

GTFS_SHA = "046bd2c2de2aa511cd514583bd3341256107641b0034dc0116ce56a3cd3d398c"
GTFS_COMMIT = "a53ab2ae775c094b9c2c15b09449a652a0cad64c"
DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")

def trip_bucket(value):
    result = 2166136261
    for byte in value.encode("utf-8"):
        result = ((result ^ byte) * 16777619) & 0xFFFFFFFF
    return result % 64

def parse_seconds(value):
    if not value or not re.fullmatch(r"\d{1,2}:\d{2}:\d{2}", value):
        return None
    hh, mm, ss = map(int, value.split(":"))
    return hh * 3600 + mm * 60 + ss if hh < 48 and mm < 60 and ss < 60 else None

def main(feed, catalog, out):
    if hashlib.sha256(feed.read_bytes()).hexdigest() != GTFS_SHA:
        raise ValueError("GTFS SHA256 does not match the approved pinned archive")
    overview=json.loads(catalog.read_text(encoding="utf-8"))
    if overview["provenance"]["sha256"] != GTFS_SHA or overview["provenance"]["commit"] != GTFS_COMMIT:
        raise ValueError("Catalog provenance does not match GTFS")
    routes=overview["routes"]
    stops=overview["stops"]
    stop_index={row[0]:i for i,row in enumerate(stops)}
    route_index={row[0]:i for i,row in enumerate(routes)}
    departures=[defaultdict(list) for _ in range(64)]
    trip_shards=[{} for _ in range(64)]
    meta={"provenance":overview["provenance"],"retained_calls":0,"missing_times":0}
    def store(name,obj):
        encoded=json.dumps(obj,ensure_ascii=False,separators=(",",":"),sort_keys=isinstance(obj,dict)).encode("utf-8")
        data=gzip.compress(encoded,compresslevel=6,mtime=0)
        if len(data)>600_000 or len(encoded)>6_000_000:
            raise RuntimeError(f"Asset too big: {name}: {len(encoded)}, {len(data)}")
        (out/(name+".json.gz")).write_bytes(data)
    out.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(feed) as z:
        def rows(name):
            with io.TextIOWrapper(z.open(name + ".txt"), encoding="utf-8-sig", newline="") as f:
                yield from csv.DictReader(f)
        calendars={}
        for row in rows("calendar"):
            calendars[row["service_id"]]=[row["start_date"],row["end_date"],sum((1<<i) for i,d in enumerate(DAYS) if row[d]=="1"),{}]
        if "calendar_dates.txt" in z.namelist():
            for row in rows("calendar_dates"):
                fallback=calendars.setdefault(row["service_id"],["99999999","00000000",0,{}])
                if row["exception_type"] in ("1","2"):
                    fallback[3][row["date"]]=row["exception_type"]=="1"
        cal_index={value:i for i,value in enumerate(calendars)}
        for row in rows("trips"):
            trip, route, calendar=row["trip_id"],route_index.get(row["route_id"]),cal_index.get(row["service_id"])
            if not trip or route is None or calendar is None:
                continue
            trip_shards[trip_bucket(trip)][trip]=[route,row["direction_id"],row["trip_headsign"],calendar,[]]
        for row in rows("stop_times"):
            trip_id=row["trip_id"]
            trip=trip_shards[trip_bucket(trip_id)].get(trip_id)
            stop=stop_index.get(row["stop_id"])
            sequence=row["stop_sequence"]
            if trip is None or stop is None or not sequence.isdigit():
                continue
            sequence=int(sequence)
            arrival, departure=parse_seconds(row["arrival_time"]),parse_seconds(row["departure_time"])
            trip[4].append([stop,sequence,arrival,departure])
            meta["retained_calls"]+=1
            if arrival is not None or departure is not None:
                departures[stop%64][stop].append([trip_id,trip[0],trip[3],arrival,departure,sequence])
            else:
                meta["missing_times"]+=1
        meta["calendars"]=list(calendars.values())
        meta["trips_total"]=sum(len(i) for i in trip_shards)
        meta["routes_total"]=len(routes)
        meta["stops_total"]=len(stops)
    for index,bucket in enumerate(departures):
        bucket={k:sorted(v,key=lambda r:(r[4] if r[4] is not None else r[3],r[0],r[5])) for k,v in bucket.items()}
        store(f"departures-{index:02x}",bucket)
    for index,bucket in enumerate(trip_shards):
        for trip in bucket.values():
            trip[4].sort(key=lambda s:s[1])
        store(f"trips-{index:02x}",bucket)
    for key in ("routes","stops","patterns"):
        store("catalog-"+key,overview[key])
    meta["version"]=1
    meta["asset_count"]=132
    meta["timed_departures"]=True
    store("catalog-meta",meta)
    result=list(out.glob("*.json.gz"))
    if len(result)!=meta["asset_count"]:
        raise ValueError(f"Unexpected assets: {len(result)}")
    print(f"Verified {len(result)} assets: {sum(p.stat().st_size for p in result):,} compressed bytes.")
    print(json.dumps(meta,sort_keys=True))

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gtfs",type=Path)
    parser.add_argument("catalog",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    main(args.gtfs,args.catalog,args.output)
