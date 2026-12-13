import {
  apiUrl,
  liveAllowed,
  refreshInterval,
  retry,
  observationAge,
  providerPrediction,
  staticJourney,
  vehicleFeatures,
  stopsFeatures,
  istInput,
  istInstant,
} from "../src/logic/policy";
import {
  capabilities,
  configuration,
  journey,
  stop,
  vehicles,
} from "../src/services/validation";
import { suppliedGeometry } from "../src/logic/geometry";
import { palette } from "../src/theme/tokens";
import { a, itinerary } from "./fixtures";
import type { Prediction, Capabilities } from "../../shared/contracts";
describe("Synthetic native policy fixtures", () => {
  test("GPS uses observation time and automatically ages through categories", () => {
    expect(
      [0, 90, 91, 300, 301, 900, 901].map(
        (age) => observationAge(1000 - age, 1000).freshness,
      ),
    ).toEqual([
      "LIVE",
      "LIVE",
      "DELAYED",
      "DELAYED",
      "STALE",
      "STALE",
      "LAST KNOWN",
    ]);
    expect(observationAge(null, 1000).freshness).toBe("UNKNOWN");
    expect(observationAge(NaN, 1000).age).toBeNull();
    expect(observationAge(1001, 1000).freshness).toBe("UNKNOWN");
  });
  test("HTTPS and explicit local development only, no credentials or query secrets", () => {
    expect(apiUrl("https://example.test/api/v1")).toBe(
      "https://example.test/api/v1",
    );
    expect(apiUrl("http://10.0.2.2:3000/api/v1", true)).toContain("10.0.2.2");
    for (const x of [
      "http://example.test/api/v1",
      "https://u:p@example.test/api/v1",
      "https://example.test/api/v1?token=x",
      "https://example.test/api",
    ])
      expect(() => apiUrl(x)).toThrow();
  });
  test("schedule-only, hidden screen and background cannot poll", () => {
    const c = { mode: "private", live_positions: true } as Capabilities;
    expect(liveAllowed(c, "memory-only", true, true)).toBe(true);
    expect(liveAllowed(c, null, true, true)).toBe(false);
    expect(liveAllowed({ ...c, mode: "schedule" }, "x", true, true)).toBe(
      false,
    );
    expect(liveAllowed(c, "x", false, true)).toBe(false);
    expect(liveAllowed(c, "x", true, false)).toBe(false);
    expect(refreshInterval(false, 30, 0)).toBe(false);
    expect(refreshInterval(true, 10, 0)).toBe(30000);
    expect(refreshInterval(true, 30, 2)).toBe(120000);
    expect(refreshInterval(true, 180, 10)).toBe(900000);
    expect(refreshInterval(true, 1800, 0)).toBe(1800000);
  });
  test("bounded retries reject authorization failures", () => {
    expect(retry(0, { status: 503 })).toBe(true);
    expect(retry(2, {})).toBe(false);
    expect(retry(0, { status: 401 })).toBe(false);
  });
  test("IST date conversion ignores host/device timezone and includes offset", () => {
    expect(istInput(new Date("2026-11-26T20:00:00Z"))).toBe("2026-11-27T01:30");
    expect(Date.parse(istInstant("2026-11-27T01:30"))).toBe(
      Date.parse("2026-11-26T20:00:00Z"),
    );
    expect(() => istInstant("bad")).toThrow();
  });
  test("unvalidated and stale estimates never become passenger predictions", () => {
    const p = {
      classification: "provider_predicted",
      eligibility: "provider",
      predicted_arrival: 1500,
      source_gps_timestamp: 990,
    } as Prediction;
    expect(providerPrediction(p, 1000)).toBe(p);
    expect(
      providerPrediction(
        { ...p, classification: "transitgo_experimental" },
        1000,
      ),
    ).toBeNull();
    expect(
      providerPrediction({ ...p, source_gps_timestamp: 800 }, 1000),
    ).toBeNull();
    expect(providerPrediction(null, 1000)).toBeNull();
  });
  test("saved itinerary strips GPS, provider and independent overlays", () => {
    const j = staticJourney(itinerary);
    expect(JSON.stringify(j)).not.toContain('17.4,"lon"');
    expect(j.legs[0].live).toEqual({ status: "unavailable" });
    expect(j.legs[0].from.stop_lat).toBe("17.4");
  });
  test("marker sources preserve reported coordinates, reject invalid stops", () => {
    expect(stopsFeatures([a, { ...a, stop_lon: "" }]).features).toHaveLength(1);
    const f = vehicleFeatures(
      [{ id: "synthetic", lat: 17.4, lon: 78.4, timestamp: 950 }],
      1000,
    );
    expect(f.features[0].geometry.coordinates).toEqual([78.4, 17.4]);
    expect(f.features[0].properties.freshness).toBe("LIVE");
  });
  test("invalid response and capability validation fail closed", () => {
    expect(() => vehicles({})).toThrow();
    expect(() => stop({ stop_name: "x" })).toThrow();
    expect(() =>
      capabilities({ mode: "schedule", live_positions: "yes" }),
    ).toThrow();
    expect(() => configuration({ map: {} })).toThrow();
    expect(() =>
      journey({
        itineraries: [{ ...itinerary, legs: [{ trip_id: "x" }] }],
      } as never),
    ).toThrow();
  });
  test("map geometry preserves separate verified legs; no connecting straight line", () => {
    const result = suppliedGeometry([
      { geometry_status: "unavailable", coordinates: [] },
      {
        geometry_status: "supplied_gtfs_shape",
        coordinates: [
          [78.4, 17.4],
          [78.5, 17.5],
        ],
      },
    ] as never);
    expect(result.features.length).toBe(1);
  });
  test("dark/light tokens differ and retain emerald brand", () => {
    expect(palette(true).background).not.toBe(palette(false).background);
    expect(palette(true).primary).toBe(palette(false).primary);
  });
});
