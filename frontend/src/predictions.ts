import type { Arrival, Prediction } from "./contracts/api-v1.generated";
export function eligiblePrediction(
  p: Prediction | null | undefined,
  now: number,
) {
  return (
    !!p &&
    p.predicted_arrival !== null &&
    p.predicted_arrival !== undefined &&
    p.predicted_arrival > now &&
    p.source_gps_timestamp !== null &&
    p.source_gps_timestamp !== undefined &&
    now >= p.source_gps_timestamp &&
    now - p.source_gps_timestamp <= 90 &&
    ["provider", "experimental_only", "validated"].includes(p.eligibility)
  );
}
export function arrivalDisplay(a: Arrival, now: number, experimental = true) {
  const p = eligiblePrediction(a.provider_prediction, now)
    ? a.provider_prediction
    : experimental && eligiblePrediction(a.transitgo_estimate, now)
      ? a.transitgo_estimate
      : null;
  return {
    time: p?.predicted_arrival ?? a.scheduled_arrival,
    label:
      p?.classification === "provider_predicted"
        ? "Provider prediction"
        : p?.classification === "transitgo_experimental"
          ? "TransitGo experimental"
          : p?.classification === "transitgo_validated"
            ? "Validated TransitGo prediction"
            : "Scheduled",
    prediction: p,
    delaySeconds: p?.predicted_arrival
      ? p.predicted_arrival - a.scheduled_arrival
      : null,
  };
}
