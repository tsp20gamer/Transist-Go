import { describe, it, expect } from "vitest";
import { features, type Vehicle } from "./data";
describe("map data pipeline", () => {
  it("builds 10000 point features without DOM markers", () => {
    const rows = Array.from(
      { length: 10000 },
      (_, i) =>
        ({
          id: String(i),
          lat: 17.4,
          lon: 78.5,
          freshness: "LIVE",
          bearing: 0,
        }) as Vehicle,
    );
    const start = performance.now();
    const output = features(rows);
    expect(output.features).toHaveLength(10000);
    expect(output.features[0].geometry.coordinates).toEqual([78.5, 17.4]);
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it("suppresses heading for stale observations", () => {
    const data = features([
      {
        id: "x",
        lat: 17,
        lon: 78,
        freshness: "STALE",
        bearing: 180,
      } as Vehicle,
    ]);
    expect(data.features[0].properties.heading).toBe(false);
  });
});

import { ageVehicle } from "./data";
it("expires a previously recent marker without inventing a new observation", () => {
  const original = {
    id: "v",
    lat: 17,
    lon: 78,
    timestamp: 1000,
    freshness: "LIVE",
  } as Vehicle;
  expect(ageVehicle(original, 1091).freshness).toBe("DELAYED");
  expect(ageVehicle(original, 1901).freshness).toBe("LAST KNOWN");
  expect(ageVehicle(original, 2000).timestamp).toBe(1000);
});

import { clipJourney, type Journey, type Stop } from "./data";
it("uses the same verified geometry in both map renderers and suppresses reversed shapes", () => {
  const journey: Journey = {
    coordinates: [
      [78, 17],
      [78.01, 17],
      [78.02, 17],
      [78.03, 17],
    ],
    stops: [],
  };
  const stop = (lon: string) => ({ stop_lon: lon, stop_lat: "17" }) as Stop;
  expect(
    clipJourney(journey, [stop("78.01"), stop("78.02")]).coordinates,
  ).toEqual([
    [78.01, 17],
    [78.02, 17],
  ]);
  expect(
    clipJourney(journey, [stop("78.02"), stop("78.01")]).coordinates,
  ).toEqual([]);
});
