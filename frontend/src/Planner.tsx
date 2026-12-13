
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownUp,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BusFront,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Footprints,
  Heart,
  Home,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  Share2,
  Trash2,
  Briefcase,
  Route,
  X,
} from "lucide-react";
import type { Journey, Vehicle } from "./data";
import {
  itineraryMap,
  localInput,
  minutes,
  plannerApi,
  shareJourney,
  staticItinerary,
  timeOf,
  type Itinerary,
  type Plan,
  type PlannerStop,
  type SavedJourney,
} from "./planner";
import "./planner.css";
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export default function Planner({
  onJourney,
  onVehicles,
}: {
  onJourney: (j: Journey | null) => void;
  onVehicles: (v: Vehicle[]) => void;
}) {
  const [origin, setOrigin] = useState<PlannerStop | null>(null),
    [destination, setDestination] = useState<PlannerStop | null>(null);
  const [texts, setTexts] = useState({ origin: "", destination: "" }),
    [field, setField] = useState<"origin" | "destination" | null>(null),
    [suggestions, setSuggestions] = useState<PlannerStop[]>([]),
    [suggestionSource, setSuggestionSource] = useState("names");
  const [mode, setMode] = useState("now"),
    [when, setWhen] = useState(localInput()),
    [rank, setRank] = useState("arrival"),
    [maxTransfers, setMaxTransfers] = useState(3);
  const [plan, setPlan] = useState<Plan | null>(null),
    [selected, setSelected] = useState<Itinerary | null>(null),
    [expanded, setExpanded] = useState<string | null>(null),
    [geometry, setGeometry] = useState<Journey | null>(null);
  const [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [compact, setCompact] = useState(false);
  const [recent, setRecent] = useState<
    { origin: PlannerStop; destination: PlannerStop }[]
  >(() => read("transitgo.journey.recent", []));
  const [saved, setSaved] = useState<SavedJourney[]>(() =>
      read("transitgo.journey.saved", []),
    ),
    [showSaved, setShowSaved] = useState(false);
  const [places, setPlaces] = useState<{
    home?: PlannerStop;
    work?: PlannerStop;
  }>(() => read("transitgo.journey.places", {}));
  const searchController = useRef<AbortController | null>(null),
    geometryController = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      searchController.current?.abort();
      geometryController.current?.abort();
      onVehicles([]);
    },
    [],
  );
  function choose(stop: PlannerStop, target = field) {
    if (!target) return;
    if (target === "origin") setOrigin(stop);
    else setDestination(stop);
    setTexts((t) => ({ ...t, [target]: stop.stop_name }));
    setField(null);
    setSuggestions([]);
  }
  useEffect(() => {
    if (suggestionSource === "nearby") return;
    if (!field || texts[field].trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        plannerApi<PlannerStop[]>(
          "stops?q=" + encodeURIComponent(texts[field]),
          controller.signal,
        )
          .then(setSuggestions)
          .catch((e) => {
            if (!controller.signal.aborted) setError(e.message);
          }),
      220,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [texts, field, suggestionSource]);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    if (!p.get("from") || !p.get("to")) return;
    const c = new AbortController();
    Promise.all(
      ["from", "to"].map((k) =>
        plannerApi<PlannerStop>(
          "stop?stop_id=" + encodeURIComponent(p.get(k)!),
          c.signal,
        ),
      ),
    )
      .then(([a, b]) => {
        setOrigin(a);
        setDestination(b);
        setTexts({ origin: a.stop_name, destination: b.stop_name });
        if (p.get("when")) setWhen(localInput(new Date(p.get("when")!)));
        setMode(p.get("mode") === "arrive" ? "arrive" : "later");
        setNotice(
          "Shared stops loaded. Review the date and search for current schedules.",
        );
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, []);
  async function selectJourney(j: Itinerary) {
    setSelected(j);
    setExpanded(j.id);
    setError("");
    geometryController.current?.abort();
    const c = new AbortController();
    geometryController.current = c;
    setGeometry(null);
    onJourney(null);
    onVehicles(j.legs.flatMap((l) => (l.live.vehicle ? [l.live.vehicle] : [])));
    try {
      const map = await itineraryMap(j, c.signal);
      if (!c.signal.aborted) {
        setGeometry(map);
        onJourney(map);
        if (map.segments?.every((s) => !s.coordinates.length))
          setNotice(
            "Route geometry unavailable. Stops are shown without invented connections.",
          );
      }
    } catch (e) {
      if (!c.signal.aborted)
        setNotice("Itinerary available. Route geometry could not be loaded.");
    }
  }
  async function search() {
    if (!origin || !destination) {
      setError("Choose an origin and destination from the stop suggestions.");
      return;
    }
    if (mode !== "now" && !when) {
      setError("Choose a valid date and time in IST.");
      return;
    }
    setField(null);
    setLoading(true);
    setError("");
    setNotice("");
    setShowSaved(false);
    searchController.current?.abort();
    geometryController.current?.abort();
    const c = new AbortController();
    searchController.current = c;
    setSelected(null);
    setPlan(null);
    onJourney(null);
    onVehicles([]);
    try {
      const requested =
        mode === "now" ? new Date().toISOString() : when + ":00+05:30";
      const params = new URLSearchParams({
        origin: origin.stop_id,
        destination: destination.stop_id,
        when: requested,
        mode: mode === "arrive" ? "arrive" : "depart",
        rank,
        max_transfers: String(maxTransfers),
      });
      const result = await plannerApi<Plan>("journeys?" + params, c.signal);
      if (c.signal.aborted) return;
      setPlan(result);
      const entries = [
        { origin, destination },
        ...recent.filter(
          (r) =>
            r.origin.stop_id !== origin.stop_id ||
            r.destination.stop_id !== destination.stop_id,
        ),
      ].slice(0, 6);
      setRecent(entries);
      localStorage.setItem("transitgo.journey.recent", JSON.stringify(entries));
      if (result.itineraries[0]) selectJourney(result.itineraries[0]);
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
    } finally {
      if (!c.signal.aborted) setLoading(false);
    }
  }
  function locate() {
    if (!navigator.geolocation) {
      setError("Location is unavailable on this device.");
      return;
    }
    setNotice("Requesting your location…");
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        try {
          const lat = p.coords.latitude.toFixed(3),
            lon = p.coords.longitude.toFixed(3);
          const r = await fetch(`/api/stops/nearby?lat=${lat}&lon=${lon}`);
          if (!r.ok) throw Error();
          setSuggestionSource("nearby");
          setSuggestions((await r.json()).slice(0, 10));
          setField("origin");
          setNotice(
            "Nearby stop candidates. Choose your boarding platform; no walking route is assumed.",
          );
        } catch {
          setError("Could not load nearby stops. Search by name.");
        }
      },
      () =>
        setError(
          "Location permission was declined or unavailable. Search by stop name.",
        ),
      { timeout: 10000, maximumAge: 60000, enableHighAccuracy: false },
    );
  }
  function savePlace(key: "home" | "work") {
    if (!destination) {
      setError("Choose a destination first, then save it as " + key + ".");
      return;
    }
    const p = { ...places, [key]: destination };
    setPlaces(p);
    localStorage.setItem("transitgo.journey.places", JSON.stringify(p));
    setNotice("Saved " + key + " on this device.");
  }
  function save() {
    if (!selected || !plan) return;
    const item: SavedJourney = {
      id: selected.id,
      title: plan.origin.stop_name + " → " + plan.destination.stop_name,
      itinerary: staticItinerary(selected),
      map: geometry,
      dataset: plan.dataset,
      saved_at: new Date().toISOString(),
    };
    const next = [item, ...saved.filter((s) => s.id !== item.id)].slice(0, 6);
    try {
      localStorage.setItem("transitgo.journey.saved", JSON.stringify(next));
      setSaved(next);
      setNotice(
        "Saved static itinerary on this device for offline reference. Times remain dated.",
      );
    } catch {
      setError("Device storage is full. Remove a saved journey and try again.");
    }
  }
  async function share() {
    if (!plan) return;
    const url = shareJourney(
      plan.origin.stop_id,
      plan.destination.stop_id,
      plan.requested_at,
      plan.mode,
    );
    try {
      await navigator.clipboard.writeText(url);
      setNotice(
        "Journey search link copied. It contains stop IDs and date, not your GPS position.",
      );
    } catch {
      setNotice("Share this stop-based search link: " + url);
    }
  }
  const cards = showSaved
    ? saved.map((s) => s.itinerary)
    : plan?.itineraries || [];
  return (
    <section
      className={"planner panel " + (compact ? "planner-compact" : "")}
      aria-label="Journey planner"
    >
      <header className="planner-heading">
        <div>
          <div className="eyebrow">HYDERABAD & TELANGANA</div>
          <h1>
            Good journeys
            <br />
            <em>start here.</em>
          </h1>
        </div>
        <span className="planner-symbol">
          <Route size={30} />
        </span>
      </header>
      <div className="planner-toolbar">
        <span>
          <i /> Bus schedules · IST
        </span>
        <button
          onClick={() => setCompact(!compact)}
          aria-label={compact ? "Expand journey planner" : "Show more map"}
        >
          {compact ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          <span>{compact ? "Expand" : "More map"}</span>
        </button>
      </div>
      {!compact && (
        <>
          <div className="planner-fields">
            {(["origin", "destination"] as const).map((key, i) => (
              <div className="planner-field" key={key}>
                <label htmlFor={"planner-" + key}>
                  {i === 0 ? (
                    <span className="origin-dot" />
                  ) : (
                    <MapPin size={18} />
                  )}
                  <span>{i === 0 ? "FROM" : "TO"}</span>
                </label>
                <input
                  id={"planner-" + key}
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={field === key && suggestions.length > 0}
                  aria-controls="planner-suggestions"
                  placeholder={
                    i === 0 ? "Your boarding stop" : "Where do you want to go?"
                  }
                  value={texts[key]}
                  onFocus={() => setField(key)}
                  onChange={(e) => {
                    setSuggestionSource("names");
                    setTexts((t) => ({ ...t, [key]: e.target.value }));
                    if (key === "origin") setOrigin(null);
                    else setDestination(null);
                    setField(key);
                    setNotice("");
                  }}
                />
                {i === 0 ? (
                  <button
                    aria-label="Find nearby boarding stops"
                    onClick={locate}
                  >
                    <LocateFixed size={19} />
                  </button>
                ) : (
                  <button
                    aria-label="Swap origin and destination"
                    onClick={() => {
                      setOrigin(destination);
                      setDestination(origin);
                      setTexts({
                        origin: texts.destination,
                        destination: texts.origin,
                      });
                      setField(null);
                    }}
                  >
                    <ArrowDownUp size={19} />
                  </button>
                )}
              </div>
            ))}
            {field && suggestions.length > 0 && (
              <div
                id="planner-suggestions"
                className="planner-suggestions"
                role="listbox"
              >
                {suggestions.map((s) => (
                  <button
                    key={s.stop_id}
                    role="option"
                    aria-selected={false}
                    onClick={() => choose(s)}
                  >
                    <MapPin size={16} />
                    <span>
                      <b>{s.stop_name}</b>
                      <small>Verified GTFS stop · {s.stop_id}</small>
                    </span>
                    <ArrowUpRight size={16} />
                  </button>
                ))}
                <button
                  className="text-button"
                  onClick={() => {
                    setField(null);
                    setSuggestions([]);
                  }}
                >
                  Close suggestions <X size={14} />
                </button>
              </div>
            )}
          </div>
          <div className="planner-places">
            {(["home", "work"] as const).map((key) => (
              <div key={key}>
                <button
                  onClick={() => {
                    if (places[key]) choose(places[key]!, "destination");
                    else savePlace(key);
                  }}
                >
                  {key === "home" ? (
                    <Home size={15} />
                  ) : (
                    <Briefcase size={15} />
                  )}{" "}
                  {key === "home" ? "Home" : "Work"}
                </button>
                <button
                  aria-label={"Save selected destination as " + key}
                  onClick={() => savePlace(key)}
                >
                  +
                </button>
              </div>
            ))}
            <button
              className={showSaved ? "is-active" : ""}
              onClick={() => {
                setShowSaved(!showSaved);
                setField(null);
              }}
            >
              <Bookmark size={15} /> Saved ({saved.length})
            </button>
          </div>
          <div className="planner-time">
            <select
              aria-label="Journey time mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="now">Depart now</option>
              <option value="later">Depart later</option>
              <option value="arrive">Arrive by</option>
            </select>
            {mode !== "now" && (
              <input
                aria-label="Journey date and time in IST"
                type="datetime-local"
                value={when}
                onChange={(e) => setWhen(e.target.value)}
              />
            )}
          </div>
          <details className="planner-options">
            <summary>
              Journey preferences <ChevronDown size={14} />
            </summary>
            <div>
              <label>
                Rank by
                <select
                  aria-label="Rank journeys"
                  value={rank}
                  onChange={(e) => setRank(e.target.value)}
                >
                  <option value="arrival">
                    {mode === "arrive"
                      ? "Latest departure"
                      : "Earliest arrival"}
                  </option>
                  <option value="duration">Shortest travel time</option>
                  <option value="transfers">Fewest transfers</option>
                  <option value="waiting">Least scheduled waiting</option>
                </select>
              </label>
              <label>
                Transfers
                <select
                  aria-label="Maximum transfers"
                  value={maxTransfers}
                  onChange={(e) => setMaxTransfers(Number(e.target.value))}
                >
                  {[0, 1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? "Direct only" : `Up to ${n}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </details>
          <button
            className="planner-search"
            onClick={search}
            disabled={loading}
          >
            {loading ? (
              <span className="planner-spinner" />
            ) : (
              <Search size={18} />
            )}{" "}
            {loading ? "Finding your connections…" : "Find my journey"}
            {!loading && <ArrowRight size={18} />}
          </button>
          {error && (
            <div className="planner-message error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="planner-message" role="status">
              {notice}
            </div>
          )}
          {!plan && !showSaved && !loading && (
            <div className="planner-intro">
              <div className="eyebrow">ONE SEARCH. MORE POSSIBILITIES.</div>
              <h3>
                The whole network,
                <br />
                in your pocket.
              </h3>
              <p>
                Direct buses and valid connections, built from the statewide
                timetable.
              </p>
              <div className="planner-capabilities">
                <span>
                  <Check size={14} /> Calendar-aware
                </span>
                <span>
                  <Check size={14} /> No made-up arrivals
                </span>
              </div>
              {recent.length > 0 && (
                <div className="planner-recent">
                  <b>Recent searches</b>
                  {recent.map((r, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        setOrigin(r.origin);
                        setDestination(r.destination);
                        setTexts({
                          origin: r.origin.stop_name,
                          destination: r.destination.stop_name,
                        });
                        setNotice(
                          "Recent stops loaded. Choose a time and search.",
                        );
                      }}
                    >
                      <Clock size={15} />
                      <span>
                        {r.origin.stop_name}
                        <small>to {r.destination.stop_name}</small>
                      </span>
                      <ArrowUpRight size={16} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {(plan || showSaved) && (
            <div className="planner-results">
              <div className="planner-results-title">
                <h2>
                  {showSaved
                    ? "Saved journeys"
                    : `${cards.length} journey${cards.length === 1 ? "" : "s"}`}
                </h2>
                <span>
                  {showSaved
                    ? "Static · dated"
                    : plan
                      ? `${plan.metrics.query_ms} ms · schedule`
                      : ""}
                </span>
              </div>
              {!cards.length && (
                <div className="planner-empty">
                  <Route size={28} />
                  <h3>
                    {showSaved
                      ? "Your journeys, kept close"
                      : "No supported connection found"}
                  </h3>
                  <p>
                    {showSaved
                      ? "Save an itinerary to open it here, even offline."
                      : "Try another directional platform, departure time or transfer limit. Walking links and Metro are not yet included."}
                  </p>
                </div>
              )}
              {cards.map((j, i) => (
                <article
                  className={
                    "journey-card " + (selected?.id === j.id ? "chosen" : "")
                  }
                  key={j.id}
                >
                  <button
                    className="journey-overview"
                    onClick={() => {
                      if (showSaved) {
                        const s = saved.find((s) => s.id === j.id)!;
                        setOrigin(s.itinerary.legs[0].from);
                        setDestination(
                          s.itinerary.legs[s.itinerary.legs.length - 1].to,
                        );
                        setTexts({
                          origin: s.itinerary.legs[0].from.stop_name,
                          destination:
                            s.itinerary.legs[s.itinerary.legs.length - 1].to
                              .stop_name,
                        });
                        setWhen(localInput(new Date(s.itinerary.departure)));
                        setMode("later");
                        setSelected(s.itinerary);
                        setExpanded(expanded === j.id ? null : j.id);
                        setGeometry(s.map);
                        onJourney(s.map);
                        onVehicles([]);
                        setNotice(
                          "Saved static itinerary · " +
                            new Date(s.saved_at).toLocaleDateString("en-IN") +
                            ". Recheck operation before travel.",
                        );
                      } else selectJourney(j);
                    }}
                  >
                    <div className="journey-card-top">
                      <b>{minutes(j.duration_seconds)}</b>
                      <span>
                        {j.transfers === 0
                          ? "Direct"
                          : `${j.transfers} transfer${j.transfers > 1 ? "s" : ""}`}
                      </span>
                      {i === 0 && !showSaved && <small>TOP MATCH</small>}
                    </div>
                    <div className="journey-times">
                      {timeOf(j.departure)} <ArrowRight size={15} />{" "}
                      {timeOf(j.arrival)}{" "}
                      <small>
                        {new Date(j.departure).toLocaleDateString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          day: "numeric",
                          month: "short",
                        })}
                      </small>
                    </div>
                    <p className="journey-endpoints">
                      {j.legs[0].from.stop_name}
                      <ArrowRight size={11} />
                      {j.legs[j.legs.length - 1].to.stop_name}
                    </p>
                    <div className="journey-routes">
                      {j.legs.map((l, n) => (
                        <span key={n}>
                          <BusFront size={14} />
                          {l.route}
                        </span>
                      ))}
                    </div>
                    <div className="journey-card-meta">
                      <Clock size={13} />
                      {minutes(j.waiting_seconds)} waiting incl. initial wait
                      <span>
                        {j.legs.some(
                          (l) => l.live.status === "provider_predicted",
                        )
                          ? "Prediction available"
                          : "Scheduled"}
                      </span>
                      <ChevronDown size={16} />
                    </div>
                  </button>
                  {expanded === j.id && (
                    <div className="journey-itinerary">
                      <div className="journey-duration-breakdown">
                        <span>
                          On bus <b>{minutes(j.in_vehicle_seconds)}</b>
                        </span>
                        <span>
                          Transfer wait{" "}
                          <b>{minutes(j.transfer_wait_seconds)}</b>
                        </span>
                        <span>
                          Initial wait <b>{minutes(j.initial_wait_seconds)}</b>
                        </span>
                      </div>
                      {j.legs.map((l, n) => (
                        <div className="journey-leg" key={n}>
                          {n > 0 && (
                            <p className="journey-transfer">
                              <ArrowDownUp size={14} /> Change at this same GTFS
                              stop ·{" "}
                              {minutes(
                                (new Date(l.departure).getTime() -
                                  new Date(j.legs[n - 1].arrival).getTime()) /
                                  1000,
                              )}{" "}
                              wait
                            </p>
                          )}
                          <div className="journey-leg-stop">
                            <i />
                            <b>{timeOf(l.departure)}</b>
                            <span>
                              Board at {l.from.stop_name}
                              <small>Stop {l.from.stop_id}</small>
                            </span>
                          </div>
                          <div className="journey-leg-ride">
                            <span>
                              <BusFront size={16} /> {l.route}
                            </span>
                            <small>
                              {minutes(l.duration_seconds)} ·{" "}
                              {l.to_sequence - l.from_sequence} stop intervals
                            </small>
                          </div>
                          <div className="journey-leg-stop">
                            <i />
                            <b>{timeOf(l.arrival)}</b>
                            <span>
                              Alight at {l.to.stop_name}
                              <small>Stop {l.to.stop_id}</small>
                            </span>
                          </div>
                          <p className="journey-live">
                            {l.live.status === "provider_predicted" &&
                            l.live.gps_observed_at &&
                            Date.now() / 1000 - l.live.gps_observed_at >= 0 &&
                            Date.now() / 1000 - l.live.gps_observed_at <= 90 &&
                            l.live.predicted_arrival
                              ? `Provider prediction: ${timeOf(new Date(l.live.predicted_arrival * 1000).toISOString())} · GPS ${new Date((l.live.gps_observed_at || 0) * 1000).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST. Scheduled transfers may change.`
                              : "Scheduled arrival · live prediction unavailable"}
                          </p>
                        </div>
                      ))}
                      <details className="journey-intermediate">
                        <summary>Intermediate stops & geometry</summary>
                        {selected?.id === j.id && geometry ? (
                          <>
                            {geometry.stops.map((s, n) => (
                              <p key={n}>
                                {s.stop_name} <small>{s.arrival_time}</small>
                              </p>
                            ))}
                            <p>
                              {geometry.segments?.filter(
                                (s) => s.coordinates.length,
                              ).length || 0}
                              /{j.legs.length} supplied GTFS shape segments
                              available. No straight-line walking paths.
                            </p>
                          </>
                        ) : (
                          <p>
                            Select this journey to load its available stops and
                            shapes.
                          </p>
                        )}
                      </details>
                      <p className="journey-confidence">
                        {j.confidence} Walking access and fares unavailable.
                      </p>
                      <div className="journey-actions">
                        {!showSaved ? (
                          <>
                            <button onClick={save}>
                              <Bookmark size={16} />
                              Save
                            </button>
                            <button onClick={share}>
                              <Share2 size={16} />
                              Share search
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => {
                              const next = saved.filter((s) => s.id !== j.id);
                              setSaved(next);
                              localStorage.setItem(
                                "transitgo.journey.saved",
                                JSON.stringify(next),
                              );
                            }}
                          >
                            <Trash2 size={16} />
                            Remove saved
                          </button>
                        )}
                        <button onClick={() => setExpanded(null)}>
                          <ChevronUp size={16} />
                          Collapse
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
          <details className="planner-data">
            <summary>
              Data, confidence & accessibility <ChevronDown size={14} />
            </summary>
            <p>
              Independent of TGSRTC. Source: statewide TGSRTC / Reclaim GTFS.
              Timetable times may be publisher estimates. Transfers use the
              exact same stop ID with a two-minute minimum; platform access
              needs field validation.
            </p>
            <p>
              Walking routes, fares and verified Metro schedules are
              unavailable. Locations and landmarks are searchable only when
              represented by actual GTFS stop names. No external geocoder or
              analytics is used.
            </p>
            <p>
              Public mode is schedule-only. Private predictions require fresh
              GPS, exact dated trip/stop matching and shape consistency. Saved
              itineraries do not update offline.
            </p>
            <a
              href="https://hmrl.co.in/open-data/"
              target="_blank"
              rel="noreferrer"
            >
              Metro data source <ArrowUpRight size={14} />
            </a>
          </details>
        </>
      )}
    </section>
  );
}
