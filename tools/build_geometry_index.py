#!/usr/bin/env python3
import sys,time,json,resource
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.intelligence.geometry import GeometryIndex
start=time.perf_counter();g=GeometryIndex().load()
print(json.dumps({'shapes':len(g.metadata['shapes']),'blocks':g.metadata['blocks'],'points':g.metadata['points'],'build_or_load_ms':round((time.perf_counter()-start)*1000,2),'peak_rss_mib':round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,1)},indent=2))
