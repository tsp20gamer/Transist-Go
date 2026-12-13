import type { VehiclePosition } from "../../../shared/contracts";
import { archivedRoute } from "../archive/client";

export const MAX_SEARCH_LENGTH = 100;
export function searchTerm(input: string) {
  // Also remove lone UTF-16 surrogates (e.g. a split emoji pasted at maxLength).
  return Array.from(input.slice(0, MAX_SEARCH_LENGTH))
    .filter(char => char.length > 1 || !/[\ud800-\udfff]/.test(char))
    .join("").replace(/\s+/g, " ").trim();
}
export function transportId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 128 && !!value.trim() &&
    !/[\u0000-\u001f\u007f]/.test(value) && !value.includes("..") &&
    searchTermForId(value);
}
function searchTermForId(value: string) {
  try { encodeURIComponent(value); return true; } catch { return false; }
}
type SearchHit = { kind: "route" | "stop" | "vehicle"; id: string; name: string };
export function searchHits(raw: unknown): SearchHit[] {
  if (!Array.isArray(raw)) throw Error("Search results are unavailable. Try again.");
  const seen = new Set<string>();
  const out: SearchHit[] = [];
  for (const x of raw.slice(0, 100)) {
    if (!x || !["route", "stop", "vehicle"].includes(x.kind) || !transportId(x.id) ||
        typeof x.name !== "string" || !x.name.trim()) continue;
    const key = x.kind + ":" + x.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({kind:x.kind,id:x.id,name:x.name.slice(0,200)});
  }
  return out;
}
export function liveBusLabel(bus: VehiclePosition) {
  const r = archivedRoute(bus.route_id);
  if (r) return r.route_short_name + " · live bus";
  return bus.route_id ? "Live bus · " + bus.route_id : "Live bus · " + bus.id.slice(-6).toUpperCase();
}
export function matchingLiveBuses(buses: VehiclePosition[], input: string) {
  const term = searchTerm(input).toLocaleLowerCase();
  if (!term) return [];
  return buses.filter(v => {
    const r = archivedRoute(v.route_id);
    return [v.id, v.route_id, r?.route_short_name, r?.route_long_name,
      typeof v.registration === "string" ? v.registration : null]
      .some(s => typeof s === "string" && s.toLocaleLowerCase().includes(term));
  }).slice(0, 8);
}
export function nextCursor(value: unknown, previous: number) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > previous && value <= 100000
    ? value : undefined;
}
