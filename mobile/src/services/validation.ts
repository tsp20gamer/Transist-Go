import type {
  StopRecord,
  JourneyResponse,
  VehiclePosition,
} from "../../../shared/contracts";
export type RouteRecord = {
  route_id: string;
  route_short_name: string;
  route_long_name: string;
};
export type TripRecord = {
  trip_id: string;
  route_id: string;
  trip_headsign?: string;
  direction_id?: string;
};
export type Call = StopRecord & {
  stop_sequence: string;
  arrival_time?: string;
  departure_time?: string;
};
export function records(value: unknown, max = 1000): Record<string, unknown>[] {
  if (
    !Array.isArray(value) ||
    value.length > max ||
    value.some((x) => !x || typeof x !== "object")
  )
    throw Error("Invalid transport response.");
  return value;
}
export function stop(value: unknown): StopRecord {
  const v = value as Record<string, unknown>;
  if (!v || typeof v.stop_id !== "string" || typeof v.stop_name !== "string")
    throw Error("Invalid bus stop response.");
  return {
    ...v,
    stop_id: v.stop_id,
    stop_name: v.stop_name,
    stop_lat: typeof v.stop_lat === "string" ? v.stop_lat : "",
    stop_lon: typeof v.stop_lon === "string" ? v.stop_lon : "",
  };
}
export function route(v: Record<string, unknown>): RouteRecord {
  if (typeof v.route_id !== "string") throw Error("Invalid route response.");
  return {
    route_id: v.route_id,
    route_short_name: String(v.route_short_name || v.route_id),
    route_long_name: String(v.route_long_name || "Service name unavailable"),
  };
}
export function trip(v: Record<string, unknown>): TripRecord {
  if (typeof v.trip_id !== "string" || typeof v.route_id !== "string")
    throw Error("Invalid trip response.");
  return { ...v, trip_id: v.trip_id, route_id: v.route_id } as TripRecord;
}
export function journey(x: JourneyResponse): JourneyResponse {
  records(x.itineraries, 8).forEach((j) => {
    if (
      typeof j.id !== "string" ||
      !Number.isFinite(Date.parse(String(j.departure))) ||
      !Number.isFinite(Date.parse(String(j.arrival))) ||
      Date.parse(String(j.arrival)) < Date.parse(String(j.departure)) ||
      ![
        j.duration_seconds,
        j.in_vehicle_seconds,
        j.initial_wait_seconds,
        j.transfer_wait_seconds,
        j.transfers,
      ].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)
    )
      throw Error("Invalid itinerary.");
    records(j.legs, 5).forEach((l) => {
      stop(l.from);
      stop(l.to);
      if (
        typeof l.trip_id !== "string" ||
        typeof l.route_id !== "string" ||
        typeof l.route !== "string" ||
        !Number.isFinite(Date.parse(String(l.arrival))) ||
        Date.parse(String(l.arrival)) < Date.parse(String(l.departure)) ||
        !Number.isFinite(l.from_sequence) ||
        !Number.isFinite(l.to_sequence) ||
        Number(l.to_sequence) <= Number(l.from_sequence) ||
        typeof l.departure !== "string" ||
        !Number.isFinite(Date.parse(l.departure as string))
      )
        throw Error("Invalid journey leg.");
    });
  });
  return x;
}
export function vehicles(x: unknown): VehiclePosition[] {
  return records(x).map((v) => {
    if (
      typeof v.id !== "string" ||
      !(v.timestamp === null || typeof v.timestamp === "number")
    )
      throw Error("Invalid vehicle observation.");
    return v as VehiclePosition;
  });
}

export function capabilities(
  value: unknown,
): import("../../../shared/contracts").Capabilities {
  const x = value as import("../../../shared/contracts").Capabilities;
  if (
    !x ||
    !["schedule", "private"].includes(x.mode) ||
    typeof x.live_positions !== "boolean"
  )
    throw Error("Invalid capability response. Live data remains disabled.");
  return x;
}
export function configuration(
  value: unknown,
): import("../../../shared/contracts").AppConfig {
  const x = value as import("../../../shared/contracts").AppConfig;
  if (
    !x ||
    x.api_version !== "1" ||
    !x.map ||
    typeof x.map.raster_url !== "string" ||
    !x.polling ||
    !Number.isFinite(Number(x.polling.minimum_seconds)) ||
    Number(x.polling.minimum_seconds) < 30
  )
    throw Error("Invalid application configuration.");
  const url = x.map.raster_url;
  if (!url.startsWith("https://") || url.includes("@"))
    throw Error("Invalid map tile configuration.");
  return x;
}
