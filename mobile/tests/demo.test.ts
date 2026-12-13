/** Bundled REAL archived GTFS excerpt; simulated connectivity only, not live/device validation. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {onlineManager} from '@tanstack/react-query';
import {DemoClient,DEMO,DEMO_NOTICE} from '../src/demo/client';
import {staticRequest} from '../src/services/api';
import {EMPTY,readPreferences,writePreferences,clearLocal,readCache,cacheStatic} from '../src/storage/store';
import {capabilities,configuration,journey,records,route,trip,stop} from '../src/services/validation';
import {suppliedGeometry} from '../src/logic/geometry';
const api=new DemoClient(),first=DEMO.stops[0],last=DEMO.stops[8];
const params={origin:first.stop_id,destination:last.stop_id,when:DEMO.provenance.reference_when,mode:'depart'};
beforeEach(async()=>{await AsyncStorage.clear();onlineManager.setOnline(true);});
afterEach(()=>onlineManager.setOnline(true));
test('demo explicitly identifies archived data and cannot enable live features',async()=>{
 const caps=capabilities(await api.capabilities());expect(caps.mode).toBe('schedule');expect(caps.live_positions).toBe(false);
 expect(configuration(await api.configuration()).map.offline_schematic).toBe(true);
 expect((await api.positions({})).vehicles).toEqual([]);await expect(api.vehicle('anything')).rejects.toMatchObject({status:404});
 expect(DEMO_NOTICE).toMatch(/no live GPS/);expect(DEMO.provenance.source_archive_sha256).toHaveLength(64);expect(DEMO.provenance.licence).toBe('ODbL-1.0');
});
test('all 36 archived forward journeys retain valid ordered trip records and no predictions',async()=>{
 for(let i=0;i<8;i++)for(let k=i+1;k<9;k++){
 const r=journey(await api.journeys({...params,origin:DEMO.stops[i].stop_id,destination:DEMO.stops[k].stop_id}));expect(r.itineraries).toHaveLength(1);
 const leg=r.itineraries[0].legs[0];expect(leg.trip_id).toBe(DEMO.trip.trip_id);expect(leg.from_sequence).toBe(i+1);expect(leg.to_sequence).toBe(k+1);expect(leg.live).toEqual({status:'unavailable'});
 expect(Date.parse(leg.arrival)-Date.parse(leg.departure)).toBe(leg.duration_seconds*1000);
 }
});
test('demo does not invent reverse services, dates, transfers or later departures',async()=>{
 for(const p of [{...params,origin:last.stop_id,destination:first.stop_id},{...params,when:'2026-11-27T03:00:00+05:30'},{...params,when:'2026-11-26T22:00:00+05:30'},{...params,origin:'unsupported'}])expect((await api.journeys(p)).itineraries).toEqual([]);
 const r=await api.journeys({...params,mode:'arrive',when:'2026-11-26T04:00:00+05:30'});expect(r.itineraries).toHaveLength(1);expect(r.itineraries[0].transfers).toBe(0);
});
test('demo SDK supports route, trip, stop, search, departures and supplied shape contracts',async()=>{
 expect(records((await api.routes('90U/B')).routes).map(route)).toHaveLength(1);
 expect((await api.routes('unavailable')).routes).toEqual([]);
 expect(route((await api.routeInfo(DEMO.route.route_id)).route as Record<string,unknown>).route_id).toBe(DEMO.route.route_id);
 expect(records((await api.routeTrips(DEMO.route.route_id)).trips).map(trip)).toHaveLength(1);
 expect(records((await api.trip(DEMO.trip.trip_id)).stops).map(stop)).toHaveLength(9);
 expect((await api.search('Bandlaguda','stops')).items.length).toBeGreaterThan(0);
 expect((await api.viewportStops('78,17,79,18')).stops).toHaveLength(9);
 expect((await api.departures(first.stop_id)).departures[0].scheduled_departure).toBe(Date.parse('2026-11-26T03:45:00+05:30')/1000);
 expect((await api.arrivals(first.stop_id)).arrivals).toEqual([]);
 expect(suppliedGeometry([await api.geometry(DEMO.route.route_id,DEMO.trip.trip_id,1,9)]).features).toHaveLength(1);
 await expect(api.geometry('wrong',DEMO.trip.trip_id,1,9)).rejects.toMatchObject({status:404});
 await expect(api.nearby(17,78)).rejects.toMatchObject({code:'demo_coverage'});
});
test('local demo operates offline without network or normal schedule-cache fallback',async()=>{
 onlineManager.setOnline(false);const network=jest.spyOn(global,'fetch');
 const r=await staticRequest('journey:demo',()=>api.journeys(params),undefined,true);expect(r.itineraries).toHaveLength(1);
 expect(network).not.toHaveBeenCalled();expect(await readCache('journey:demo')).toBeUndefined();
 await cacheStatic('route:x',{route:DEMO.route});
 await expect(staticRequest('route:x',()=>api.routeInfo('wrong'),undefined,true)).rejects.toMatchObject({status:404});
 await expect(staticRequest('route:x',async()=>({route:DEMO.route}),undefined,true)).rejects.toThrow('explicitly labelled');
 network.mockRestore();
});
test('demo requests respect cancellation without normal cache reuse',async()=>{
 const c=new AbortController();c.abort();await expect(staticRequest('routes:x',()=>api.routes(),c.signal,true)).rejects.toThrow('cancelled');await expect(api.routes('',0,c.signal)).rejects.toMatchObject({name:'AbortError'});
});
test('demo saved journeys and favourites are isolated from normal saved data',async()=>{
 const sample=(await api.journeys(params)).itineraries[0];
 await writePreferences({...EMPTY,demoMode:true,favourites:[{id:'normal',kind:'route',name:'Normal saved route'}]});
 await writePreferences({...EMPTY,favourites:[{id:DEMO.route.route_id,kind:'route',name:'Archived demo'}],journeys:[{value:sample,savedAt:Date.now()}]},'demo');
 expect((await readPreferences()).favourites[0].id).toBe('normal');expect((await readPreferences('demo')).journeys[0].value.id).toMatch(/^demo:/);
 await clearLocal();expect(await readPreferences()).toEqual(EMPTY);expect(await readPreferences('demo')).toEqual(EMPTY);
});
