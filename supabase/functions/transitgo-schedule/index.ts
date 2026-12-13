import { rpc } from "./rpc.ts";
import {allowedAsset,readBytes} from "./io.mjs";
import {makeHandler} from "./schedule.mjs";

const lru=new Map<string,Promise<unknown>>();
const pinned=new Set(["catalog-meta","catalog-routes","catalog-stops","catalog-patterns"]);

async function fetchAsset(name:string) {
 const base64=await rpc("transitgo_schedule_read_asset",{asset_name:name});
 if(typeof base64!=="string"||base64.length<28||base64.length>800_000)throw new Error("missing asset");
 const decoded=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
 const gz=new Blob([decoded]).stream().pipeThrough(new DecompressionStream("gzip"));
 const bytes=await readBytes(new Response(gz),6_000_000);
 return JSON.parse(new TextDecoder().decode(bytes));
}
function load(name:string) {
 if(!allowedAsset.test(name))throw new Error("unknown asset");
 let promise=lru.get(name);
 if(promise)lru.delete(name);
 else promise=fetchAsset(name).catch(e=>{lru.delete(name);throw e;});
 lru.set(name,promise);
 while(lru.size>10) {
  const victim=Array.from(lru.keys()).find(k=>!pinned.has(k));
  if(!victim)break;
  lru.delete(victim);
 }
 return promise;
}

Deno.serve(makeHandler(load));
