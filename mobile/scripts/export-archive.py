"""TransitGo route/stop reference derived from the pinned public static TGSRTC GTFS.
No realtime tables, histories, vehicle identifiers, or user locations."""
import csv, hashlib, io, json, sys, zipfile
from pathlib import Path

PIN = 'a53ab2ae775c094b9c2c15b09449a652a0cad64c'
SHA = '046bd2c2de2aa511cd514583bd3341256107641b0034dc0116ce56a3cd3d398c'
path = Path(sys.argv[1])
assert hashlib.sha256(path.read_bytes()).hexdigest() == SHA
with zipfile.ZipFile(path) as z:
    def rows(name):
        with io.TextIOWrapper(z.open(name + '.txt'), encoding='utf-8-sig', newline='') as f:
            yield from csv.DictReader(f)
    stops = []
    stop_ref = {}
    for s in rows('stops'):
        i, name = s['stop_id'], s['stop_name'].strip()
        try: lat, lon = round(float(s['stop_lat']), 6), round(float(s['stop_lon']), 6)
        except (ValueError, TypeError): continue
        if i and i not in stop_ref and name and 14 <= lat <= 21 and 76 <= lon <= 83:
            stop_ref[i] = len(stops)
            stops.append([i, name, lat, lon])
    routes = sorted(([r['route_id'],r['route_short_name'].strip(),r['route_long_name'].strip()] for r in rows('routes') if r['route_id']), key=lambda r:(r[1].lower(),r[0]))
    route_ref = {r[0]: i for i,r in enumerate(routes)}
    assert len(routes)==len(route_ref)
    seen = set()
    trials = {}
    for r in rows('trips'):
        if r['route_id'] not in route_ref or not r['trip_id']:continue
        key = (r['route_id'],r['direction_id'])
        if key not in seen:
            seen.add(key)
            trials[r['trip_id']] = [route_ref[r['route_id']], r['direction_id'], []]
    for r in rows('stop_times'):
        if r['trip_id'] in trials and r['stop_id'] in stop_ref and r['stop_sequence'].isdigit():
            trials[r['trip_id']][2].append((int(r['stop_sequence']),stop_ref[r['stop_id']]))
    plans=[]
    for tid,(rid,direction,calls) in trials.items():
        if len(calls)>=2:
            plans.append([tid,rid,direction,[stop for _,stop in sorted(calls)]])
    result={'provenance':{'version':'2026-11-11','commit':PIN,'sha256':SHA},'routes':routes,'stops':stops,'patterns':plans}
    print({k:len(result[k]) for k in ('routes','stops','patterns')})
    (Path(__file__).resolve().parents[1] / 'src/archive/catalog.json').write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
