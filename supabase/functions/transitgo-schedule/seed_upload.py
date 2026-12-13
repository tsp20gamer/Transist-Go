#!/usr/bin/env python3
"""Upload generated public timetable data to the temporary, owner-armed seed endpoint."""
import argparse
import base64
import concurrent.futures
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

class RejectRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def upload(url, token, asset):
    name=asset.name.removesuffix(".json.gz")
    body=json.dumps({"name":name,"data":base64.b64encode(asset.read_bytes()).decode("ascii")},separators=(",",":")).encode()
    if len(body)>820_000: raise ValueError("asset too large")
    request=urllib.request.Request(url,body,{"Content-Type":"application/json","x-transitgo-seed-token":token},method="POST")
    for attempt in range(3):
        try:
            with urllib.request.build_opener(RejectRedirect).open(request,timeout=28) as r:
                if json.loads(r.read()).get("stored")!=name: raise RuntimeError(f"Unverified upload: {name}")
            return
        except urllib.error.HTTPError as e:
            if 400<=e.code<500 and e.code!=429: raise RuntimeError(f"Asset {name} rejected: {e.code}") from None
            if attempt==2: raise RuntimeError(f"Asset {name} failed: {e.code}") from None
        except (OSError,TimeoutError):
            if attempt==2: raise RuntimeError(f"Asset {name} network error") from None
        time.sleep(2**attempt)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory",type=Path)
    p.add_argument("url")
    p.add_argument("--workers",type=int,default=5)
    args=p.parse_args()
    if not re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co/functions/v1/transitgo-schedule-seed",args.url):
        raise SystemExit("Invalid target: use the exact HTTPS Supabase seed function URL")
    token=os.environ.pop("TRANSITGO_SEED_TOKEN","")
    if not re.fullmatch(r"[0-9a-f]{64}",token): raise SystemExit("Requires a 64 lowercase hex token in TRANSITGO_SEED_TOKEN")
    files=sorted(args.directory.glob("*.json.gz"))
    if len(files)!=132: raise SystemExit("Expected 132 pinned assets")
    meta=next(f for f in files if f.name=="catalog-meta.json.gz")
    remaining=[f for f in files if f!=meta]
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1,min(args.workers,6))) as pool:
        futures=[pool.submit(upload,args.url,token,f) for f in remaining]
        for i,f in enumerate(concurrent.futures.as_completed(futures),1):
            f.result()
            if i%20==0: print(f"Verified {i}/132 assets",flush=True)
    upload(args.url,token,meta)
    print("Verified 132/132 assets, including the readiness manifest.",flush=True)

if __name__=="__main__": main()
