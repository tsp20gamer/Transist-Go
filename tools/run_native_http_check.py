#!/usr/bin/env python3
"""Run actual SDK HTTP checks in one local network namespace. No upstream live access."""
import argparse,os,subprocess,sys,time,urllib.request
from pathlib import Path
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--evidence-dir',default='evidence/step07');args=parser.parse_args();output=(root/args.evidence_dir).resolve();output.mkdir(parents=True,exist_ok=True)
env={**os.environ,'TRANSITGO_MODE':'schedule','TRANSITGO_EXPERIMENTAL':'0','TRANSITGO_HISTORY_ENABLED':'0','TRANSITGO_PILOT_TOKEN':''}
with (output/'local-api-server.log').open('w') as log:
 p=subprocess.Popen([sys.executable,'-m','uvicorn','backend.app:app','--host','127.0.0.1','--port','8877','--no-access-log'],cwd=root,env=env,stdout=log,stderr=log)
 try:
  for _ in range(60):
   try:
    with urllib.request.urlopen('http://127.0.0.1:8877/health/live',timeout=1) as r:
     if r.status==200:break
   except OSError:
    if p.poll() is not None:raise RuntimeError('Local API process exited; inspect server log.')
    time.sleep(.1)
  else:raise RuntimeError('Local API did not become ready.')
  subprocess.run(['node','tools/native_api_check.mjs','/tmp/transitgo-native-sdk/client.js',str(output/'sdk-http-integration.json')],cwd=root,env=env,check=True)
 finally:
  p.terminate()
  try:p.wait(timeout=5)
  except subprocess.TimeoutExpired:p.kill();p.wait()
