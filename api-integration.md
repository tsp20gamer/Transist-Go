# TransitGo API integration

**Version 0.1 · Hyderabad and Telangana · 25 November 2026**

The Reclaim endpoint paths and field mappings below were verified. TransitGo routes, freshness thresholds and architecture are proposed interfaces. The Mappls section is a partner onboarding path and requires an authorised project.

## 1. Upstream interfaces

Base URL is `https://maps.reclaim.city`. The public Reclaim calls below use HTTPS GET with no parameters or credentials.

| Path | Verified format | Use |
|---|---|---|
| `/gtfs/tgsrtc.zip` | ZIP, HTTP 200 | Matched schedules, shapes, stops and IDs for all statewide live feeds. |
| `/tgsrtc/rt/vehicle_positions.json` | GTFS-RT 2.0 JSON, HTTP 200 | Vehicle position snapshots, including last-known records. |
| `/tgsrtc/rt/trip_updates.json` | GTFS-RT 2.0 JSON, HTTP 200 | Model-predicted arrivals and reported delay against the supplied plan. |
| `/tgsrtc/rt/status.json` | Publisher-specific JSON, HTTP 200 | Latest position timestamp, file write time, totals and join counts. |
| `/tgsrtc/rt/vehicle_positions.pb`, `/tgsrtc/rt/trip_updates.pb` | Protobuf media type, HTTP 200 | Compact GTFS-RT alternatives. Decode as `FeedMessage` using official bindings and verify version/timestamp and field presence before switching. |

### Reproduce the checks

From the project directory, use the included Python tools. They use the standard library. The probe defaults to three rounds 25 seconds apart. It saves timestamp distributions, selected headers and representative historical observations when redirected to a file.

```sh
python3 tools/probe_realtime.py --rounds 3 --interval 25
python3 tools/analyze_gtfs.py data/tgsrtc.zip \
  --vehicles evidence/http/vehicle_positions.body \
  --updates evidence/http/trip_updates.body
```

If working from the portable findings bundle, download the archive and capture your own payloads first. For cross-feed audits, compare both `header.timestamp` values to status `feed_time` and retain a matching batch. The curl requests below fetch current data when launched. They do not reproduce the historic sample.

```sh
mkdir -p data evidence/http
curl --fail --silent --show-error --location --max-time 45 \
  https://maps.reclaim.city/gtfs/tgsrtc.zip -o data/tgsrtc.zip

base=https://maps.reclaim.city/tgsrtc/rt
for file in status vehicle_positions trip_updates
do
  curl --fail --silent --show-error --compressed --max-time 15 \
    --dump-header "evidence/http/$file.headers" \
    "$base/$file.json" -o "evidence/http/$file.body"
done
```

Reclaim prefers [GitHub copies](https://github.com/reclaimchennai/India_GTFS/tree/main/telangana) for bulk downloads. Use the [feed catalog](https://github.com/reclaimchennai/India_GTFS/blob/main/feeds.json) to validate expected checksums and provenance when importing a new release. [Reclaim API](https://api.reclaim.city/docs/#buses)

### Vehicle payload mapping

Paths are relative to each GTFS-RT `entity`. In JSON the field names are lower camel case. Official protobuf bindings expose snake case. Preserve property presence in protobuf so a default zero does not stand in for a missing speed or heading.

| Upstream field | TransitGo field | Rule |
|---|---|---|
| `id` and `vehicle.vehicle.id` | `source_entity_id`, `vehicle_id` | Keep both as strings. Key vehicles by (agency, source, vehicle ID); the feed’s matching values in this sample are an observation. |
| `vehicle.vehicle.label` / `licensePlate` | `vehicle_label`, `registration` | Optional display string and registration. Treat identifier disclosure as part of the data agreement. |
| `vehicle.position.latitude`, `longitude` | `lat`, `lon` | WGS84 decimal degrees. Validate finite ranges and use `[lon, lat]` for GeoJSON. |
| `vehicle.position.speed` | `speed_mps` | Convert to km/h with ×3.6 only for display. Preserve zero; map absent or invalid values to null. |
| `vehicle.position.bearing` | `bearing_deg` | Degrees clockwise from true north. Null when absent or outside the valid range. |
| `vehicle.timestamp` | `position_at` | Parse Unix seconds, which can arrive as strings. Serialize UTC ISO 8601 in TransitGo’s API. Calculate age against ingestion/serving time. |
| `vehicle.trip.tripId`, `routeId` | `trip_id`, `route_id` | Join string IDs against a pinned statewide GTFS release and keep unmatched records outside route-specific results. |
| `vehicle.trip.directionId` | `direction_id` | Absent in the observed samples. Join the static trip direction if populated and usable. Bearing has separate semantics. |
| `vehicle.trip.startDate` | `service_date` | Optional local GTFS date in `YYYYMMDD`. Keep unknown dates nullable and avoid assigning a run solely from midnight UTC. |
| `header.timestamp` and status `feed_time`, `written` | `feed_position_at`, `provider_written_at` | Feed-wide newest position and publication time. Save local `received_at` separately and retain the individual timestamp for rider UI. |

### TripUpdate mapping

Use `entity.tripUpdate.trip.tripId`, `startDate`, optional `startTime` and `entity.tripUpdate.vehicle.id` when available to scope a trip instance. Use `stopTimeUpdate[].stopSequence` together with `stopId` to handle loops and repeated stops. Read `arrival.time` as Unix seconds and `arrival.delay` as signed seconds. Treat each stop arrival as a prediction. Upstream ETA records may include past times and their timestamp may reflect the underlying fix, so validate both age and future arrival time independently.

Join to the same static dataset as VehiclePositions. Reclaim’s district `tgc-<serviceId>` maps to a collected trip, while official-city trip IDs may be derived from planned-time matching. Preserve assignment provenance. Use the static timetable independently for arrivals labelled **Scheduled**. Keep it distinct from **Predicted** arrivals in both API and UI. [Reclaim matching methodology](https://api.reclaim.city/docs/#buses) · [GTFS-RT reference](https://gtfs.org/documentation/realtime/reference/)

## 2. Ingestion and serving design

1. **Import static schedules.** Fetch on a scheduled daily check or explicit refresh, honouring cache headers and conditional requests where supported. Stage each immutable release by hash. Validate service periods, foreign keys, route shapes and time order. Keep times beyond 24:00 as service-day seconds. Activate the new version only after verifying representative real-time ID joins. Keep the previous version for rollback.
2. **Ingest centrally.** Use one worker per source deployment with a leader lease so replicas do not multiply upstream calls. Start at 25–30 seconds with jitter. The three feeds at a 25-second interval generate about 7.2 upstream requests/min across a single deployment. On `304`, retain the data and allow age to grow. On `429`, honour `Retry-After` and use bounded exponential backoff with jitter. Apply backoff for timeouts and 5xx. Treat recurring 403 as blocked and surface the issue to operators.
3. **Publish coherent snapshots.** Treat both RT feeds as `FULL_DATASET`. Parse and validate each complete response before atomically replacing that feed’s current set. Reject a malformed or regressing snapshot, retain the last good data and mark it by age. A valid empty snapshot clears the corresponding current set. Retain fetch, ETag, write and event timestamps. The files can publish at different instants. Compare header timestamps and status values before computing cross-feed metrics or pairing results. On a temporary mismatch, use each complete feed independently with its own timestamp, or retain the previous coherent pair if the consumer requires one.
4. **Scope and serve.** Store versioned GTFS in PostgreSQL/PostGIS and hot values in a component shared across app replicas, such as Redis. Publish only viewport and route results through TransitGo’s backend. Bound requests by viewport, result count and freshness. Use scheduled stop and route data for a configured Hyderabad service area. Keep all-bus map coverage and route-linked coverage separate in metrics and rider copy.
5. **Monitor and expire.** Track upstream response status, payload validity, header age, last publication, duplicate fixes, future timestamps, per-vehicle freshness, route/trip linkage, join misses, future ETA coverage and bandwidth. Retain only data needed for the product and for the agreed period. Recompute age at serving time even during an outage.

### Rider-facing freshness policy

These are pilot defaults, subject to measured behaviour and rights. GTFS recommends at most 90 seconds of age for vehicle positions and trip updates. [GTFS best practices](https://gtfs.org/documentation/realtime/realtime-best-practices/)

| Signal | Proposed TransitGo behavior |
|---|---|
| Valid fix aged 0–90 s and feed advancing | Display the position with its age. A zero speed remains eligible. |
| Fix aged 91–300 s | Exclude from the live view. An optional details view may show a visually distinct **Last seen** timestamp. |
| Fix over 300 s, missing timestamp or non-valid coordinates | Hide from rider maps. Keep aggregate quality counters. |
| Timestamp in the future | Quarantine large future offsets, start with >30 s, and log clock skew. Do not advertise a negative age as live. |
| Feed header fails to advance for more than 120 s | Mark source degraded, suppress live labels, and fall back to schedules as applicable. Show last update time. |
| Trip update age over 90 s, past arrival time or unresolved trip/stop | Omit the prediction from upcoming arrivals. Use a clearly labelled scheduled time where available. |

## 3. Proposed TransitGo public API

| Method and path | Parameters | Response |
|---|---|---|
| `GET /v1/vehicles` | Required viewport `bbox=west,south,east,north`, optional `route_id`, bounded `limit` | Fresh positions with source, publication time, age and nullable route/trip/speed/bearing. Add `as_of` and `realtime_status` to the envelope. |
| `GET /v1/stops/{stop_id}/arrivals` | Optional `route_id` and bounded time horizon | Scheduled times and separately labelled predictions when eligible, with local service date and UTC timestamps. |
| `GET /v1/routes/{route_id}` | Optional static dataset version | Public route labels, stops, direction where available, shape and attribution. |
| `GET /v1/feed-status` | Optional source ID | Public freshness and availability summary. Ingestion errors and metrics remain on internal endpoints. |

Keep consumer-facing cached responses short enough that age remains meaningful. Never publish credentials to the app. Maintain independent feature flags for display of live positions and predicted arrivals.

## 4. Operator and Mappls integration

**Preferred source:** Request a read-only operator GTFS-RT VehiclePositions and TripUpdates feed or a formal event stream. Ask TGSRTC for stable bus ID, device fix time, latitude, longitude, speed units, bearing reference, validity, trip/run assignment, route metadata and ETA coverage. Ask for static schedule versioning and IDs that join to the same runs. Request initial Hyderabad geography and fleet coverage before a statewide rollout. Use the official [TGSRTC contact page](https://www.tgsrtc.telangana.gov.in/contact-us).

**Authorised Mappls route:** Ask TGSRTC to designate TransitGo as an authorised consumer. Ask Mappls to issue credentials for a TransitGo-owned project and map the agreed device groups, APIs and limits. Use server-side client credentials to obtain a Bearer token via the endpoint specified for that project. The InTouch repo links to the [legacy Mappls token docs](https://github.com/mappls-api/mappls-rest-apis/tree/auth-legacy/mappls-token-generation-api). Confirm the correct authentication generation for the contracted tenant. Repository docs describe a 24-hour token lifetime. Use returned expiry metadata, refresh before expiry and store credentials in the project’s secret manager. The documented `GET /iot/api/devices/info` endpoint is a device inventory check. Confirm the project’s contracted live telemetry endpoint and schema for location polling. Mappls also documents an admin-configured Live Data Webhook for assigned devices with the external-send feature enabled. Request delivery authentication, source validation, replay protection, ordering and event retry rules for push. [Mappls InTouch onboarding](https://github.com/mappls-api/mappls-intouch-rest-apis#prerequisites-for-using-intouch-apis) · [Device inventory reference](https://api.mappls.ai/api-reference/intouch-get-devices-info-gets-the-basic-info-of-devices) · [Webhook documentation](https://github.com/mappls-api/mappls-intouch-rest-apis/blob/main/webhook-guide.md#2-live-data-webhook)

Confirm ownership and rights for rider-facing display, commercial use, public API redistribution, model-derived ETAs, attribution, device identifiers, cache lifetimes, historical retention, uptime, quotas, fees, support and termination. Ask for a sample payload or authorised test fleet and a notice period for breaking changes. Use only TransitGo-issued credentials and explicit fleet entitlements. Support address is `apisupport@mappls.com`.

## 5. Test and acceptance checklist

| Test case | Expected result |
|---|---|
| Valid new fix and older duplicate for the same vehicle | Display the newest fix, preserve its true event timestamp and count the dropped duplicate. |
| New feed header with a 30-minute-old vehicle fix | Hide that vehicle from the live map. |
| Reported zero speed, missing speed and missing route | Preserve zero, expose null speed when missing, and exclude unmatched vehicles from route-specific lists. |
| Static direction missing or ambiguous | Display heading from bearing when available. Leave scheduled direction unset or use verified route headsign semantics. |
| Age threshold, future fix, past predicted arrival | Apply the respective filter on each field. Scheduled times remain available. |
| Process restart, bad JSON, 429, 503, snapshot race or static release mismatch | Retain atomic snapshots and honour backoff. Surface degradation and schedules. Require explicit recovery signals before marking upstream healthy. |
| Service-day time like `25:15:00` and repeated stops | Resolve in the trip’s local service day and join repeated stop calls by stop sequence. |
| Eligible telemetry and linked trip in agreed test geography | Position, route, stop label, timestamp and provenance agree with the authorised source. |

All findings and sample evidence are indexed in [evidence/README.md](evidence/README.md).
