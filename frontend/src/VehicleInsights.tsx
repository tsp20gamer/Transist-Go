import { useEffect, useState } from "react";
import { TransitGoClient } from "../../shared/client";
import type { VehicleResponse } from "./contracts/api-v1.generated";
export default function VehicleInsights({ vehicleId }: { vehicleId: string }) {
  const [data, setData] = useState<VehicleResponse | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    new TransitGoClient("/api/v1", sessionStorage.getItem("transitgo.pilot"))
      .vehicle(vehicleId, c.signal)
      .then(setData)
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [vehicleId]);
  const observation = data?.analysis?.observation as
      Record<string, unknown> | undefined,
    association = data?.analysis?.association as
      Record<string, unknown> | undefined,
    projection = association?.projection as Record<string, unknown> | undefined;
  return (
    <div className="vehicle-insights">
      <b>Observation & route quality</b>
      {error ? (
        <p>{error}</p>
      ) : !data ? (
        <p>Loading source checks…</p>
      ) : !data.analysis ? (
        <p>
          Provider IDs are source assignments. Experimental quality checks are
          disabled or not yet available.
        </p>
      ) : (
        <>
          <p>
            Association:{" "}
            {String(association?.association_method ?? "unknown").replaceAll(
              "_",
              " ",
            )}{" "}
            · movement: {String(observation?.movement_status ?? "unknown")}.
          </p>
          {projection && (
            <p>
              Estimated progress along supplied shape:{" "}
              {(Number(projection.progress_m) / 1000).toFixed(1)} km. Projection
              is an estimate, not a new GPS fix.
            </p>
          )}
          <p>
            Heuristic scores are uncalibrated. Inferred associations are
            excluded from public recommendations.
          </p>
        </>
      )}
    </div>
  );
}
