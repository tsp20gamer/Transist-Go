#!/usr/bin/env python3
"""Build/reuse the pinned GTFS routing arrays before starting the web server."""
import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.routing import Router
if __name__=='__main__':print(json.dumps(Router().stats,indent=2))
