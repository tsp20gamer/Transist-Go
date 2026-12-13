import { useEffect, useState } from "react";
import { BusFront, Clock, RefreshCw, ShieldCheck } from "lucide-react";
import { TransitGoClient } from "../../shared/client";
import type { ArrivalsResponse } from "./contracts/api-v1.generated";
import { arrivalDisplay } from "./predictions";
import "./intelligence.css";
const clock = (t: number) =>
  new Date(t * 1000).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
  });
export default function ArrivalCards({ stopId }: { stopId: string }) {
  const [data, setData] = useState<ArrivalsResponse | null>(null),
    [error, setError] = useState(""),
    [now, setNow] = useState(Date.now() / 1000),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 5000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    new TransitGoClient("/api/v1", sessionStorage.getItem("transitgo.pilot"))
      .arrivals(stopId, c.signal)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [stopId, refresh]);
  return (
    <section className="arrival-cards" aria-label="Upcoming bus arrivals">
      <div className="arrival-heading">
        <h3>Arrivals, clearly labelled.</h3>
        <button
          aria-label="Refresh upcoming arrivals"
          onClick={() => setRefresh((x) => x + 1)}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <p className="arrival-note">
        <ShieldCheck size={13} />
        Schedules stay available when predictions cannot be supported.
      </p>
      {error ? (
        <p role="status" className="arrival-message">
          {error}
        </p>
      ) : !data ? (
        <p className="arrival-message">Loading upcoming arrivals…</p>
      ) : !data.arrivals.length ? (
        <p className="arrival-message">
          No scheduled arrivals in the next two hours.
        </p>
      ) : (
        data.arrivals.slice(0, 6).map((a) => {
          const view = arrivalDisplay(a, now, false);
          return (
            <article
              className="arrival-card"
              key={a.trip_id + ":" + a.service_date + ":" + a.stop_sequence}
            >
              <div className="arrival-route">
                <BusFront size={16} />
                <b>{a.route}</b>
                <span>{view.label}</span>
              </div>
              <div className="arrival-times">
                <div>
                  <small>Scheduled arrival</small>
                  <b>{clock(a.scheduled_arrival)}</b>
                </div>
                <div>
                  <small>
                    {view.prediction ? "Estimated arrival" : "Live prediction"}
                  </small>
                  <b>{view.prediction ? clock(view.time) : "Unavailable"}</b>
                </div>
              </div>
              {view.prediction && (
                <p className="arrival-note">
                  GPS{" "}
                  {Math.floor(
                    Math.max(0, now - view.prediction.source_gps_timestamp!),
                  )}
                  s old ·{" "}
                  {view.delaySeconds !== null
                    ? (view.delaySeconds >= 0 ? "+" : "") +
                      Math.round(view.delaySeconds / 60) +
                      " min vs schedule"
                    : ""}
                  .{" "}
                  {view.prediction.classification === "transitgo_experimental"
                    ? "Not independently validated."
                    : ""}
                </p>
              )}
            </article>
          );
        })
      )}
    </section>
  );
}
