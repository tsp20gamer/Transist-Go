import { useCallback, useEffect, useState, useRef } from "react";
import {
  ArrowDownUp,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronRight,
  Clock,
  MapPin,
  Radio,
  RefreshCw,
  Route,
  ClipboardCheck,
} from "lucide-react";
import {
  api,
  clipJourney,
  ageLabel,
  ageVehicle,
  clock,
  observedAt,
  type Journey,
  type Stop,
  type Vehicle,
} from "./data";

type Inventory = {
  service_date: string;
  targets: Record<string, Stop[]>;
  candidates: { name: string; found: boolean }[];
  notes: string[];
};
type Leg = {
  trip_id: string;
  route_id: string;
  route: string;
  origin: Stop;
  destination: Stop;
  departure_at: string;
  arrival_at: string;
  stops: Stop[];
};
type Connections = {
  direct: Leg[];
  direct_total: number;
  transfers: { legs: Leg[]; transfer_stop: Stop; wait_seconds: number }[];
  summary: {
    first: string | null;
    last: string | null;
    unique_departures: number;
    median_headway_minutes: number | null;
  };
  transfer_policy: string;
};
type LocalVehicle = Vehicle & {
  approach: { basis: string } | null;
  next_predicted_stop: (Stop & { predicted_at: number }) | null;
};
const shortTime = (value: string | null) =>
  value
    ? new Date(value).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Unavailable";
export default function Local({
  onJourney,
  onVehicles,
  onBus,
  onValidate,
  onStops,
}: {
  onJourney: (j: Journey) => void;
  onVehicles: (v: Vehicle[]) => void;
  onBus: (id: string) => void;
  onValidate: () => void;
  onStops: (s: Stop[]) => void;
}) {
  const [expanded, setExpanded] = useState(false),
    drag = useRef({ y: 0, moved: false });
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [origin, setOrigin] = useState("G1qKP8Cw"),
    [destination, setDestination] = useState("uQKKCFz2");
  const [day, setDay] = useState(
    new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
  );
  const [data, setData] = useState<Connections | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const [vehicles, setVehicles] = useState<LocalVehicle[]>([]),
    [mode, setMode] = useState("schedule"),
    [healthy, setHealthy] = useState(false),
    [older, setOlder] = useState(false);
  const [showTransfers, setShowTransfers] = useState(false),
    [defaultView, setDefaultView] = useState(
      localStorage.getItem("transitgo.default") === "Local",
    );
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => {
    api<Inventory>("local/inventory")
      .then((data) => {
        setInventory(data);
        onStops(Object.values(data.targets).flat());
      })
      .catch((e) => setError(e.message));
    const t = setInterval(() => setNow(Date.now() / 1000), 5000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!origin || !destination) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<Connections>(
      "local/connections?" + new URLSearchParams({ origin, destination, day }),
    )
      .then((d) => {
        if (!controller.signal.aborted) setData(d);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [origin, destination, day]);
  const refresh = useCallback(async () => {
    try {
      const result = await api<{
        vehicles: LocalVehicle[];
        mode: string;
        live_available: boolean;
      }>("local/vehicles?" + new URLSearchParams({ origin, destination }));
      setVehicles(result.vehicles);
      setMode(result.mode);
      setHealthy(result.live_available);
    } catch (e) {
      setHealthy(false);
      setError((e as Error).message);
    }
  }, [origin, destination]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => {
    onVehicles(
      vehicles
        .map((v) => ({ ...v, ...ageVehicle(v, now) }))
        .filter((v) => (v.freshness === "LIVE" ? healthy : older)),
    );
  }, [vehicles, older, healthy, now, onVehicles]);
  const recent = vehicles.filter(
    (v) => ageVehicle(v, now).freshness === "LIVE" && healthy,
  );
  const stops = inventory ? Object.entries(inventory.targets) : [];
  const stopSelect = (
    label: string,
    value: string,
    set: (v: string) => void,
  ) => (
    <label className="local-select">
      <span>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        {stops.map(([target, list]) => (
          <optgroup
            key={target}
            label={target + (list.length ? "" : " · No exact GTFS stop")}
          >
            {list.map((s) => (
              <option value={s.stop_id} key={s.stop_id}>
                {s.stop_name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
  const saveDefault = () => {
    const next = !defaultView;
    setDefaultView(next);
    localStorage.setItem("transitgo.default", next ? "Local" : "Map");
  };
  async function showLeg(leg: Leg) {
    try {
      const journey = await api<Journey>(
        "trips/" + encodeURIComponent(leg.trip_id),
      );
      onJourney(clipJourney(journey, leg.stops));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className={"local-panel panel " + (expanded ? "expanded" : "")}>
      <button
        className="local-grab"
        aria-label="Expand or collapse Local"
        onPointerDown={(e) => {
          drag.current = { y: e.clientY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerUp={(e) => {
          const delta = e.clientY - drag.current.y;
          if (Math.abs(delta) > 20) {
            drag.current.moved = true;
            setExpanded(delta < 0);
          }
        }}
        onClick={() => {
          if (!drag.current.moved) setExpanded(!expanded);
        }}
      >
        <i />
      </button>
      <header className="local-hero">
        <div className="local-kicker">
          <span className="local-symbol">
            <Route size={19} />
          </span>
          HYDERABAD NORTH · TGSRTC
        </div>
        <h1>
          TransitGo <em>Local.</em>
        </h1>
        <p>
          Shapur. Bahadurpally. Kompally.
          <br />
          Explore the published timetable.
        </p>
        <div className="local-chips">
          <span>
            <Clock size={12} />
            Verified timetable
          </span>
          <span>
            {mode === "private"
              ? healthy
                ? "Private pilot"
                : "Pilot degraded"
              : "Schedule mode"}
          </span>
        </div>
      </header>
      <div className="local-content">
        <div className="journey-picker">
          <div className="journey-line">
            <i />
            <b />
          </div>
          <div>
            {stopSelect("From stop", origin, setOrigin)}
            {stopSelect("To stop", destination, setDestination)}
          </div>
          <button
            aria-label="Reverse direction"
            className="swap"
            onClick={() => {
              setOrigin(destination);
              setDestination(origin);
            }}
          >
            <ArrowDownUp size={18} />
          </button>
        </div>
        <label className="date-select">
          Service date
          <input
            aria-label="Service date"
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
        <p className="micro-copy">
          Select the correct directional stop. Times follow Asia/Kolkata.
          Tracking uses current observations; the date affects schedules.
        </p>
        {error && (
          <div className="local-alert" role="alert">
            {error}
            <button aria-label="Retry corridor" onClick={refresh}>
              <RefreshCw size={16} />
            </button>
          </div>
        )}
        {loading ? (
          <div className="skeleton" aria-label="Loading connections">
            <i />
            <i />
            <i />
          </div>
        ) : (
          data && (
            <>
              <div className="local-summary">
                <div>
                  <small>First scheduled</small>
                  <strong>{shortTime(data.summary.first)}</strong>
                </div>
                <div>
                  <small>Last scheduled</small>
                  <strong>{shortTime(data.summary.last)}</strong>
                </div>
                <div>
                  <small>Departures / day</small>
                  <strong>{data.summary.unique_departures}</strong>
                </div>
              </div>
              <div className="local-section-heading">
                <h3>Your connections</h3>
                <span>{data.direct_total} direct trips</span>
              </div>
              <div className="segmented">
                <button
                  className={!showTransfers ? "active" : ""}
                  onClick={() => setShowTransfers(false)}
                >
                  Direct
                </button>
                <button
                  className={showTransfers ? "active" : ""}
                  onClick={() => setShowTransfers(true)}
                >
                  One transfer
                </button>
              </div>
              {!showTransfers ? (
                data.direct.length ? (
                  data.direct.map((leg, i) => (
                    <button
                      className="connection"
                      key={leg.trip_id + i}
                      onClick={() => showLeg(leg)}
                    >
                      <span className="service-pill">{leg.route}</span>
                      <span>
                        <strong>
                          {shortTime(leg.departure_at)}{" "}
                          <span className="light">→</span>{" "}
                          {shortTime(leg.arrival_at)}
                        </strong>
                        <small>{leg.stops.length} stops · View journey</small>
                      </span>
                      <ArrowUpRight size={18} />
                    </button>
                  ))
                ) : (
                  <div className="empty">
                    No direct scheduled trip between these exact stops. Check
                    the opposite platform or one-transfer connections.
                  </div>
                )
              ) : data.transfers.length ? (
                data.transfers.map((t, i) => (
                  <article className="transfer" key={i}>
                    <div>
                      <b>{t.legs.map((l) => l.route).join(" → ")}</b>
                      <span>
                        {Math.round(t.wait_seconds / 60)} min transfer
                      </span>
                    </div>
                    <p>Change at {t.transfer_stop.stop_name}</p>
                    <small>
                      {shortTime(t.legs[0].departure_at)} →{" "}
                      {shortTime(t.legs[1].arrival_at)} · Same GTFS stop
                    </small>
                    <div>
                      {t.legs.map((l, i) => (
                        <button key={i} onClick={() => showLeg(l)}>
                          View leg {i + 1}
                          <ChevronRight size={15} />
                        </button>
                      ))}
                    </div>
                  </article>
                ))
              ) : (
                <div className="empty">
                  No same-stop transfer with a 2–30 minute scheduled wait was
                  found.
                </div>
              )}
              <p className="micro-copy">
                {data.summary.median_headway_minutes
                  ? "Median scheduled gap " +
                    data.summary.median_headway_minutes +
                    " min. "
                  : ""}
                Timetables require real-world validation.
              </p>
            </>
          )
        )}
        <div className="local-section-heading">
          <h3>
            <Radio size={15} /> Corridor tracking
          </h3>
          <button onClick={refresh} aria-label="Refresh corridor tracking">
            <RefreshCw size={15} />
          </button>
        </div>
        <div className="pilot-note">
          <span className={healthy ? "pulse-dot" : "quiet-dot"} />
          <span>
            {mode === "schedule"
              ? "Private live pilot access is required. Scheduled connections remain available."
              : healthy
                ? recent.length + " recent, reliably trip-matched vehicles"
                : "Live feed degraded. Last-known fixes retain their observation time."}
          </span>
        </div>
        {mode === "private" && (
          <label className="older-toggle">
            <input
              type="checkbox"
              checked={older}
              onChange={(e) => setOlder(e.target.checked)}
            />
            Include delayed and last-known positions
          </label>
        )}
        {vehicles
          .map((v) => ({ ...v, ...ageVehicle(v, now) }))
          .filter((v) => (v.freshness === "LIVE" ? healthy : older))
          .map((v) => (
            <button
              className="corridor-vehicle"
              key={v.id}
              onClick={() => onBus(v.id)}
            >
              <span className={"fresh-tag " + v.freshness.replace(" ", "-")}>
                {v.freshness}
              </span>
              <b>{v.registration || v.id}</b>
              <small>
                GPS {v.timestamp ? observedAt(v.timestamp) : "unavailable"} ·{" "}
                {ageLabel(v.age)}
              </small>
              <small>
                {v.speed !== null
                  ? Math.round(v.speed * 3.6) + " km/h"
                  : "Speed unavailable"}{" "}
                · {v.bearing !== null ? v.bearing + "°" : "Heading unavailable"}
                {v.approach ? " · Approaching origin (estimated progress)" : ""}
              </small>
              {v.next_predicted_stop && (
                <small>
                  Next available prediction · {v.next_predicted_stop.stop_name}{" "}
                  · {clock(v.next_predicted_stop.predicted_at)}
                </small>
              )}
            </button>
          ))}
        <div className="local-actions">
          <button onClick={saveDefault}>
            {defaultView ? <Check size={16} /> : <Bookmark size={16} />}{" "}
            {defaultView ? "Default view saved" : "Make Local my default"}
          </button>
          <button onClick={onValidate}>
            <ClipboardCheck size={16} />
            Record an observation
          </button>
        </div>
        <details className="coverage-notes">
          <summary>Coverage and source notes</summary>
          <p>
            Cineplanet has no exact stop match in this dataset. 272GS was not
            found. Connections use actual stop sequences, including variants
            outside the preliminary candidate list.
          </p>
          <p>
            Same-stop scheduled transfers include a 2–30 minute wait. Platform
            access, traffic and actual running must be checked in person.
          </p>
        </details>
      </div>
    </section>
  );
}
