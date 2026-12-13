// Synthetic fixtures only. Real GTFS itinerary audits are in evidence/step04.
import { expect, it, vi, afterEach } from "vitest";
import {
  journeyLines,
  journeySegments,
  staticItinerary,
  timeOf,
  localInput,
  plannerApi,
  shareJourney,
  type Itinerary,
} from "./planner";
import type { Journey } from "./data";
afterEach(() => vi.unstubAllGlobals());
it("shares independent supplied shapes between MapLibre and Leaflet without bridging transfers", () => {
  const j: Journey = {
    coordinates: [],
    stops: [],
    segments: [
      {
        coordinates: [
          [78, 17],
          [78.01, 17.01],
        ],
      },
      {
        coordinates: [
          [79, 18],
          [79.01, 18.01],
        ],
      },
    ],
  };
  expect(journeyLines(j).features).toHaveLength(2);
  expect(journeySegments(j)).toHaveLength(2);
  expect(journeyLines(j).features[0].geometry.coordinates).toEqual(
    j.segments![0].coordinates,
  );
  expect(
    journeyLines({ coordinates: [], stops: [] } as Journey).features,
  ).toHaveLength(0);
  expect(
    journeyLines({
      coordinates: [
        [78, 17],
        [78.01, 17.01],
      ],
      stops: [],
    }).features,
  ).toHaveLength(1);
});
it("strips live GPS and predictions from offline saved static itineraries", () => {
  const j = {
    static: false,
    legs: [
      {
        trip_id: "synthetic",
        live: {
          status: "provider_predicted",
          vehicle: { lat: 17, lon: 78 },
          predicted_arrival: 1000,
        },
      },
    ],
  } as unknown as Itinerary;
  expect(staticItinerary(j).legs[0].live).toEqual({ status: "unavailable" });
  expect(staticItinerary(j).static).toBe(true);
  expect(j.legs[0].live.status).toBe("provider_predicted");
});
it("uses IST for date inputs and times across midnight", () => {
  expect(localInput(new Date("2026-11-25T20:00:00Z"))).toBe("2026-11-26T01:30");
  expect(timeOf("2026-11-25T20:00:00Z")).toMatch(/01:30/);
});
it("shares stop IDs without carrying existing precise location parameters", () => {
  vi.stubGlobal("location", {
    href: "https://example.invalid/?lat=17.12345&lon=78.2345",
  });
  const url = new URL(
    shareJourney(
      "actual-stop-a",
      "actual-stop-b",
      "2026-11-26T08:00:00+05:30",
      "depart",
    ),
  );
  expect(url.searchParams.has("lat")).toBe(false);
  expect(url.searchParams.get("from")).toBe("actual-stop-a");
});
it("passes cancellation through and surfaces schedule API errors without simulated journeys", async () => {
  vi.stubGlobal("sessionStorage", { getItem: () => null });
  const f = vi.fn().mockResolvedValue({
    ok: false,
    json: async () => ({ detail: "Unknown stop" }),
  });
  vi.stubGlobal("fetch", f);
  const c = new AbortController();
  await expect(plannerApi("journeys", c.signal)).rejects.toThrow(
    "Unknown stop",
  );
  expect(f.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new TypeError("offline synthetic fixture")),
  );
  await expect(plannerApi("journeys")).rejects.toThrow(
    "offline synthetic fixture",
  );
});
it("rejects missing and invalid coordinates consistently for both renderers", async () => {
  const { validCoordinate } = await import("./planner");
  for (const pair of [
    [null, 17],
    ["", 17],
    [78, undefined],
    [Infinity, 17],
    [78, 100],
    ["NaN", 17],
  ])
    expect(validCoordinate(pair[0], pair[1])).toBe(false);
  expect(validCoordinate("78.4867", "17.405")).toBe(true);
});
