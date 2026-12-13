#!/usr/bin/env python3
"""Clearly labelled synthetic CPU benchmarks; static geometry points are not bus GPS."""
import json,sys,time,statistics,resource
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.intelligence.gps import GPSProcessor
from backend.intelligence.geometry import GeometryIndex
root=Path(__file__).resolve().parents[1];g=GeometryIndex().load();now=int(time.time());gps=GPSProcessor();records=[{'id':'synthetic-benchmark-'+str(i),'timestamp':now,'lat':17.405+(i%20)*.00001,'lon':78.4867,'speed':None,'bearing':None} for i in range(10000)]
start=time.perf_counter()
for r in records:gps.process(r,now)
batch=(time.perf_counter()-start)*1000
latencies=[];counts=[]
for lon,lat in [(78.4867,17.405),(78.44017,17.39472),(78.38144,17.45209),(79.60648,17.97423)]:
 start=time.perf_counter();candidates,truncated=g.nearby(lon,lat);latencies.append((time.perf_counter()-start)*1000);counts.append({'shape_candidates':len(candidates),'truncated':truncated})
result={'provenance':'synthetic CPU benchmark plus static GTFS geometry queries; no actual vehicle positions or accuracy evidence','gps_validation_10000_ms':round(batch,2),'spatial_query_median_ms':round(statistics.median(latencies),2),'spatial_query_max_ms':round(max(latencies),2),'spatial_query_ms':[round(t,2) for t in latencies],'candidates':counts,'shape_blocks':g.metadata['blocks'],'peak_rss_mib':round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,1)}
(root/'evidence/step05/intelligence-benchmark.json').write_text(json.dumps(result,indent=2));print(json.dumps(result,indent=2))
