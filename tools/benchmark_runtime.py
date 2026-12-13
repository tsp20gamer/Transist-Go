#!/usr/bin/env python3
"""Local ASGI/runtime measurements, not Internet load or field transport validation."""
import json,sys,time,resource,platform,sqlite3,os,statistics
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
start=time.perf_counter()
from backend.app import app
import_ms=(time.perf_counter()-start)*1000
from fastapi.testclient import TestClient
results={}
with TestClient(app) as c:
 for path in ['/health/ready','/api/status','/api/v1/config','/api/v1/routes?limit=50','/api/v1/stops/nearby?lat=17.4&lon=78.48','/api/v1/stops/NUmq3A4e/departures?when=2026-11-26T08:00:00%2B05:30']:
  latencies=[]
  for i in range(10):
   t=time.perf_counter();r=c.get(path);latencies.append((time.perf_counter()-t)*1000);assert r.status_code==200,r.text
  results[path.split('?')[0]]={'median_ms':round(statistics.median(latencies),2),'max_ms':round(max(latencies),2),'response_bytes_decoded':len(r.content),'compression':r.headers.get('content-encoding'),'cache_control':r.headers.get('cache-control')}
print(json.dumps({'scope':'Fresh-process import and ten in-process ASGI samples per static endpoint; includes serialization, middleware and HTTP test transport, excludes public network. No load generator or actual upstream requests.','python':platform.python_version(),'sqlite':sqlite3.sqlite_version,'platform':platform.platform(),'cpu_count':os.cpu_count(),'cpu_affinity_count':len(os.sched_getaffinity(0)) if hasattr(os,'sched_getaffinity') else None,'import_ms':round(import_ms,2),'peak_rss_mib':round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,1),'results':results},indent=2))
