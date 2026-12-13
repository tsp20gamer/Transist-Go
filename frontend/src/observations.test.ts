import { expect, it } from "vitest";
import { predictionError, csv, type Observation } from "./observations";
const valid = {
  captured_trip_id: "fixture-trip",
  confirmed_stop_call: true,
  arrival: "2026-11-26T10:01:00+05:30",
  registration: "TS01",
  stop_id: "s",
  prediction_vehicle: "TS01",
  prediction_stop: "s",
  predicted_at: Date.parse("2026-11-26T10:00:00+05:30") / 1000,
  prediction_captured_at: Date.parse("2026-11-26T09:55:00+05:30") / 1000,
};
it("computes signed error only with same bus, stop and earlier prediction", () => {
  expect(predictionError(valid)).toBe(60);
  expect(predictionError({ ...valid, confirmed_stop_call: false })).toBe(null);
  expect(predictionError({ ...valid, prediction_vehicle: "other" })).toBe(null);
  expect(predictionError({ ...valid, prediction_stop: "other" })).toBe(null);
  expect(
    predictionError({
      ...valid,
      prediction_captured_at: Date.parse(valid.arrival) / 1000 + 1,
    }),
  ).toBe(null);
  expect(predictionError({ ...valid, predicted_at: null })).toBe(null);
});
it("exports quoted CSV and neutralizes spreadsheet formulas", () => {
  const text = csv([
    {
      ...valid,
      id: "1",
      route: "=CMD()",
      stop_name: "A, B",
      error_seconds: 60,
    } as Observation,
  ]);
  expect(text).toContain('"A, B"');
  expect(text).toContain('"\'=CMD()"');
});
