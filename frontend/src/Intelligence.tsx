import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  Database,
  FlaskConical,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { TransitGoClient } from "../../shared/client";
import type {
  Capabilities,
  IntelligenceStatus,
  VehicleResponse,
} from "./contracts/api-v1.generated";
import "./intelligence.css";
export default function Intelligence({ onClose }: { onClose: () => void }) {
  const [caps, setCaps] = useState<Capabilities | null>(null),
    [data, setData] = useState<IntelligenceStatus | null>(null),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [vehicle, setVehicle] = useState<VehicleResponse | null>(null),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    const client = new TransitGoClient(
      "/api/v1",
      sessionStorage.getItem("transitgo.pilot"),
    );
    Promise.all([client.capabilities(c.signal), client.status(c.signal)])
      .then(([a, b]) => {
        setCaps(a);
        setData(b);
        setError("");
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [refresh]);
  async function inspect() {
    setError("");
    setVehicle(null);
    try {
      setVehicle(
        await new TransitGoClient(
          "/api/v1",
          sessionStorage.getItem("transitgo.pilot"),
        ).vehicle(query.trim()),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const summary = data?.summary || {},
    associations = summary.associations as Record<string, number> | undefined,
    metrics = data?.validation?.metrics as
      Record<string, number | null> | undefined;
  return (
    <section className="intelligence panel" aria-label="Transport intelligence">
      <header className="intelligence-top">
        <div>
          <div className="eyebrow">TRANSITGO INTELLIGENCE</div>
          <h1>
            Evidence before
            <br />
            <em>estimates.</em>
          </h1>
        </div>
        <button aria-label="Close transport intelligence" onClick={onClose}>
          <X size={21} />
        </button>
      </header>
      <div className="intelligence-mode">
        <span />
        <b>
          {caps?.mode === "private"
            ? "Private evaluation"
            : "Schedule-first operation"}
        </b>
        <small>API v1</small>
      </div>
      <p className="intelligence-lead">
        Useful arrivals need more than a dot on a map. Every estimate must pass
        checks for time, route, direction and movement.
      </p>
      <div className="intelligence-trust">
        <ShieldCheck size={23} />
        <div>
          <b>
            {data?.enabled
              ? "Experimental lab enabled"
              : "Live intelligence is safely gated"}
          </b>
          <p>
            {data?.enabled
              ? "Source-confirmed and inferred associations stay separate. No inference is used in public recommendations."
              : "Public journeys use the published timetable. Experimental GPS processing is available only in an authorised private pilot."}
          </p>
        </div>
      </div>
      <div className="intelligence-grid">
        {[
          [
            "Source-confirmed associations",
            associations?.source_confirmed ?? 0,
          ],
          ["Experimental inferred", associations?.experimental_inference ?? 0],
          ["Experimental estimates", summary.experimental_predictions ?? 0],
          [
            "Independently validated",
            summary.independently_validated_predictions ?? 0,
          ],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <small>{String(label)}</small>
            <b>{String(value)}</b>
          </div>
        ))}
      </div>
      <div className="intelligence-history">
        <Database size={19} />
        <div>
          <b>Historical collection</b>
          <span>
            {caps?.persistent_history_enabled
              ? "Enabled under configured permission"
              : "Disabled · permission not established"}
          </span>
        </div>
      </div>
      <details className="intelligence-section">
        <summary>
          <Activity size={17} />
          Accuracy & coverage
        </summary>
        <p>
          Real independently observed arrivals: {String(metrics?.count ?? 0)}.
          Synthetic fixtures are never counted as ground truth.
        </p>
        <dl>
          {[
            ["Mean absolute error", metrics?.mae_seconds],
            ["Median absolute error", metrics?.median_absolute_error_seconds],
            ["RMSE", metrics?.rmse_seconds],
            ["Within two minutes", metrics?.within_two_minutes_pct],
            ["Within five minutes", metrics?.within_five_minutes_pct],
          ].map(([label, value]) => (
            <div key={String(label)}>
              <dt>{label}</dt>
              <dd>
                {value === null || value === undefined
                  ? "Not yet measured"
                  : String(value)}
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Uncertainty intervals are unavailable until representative validation
          exists. No trained model is claimed.
        </p>
      </details>
      <details className="intelligence-section">
        <summary>
          <FlaskConical size={17} />
          How estimates qualify
        </summary>
        <ul>
          <li>
            Exact dated source trip and route; active service and consistent
            shape.
          </li>
          <li>
            GPS no older than 90 seconds; compatible heading and forward
            progress.
          </li>
          <li>At least three accepted fixes spanning 45 seconds.</li>
          <li>
            Stationary, ambiguous, off-route and insufficient observations
            trigger abstention.
          </li>
        </ul>
        <p>
          Nearby geometry alone never establishes a route. Heuristic scores are
          not probabilities. TransitGo estimates are labelled experimental and
          never silently reorder scheduled journeys.
        </p>
      </details>
      <div className="intelligence-labels">
        <span>
          <ClockLabel />
          Scheduled
        </span>
        <span>Provider-predicted</span>
        <span>TransitGo experimental</span>
      </div>
      {caps?.mode === "private" && (
        <form
          className="intelligence-inspect"
          onSubmit={(e) => {
            e.preventDefault();
            inspect();
          }}
        >
          <label>
            Inspect a source vehicle ID
            <input
              aria-label="Vehicle ID to inspect"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter an actual private-pilot vehicle ID"
            />
          </label>
          <button type="submit" className="primary" disabled={!query.trim()}>
            Inspect vehicle <ArrowUpRight size={16} />
          </button>
        </form>
      )}
      {vehicle && (
        <div className="intelligence-vehicle">
          <b>Raw observation · {vehicle.vehicle.id}</b>
          <p>
            GPS timestamp {vehicle.vehicle.timestamp ?? "Unavailable"}. Reported
            speed {vehicle.vehicle.speed ?? "Unavailable"} m/s. Reported heading{" "}
            {vehicle.vehicle.bearing ?? "Unavailable"}°.
          </p>
          {vehicle.analysis ? (
            <pre>{JSON.stringify(vehicle.analysis, null, 2)}</pre>
          ) : (
            <p>
              Experimental analysis is unavailable or disabled. Raw coordinates
              are never replaced by estimated positions.
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="arrival-message">
          {error}
        </p>
      )}
      <button
        className="intelligence-refresh"
        onClick={() => setRefresh((x) => x + 1)}
      >
        <RefreshCw size={16} />
        Refresh diagnostics
      </button>
      <p className="intelligence-footnote">
        TransitGo is independent and is not an official TGSRTC service. No
        passenger location history, accounts or analytics trackers.
      </p>
    </section>
  );
}
function ClockLabel() {
  return <Check size={12} />;
}
