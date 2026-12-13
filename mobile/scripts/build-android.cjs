/** Local Android build; never installs SDKs, accepts licences, creates production keys or uploads source. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),crypto=require('node:crypto');
const {configuration}=require('./configure.cjs');const root=path.resolve(__dirname,'..'),win=process.platform==='win32';
const tasks={debug:'assembleDebug',bundled:'assembleRelease',arm64:'assembleRelease',aab:'bundleRelease'};
function executable(name,home){return home?path.join(home,'bin',name+(win?'.exe':'')):name;}
function preflight(env=process.env){
 const errors=[],toml=fs.readFileSync(path.join(root,'node_modules/react-native/gradle/libs.versions.toml'),'utf8'),versions=Object.fromEntries([...toml.matchAll(/^(\w+)\s*=\s*"([^"]+)"/gm)].map(m=>[m[1],m[2]]));
 const sdk=env.ANDROID_HOME||env.ANDROID_SDK_ROOT||(win?path.join(env.LOCALAPPDATA||'','Android/Sdk'):path.join(os.homedir(),process.platform==='darwin'?'Library/Android/sdk':'Android/Sdk'));
 const studio=win?'C:/Program Files/Android/Android Studio/jbr':process.platform==='darwin'?'/Applications/Android Studio.app/Contents/jbr/Contents/Home':'/opt/android-studio/jbr';
 const jdk=env.JAVA_HOME||(fs.existsSync(studio)?studio:'');
 for(const name of ['java','javac','keytool','jar']){const r=cp.spawnSync(executable(name,jdk),['-version'],{encoding:'utf8',env});if(r.error)errors.push('Full JDK missing '+name+'; install Android Studio and set JAVA_HOME to its jbr directory.');}
 const java=cp.spawnSync(executable('java',jdk),['-version'],{encoding:'utf8',env});const version=((java.stderr||'')+(java.stdout||'')).match(/version \"(\d+)/);if(version&&Number(version[1])<17)errors.push('JDK 17 or newer is required.');
 const platform=['android-'+versions.compileSdk,'android-'+versions.compileSdk+'.0'].find(p=>fs.existsSync(path.join(sdk,'platforms',p,'android.jar')));
 if(!platform)errors.push('Android platform '+versions.compileSdk+' missing. Install/review it in Android Studio SDK Manager.');
 for(const p of ['build-tools/'+versions.buildTools+'/aapt2'+(win?'.exe':''),'build-tools/'+versions.buildTools+'/lib/apksigner.jar','ndk/'+versions.ndkVersion+'/source.properties'])if(!fs.existsSync(path.join(sdk,p)))errors.push('Android SDK component missing: '+p);
 const props=fs.readFileSync(path.join(root,'android/gradle/wrapper/gradle-wrapper.properties'),'utf8');if(!props.includes('distributionSha256Sum=2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb'))errors.push('Pinned Gradle distribution checksum missing.');
 const jar=path.join(root,'android/gradle/wrapper/gradle-wrapper.jar');if(crypto.createHash('sha256').update(fs.readFileSync(jar)).digest('hex')!=='b3a875ddc1f044746e1b1a55f645584505f4a10438c1afea9f15e92a7c42ec13')errors.push('Gradle wrapper JAR checksum changed.');
 return {ready:errors.length===0,errors,sdk,jdk,versions,licences_accepted:false,source_upload:false};
}
function command(target){if(!tasks[target])throw Error('Unknown target');return [':app:'+tasks[target],'--no-daemon','--console','plain','-Pandroid.builder.sdkDownload=false',...(target==='debug'?[]:['-Ptransitgo.devRelease=true']),...(target==='arm64'?['-PreactNativeArchitectures=arm64-v8a']:[])];}
function manifestFlagFalse(xml,attr){
 if(!['allowBackup','usesCleartextTraffic'].includes(attr))throw Error('Unknown manifest flag');
 return new RegExp(String.raw`\b${attr}(?:\(0x[\da-f]+\))?\s*=\s*(?:\(type 0x12\))?(?:false|0x0)(?:\s|$)`,'im').test(xml);
}
module.exports={preflight,command,manifestFlagFalse};
if(require.main===module){
 const target=process.argv[2]||'arm64',out=path.join(root,'artifacts');fs.mkdirSync(out,{recursive:true});
 const report=preflight(),cfg=configuration();if(target!=='debug'&&(cfg.localDevelopment||cfg.apiBaseUrl.startsWith('http:')))report.errors.push('Bundled release forbids cleartext/local HTTP configuration.');report.ready=report.errors.length===0;
 fs.writeFileSync(path.join(out,'preflight.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));if(!report.ready)process.exit(2);if(process.argv.includes('--check'))process.exit(0);
 const env={...process.env,ANDROID_HOME:report.sdk,...(report.jdk?{JAVA_HOME:report.jdk}:{} )};for(const k of Object.keys(env))if(/PILOT_TOKEN|MAPPLS.*KEY|RECLAIM.*TOKEN/i.test(k))delete env[k];
 fs.writeFileSync(path.join(root,'src/config/build.json'),JSON.stringify(cfg)+'\n');
 const run=(bin,args,options={})=>{const r=cp.spawnSync(bin,args,{cwd:path.join(root,'android'),env,stdio:'inherit',...options});if(r.error)throw r.error;if(r.status!==0)process.exit(r.status||1);return r;};
 const key=path.join(root,'android/app/debug.keystore');if(!fs.existsSync(key))run(executable('keytool',report.jdk),['-genkeypair','-keystore',key,'-storepass','android','-keypass','android','-alias','androiddebugkey','-dname','CN=TransitGo Debug,O=TransitGo,C=IN','-keyalg','RSA','-keysize','2048','-validity','10000']);
 // On Windows only a fixed command name/arguments go through cmd; paths/config stay outside shell text.
 const locationCheck=env.TRANSITGO_LOCATION_CHECK==='1'&&target!=='debug';
 run(win?'gradlew.bat':'./gradlew',[...command(target),...(locationCheck?['-Ptransitgo.locationCheck=true']:[])],{shell:win});
 const source=path.join(root,'android/app/build/outputs',target==='aab'?'bundle/release/app-release.aab':target==='debug'?'apk/debug/app-debug.apk':'apk/release/app-release.apk');if(!fs.existsSync(source))throw Error('Expected Android artifact absent; no APK claimed.');
 const dest=path.join(out,'transitgo-'+target+path.extname(source));fs.copyFileSync(source,dest);
 const names=cp.execFileSync(executable('jar',report.jdk),['tf',dest],{env,encoding:'utf8'}).split(/\r?\n/);
 if(target!=='debug'&&!names.some(n=>n.endsWith('assets/index.android.bundle')))throw Error('Standalone JS bundle missing.');
 const abis=[...new Set(names.filter(n=>/^lib\/[^/]+\/.*\.so$/.test(n)).map(n=>n.split('/')[1]))];if(target==='arm64'&&(abis.length!==1||abis[0]!=='arm64-v8a'))throw Error('APK ABI mismatch.');
 if(target!=='aab'){
  run(executable('java',report.jdk),['-jar',path.join(report.sdk,'build-tools',report.versions.buildTools,'lib/apksigner.jar'),'verify','--verbose','--print-certs',dest]);
  const aapt=path.join(report.sdk,'build-tools',report.versions.buildTools,'aapt2'+(win?'.exe':''));const badging=cp.execFileSync(aapt,['dump','badging',dest],{env,encoding:'utf8'});
  const packageName=locationCheck?'city.transitgo.app.mapstreetview':'city.transitgo.app';
  if(!badging.includes(`package: name='${packageName}'`))throw Error('Package identity mismatch.');
  const xml=cp.execFileSync(aapt,['dump','xmltree',dest,'--file','AndroidManifest.xml'],{env,encoding:'utf8'});
  for(const attr of ['allowBackup',...(target==='debug'?[]:['usesCleartextTraffic'])])if(!manifestFlagFalse(xml,attr))throw Error('Manifest security check failed: '+attr);
  const permissions=badging.split('\n').filter(l=>l.startsWith('uses-permission:'));if(permissions.some(l=>/ACCESS_BACKGROUND_LOCATION|FOREGROUND_SERVICE_LOCATION|POST_NOTIFICATIONS|AD_ID/.test(l)))throw Error('Unexpected privacy-sensitive permission.');
  if(target!=='debug'&&(!names.some(n=>/libhermes/.test(n))||!names.some(n=>/libmaplibre|libmapbox-gl/.test(n))))throw Error('Hermes/MapLibre native library absent.');
 }
 const result={file:dest,bytes:fs.statSync(dest).size,sha256:crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex'),architectures:abis,standalone:target!=='debug',signing:'local Android development key, not production',device_tested:false};fs.writeFileSync(dest+'.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}
