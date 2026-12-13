# TransitGo technical feasibility report

**Hyderabad and Telangana · 25 November 2026 · All times IST unless marked UTC**

## Decision

Build a schedule-first Hyderabad MVP. Reclaim provides enough public data to validate a live map internally, with strict age filtering and a schedule fallback. For public live tracking, secure written permission for rider-facing display and confirm operating terms with Reclaim and TGSRTC, or procure an authorised feed directly through TGSRTC and its appointed tracking provider.

On a matched snapshot at 22:11:53, **1,930 of 9,014 vehicle records (21.4%) were at most 90 seconds old. Only 133 records (1.5% of the statewide snapshot) had both a recent position and a linked trip.** These are late-evening snapshot results. They cannot establish the percentage of active buses tracked, Hyderabad-only coverage, or peak-hour performance.

## 1. Resource accessibility

Unauthenticated HTTPS GETs returned the following during the run at 22:11:45–22:11:59. A browser also opened the map and documentation and downloaded the statewide archive.

| Resource | Observed result |
|---|---|
| [TGSRTC map](https://maps.reclaim.city/tgsrtc/) | HTTP 200 HTML. Browser exposed the map shell, search, layers and language controls. It remained at “Loading the TGSRTC network…” during inspection, so rendered markers were unverified. |
| [Reclaim TGSRTC GitHub](https://github.com/reclaimchennai/tgsrtc) | HTTP 200. Read the source, matching logic, data licence and repository documentation. Downloaded its combined static ZIP. |
| [India_GTFS on GitHub](https://github.com/reclaimchennai/India_GTFS) | HTTP 200. Read its Telangana feed inventory and downloaded the JSON catalog. |
| [Reclaim API documentation](https://api.reclaim.city/docs/) | HTTP 200 HTML. Read the GTFS and fair-use sections. |
| [Vehicle positions JSON](https://maps.reclaim.city/tgsrtc/rt/vehicle_positions.json) | HTTP 200 application/json. Parsed complete feeds and compared repeat observations. |
| [Trip updates JSON](https://maps.reclaim.city/tgsrtc/rt/trip_updates.json) | HTTP 200 application/json. Parsed complete feeds and joined stop predictions to static GTFS. |
| [Status JSON](https://maps.reclaim.city/tgsrtc/rt/status.json) | HTTP 200 application/json. Parsed feed time, write time and match counts. |
| [Statewide GTFS ZIP](https://maps.reclaim.city/gtfs/tgsrtc.zip) | HTTP 200 application/zip. Downloaded, hashed and audited the CSV tables. |
| [Mappls InTouch GitHub](https://github.com/mappls-api/mappls-intouch-rest-apis) | HTTP 200 for public docs. Vendor telemetry endpoints require project entitlement. No authenticated fleet request was made. |
| [VehiclePositions protobuf](https://maps.reclaim.city/tgsrtc/rt/vehicle_positions.pb) and [TripUpdates protobuf](https://maps.reclaim.city/tgsrtc/rt/trip_updates.pb) | Both HTTP 200 application/x-protobuf. The field and timing findings in this report come from decoded JSON. |

An initial shell status request returned 503 and the web indexer reported some access errors. A subsequent shell request and repeat browser and shell requests succeeded. These are observations from this run, and availability from another network or at a later time may differ.

## 2. Real-time values and freshness

All 9,014 vehicles in the matched snapshot carried valid coordinate pairs, timestamp, ID, label, licence plate, bearing and speed. The feed supplied both a route ID and trip ID for 661 vehicles (7.33%). No vehicle or trip update supplied a real-time `directionId`. Bearing is a compass heading in degrees clockwise from true north. Scheduled direction is a separate GTFS `trips.direction_id` field. Speed is in m/s and 0 is a reported value. The generator converts its source speed from km/h by dividing by 3.6. Of the 9,014 records, 6,466 reported 0 m/s. [Generator](https://github.com/reclaimchennai/tgsrtc/blob/main/tools/gtfs_rt.py) · [GTFS-RT reference](https://gtfs.org/documentation/realtime/reference/)

Selected real observations from 25 November 2026. The coordinates are historical evidence.

| Vehicle label / ID | Latitude, longitude | Speed | Bearing | Route ID | Source position time |
|---|---|---:|---:|---|---|
| TS04Z0242 / 1143961 | 16.21794, 78.22780 | 0 m/s | 185° | `tgc-h031-express` | 22:11:16, 37 s old at capture |
| TS08Z0291 / 1069637 | 17.37925, 78.48272 | 1.6666666 m/s | 195° | `tgc-1554-super-luxury` | 22:03:18, first browser snapshot |
| TS08Z0291 / 1069637 | 17.37499, 78.48185 | 0 m/s | 18° | `tgc-1554-super-luxury` | 22:08:08, later snapshots |
| TG36Z0025 / 1069642 | 17.99661, 79.38813 | 0 m/s | 358.9° | Absent | 20:20:08, unchanged across repeat observations and about 112 min old at 22:11:53 |

### One matched snapshot

| Age at vehicle JSON receipt | Records | Share |
|---|---:|---:|
| 0–90 s | 1,930 | 21.4% |
| 91–300 s | 2,726 | 30.2% |
| 301–1,800 s | 2,454 | 27.2% |
| Over 1,800 s | 1,904 | 21.1% |

Vehicle age ranged from **16 seconds to 3 hours and 4 seconds**, with median 274 s and p95 7,106 s. At the same time the feed header timestamp was 22:11:37 and the file was written at 22:11:48. A recent file or header can contain old individual locations. The 138 TripUpdates carried 816 predicted stop arrivals and delays, with 709 arrivals still ahead and 107 already past at TripUpdates receipt. A listed arrival for `tgc-1316140`, stop `tgc-808551`, sequence 29, was epoch `1795624904` with delay `7866` seconds. Reclaim describes these as model predictions. They do not establish actual stop arrivals.

### Repeat sampling

Four parallel GET rounds about 25 seconds apart at 22:13:35–22:14:51 matched across all three feeds by header timestamp. Header advances between samples were 20, 31 and 30 seconds. The observed gap from newest reported position to publication was 7–13 seconds. Over the four rounds 1,575–1,997 positions were at most 90 s old, 108–132 of those also had a trip, and median position age was 277–287 seconds. Earlier browser reads also observed that an individual vehicle position could stay unchanged while feed timestamps advanced. The narrow sampling window establishes that the feed updated during the test, while per-vehicle collection cadence and all-day coverage remain unmeasured.

Reclaim documents approximately one-minute source updates for moving TGSRTC buses, regeneration within about 15 seconds of source change, and retention of the last good file when source updates stop. The HTTP responses confirmed a 10-second cache and open CORS. Polling every 15–30 seconds is documented fair use. [Reclaim API](https://api.reclaim.city/docs/#buses) · [GTFS-RT best practices](https://gtfs.org/documentation/realtime/realtime-best-practices/)

### What the markers represent

The public GTFS-RT generator passes through upstream coordinates, heading and the reported position timestamp without interpolation. The underlying collection pipeline is not published in the TGSRTC repo, so direct comparison against device fixes, upstream filtering or coordinate accuracy was unavailable. Classify young points as **recent reported positions**, old points as **last known**, and the stop times from TripUpdates as **predicted arrivals**. Reclaim’s route/trip attachment is derived. It uses collected district service IDs and matches city trips using nearby planned timetable times. A vehicle without trip metadata cannot reliably be assigned to a route from map geometry alone. [TGSRTC project](https://github.com/reclaimchennai/tgsrtc) · [Generator](https://github.com/reclaimchennai/tgsrtc/blob/main/tools/gtfs_rt.py)

### Website display behavior

The map is a MapLibre frontend that combines a static route and stop network with Reclaim’s own feeds for position, route assignment and arrivals. Its published JavaScript schedules position fetches every 20 seconds on typical desktop connections and 40 seconds on mobile or data-saving connections. The app schedules route-link and ETA fetches approximately every 120 and 90 seconds, respectively, on the live loop. These are frontend intervals. The underlying source changes on its own cadence.

The map renderer can snap positions to a road and animate between fixes. It also treats feeds with a vehicle silent for 45 minutes as off duty, except while that vehicle’s card is open. The off-duty layer can place a grey marker near a known depot, or retain a last-seen point when it lacks a depot. These are display choices inferred directly from the published client code. TransitGo should use the documented GTFS-RT endpoints and identify any rendered smoothing or inference separately from the reported position. [TGSRTC map source](https://maps.reclaim.city/tgsrtc/app.js?v=34) · [Shared map renderer](https://maps.reclaim.city/assets/busmap/rtc.js?v=47)

## 3. Static GTFS audit

| Downloaded ZIP | Bytes | Routes | Stops | Trips | Stop-time rows | Trips with resolved shapes | Shape IDs / points |
|---|---:|---:|---:|---:|---:|---:|---:|
| [India_GTFS statewide mirror](https://maps.reclaim.city/gtfs/tgsrtc.zip) | 25,841,270 | 7,881 | 14,811 | 56,977 | 1,373,631 | 56,975 | 6,589 / 1,534,112 |
| [India_GTFS Hyderabad city mirror](https://maps.reclaim.city/gtfs/hyderabad.zip) | 12,026,431 | 1,031 | 5,028 | 44,892 | 1,132,807 | 16,691 | 981 / 188,338 |
| [Reclaim TGSRTC upstream ZIP](https://github.com/reclaimchennai/tgsrtc/raw/main/data/tgsrtc-gtfs.zip) | 59,475,491 | 7,881 | 14,811 | 56,977 | 1,373,631 | 56,975 | 9,122 / 5,568,409 |

Both mirror hashes matched the public catalog and the independently fetched GitHub raw archives. Each ZIP had the eight root files `agency.txt`, `calendar.txt`, `feed_info.txt`, `routes.txt`, `shapes.txt`, `stop_times.txt`, `stops.txt` and `trips.txt`. No archive supplied calendar exceptions, frequencies or fare tables. Agency time zone is `Asia/Kolkata`. The audit found no missing route/service references in trips, or missing stop/trip references in stop times, for the three archives. This was a targeted audit, and full standards validation is a separate step.

- **Statewide:** 3,748 `tgc-` routes, 4,992 collected `tgc-` trips and 9,634 `tgc-` stops. The publisher’s base calendar runs 1 Sep 2026–1 Sep 2031. The collected services use a separate every-day calendar, 1 Nov 2026–31 Oct 2027. An active calendar does not establish service will actually run. The statewide mirror retains around 28% of upstream shape points. The audit found 22 backward transitions in the upstream stop-time table and zero in the cleaned mirror using the same sequential check. The cleaned feed has 3,887 stop-time rows with a time at or past 24:00, which GTFS permits for a service day.
- **Hyderabad city:** The catalog traces this feed to the February 2026 official city timetable via OpenCity. The catalog publisher added road-snapped shapes for some trips. Its calendar runs 1 Feb 2026–1 Feb 2031. Only 37.2% of trips have resolved shapes. It lacks a declared live pairing. The upstream February OpenCity ZIP returned 403 in the direct check. Transitland lists an archived version. The TGSRTC official static-data page links to a form that emails the download, and no form was submitted. Neither an original February nor an original September government-issued ZIP was independently audited. [Telangana catalog](https://github.com/reclaimchennai/India_GTFS/tree/main/telangana) · [Transitland archive](https://www.transit.land/data/feeds/f-tgsrtc~hyderabad/versions/4c4b332dd8a42c9727233733d839e0c14dc58a3c) · [TGSRTC Open Data](https://www.tgsrtc.telangana.gov.in/open-data)
- **Verified live joins:** In the 22:11 matched snapshot, both statewide ZIPs resolved all 661 advertised route/trip pairs, all 138 TripUpdate route/trip pairs, and all 816 `(trip_id, stop_sequence, stop_id)` tuples. Only 108 of the 661 trips supplied a static direction, all coded 0. In the Hyderabad-only alternative zero of the 661 route IDs resolved. Although 83 trip IDs matched by string, those coincidences cannot establish route equivalence. Use the anchored statewide dataset and apply a Hyderabad coverage filter in TransitGo.

## 4. Rights, limits and official integration

| Asset | Verified terms or evidence | Production implication |
|---|---|---|
| Official TGSRTC static GTFS | Agency terms explicitly permit commercial and non-commercial use of the agency-published dataset, including adaptation and redistribution subject to the terms. They require attribution (“Contains data provided by TGSRTC”), prohibit suggesting endorsement or misleading modification, and disclaim update guarantees. [Agency terms](https://www.tgsrtc.telangana.gov.in/open-data) | Identify the exact official release subject to those terms and archive its provenance and attribution. |
| Reclaim combined static data | TGSRTC repo declares ODbL 1.0 and requests credit for Reclaim and original sources. The India_GTFS catalog has a null licence field for both Telangana entries. ODbL permits commercial database use subject to attribution and applicable share-alike and access obligations. [TGSRTC repo](https://github.com/reclaimchennai/tgsrtc#licence) · [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) | Clarify how the ODbL declaration applies to the packaged statewide and city archives and their source layers. Preserve provenance and check obligations before publishing an adapted database. Static agency rights and rights in additions need separate review. |
| Reclaim live JSON/PB and status | No authentication needed. Public docs specify cache and polling guidance, ask sustained-volume users to get in touch and publish no numeric GTFS-RT quota or service-level commitment. The 120 rpm figure is for other lookup endpoints. No explicit rider-facing commercial redistribution grant for the live position and ETA endpoints was verified. [API](https://api.reclaim.city/docs/) | Ask about display, caching, derived ETAs, retention, redistribution, attribution and load. Use one shared server-side poller. Treat continuity and scope as open commercial questions. |
| Mappls InTouch | Public documentation repository is Apache-2.0. Hosted APIs require project-specific credentials, enabled endpoints and assigned devices/assets. Some endpoints have default hit limits, with precise project limits handled by support. The generic API terms describe a limited service licence. [InTouch docs](https://github.com/mappls-api/mappls-intouch-rest-apis) · [Mappls terms](https://about.mappls.com/api/terms-%26-conditions) | A Mappls developer project alone does not authorise access to TGSRTC devices or rights to publish fleet data. Secure the fleet assignment and rider-facing rights in the agreement. |

**Provider identification.** TGSRTC's official website identifies Gamyam as its passenger tracking app. The Hyderabad Mail reported on 27 October 2026 that a TGSRTC RTI reply and letters of award identify **C. E. Info Systems Ltd. (MapmyIndia/Mappls)** as the contractor for Gamyam and the Vehicle Tracking and Passenger Information System. This is credible evidence of the tracking-system contractor. The underlying contract, each hardware vendor, current live fleet coverage and the exact production API supplying Reclaim were not independently verified. [TGSRTC](https://tgsrtc.telangana.gov.in/organization.php) · [RTI-based reporting](https://hyderabadmail.com/tgsrtc-gamyam-app-live-tracking-complaints-rti/)

**Direct options.** Request an operator-owned GTFS-RT feed or push stream from TGSRTC first. If the agency authorises Mappls, request a TransitGo-owned InTouch project with a read-only assigned fleet scope or the admin-configured Live Data Webhook with the external-send device feature. Confirm the current interface, coverage and data rights with both parties. Device telemetry alone may lack run assignments and stop ETAs. No public, credential-free official TGSRTC live API was verified. [TGSRTC contact](https://www.tgsrtc.telangana.gov.in/contact-us) · [Mappls webhook guide](https://github.com/mappls-api/mappls-intouch-rest-apis/blob/main/webhook-guide.md)

## 5. Release plan and verification

| Milestone | Acceptance evidence |
|---|---|
| Schedule-first Hyderabad | Approved schedule source and attribution, validated imports and local service-day handling, real route/stop search, static schedule fallback. |
| Internal live trial | Repeated samples over peak, off-peak, late night and weekends. Measure unique fresh buses and route match rates by route, district and time band. Use an operator active-bus roster for a meaningful coverage denominator if available. Show timestamp age per point and separate predicted arrivals from scheduled times. |
| Public live release | Written source permissions and operating terms, approved data source, monitoring and fallback drill, evidence of useful coverage and prediction accuracy on the initial Hyderabad routes. Set measurable targets after the trial and operator consultation. |

See [API integration documentation](api-integration.md) for ingest rules, licensing approval details, example requests and QA. [Evidence index](evidence/README.md) describes the captured results and the input archives.
