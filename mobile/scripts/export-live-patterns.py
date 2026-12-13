"""Keep route-ID-only GPS matches only where the pinned timetable has one path."""
import argparse, csv, hashlib, io, json, zipfile
from collections import defaultdict
from pathlib import Path

PIN = "046bd2c2de2aa511cd514583bd3341256107641b0034dc0116ce56a3cd3d398c"
p = argparse.ArgumentParser()
p.add_argument("gtfs", type=Path)
a = p.parse_args()
if hashlib.sha256(a.gtfs.read_bytes()).hexdigest() != PIN:
    raise ValueError("Unexpected GTFS snapshot")
dst = Path(__file__).resolve().parents[1] / "src/archive"
catalog = json.loads((dst/"catalog.json").read_text())
shapes = json.loads((dst/"shapes.json").read_text())
assert catalog["provenance"]["sha256"] == PIN
groups, stops = defaultdict(list),{}
with zipfile.ZipFile(a.gtfs) as z:
    def rows(f): return csv.DictReader(io.TextIOWrapper(z.open(f + ".txt"), encoding="utf-8-sig"))
    for row in rows("trips"):
        t = row["trip_id"]
        groups[row["route_id"]].append((t,row["direction_id"],row["shape_id"]))
        stops[t] = []
    for row in rows("stop_times"):
        if row["trip_id"] in stops:
            stops[row["trip_id"]].append((int(row["stop_sequence"]),row["stop_id"]))
eligible = []
for trip, r, direction, ids in catalog["patterns"]:
    route = catalog["routes"][r][0]
    group = groups[route]
    published = tuple(catalog["stops"][i][0] for i in ids)
    if len(published) < 2 or not group or len({(d,s) for _,d,s in group}) != 1:
        continue
    if not all(d == direction and s and tuple(i for _,i in sorted(stops[t])) == published for t,d,s in group):
        continue
    if shapes["trips"].get(trip, [None])[0] == route:
        eligible.append(route)
(dst/"live-patterns.json").write_text(json.dumps({"sha256":PIN,"routes":sorted(set(eligible))},separators=(",",":"))+"\n")
print(f"{len(eligible)} route IDs with an unambiguous archived stop pattern and supplied shape")
