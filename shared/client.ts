/** Shared by the web UI and a future Expo app. No browser storage or map imports. */
import type {
  ArrivalsResponse,
  Capabilities,
  IntelligenceStatus,
  VehiclesResponse,
  VehicleResponse,
  StopsResponse,
  RoutesResponse,
  JourneyResponse,
  SourceStatus,
  AppConfig,
  SearchResponse,
  DeparturesResponse,
  RouteGeometryResponse,
  StopDetailResponse,
  TripResponse,
  RouteTripsResponse,
} from "./contracts";
export class TransitGoApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
    public requestId?: string,
    public retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "TransitGoApiError";
  }
}
export class TransitGoClient {
  constructor(
    private baseUrl: string,
    private pilotToken: string | null = null,
    private transport: typeof fetch = fetch,
    private timeoutMs = 20000,
  ) {}
  async request<T>(path: string, signal?: AbortSignal): Promise<T> {
    if (path.startsWith("/") || path.includes("..") || /^(https?:)/i.test(path))
      throw new Error("Use a relative TransitGo API path.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const cancel = () => controller.abort();
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) controller.abort();
    try {
      const transport = this.transport;
      const r = await transport(this.baseUrl.replace(/\/$/, "") + "/" + path, {
        headers: this.pilotToken ? { "X-Pilot-Token": this.pilotToken } : {},
        signal: controller.signal,
      });
      if (!r.ok) {
        const payload = await r.json().catch(() => null);
        const e =
          payload && typeof payload === "object" && !Array.isArray(payload)
            ? payload
            : {};
        throw new TransitGoApiError(
          e.error?.message ||
            (typeof e.detail === "string"
              ? e.detail
              : "Transport data unavailable. Please retry."),
          r.status,
          e.error?.code || "request_failed",
          e.error?.request_id,
          Number(r.headers?.get("Retry-After")) || undefined,
        );
      }
      let body;
      try {
        body = await r.json();
      } catch (error) {
        if (controller.signal.aborted) throw error;
        throw new TransitGoApiError(
          "Invalid transport response (invalid JSON).",
          0,
          "invalid_response",
        );
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new TransitGoApiError(
          "Invalid transport response.",
          0,
          "invalid_response",
        );
      if (body.api_version !== "1")
        throw new TransitGoApiError(
          "Unsupported TransitGo API version.",
          0,
          "incompatible_api",
        );
      return body;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }
  capabilities(signal?: AbortSignal) {
    return this.request<Capabilities>("capabilities", signal);
  }
  status(signal?: AbortSignal) {
    return this.request<IntelligenceStatus>("intelligence/status", signal);
  }
  sources(signal?: AbortSignal) {
    return this.request<SourceStatus>("sources/status", signal);
  }
  stops(q: string, signal?: AbortSignal) {
    return this.request<StopsResponse>(
      "stops?q=" + encodeURIComponent(q),
      signal,
    );
  }
  routes(q = "", cursor = 0, signal?: AbortSignal) {
    return this.request<RoutesResponse>(
      "routes?" + new URLSearchParams({ q, cursor: String(cursor) }),
      signal,
    );
  }
  vehicles(cursor = 0, signal?: AbortSignal) {
    return this.request<VehiclesResponse>("vehicles?cursor=" + cursor, signal);
  }
  vehicle(id: string, signal?: AbortSignal) {
    return this.request<VehicleResponse>(
      "vehicles/" + encodeURIComponent(id),
      signal,
    );
  }
  arrivals(stopId: string, signal?: AbortSignal) {
    return this.request<ArrivalsResponse>(
      "stops/" + encodeURIComponent(stopId) + "/arrivals",
      signal,
    );
  }
  journeys(params: Record<string, string>, signal?: AbortSignal) {
    return this.request<JourneyResponse>(
      "journeys?" + new URLSearchParams(params),
      signal,
    );
  }
  configuration(signal?: AbortSignal) {
    return this.request<AppConfig>("config", signal);
  }
  search(q: string, kind = "all", cursor = 0, signal?: AbortSignal) {
    return this.request<SearchResponse>(
      "search?" + new URLSearchParams({ q, kind, cursor: String(cursor) }),
      signal,
    );
  }
  stop(id: string, signal?: AbortSignal) {
    return this.request<StopDetailResponse>(
      "stops/" + encodeURIComponent(id),
      signal,
    );
  }
  nearby(lat: number, lon: number, signal?: AbortSignal) {
    return this.request<StopsResponse>(
      "stops/nearby?" +
        new URLSearchParams({ lat: lat.toFixed(3), lon: lon.toFixed(3) }),
      signal,
    );
  }
  departures(id: string, when?: string, signal?: AbortSignal) {
    return this.request<DeparturesResponse>(
      "stops/" +
        encodeURIComponent(id) +
        "/departures" +
        (when ? "?" + new URLSearchParams({ when }) : ""),
      signal,
    );
  }
  route(id: string, signal?: AbortSignal) {
    return this.request<Record<string, unknown>>(
      "routes/" + encodeURIComponent(id),
      signal,
    );
  }
  geometry(
    routeId: string,
    tripId: string,
    from: number,
    to: number,
    signal?: AbortSignal,
  ) {
    return this.request<RouteGeometryResponse>(
      "routes/" +
        encodeURIComponent(routeId) +
        "/geometry?" +
        new URLSearchParams({
          trip_id: tripId,
          from_sequence: String(from),
          to_sequence: String(to),
        }),
      signal,
    );
  }
  positions(params: Record<string, string>, signal?: AbortSignal) {
    return this.request<VehiclesResponse>(
      "vehicles?" + new URLSearchParams(params),
      signal,
    );
  }

  routeInfo(id: string, signal?: AbortSignal) {
    return this.request<Record<string, unknown>>(
      "routes/" + encodeURIComponent(id) + "?include_trips=false",
      signal,
    );
  }
  routeTrips(id: string, cursor = 0, signal?: AbortSignal) {
    return this.request<RouteTripsResponse>(
      "routes/" +
        encodeURIComponent(id) +
        "/trips?" +
        new URLSearchParams({ cursor: String(cursor), limit: "30" }),
      signal,
    );
  }

  trip(id: string, cursor = 0, signal?: AbortSignal) {
    return this.request<TripResponse>(
      "trips/" +
        encodeURIComponent(id) +
        "?" +
        new URLSearchParams({ cursor: String(cursor), limit: "200" }),
      signal,
    );
  }

  viewportStops(bbox: string, signal?: AbortSignal) {
    return this.request<StopsResponse>(
      "stops?" + new URLSearchParams({ bbox, limit: "200" }),
      signal,
    );
  }
}
