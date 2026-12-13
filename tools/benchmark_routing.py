#!/usr/bin/env python3
"""Real pinned-GTFS itinerary audit; no synthetic transport records or upstream polling."""
import argparse,json,resource,statistics,sys,time
from datetime import datetime
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.routing import Router
from backend.db import connect,IST,active_services

parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--output',default='evidence/step04');args=parser.parse_args()
output=Path(__file__).resolve().parents[1]/args.output
output.mkdir(parents=True,exist_ok=True)
started=time.perf_counter(); router=Router(); initialization=(time.perf_counter()-started)*1000
names=['Kukatpally','Secunderabad','Ameerpet','Miyapur','HITEC City','Mehdipatnam','LB Nagar','Uppal','Dilsukhnagar','Gachibowli']
resolved=[]
with connect() as db:
 for name in names:
  target={'HITEC City':'Hitech City Twd Jntu','Uppal':'Uppal X Road Twd Secunderabad','Gachibowli':'Gachibowli X Road Twd Mehdipatnam','Secunderabad':'Secunderabad Railway Station'}.get(name)
  row=db.execute('SELECT * FROM stops WHERE stop_name = ?', (target,)).fetchone() if target else db.execute('SELECT * FROM stops WHERE stop_name = ? COLLATE NOCASE OR stop_name LIKE ? ORDER BY length(stop_name),stop_id LIMIT 1',(name,name+' %')).fetchone()
  if not row: raise RuntimeError('Cannot resolve '+name)
  resolved.append({'requested_locality':name,**dict(row)})
 (output/'resolved-validation-stops.json').write_text(json.dumps(resolved,indent=2))
 now=datetime(2026,11,26,8,tzinfo=IST)
 examples=[]; durations=[]
 def audit(result):
  for j in result['itineraries']:
   for l in j['legs']:
    trip=db.execute('SELECT * FROM trips WHERE trip_id=?',(l['trip_id'],)).fetchone()
    assert trip['route_id']==l['route_id']
    day=datetime.strptime(l['service_date'],'%Y%m%d').date()
    assert trip['service_id'] in active_services(db,day)
    calls=[dict(r) for r in db.execute('SELECT * FROM stop_times WHERE trip_id=? AND CAST(stop_sequence AS INTEGER) IN (?,?) ORDER BY CAST(stop_sequence AS INTEGER)',(l['trip_id'],l['from_sequence'],l['to_sequence']))]
    assert len(calls)==2 and calls[0]['stop_id']==l['from']['stop_id'] and calls[1]['stop_id']==l['to']['stop_id']
    midnight=datetime.combine(day,datetime.min.time(),IST)
    assert (datetime.fromisoformat(l['departure'])-midnight).total_seconds()==calls[0]['departure_secs']
    assert (datetime.fromisoformat(l['arrival'])-midnight).total_seconds()==calls[1]['arrival_secs']
   for a,b in zip(j['legs'],j['legs'][1:]):
    assert a['to']['stop_id']==b['from']['stop_id']
    assert (datetime.fromisoformat(b['departure'])-datetime.fromisoformat(a['arrival'])).total_seconds()>=result['min_transfer_seconds']
   if result['mode']=='arrive': assert datetime.fromisoformat(j['arrival'])<=datetime.fromisoformat(result['requested_at'])
   else: assert datetime.fromisoformat(j['departure'])>=datetime.fromisoformat(result['requested_at'])
 for i,a in enumerate(resolved):
  b=resolved[(i+1)%len(resolved)]
  for origin,destination in [(a,b),(b,a)]:
   r=router.plan(origin['stop_id'],destination['stop_id'],now)
   audit(r);durations.append(r['metrics']['query_ms']);examples.append(r)
 # Arrive-by and overnight are actual timetable queries, with results audited separately.
 for hour,mode in [(10,'arrive'),(0,'depart')]:
  r=router.plan(resolved[0]['stop_id'],resolved[2]['stop_id'],now.replace(hour=hour,minute=30),mode=mode)
  audit(r);durations.append(r['metrics']['query_ms']);examples.append(r)
 # Additional statewide services and a date outside the installed calendars.
 for a,b in [('tgc-680515','tgc-805888'),('tgc-805888','tgc-680515'),('tgc-750589','tgc-808431'),('tgc-680515','tgc-825860')]:
  r=router.plan(a,b,now);audit(r);durations.append(r['metrics']['query_ms']);examples.append(r)
 unavailable=router.plan(resolved[0]['stop_id'],resolved[1]['stop_id'],now.replace(year=2020))
 assert unavailable['itineraries']==[]
 examples.append(unavailable)
 # Select an actual >24:00 departure and the following timed call from the source.
 night=db.execute('SELECT a.trip_id,a.stop_id origin,b.stop_id destination,a.departure_secs FROM stop_times a JOIN stop_times b ON a.trip_id=b.trip_id AND CAST(b.stop_sequence AS INTEGER)=CAST(a.stop_sequence AS INTEGER)+1 WHERE a.departure_secs>=86400 AND b.arrival_secs>=a.departure_secs AND a.stop_id!=b.stop_id LIMIT 1').fetchone()
 if night:
  requested=now.replace(hour=0,minute=0) + __import__('datetime').timedelta(seconds=night['departure_secs']-86400)
  r=router.plan(night['origin'],night['destination'],requested,max_transfers=0);audit(r);durations.append(r['metrics']['query_ms']);examples.append(r)
 repeat=router.plan(resolved[0]['stop_id'],resolved[1]['stop_id'],now)
 summary={'measured_at':datetime.now(IST).isoformat(),'dataset':router.version,'initialization_ms':round(initialization,2),'index':router.stats,'queries':len(examples),'calendar_exception_rows':db.execute('SELECT COUNT(*) FROM calendar_dates').fetchone()[0],'beyond_24h_calls':db.execute('SELECT COUNT(*) FROM stop_times WHERE departure_secs>=86400').fetchone()[0],'queries_with_itineraries':sum(bool(e['itineraries']) for e in examples),'itineraries_audited':sum(len(e['itineraries']) for e in examples),'cold_first_query_ms':durations[0],'uncached_min_ms':min(durations),'uncached_median_ms':statistics.median(durations),'uncached_p95_ms':sorted(durations)[int(.95*(len(durations)-1))],'uncached_max_ms':max(durations),'cached_repeat_ms':repeat['metrics']['query_ms'],'process_peak_rss_mib':round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,1),'audit':'Every returned leg checked against exact trip/route/dated calendar/stop sequence/times; every transfer checked at identical stop ID with minimum wait. This is source consistency, not on-street validation.'}
 (output/'verified-itineraries.json').write_text(json.dumps(examples,indent=2))
 (output/'routing-benchmark.json').write_text(json.dumps(summary,indent=2));print(json.dumps(summary,indent=2))
