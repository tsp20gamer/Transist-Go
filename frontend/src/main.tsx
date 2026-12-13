import {RASTER_TILES} from "./map-config";
import React, {
  useEffect,
  useRef,
  useState,
  useMemo,
  useCallback,
} from "react";
import { createRoot } from "react-dom/client";
import type * as ML from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
let maplibregl: Pick<
  typeof ML,
  "Map" | "NavigationControl" | "FullscreenControl" | "LngLatBounds" | "Marker"
>;
import {
  ArrowUpRight,
  ArrowLeft,
  BusFront,
  Search,
  MapPin,
  Navigation,
  Layers,
  Sun,
  Moon,
  Heart,
  Route,
  Map as MapIcon,
  Activity,
  X,
  ChevronRight,
  LocateFixed,
  Check,
  Clock,
  Radio,
  RefreshCw,
  Settings2,
  Compass,
  ClipboardCheck,
} from "lucide-react";
import { useStore } from "./store";
import {
  api,
  features,
  ageLabel,
  ageVehicle,
  clock,
  observedAt,
  COLORS,
  type Item,
  type Vehicle,
  type Journey,
  type Stop,
} from "./data";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
const RasterMap = React.lazy(() => import("./RasterMap"));
const Local = React.lazy(() => import("./Local"));
import Planner from "./Planner";
import { journeyLines, journeySegments, validCoordinate } from "./planner";
const Validation = React.lazy(() => import("./Validation"));
const Settings = React.lazy(() => import("./Settings"));
const Intelligence = React.lazy(() => import("./Intelligence"));
const ArrivalCards = React.lazy(() => import("./ArrivalCards"));
const VehicleInsights = React.lazy(() => import("./VehicleInsights"));

type Status = {
  thresholds: number[];
  mode: string;
  live_available: boolean;
  total: number;
  freshness: Record<string, number>;
  matched: number;
  predictions: number;
  retrieved_at: number | null;
  last_success: number | null;
  latency_ms: number | null;
  failures: number;
  error: string | null;
  dataset: Record<string, string>;
  routes: number;
  stops: number;
  circuit_state: string;
  attempts: number;
  successful_requests: number;
  retry_seconds: number | null;
};
type Departure = {
  trip_id: string;
  route_id: string;
  route_short_name: string;
  trip_headsign: string;
  scheduled_at: string;
  predicted_at: number | null;
};
function App() {
  const { saved, toggle, theme, setTheme } = useStore();
  const [now, setNow] = useState(Date.now() / 1000);
  const [localVehicles, setLocalVehicles] = useState<Vehicle[]>([]);
  const updateLocalStops = useCallback(
    (stops: Stop[]) =>
      setList(
        stops.map((s) => ({
          id: s.stop_id,
          name: s.stop_name,
          kind: "stop",
          stop_lat: s.stop_lat,
          stop_lon: s.stop_lon,
        })),
      ),
    [],
  );
  const updateLocalVehicles = useCallback(
    (items: Vehicle[]) => setLocalVehicles(items),
    [],
  );
  const [tab, setTab] = useState(
      localStorage.getItem("transitgo.default") === "Local"
        ? "Local"
        : "Planner",
    ),
    [query, setQuery] = useState(""),
    [results, setResults] = useState<Item[]>([]),
    [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [status, setStatus] = useState<Status | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [offline, setOffline] = useState(!navigator.onLine);
  const [scope, setScope] = useState("Hyderabad"),
    [categories, setCategories] = useState(["LIVE"]),
    [filters, setFilters] = useState(false),
    [list, setList] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Item | null>(null),
    [bus, setBus] = useState<Vehicle | null>(null),
    [journey, setJourney] = useState<Journey | null>(null),
    [departures, setDepartures] = useState<Departure[]>([]);
  const [tripOptions, setTripOptions] = useState<Record<string, string>[]>([]),
    [expanded, setExpanded] = useState(false),
    [mapReady, setMapReady] = useState(false),
    [location, setLocation] = useState<[number, number] | null>(null),
    [raster, setRaster] = useState(false);
  const [vectorLoaded, setVectorLoaded] = useState(false);
  useEffect(()=>{
    if(!vehicles.length && !localVehicles.length && !bus)return;
    const t=setInterval(()=>{if(!document.hidden)setNow(Date.now()/1000);},5000);
    const resume=()=>{if(!document.hidden)setNow(Date.now()/1000);};
    document.addEventListener('visibilitychange',resume);
    return ()=>{clearInterval(t);document.removeEventListener('visibilitychange',resume);};
  },[vehicles.length,localVehicles.length,!!bus]);
  const agedVehicles = useMemo(
    () =>
      vehicles
        .map((v) => ageVehicle(v, now, status?.thresholds))
        .filter((v) => categories.includes(v.freshness)),
    [vehicles, now, categories, status?.thresholds],
  );
  const agedLocalVehicles = useMemo(
    () =>
      localVehicles
        .map((v) => ageVehicle(v, now, status?.thresholds))
        .filter(
          (v, i) =>
            localVehicles[i].freshness !== "LIVE" || v.freshness === "LIVE",
        ),
    [localVehicles, now, status?.thresholds],
  );
  const mapVehicles =
    ["Local", "Planner"].includes(tab) ||
    (selected?.kind === "vehicle" &&
      localVehicles.some((v) => v.id === selected.id))
      ? agedLocalVehicles
      : agedVehicles;
  const mapRef = useRef<ML.Map | null>(null),
    container = useRef<HTMLDivElement>(null),
    selectBusRef = useRef<(id: string) => void>(() => {}),
    selectedRef = useRef(selected),
    dragY = useRef(0),
    dragMoved = useRef(false);
  selectedRef.current = selected;
  const refreshing=useRef(false);
  async function refresh() {
    if(refreshing.current)return;
    refreshing.current=true;
    try {
      const s = await api<Status>("status");
      setStatus(s);
      setError("");
      if (s.mode === "private")
        setVehicles(
          await api<Vehicle[]>(
            "vehicles?categories=" + encodeURIComponent(categories.join(",")),
          ),
        );
      else setVehicles([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {refreshing.current=false;}
  }
  useEffect(() => {
    refresh();
    const t = setInterval(() => {if(!document.hidden)refresh();}, status?.mode === "private" ? 30000 : 300000);
    return () => clearInterval(t);
  }, [categories, status?.mode]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    const online = () => setOffline(!navigator.onLine);
    const cached = () =>
      setError(
        "Showing a saved timetable from this device. Updates are temporarily unavailable.",
      );
    window.addEventListener("transitgo:cached", cached);
    window.addEventListener("online", online);
    window.addEventListener("offline", online);
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js");
    return () => {
      window.removeEventListener("transitgo:cached", cached);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", online);
    };
  }, []);
  useEffect(() => {
    let active = true;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) {
      setRaster(true);
      return;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    import("maplibre-gl")
      .then((module) => {
        if (active) {
          maplibregl = module;
          setVectorLoaded(true);
        }
      })
      .catch(() => {
        if (active) setRaster(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!vectorLoaded) return;
    if (!container.current) return;
    let map: ML.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        center: [78.4867, 17.405],
        zoom: 11.4,
        style: {
          version: 8,
          sources: {
            osm: {
              type: "raster",
              tiles: [RASTER_TILES],
              tileSize: 256,
              maxzoom: 19,
              attribution:
                '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
            },
          },
          layers: [
            {
              id: "basemap",
              type: "raster",
              source: "osm",
              paint: { "raster-saturation": -0.75, "raster-opacity": 0.8 },
            },
          ],
        },
      });
    } catch {
      setRaster(true);
      return;
    }
    mapRef.current = map;
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    map.addControl(new maplibregl.FullscreenControl(), "top-right");
    map.on("error", () => {
      setError(
        "Map tiles could not load. Search and schedules are still available.",
      );
    });
    map.on("load", () => {
      map.addSource("buses", {
        type: "geojson",
        data: features([]),
        cluster: true,
        clusterRadius: 45,
        clusterMaxZoom: 13,
      });
      map.addLayer({
        id: "clusters",
        type: "circle",
        source: "buses",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#064f44",
          "circle-radius": [
            "step",
            ["get", "point_count"],
            20,
            100,
            25,
            1000,
            31,
          ],
          "circle-stroke-color": "white",
          "circle-stroke-width": 3,
        },
      });
      map.addLayer({
        id: "bus-dots",
        type: "circle",
        source: "buses",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-radius": 8,
          "circle-color": ["get", "color"],
          "circle-stroke-width": 3,
          "circle-stroke-color": "#fff",
          "circle-opacity": [
            "match",
            ["get", "freshness"],
            "LIVE",
            1,
            "DELAYED",
            0.85,
            "STALE",
            0.65,
            0.4,
          ],
        },
      });
      // A triangle shows the reported heading only for recent observations.
      const canvas = document.createElement("canvas");
      canvas.width = 32;
      canvas.height = 32;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#064f44";
      ctx.beginPath();
      ctx.moveTo(16, 1);
      ctx.lineTo(22, 13);
      ctx.lineTo(16, 10);
      ctx.lineTo(10, 13);
      ctx.closePath();
      ctx.fill();
      map.addImage("heading", ctx.getImageData(0, 0, 32, 32));
      map.addLayer({
        id: "headings",
        type: "symbol",
        source: "buses",
        filter: [
          "all",
          ["!", ["has", "point_count"]],
          ["==", ["get", "heading"], true],
        ],
        layout: {
          "icon-image": "heading",
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-allow-overlap": true,
        },
      });
      map.addSource("selection", { type: "geojson", data: features([]) });
      map.addLayer({
        id: "selected-bus",
        type: "circle",
        source: "selection",
        paint: {
          "circle-radius": 17,
          "circle-color": "transparent",
          "circle-stroke-color": "#092d3a",
          "circle-stroke-width": 3,
        },
      });
      map.addSource("stops", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "stops",
        type: "circle",
        source: "stops",
        paint: {
          "circle-radius": [
            "case",
            [
              "in",
              ["get", "role"],
              ["literal", ["origin", "destination", "transfer"]],
            ],
            8,
            4,
          ],
          "circle-color": [
            "match",
            ["get", "role"],
            "origin",
            "#087f66",
            "destination",
            "#142e46",
            "transfer",
            "#2950a0",
            "white",
          ],
          "circle-stroke-color": "#4b6384",
          "circle-stroke-width": 2,
        },
      });
      map.addSource("route", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "route",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#0b9a78"],
          "line-width": 5,
          "line-opacity": 0.75,
        },
      });
      map.on("click", "bus-dots", (e) => {
        const id = e.features?.[0].properties?.id;
        if (id) selectBusRef.current(id);
      });
      map.on("click", "clusters", async (e) => {
        const feature = e.features?.[0];
        if (feature && feature.geometry.type === "Point") {
          const zoom = await (
            map.getSource("buses") as GeoJSONSource
          ).getClusterExpansionZoom(feature.properties?.cluster_id);
          map.easeTo({
            center: feature.geometry.coordinates as [number, number],
            zoom,
          });
        }
      });
      map.on("click", "stops", (e) => {
        const p = e.features?.[0].properties;
        if (p) choose({ id: p.stop_id, kind: "stop", name: p.stop_name });
      });
      setMapReady(true);
    });
    return () => map.remove();
  }, [vectorLoaded]);
  const markerVersion=mapVehicles.map(v=>[v.id,v.lon,v.lat,v.freshness,v.bearing].join(':')).join('|');
  useEffect(() => {
    if(mapReady)(mapRef.current?.getSource("buses") as GeoJSONSource)?.setData(features(mapVehicles));
  },[mapReady,markerVersion]);
  useEffect(() => {
    if (mapReady)
      (mapRef.current?.getSource("selection") as GeoJSONSource)?.setData(
        features(bus ? [bus] : []),
      );
  }, [mapReady, bus]);
  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current!;
    (map.getSource("route") as GeoJSONSource).setData(journeyLines(journey));
    const shapePoints = journeySegments(journey).flatMap((s) => s.coordinates);
    const points = shapePoints.length
      ? shapePoints
      : (journey?.stops || [])
          .filter((s) => validCoordinate(s.stop_lon, s.stop_lat))
          .map((s) => [Number(s.stop_lon), Number(s.stop_lat)]);
    if (points.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      points.forEach((p) => bounds.extend(p as [number, number]));
      map.fitBounds(bounds, {
        padding: {
          top: 145,
          bottom: 130,
          left: innerWidth > 1100 ? 510 : innerWidth > 800 ? 430 : 45,
          right: 70,
        },
        maxZoom: 14,
      });
    }
    (map.getSource("stops") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: (
        journey?.stops ||
        list
          .filter((x) => x.kind === "stop")
          .map((x) => ({
            stop_id: x.id,
            stop_name: x.name,
            stop_lon: x.stop_lon,
            stop_lat: x.stop_lat,
          }))
      )
        .filter((s) => validCoordinate(s.stop_lon, s.stop_lat))
        .map((s) => ({
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [Number(s.stop_lon), Number(s.stop_lat)],
          },
          properties: s,
        })),
    });
  }, [journey, list, mapReady]);
  useEffect(() => {
    const c = new AbortController();
    if (!query.trim() && tab !== "Routes") {setResults([]);return;}
    const t=setTimeout(()=>{
      if(tab === "Routes")setLoading(true);
      const path="search?"+(tab === "Routes"?"kind=routes&":"")+"q="+encodeURIComponent(query);
      api<Item[]>(path,c.signal).then(items=>{if(!c.signal.aborted){setResults(items);if(tab === "Routes")setList(items);}}).catch(e=>{if(!c.signal.aborted)setError(e.message);}).finally(()=>{if(!c.signal.aborted)setLoading(false);});
    },250);
    return ()=>{clearTimeout(t);c.abort();};
  },[query,tab]);
  useEffect(()=>{if(tab === "Nearby")loadNearby();},[tab]);
  async function loadNearby(
    point = location || ([78.4867, 17.405] as [number, number]),
  ) {
    setLoading(true);
    try {
      const data = await api<Record<string, string | number>[]>(
        "stops/nearby?lat=" +
          point[1].toFixed(3) +
          "&lon=" +
          point[0].toFixed(3),
      );
      setList(
        data.map(
          (r) =>
            ({
              ...r,
              id: String(r.stop_id),
              name: String(r.stop_name),
              kind: "stop",
            }) as Item,
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function choose(item: Item) {
    if (item.kind === "vehicle") {
      await selectBus(item.id);
      return;
    }
    setSelected(item);
    setBus(null);
    setJourney(null);
    setTripOptions([]);
    setDepartures([]);
    setResults([]);
    setQuery("");
    setExpanded(false);
    setLoading(true);
    setTab("Map");
    try {
      if (item.kind === "route") {
        const r = await api<{
          journey: Journey;
          trips: Record<string, string>[];
        }>("routes/" + encodeURIComponent(item.id));
        setJourney(r.journey);
        setTripOptions(r.trips);
        if (r.journey?.coordinates.length && mapRef.current) {
          const bounds = new maplibregl.LngLatBounds();
          r.journey.coordinates.forEach((p) =>
            bounds.extend(p as [number, number]),
          );
          mapRef.current?.fitBounds(bounds, {
            padding: { top: 120, bottom: 330, left: 50, right: 50 },
            maxZoom: 14,
          });
        }
      } else if (item.kind === "stop") {
        setDepartures(
          await api<Departure[]>(
            "stops/" + encodeURIComponent(item.id) + "/departures",
          ),
        );
        if (item.stop_lat)
          mapRef.current?.flyTo({
            center: [Number(item.stop_lon), Number(item.stop_lat)],
            zoom: 15,
          });
      } else if (item.kind === "trip") {
        const j = await api<Journey>("trips/" + encodeURIComponent(item.id));
        setJourney(j);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function selectBus(id: string) {
    setLoading(true);
    try {
      const v = await api<Vehicle>("vehicles/" + encodeURIComponent(id));
      setBus(v);
      setSelected({ id: v.id, kind: "vehicle", name: v.registration || v.id });
      setJourney(v.journey || null);
      setDepartures([]);
      setTripOptions([]);
      setTab("Map");
      mapRef.current?.easeTo({ center: [v.lon, v.lat], zoom: 14 });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (selected?.kind !== "vehicle") return;
    const t = setInterval(
      () =>
        api<Vehicle>("vehicles/" + encodeURIComponent(selected.id))
          .then((v) => {
            setBus(v);
            setJourney(v.journey || null);
          })
          .catch((e) => setError(e.message)),
      15000,
    );
    return () => clearInterval(t);
  }, [selected?.id, selected?.kind]);
  selectBusRef.current = selectBus;
  function locate() {
    if (!navigator.geolocation) {
      setError("Location is unavailable in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const point: [number, number] = [p.coords.longitude, p.coords.latitude];
        setLocation(point);
        mapRef.current?.flyTo({ center: point, zoom: 14 });
        if (mapRef.current)
          new maplibregl.Marker({ color: "#0e7eb8" })
            .setLngLat(point)
            .addTo(mapRef.current);
        setTab("Nearby");
        loadNearby(point);
      },
      () =>
        setError(
          "Location permission was declined. Nearby stops use central Hyderabad.",
        ),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }
  useEffect(() => {
    if (tab === "Planner") {
      setScope((current) => (current === "Local" ? "Hyderabad" : current));
      setList([]);
      setLocalVehicles([]);
      setBus(null);
      setSelected(null);
      setJourney(null);
      setQuery("");
    }
  }, [tab]);
  useEffect(() => {
    if (tab === "Local") {
      setBus(null);
      setSelected(null);
      setJourney(null);
      setScope("Local");
      mapRef.current?.flyTo({ center: [78.46, 17.545], zoom: 12.8 });
    }
  }, [tab, mapReady]);
  const listItems = tab === "Saved" ? saved : list;
  const visibleVehicles = query
    ? agedVehicles.filter(
        (v) =>
          v.registration?.toLowerCase().includes(query.toLowerCase()) ||
          v.route_id?.toLowerCase().includes(query.toLowerCase()),
      )
    : [];
  const row = (x: Item) => (
    <button className="result" key={x.kind + x.id} onClick={() => choose(x)}>
      <span className="result-icon">
        {x.kind === "stop" ? <MapPin size={19} /> : <BusFront size={19} />}
      </span>
      <span>
        <b>{x.name}</b>
        <small>
          {x.kind === "stop"
            ? x.distance_m !== undefined
              ? x.distance_m + " m away"
              : "Bus stop"
            : "TGSRTC · Scheduled service"}
        </small>
      </span>
      <ChevronRight size={17} />
    </button>
  );
  return (
    <div className={"app " + (["Planner", "Intelligence", "Settings", "System", "Validation"].includes(tab) ? "planner-active" : "")}>
      <div
        ref={container}
        className="map-canvas"
        aria-label="Hyderabad transport map"
      />
      {raster && (
        <React.Suspense
          fallback={<div className="map-loading">Loading map…</div>}
        >
          <RasterMap
            vehicles={mapVehicles}
            journey={journey}
            items={list}
            scope={scope}
            location={location}
            selected={bus}
            onVehicle={selectBus}
            onStop={choose}
          />
        </React.Suspense>
      )}
      <aside className="rail">
        <a className="logo" href="/">
          <BusFront size={26} />
          <span>
            transit<span>go</span>
            <small>FIND YOUR WAY</small>
          </span>
        </a>
        <div className="rail-nav">
          {[
            ["Planner", Route],
            ["Map", MapIcon],
            ["Routes", Route],
            ["Local", Compass],
            ["Nearby", Navigation],
            ["Saved", Heart],
          ].map(([name, Icon]) => (
            <button
              className={tab === name ? "active" : ""}
              onClick={() => {
                setTab(name as string);
                setSelected(null);
                setBus(null);
                setJourney(null);
              }}
              key={name as string}
            >
              <Icon size={21} />
              <span>{name as string}</span>
              {tab === name && <i />}
            </button>
          ))}
        </div>
        <div className="rail-bottom">
          <button onClick={() => setTab("Settings")}>
            <Settings2 size={20} /> Settings
          </button>
          <button
            className="mobile-local-entry"
            onClick={() => setTab("Local")}
          >
            <Compass size={20} /> Local
          </button>
          <button onClick={setTheme}>
            {theme === "light" ? <Moon size={20} /> : <Sun size={20} />}{" "}
            {theme === "light" ? "Dark" : "Light"} mode
          </button>
          <p>
            Independent transit.
            <br />A better way to move.
          </p>
        </div>
      </aside>
      <div className="topbar">
        <button
          className="settings-shortcut"
          aria-label="Settings and data sources"
          onClick={() => setTab("Settings")}
        >
          <Settings2 size={19} />
        </button>

        <div className="mobile-logo">
          <BusFront size={22} />
          <b>transitgo</b>
        </div>
        <div className="search-wrap">
          <Search size={21} />
          <input
            aria-label="Search routes, stops or buses"
            placeholder="Where are you headed?"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd>⌕</kbd>
          {query && (
            <button aria-label="Clear search" onClick={() => setQuery("")}>
              <X size={17} />
            </button>
          )}
          {query && (results.length > 0 || visibleVehicles.length > 0) && (
            <div className="search-results">
              {visibleVehicles.slice(0, 10).map((v) => (
                <button
                  className="result"
                  key={v.id}
                  onClick={() => {
                    selectBus(v.id);
                    setQuery("");
                  }}
                >
                  <BusFront />
                  <span>
                    {v.registration}
                    <small>
                      {v.freshness} · {ageLabel(v.age)}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {results.map(row)}
            </div>
          )}
          {query && results.length === 0 && visibleVehicles.length === 0 && (
            <div className="search-results empty">
              No matching routes or stops
            </div>
          )}
        </div>
        <button
          className="city-switch"
          onClick={() => {
            const next = scope === "Hyderabad" ? "Telangana" : "Hyderabad";
            setScope(next);
            mapRef.current?.flyTo({
              center: [78.4867, 17.405],
              zoom: next === "Hyderabad" ? 11.4 : 7,
            });
          }}
        >
          <MapPin size={17} />
          {scope}
          <span>⌄</span>
        </button>
      </div>
      <div className="map-status">
        <span className="status-dot" />
        {status?.live_available
          ? "Private live evaluation"
          : "Scheduled journeys"}
        <span className="status-divider" />
        <span>
          {status ? status.routes.toLocaleString() + " routes" : "Connecting…"}
        </span>
      </div>
      <div className="map-tools">
        <button onClick={locate} aria-label="Use my location">
          <LocateFixed />
        </button>
        <button
          onClick={() => {
            mapRef.current?.flyTo({ center: [78.4867, 17.405], zoom: 11.4 });
            setScope("Hyderabad");
            setLocation([78.4867, 17.405]);
          }}
          aria-label="Recenter Hyderabad"
        >
          <Navigation />
        </button>
        {raster && (
          <button
            aria-label="Fullscreen map"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen()
            }
          >
            ⛶
          </button>
        )}
        {status?.mode === "private" && (
          <button
            onClick={() => setFilters(!filters)}
            aria-label="Vehicle filters"
          >
            <Layers />
          </button>
        )}
      </div>
      {filters && (
        <div className="filter-card">
          <b>GPS observation age</b>
          {Object.keys(COLORS).map((c) => (
            <label key={c}>
              <input
                type="checkbox"
                checked={categories.includes(c)}
                onChange={() =>
                  setCategories(
                    categories.includes(c)
                      ? categories.filter((x) => x !== c)
                      : [...categories, c],
                  )
                }
              />
              <i style={{ background: COLORS[c] }} />
              {c}
            </label>
          ))}
        </div>
      )}
      {(error || offline) && (
        <div className="notice" role="status">
          <Clock size={16} />
          {offline ? "You’re offline. Saved app shell is available." : error}
          <button aria-label="Retry" onClick={refresh}>
            <RefreshCw size={16} />
          </button>
          <button aria-label="Dismiss" onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {status?.mode === "private" && !status.live_available && (
        <div className="degraded-banner" role="status">
          <Clock size={16} />
          <span>
            Live service degraded · schedules available
            <small>
              Last success{" "}
              {status.last_success
                ? observedAt(status.last_success) + " IST"
                : "not yet received"}
            </small>
          </span>
        </div>
      )}
      {tab === "Planner" && (
        <Planner onJourney={setJourney} onVehicles={updateLocalVehicles} />
      )}
      {tab === "Local" && (
        <React.Suspense fallback={<p className="arrival-message" role="status">Loading…</p>}><Local
          onJourney={setJourney}
          onVehicles={updateLocalVehicles}
          onStops={updateLocalStops}
          onBus={selectBus}
          onValidate={() => setTab("Validation")}
        /></React.Suspense>
      )}
      {tab === "Validation" && (
        <React.Suspense fallback={<p className="arrival-message" role="status">Loading…</p>}><Validation bus={bus} onClose={() => setTab("Settings")} /></React.Suspense>
      )}
      {tab === "Intelligence" && (
        <React.Suspense
          fallback={
            <div className="intelligence panel">
              Loading transport intelligence…
            </div>
          }
        >
          <Intelligence onClose={() => setTab("Planner")} />
        </React.Suspense>
      )}
      {tab === "Settings" && (
        <React.Suspense fallback={<p className="arrival-message" role="status">Loading…</p>}><Settings
          theme={theme}
          onTheme={setTheme}
          onClose={() => setTab("Map")}
          onValidate={() => setTab("Validation")}
          onDiagnostics={() => setTab("System")}
          onLocal={() => setTab("Local")}
          onIntelligence={() => setTab("Intelligence")}
        /></React.Suspense>
      )}
      {tab === "Map" && !selected && (
        <section className="welcome panel">
          <div className="eyebrow">
            <span />
            YOUR CITY, CONNECTED
          </div>
          <h1>
            A little less waiting.
            <br />
            <em>A lot more going.</em>
          </h1>
          <p>
            Find your bus, explore a route,
            <br />
            and make the city yours.
          </p>
          <div className="mode-note">
            <span className="note-icon">
              <Clock size={20} />
            </span>
            <div>
              <b>
                {status?.live_available
                  ? "Real positions. Clear timestamps."
                  : "Your journey starts here"}
              </b>
              <small>
                {status?.live_available
                  ? "Recent GPS fixes in the private pilot"
                  : "Verified schedules for Hyderabad & Telangana"}
              </small>
            </div>
          </div>
          <button className="primary" onClick={() => setTab("Planner")}>
            Plan your journey <ArrowUpRight size={20} />
          </button>
          <div className="welcome-links">
            <button onClick={() => setTab("Nearby")}>
              <MapPin size={17} />
              Stops near me
            </button>
            <button onClick={() => setTab("Saved")}>
              <Heart size={17} />
              My saved
            </button>
          </div>
        </section>
      )}
      {["Routes", "Nearby", "Saved"].includes(tab) && (
        <section className="browse panel">
          <div className="section-top">
            <div>
              <div className="eyebrow">EXPLORE YOUR NETWORK</div>
              <h2>
                {tab === "Nearby"
                  ? "Around you"
                  : tab === "Saved"
                    ? "Your favourites"
                    : "Find your route"}
              </h2>
            </div>
            <button aria-label="Close panel" onClick={() => setTab("Map")}>
              <X />
            </button>
          </div>
          <p className="muted">
            {tab === "Nearby"
              ? location
                ? "Stops near your current location"
                : "Stops near central Hyderabad"
              : tab === "Saved"
                ? "Keep the places and routes you use most."
                : "Real timetables. More confident journeys."}
          </p>
          {tab === "Nearby" && (
            <button className="primary" onClick={locate}>
              <LocateFixed size={18} />
              Use current location
            </button>
          )}
          {loading ? (
            <div className="empty">Loading transport data…</div>
          ) : listItems.length ? (
            listItems.map((x) => row(x as Item))
          ) : (
            <div className="empty">
              {tab === "Saved"
                ? "Tap the heart on a route or stop to save it."
                : "No results in this area."}
            </div>
          )}
        </section>
      )}
      {selected && tab === "Map" && (
        <section className={"detail panel " + (expanded ? "expanded" : "")}>
          <div
            className="drag-handle"
            onPointerDown={(e) => {
              dragY.current = e.clientY;
              dragMoved.current = false;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerUp={(e) => {
              const delta = e.clientY - dragY.current;
              if (Math.abs(delta) > 20) {
                dragMoved.current = true;
                setExpanded(delta < 0);
              }
            }}
            onClick={() => {
              if (!dragMoved.current) setExpanded(!expanded);
            }}
            aria-label="Expand details"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter") setExpanded(!expanded);
            }}
          >
            <i />
          </div>
          <div className="section-top">
            <button
              aria-label="Back to map"
              onClick={() => {
                setSelected(null);
                setBus(null);
                setJourney(null);
              }}
            >
              <ArrowLeft />
            </button>
            <span className="eyebrow">
              {bus
                ? "VEHICLE DETAILS"
                : selected.kind === "stop"
                  ? "BUS STOP"
                  : "ROUTE DETAILS"}
            </span>
            <button aria-label="Save item" onClick={() => toggle(selected)}>
              <Heart
                fill={
                  saved.some((s) => s.id === selected.id) ? "#07866b" : "none"
                }
              />
            </button>
          </div>
          <h2>{selected.name}</h2>
          {bus && (
            <button
              className="text-button"
              onClick={() => setTab("Validation")}
            >
              <ClipboardCheck size={16} /> Record passenger observation
            </button>
          )}
          {bus ? (
            <>
              <div className="badges">
                <span style={{ color: COLORS[bus.freshness] }}>
                  {bus.freshness}
                </span>
                <span>{ageLabel(bus.age)}</span>
              </div>
              <div className="bus-stats">
                <div>
                  <small>Reported speed</small>
                  <b>
                    {bus.speed === null
                      ? "Unavailable"
                      : Math.round(bus.speed * 3.6) + " km/h"}
                  </b>
                </div>
                <div>
                  <small>Heading</small>
                  <b>
                    {bus.bearing === null ? "Unavailable" : bus.bearing + "°"}
                  </b>
                </div>
                <div>
                  <small>Static ID join</small>
                  <b>{bus.match ? "IDs match" : "Unavailable"}</b>
                </div>
              </div>
              <p className="muted">
                GPS observed{" "}
                {bus.timestamp ? observedAt(bus.timestamp) : "Unavailable"}
                <br />
                {bus.lat}, {bus.lon}
                <br />
                {bus.match?.route_short_name ||
                  bus.route_id ||
                  "Route unavailable"}{" "}
                ·{" "}
                {bus.match?.trip_headsign ||
                  bus.match?.route_long_name ||
                  "Service name unavailable"}
              </p>
            </>
          ) : (
            <div className="badges">
              <span>
                <Clock size={13} /> Scheduled service
              </span>
              <span>TGSRTC</span>
            </div>
          )}
          {bus && <details><summary>Advanced observation checks</summary><React.Suspense fallback={<p className="arrival-message" role="status">Loading…</p>}><VehicleInsights vehicleId={bus.id} /></React.Suspense></details>}
          {selected.kind === "stop" && <React.Suspense fallback={<p className="arrival-message" role="status">Loading…</p>}><ArrivalCards stopId={selected.id} /></React.Suspense>}
          {tripOptions.length > 0 && (
            <label className="trip-select">
              Choose a scheduled trip
              <select
                aria-label="Scheduled trip"
                onChange={async (e) => {
                  setJourney(
                    await api<Journey>(
                      "trips/" + encodeURIComponent(e.target.value),
                    ),
                  );
                }}
              >
                {tripOptions.map((t) => (
                  <option key={t.trip_id} value={t.trip_id}>
                    {t.trip_headsign || t.trip_id}
                  </option>
                ))}
              </select>
            </label>
          )}
          {loading ? (
            <div className="empty">Loading journey…</div>
          ) : (
            <>
              <h3>
                {departures.length || selected.kind === "stop"
                  ? "Next scheduled departures"
                  : bus
                    ? "Trip stops"
                    : "Stops along this journey"}
              </h3>
              {selected.kind === "stop" ? (
                departures.length ? (
                  departures.map((d, i) => (
                    <button
                      className="departure"
                      key={d.trip_id + i}
                      onClick={() =>
                        choose({
                          id: d.trip_id,
                          kind: "trip",
                          name: d.trip_headsign || d.trip_id,
                        })
                      }
                    >
                      <span className="route-number">
                        {d.route_short_name || "Bus"}
                      </span>
                      <span>
                        <b>{d.trip_headsign || d.route_id}</b>
                        <small>
                          {d.predicted_at
                            ? "Predicted " + clock(d.predicted_at)
                            : "Scheduled"}
                        </small>
                      </span>
                      <strong>
                        {new Date(d.scheduled_at).toLocaleTimeString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </strong>
                    </button>
                  ))
                ) : (
                  <p className="empty">No departures in the next two hours.</p>
                )
              ) : journey?.stops.length ? (
                journey.stops.map((s: Stop) => (
                  <button
                    className="stop-row"
                    key={s.stop_id + s.stop_sequence}
                    onClick={() =>
                      choose({
                        id: s.stop_id,
                        kind: "stop",
                        name: s.stop_name,
                        stop_lat: s.stop_lat,
                        stop_lon: s.stop_lon,
                      })
                    }
                  >
                    <span className="stop-dot" />
                    <span>
                      {s.stop_name}
                      <small>
                        {s.predicted_at
                          ? "Predicted " + clock(s.predicted_at)
                          : s.arrival_time
                            ? "Scheduled " + s.arrival_time
                            : "Time unavailable"}
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))
              ) : (
                <p className="empty">
                  Matched stops and arrival predictions are unavailable.
                </p>
              )}
            </>
          )}
        </section>
      )}
      {tab === "System" && (
        <section className="system panel">
          <div className="section-top">
            <div>
              <div className="eyebrow">DEVELOPER DIAGNOSTICS</div>
              <h2>Network pulse</h2>
            </div>
            <button
              onClick={() => setTab("Map")}
              aria-label="Close diagnostics"
            >
              <X />
            </button>
          </div>
          <button
            className="intelligence-link"
            onClick={() => setTab("Intelligence")}
          >
            <Activity size={16} />
            Route quality & ETA diagnostics
          </button>
          <p className="muted">
            Operating mode · {status?.mode || "Access required"}
          </p>
          <button className="text-button" onClick={setTheme}>
            {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}Switch
            to {theme === "light" ? "dark" : "light"} theme
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              sessionStorage.setItem(
                "transitgo.pilot",
                String(form.get("token")),
              );
              refresh();
            }}
          >
            <label>
              Private evaluation access
              <input
                name="token"
                type="password"
                placeholder="Enter pilot token"
                autoComplete="off"
              />
            </label>
            <button className="primary">
              Connect private pilot <Radio size={17} />
            </button>
          </form>
          <button className="text-button" onClick={()=>{sessionStorage.removeItem('transitgo.pilot');setVehicles([]);setLocalVehicles([]);setBus(null);setSelected(null);setJourney(null);refresh();}}>Disconnect private pilot</button>
          <div className="metrics">
            {Object.entries(status?.freshness || {}).map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v.toLocaleString()}</b>
              </div>
            ))}
            {[
              ["Vehicle records", status?.total],
              ["Static ID joins", status?.matched],
              ["Arrival predictions", status?.predictions],
              ["Latency (ms)", status?.latency_ms],
              ["API failures", status?.failures],
              ["Circuit breaker", status?.circuit_state],
              ["Successful refreshes", status?.successful_requests],
              ["Refresh attempts", status?.attempts],
              ["Next interval (s)", status?.retry_seconds],
            ].map(([k, v]) => (
              <div key={String(k)}>
                <small>{k}</small>
                <b>{v ?? "—"}</b>
              </div>
            ))}
          </div>
          <p className="muted">
            Retrieved ·{" "}
            {status?.retrieved_at
              ? observedAt(status.retrieved_at)
              : "Unavailable"}
            <br />
            Last success ·{" "}
            {status?.last_success
              ? observedAt(status.last_success)
              : "Unavailable"}
          </p>
          <small className="hash">
            Dataset SHA-256
            <br />
            {status?.dataset.sha256 || "Unavailable"}
          </small>
          {status?.error && <p className="error">{status.error}</p>}
          <button className="text-button" onClick={refresh}>
            <RefreshCw size={16} />
            Refresh diagnostics
          </button>
        </section>
      )}
      <div className="map-footer">
        <span>
          <Check size={13} /> Contains data provided by TGSRTC · reclaim.city
        </span>
        <small>
          TransitGo is independent and is not an official TGSRTC service.
        </small>
      </div>
      <nav className="mobile-nav">
        {[
          ["Planner", Route],
          ["Map", MapIcon],
          ["Routes", BusFront],
          ["Nearby", Navigation],
          ["Saved", Heart],
        ].map(([name, Icon]) => (
          <button
            key={name as string}
            className={tab === name ? "active" : ""}
            onClick={() => {
              setTab(name as string);
              setSelected(null);
            }}
          >
            <Icon size={21} />
            <span>{name as string}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

import "./premium.css";
