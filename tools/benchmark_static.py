#!/usr/bin/env python3
"""Paired SQL microbenchmark on the same installed dataset/process, not HTTP latency."""
import json,sys,time,statistics,platform,sqlite3,os
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.db import connect
queries={'max_full_scan':'SELECT MAX(departure_secs) FROM stop_times','max_metadata':"SELECT value FROM metadata WHERE key='maximum_departure_secs'",'nearby_without_index':'SELECT * FROM stops NOT INDEXED WHERE CAST(stop_lat AS REAL) BETWEEN 17.35 AND 17.45 AND CAST(stop_lon AS REAL) BETWEEN 78.4 AND 78.5','nearby_index':'SELECT * FROM stops WHERE CAST(stop_lat AS REAL) BETWEEN 17.35 AND 17.45 AND CAST(stop_lon AS REAL) BETWEEN 78.4 AND 78.5'}
results={}
with connect() as db:
 for key,sql in queries.items():
  samples=[]
  for i in range(12):
   t=time.perf_counter();rows=db.execute(sql).fetchall();samples.append((time.perf_counter()-t)*1000)
  results[key]={'median_ms':round(statistics.median(samples),3),'max_ms':round(max(samples),3),'rows':len(rows)}
print(json.dumps({'scope':'Paired SQL microbenchmark; 12 repeats each, same process, pinned statewide GTFS, warm OS cache; not an end-to-end HTTP benchmark.','python':platform.python_version(),'sqlite':sqlite3.sqlite_version,'cpu_count':os.cpu_count(),'results':results},indent=2))
