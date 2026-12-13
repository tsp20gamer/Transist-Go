import { observationAge, validCoordinate } from "../../../shared/freshness";
import type {
  Capabilities,
  JourneyItinerary,
  Prediction,
  StopRecord,
  VehiclePosition,
} from "../../../shared/contracts";
export { observationAge, validCoordinate };
export const HYDERABAD: [number, number] = [78.4867, 17.405];
export const INITIAL_BOUNDS: [number, number, number, number] = [
  78.3, 17.25, 78.65, 17.6,
];
export function apiUrl(value: string, development = false) {
  const u = new URL(value.trim());
  const pathname = u.pathname.replace(/\/$/, "");
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !pathname.endsWith("/api/v1")
  )
    throw Error("Use a credential-free backend URL ending in /api/v1.");
  const local =
    /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(
      u.hostname,
    );
  if (
    u.protocol !== "https:" &&
    !(development && u.protocol === "http:" && local)
  )
    throw Error(
      "HTTPS is required. HTTP is only allowed for explicit local development.",
    );
  return u.toString().replace(/\/$/, "");
}
export function liveAllowed(
  c: Capabilities | undefined,
  token: string | null,
  active: boolean,
  focused: boolean,
) {
  return !!(
    c?.mode === "private" &&
    c.live_positions &&
    token &&
    active &&
    focused
  );
}
export function refreshInterval(
  enabled: boolean,
  minimum: number,
  failures: number,
) {
  const floor = Math.max(
    30000,
    Number.isFinite(minimum) ? minimum * 1000 : 30000,
  );
  return enabled
    ? Math.max(
        floor,
        Math.min(900000, floor * 2 ** Math.max(0, Math.min(failures, 4))),
      )
    : false;
}
export function retry(failureCount: number, error: unknown) {
  const e = error as { status?: number; code?: string };
  if (["incompatible_api", "invalid_response"].includes(e.code || ""))
    return false;
  return failureCount < 2 && ![400, 401, 403, 404, 422].includes(e.status || 0);
}
export function providerPrediction(
  p: Prediction | null | undefined,
  now: number,
) {
  return p?.classification === "provider_predicted" &&
    p.eligibility === "provider" &&
    typeof p.predicted_arrival === "number" &&
    p.predicted_arrival > now &&
    typeof p.source_gps_timestamp === "number" &&
    now - p.source_gps_timestamp >= 0 &&
    now - p.source_gps_timestamp <= 90
    ? p
    : null;
}
const forbidden = new Set([
  "vehicle",
  "vehicles",
  "lat",
  "lon",
  "timestamp",
  "speed",
  "bearing",
  "live",
  "analysis",
  "provider_prediction",
  "transitgo_estimate",
  "prediction_analysis",
  "predicted_at",
  "predicted_arrival",
  "source_gps_timestamp",
  "pilotToken",
  "token",
  "location",
]);
export function staticOnly(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(staticOnly);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !forbidden.has(k))
        .map(([k, v]) => [k, staticOnly(v)]),
    );
  return value;
}
export function staticJourney(j: JourneyItinerary): JourneyItinerary {
  const x = staticOnly(j) as JourneyItinerary;
  return {
    ...x,
    legs: x.legs.map((l) => ({
      ...l,
      live: { status: "unavailable" },
      transitgo_estimate: null,
    })),
  };
}
export function clock(value: string | number, includeSeconds = false) {
  return new Date(
    typeof value === "number" ? value * 1000 : value,
  ).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    ...(includeSeconds ? {second:"2-digit",hour12:false} : {}),
  });
}
export function istInput(now: Date) {
  return new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 16);
}
export function istInstant(value: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))
    throw Error("Choose a valid IST date and time.");
  const out = value + "+05:30";
  if (!Number.isFinite(Date.parse(out))) throw Error("Invalid date.");
  return out;
}
export function duration(seconds: number) {
  return `${Math.max(0, Math.round(seconds / 60))} min`;
}
export function vehicleFeatures(items: VehiclePosition[], now: number) {
  return {
    type: "FeatureCollection" as const,
    features: items
      .filter((v) => validCoordinate(v.lon, v.lat))
      .map((v) => ({
        type: "Feature" as const,
        id: v.id,
        geometry: { type: "Point" as const, coordinates: [v.lon!, v.lat!] },
        properties: {
          id: v.id,
          freshness: observationAge(v.timestamp, now).freshness,
        },
      })),
  };
}
export function stopsFeatures(items: StopRecord[]) {
  return {
    type: "FeatureCollection" as const,
    features: items
      .filter((s) => validCoordinate(s.stop_lon, s.stop_lat))
      .map((s) => ({
        type: "Feature" as const,
        id: s.stop_id,
        geometry: {
          type: "Point" as const,
          coordinates: [Number(s.stop_lon), Number(s.stop_lat)],
        },
        properties: { id: s.stop_id, name: s.stop_name },
      })),
  };
}
