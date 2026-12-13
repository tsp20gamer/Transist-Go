import test from "node:test";
import assert from "node:assert/strict";
import {buildRelay,UPSTREAM_URL} from "./relay.mjs";
const req=(bbox='78.2,17.1,78.7,17.7')=>new Request('https://example.test/transitgo-live?bbox='+bbox);
const pos=(id,stamp,lat=17.4,lon=78.4)=>({id,vehicle:{vehicle:{id,licensePlate:"private-registration"},timestamp:stamp,position:{latitude:lat,longitude:lon,speed:4},trip:{routeId:"277D"}}});
const feed=(timestamp,entity)=>Response.json({header:{gtfsRealtimeVersion:"2.0",incrementality:"FULL_DATASET",timestamp},entity});
test("one shared refresh per warm worker, viewport only and no registrations",async()=>{
 let n=0, ms=1700000000000;
 const r=buildRelay({clock:()=>ms,markerKey:"b".repeat(43),fetcher:async(url,init)=>{
  n++;assert.equal(url,UPSTREAM_URL);assert.equal(init.redirect,"error");
  const t=ms/1000;
  return feed(t,[pos("actual-id",t),pos("too-old",t-90),pos("another-window",t,18.3)]);
 }});
 const result=await Promise.all([r(req()),r(req()),r(req('78.2,18,78.7,18.7'))]);
 const [x,y,z]=await Promise.all(result.map(v=>v.json()));
 assert.equal(n,1);assert.equal(x.enabled,true);assert.equal(x.vehicles.length,1);assert.equal(z.vehicles.length,1);
 assert.equal(x.vehicles[0].id,y.vehicles[0].id);
 assert.match(x.vehicles[0].id,/^bus-[a-f0-9]{24}$/);
 assert.doesNotMatch(JSON.stringify([x,y,z]),/actual-id|private-registration|another-window/);
 assert.equal(result[0].headers.get("cache-control"),"no-store");
 ms+=29900;await r(req());assert.equal(n,1);
 ms+=100;await r(req());assert.equal(n,2);
});
test("unrelated locations, invalid input and writes never fetch upstream",async()=>{
 let n=0;
 const r=buildRelay({fetcher:async()=>{n++;throw Error("must not call");}});
 assert.equal((await r(req("0,0,1,1"))).status,200);
 assert.equal((await r(req("79,18,78,17"))).status,400);
 assert.equal((await r(new Request("https://example.test/transitgo-live/ingest",{method:"POST"}))).status,401);
 assert.equal(n,0);
});
test("large views capped, late provider outage yields no old dots and backs off",async()=>{
 let n=0, ms=1700000000000;
 const r=buildRelay({clock:()=>ms,fetcher:async()=>{
  if(++n>1)throw Error("offline");
  return feed(ms/1000,Array.from({length:270},(_,i)=>pos("pin-"+i,ms/1000)));
 }});
 let x=await (await r(req())).json();
 assert.equal(x.vehicles.length,250);assert.equal(x.truncated,true);
 ms+=30000;
 x=await (await r(req())).json();
 assert.equal(x.enabled,true);assert.equal(x.feed_time,null);assert.deepEqual(x.vehicles,[]);
 await r(req());assert.equal(n,2);
});
