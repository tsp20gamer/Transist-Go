import {normalize,publicIds,viewport} from "./logic.mjs";

export const UPSTREAM_URL="https://maps.reclaim.city/tgsrtc/rt/vehicle_positions.json";
const interval=30_000;
const maximumBytes=12*1024*1024;
const available={feed_time:null,vehicles:[],truncated:false,enabled:true};
const attribution='<https://maps.reclaim.city/tgsrtc/>; rel="source", <https://api.reclaim.city/docs/>; rel="about"';
function output(data,status=200){
 return Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",Link:attribution}});
}
async function boundedJson(response){
 if(!response.ok||!response.body)throw Error("upstream unavailable");
 if(Number(response.headers.get("content-length"))>maximumBytes)throw Error("upstream response too large");
 const reader=response.body.getReader(),chunks=[];
 let total=0,readComplete=false;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done){readComplete=true;break;}
   total+=value.byteLength;
   if(total>maximumBytes)throw Error("upstream response too large");
   chunks.push(value);
  }
 }finally{
  if(!readComplete)await reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
 const bytes=new Uint8Array(total);
 let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 return JSON.parse(new TextDecoder().decode(bytes));
}
function randomMarkerKey(){
 // Unique to this running worker. No rider tokens, no server credentials, no
 // raw registration numbers and no cross-worker vehicle history.
 return [...crypto.getRandomValues(new Uint8Array(32))].map(n=>n.toString(16).padStart(2,"0")).join("");
}
export function buildRelay({
 fetcher=(...args)=>fetch(...args),
 clock=()=>Date.now(),markerKey=randomMarkerKey(),
}={}){
 let refresh=null;
 let latest=null;
 let nextPollAt=0;
 async function update(now){
  if(refresh)return refresh;
  if(now<nextPollAt)return latest;
  nextPollAt=now+interval;
  latest=null;
  refresh=(async()=>{
   try{
    const response=await fetcher(UPSTREAM_URL,{
     headers:{"Accept":"application/json","User-Agent":"TransitGo/1.0 (independent Telangana bus map)"},
     signal:AbortSignal.timeout(8_000),
     redirect:"error",
    });
    const document=await boundedJson(response);
    const observed=normalize(document,Math.floor(clock()/1000));
    if(!observed)return null;
    const markers=await publicIds(observed.positions,observed.feed_stamp,markerKey);
    latest={feed_time:observed.feed_stamp,markers,expiresAt:nextPollAt};
    return latest;
   }catch{return null;}
   finally{refresh=null;}
  })();
  return refresh;
 }
 return async function handle(request){
  const path=new URL(request.url);
  if(request.method==="POST"&&path.pathname.endsWith("/ingest"))return output({error:"ingest disabled"},401);
  if(request.method!=="GET"||!path.pathname.endsWith("/transitgo-live"))return output({error:"not found"},404);
  const b=viewport(path.searchParams.get("bbox"));
  if(!b)return output({error:"invalid viewport"},400);
  // Don't fetch statewide data just to answer a distant map pan.
  if(b.east<75||b.west>85||b.north<12||b.south>23)return output(available);
  const snapshot=await update(clock()),now=clock(),s=Math.floor(now/1000);
  if(!snapshot||now>=snapshot.expiresAt||snapshot.feed_time<s-85||snapshot.feed_time>s+5)return output(available);
  const inView=[];
  for(const bus of snapshot.markers){
   if(bus.timestamp<s-85||bus.timestamp>s+5||bus.lat<b.south||bus.lat>b.north||bus.lon<b.west||bus.lon>b.east)continue;
   inView.push(bus);
   if(inView.length===251)break;
  }
  return output({feed_time:snapshot.feed_time,vehicles:inView.slice(0,250),truncated:inView.length>250,enabled:true});
 };
}
