/** SYNTHETIC fixtures. Not actual TGSRTC trips, vehicles or passenger arrivals. */
import type { StopRecord, JourneyItinerary } from "../../shared/contracts";
export const a: StopRecord = {
  stop_id: "fixture-a",
  stop_name: "Fixture A direction one",
  stop_lat: "17.4",
  stop_lon: "78.4",
};
export const b: StopRecord = {
  stop_id: "fixture-b",
  stop_name: "Fixture B",
  stop_lat: "17.5",
  stop_lon: "78.5",
};
export const itinerary: JourneyItinerary = {
  id: "fixture-journey",
  departure: "2026-11-26T03:00:00Z",
  arrival: "2026-11-26T03:20:00Z",
  duration_seconds: 1200,
  in_vehicle_seconds: 1200,
  initial_wait_seconds: 60,
  transfer_wait_seconds: 0,
  transfers: 0,
  confidence: "fixture",
  legs: [
    {
      trip_id: "fixture-trip",
      route_id: "fixture-route",
      route: "fixture-1",
      service_date: "2026-11-26",
      from_sequence: 1,
      to_sequence: 2,
      departure: "2026-11-26T03:00:00Z",
      arrival: "2026-11-26T03:20:00Z",
      duration_seconds: 1200,
      from: a,
      to: b,
      live: { status: "provider", vehicle: { lat: 17.4, lon: 78.4 } },
    },
  ],
};
