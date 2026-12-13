#!/usr/bin/env python3
"""Export a bounded, attributed STATIC schedule excerpt. No live/observed/person data."""
import sys,json,hashlib
from pathlib import Path
from datetime import datetime,date,timedelta,timezone
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root))
from backend.db import connect,active_services,IST
from backend.planner_api import leg_geometry
trip_id='41744829';service_date=date(2026,11,26)
with connect() as db:
 trip=dict(db.execute('SELECT * FROM trips WHERE trip_id=?',(trip_id,)).fetchone());assert trip['service_id'] in active_services(db,service_date)
 route=dict(db.execute('SELECT * FROM routes WHERE route_id=?',(trip['route_id'],)).fetchone())
 calls=[dict(r) for r in db.execute('SELECT s.*,st.stop_sequence,st.arrival_time,st.departure_time,st.arrival_secs,st.departure_secs FROM stop_times st JOIN stops s USING(stop_id) WHERE trip_id=? AND CAST(stop_sequence AS INTEGER) BETWEEN 1 AND 9 ORDER BY CAST(stop_sequence AS INTEGER)',(trip_id,))]
assert len(calls)==9
stops=[{k:v for k,v in s.items() if k not in ['arrival_time','departure_time','arrival_secs','departure_secs','stop_sequence']} for s in calls]
anchor=datetime.combine(service_date,datetime.min.time(),IST)
def instant(seconds):return (anchor+timedelta(seconds=int(seconds))).astimezone(timezone.utc).isoformat().replace('+00:00','Z')
journeys={};geometries={}
for i,a in enumerate(calls):
 for j,b in enumerate(calls[i+1:],i+1):
  start,end=int(a['stop_sequence']),int(b['stop_sequence']);duration=int(b['arrival_secs'])-int(a['departure_secs']);assert duration>=0
  leg={'trip_id':trip_id,'route_id':route['route_id'],'route':route['route_short_name'],'service_date':service_date.strftime('%Y%m%d'),'from_sequence':start,'to_sequence':end,'departure':instant(a['departure_secs']),'arrival':instant(b['arrival_secs']),'duration_seconds':duration,'live':{'status':'unavailable'},'from':stops[i],'to':stops[j]}
  journeys[a['stop_id']+'|'+b['stop_id']]={'id':f'demo:{trip_id}:{start}:{end}:20261126','legs':[leg],'departure':leg['departure'],'arrival':leg['arrival'],'duration_seconds':duration,'in_vehicle_seconds':duration,'initial_wait_seconds':0,'transfer_wait_seconds':0,'transfers':0,'confidence':'Archived published GTFS schedule excerpt; not actual bus operation.','demo_reference':True}
  geometries[str(start)+':'+str(end)]=leg_geometry(trip_id,start,end)
record={'provenance':{'classification':'STATIC_GTFS_EXCERPT_NOT_LIVE','service_date':'2026-11-26','reference_when':instant(int(calls[0]['departure_secs'])-300),'source_archive_sha256':hashlib.sha256((root/'data/tgsrtc.zip').read_bytes()).hexdigest(),'source':'https://github.com/reclaimchennai/tgsrtc','licence':'ODbL-1.0','licence_url':'https://opendatacommons.org/licenses/odbl/1-0/','attribution':'Contains data provided by TGSRTC · reclaim.city · OpenStreetMap contributors','coverage':'One route/trip, first nine calls only. No complete network, live positions, observations or predictions.'},'route':route,'trip':trip,'stops':stops,'calls':calls,'journeys':journeys,'geometries':geometries}
out=root/'mobile/src/demo/schedule.json';out.parent.mkdir(exist_ok=True);out.write_text(json.dumps(record,separators=(',',':'),ensure_ascii=False)+'\n')
print(json.dumps({'bytes':out.stat().st_size,'stops':len(stops),'journeys':len(journeys),'route_id':route['route_id'],'trip_id':trip_id,'service_date':str(service_date),'contains_live_data':False}))
