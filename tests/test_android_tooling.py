"""Synthetic archive/build-driver tests; no APK or Android execution evidence."""
import importlib.util,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def module(name):
 spec=importlib.util.spec_from_file_location(name,ROOT/'mobile/scripts'/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

def test_build_targets_never_accept_sdk_licences_and_release_signing_is_opt_in():
 m=module('build_android')
 for name in m.TARGETS:
  c=m.build_command(name)
  assert '-Pandroid.builder.sdkDownload=false' in c
  assert not any('--licenses' in x for x in c)
  assert ('-Ptransitgo.devRelease=true' in c)==(name!='debug')
 assert '-PreactNativeArchitectures=arm64-v8a' in m.build_command('arm64')

def test_preflight_fails_closed_without_an_sdk_or_public_secret_safety():
 r=module('build_android').preflight({'TRANSITGO_PUBLIC_API_KEY':'synthetic-never-used'})
 assert not r['ready'] and not r['licences_accepted_by_script']
 assert any('sensitive public build variable' in e for e in r['errors'])
 assert any('platform' in e for e in r['errors'])

def test_archive_accounting_is_not_misreported_as_an_android_apk(tmp_path):
 file=tmp_path/'synthetic-archive.fixture.zip'
 with zipfile.ZipFile(file,'w') as z:
  z.writestr('lib/arm64-v8a/libhermes.so',b'labelled non-executable fixture');z.writestr('assets/index.android.bundle',b'labelled fixture, not a compiled APK')
 r=module('inspect_android').inspect_archive(file)
 assert r['zip_integrity'] and r['architectures']==['arm64-v8a']
 assert r['signature_verified'] is None and not r['manifest_verified']
 assert r['installed_bytes'] is None

def test_frame_and_launch_parsers_keep_fixture_timings_separate_from_device_claims():
 m=module('measure_device')
 assert m.activity_times('TotalTime: 123\nWaitTime: 150\n')=={'TotalTime':123,'WaitTime':150}
 assert m.frame_durations('no actual samples')['fps'] is None
 result=m.frame_durations('Flags,IntendedVsync,FrameCompleted\n0,1000000,21000000\n1,1,9999999\n')
 assert result['samples']==1 and result['median_ms']==20 and result['fps'] is None

def test_platform_selector_accepts_published_minor_zero_sdk_directory(tmp_path):
 m=module('build_android');jar=tmp_path/'platforms/android-37.0/android.jar';jar.parent.mkdir(parents=True);jar.write_bytes(b'synthetic non-compiler fixture')
 assert m.select_platform(tmp_path,'37')==jar

def test_public_backend_configuration_cannot_embed_credentials_or_enable_release_http():
 m=module('build_android')
 for url in ['https://user:synthetic@example.invalid/api/v1','https://example.invalid/api/v1?token=synthetic','http://10.0.2.2:3000/api/v1']:
  r=m.preflight({'TRANSITGO_API_URL':url,'TRANSITGO_LOCAL_HTTP':'1'},target='bundled')
  assert any('Invalid public backend URL' in e for e in r['errors'])
