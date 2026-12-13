/** Synthetic host JavaScript benchmark. Not an Android performance measurement. */
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import {readdirSync,statSync,readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
const require=createRequire(import.meta.url),{vehicleFeatures}=require(process.argv[2]);
const now=10000,items=Array.from({length:1000},(_,i)=>({id:'synthetic-fixture-'+i,lat:17+i/100000,lon:78+i/100000,timestamp:now-i}));
for(let n=0;n<20;n++)vehicleFeatures(items,now);
const latencies=[];for(let n=0;n<200;n++){const begin=performance.now();vehicleFeatures(items,now);latencies.push(performance.now()-begin);}latencies.sort((a,b)=>a-b);
const walk=(dir)=>readdirSync(dir,{withFileTypes:true}).flatMap(f=>f.isDirectory()?walk(path.join(dir,f.name)):[path.join(dir,f.name)]);
const files=walk('mobile/dist-android'),hbc=files.find(x=>x.endsWith('.hbc'));
const packages=JSON.parse(readFileSync('mobile/package.json'));
const result={at_utc:new Date().toISOString(),classification:'Synthetic host-only feature conversion; no Android startup, UI FPS, device RAM, battery or APK measurements',host:{os:os.platform(),arch:os.arch(),node:process.version,cpu_model:os.cpus()[0].model,logical_cpu_count:os.cpus().length},synthetic_1000_features:{iterations:200,median_ms:+latencies[100].toFixed(3),p95_ms:+latencies[190].toFixed(3),output_bytes:Buffer.byteLength(JSON.stringify(vehicleFeatures(items,now)))},android_export:{hermes_bytecode_bytes:statSync(hbc).size,total_export_files:files.length,total_export_bytes:files.reduce((n,f)=>n+statSync(f).size,0),includes_native_libraries:false,includes_GTFSDataset:false},direct_dependency_count:Object.keys(packages.dependencies).length,android_device:{available:false,universal_apk_bytes:null,arm64_apk_bytes:null,installed_bytes:null,startup_ms:null,ram_mib:null,fps:null,battery:null}};
writeFileSync('evidence/step07/native-source-benchmark.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
