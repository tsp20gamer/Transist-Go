/** Actual loopback HTTP with a labelled synthetic server. No Android or upstream transport evidence. */
import http from 'node:http';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {writeFileSync} from 'node:fs';
const require=createRequire(import.meta.url);const {TransitGoClient}=require(process.argv[2]);const {QueryClient}=require('../mobile/node_modules/@tanstack/react-query');
let behavior='ok',requests=0;const pending=new Set();
const server=http.createServer((req,res)=>{requests++;res.setHeader('Content-Type','application/json');const send=()=>{pending.delete(t);if(res.destroyed)return;if(behavior==='outage'){res.statusCode=503;res.end(JSON.stringify({error:{code:'service_busy',message:'Synthetic temporary outage'}}));}else if(behavior==='invalid')res.end('{invalid synthetic fixture');else res.end(JSON.stringify({api_version:behavior==='v2'?'2':'1',mode:'schedule',live_positions:false,experimental_intelligence:false,persistent_history_enabled:false}));};const t=setTimeout(send,behavior==='slow'?150:5);pending.add(t);res.on('close',()=>{clearTimeout(t);pending.delete(t);});});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}/api/v1`;const api=new TransitGoClient(base,null,fetch,500);const checks=[];const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
try{
 behavior='outage';await assert.rejects(()=>api.capabilities(),e=>e.status===503);checks.push('temporary outage returns structured 503');
 behavior='ok';assert.equal((await api.capabilities()).mode,'schedule');checks.push('subsequent request recovers');
 behavior='v2';await assert.rejects(()=>api.capabilities(),e=>e.code==='incompatible_api');checks.push('API major mismatch rejected');
 behavior='invalid';await assert.rejects(()=>api.capabilities(),e=>e.code==='invalid_response');checks.push('invalid JSON rejected');
 behavior='slow';await assert.rejects(()=>new TransitGoClient(base,null,fetch,20).capabilities(),e=>e.name==='AbortError');checks.push('slow HTTP response times out');
 behavior='ok';const before=requests;const options={queryKey:['synthetic-sdk-dedup'],queryFn:({signal})=>api.capabilities(signal),staleTime:1000};await Promise.all([client.fetchQuery(options),client.fetchQuery(options)]);assert.equal(requests-before,1);checks.push('one shared TanStack cache deduplicates simultaneous SDK requests');
 writeFileSync(process.argv[3],JSON.stringify({at_utc:new Date().toISOString(),classification:'Actual HTTP to synthetic local failure/recovery server; not GTFS, Reclaim, emulator or physical-device evidence',passed:checks.length,checks},null,2));console.log('Passed',checks.length,'synthetic-server HTTP checks');
}finally{client.clear();for(const t of pending)clearTimeout(t);server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
