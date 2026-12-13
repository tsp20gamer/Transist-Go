import type { Prediction } from "./contracts/api-v1.generated";
import type { Journey, Stop, Vehicle } from "./data";
export type PlannerStop = {
  stop_id: string;
  stop_name: string;
  stop_lat: string;
  stop_lon: string;
};
export type Leg = {
  trip_id: string;
  route_id: string;
  route: string;
  service_date: string;
  from: PlannerStop;
  to: PlannerStop;
  from_sequence: number;
  to_sequence: number;
  departure: string;
  arrival: string;
  duration_seconds: number;
  transitgo_estimate?: Prediction | null;
  live: {
    status: string;
    predicted_arrival?: number;
    vehicle?: Vehicle;
    gps_observed_at?: number;
  };
};
export type Itinerary = {
  prediction_analysis?: {
    transfer_risks: {
      status: string;
      expected_connection_seconds: number;
      prediction_source: string;
    }[];
    ranking_changed: boolean;
  };
  id: string;
  legs: Leg[];
  departure: string;
  arrival: string;
  duration_seconds: number;
  in_vehicle_seconds: number;
  initial_wait_seconds: number;
  transfer_wait_seconds: number;
  waiting_seconds: number;
  transfers: number;
  walking_distance_m: null;
  fare: null;
  confidence: string;
  static: boolean;
};
export type Plan = {
  origin: PlannerStop;
  destination: PlannerStop;
  requested_at: string;
  mode: string;
  itineraries: Itinerary[];
  limitations: string[];
  dataset: string;
  metrics: { query_ms: number; cache_hit: boolean };
  operating_mode: string;
};
export type SavedJourney = {
  id: string;
  title: string;
  itinerary: Itinerary;
  map: Journey | null;
  dataset: string;
  saved_at: string;
};
export async function plannerApi<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const token = sessionStorage.getItem("transitgo.pilot");
  const response = await fetch("/api/planner/" + path, {
    headers: token ? { "X-Pilot-Token": token } : {},
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
      : AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(
      error.detail ||
        "Journey service unavailable. Try again or open a saved itinerary.",
    );
  }
  return response.json();
}
export const minutes = (seconds: number) =>
  Math.max(0, Math.round(seconds / 60)) + " min";
export const timeOf = (value: string) =>
  new Date(value).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
  });
export const localInput = (date = new Date()) =>
  new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 16);
export function staticItinerary(itinerary: Itinerary): Itinerary {
  return {
    ...itinerary,
    static: true,
    prediction_analysis: undefined,
    legs: itinerary.legs.map((leg) => ({
      ...leg,
      live: { status: "unavailable" },
      transitgo_estimate: null,
    })),
  };
}
export function journeySegments(journey: Journey | null) {
  return (
    journey?.segments ??
    (journey?.coordinates.length ? [{ coordinates: journey.coordinates }] : [])
  );
}
export function journeyLines(journey: Journey | null) {
  return {
    type: "FeatureCollection" as const,
    features: journeySegments(journey)
      .filter((s) => s.coordinates.length > 1)
      .map((s, i) => ({
        type: "Feature" as const,
        geometry: { type: "LineString" as const, coordinates: s.coordinates },
        properties: { color: i % 2 ? "#2950a0" : "#087f66" },
      })),
  };
}
export async function itineraryMap(
  itinerary: Itinerary,
  signal: AbortSignal,
): Promise<Journey> {
  const legs = await Promise.all(
    itinerary.legs.map((l) =>
      plannerApi<Journey & { geometry_status: string }>(
        `geometry?trip_id=${encodeURIComponent(l.trip_id)}&from_sequence=${l.from_sequence}&to_sequence=${l.to_sequence}`,
        signal,
      ),
    ),
  );
  const stops: Stop[] = [];
  legs.forEach((g, i) =>
    g.stops.forEach((s, j) =>
      stops.push({
        ...s,
        role:
          j === 0
            ? i === 0
              ? "origin"
              : "transfer"
            : j === g.stops.length - 1
              ? i === legs.length - 1
                ? "destination"
                : "transfer"
              : "intermediate",
      }),
    ),
  );
  return {
    coordinates: [],
    segments: legs.map((g) => ({ coordinates: g.coordinates })),
    stops,
  };
}
export function shareJourney(
  origin: string,
  destination: string,
  when: string,
  mode: string,
) {
  const url = new URL(location.href);
  url.search = "";
  url.searchParams.set("from", origin);
  url.searchParams.set("to", destination);
  url.searchParams.set("when", when);
  url.searchParams.set("mode", mode);
  return url.toString();
}

export {validCoordinate} from "../../shared/freshness";
