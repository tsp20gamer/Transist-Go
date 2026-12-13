#!/usr/bin/env python3
"""Sequential regressions. No Android device, upstream polling, deployment or paid services."""
import json,os,subprocess,sys
from datetime import datetime,timezone
from pathlib import Path
root=Path(__file__).resolve().parents[1];evidence=root/'evidence/step07';evidence.mkdir(exist_ok=True)
checks=[('backend-tests',[sys.executable,'-m','pytest','tests','-q'],root,'59 backend tests: existing fixtures plus actual imported static GTFS'),('website-tests',['npm','test'],root/'frontend','27 website unit tests'),('website-build',['npm','run','build'],root/'frontend','Website TypeScript and Vite build'),('native-typecheck',['npm','run','typecheck'],root/'mobile','Strict TypeScript, no device'),('native-tests-final',['npm','test'],root/'mobile','Native policy/component/router fixtures; no emulator'),('android-export',['npm','run','export:android'],root/'mobile','Metro Android/Hermes bundle; not an APK')]
results=[]
for name,cmd,cwd,kind in checks:
 with (evidence/(name+'.log')).open('w') as output:
  r=subprocess.run(cmd,cwd=cwd,env={**os.environ,'EXPO_OFFLINE':'1','TRANSITGO_MODE':'schedule','TRANSITGO_EXPERIMENTAL':'0','TRANSITGO_HISTORY_ENABLED':'0','TRANSITGO_PILOT_TOKEN':''},stdout=output,stderr=subprocess.STDOUT)
 results.append({'check':name,'exit_code':r.returncode,'classification':kind});print(name,r.returncode,flush=True)
 if r.returncode:break
report={'at_utc':datetime.now(timezone.utc).isoformat(),'checks':results,'all_passed':len(results)==len(checks) and all(x['exit_code']==0 for x in results)}
(evidence/'verification.json').write_text(json.dumps(report,indent=2))
raise SystemExit(0 if report['all_passed'] else 1)
