import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {gunzipSync} from "node:zlib";
import {makeHandler} from "./schedule.mjs";
import {allowedAsset,maxBody,readBytes} from "./io.mjs";

const fixture={
 "catalog-meta":{version:1,asset_count:132,routes_total:1,stops_total:2,trips_total:1,timed_departures:true,calendars:[["20261202","20261203",127,{"20261203":false}]],provenance:{}},
 "catalog-routes":[["R1","277D","Direct route"]],
 "catalog-stops":[["from","Koti",17.38,78.48],["to","Chadarghat",17.37,78.49]],
 "catalog-patterns":[["trip","0","0",[0,1]]],
 "departures-00":{"0":[["trip",0,0,86460,86460,1]]},
 "departures-01":{"1":[["trip",0,0,87000,87000,2]]},
};
fixture["catalog-patterns"][0][1]=0;
const stamp="2026-12-03T00:00:00+05:30";
const handler=makeHandler(async n=>{
 if(!Object.hasOwn(fixture,n))throw Error("missing fixture");
 return fixture[n];
},{now:()=>Date.parse(stamp)});
const u=(route,p={})=>"https://transit.invalid/functions/v1/transitgo-schedule/api/v1/"+route+"?"+new URLSearchParams(p);
const answer=async (h,path,opts={})=>{
 const response=await h(new Request(u(path,opts)));
 return {response,body:await response.json()};
};

test("public schedule queries enforce method/path bounds and never include server secrets",async()=>{
 const wrong=await handler(new Request(u("routes"),{method:"POST",body:"{}"}));
 assert.equal(wrong.status,404);
 assert.equal((await answer(handler,"stops/nearby",{lat:"",lon:78})).response.status,422);
 assert.equal((await answer(handler,"stops",{bbox:"0,0,-1,1"})).response.status,422);
 assert.equal((await answer(handler,"routes",{cursor:"-1"})).response.status,422);
 assert.equal((await answer(handler,"sources/unknown")).response.status,404);
 assert.equal(allowedAsset.test("../seed"),false);
 assert.equal(allowedAsset.test("departures-40"),false);
 const r=await answer(handler,"capabilities");
 assert.equal(r.response.status,200);assert.equal(r.body.direct_only,true);assert.equal(r.body.live_positions,false);
 assert.doesNotMatch(JSON.stringify(r.body),/secret|service_role/i);
});
test("quoted GTFS 24:01 belongs to the previous service day, not after-midnight date",async()=>{
 const {response,body}=await answer(handler,"stops/from/departures",{when:stamp});
 assert.equal(response.headers.get("cache-control"),"no-store");
 assert.equal(body.coverage_available,true);
 assert.equal(body.departures.length,1);
 assert.equal(body.departures[0].service_date,"20261202");
 assert.equal(body.departures[0].scheduled_departure,Date.parse("2026-12-03T00:01:00+05:30")/1000);
 assert.equal((await answer(handler,"stops/from/departures",{when:"2026-12-04T00:00:00+05:30"})).body.departures.length,0);
});
test("timed planner respects service date, arrival window and order",async()=>{
 const {body}=await answer(handler,"journeys",{origin:"from",destination:"to",when:stamp});
 assert.equal(body.itineraries.length,1);
 assert.equal(body.itineraries[0].legs[0].from_sequence,1);
 assert.equal(body.itineraries[0].legs[0].to_sequence,2);
 assert.equal(body.itineraries[0].duration_seconds,540);
 assert.equal(body.itineraries[0].transfers,0);
 assert.equal(body.itineraries[0].initial_wait_seconds,60);
 assert.equal((await answer(handler,"journeys",{origin:"to",destination:"from",when:stamp})).body.itineraries.length,0);
 assert.equal((await answer(handler,"journeys",{origin:"from",destination:"to",mode:"arrive",when:"2026-12-03T00:11:00+05:30"})).body.itineraries.length,1);
 assert.equal((await answer(handler,"journeys",{origin:"from",destination:"to",mode:"arrive",when:"2026-12-03T00:02:00+05:30"})).body.itineraries.length,0);
});
test("seed reads reject oversize streams and asset names are scoped to the timetable",async()=>{
 await assert.rejects(readBytes(new Request("https://transit.invalid",{method:"POST",body:"a".repeat(maxBody+1)}),maxBody),/too large/);
 assert.equal(allowedAsset.test("catalog-routes"),true);
 assert.equal(allowedAsset.test("departures-3f"),true);
 assert.equal(allowedAsset.test("trip-00"),false);
 assert.equal(allowedAsset.test("transitgo_live"),false);
});

const realAssets=process.env.ASSET_DIR;
test("pinned real archive supplies route details, real departures and direct scheduled journeys", {skip:!realAssets},async()=>{
 const handle=makeHandler(async n=>JSON.parse(gunzipSync(await readFile(realAssets+"/"+n+".json.gz"))));
 const when="2026-12-03T08:00:00+05:30";
 const available=await answer(handle,"sources/status");
 assert.equal(available.body.sources.route_count,7881);assert.equal(available.body.sources.stop_count,14765);assert.equal(available.body.sources.trip_count,56977);
 assert.ok((await answer(handle,"stops",{q:"Charminar"})).body.stops.some(s=>s.stop_id==="RgqMpbyP"));
 assert.ok((await answer(handle,"routes",{q:"277D"})).body.routes.some(s=>s.route_id==="00OqzfuB"));
 const stops=(await answer(handle,"trips/41734595")).body.stops;
 assert.equal(stops[0].stop_id,"9ahqTeb2");assert.equal(stops[0].departure_time,"07:00:00");
 assert.ok((await answer(handle,"stops/nearby",{lat:17.358,lon:78.474})).body.stops[0].distance_m<300);
 const departures=(await answer(handle,"stops/9ahqTeb2/departures",{when})).body.departures;
 assert.ok(departures.length>0);assert.ok(departures.every(x=>x.classification==="scheduled"&&x.service_date==="20261203"));
 const results=(await answer(handle,"journeys",{origin:"9ahqTeb2",destination:"bv5t1O6B",when})).body.itineraries;
 assert.ok(results.length>0);assert.ok(results.every(x=>x.transfers===0&&Date.parse(x.departure)>=Date.parse(when)));
 const direct=(await answer(handle,"direct",{origin:"9ahqTeb2",destination:"bv5t1O6B"})).body.routes;
 assert.ok(direct.length<=30&&direct.some(x=>x.route_id==="00OqzfuB"&&x.count===1));
});
