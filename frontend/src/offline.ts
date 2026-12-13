const PREFIX = "transitgo.schedule.";
const allowed = (path: string) =>
  path.startsWith("routes/") ||
  path.startsWith("trips/") ||
  path.startsWith("search?") ||
  path.startsWith("local/connections?");
// Defense in depth: static timetable caches never retain live payload fields.
const excluded=new Set(['vehicle','vehicles','provider_prediction','transitgo_estimate','predicted_at','predicted_arrival','prediction_analysis','gps_lat','gps_lon','gps_observed_at','source_gps_timestamp','analysis','live']);
export function staticSchedule(value:unknown):unknown {
 if(Array.isArray(value))return value.map(staticSchedule);
 if(value && typeof value === 'object')return Object.fromEntries(Object.entries(value).filter(([key])=>!excluded.has(key)).map(([key,v])=>[key,staticSchedule(v)]));
 return value;
}
export function saveSchedule(path: string, value: unknown) {
  if (!allowed(path)) return;
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
    if (keys.length >= 16) localStorage.removeItem(keys[0]);
    localStorage.setItem(
      PREFIX + path,
      JSON.stringify({ saved_at: Date.now(), data: staticSchedule(value) }),
    );
  } catch {
    /* Schedule caching is optional when storage is unavailable. */
  }
}
export function readSchedule(path: string) {
  if (!allowed(path)) return undefined;
  try {
    const cached = JSON.parse(localStorage.getItem(PREFIX + path) || "null");
    return cached && Date.now() - cached.saved_at < 24 * 3600 * 1000
      ? staticSchedule(cached.data)
      : undefined;
  } catch {
    return undefined;
  }
}
