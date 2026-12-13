import {ArchiveClient,directRoutes} from '../src/archive/client';
import {staticRequest} from '../src/services/api';
import {onlineManager} from '@tanstack/react-query';

test('bundled source finds real published routes and stops with no internet or server URL',async()=>{
 const before=onlineManager.isOnline();
 const fetch=jest.spyOn(global,'fetch').mockRejectedValue(Error('No network'));
 onlineManager.setOnline(false);
 try{
  const api=new ArchiveClient();
  const res=await staticRequest('routes:277d',()=>api.routes('277D'),undefined,true);
  expect(res.offline_reference).toBe(true);
  expect(res.routes.some(r=>r.route_short_name==='277D')).toBe(true);
  const stop=await api.stops('Charminar');
  expect(stop.stops.some(s=>s.stop_name==='Charminar')).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
 }finally{onlineManager.setOnline(before);fetch.mockRestore();}
});
test('single-direction stop patterns preserve boarding order in the direct planner',async()=>{
 const api=new ArchiveClient();
 const r=(await api.routes('277D')).routes.find(x=>x.route_short_name==='277D')!;
 const trip=(await api.routeTrips(String(r.route_id))).trips[0];
 const stops=(await api.trip(String(trip.trip_id))).stops;
 expect(stops.length).toBeGreaterThan(2);
 const from=String(stops[0].stop_id),to=String(stops[stops.length-1].stop_id);
 expect(directRoutes(from,to).some(v=>v.route_id===r.route_id)).toBe(true);
 expect(directRoutes(from,from)).toEqual([]);
});
test('nearby computation returns local ordered distances without promising current departures',async()=>{
 const api=new ArchiveClient();
 const nearby=await api.nearby(17.358,78.474);
 expect(nearby.stops.length).toBeGreaterThan(0);
 expect(Number(nearby.stops[0].distance_m)).toBeLessThan(300);
 const times=await api.departures(String(nearby.stops[0].stop_id));
 expect(times.departures).toEqual([]);
 await expect(api.journeys({})).rejects.toThrow('current timetable source');
});
