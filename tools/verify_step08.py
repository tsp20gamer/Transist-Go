#!/usr/bin/env python3
"""Sequential reproducible source regressions, with binary/device readiness kept separate."""
import json,os,subprocess,sys,time
from datetime import datetime,timezone
from pathlib import Path
root=Path(__file__).resolve().parents[1];e=root/'evidence/step08';e.mkdir(exist_ok=True)
checks=[('backend-tests',[sys.executable,'-m','pytest','tests','-q'],root,'Backend tests: existing bus regressions + synthetic build/parser fixtures'),('website-tests',['npm','test'],root/'frontend','Website unit tests'),('website-build',['npm','run','build'],root/'frontend','Website production build'),('native-typecheck',['npm','run','typecheck'],root/'mobile','Strict TypeScript'),('native-tests',['npm','test'],root/'mobile','Native component/router/policy synthetic fixtures, no emulator'),('prebuild',['npm','run','prebuild'],root/'mobile','Generated Android source; not compilation'),('android-export',['npm','run','export:android'],root/'mobile','Android/Hermes JS export, not APK'),('sdk-compile',[str(root/'mobile/node_modules/.bin/tsc'),'shared/client.ts','--outDir','/tmp/transitgo-native-sdk','--module','commonjs','--target','ES2022','--skipLibCheck'],root,'Standalone SDK compilation for Node/React Native'),('sdk-http-integration-command',[sys.executable,'tools/run_native_http_check.py','--evidence-dir','evidence/step08'],root,'Actual local HTTP SDK + real imported GTFS'),('network-http-fixtures',['node','tools/network_http_check.mjs','/tmp/transitgo-native-sdk/client.js','evidence/step08/network-http-fixtures.json'],root,'Actual HTTP synthetic failure/recovery fixture server, no real transport data')]
results=[]
for name,cmd,cwd,kind in checks:
 start=time.monotonic()
 with (e/(name+'.log')).open('w') as f:r=subprocess.run(cmd,cwd=cwd,env={**os.environ,'EXPO_OFFLINE':'1','TRANSITGO_MODE':'schedule','TRANSITGO_EXPERIMENTAL':'0','TRANSITGO_HISTORY_ENABLED':'0','TRANSITGO_PILOT_TOKEN':''},stdout=f,stderr=subprocess.STDOUT)
 results.append({'check':name,'exit_code':r.returncode,'seconds':round(time.monotonic()-start,3),'classification':kind});print(name,r.returncode,flush=True)
 if r.returncode:break
report={'at_utc':datetime.now(timezone.utc).isoformat(),'source_checks_passed':len(results)==len(checks) and all(c['exit_code']==0 for c in results),'checks':results,'android_binary_ready':False,'android_device_tested':False,'production_ready':False,'note':'Binary/device readiness must be updated only from actual successful builds/measurements, never these source tests.'}
(e/'verification.json').write_text(json.dumps(report,indent=2));raise SystemExit(0 if report['source_checks_passed'] else 1)
