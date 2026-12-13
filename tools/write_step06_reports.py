#!/usr/bin/env python3
"""Reconcile actual Step 06 evidence into handoff reports; no fabricated field accuracy."""
import json,gzip,platform
from pathlib import Path
root=Path(__file__).resolve().parents[1];e=root/'evidence/step06';load=lambda p:json.loads((e/p).read_text())
b=load('before/routing-benchmark.json');a=load('after/routing-benchmark.json');sql=load('static-benchmark.json');runtime=load('runtime-benchmark.json');live=load('live/gps-quality-followup.json')[-1];fresh=live['freshness'];obs=live['processing'];browser=load('browser-loading-warm.json')
assets=[{'file':p.name,'raw_bytes':p.stat().st_size,'gzip_bytes':len(gzip.compress(p.read_bytes()))} for p in sorted((root/'frontend/dist/assets').glob('*.js'))];main=next(x for x in assets if x['file'].startswith('index-'));vector=next(x for x in assets if x['file'].startswith('maplibre-gl-'));(e/'bundle-sizes.json').write_text(json.dumps({'scope':'Build bytes; gzip estimates, not actual network transfer.','assets':assets},indent=2))
security='''# Step 06 security and privacy audit

Scope: existing backend, provider/experimental modules, legacy and v1 APIs, SQLite lifecycle, shared SDK/contracts, website storage/map/offline paths, configuration and dependency manifests. This is source review plus automated and rendered checks, not an independent penetration test or a guarantee of security.

| Area | Implemented / verified result |
|---|---|
| Private API boundary | Constant-time byte comparison of the pilot token; legacy/v1 live positions, detail, arrivals, diagnostics and journey overlays require it in private mode. Public mode has no provider; inconsistent retained provider state fails closed. Tests verify 401/503 and no-store. |
| Public outputs | Actual browser v1 positions return an empty list. Public arrivals/journeys retain schedules without live fixes/predictions. Capabilities contain no GPS. No raw feed is served as a static file. |
| Input/SQL | Bound query/path size, typed numeric/bbox/category/page limits and parameterized SQL. Dynamic SQL only uses internal GTFS weekday/table definitions or fixed search clauses. Wildcard stop/v1 search escapes literal text. Invalid inputs return safe 422, not echoed values. |
| XSS/headers | React text rendering and numeric/allowlisted marker attributes; MapLibre upgraded past the reported sanitizer advisory. CSP restricts scripts to self, workers to self/blob and frames to same origin; no object embedding. Styles allow inline rules required by map positioning. HTTPS connections/images remain allowed for configurable tiles; narrow to approved hosts before production. |
| Rate/concurrency | Bounded single-process request/routing budgets, TTL windows, two admitted routing requests, safe 429/503 with retry hints. Spoofed forwarded headers cannot bypass admission. This is not distributed edge protection. |
| Cache/privacy | Live/token/nearby/error/arrival/journey responses no-store; explicit static responses max-age 60. Shell service worker whitelists assets and normalizes root navigation keys, never caches APIs/tiles. Static schedule caches additionally strip nested live/prediction fields on read/write; saved itineraries strip predictions. |
| Database | Request-owned connections close on context exit, allow FastAPI thread handoff and use bounded busy timeout/statement cache. Production template switches to read-only after static setup. Existing 36-request concurrency regression passes. |
| Credentials/logs | No pilot credential in source/ZIP; only blank template and explicitly synthetic test tokens. SDK uses optional headers, never URLs. Added disconnect clears pilot/session live state. Default raw Uvicorn access logging is disabled; opt-in structured logs omit query/IP/auth/GPS. Targeted key-pattern scan found no matches. |
| CORS/CSRF | No wildcard CORS; same-origin deployment template. Read-only APIs have no mutation/account surface. Native fetch does not require browser CORS. Cross-origin browser integration needs explicit allowlist work, not disabling auth. |
| Location | One-shot permission-driven browser location, rounded nearby parameters, no passenger history/analytics. Third-party tiles disclose viewed map areas under their policy; no claim of total network anonymity. |
| Dependency audit | npm audit: zero known advisories after MapLibre 6.19.0 and Vitest 5.1.2 updates. pip-audit of the actual pinned 18-package runtime closure: zero known advisories. Resolved-latest requirements audit is separately labelled; it is not substituted for installed versions. |

No LLM, chatbot, Metro, notifications, account service, queue, Redis or background location was introduced. Persistent GPS collection remains off and requires an explicit approved field/retention record; capability reporting now reflects an actually enabled history store, not an enable flag alone. The deployment template rejects private mode.

Limitations: shared pilot token is for private evaluation, not public-user authentication. Session storage is JavaScript-readable; XSS defenses and private ingress remain essential. Behind a proxy the per-peer bucket may be shared, so verified-client edge limits must be configured before scale. CSP currently allows HTTPS map hosts; pin the chosen provider origins at deployment. No external penetration test, deployed TLS validation, malicious-site campaign, load endurance test or Android security test was performed. Runtime lock versions are pinned but not wheel-hash locked; add a platform-specific hashed supply-chain lock for production. Two test-library deprecation warnings remain, plus the deferred vector bundle-size warning.

Evidence: `tests/test_hardening.py`, retained suites, npm/python audit JSON, `source-security-checks.json`, actual browser captures and SDK tests. Never interpret zero known advisories as absence of all vulnerabilities.
'''
(root/'docs/security-audit-step06.md').write_text(security)
perf=f'''# Step 06 performance evidence

Environment: {runtime['platform']}; Python {runtime['python']}, SQLite {runtime['sqlite']}, NumPy 2.3.5, Node 24.22.3. {runtime['cpu_count']} reported/available CPUs in a shared container, no pinned core or controlled network/device throttle. Pinned GTFS hash {a['dataset']}. OS cache is warm; these are environment observations, not guaranteed production percentiles or a budget-Android benchmark.

## Same-session routing comparison

Both runs use the same 28-query audit and validate 62 actual-GTFS itineraries, including reverse, transfers, overnight and no-calendar service. Before was taken before Step 06 edits; after uses the same source and removes the redundant Boolean-index matrix copy. All route correctness fixtures remain.

| Metric | Step 05 historical | Step 06 before | Step 06 after |
|---|---:|---:|---:|
| Peak process RSS MiB | 286.2 | {b['process_peak_rss_mib']} | {a['process_peak_rss_mib']} |
| Median uncached ms | 439.04 | {b['uncached_median_ms']} | {a['uncached_median_ms']} |
| P95 uncached ms | 696.62 | {b['uncached_p95_ms']} | {a['uncached_p95_ms']} |
| First uncached, excluding initialization ms | 947.19 | {b['cold_first_query_ms']} | {a['cold_first_query_ms']} |
| Cached repeat ms | 0.06 | {b['cached_repeat_ms']} | {a['cached_repeat_ms']} |

The current comparison reduces peak RSS by {b['process_peak_rss_mib']-a['process_peak_rss_mib']:.1f} MiB. Median is slightly better, but P95 and first-query latency are slightly worse; there is no blanket speedup or statistically established production claim. The Step 05 historical run is context, not a controlled hardware comparison. Routing retains the bounded static LRU and reuses the current timetable window; live overlays never enter that static cache.

## Paired SQL and static API results

Twelve same-process repeats: maximum departure scan median {sql['results']['max_full_scan']['median_ms']} ms versus metadata lookup {sql['results']['max_metadata']['median_ms']} ms; nearby scan {sql['results']['nearby_without_index']['median_ms']} ms versus numeric index {sql['results']['nearby_index']['median_ms']} ms, returning the same {sql['results']['nearby_index']['rows']} rows. Metadata is refreshed on import/setup. Existing unoptimized databases fall back safely to the original scan. The query plan is saved separately.

Fresh-process app import measured {runtime['import_ms']} ms. Static-only runtime ASGI benchmark peaked at {runtime['peak_rss_mib']} MiB, excluding a loaded routing window or private geometry/GPS processing. Ten in-process requests per endpoint include middleware/serialization/test transport: status median {runtime['results']['/api/status']['median_ms']} ms, nearby {runtime['results']['/api/v1/stops/nearby']['median_ms']} ms, departures {runtime['results']['/api/v1/stops/NUmq3A4e/departures']['median_ms']} ms. These are not Internet latency or a load SLA. Routes(50) body was {runtime['results']['/api/v1/routes']['response_bytes_decoded']} decoded bytes with gzip; nearby is bounded to 40 stops and vehicles to 1,000/page with bbox.

Geometry stays lazy in schedule-only mode, with existing mmap/R-tree bounds unchanged. Static indexing and backend tests preserve its Step 05 safeguards. No new geometry accuracy or GPU performance claim is made.

## Website assets versus actual browser loading

Final main JS: {main['raw_bytes']:,} raw bytes / {main['gzip_bytes']:,} estimated gzip bytes, versus Step 05 approximately 315,360 / 96,310. Local, validation, settings, arrival cards and advanced modules are deferred. There are still seven direct web runtime dependencies; no extra UI framework was added. Security-fixed MapLibre is {vector['raw_bytes']:,} bytes / {vector['gzip_bytes']:,} estimated gzip, deferred after the WebGL probe. The vector chunk grew; security takes precedence over reducing its bytes. Leaflet fallback remains deferred. Age-only changes no longer rebuild unchanged marker geometry; hidden tabs suspend periodic refresh and schedule mode refreshes at five minutes. General searches debounce/cancel and ignore late responses; refresh requests are single-flight.

Actual browser measurement (warm/cache-affected navigation, including Settings/loading diagnostics and visible tiles): FCP {browser['first_contentful_paint_ms']} ms; DOM interactive {browser['dom_interactive_ms']} ms; measured total transfer {browser['total_measured_transfer_bytes']:,} bytes. The known JS resource encoded-body sum was {browser['groups']['JavaScript']['encoded_body_bytes']:,} bytes, with zero reported transfer for cached JS. There were {browser['groups']['External maps/resources']['requests']} external map/resource requests with opaque byte counts. **Full transferred map/deferred payload is unavailable** because these resources did not expose Timing-Allow-Origin sizes; the measured sum is a lower bound, not the full page cost. No tile-cache bypass or bulk tile download was used to manufacture a cold measurement. A deployment-controlled network capture is needed for exact full payload. The browser reported {browser['used_js_heap_bytes']:,} used JS heap bytes; this nonstandard browser figure is approximate and excludes renderer/GPU/process/OS memory.

Leaflet and actual desktop/mobile layouts were inspected. This browser lacks WebGL, and there is no physical Android device. GPU map throughput, native battery/frames, true cold startup and full-device offline remain unverified. Browser screenshot capture through the lower-level crop call timed out; the supported visible-tab screenshot wrapper succeeded and supplies actual mobile evidence.
'''
(root/'docs/performance-step06.md').write_text(perf)
report=f'''# Step 06 completion — TransitGo

Implemented in place, exclusively for TGSRTC bus information. [Project scope](project-scope.md) supersedes older roadmap text. No native application, Metro work, chatbot/LLM, smart notification, paid service, public deployment or unauthorised history collector was created.

## Delivered

Passenger navigation retains Map, Routes, Nearby, Saved, Planner and Settings, with Local preserved. Technical diagnostics/observation/experimental tools moved into an explicit Advanced settings disclosure. Unvalidated independent ETA overlays are hidden from normal journey/arrival cards; the experimental backend is retained unchanged. Source positions, static ID joins, strict source associations, inferred candidates and different arrival sources remain distinct. Leaflet route-selection crash fixed, search cancellation and refresh deduplication added, dark/light themes retained, contrast/focus/touch treatment improved. Saved static itineraries and offline reference remain; static cache defense strips nested live fields.

Backend hardening adds safe versioned errors, request IDs, cache/header policies, bounded admission/routing concurrency, mode-fail-closed checks, actual connection cleanup and read-only deployment configuration. Static metadata removes repeated stop-time max scans and a numeric stop index accelerates nearby queries. Redundant routing matrix copies were removed. The SDK and OpenAPI now cover the full v1 bus mobile surface, including search/departures/route geometry/configuration, with UTC absolute times, IST service dates, page/bbox bounds, cancellation/timeouts and predictable errors. Reusable pure freshness/coordinate logic and design tokens are under shared/.

## Tests and actual evidence

**55 backend and 27 frontend tests pass**, retaining all original 46/21 tests. TypeScript and the production build pass. Actual-source routing audits verify 62 itineraries across 28 queries. A positive v1 route geometry check resolved real route pF00uTK6 / trip 41744829 with 44 supplied points and 9 calls. Synthetic security/motion/failure fixtures are explicitly separate from real upstream samples and actual browser responses.

Browser checks covered route 277D/Leaflet, scheduled arrive-by transfer 49M + 126/300D, light/dark desktop/mobile, nearby and saved navigation, hidden advanced controls, private disconnect, public empty vehicle API and configuration. Mobile iframe client/scroll widths both measured 390 px. Actual screenshots and captures are included; no fake live bus or prediction is shown. The explicit forced-offline/physical-device scenarios were not exercised; automated offline expiry/network/cache guards pass.

npm and actual pinned Python runtime audits report zero known vulnerabilities. MapLibre and Vitest advisories were addressed with dependency upgrades. This is not an external penetration test or proof all vulnerabilities are absent. The major map upgrade compiles and fallback works; native/WebGL rendering remains an acceptance item.

## Measured results

Current before→after routing RSS: {b['process_peak_rss_mib']}→{a['process_peak_rss_mib']} MiB; uncached median {b['uncached_median_ms']}→{a['uncached_median_ms']} ms; P95 {b['uncached_p95_ms']}→{a['uncached_p95_ms']} ms. P95 regressed slightly, so no across-the-board latency improvement is claimed. Main JS {main['raw_bytes']:,} raw / {main['gzip_bytes']:,} estimated gzip bytes. The security-fixed vector chunk remains large/deferred. Browser-known transfer and opaque external maps are documented separately; exact full transfer is not measurable here.

Bounded upstream evaluation at {live['age_reference_at']}: 3/3 HTTP requests, one coherent refresh, {live['total']:,} records; {fresh.get('LIVE',0):,} live, {fresh.get('DELAYED',0):,} delayed, {fresh.get('STALE',0):,} stale, {fresh.get('LAST KNOWN',0):,} last-known, {fresh.get('UNKNOWN',0)} unknown. {live['all_record_quality_counts']['missing_trip_id']:,} lacked trip/route IDs. {obs['source_confirmed_by_freshness'].get('LIVE',0)} recent records passed the strict checks. Independent estimates: {obs['experimental_predictions']}. This single new observation cannot measure movement cadence, uptime or prediction accuracy. Only aggregate new evidence was persisted.

## Release classification and Step 07 readiness

| Classification | Status |
|---|---|
| Ready for controlled schedule-first use | Static bus searches, departures, exact-stop bus transfers, maps/fallback, saved/offline reference, themes, v1 API/SDK and deployment source |
| Experimental, hidden from normal passenger cards | Independent ETA, inferred matching, transfer-risk analysis and history adapters; no independently observed arrival validation or calibrated uncertainty |
| Blocked by permission/operations | Public live display/redistribution, derived ETA rights, historical retention, official/Mappls fleet access, static-source licence clarification and production tile arrangement |
| Pending verification | Physical Android/WebGL/battery/accessibility assistive technology, long-duration reliability, external penetration/load test, exact cold-network full payload and actual Docker build/boot |

The backend is **technically ready to support Step 07's schedule-first Expo/TypeScript application** through documented major-version-1 APIs. It is not a public-live release approval or a proven high-scale/mobile-battery qualification. Build native screens and perform the MapLibre development-build/device spike next; keep heavy GTFS/routing on the backend and foreground refresh off in background. Do not embed pilot tokens in an APK. Before public deployment, obtain the listed permissions, verify proxy/edge limits, test the container and select production tiles. Docker templates are prepared, not run; no charges were incurred.

See [API finalization](api-v1-final.md), [native integration](mobile-integration.md), [security](security-audit-step06.md), [performance](performance-step06.md), [deployment](deployment-readiness.md), [permission drafts](data-permissions-step06.md) and [copy-ready logs](step06-log.md). Complete source ZIP includes the pinned statewide GTFS, setup tools, contracts, tests and evidence; excludes runtime databases, dependencies, tokens and live stores.
'''
(root/'docs/step06-completion.md').write_text(report)
print('Wrote Step 06 security, performance and completion reports from captured evidence.')
