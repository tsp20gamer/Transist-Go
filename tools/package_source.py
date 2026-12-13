#!/usr/bin/env python3
"""Package the current project or mobile-only build source; no credentials/runtime GPS/dependencies."""
import argparse,hashlib,json,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=ROOT.parent/'TransitGo_Bare_ReactNative_Complete.zip');p.add_argument('--mobile-only',action='store_true');args=p.parse_args();out=args.output.resolve()
excluded={'node_modules','.venv','venv','__pycache__','.pytest_cache','.git','geometry-index','routing-index','.expo','.gradle','.cxx','build','dist-android','device-results','artifacts'}
def include(f):
 rel=f.relative_to(ROOT)
 if f.is_symlink()or excluded.intersection(rel.parts):return False
 if f.name in {'credentials.json','eas-project.json','local.properties'}or f.suffix in {'.keystore','.jks','.apk','.aab','.pyc'}or '.sqlite'in f.name or f.suffix=='.db':return False
 if f.name.startswith('.env')and f.name!='.env.example':return False
 if rel.as_posix()in {'data/hyderabad.zip','data/tgsrtc-gtfs.zip','evidence/http/tgsrtc_static.body'}:return False
 if args.mobile_only:return rel.parts[0]in {'mobile','shared'}or rel.as_posix()in {'docs/bare-native-report.md','docs/bare-native-log.md','evidence/bare-native/verification.json'}
 return True
files=sorted(f for f in ROOT.rglob('*')if f.is_file()and include(f))
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=7)as z:
 for f in files:z.write(f,Path('TransitGo')/f.relative_to(ROOT))
with zipfile.ZipFile(out)as z:
 assert z.testzip()is None
 names=z.namelist()
 for required in ['mobile/index.js','mobile/src/App.tsx','mobile/src/navigation/AppNavigator.tsx','mobile/android/settings.gradle','mobile/android/app/build.gradle','mobile/android/gradle/wrapper/gradle-wrapper.jar','mobile/BUILD-APK.bat','mobile/scripts/build-android.cjs','mobile/package-lock.json','shared/client.ts','shared/contracts.ts','shared/freshness.ts','shared/design-tokens.ts']:
  assert 'TransitGo/'+required in names,required
 assert not any(n.endswith(('.keystore','.apk','.aab','.db'))or'/node_modules/'in n for n in names)
 assert not any('/mobile/app.config.'in n or n.endswith('/eas.json')or'/tools/cloud-cli/'in n for n in names)
 if args.mobile_only:assert not any('/data/'in n or'/backend/'in n or'/frontend/'in n for n in names)
r={'archive':str(out),'bytes':out.stat().st_size,'sha256':hashlib.sha256(out.read_bytes()).hexdigest(),'files':len(files),'classification':'BARE REACT NATIVE SOURCE ZIP, NOT AN APK','crc_verified':True,'contains_development_or_production_keys':False}
out.with_suffix('.package-check.json').write_text(json.dumps(r,indent=2)+'\n');print(json.dumps(r))
