"""Regenerate human-readable inventory from the pinned GTFS corridor index."""
from datetime import date
import csv
import json
from pathlib import Path
from backend.corridor import inventory,connections
from backend.db import ROOT,connect

data=inventory()
out=ROOT/"data/corridor"
with (out/"stops.csv").open("w") as stream:
    writer=csv.writer(stream)
    writer.writerow(["target","stop_id","stop_name","latitude","longitude"])
    for target,stops in data["targets"].items():
        for s in stops:
            writer.writerow([target,s["stop_id"],s["stop_name"],s["stop_lat"],s["stop_lon"]])
with (out/"candidate-variants.csv").open("w") as stream:
    writer=csv.writer(stream)
    writer.writerow(["candidate","route_id","description","corridor_targets","status"])
    for candidate in data["candidates"]:
        if not candidate["variants"]:
            writer.writerow([candidate["name"],"","","","NOT FOUND"])
        for v in candidate["variants"]:
            writer.writerow([candidate["name"],v["route_id"],v["route_long_name"]," | ".join(v["corridor_targets"]),v["reason"]])
with (out/"trip-calls.csv").open("w") as stream:
    writer=csv.writer(stream)
    writer.writerow(["trip_id","route_id","route","service_id","sequence","stop_id","stop_name","latitude","longitude","arrival","departure","priority_target"])
    for t in data["trips"].values():
        for s in t["stops"]:
            writer.writerow([t["trip_id"],t["route_id"],t["route_short_name"],t["service_id"],s["stop_sequence"],s["stop_id"],s["stop_name"],s["stop_lat"],s["stop_lon"],s["arrival_time"],s["departure_time"],s["target"]])
results=[]
with connect() as db:
    for left,right in [("Shapur Nagar","Bahadurpally"),("Bahadurpally","Kompally"),("Shapur Nagar","Kompally")]:
        for origin,destination in [(left,right),(right,left)]:
            for a in data["targets"][origin]:
                for b in data["targets"][destination]:
                    r=connections(db,a["stop_id"],b["stop_id"],date.fromisoformat(data["service_date"]),allow_transfers=False)
                    results.append({"origin_target":origin,"destination_target":destination,"origin_stop":a,"destination_stop":b,
                                    "summary":r["summary"],"direct_total":r["direct_total"],
                                    "routes":sorted({item["route"] for item in r["direct"]}),
                                    "trip_ids":[item["trip_id"] for item in r["direct"]]})
(out/"priority-connections.json").write_text(json.dumps(results,indent=2)+"\n")
lines=["# TransitGo Local verified corridor inventory","",
       "Computed from the pinned statewide GTFS for service date "+data["service_date"]+". These are published schedules requiring field validation.",
       "", "| Journey | Exact stops | Routes | Departures | First (IST) | Last (IST) | Median gap |",
       "|---|---|---|---:|---|---|---|"]
for r in results:
    if r["direct_total"]:
        s=r["summary"]
        lines.append(f"| {r['origin_target']} → {r['destination_target']} | {r['origin_stop']['stop_id']} → {r['destination_stop']['stop_id']} | {', '.join(r['routes'])} | {s['unique_departures']} | {s['first'][11:19]} | {s['last'][11:19]} | {s['median_headway_minutes'] or 'Unavailable'} min |")
lines += ["","## Candidate verification","",
"272GS was absent. Candidate route numbers with several variants were checked separately. 272GB variant lf7mEXbT reaches Bahadurpally X Road and does not call at either verified Bahadurpally village stop. Candidate 227, 227G and 24S/273 touch the broader corridor, but none provides a direct Bahadurpally-village to either exact Kompally-core stop in this dataset.",
"",
"No direct Shapur–Kompally trip was found for the verified endpoint groups. The connection endpoint searches one transfer using the same stop_id, ordered calls, active calendars and a 2–30 minute wait.",
"",
"## Coverage limits","",
"Cineplanet Kompally has no exact named stop match. Dulapally matches include the source spelling Doolapally. Shapur and Shahpur are retained as aliases within the corridor bounding box. Directional platforms remain separate IDs. Source stop labels sometimes point in an unexpected named direction, so trip order determines eligibility.",
"",
"See stops.csv for exact coordinates, candidate-variants.csv for every preliminary variant and trip-calls.csv for trip IDs and complete ordered stop calls. inventory.json is the application index. Metadata includes the static archive SHA-256.",
"",
"The source calendar declares service active on the selected date. This does not establish actual current operation, frequency or platform accessibility."]
(ROOT/"docs/corridor-inventory.md").write_text("\n".join(lines)+"\n")
print("Exported",len(results),"priority stop pairs.")
