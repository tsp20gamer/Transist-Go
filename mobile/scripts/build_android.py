#!/usr/bin/env python3
"""Cross-platform local build driver. Never installs SDKs, accepts licences or creates production keys."""
import argparse,hashlib,json,os,re,shutil,subprocess,sys,tomllib,urllib.parse,ipaddress
from pathlib import Path
from datetime import datetime,timezone
ROOT=Path(__file__).resolve().parents[1]
WRAPPER_SHA='b3a875ddc1f044746e1b1a55f645584505f4a10438c1afea9f15e92a7c42ec13'
DIST_SHA='2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb'
TARGETS={'debug':('assembleDebug',None,'debug/app-debug.apk'),'bundled':('assembleRelease',None,'release/app-release.apk'),'arm64':('assembleRelease','arm64-v8a','release/app-release.apk'),'aab':('bundleRelease',None,None)}
def required_versions():
 p=ROOT/'node_modules/react-native/gradle/libs.versions.toml'
 if not p.exists():raise RuntimeError('Run npm ci in mobile first.')
 return tomllib.loads(p.read_text())['versions']
def select_platform(sdk,level):
 candidates=[sdk/'platforms'/('android-'+level+'.0')/'android.jar',sdk/'platforms'/('android-'+level)/'android.jar']
 return next((p for p in candidates if p.is_file()),candidates[0])
def preflight(env=None,target='debug'):
 env=os.environ if env is None else env;versions=required_versions();errors=[]
 sdk=Path(env.get('ANDROID_HOME') or env.get('ANDROID_SDK_ROOT') or ROOT/'__sdk_not_configured__')
 java_home=Path(env['JAVA_HOME']) if env.get('JAVA_HOME') else None
 ext='.exe' if os.name=='nt' else ''
 java=(java_home/'bin'/('java'+ext)) if java_home else shutil.which('java')
 javac=(java_home/'bin'/('javac'+ext)) if java_home else shutil.which('javac')
 if not java or not Path(java).is_file():errors.append('Full JDK 21 required: java not found.')
 if java and Path(java).is_file():
  try:
   detected=subprocess.run([str(java),'-version'],capture_output=True,text=True,timeout=10);match=re.search(r'version "(\d+)',detected.stderr+detected.stdout)
   if not match or int(match.group(1))!=21:errors.append('This reproducible profile requires JDK 21; select it explicitly.')
  except (OSError,subprocess.TimeoutExpired):errors.append('Java version check failed.')
 if not javac or not Path(javac).is_file():errors.append('Full JDK 21 required: javac launcher missing (a compiler module alone is not a complete toolchain installation).')
 components={'platform':select_platform(sdk,versions['compileSdk']),'build_tools':sdk/'build-tools'/versions['buildTools']/('aapt2'+ext),'ndk':sdk/'ndk'/versions['ndkVersion']/'source.properties','sdk_licence_record':sdk/'licenses'/'android-sdk-license'}
 for name,p in components.items():
  if not p.is_file():errors.append('Missing '+name+'; install/review through Android Studio yourself.')
 if not list((sdk/'cmake').glob('*/bin/cmake*')) and not shutil.which('cmake'):errors.append('CMake required for React Native New Architecture.')
 if not (ROOT/'android/app/debug.keystore').is_file():errors.append('Local debug keystore missing; run the Node build driver to create a local development key.')
 wrapper=ROOT/'android/gradle/wrapper/gradle-wrapper.jar';properties=ROOT/'android/gradle/wrapper/gradle-wrapper.properties'
 if not wrapper.is_file() or hashlib.sha256(wrapper.read_bytes()).hexdigest()!=WRAPPER_SHA:errors.append('Unexpected Gradle bootstrap JAR. Verify against the published Gradle 9.3.1 bootstrap checksum.')
 if not properties.is_file() or 'distributionSha256Sum='+DIST_SHA not in properties.read_text():errors.append('Gradle 9.4.1 distribution checksum missing; restore the checked-in wrapper properties.')
 value=env.get('TRANSITGO_API_URL','')
 if value:
  try:
   u=urllib.parse.urlsplit(value);local=u.hostname in ('localhost','127.0.0.1')
   try:local=local or ipaddress.ip_address(u.hostname).is_private
   except ValueError:pass
   if u.username or u.password or u.query or u.fragment or not u.path.rstrip('/').endswith('/api/v1') or not u.hostname:raise ValueError()
   if u.scheme!='https' and not (target=='debug' and u.scheme=='http' and local and env.get('TRANSITGO_LOCAL_HTTP')=='1'):raise ValueError()
  except (ValueError,TypeError):errors.append('Invalid public backend URL: require credential-free HTTPS /api/v1, no query/fragment; explicit local HTTP is debug-only.')
 for key in env:
  if key.startswith('TRANSITGO_PUBLIC_') and re.search(r'token|secret|password|credential|api_key',key,re.I):errors.append('Remove sensitive public build variable: '+key)
 return {'at_utc':datetime.now(timezone.utc).isoformat(),'ready':not errors,'errors':errors,'versions':versions,'sdk_configured':sdk.is_dir(),'licences_accepted_by_script':False,'network_downloads_by_preflight':False}
def build_command(target):
 task,abi,_=TARGETS[target];args=[str(ROOT/'android'/('gradlew.bat' if os.name=='nt' else 'gradlew')),':app:'+task,'--no-daemon','--console','plain','-Pandroid.builder.sdkDownload=false']
 if target!='debug':args.append('-Ptransitgo.devRelease=true')
 if abi:args.append('-PreactNativeArchitectures='+abi)
 return args
def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('target',choices=TARGETS,nargs='?',default='debug');parser.add_argument('--check',action='store_true');args=parser.parse_args()
 report=preflight(target=args.target);out=ROOT/'artifacts';out.mkdir(exist_ok=True);(out/'preflight.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
 if not report['ready']:return 2
 if args.check:return 0
 from inspect_android import inspect_archive
 # No inherited shared pilot/provider credential is forwarded into Gradle.
 env={k:v for k,v in os.environ.items() if not re.search(r'(PILOT_TOKEN|MAPPLS.*KEY|RECLAIM.*TOKEN)',k,re.I)}
 result=subprocess.run(build_command(args.target),cwd=ROOT/'android',env=env)
 if result.returncode:return result.returncode
 source=ROOT/'android/app/build/outputs'/('bundle/release/app-release.aab' if args.target=='aab' else 'apk/'+TARGETS[args.target][2])
 if not source.is_file():raise RuntimeError('Gradle exited successfully but the expected output is absent; no artifact claimed.')
 dest=out/('transitgo-'+args.target+source.suffix);shutil.copy2(source,dest)
 report_preflight_min=report['versions']['minSdk'];report_preflight_target=report['versions']['targetSdk']
 report=inspect_archive(dest,sdk=Path(os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT','')))
 (out/(dest.name+'.json')).write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
 if not report['android_structure_present'] or not report['zip_integrity'] or (args.target=='arm64' and report['architectures']!=['arm64-v8a']):raise RuntimeError('Artifact integrity/architecture check failed.')
 if args.target!='debug' and not report['contains_bundled_js']:raise RuntimeError('Expected bundled JavaScript is missing; do not claim Metro-independent launch.')
 if source.suffix=='.aab' and report.get('signature_verified') is not True:raise RuntimeError('AAB JAR-signature verification did not pass; require jarsigner from the full JDK.')
 if source.suffix=='.apk':
  policy=report.get('policy',{})
  if report.get('signature_verified') is not True or not report.get('manifest_verified'):raise RuntimeError('APK signature/manifest verification did not pass. Install Android command-line/build tools for verification.')
  expected=os.getenv('TRANSITGO_ANDROID_PACKAGE','city.transitgo.app')
  if policy.get('min_sdk')!=report_preflight_min or policy.get('target_sdk')!=report_preflight_target or policy.get('package_identifier')!=expected or not policy.get('backup_disabled') or not policy.get('forbidden_permissions_absent'):raise RuntimeError('APK package/backup/permission boundary failed.')
  if args.target!='debug' and (not policy.get('cleartext_disabled') or not policy.get('launcher_only_exported') or not report['hermes_library_present'] or not report['hermes_bytecode_present'] or not report['maplibre_library_present']):raise RuntimeError('Bundled release security/Hermes/MapLibre packaging checks failed.')
 return 0
if __name__=='__main__':sys.exit(main())
