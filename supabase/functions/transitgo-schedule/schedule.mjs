import {json} from "./io.mjs";

const timezone="Asia/Kolkata";
const IST=19_800, DAY=86_400;
const timetableNotice="Published static TGSRTC schedule snapshot (11 Nov 2026). Scheduled times may be estimated and do not guarantee operation. No live predictions.";
const noShape="Verified shape geometry is not distributed by this endpoint.";
const directOnly="Direct bus only: no transfers, walking route, fare, or live ETA.";
const version={api_version:"1",mode:"schedule",dataset_date:"2026-11-11",schedule_notice:timetableNotice};
const root=/^\/(?:functions\/v1\/)?transitgo-schedule(?:\/api\/v1)?(?:\/|$)/;
const normalize=s=>s.toLowerCase().replace(/\s+/g," ").trim();
const ok=(body,cache)=>json({...version,...body},200,cache);
const cached="public, max-age=600";
const error=(status,code,message)=>json({api_version:"1",detail:message,error:{code,message,request_id:crypto.randomUUID()}},status);
const bad=message=>error(422,"invalid_input",message);
const missing=message=>error(404,"not_found",message);
const validRegExp=/^[A-Za-z0-9_.:-]{1,100}$/;
const validId=x=>typeof x==="string"&&validRegExp.test(x);
const route=r=>({route_id:r[0],route_short_name:r[1],route_long_name:r[2]});
const stop=s=>({stop_id:s[0],stop_name:s[1],stop_lat:String(s[2]),stop_lon:String(s[3])});
const h32=s=>new TextEncoder().encode(s).reduce((h,c)=>Math.imul(h^c,16777619),2166136261)>>>0;
const shard=i=>(i%64).toString(16).padStart(2,"0");
const stopKey=i=>"departures-"+shard(i);
const tripKey=id=>"trips-"+shard(h32(id));
const dayCode=i=>new Date(i*1000).toISOString().slice(0,10).replaceAll("-","");
const has=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const routeLabel=(r)=>r[1]||r[0];
const iso=s=>new Date(s*1000).toISOString();
function active(cal,date,dow){
 return !!cal&&(has(cal[3],date)?cal[3][date]:date>=cal[0]&&date<=cal[1]&&Boolean(cal[2]&(1<<dow)));
}
function days(time) {
 const zero=Math.floor((time+IST)/DAY)*DAY;
 return [-1,0,1].map(i=>{
  const utc=zero+i*DAY;
  return {date:dayCode(utc),dow:(new Date(utc*1000).getUTCDay()+6)%7,start:utc-IST};
 });
}
function moment(query, fallback){
 if(!query)return Math.floor(fallback/1000);
 if(!/^20\d\d-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-][01]\d:[0-5]\d)$/.test(query))return null;
 const result=Date.parse(query);
 return Number.isFinite(result)?Math.floor(result/1000):null;
}
function distanceM(a,b,c,d){
 const rad=Math.PI/180, dl=(c-a)*rad,dn=(d-b)*rad;
 const x=Math.sin(dl/2)**2+Math.cos(a*rad)*Math.cos(c*rad)*Math.sin(dn/2)**2;
 return Math.round(2*6371000*Math.asin(Math.min(1,Math.sqrt(x))));
}
function press(q,key,fallback,max) {
 const raw=q.get(key);
 if(raw===null)return fallback;
 const value=Number(raw);
 if(!/^\d+$/.test(raw)||!Number.isSafeInteger(value)||value<0||value>max)return null;
 return value;
}
function page(rows,cursor,limit){
 return {results:rows.slice(cursor,cursor+limit),next_cursor:cursor+limit<rows.length?cursor+limit:null};
}
function timeString(value){
 if(value===null)return "";
 const p=v=>String(v).padStart(2,"0");
 return [Math.floor(value/3600),Math.floor(value/60)%60,value%60].map(p).join(":");
}
function patternedTrip(db,row){
 return {trip_id:row[0],route_id:db.routes[row[1]][0],direction_id:row[2],trip_headsign:db.stops[row[3].at(-1)][1]};
}
function buildIndex([meta,routes,stops,patterns]){
 if(meta?.version!==1||meta?.asset_count!==132||!Array.isArray(routes)||!Array.isArray(stops)||!Array.isArray(patterns)||!Array.isArray(meta.calendars)||routes.length!==meta.routes_total||stops.length!==meta.stops_total)throw new Error("invalid catalogue");
 const routeBy=new Map(routes.map((r,i)=>[r[0],i]));
 const stopBy=new Map(stops.map((s,i)=>[s[0],i]));
 const byRoute=new Map();
 for(const p of patterns){
  let bucket=byRoute.get(p[1]);
  if(!bucket){bucket=[];byRoute.set(p[1],bucket);}
  bucket.push(p);
 }
 return {meta,routes,stops,patterns,routeBy,stopBy,byRoute,
   routeTerms:routes.map(r=>normalize(r[1]+" "+r[2])),
   stopTerms:stops.map(s=>normalize(s[1]))};
}
function direct(db,origin,destination){
 const result=new Map();
 for(const p of db.patterns){
  const i=p[3].indexOf(origin);
  if(i<0)continue;
  const j=p[3].indexOf(destination,i+1);
  if(j<0)continue;
  const length=j-i;
  if(!result.has(p[1])||result.get(p[1])>length)result.set(p[1],length);
 }
 return Array.from(result,([k,n])=>({...route(db.routes[k]),count:n})).sort((a,b)=>a.count-b.count||a.route_id.localeCompare(b.route_id)).slice(0,30);
}
function scheduled(db,rows,time,lim){
 const result=[];
 for(const day of days(time)){
  for(const r of rows){
   if(r[4]===null)continue;
   const t=day.start+r[4];
   if(t>=time&&t<=time+7200&&active(db.meta.calendars[r[2]],day.date,day.dow)){
    const route=db.routes[r[1]];
    result.push({trip_id:r[0],route_id:route[0],route:routeLabel(route),service_date:day.date,stop_sequence:String(r[5]),scheduled_departure:t,classification:"scheduled"});
   }
  }
 }
 return result.sort((a,b)=>a.scheduled_departure-b.scheduled_departure||a.trip_id.localeCompare(b.trip_id)).slice(0,lim);
}
function itineraries(db,from,to,first,last,at,mode,rank){
 const out=[];
 for(const day of days(at)){
  const ends=new Map();
  for(const r of last){
   if(r[3]===null)continue;
   const t=day.start+r[3];
   if(mode==="arrive"&&(t>at||t<at-7200))continue;
   if(!active(db.meta.calendars[r[2]],day.date,day.dow))continue;
   let list=ends.get(r[0]);
   if(!list){list=[];ends.set(r[0],list);}
   list.push(r);
  }
  for(const a of first){
   if(a[4]===null)continue;
   const d=day.start+a[4];
   if(mode==="depart"&&(d<at||d>at+7200))continue;
   for(const b of ends.get(a[0])||[]){
    const t=day.start+b[3];
    if(b[5]<=a[5]||t<d||t-d>86400)continue;
    const r=db.routes[a[1]],duration=t-d;
    const fromStop=stop(db.stops[from]),toStop=stop(db.stops[to]);
    out.push({
     id:[a[0],day.date,a[5],b[5]].join(":"),departure:iso(d),arrival:iso(t),
     duration_seconds:duration,in_vehicle_seconds:duration,initial_wait_seconds:mode==="depart"? Math.max(0,d-at):0,transfer_wait_seconds:0,transfers:0,
     confidence:"published_static_schedule",walking_distance_m:null,fare:null,
     legs:[{trip_id:a[0],route_id:r[0],route:routeLabel(r),service_date:day.date,from_sequence:a[5],to_sequence:b[5],
      from:fromStop,to:toStop,departure:iso(d),arrival:iso(t),duration_seconds:duration,live:{status:"no_live_data"}}],
    });
   }
  }
 }
 const seen=new Set();
 return out.filter(row=>{
  if(seen.has(row.id))return false;seen.add(row.id);return true;
 }).sort((a,b)=>{
  if(rank==="duration")return a.duration_seconds-b.duration_seconds||a.departure.localeCompare(b.departure);
  return mode==="arrive"?b.departure.localeCompare(a.departure):a.arrival.localeCompare(b.arrival);
 }).slice(0,8);
}

export function makeHandler(load,{now=()=>Date.now()}={}){
 let dbPromise;
 const dbIndex=()=>dbPromise??=(Promise.all(["meta","routes","stops","patterns"].map(k=>load("catalog-"+k))).then(buildIndex).catch(e=>{dbPromise=undefined;throw e;}));
 return async function handle(req){
  if(req.method!=="GET")return missing("Route not found.");
  if(req.url.length>2048)return bad("Request URL too long.");
  try {
   const u=new URL(req.url);
   if(!root.test(u.pathname))return missing("Route not found.");
   const p=u.pathname.replace(root,"").split("/").filter(Boolean).map(decodeURIComponent);
   const q=u.searchParams,head=p[0];
   if(!head)return missing("Public schedule endpoint. Try /capabilities.");
   if(!p.every(validId)||p.length>3)return bad("Invalid path.");
   const cursor=press(q,"cursor",0,100000);
   const lim=press(q,"limit",200,500);
   const term=normalize(q.get("q")||"");
   if(cursor===null||lim===null||lim===0||term.length>120)return bad("Invalid query.");
   if(head==="capabilities"&&p.length===1){
    const m=await load("catalog-meta");
    if(m?.asset_count!==132)return error(503,"unavailable","Schedule data is not ready.");
    return ok({live_positions:false,experimental_intelligence:false,persistent_history_enabled:false,timezone,schedule_routing:m.timed_departures===true,trip_stop_sequences:true,viewport_stops:true,direct_only:true,geometry_available:false,contract_revision:"1.2"},cached);
   }
   if(head==="config"&&p.length===1){
    return ok({timezone,scope:"Published scheduled bus departures and direct trips; no live predictions.",freshness_thresholds_seconds:[90,300,900],polling:{minimum_seconds:30,background_polling:false},limits:{vehicles_per_page:0},map:{raster_url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",offline_schematic:true,attribution:"Contains data provided by TGSRTC · reclaim.city · ODbL 1.0"},experimental_passenger_predictions:false},cached);
   }
   if(head==="sources"&&(p.length===1||p.length===2&&p[1]==="status")){
    const m=await load("catalog-meta");
    return ok({sources:{...m.provenance,license:"ODbL 1.0",attribution:"Contains data provided by TGSRTC · reclaim.city",source:"https://github.com/reclaimchennai/tgsrtc",route_count:m.routes_total,stop_count:m.stops_total,trip_count:m.trips_total},feed:{healthy:false,circuit_state:"separate_live_backend"},permission_requirements:["No live predictions in this endpoint."]},cached);
   }
   if(head==="intelligence"&&p.length===2&&p[1]==="status")return ok({enabled:false,summary:{},validation:{},limitations:[timetableNotice]},cached);
   if(head==="vehicles"&&p.length===1)return ok({vehicles:[],next_cursor:null},cached);
   if(!["search","routes","trips","stops","direct","journeys"].includes(head))return missing("Route not found.");
   const db=await dbIndex();
   const filteredRoutes=()=>db.routes.filter((r,i)=>db.routeTerms[i].includes(term)||normalize(r[0])===term);
   const filteredStops=()=>db.stops.filter((_,i)=>db.stopTerms[i].includes(term));
   const [_,second,third]=p;
   if(head==="search"&&p.length===1){
    const kind=q.get("kind")||"all";
    if(!["all","routes","stops","vehicles"].includes(kind))return bad("Invalid search category.");
    const rs=["all","routes"].includes(kind)?filteredRoutes().map(r=>({kind:"route",id:r[0],name:[r[1],r[2]].filter(Boolean).join(" · ")})):[];
    const ss=["all","stops"].includes(kind)?filteredStops().map(s=>({kind:"stop",id:s[0],name:s[1]})):[];
    const r=page([...rs,...ss],cursor,Math.min(lim,20));
    return ok({items:r.results,next_cursor:r.next_cursor},cached);
   }
   if(head==="routes"){
    if(!second){const r=page(filteredRoutes(),cursor,Math.min(lim,30));return ok({routes:r.results.map(route),next_cursor:r.next_cursor},cached);}
    const i=db.routeBy.get(second);
    if(i===undefined)return missing("Unknown route.");
    if(third==="geometry")return ok({route_id:second,trip_id:q.get("trip_id")||"",coordinates:[],stops:[],geometry_status:"unavailable",geometry_available:false,limitations:[noShape]},cached);
    if(third==="trips"){
     const r=page(db.byRoute.get(i)||[],cursor,Math.min(lim,30));
     return ok({route_id:second,trips:r.results.map(p=>patternedTrip(db,p)),next_cursor:r.next_cursor,limitations:["Representative scheduled pattern per available direction."]},cached);
    }
    if(!third)return ok({route:route(db.routes[i]),trips:q.get("include_trips")==="false"?[]:(db.byRoute.get(i)||[]).map(p=>patternedTrip(db,p))},cached);
   }
   if(head==="trips"&&p.length===2){
    const t=await load(tripKey(second));
    if(!has(t,second))return missing("Unknown trip.");
    const record=t[second];
    const calls=page(record[4],cursor,Math.min(lim,200));
    const end=record[4].at(-1);
    return ok({trip:{trip_id:second,route_id:db.routes[record[0]][0],direction_id:record[1],trip_headsign:record[2]||(end?db.stops[end[0]][1]:"")},stops:calls.results.map(row=>({...stop(db.stops[row[0]]),stop_sequence:String(row[1]),arrival_time:timeString(row[2]),departure_time:timeString(row[3])})),coordinates:[],next_cursor:calls.next_cursor},cached);
   }
   if(head==="stops"){
    if(second==="nearby"&&!third){
     const lat=Number(q.get("lat")),lon=Number(q.get("lon"));
     if(!q.get("lat")?.trim()||!q.get("lon")?.trim()||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return bad("Invalid location.");
     const near=db.stops.filter(s=>Math.abs(s[2]-lat)<0.035&&Math.abs(s[3]-lon)<0.04)
      .map(s=>({...stop(s),distance_m:distanceM(lat,lon,s[2],s[3])}))
      .filter(s=>s.distance_m<=3000).sort((a,b)=>a.distance_m-b.distance_m).slice(0,Math.min(lim,30));
     return ok({stops:near});
    }
    if(second){
     const i=db.stopBy.get(second);
     if(i===undefined)return missing("Unknown stop.");
     if(third==="arrivals")return ok({stop_id:second,arrivals:[],limitations:[timetableNotice]});
     if(third==="departures"){
      const at=moment(q.get("when"),now());if(at===null)return bad("Use a timezone-aware ISO time.");
      const grouped=await load(stopKey(i));
      const rows=grouped[i]||[];
      const coverage_available=rows.some(r=>r[4]!==null);
      return ok({stop_id:second,coverage_available,departures:scheduled(db,rows,at,Math.min(lim,50)),limitations:coverage_available?[timetableNotice]:["No scheduled departure times were published for this stop.",timetableNotice]});
     }
     if(!third)return ok({stop:stop(db.stops[i])},cached);
    }else{
     const bbox=q.get("bbox");
     const bounds=bbox?.split(",").map(Number);
     if(bbox&&(!/^-?[\d.]+(?:,-?[\d.]+){3}$/.test(bbox)||bounds?.length!==4||!bounds.every(Number.isFinite)||bounds[0]< -180||bounds[1]< -90||bounds[2]>180||bounds[3]>90||bounds[0]>=bounds[2]||bounds[1]>=bounds[3]))return bad("Invalid viewport.");
     const found=filteredStops().filter(s=>!bounds||s[3]>=bounds[0]&&s[2]>=bounds[1]&&s[3]<=bounds[2]&&s[2]<=bounds[3]);
     const r=page(found,cursor,Math.min(lim,bounds?200:24));
     return ok({stops:r.results.map(stop),next_cursor:r.next_cursor,truncated:r.next_cursor!==null},bounds?undefined:cached);
    }
   }
   if((head==="journeys"||head==="direct")&&p.length===1){
    const origin=q.get("origin"),destination=q.get("destination");
    if(!validId(origin)||!validId(destination)||origin===destination)return bad("Choose two different directional stops.");
    const a=db.stopBy.get(origin),b=db.stopBy.get(destination);
    if(a===undefined||b===undefined)return missing("Unknown origin or destination.");
    if(head==="direct")return ok({routes:direct(db,a,b),limitations:[directOnly,timetableNotice]},cached);
    const at=moment(q.get("when"),now());
    const mode=q.get("mode")||"depart";
    const rank=q.get("rank");
    if(at===null||!["depart","arrive"].includes(mode))return bad("Use a timezone-aware ISO time and a valid journey mode.");
    const [first,last]=await Promise.all([load(stopKey(a)),load(stopKey(b))]);
    return ok({origin:stop(db.stops[a]),destination:stop(db.stops[b]),requested_at:iso(at),routing_mode:mode,
      itineraries:itineraries(db,a,b,first[a]||[],last[b]||[],at,mode,rank),limitations:[directOnly,timetableNotice]});
   }
   return missing("Route not found.");
  }catch(e){
   if(e instanceof URIError)return bad("Invalid path encoding.");
   return error(503,"unavailable","Schedule service temporarily unavailable.");
  }
 };
}
