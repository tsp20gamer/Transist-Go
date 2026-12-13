#!/usr/bin/env python3
"""Bounded private evaluation. Raw snapshots stay in memory; only aggregate evidence is saved."""
import argparse,asyncio,json,time,sys,statistics
from collections import Counter
from datetime import datetime
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.providers import ReclaimProvider,freshness
from backend.db import connect,IST
from backend.intelligence.service import IntelligenceService
from backend.intelligence.geometry import GeometryIndex
from backend.intelligence.gps import finite

async def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--rounds',type=int,default=3);parser.add_argument('--interval',type=float,default=35);parser.add_argument('--output',default='evidence/step05');args=parser.parse_args()
 if not 1<=args.rounds<=12 or args.interval<30:parser.error('Use 1–12 rounds and an interval of at least 30 seconds.')
 p=ReclaimProvider();s=IntelligenceService();g=s.geometry;g.load();out=Path(__file__).resolve().parents[1]/args.output;out.mkdir(parents=True,exist_ok=True)
 prior={};intervals=[];samples=[]
 try:
  for i in range(args.rounds):
   start=time.monotonic();await p.refresh();now=time.time();counts=Counter();recent=Counter();repeated=0;reverse=0
   raw=p.cached.get('vehicle_positions',{}).get('entity',[]);raw_ids=[]
   for entity in raw:
    v=entity.get('vehicle') or {};position=v.get('position') or {};vehicle=v.get('vehicle') or {}
    raw_ids.append(str(vehicle.get('id') or entity.get('id')))
    counts['raw_invalid_coordinates']+=not(finite(position.get('latitude'),-90,90) and finite(position.get('longitude'),-180,180))
    counts['raw_invalid_speed_mps']+=position.get('speed') is not None and not finite(position.get('speed'),0,55)
    counts['raw_invalid_heading']+=position.get('bearing') is not None and not finite(position.get('bearing'),0,360)
   counts['duplicate_entities_within_feed']=len(raw_ids)-len(set(raw_ids))
   for v in p.vehicles.values():
    is_recent=freshness(v['timestamp'],now)[0]=='LIVE';target=recent if is_recent else None
    for key,missing in [('missing_trip_id',not v.get('trip_id')),('missing_route_id',not v.get('route_id')),('missing_service_date',not v.get('service_date'))]:
     counts[key]+=missing
     if target is not None:target[key]+=missing
    if v.get('trip_id'):
     trip=s.matcher.trip(v['trip_id'])
     counts['assigned_trip_not_in_dataset']+=not bool(trip)
     if trip:
      counts['route_trip_inconsistent']+=v.get('route_id')!=trip['route_id']
      if is_recent:
       recent['assigned_trip_records']+=1
       recent['assigned_trip_missing_date']+=not bool(v.get('service_date'))
       projection=g.project(trip['shape_id'],v['lon'],v['lat']) if v['lat'] is not None and v['lon'] is not None else None
       recent['assigned_geometry_missing']+=not bool(projection)
       if projection:
        recent['assigned_off_shape_over_250m']+=projection['distance_m']>250
        recent['assigned_ambiguous_shape_position']+=projection['ambiguous_geometry']
    if v['id'] in prior and v['timestamp'] and prior[v['id']]:
     delta=v['timestamp']-prior[v['id']]
     if delta>0:intervals.append(delta)
     elif delta==0:repeated+=1
     else:reverse+=1
    prior[v['id']]=v['timestamp']
   summary=s.observe_snapshot(p.vehicles,p.received_at or f'failure-{i}',now,inference_budget=40) if p.vehicles else None
   if summary:
    summary['source_confirmed_by_freshness']=dict(Counter(r['observation']['freshness'] for r in s.results.values() if r['association']['association_method']=='source_confirmed'))
   row={'observed_at':datetime.now(IST).isoformat(),'round':i+1,'http_requests_cumulative':p.http_requests,'http_successes_cumulative':p.http_successes,'http_failures_cumulative':p.http_failures,'refresh_error':p.error,'last_success':p.last_success,'feed_time':p.header_time,'latency_ms':p.latency_ms,'total':len(p.vehicles),'freshness':dict(Counter(freshness(v['timestamp'],now)[0] for v in p.vehicles.values())),'age_reference_at':datetime.fromtimestamp(now,IST).isoformat(),'all_record_quality_counts':dict(counts),'recent_quality_counts':dict(recent),'unchanged_gps_timestamp_since_previous_sample':repeated,'regressing_timestamp_since_previous_sample':reverse,'processing':summary}
   samples.append(row);(out/('gps-quality-samples.json' if args.rounds>1 else 'gps-quality-followup.json')).write_text(json.dumps(samples,indent=2));print(json.dumps(row),flush=True)
   if i+1<args.rounds:await asyncio.sleep(max(args.interval,p.next_retry_seconds)-(time.monotonic()-start) if max(args.interval,p.next_retry_seconds)>time.monotonic()-start else 0)
  with connect() as db:
   static={'trips':db.execute('SELECT COUNT(*) FROM trips').fetchone()[0],'trips_missing_shape_id':db.execute("SELECT COUNT(*) FROM trips WHERE shape_id IS NULL OR shape_id='' OR shape_id NOT IN (SELECT shape_id FROM shapes)").fetchone()[0],'calls_missing_coordinates':db.execute("SELECT COUNT(*) FROM stop_times st JOIN stops s USING(stop_id) WHERE s.stop_lat IS NULL OR s.stop_lat='' OR s.stop_lon IS NULL OR s.stop_lon=''").fetchone()[0],'estimated_timepoint_calls':db.execute("SELECT COUNT(*) FROM stop_times WHERE timepoint='0'").fetchone()[0]}
  result={'session_started_at':samples[0]['observed_at'],'session_ended_at':samples[-1]['observed_at'],'rounds':len(samples),'successful_refreshes':p.successes,'http_requests':p.http_requests,'http_successes':p.http_successes,'http_failures':p.http_failures,'observed_positive_gps_interval_samples':len(intervals),'gps_interval_seconds':{'min':min(intervals),'median':statistics.median(intervals),'p95':sorted(intervals)[int(.95*(len(intervals)-1))],'max':max(intervals)} if intervals else None,'static_geometry_and_time_quality':static,'independently_observed_arrivals':0,'validated_transitgo_predictions':0,'retention':'Only aggregate metrics saved; live GPS snapshots retained in process memory for this short session. Persistent live collection remains disabled.'}
  (out/('gps-quality-session.json' if args.rounds>1 else 'gps-quality-followup-session.json')).write_text(json.dumps(result,indent=2))
 finally:await p.client.aclose()
asyncio.run(main())
