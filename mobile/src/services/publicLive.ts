import type { VehiclePosition } from "../../../shared/contracts";
import { vehicles as validateVehicles } from "./validation";

export type PublicLive = { endpoint: string };
export type PublicSnapshot = { vehicles: VehiclePosition[]; enabled: boolean; feed_time: number | null; truncated: boolean };
export function publicConnection(endpoint: string): PublicLive {
  const base=endpoint.trim().replace(/\/$/,"");
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co(?:\/functions\/v1\/transitgo-live)?$/.test(base))
    throw Error("Enter the HTTPS project URL from Supabase.");
  return {endpoint:base.endsWith(".co")?base+"/functions/v1/transitgo-live":base};
}
export async function publicPositions(connection:PublicLive,bbox:string,signal?:AbortSignal):Promise<PublicSnapshot> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if(signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel);
  const timeout=setTimeout(cancel,12000);
  try {
    const r=await fetch(connection.endpoint+"?bbox="+encodeURIComponent(bbox), {signal:controller.signal,cache:"no-store",redirect:"error"});
    if(!r.ok) throw Error("Live map is temporarily unavailable.");
    const payload=await r.json();
    if(typeof payload?.enabled!=="boolean" || !Array.isArray(payload.vehicles) || payload.vehicles.length>250 || typeof payload.truncated!=="boolean" || !(payload.feed_time===null || Number.isSafeInteger(payload.feed_time))) throw Error("Invalid live map response.");
    const vehicles=payload.enabled?validateVehicles(payload.vehicles).filter(v=>Number.isFinite(v.lat)&&Number.isFinite(v.lon)&&Number.isSafeInteger(v.timestamp)):[];
    return {...payload,vehicles};
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort",cancel);
  }
}
