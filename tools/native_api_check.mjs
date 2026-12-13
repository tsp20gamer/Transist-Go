/** Actual HTTP against local TransitGo/installed GTFS. Does not poll upstream GPS. */
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {TransitGoClient}=require(process.argv[2]);
const api=new TransitGoClient(process.env.TRANSITGO_CHECK_URL||'http://127.0.0.1:8877/api/v1',null,fetch,20000);
const results=[];
async function check(name,run){const start=performance.now();const value=await run();results.push({name,latency_ms:+(performance.now()-start).toFixed(2),...value});}
await check('capabilities',async()=>{const r=await api.capabilities();assert.equal(r.mode,'schedule');assert.equal(r.live_positions,false);return {mode:r.mode,live_positions:r.live_positions};});
await check('configuration',async()=>{const r=await api.configuration();assert.equal(r.timezone,'Asia/Kolkata');return {timezone:r.timezone,minimum_poll_seconds:r.polling.minimum_seconds};});
await check('exact_stop_search',async()=>{const r=await api.stops('Kukatpally');assert.ok(r.stops.length);return {stop_count:r.stops.length,first_stop:r.stops[0]};});
let routeId;
await check('route_search',async()=>{const r=await api.routes('277D');assert.ok(r.routes.length);routeId=r.routes[0].route_id;return {route_count:r.routes.length,first_route:r.routes[0]};});
await check('paged_route_trips',async()=>{const metadata=await api.routeInfo(routeId);assert.deepEqual(metadata.trips,[]);const r=await api.routeTrips(routeId);assert.ok(r.trips.length&&r.trips.length<=30);return {trip_count:r.trips.length,next_cursor:r.next_cursor};});
await check('trip_sequences',async()=>{const r=await api.route(routeId);const t=r.trips[0].trip_id;const calls=await api.trip(t);assert.ok(calls.stops.length>1);assert.ok(calls.stops.every((s,i,a)=>i===0||Number(s.stop_sequence)>Number(a[i-1].stop_sequence)));return {route_id:routeId,trip_id:t,stop_count:calls.stops.length,first_stop:calls.stops[0],last_stop:calls.stops.at(-1)};});
await check('viewport_stops',async()=>{const r=await api.viewportStops('78.3,17.25,78.65,17.6');assert.ok(r.stops.length<=200);assert.ok(r.stops.length);return {count:r.stops.length,truncated:r.truncated,next_cursor:r.next_cursor};});
await check('dated_scheduled_departures',async()=>{const r=await api.departures('NUmq3A4e','2026-11-26T08:00:00+05:30');assert.ok(r.departures.length);return {stop_id:r.stop_id,count:r.departures.length,first:r.departures[0]};});
await check('arrive_by_bus_transfers',async()=>{const r=await api.journeys({origin:'NUmq3A4e',destination:'5dtFSqm8',when:'2026-11-26T09:00:00+05:30',mode:'arrive'});assert.ok(r.itineraries.length);assert.ok(r.itineraries.every(j=>j.legs.every(l=>l.live.status==='unavailable')));return {itineraries:r.itineraries.length,first:r.itineraries[0]};});
await check('verified_shape',async()=>{const r=await api.geometry('pF00uTK6','41744829',1,9);assert.ok(r.coordinates.length>1);return {geometry_status:r.geometry_status,coordinate_count:r.coordinates.length,stop_count:r.stops.length};});
await check('public_gps_unavailable',async()=>{const r=await api.positions({bbox:'78.3,17.25,78.65,17.6',limit:'100'});assert.deepEqual(r.vehicles,[]);return {vehicle_count:0};});
const result={at_utc:new Date().toISOString(),classification:'Actual local HTTP shared SDK / real pinned static GTFS; no upstream live poll, no passenger arrival validation, no Android device',passed:results.length,results};
writeFileSync(process.argv[3],JSON.stringify(result,null,2));console.log(JSON.stringify({passed:result.passed,at_utc:result.at_utc}));
