import { equal, normalize, publicIds, viewport } from "./logic.mjs";

const root = Deno.env.get("SUPABASE_URL");
const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const secret = secretKeys ? JSON.parse(secretKeys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const keyHeaders: Record<string,string> = {"Content-Type":"application/json", apikey:secret || ""};
if (secret && !secret.startsWith("sb_secret_")) keyHeaders.Authorization = 'Bearer ' + secret;

function output(data: unknown, status=200) {
  return Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}
async function rpc(name:string, payload:unknown) {
  if (!root || !secret) throw new Error("not configured");
  const r=await fetch(`${root}/rest/v1/rpc/${name}`, {method:"POST",headers:keyHeaders,body:JSON.stringify(payload),signal:AbortSignal.timeout(7500)});
  if(!r.ok) throw new Error("database unavailable");
  return (r.status===204 || r.headers.get("content-length")==="0")?null:await r.json();
}
async function readLimited(r:Response) {
  if(!r.ok || !r.body) throw new Error("upstream unavailable");
  const reader=r.body.getReader(), chunks:Uint8Array[]=[];
  let count=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      count+=value.byteLength;
      if(count>12*1024*1024) throw new Error("oversize");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  const buf=new Uint8Array(count);
  let offset=0;
  for(const c of chunks){buf.set(c,offset);offset+=c.byteLength;}
  return JSON.parse(new TextDecoder().decode(buf));
}
Deno.serve(async (req:Request)=>{
  try {
    const u=new URL(req.url);
    if (req.method==="POST"&&u.pathname.endsWith("/ingest")) {
      const cronKey=Deno.env.get("TRANSITGO_CRON_KEY");
      if(!cronKey || !equal(req.headers.get("x-transitgo-cron-key"),cronKey)) return output({error:"unauthorized"},401);
      await rpc("transitgo_purge_expired",{});
      if(Deno.env.get("TRANSITGO_PUBLIC_FEED_ENABLED")!=="true") return output({error:"live feed disabled"},503);
      const raw=await fetch("https://maps.reclaim.city/tgsrtc/rt/vehicle_positions.json", {
        headers:{"Accept":"application/json","User-Agent":"TransitGo-public-tgsrtc/1.0"},
        signal:AbortSignal.timeout(8000),redirect:"error"
      });
      const parsed=normalize(await readLimited(raw),Math.floor(Date.now()/1000));
      if(!parsed) return output({error:"no current feed"},503);
      await rpc("transitgo_replace_latest",{...parsed,positions:await publicIds(parsed.positions,parsed.feed_stamp,cronKey)});
      return output({accepted:parsed.positions.length});
    }
    if(req.method!=="GET" || !u.pathname.endsWith("/transitgo-live")) return output({error:"not found"},404);
    const bbox=viewport(u.searchParams.get("bbox"));
    if(!bbox)return output({error:"invalid viewport"},400);
    if(Deno.env.get("TRANSITGO_PUBLIC_FEED_ENABLED")!=="true")
      return output({feed_time:null,vehicles:[],truncated:false,enabled:false});
    const result=await rpc("transitgo_read_latest",bbox);
    return output({...result,enabled:true});
  } catch { return output({error:"live data temporarily unavailable"},503); }
});
