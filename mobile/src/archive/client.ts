import {TransitGoClient,TransitGoApiError} from '../../../shared/client';
import type {StopRecord} from '../../../shared/contracts';
import {validCoordinate} from '../../../shared/freshness';

type Catalogue={
 provenance:{version:string;commit:string;sha256:string};
 routes:[id:string,short:string,long:string][];
 stops:[id:string,name:string,lat:number,lon:number][];
 patterns:[id:string,route:number,direction:string,stops:number[]][];
};
export const ARCHIVE_NOTICE='Offline route reference · 11 Nov 2026 snapshot · not current departures';
export const ARCHIVE_SOURCE='https://github.com/reclaimchennai/tgsrtc/blob/a53ab2ae775c094b9c2c15b09449a652a0cad64c/data/tgsrtc-gtfs.zip';
let cached: ReturnType<typeof index>|undefined;
function index(){
 // Load only when local data are first used; normal servers and explicit sample demo do not parse it.
 // eslint-disable-next-line @typescript-eslint/no-require-imports
 const raw=require('./catalog.json') as unknown as Catalogue;
 const stationIndex=new Map(raw.stops.map((s,i)=>[s[0],i]));
 const routeIndex=new Map(raw.routes.map((r,i)=>[r[0],i]));
 const tripIndex=new Map(raw.patterns.map((p,i)=>[p[0],i]));
 const byRoute=new Map<number,number[]>();
 raw.patterns.forEach((p,i)=>{const a=byRoute.get(p[1]);if(a)a.push(i);else byRoute.set(p[1],[i]);});
 return {raw,stationIndex,routeIndex,tripIndex,byRoute,
  routeTerms:raw.routes.map(r=>norm(r[1]+" "+r[2])),
  stopTerms:raw.stops.map(s=>norm(s[1]))};
}
function db(){return cached??=index();}
const shapeUnavailable='This offline reference has stop lists, not verified route map shapes.';
const departuresUnavailable='Current departures and timed journey planning need a current timetable source.';
const base={api_version:'1',mode:'schedule',dataset_date:'2026-11-11',offline_reference:true};
const fail=(message:string,status=404)=>new TransitGoApiError(message,status,'offline_archive');
function route(r:Catalogue['routes'][number]){return {route_id:r[0],route_short_name:r[1],route_long_name:r[2]};}
// Exact published route ID only. Never infer a route from nearby streets.
export function archivedRoute(id: unknown) {
 if(typeof id!=="string"||!id)return null;
 const {raw,routeIndex}=db();
 const i=routeIndex.get(id);
 return i===undefined?null:route(raw.routes[i]);
}
let eligibleLiveRoutes: ReadonlySet<string> | undefined;
/** Only routes whose pinned GTFS trips all share the same shape, direction and ordered stops. */
export function archivedLivePattern(id:string|null) {
 if(!id)return null;
 const d=db();
 const proof=require("./live-patterns.json") as {sha256:string;routes:string[]};
 if(proof.sha256!==d.raw.provenance.sha256)return null;
 eligibleLiveRoutes??=new Set(proof.routes);
 if(!eligibleLiveRoutes.has(id))return null;
 const r=d.routeIndex.get(id), choices=r===undefined?undefined:d.byRoute.get(r);
 if(!choices||choices.length!==1)return null;
 const p=d.raw.patterns[choices[0]];
 return {tripId:p[0],stops:p[3].map(i=>stop(d.raw.stops[i]))};
}
function stop(s:Catalogue['stops'][number]):StopRecord{return {stop_id:s[0],stop_name:s[1],stop_lat:String(s[2]),stop_lon:String(s[3])};}
function trip(raw:Catalogue,p:Catalogue['patterns'][number]){
 return {trip_id:p[0],route_id:raw.routes[p[1]][0],direction_id:p[2],trip_headsign:raw.stops[p[3][p[3].length-1]][1]};
}
const norm=(s:string)=>s.toLowerCase().replace(/\s+/g,' ').trim();
const sampleStops=(q:string)=>{
 const key=norm(q);
 const {raw,stopTerms}=db();
 return raw.stops.filter((_,i)=>stopTerms[i].includes(key));
};
function distanceM(a:number,b:number,c:number,d:number){
 const rad=Math.PI/180, dlat=(c-a)*rad,dlon=(d-b)*rad;
 const x=Math.sin(dlat/2)**2+Math.cos(a*rad)*Math.cos(c*rad)*Math.sin(dlon/2)**2;
 return Math.round(2*6371000*Math.asin(Math.min(1,Math.sqrt(x))));
}
export function directRoutes(origin:string,destination:string){
 const {raw,stationIndex}=db();
 const from=stationIndex.get(origin),to=stationIndex.get(destination);
 if(from===undefined||to===undefined||from===to)return [];
 const results=new Map<number,ReturnType<typeof route>&{count:number}>();
 for(const p of raw.patterns){
  const i=p[3].indexOf(from);
  if(i<0)continue;
  const j=p[3].indexOf(to,i+1);
  if(j<0)continue;
  const count=j-i;
  if(!results.has(p[1])||results.get(p[1])!.count>count)results.set(p[1],{...route(raw.routes[p[1]]),count});
 }
 return Array.from(results.values()).sort((a,b)=>a.count-b.count).slice(0,30);
}
export class ArchiveClient extends TransitGoClient {
 constructor(){super('archive://local',null,async()=>{throw Error('Offline route reference cannot access the network.');});}
 async request<T>(path:string,signal?:AbortSignal):Promise<T>{
  if(path.startsWith('/')||path.includes('..')||/^(https?:)/i.test(path))throw Error('Use a relative TransitGo API path.');
  if(signal?.aborted)throw Object.assign(Error('Cancelled'),{name:'AbortError'});
  const u=new URL('https://archive.invalid/'+path),q=u.searchParams,p=u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const cursor=Number(q.get('cursor')||0);
  if(!Number.isSafeInteger(cursor)||cursor<0)throw fail('Invalid page.',422);
  const {raw,stationIndex,routeIndex,tripIndex,byRoute,routeTerms}=db();
  const term=norm(q.get('q')||'');
  const filteredRoutes=()=>raw.routes.filter((v,i)=>routeTerms[i].includes(term)||v[0].toLowerCase()===term);
  const page=<R,>(rows:R[],limit:number)=>({items:rows.slice(cursor,cursor+limit),next_cursor:cursor+limit<rows.length?cursor+limit:null});
  let value:object;
  switch(p[0]){
   case 'capabilities':value={live_positions:false,experimental_intelligence:false,persistent_history_enabled:false,timezone:'Asia/Kolkata',schedule_routing:false,contract_revision:'1.2'};break;
   case 'config':value={timezone:'Asia/Kolkata',scope:'Offline route reference',freshness_thresholds_seconds:[90,300,900],polling:{minimum_seconds:30,background_polling:false},limits:{vehicles_per_page:0},map:{raster_url:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',attribution:'Contains data provided by TGSRTC · reclaim.city · ODbL 1.0',offline_schematic:true},experimental_passenger_predictions:false};break;
   case 'sources':value={sources:{...raw.provenance,url:ARCHIVE_SOURCE},feed:{healthy:false,circuit_state:'local_reference'}};break;
   case 'search':{
    const kind=q.get('kind')||'all';
    const rs=['all','routes'].includes(kind)?filteredRoutes().map(r=>({kind:'route',id:r[0],name:r[1]+' · '+r[2]})):[];
    const ss=['all','stops'].includes(kind)?sampleStops(term).map(s=>({kind:'stop',id:s[0],name:s[1]})):[];
    value=page([...rs,...ss],20);break;
   }
   case 'routes':{
    if(!p[1]){const result=page(filteredRoutes(),30);value={routes:result.items.map(route),next_cursor:result.next_cursor};break;}
    const k=routeIndex.get(p[1]);if(k===undefined)throw fail('Route not in the offline reference.');
    if(p[2]==='geometry')throw fail(shapeUnavailable);
    if(p[2]==='trips'){const result=page(byRoute.get(k)||[],30);value={trips:result.items.map(i=>trip(raw,raw.patterns[i])),next_cursor:result.next_cursor};}
    else value={route:route(raw.routes[k]),trips:[]};
    break;
   }
   case 'trips':{
    const k=tripIndex.get(p[1]);if(k===undefined)throw fail('Stop pattern not in the offline reference.');
    const pattern=raw.patterns[k], result=page(pattern[3],200);
    value={trip:trip(raw,pattern),stops:result.items.map((i,n)=>({...stop(raw.stops[i]),stop_sequence:String(cursor+n+1)})),coordinates:[],next_cursor:result.next_cursor};
    break;
   }
   case 'stops':{
    if(p[1]==='nearby'){
     const lat=Number(q.get('lat')),lon=Number(q.get('lon'));
     if(!q.has('lat')||!q.has('lon')||!validCoordinate(lon,lat))throw fail('Invalid location.',422);
     const nearest=raw.stops.filter(s=>Math.abs(s[2]-lat)<0.035&&Math.abs(s[3]-lon)<0.04).map(s=>({...stop(s),distance_m:distanceM(lat,lon,s[2],s[3])})).filter(s=>s.distance_m<=3000).sort((a,b)=>a.distance_m-b.distance_m).slice(0,30);
     value={stops:nearest};break;
    }
    if(p[1]){
     const k=stationIndex.get(p[1]);if(k===undefined)throw fail('Stop not in the offline reference.');
     if(p[2]==='departures')value={stop_id:p[1],departures:[],limitations:[departuresUnavailable]};
     else if(p[2]==='arrivals')value={stop_id:p[1],arrivals:[],limitations:[departuresUnavailable]};
     else value={stop:stop(raw.stops[k])};
     break;
    }
    let found=sampleStops(term);const bounds=q.get('bbox')?.split(',').map(Number);
    if(bounds?.length===4&&bounds.every(Number.isFinite))
     found=found.filter(s=>s[3]>=bounds[0]&&s[2]>=bounds[1]&&s[3]<=bounds[2]&&s[2]<=bounds[3]);
    const r=page(found,bounds?160:24);
    value={stops:r.items.map(stop),next_cursor:r.next_cursor,truncated:r.next_cursor!==null};break;
   }
   case 'journeys':throw fail(departuresUnavailable,422);
   default:throw fail('Not available in the offline route reference.');
  }
  return {...base,...value} as T;
 }
}
