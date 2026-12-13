const path=require('node:path'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'dist-android');fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
const config=require('./configure.cjs').configuration();fs.writeFileSync(path.join(root,'src/config/build.json'),JSON.stringify(config)+'\n');
const cli=path.join(path.dirname(require.resolve('react-native/package.json')),'cli.js');let r=spawnSync(process.execPath,[cli,'bundle','--platform','android','--dev','false','--entry-file','index.js','--bundle-output',path.join(out,'index.android.bundle'),'--assets-dest',path.join(out,'assets'),'--max-workers','2'],{cwd:root,stdio:'inherit'});if(r.status)process.exit(r.status||1);
const base=path.dirname(require.resolve('hermes-compiler/package.json',{paths:[path.dirname(require.resolve('react-native/package.json'))]}));
const platform=process.platform==='win32'?'win64-bin':process.platform==='darwin'?'osx-bin':'linux64-bin';
r=spawnSync(path.join(base,'hermesc',platform,process.platform==='win32'?'hermesc.exe':'hermesc'),['-O','-Wno-undefined-variable','-emit-binary','-out',path.join(out,'index.android.hbc'),path.join(out,'index.android.bundle')],{cwd:root,stdio:'inherit'});if(r.status)process.exit(r.status||1);
console.log('Standalone JS/Hermes bundle exported. This is NOT an APK.');
