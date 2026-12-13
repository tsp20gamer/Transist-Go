/** Source-policy checks, not a compiled/installed Android application. */
import fs from 'node:fs';
import path from 'node:path';
const {configuration}=require('../scripts/configure.cjs');
test('bundled app configuration remains static, secret-free and HTTPS by default',()=>{
 expect(configuration({}).demoDefault).toBe(true);
 for(const url of ['http://10.0.2.2:3000/api/v1','https://u:p@example.invalid/api/v1','https://example.invalid/api/v1?token=x'])expect(()=>configuration({TRANSITGO_API_URL:url})).toThrow();
 expect(configuration({TRANSITGO_API_URL:'https://example.invalid/api/v1'}).apiBaseUrl).toBe('https://example.invalid/api/v1');
});
test('native Android project uses only React Native with hardening and opt-in personal signing',()=>{
 const root=path.resolve(__dirname,'..');const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
 expect(Object.keys({...pkg.dependencies,...pkg.devDependencies}).filter(k=>/^(expo|@expo\/|jest-expo)/.test(k))).toEqual([]);
 for(const name of ['settings.gradle','build.gradle','app/build.gradle','gradle.properties'])expect(fs.readFileSync(path.join(root,'android',name),'utf8')).not.toMatch(/expo/i);
 const props=fs.readFileSync(path.join(root,'android/gradle.properties'),'utf8');expect(props).toContain('hermesEnabled=true');expect(props).toContain('newArchEnabled=true');expect(props).toContain('android.builder.sdkDownload=false');
 const gradle=fs.readFileSync(path.join(root,'android/app/build.gradle'),'utf8');expect(gradle).toContain("findProperty('transitgo.devRelease') == 'true'");expect(gradle).toContain('minifyEnabled true');
 const manifest=fs.readFileSync(path.join(root,'android/app/src/main/AndroidManifest.xml'),'utf8');expect(manifest).toContain('android:usesCleartextTraffic="false"');expect(manifest).toContain('android:allowBackup="false"');expect(manifest).not.toMatch(/expo\.|expo-|exp\+/i);
});
test('build preflight fails closed without licensed tools and all release commands bundle JS',()=>{
 const {preflight,command}=require('../scripts/build-android.cjs');
 const r=preflight({PATH:'/nonexistent',ANDROID_HOME:'/nonexistent/transitgo-sdk'});expect(r.ready).toBe(false);expect(r.licences_accepted).toBe(false);expect(r.source_upload).toBe(false);expect(r.errors.some((s:string)=>s.includes('platform'))).toBe(true);
 expect(command('arm64')).toContain('-PreactNativeArchitectures=arm64-v8a');expect(command('bundled')).toContain(':app:assembleRelease');expect(command('debug')).not.toContain('-Ptransitgo.devRelease=true');expect(command('arm64')).toContain('-Pandroid.builder.sdkDownload=false');
});
