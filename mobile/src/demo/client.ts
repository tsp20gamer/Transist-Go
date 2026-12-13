/** Read-only archived GTFS subset, never a network/live GPS provider. */
import data from './schedule.json';
import {TransitGoClient,TransitGoApiError} from '../../../shared/client';
import type {JourneyItinerary} from '../../../shared/contracts';
export const DEMO=data;
export const DEMO_NOTICE='OFFLINE DEMO · archived 26 Nov 2026 timetable · one 9-stop excerpt · no live GPS or current arrivals';
export class DemoClient extends TransitGoClient{
 constructor(){super('demo://local',null,async()=>{throw Error('Demo cannot access the network.');});}
 async request<T>(path:string,signal?:AbortSignal):Promise<T>{
  if(path.startsWith("/")||path.includes("..")||/^(https?:)/i.test(path))throw Error("Use a relative TransitGo API path.");
  if(signal?.aborted)throw Object.assign(Error('Cancelled'),{name:'AbortError'});
  const url=new URL('https://demo.invalid/'+path),parts=url.pathname.split('/').filter(Boolean).map(decodeURIComponent),q=url.searchParams;
  const cursor=Number(q.get('cursor')||0);if(!Number.isSafeInteger(cursor)||cursor<0)throw new TransitGoApiError('Invalid demo pagination.',422,'invalid_input');
  const base={api_version:'1',mode:'schedule',demo_reference:true,dataset_date:DEMO.provenance.service_date};
  const page=(items:unknown[],limit:number)=>{const cursor=Number(q.get('cursor')||0);return {items:items.slice(cursor,cursor+limit),next_cursor:cursor+limit<items.length?cursor+limit:null};};
  let result:object;
  switch(parts[0]){
   case 'capabilities':result={...base,live_positions:false,experimental_intelligence:false,persistent_history_enabled:false,timezone:'Asia/Kolkata',schedule_routing:true,contract_revision:'1.2'};break;
   case 'config':result={...base,timezone:'Asia/Kolkata',scope:'Archived static demo excerpt only',freshness_thresholds_seconds:[90,300,900],polling:{minimum_seconds:30,background_polling:false},limits:{vehicles_per_page:0},map:{raster_url:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',attribution:DEMO.provenance.attribution,offline_schematic:true},experimental_passenger_predictions:false};break;
   case 'sources':case 'intelligence':result={...base,sources:DEMO.provenance,feed:{healthy:false,circuit_state:'demo_disabled'},permission_requirements:['No live data in demo. Public live redistribution permission remains unresolved.']};break;
   case 'vehicles':if(parts.length>1)throw new TransitGoApiError('No vehicle observations exist in demo.',404,'not_found');result={...base,vehicles:[],next_cursor:null};break;
   case 'search':{
    const query=(q.get('q')||'').toLocaleLowerCase(),kind=q.get('kind')||'all';
    const items=[...(['all','routes'].includes(kind)?[{kind:'route',id:DEMO.route.route_id,name:DEMO.route.route_short_name+' · '+DEMO.route.route_long_name}]:[]),...(['all','stops'].includes(kind)?DEMO.stops.map(s=>({kind:'stop',id:s.stop_id,name:s.stop_name})):[])].filter(s=>s.name.toLocaleLowerCase().includes(query));const p=page(items,20);result={...base,...p};break;}
   case 'routes':{
    if(parts[1]&&parts[1]!==DEMO.route.route_id)throw new TransitGoApiError('Route outside the demo excerpt.',404,'not_found');
    if(parts[2]==='trips'){const p=page([DEMO.trip],30);result={...base,route_id:DEMO.route.route_id,trips:p.items,next_cursor:p.next_cursor};}
    else if(parts[2]==='geometry'){const key=q.get('from_sequence')+':'+q.get('to_sequence');const g=(DEMO.geometries as Record<string,object>)[key];if(!g||q.get('trip_id')!==DEMO.trip.trip_id)throw new TransitGoApiError('Shape outside demo excerpt.',404,'not_found');result={...base,route_id:DEMO.route.route_id,trip_id:DEMO.trip.trip_id,...g};}
    else if(parts[1])result={...base,route:DEMO.route,trips:q.get('include_trips')==='false'?[]:[DEMO.trip]};
    else {const text=(q.get('q')||'').toLocaleLowerCase();const p=page((DEMO.route.route_short_name+' '+DEMO.route.route_long_name).toLocaleLowerCase().includes(text)?[DEMO.route]:[],30);result={...base,routes:p.items,next_cursor:p.next_cursor};}break;}
   case 'trips':if(parts[1]!==DEMO.trip.trip_id)throw new TransitGoApiError('Trip outside demo excerpt.',404,'not_found');{const p=page(DEMO.calls,200);result={...base,trip:DEMO.trip,stops:p.items,coordinates:[],next_cursor:p.next_cursor,coverage:DEMO.provenance.coverage};}break;
   case 'stops':{
    if(parts[1]==='nearby')throw new TransitGoApiError('Demo has a sample stop list, not complete nearby coverage. No location request is needed.',422,'demo_coverage');
    const s=DEMO.stops.find(s=>s.stop_id===parts[1]);
    if(parts[1]&&!s)throw new TransitGoApiError('Stop outside the demo excerpt.',404,'not_found');
    if(parts[2]==='arrivals'){result={...base,stop_id:s!.stop_id,arrivals:[],limitations:['Archived schedules only. No live predictions.']};}
    else if(parts[2]==='departures'){const call=DEMO.calls.find(c=>c.stop_id===s!.stop_id)!;result={...base,stop_id:s!.stop_id,departures:[{trip_id:DEMO.trip.trip_id,route_id:DEMO.route.route_id,route:DEMO.route.route_short_name,service_date:'20261126',stop_sequence:call.stop_sequence,scheduled_departure:Date.parse('2026-11-26T00:00:00+05:30')/1000+Number(call.departure_secs),classification:'scheduled'}]};}
    else if(s)result={...base,stop:s};
    else {const query=(q.get('q')||'').toLocaleLowerCase();let stops=DEMO.stops.filter(s=>s.stop_name.toLocaleLowerCase().includes(query));const bbox=q.get('bbox')?.split(',').map(Number);if(bbox?.length===4)stops=stops.filter(s=>Number(s.stop_lon)>=bbox[0]&&Number(s.stop_lon)<=bbox[2]&&Number(s.stop_lat)>=bbox[1]&&Number(s.stop_lat)<=bbox[3]);result={...base,stops,next_cursor:null,truncated:false};}break;}
   case 'journeys':{
    const sample=(DEMO.journeys as unknown as Record<string,JourneyItinerary>)[q.get('origin')+'|'+q.get('destination')];const when=Date.parse(q.get('when')||'');const valid=sample&&Number.isFinite(when)&&(q.get('mode')==='arrive'?Date.parse(sample.arrival)<=when:Date.parse(sample.departure)>=when)&&new Date(when+330*60000).toISOString().slice(0,10)===DEMO.provenance.service_date;
    result={...base,origin:DEMO.stops.find(s=>s.stop_id===q.get('origin')),destination:DEMO.stops.find(s=>s.stop_id===q.get('destination')),requested_at:new Date(Number.isFinite(when)?when:Date.parse(DEMO.provenance.reference_when)).toISOString(),routing_mode:q.get('mode')||'depart',itineraries:valid?[{...sample,initial_wait_seconds:q.get('mode')==='arrive'?0:Math.round((Date.parse(sample.departure)-when)/1000)}]:[],limitations:[DEMO.provenance.coverage,'This is an archived schedule, not current operation. No transfers/walking/fare or predictions in this bounded demo.']};break;}
   default:throw new TransitGoApiError('Feature outside the static demo excerpt.',404,'demo_coverage');
  }
  return JSON.parse(JSON.stringify(result)) as T;
 }
}
