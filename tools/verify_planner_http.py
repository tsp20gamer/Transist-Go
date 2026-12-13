#!/usr/bin/env python3
"""Actual local HTTP integration against the running app, with the real imported GTFS."""
import argparse,json,time
from urllib.request import urlopen
from urllib.parse import urlencode
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--base-url',default='http://127.0.0.1:3000')
args=parser.parse_args()
base=args.base_url.rstrip('/')+'/api/'
def get(path):
 start=time.perf_counter()
 with urlopen(base+path,timeout=20) as response:
  assert response.status==200
  value=json.load(response)
 return value,round((time.perf_counter()-start)*1000,2)
status,_=get('status');assert status['mode']=='schedule'
results=[]
for mode,when in [('depart','2026-11-26T08:00:00+05:30'),('arrive','2026-11-26T10:30:00+05:30'),('depart','2020-11-26T08:00:00+05:30')]:
 value,elapsed=get('planner/journeys?'+urlencode({'origin':'NZVBKXVQ','destination':'E7s4NexM','when':when,'mode':mode}))
 assert value['operating_mode']=='schedule'
 if when.startswith('2020'):assert not value['itineraries']
 else:assert value['itineraries']
 for j in value['itineraries']:
  assert all(l['live']['status']=='unavailable' for l in j['legs'])
  for l in j['legs']:
   g,_=get('planner/geometry?'+urlencode({'trip_id':l['trip_id'],'from_sequence':l['from_sequence'],'to_sequence':l['to_sequence']}))
   assert g['stops'][0]['stop_id']==l['from']['stop_id'] and g['stops'][-1]['stop_id']==l['to']['stop_id']
 results.append({'mode':mode,'when':when,'http_roundtrip_ms':elapsed,'response':value})
output=Path(__file__).resolve().parents[1]/'evidence/step04/local-http-integration.json'
output.write_text(json.dumps({'checked_at':datetime.now(ZoneInfo('Asia/Kolkata')).isoformat(),'transport':'Actual loopback HTTP, not MockTransport','checks':'Schedule mode, depart/arrive-by, no service outside calendars, supplied geometry call endpoints','results':results},indent=2))
print('Passed actual HTTP integration:',len(results),'journey queries plus per-leg geometry.')
