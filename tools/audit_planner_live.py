#!/usr/bin/env python3
"""One permitted private-evaluation refresh. Aggregate evidence, not a public GPS API."""
import asyncio,json,sys,time
from datetime import datetime
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.providers import ReclaimProvider,StaticGTFSProvider,freshness
from backend.db import connect,IST,active_services
from backend.local_api import shape_vertices
from backend.corridor import distance_to_shape

async def main():
 p=ReclaimProvider()
 try:
  await p.refresh()
  result={'observed_at':datetime.now(IST).isoformat(),'scope':'one short private evaluation refresh; not long-duration monitoring','http_requests':p.http_requests,'http_successes':p.http_successes,'http_failures':p.http_failures,'latency_ms':p.latency_ms,'error':p.error,'last_success':p.last_success,'feed_time':p.header_time,'vehicles':len(p.vehicles),'freshness':p.distribution(),'eligible_update_predictions_before_geometry':len(p.predictions())}
  qualified=set(); geometry_rejected=set(); dated_fresh=set()
  with connect() as db:
   matcher=StaticGTFSProvider(db)
   for v in p.vehicles.values():
    t=matcher.match(v)
    if not t or freshness(v['timestamp'])[0]!='LIVE' or not v.get('service_date'):continue
    try:day=datetime.strptime(v['service_date'],'%Y%m%d').date()
    except ValueError:continue
    if t['service_id'] not in active_services(db,day):continue
    dated_fresh.add(v['id']);shape=shape_vertices(t['shape_id'])
    if not shape or v['lat'] is None or distance_to_shape((v['lon'],v['lat']),shape)>250:geometry_rejected.add(v['id']);continue
    qualified.add(v['id'])
   predictions=0
   for pred in p.predictions():
    v=p.vehicles.get(str(pred.get('vehicle_id')))
    if not v or v['id'] not in qualified or pred['trip_id']!=v['trip_id'] or pred['service_date']!=v['service_date']:continue
    stop=db.execute('SELECT 1 FROM stop_times WHERE trip_id=? AND stop_id=? AND CAST(stop_sequence AS INTEGER)=?',(v['trip_id'],pred.get('stopId'),pred.get('stopSequence'))).fetchone()
    if stop:predictions+=1
  result.update(dated_fresh_matched_vehicles=len(dated_fresh),geometry_rejected=len(geometry_rejected),qualified_vehicles=len(qualified),qualified_stop_predictions=predictions,notes='Aggregate eligibility is not a promise that any selected journey has a prediction; per-journey guards also check its exact alighting call and time consistency.')
  path=Path(__file__).resolve().parents[1]/'evidence/step04/live-planner-audit.json';path.write_text(json.dumps(result,indent=2));print(json.dumps(result,indent=2))
 finally:await p.client.aclose()
asyncio.run(main())
