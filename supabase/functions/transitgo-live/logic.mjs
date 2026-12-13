// Only fields necessary for the live map; never archive or log upstream data.
const object = (x) => x && typeof x === "object" && !Array.isArray(x) ? x : {};
const stamp = (v) => (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v))) && Number.isSafeInteger(Number(v)) ? Number(v) : 0;
const bounded = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const current = (v, now) => v >= now - 85 && v <= now + 5;
const text = (x) => typeof x === 'string' && /^[\w ./:-]{1,80}$/.test(x) ? x : null;
export const validToken = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
export function equal(a,b) {
  if (!validToken(a) || !validToken(b)) return false;
  let mismatch=0;
  for(let i=0;i<43;i++) mismatch |= a.charCodeAt(i)^b.charCodeAt(i);
  return mismatch===0;
}
export function viewport(str) {
  if (!str || !/^-?\d+(?:\.\d+)?(?:,-?\d+(?:\.\d+)?){3}$/.test(str) || str.length>80) return null;
  const [west,south,east,north]=str.split(',').map(Number);
  return bounded(west,-180,180)&&bounded(east,-180,180)&&bounded(south,-90,90)&&bounded(north,-90,90)&&west<east&&south<north ? {west,south,east,north} : null;
}
export function normalize(payload, now) {
  const doc=object(payload), h=object(doc.header), feed_stamp=stamp(h.timestamp);
  if (h.gtfsRealtimeVersion!=='2.0' || ![undefined,'FULL_DATASET',0].includes(h.incrementality) || !current(feed_stamp,now) || !Array.isArray(doc.entity) || doc.entity.length>15000) return null;
  const unique=new Map();
  for(const e of doc.entity){
    const item=object(e), v=object(item.vehicle), p=object(v.position), d=object(v.vehicle), trip=object(v.trip);
    const id=text(d.id)||text(item.id), timestamp=stamp(v.timestamp);
    if (!id||!current(timestamp,now)||timestamp>feed_stamp||!bounded(p.latitude,-90,90)||!bounded(p.longitude,-180,180)||(p.latitude===0&&p.longitude===0)) continue;
    const previous=unique.get(id);
    if (!previous||previous.timestamp<timestamp) unique.set(id,{id,timestamp,lat:p.latitude,lon:p.longitude,route_id:text(trip.routeId),bearing:bounded(p.bearing,0,360)?p.bearing:null,speed:bounded(p.speed,0,85)?p.speed:null});
  }
  return {feed_stamp,positions:[...unique.values()]};
}

// Temporary public marker IDs: don't expose the provider's underlying vehicle identifiers.
export async function publicIds(positions, feedStamp, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const day = Math.floor(feedStamp / 86400);
  return Promise.all(positions.map(async (p) => {
    const tag = new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(day+':'+p.id)));
    return {...p,id:'bus-'+Array.from(tag.slice(0,12),(v)=>v.toString(16).padStart(2,'0')).join('')};
  }));
}
