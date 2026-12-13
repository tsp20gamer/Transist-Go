#!/usr/bin/env python3
"""One-time static-only indices/metadata; no upstream calls or live persistence."""
import json,sys,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.db import connect
with connect() as db:
 start=time.perf_counter()
 db.execute('CREATE INDEX IF NOT EXISTS stop_numeric_location_idx ON stops(CAST(stop_lat AS REAL),CAST(stop_lon AS REAL))')
 maximum=db.execute('SELECT MAX(departure_secs) FROM stop_times').fetchone()[0]
 db.execute("INSERT OR REPLACE INTO metadata VALUES('maximum_departure_secs',?)",(str(maximum),))
 db.execute('PRAGMA optimize')
 plan=[tuple(r) for r in db.execute('EXPLAIN QUERY PLAN SELECT * FROM stops WHERE CAST(stop_lat AS REAL) BETWEEN ? AND ? AND CAST(stop_lon AS REAL) BETWEEN ? AND ?',(17.35,17.45,78.4,78.5))]
 print(json.dumps({'static_only':True,'setup_ms':round((time.perf_counter()-start)*1000,2),'nearby_query_plan':plan,'maximum_departure_secs':maximum}))
