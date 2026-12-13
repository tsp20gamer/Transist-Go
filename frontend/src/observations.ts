export type Observation = {
  prediction_source?: string;
  captured_vehicle_id?: string | null;
  captured_service_date?: string | null;
  captured_stop_sequence?: string | null;
  prediction_generated_at?: number | null;
  provenance?: "synthetic" | "independently_observed" | "unclassified";
  captured_trip_id: string | null;
  confirmed_stop_call: boolean;
  id: string;
  registration: string;
  route: string;
  stop_id: string;
  stop_name: string;
  arrival: string;
  departure: string;
  gps_lat: number | null;
  gps_lon: number | null;
  gps_observed_at: number | null;
  predicted_at: number | null;
  prediction_id: string | null;
  prediction_vehicle: string | null;
  prediction_stop: string | null;
  prediction_captured_at: number | null;
  error_seconds: number | null;
  recorded_at: string;
};
export function predictionError(
  o: Pick<
    Observation,
    | "arrival"
    | "registration"
    | "stop_id"
    | "prediction_vehicle"
    | "prediction_stop"
    | "predicted_at"
    | "prediction_captured_at"
    | "captured_trip_id"
    | "confirmed_stop_call"
  >,
) {
  if (
    !o.confirmed_stop_call ||
    !o.captured_trip_id ||
    !o.arrival ||
    !o.predicted_at ||
    !o.prediction_captured_at ||
    o.registration.trim().toUpperCase() !==
      o.prediction_vehicle?.trim().toUpperCase() ||
    o.stop_id !== o.prediction_stop
  )
    return null;
  const actual = Date.parse(o.arrival) / 1000;
  if (
    !Number.isFinite(actual) ||
    o.prediction_captured_at > actual ||
    actual - o.predicted_at > 7200 ||
    o.predicted_at - actual > 7200
  )
    return null;
  return Math.round(actual - o.predicted_at);
}
export function csv(observations: Observation[]) {
  const columns: (keyof Observation)[] = [
    "prediction_source", "captured_vehicle_id", "captured_service_date", "captured_stop_sequence", "prediction_generated_at", "provenance",
    "id",
    "registration",
    "route",
    "stop_id",
    "stop_name",
    "arrival",
    "departure",
    "gps_lat",
    "gps_lon",
    "gps_observed_at",
    "predicted_at",
    "prediction_id",
    "captured_trip_id",
    "confirmed_stop_call",
    "prediction_vehicle",
    "prediction_stop",
    "prediction_captured_at",
    "error_seconds",
    "recorded_at",
  ];
  const escape = (value: unknown) => {
    let text = String(value ?? "");
    if (typeof value === "string" && /^\s*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return [
    columns.join(","),
    ...observations.map((o) => columns.map((k) => escape(o[k])).join(",")),
  ].join("\r\n");
}
