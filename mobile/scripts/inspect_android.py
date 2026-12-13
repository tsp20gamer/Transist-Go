#!/usr/bin/env python3
"""Inspect actual APK/AAB files. ZIP analysis alone cannot verify a manifest or signature."""
import argparse,hashlib,json,shutil,subprocess,zipfile,xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

def inspect_archive(file,sdk=None):
 file=Path(file);sdk=Path(sdk) if sdk else None
 with zipfile.ZipFile(file) as archive:
  infos=archive.infolist();names=[p.filename for p in infos];buckets=defaultdict(lambda:{'compressed_bytes':0,'uncompressed_bytes':0,'files':0});abis=set();libraries=[]
  for i in infos:
   n=i.filename
   if '/lib/' in '/'+n and n.endswith('.so'):
    pieces=n.split('/');idx=pieces.index('lib');abis.add(pieces[idx+1]);libraries.append({'name':n,'compressed_bytes':i.compress_size,'uncompressed_bytes':i.file_size})
   group='native_libraries' if n.endswith('.so') else 'dex' if n.endswith('.dex') else 'javascript' if n.endswith(('.bundle','.hbc')) else 'fonts' if n.endswith(('.ttf','.otf')) else 'resources' if n.startswith(('res/','base/res/')) or n.endswith('resources.arsc') else 'other'
   b=buckets[group];b['files']+=1;b['compressed_bytes']+=i.compress_size;b['uncompressed_bytes']+=i.file_size
  r={'file':file.name,'bytes':file.stat().st_size,'sha256':hashlib.sha256(file.read_bytes()).hexdigest(),'zip_integrity':archive.testzip() is None,'architectures':sorted(abis),'categories':dict(buckets),'native_libraries':libraries,'container_overhead_bytes':file.stat().st_size-sum(i.compress_size for i in infos),'android_structure_present':('AndroidManifest.xml' in names and any(n.startswith('classes') and n.endswith('.dex') for n in names)) if file.suffix=='.apk' else ('base/manifest/AndroidManifest.xml' in names and any(n.startswith('base/dex/') for n in names)),'contains_bundled_js':any(n in ('assets/index.android.bundle','base/assets/index.android.bundle') for n in names),'hermes_bytecode_present':any(archive.open(n).read(8)==bytes.fromhex('c61fbc03c103191f') for n in names if n in ('assets/index.android.bundle','base/assets/index.android.bundle')),'hermes_library_present':any('hermes' in n.lower() and n.endswith('.so') for n in names),'maplibre_library_present':any(('maplibre' in n.lower() or 'mapbox' in n.lower()) and n.endswith('.so') for n in names),'full_gtfs_candidate_present':any(n.endswith(('.sqlite','.db','.zip')) for n in names),'signature_verified':None,'manifest_verified':False,'installed_bytes':None,'download_size_estimate':None,'limitations':['File size is the on-disk artifact, not store download or installed size.','Library names indicate packaging, not successful native rendering/execution.']}
 if file.suffix=='.aab':
  signer=shutil.which('jarsigner')
  if signer:
   p=subprocess.run([signer,'-J-Duser.language=en','-J-Duser.country=US','-verify',str(file.resolve())],capture_output=True,text=True);r['signature_verified']=p.returncode==0 and 'jar verified.' in p.stdout.lower();r['signature_verification_output']=p.stdout+p.stderr
 if file.suffix=='.apk':
  ext='.bat' if __import__('os').name=='nt' else ''
  signers=sorted((sdk/'build-tools').glob('*/apksigner'+ext)) if sdk else []
  signer=str(signers[-1]) if signers else shutil.which('apksigner')
  if signer:
   p=subprocess.run([signer,'verify','--verbose','--print-certs',str(file.resolve())],capture_output=True,text=True);r['signature_verified']=p.returncode==0;r['signature_verification_output']=p.stdout+p.stderr
  analyzers=sorted((sdk/'cmdline-tools').glob('*/bin/apkanalyzer'+ext)) if sdk else []
  analyzer=str(analyzers[-1]) if analyzers else shutil.which('apkanalyzer')
  if analyzer:
   manifest={}
   for field in ['application-id','min-sdk','target-sdk','permissions','debuggable','print']:
    p=subprocess.run([analyzer,'manifest',field,str(file.resolve())],capture_output=True,text=True);manifest[field]={'exit_code':p.returncode,'output':p.stdout.strip()}
   r['manifest']=manifest;r['manifest_verified']=all(v['exit_code']==0 for v in manifest.values())
   if r['manifest_verified']:
    xml=ET.fromstring(manifest['print']['output']);ns='{http://schemas.android.com/apk/res/android}';app=xml.find('application');permissions=[e.get(ns+'name') for e in xml.findall('uses-permission')];exported=[{'kind':e.tag,'name':e.get(ns+'name')} for e in app if e.get(ns+'exported')=='true'];forbidden={'android.permission.ACCESS_BACKGROUND_LOCATION','android.permission.FOREGROUND_SERVICE_LOCATION','android.permission.POST_NOTIFICATIONS','com.google.android.gms.permission.AD_ID','android.permission.READ_PHONE_STATE'}
    r['policy']={'package_identifier':xml.get('package'),'min_sdk':manifest['min-sdk']['output'],'target_sdk':manifest['target-sdk']['output'],'backup_disabled':app.get(ns+'allowBackup')=='false','cleartext_disabled':app.get(ns+'usesCleartextTraffic')=='false','forbidden_permissions_absent':not bool(set(permissions)&forbidden),'exported_components':exported,'launcher_only_exported':all(x['kind']=='activity' and x['name'].endswith('.MainActivity') for x in exported)}
 return r
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('file');p.add_argument('--sdk');p.add_argument('--output');a=p.parse_args();r=inspect_archive(a.file,a.sdk);text=json.dumps(r,indent=2);print(text)
 if a.output:Path(a.output).write_text(text+'\n')
