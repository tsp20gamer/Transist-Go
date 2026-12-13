#!/usr/bin/env python3
"""Document actual Step 07 evidence; no upstream collection or invented device results."""
import json
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from pathlib import Path
root=Path(__file__).resolve().parents[1]
def save(name,text):
 (root/name).write_text(text.strip()+'\n')
def read(name):return json.loads((root/name).read_text())
perf=read('evidence/step07/native-source-benchmark.json');http=read('evidence/step07/sdk-http-integration.json');verify=read('evidence/step07/verification.json')
now=datetime.now(ZoneInfo('Asia/Kolkata')).isoformat(timespec='seconds');export=perf['android_export'];bench=perf['synthetic_1000_features']
# Last mobile-only source adjustment was checked after the full sequential regression.
verify['native_final_recheck_recorded_at_utc']=datetime.now(timezone.utc).isoformat();verify['native_final_counts']={'native_tests':34,'backend_tests':59,'website_tests':27}
(root/'evidence/step07/verification.json').write_text(json.dumps(verify,indent=2))
save('docs/native-performance-step07.md',f'''
# Native performance evidence — Step 07

Recorded {now}. These are measured build/host artifacts, **not physical Android measurements**.

| Measurement | Actual result |
|---|---|
| Hermes Android bytecode | {export['hermes_bytecode_bytes']:,} bytes |
| Export including its assets/metadata | {export['total_export_bytes']:,} bytes across {export['total_export_files']} files |
| Universal APK | Unavailable; no APK generated |
| ARM64-specific APK | Unavailable |
| Installed storage | Unavailable |
| Cold Android startup / time-to-interactive | Not measured |
| Android process RAM / PSS | Not measured |
| Native/GPU frame rate / gesture smoothness | Not measured |
| Battery / background network energy | Not measured |
| Physical/emulator device | None available |

The export excludes native libraries, executable Android components, Android resources and map tiles. **Its size is not APK size, installed size or full network transfer.** It is not evidence of a sub-40 MB download, sub-2-second launch or 60 FPS. No Android measurements are estimated or simulated. The original app icon is a branding asset, not a native screenshot.

Host-only synthetic feature conversion: 1,000 labelled fixture points, 20 warmups, 200 measured iterations, median {bench['median_ms']} ms / P95 {bench['p95_ms']} ms; GeoJSON output {bench['output_bytes']:,} bytes. Host: {perf['host']['os']}/{perf['host']['arch']}, {perf['host']['cpu_model']}, {perf['host']['logical_cpu_count']} visible logical CPUs, Node {perf['host']['node']}. This measures pure JS conversion in Node, not MapLibre source upload, native clustering, rendering, network, Hermes speed or Android memory. tools/benchmark_native_source.mjs and raw JSON reproduce the classification.

Implemented controls: native sources/layers/clustering, viewport cap of 200 stops and 1,000 private fixes, lazy map module, list virtualization, route/trip pagination with at most 3 pages in active memory, debounced/cancellable search, 24h bounded static references and one TanStack cache. API collection stays on the backend; no GTFS is bundled on mobile. AppState cancels queries/removes private/nearby memory on background, focused live screens alone refresh, GPS ages update on resume. Location is one-shot, not a watcher. Default retries are bounded and live intervals honor the server floor. No extra state store, SQLite, animation engine or background scheduler was added. 21 direct runtime package declarations include Expo's build/client peers; this is not a count of native libraries in an APK.

Actual shared SDK HTTP checks: {http['passed']}, against a loopback FastAPI process using pinned statewide GTFS. Their request latencies are saved per call in sdk-http-integration.json. They include server/routing work, not cellular/Wi-Fi/device latency, and do not replace the controlled routing benchmark from Step 06. Website/backend source and tests are preserved; no new general backend memory improvement is claimed.

Step 08 priorities: complete an Android SDK/custom-build acceptance run first; resolve compatible toolchain security patches; measure repeated cold process launches separately from JS interactivity using a bundled release test; profile map GPU and native memory with Perfetto/Android tools while panning and opening sheets; test a budget ARM64 Android device, approximate permission denial and airplane-mode transitions; inspect arm64 APK ABIs/native library contribution and unused assets; qualify date picker/back gestures across device timezones; measure foreground-only refresh and background silence; validate tiles/permissions before public distribution. Use mobile/scripts/measure-android.sh as a starting point. ActivityManager TotalTime is not time-to-interactive and gfxinfo may omit native GPU map frames. Installed storage requires a separate device reading.
''')
save('docs/step07-log.md',f'''
# Step 07 — copy-ready handoff log

Updated {now}. Project: TransitGo, TGSRTC bus-only. Existing website/backend preserved. No public deployment or paid build.

1. Restored/used existing Step 01–06 reports, API SDK/contracts, architecture, statewide GTFS and tests. Retained safeguards and dormant provider interfaces. Did not add Metro/multimodal, notifications, LLMs, accounts or ads.
2. Verified installed Expo 58.0.26 / RN 0.88.1 / React 19.3.0 / Router 58.0.32 and MapLibre Native 11.5.1 peer/new-architecture requirements against package manifests and official documentation. Initial React Native Directory request timed out; installed SDK metadata supplied package compatibility pins. Offline dependency check reports up to date, with an offline-validation caveat.
3. Built a minimal genuine native MapLibre v11 spike. Strict TypeScript and Expo Android generation passed. Attempted Gradle assembleDebug: failed fetching Gradle with Network is unreachable. JDK 21 exists, but Android SDK/adb/emulator/KVM/device do not. No APK/native rendering claim.
4. Implemented separate mobile/ app: Map, Planner, Routes, Nearby, Saved tabs; native stack Settings/route/stop screens, themes, emerald/navy styling, >=48dp buttons/header controls, original app/adaptive/splash asset. No WebView wrapper. Heavy routing/GTFS stays on server.
5. Added shared v1 static APIs for viewport stops, paginated trip calls and route trips. Real data contains up to 601 trips/route, so a 60-trip response alone was insufficient. Kept old endpoints/defaults compatible, exposed lightweight route metadata, regenerated OpenAPI/contracts revision 1.2 (major 1 unchanged).
6. Added actual native MapLibre sources/layers/clustering, source geometry, viewport search, camera/recenter/zoom, background unmount, native list fallback/error boundary/15s initialization timeout. Zoom follows actual camera state; journey fit waits for map load. No map rendering was observed on a device.
7. Implemented exact-stop planner with nearby origin candidates, Home/Work, swap, UTC requests/IST display and picker, depart/arrive modes, transfers/ranking, expandable steps, supplied geometry and static saves. Routes expose paginated directional trips and full ordered calls. Nearby is foreground/approximate, rounded outgoing coordinates, manual fallback and bounded UI wait.
8. Integrated capability/HTTPS/version/error gates; memory-only private session; foreground/focus-only bounded private polling; actual GPS timestamps and freshness; public schedule fallback. Kept independent estimates/inferred associations out of normal passenger ETAs. No provider called directly by mobile, no new real GPS collected or persisted.
9. Added bounded AsyncStorage preferences/static references, expiry, offline labels and clearing. Nearby/GPS/prediction/credential payloads are excluded. Android cloud backup and unnecessary permissions disabled. Source archive excludes keys, local environment, databases, build caches and dependencies.
10. Tests: 59 backend (original 55 retained + 4 static API additions), 27 website (all retained), 34 native tests across policy/SDK/storage/location/component/router/lifecycle fixtures. Strict TS, website build, Android/Hermes export and final prebuild passed. A test run raced a dependency reinstall and failed to resolve modules; after installation, sequential final verification passed. Early install/timeout/build failures are retained separately from final logs.
11. Actual integration: {http['passed']} SDK HTTP checks against local schedule-only API and real pinned GTFS; exact source searches, trips, viewport, departures, arrive-by transfers, supplied shape and public empty GPS passed. These are not real upstream GPS polls, passenger ground truth, emulator or physical-device tests.
12. Dependency audit: 23 moderate entries, 0 high/critical, from transitive glob/minimatch advisories through build/test tooling. No force downgrade applied. Reproducible npm ci --ignore-scripts --offline passed from cache. Exact package pins and lockfile supplied. Native binary dependency audit pending.
13. Measurements: Hermes {export['hermes_bytecode_bytes']:,} bytes; export {export['total_export_bytes']:,} bytes. Synthetic Node 1k feature conversion median {bench['median_ms']}ms / P95 {bench['p95_ms']}ms. APK/installed size, Android startup/RAM/FPS/battery and native screenshots unavailable. Do not report host figures as device results.
14. Deliver complete Step 07 source ZIP, native README/build commands, security/performance/compatibility/API documentation and test evidence. Follow with Android SDK/device MapLibre acceptance and profiling; do not claim release approval. Reclaim display/redistribution/ETA/history rights, official fleet access, static licensing and production tiles remain unresolved. No communication/account/agreement/publication/charge was made.
''')
save('docs/step07-completion.md',f'''
# Step 07 — TransitGo Native implementation and verification

Updated {now}. **Native source implementation delivered; Android binary/device acceptance remains incomplete.** Website and backend preserved. The separate mobile/ app uses React Native/Expo/TypeScript and MapLibre Native. It is not WebView/Capacitor or a wrapped website. No native app was publicly deployed or published.

## Implemented

Five tabs (Map, Planner, Routes, Nearby, Saved) with accessible header Settings and native stack/back navigation. Emerald/navy light/dark/system appearance, 48dp controls, original icon/adaptive/splash asset, edge-to-edge/new architecture/Hermes configuration. Map uses native sources/layers, clusters, viewport limits, verified bus/journey shapes, camera controls, one-shot recentering, route/registration search and private observation sheet. Failed/slow native map initialization offers route/stop lists, never a WebView.

Planner uses the existing server routing engine for selected directional GTFS IDs, current-location origin candidates, Home/Work, recents, swap, IST date/time selection, now/later/arrive-by, fastest/fewest transfers, direct/up to four transfers, explicit waits/rides, expandable steps, supplied shape map and dated static saving. No guessed walking paths/fares/connections. Route search/variants, paginated trip/direction selection, complete ordered stops (GTFS >24h preserved), scheduled departures, favourite routes/stops and bounded offline reference work in source/component/API checks. Exact physical platforms/source calendar accuracy still need field validation.

TanStack is the single server-state cache, with debounce/cancellation/timeouts, bounded retry, foreground/focused live refresh, OS network state, background cancellation/private-memory purge and resume ageing. Foreground approximate location only; outgoing nearby coordinates are rounded to 3 decimals. Saved data are bounded/expiring static records, with clear actions; no passenger history, GPS/prediction persistence, embedded token or account requirement. Advanced runtime private sessions are memory-only. Public remains schedule-only. Eligible provider predictions remain separate; independent/inferred ETAs are hidden and **zero TransitGo predictions were independently validated**.

Added backward-compatible static `/api/v1/stops?bbox=...`, `/trips/{{id}}`, `/routes/{{id}}/trips` and lightweight route metadata. Real source has routes with 601 trips and a maximum of 72 stop calls/trip. Pagination avoids loading the statewide dataset or truncating trip selection at 60. Major version stays 1, contract revision is 1.2; SDK/OpenAPI/contracts regenerated. All four requested shared modules are reused. Dormant non-bus interfaces were retained without development.

## Verified, with evidence boundaries

| Verification | Result |
|---|---|
| Original backend tests | All 55 retained/pass |
| Backend total | 59 pass, including 4 real-static API tests |
| Website tests/build | All 27 retained/pass; production Vite/TS build passes |
| Native automated tests | 34 pass / 7 suites; synthetic unit, native component, Router and simulated AppState/network events |
| Strict native TypeScript | Pass |
| Expo native Android generation | Pass for spike and final project |
| Android/Hermes JS export | Pass; not an APK/native render |
| Actual shared SDK HTTP | {http['passed']} pass against own loopback API + installed real GTFS |
| Lockfile reinstall | npm ci --ignore-scripts --offline succeeds from cache |
| Actual Android compile/install/launch | Not completed |
| Emulator / physical-device tests | None available |
| Native screenshots | None; website captures and generated icon are not substituted |
| Real GPS / ETA accuracy validation | No new upstream GPS sample or independent passenger arrival |

Tests cover GPS ageing/missing timestamps, safe URL/API compatibility/errors/cancellation, exact search/route/trip/journey selection, IST helpers, schedule-only/private gate, prediction refusal/staleness, approximate/denied/slow location, offline expiry/privacy/clearing, all tabs/back/Settings, theme and touch-target/fallback behavior. Device-level permission dialogs, native date picker timezone behavior, accessibility assistive technology, GPU rendering and Android back gesture are still pending. Synthetic fixtures are labelled in mobile/tests; real transport evidence is separately labelled in evidence/step07/sdk-http-integration.json and tests/test_native_api.py. Earlier failed install/compile commands are not counted as successful integration.

## Android build and measured performance

The actual Gradle debug build failed before compilation while downloading Gradle 9.4.1 (`Network is unreachable`). JDK 21 exists; Android SDK/adb/emulator/KVM/device are absent. No installable development or release APK exists. Universal APK size, architecture-specific APK size, installed size, startup, Android RAM/FPS and battery are **unavailable/not measured**. No production signing credentials were created. Local debug and development-signed release build instructions are in mobile/README.md, with emulator 10.0.2.2 and USB adb-reverse guidance; no paid cloud build required.

Measured Hermes bytecode: {export['hermes_bytecode_bytes']:,} bytes. Export including assets/metadata: {export['total_export_bytes']:,} bytes. Native libraries/resources/tiles are excluded, so these cannot establish APK size or a 40MB goal. Host-only synthetic conversion of 1,000 fixture points: median {bench['median_ms']} ms / P95 {bench['p95_ms']} ms on the recorded Linux/Node host, not Android FPS/startup. No new backend memory/latency improvement is claimed over Step 06.

## Remaining limitations and release status

The app is ready for a controlled **native development-build acceptance run**, not a verified Android release. MapLibre/RN/Expo peer and source checks passed; binary/C++/AGP compatibility and rendering remain unverified. SDK 58's new navigation exports are used, with no direct legacy React Navigation dependency. Native map timeout/error handling is component-tested; actual native events and tiles remain device acceptance items. Live API access is backend-only and private, and has not been tested on an Android device. Source stops may have incomplete direction/platform labels and old schedules; do not imply field validation.

Dependency audit reports 23 moderate transitive entries (glob/minimatch build/test graph), 0 high/critical. Resolve compatible patches and rerun native checks before release; no incompatible force downgrade was applied. No claim is made that all dependency/native security issues are absent. Existing website build's deferred map chunk warning remains.

External permission blockers persist: Reclaim public display/redistribution, derived ETA and historical retention; official TGSRTC/authorised Mappls access; static GTFS licence clarification/attribution; production tile arrangements. Source handoff grants no redistribution rights. No communications, account creation, agreement acceptance, public deployment or charges occurred. Location/native package configuration does not authorise provider use.

**Recommended Step 08:** finish the actual custom Android build and MapLibre/device acceptance first, then profile release startup/native memory/GPU and ARM64 size on a budget Android device, reduce proven bottlenecks, test offline/permissions/timezones/back/lifecycle/battery, resolve toolchain advisories and production tiles/rights. Independently observe matched passenger arrivals before validating any TransitGo ETA or changing journey ranking from experimental estimates.

See [copy-ready log](step07-log.md), [native startup/build](../mobile/README.md), [compatibility](native-compatibility-step07.md), [privacy/security](native-security-step07.md), [performance](native-performance-step07.md), [v1 API](api-v1-final.md) and evidence/step07/. Complete source ZIP excludes node_modules, generated runtime databases/indexes, local env, keystores/build caches and private runtime GPS stores. Pinned GTFS stays in server data/, never inside mobile assets.
''')
print('Wrote Step 07 reports using measured evidence.')
