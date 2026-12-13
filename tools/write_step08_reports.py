#!/usr/bin/env python3
"""Step 08 reports from measured artifacts and separate evidence classes. No collection/deployment."""
import json,re
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
root=Path(__file__).resolve().parents[1]
def load(p):return json.loads((root/p).read_text())
def save(p,s):(root/p).write_text(s.strip()+'\n')
now=datetime.now(ZoneInfo('Asia/Kolkata')).isoformat(timespec='seconds')
m=load('evidence/step08/measurements.json');audit=load('evidence/step08/dependency-audit-final.json');v=load('evidence/step08/verification.json')
assert v['source_checks_passed'] and audit['metadata']['vulnerabilities']['total']==0
counts={}
for key,file,pattern in [('backend','backend-tests.log',r'(\d+) passed'),('web','website-tests.log',r'Tests\s+(\d+) passed'),('native','native-tests.log',r'Tests:\s+(\d+) passed')]:
 text=(root/'evidence/step08'/file).read_text();match=re.search(pattern,text);assert match,file;counts[key]=int(match.group(1))
assert counts=={'backend':65,'web':27,'native':43}
http=load('evidence/step08/sdk-http-integration.json');net=load('evidence/step08/network-http-fixtures.json');assert http['passed']==11 and net['passed']==6
save('docs/security-audit-step08.md',f'''
# TransitGo Step 08 security and dependencies

Recorded {now}. Source review and toolchain checks; not an external penetration test or verified Android binary audit.

## Findings resolved

The Step 07 npm graph reported 23 moderate package entries, caused by two underlying advisory families: glob cancellation bypass and minimatch pattern amplification. Scoped overrides select glob **14.0.2** only for affected >=9/<14.0.2 nodes, and minimatch **11.0.1** only for >=7/<11.0.1 nodes. Expo, React Native, React, Router, MapLibre Native, Hermes and New Architecture versions/settings remain unchanged. These are cross-major leaf overrides, not an assertion that arbitrary major updates are safe. The actual used workflows passed: native tests, TypeScript, Expo prebuild/export and Expo fingerprint creation. The complete lockfile installs with npm ci --ignore-scripts from the registry. An offline reinstall initially failed because a tarball was absent from cache; online clean installation succeeded. No force upgrade/downgrade was used.

**Current npm audit: 0 known findings**, including 0 moderate/high/critical. The dependency graph decreased from 1,162 to 1,103 reported entries; npm installed 1,032 host-applicable packages. These counts concern tooling/dependencies and do not quantify APK/RAM savings. Older glob 7/inflight tooling still emits deprecation warnings. Zero npm findings is not proof all dependencies are safe. Native Maven/AAR/C++ dependency resolution/SBOM, binary secret scanning and final merged Android permissions remain pending because Gradle never compiled the application.

Primary references read: [glob advisory](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), [minimatch advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249), [Gradle checksums](https://gradle.org/release-checksums/). Exact before/after JSON, metadata, scoped tree, lockfile and commands are in evidence/step08/.

## Build safeguards

Expo config plugin persists R8/resource shrinking, disables unused GIF/WebP Fresco decoders, keeps Hermes/Fabric enabled, pins the Gradle 9.4.1 distribution SHA256 and verifies the template bootstrap JAR against its published 9.3.1 checksum. The distribution and bootstrap versions are deliberately distinguished; no unverified replacement JAR/mirror was downloaded. Actual distribution transfer/compilation remains unverified.

Release builds no longer silently use debug signing. The local driver explicitly passes transitgo.devRelease=true for bundled/ARM64/AAB evaluation, using only the standard development key. Default release is unsigned unless separately configured. No production key was created. The driver checks SDK/JDK/licence prerequisites, disables automatic SDK downloads and dotenv autoload, rejects sensitive EXPO_PUBLIC variable names and credential/query-bearing backend URLs, and requires HTTPS outside explicit local debug configuration. It removes inherited pilot/provider variables from the build child environment. Source packages exclude local env, keys, runtime databases, dependency/build caches and binary outputs. These controls do not replace inspecting an actual APK; none exists here.

The artifact inspector separates ZIP integrity from Android structure, signature, decoded APK manifest, CPU architecture and main app bundle/Hermes magic. Actual APK policy checks cover package/min/target, backup, forbidden permissions, cleartext and exported components. AAB JAR signature can be checked with a full JDK; its protobuf manifest still needs Android Studio/bundletool. Tests use labelled non-executable fixture ZIPs, never fake APK deliverables.

## Runtime and privacy

SDK protocol mismatch/invalid JSON use explicit client error codes and cannot silently reuse a cached timetable; body-read cancellation remains an abort. Temporary network failures retain labelled static fallback. Native map loading waits for validated server configuration; old fallback and native layers remain. Departures use a virtualized list. Optional benchmark instrumentation logs only three bounded milestone names/JS-relative timings, with no route, location, vehicle, credential or passenger identifiers. It is off by default and does not transmit analytics.

Public GPS remains disabled. Private tokens remain runtime-memory only; no direct Reclaim/Mappls client, new retention collector, notification, account, ads or background location service was added. Server authorization, service dates, shape consistency, freshness and independent-ETA safeguards are retained. Native source manifest still disables backup/cleartext, removes background location/notification/advertising/storage permissions and exports the launcher activity for normal launch/deep links. Final merged manifest and deep-link/OS behavior are device/binary acceptance items. Debug overlay/development configuration is not a production security qualification. The existing website and backend tests pass.

Provider reuse, public GPS redistribution, derived ETA/history rights, official fleet access, static GTFS licensing/attribution and production tile arrangements remain unresolved. No communications, accounts, agreements, public deployment or charges occurred. No independently observed arrival was collected and zero TransitGo independent predictions are validated.
''')
save('docs/apk-size-analysis-step08.md',f'''
# APK / AAB size analysis — Step 08

Recorded {now}. **No APK or AAB was generated.** No below-40MB target achievement is claimed.

| Artifact | Actual size |
|---|---|
| Universal/debug APK | Unavailable |
| Bundled universal evaluation APK | Unavailable |
| ARM64 evaluation APK | Unavailable |
| AAB | Unavailable |
| Installed application | Unavailable |
| Hermes JS export only | {m['hermes_export_bytes']:,} bytes |
| Export with its assets/metadata | {m['export_total_bytes']:,} bytes / {m['export_files']} files |

The export's Hermes magic was verified. It excludes Android executable components/resources, React Native/Hermes/MapLibre native libraries, native Expo modules and map tiles. It is not an installable binary, store download, installed storage size or full transferred payload. JS bytecode increased slightly over Step 07's 2,969,062 bytes after reliability/instrumentation changes; no across-the-board size reduction is claimed.

| Contribution / technique | Implemented or evaluated | Measurement |
|---|---|---|
| React Native/Hermes/Expo libraries | Existing pins retained; Hermes/New Architecture kept | APK contribution unavailable |
| MapLibre libraries | Existing SDK retained; no React marker-per-bus implementation | Per-ABI C++ sizes unavailable |
| Architectures | Separate ARM64 driver, actual ABI-list check; universal and AAB targets retained | No binaries to compare |
| R8 | Kept enabled in release | DEX/native linkage acceptance pending |
| Resource shrinking | Enabled via persistent Expo plugin | Size/correctness pending actual release |
| Image decoders | Unused GIF/WebP Fresco features disabled; PNG app assets retained | Native savings unmeasured |
| Fonts/icons | Existing single Ionicons family, no new image/animation dependency | APK resource contribution unmeasured |
| JS dependencies | Two scoped security fixes, 59 fewer graph entries | Tooling removal is not APK size proof |
| Compression | Preserve supported default native packaging; no speculative repacking | APK/store/installed sizes unavailable |

mobile/scripts/inspect_android.py accounts compressed/uncompressed entries, container overhead, native library filenames/ABI, DEX, main JS, fonts/resources and possible dataset archives. Named library presence is packaging evidence, not successful execution. Actual release verification must confirm R8 did not remove JNI/bridge requirements, Hermes/MapLibre load and no GTFS/credentials are packaged. Do not add broad keep rules without a demonstrated failure. The source GTFS stays in server data/, not mobile assets. ARM64 <40 MB remains an engineering target to assess after an actual build. AAB is not an installable APK and its size differs from generated device splits and installed app storage.
''')
reports={
 'startup':('Startup benchmark','Cold activity launch, warm resume, first usable screen, first rendered map, first transport results and startup PSS are **not measured**.','The manual device tool captures repeated ActivityManager timings. These measure Activity launch/first draw, not human interactivity. Optional shell/map/transport marks are JS-module-relative, not native process startup or a complete UI result measurement. Record hardware, build variant, backend/network/cache state and repeats. The two-second target is unverified.'),
 'memory':('Memory benchmark','Android process PSS/RSS, JS heap, native heap, startup/map/image memory are **not measured**.','The driver can collect actual startup/steady meminfo after installation. Use Android Studio/Perfetto for JS/native/GPU attribution. Existing bounded static storage, paging, viewport caps, live/nearby eviction and background map unmount remain. Virtualized departures reduce eager component mounting in a source test; no Android RAM saving is quantified.'),
 'frames':('Frame timing benchmark','Native map/gesture/list FPS, dropped frames and jank are **not measured**.','Native sources/layers/clustering, lazy map and list fallback are retained. Departure lists now virtualize; their fixture test does not measure frames. The device tool preserves raw HWUI framestats and parses valid frame durations without inventing FPS. MapLibre Surface/GPU work may be absent from gfxinfo; use Perfetto. No 60 FPS success is claimed.'),
 'battery':('Battery benchmark','Physical-device energy use, percentage drain, radio cost and background battery impact are **not measured**.','Foreground/focus gating and simulated lifecycle tests pass; no background location/history collector or new scheduler was introduced. Expo one-shot location cannot cancel the platform fix after the JS UI timeout; late results are discarded. Qualify this on Android. A controlled, sufficiently long real-device session is required; do not reset global battery statistics or infer energy from a momentary percentage change.')}
for key,(title,status,details) in reports.items():
 save(f'docs/{key}-benchmark-step08.md',f'# {title} — Step 08\n\nRecorded {now}. Test hardware: **no Android emulator or physical device available**.\n\n{status}\n\n{details}\n\nSynthetic tests and source exports are stored separately from real GTFS API evidence. No website/component/generated image substitutes for native screenshots. See [build and measurement guide](android-build-step08.md), [acceptance checklist](native-acceptance-step08.md) and evidence/step08/measurements.json. All missing metrics are null, not estimated values.')
save('docs/native-performance-step08.md',f'''
# Native performance — Step 08

Recorded {now}. Device/emulator acceptance remains pending. The project is source-ready, not binary-ready/device-tested/production-ready.

Source changes: deferred native map until configuration arrives; preserved lazy map/unmount/native layers/clusters; virtualized departures with an 8-row initial window; bounded private foreground polling/backoff/cancellation remains. Added opt-in local milestone instrumentation and portable actual-device collection/parser tooling. No large animation/state/background library was added. R8/resource shrink/unused decoder settings are prepared, but no Android size/RAM/FPS improvement is claimed without a compiled release.

Hermes export {m['hermes_export_bytes']:,} bytes; all export files {m['export_total_bytes']:,} bytes. These exclude native libraries/resources/tiles and are not APK/download size. Initial transport API integration is verified against a local server, not a phone's network. Existing Step 07 host synthetic point conversion figures remain historical and are not Android frame metrics.

Reports: [APK size](apk-size-analysis-step08.md), [startup](startup-benchmark-step08.md), [memory](memory-benchmark-step08.md), [frame timing](frames-benchmark-step08.md), [battery](battery-benchmark-step08.md). [Device collection instructions](android-build-step08.md) distinguish activity launch, JS-relative milestones, first usable UI, GPU/HWUI and installed storage. All unavailable device measurements remain null. No native screenshot was captured.
''')
save('docs/step08-log.md',f'''
# Step 08 — copy-ready log

Updated {now}. TransitGo Native, buses only. Website/backend/native source preserved.

1. Read Step 07 reports/current duplicate reports, native README, compatibility/security/performance, source, Android config, contracts and evidence. Used the existing workspace; did not rebuild the app.
2. Inventoried tooling: Java 21 runtime and compiler module are present; javac launcher, Android SDK/platform/build tools/NDK/CMake, adb/emulator/KVM/device are absent. Corrected the earlier shorthand that no compiler existed: the module works, but the normal JDK toolchain installation is incomplete.
3. Made one bounded actual assembleDebug attempt with SDK auto-download disabled: exit 1, 0.32 seconds, direct Java network unavailable downloading Gradle. No APK. No repeated full-build/download loop.
4. Compared ordinary transports. Google/npm metadata reachable. Java HEAD using the provided policy proxy returned Gradle 307 to github.com; no binary fetched. The initial wrapper did not use that configured proxy. Did not bypass policy, disable TLS or reuse authenticated proxy credentials. Full Gradle transfer remains unverified.
5. Read official SDK metadata: SDK platform is published as android-37.0, build tools 37.0.0, NDK 27.1.12297006 and CMake 3.22.1 available. Preflight accepts 37.0 directory. Downloaded metadata only; accepted no agreements and installed no licence-gated SDK components.
6. Resolved the 23 moderate npm graph entries through scoped glob 14.0.2/minimatch 11.0.1 overrides. Framework pins retained. Tests/prebuild/export/fingerprint work. Audit now 0. Offline ci initially lacked a cached tarball; clean registry ci succeeded. Deprecated legacy tooling warnings remain; native Maven/C++ audit pending.
7. Added persistent Expo Android hardening plugin: distribution checksum, explicit opt-in local development signing, R8/resource shrinking, unused image decoders disabled, Hermes/New Architecture preserved. No production signing keys; keys excluded from ZIP.
8. Added portable local debug/bundled/ARM64/AAB build driver with fail-fast SDK/JDK/licence/public-URL/secret checks and no SDK auto-accept/download. Inspector checks actual archive structure/size/ABI/signature/manifest/main bundle/Hermes packaging when tools exist. No artifact fabricated.
9. Improved SDK protocol errors: version/invalid JSON no longer masquerade as cached schedule success; temporary network/static fallback retained; response-body abort preserved. Map waits for configuration; native list fallback retained. Departures virtualized; optional local benchmark events carry no passenger data, default off.
10. Tests pass: {counts['backend']} backend (all 59 retained), {counts['web']} website (all 27 retained), {counts['native']} native (all 34 retained). New tests are build/parser/security/component fixtures, not Android device tests. Early new-component tests failed because a test hook mock was missing; fixed, all pass. Website production build, native strict TS, prebuild, Android/Hermes export and standalone SDK compile pass.
11. Actual HTTP integration: {http['passed']} checks against own local FastAPI + real pinned GTFS pass. Separately, {net['passed']} checks use a synthetic local HTTP server for outage/recovery/slow timeout/invalid/version/deduplication. Neither is a Reclaim GPS evaluation or physical-device test. Historical Step 07 HTTP evidence restored/preserved; runner now accepts an explicit evidence directory.
12. Export measured: Hermes {m['hermes_export_bytes']:,} bytes, all assets/metadata {m['export_total_bytes']:,} bytes. Not APK/native size. Universal/ARM64/AAB/installed sizes, native startup/RAM/FPS/battery, screenshots and all device acceptance are unavailable. Independent TransitGo ETA validation remains zero.
13. Delivered Windows/macOS/Linux Android Studio/build instructions, device measurement utility, acceptance checklist and separate size/startup/memory/frame/battery/security reports. No root, auto permission grants, global battery resets, external telemetry, public deployment, account, message, agreement acceptance or charges.
14. Classification: SOURCE-READY only. Finish SDK/licence review on an equipped machine, build/inspect/install bundled and ARM64 artifacts, test without Metro and collect real hardware evidence. Live redistribution/derived ETA/history/static licence/production tile permissions remain unresolved; public mode stays schedule-only.
''')
save('docs/step08-completion.md',f'''
# Step 08 — Android build readiness, hardening and testing

Updated {now}. **Classification: SOURCE-READY. The primary APK/device objective remains blocked in this environment.** No debug APK, bundled release APK, ARM64 APK or AAB was successfully produced, and no install/launch/native screenshot/device benchmark occurred. The reports do not substitute website captures, synthetic fixtures or JS exports for Android evidence.

## Delivered source work

Existing website, FastAPI bus routing/GPS safeguards and separate genuine native application are retained. Added reproducible local build targets/preflight, real-artifact inspection, official distribution checksum pin, explicit development-signing opt-in, persistent R8/resource shrinking and removal of unused image decoder features. Hermes, Fabric/New Architecture, MapLibre and all framework versions remain. No production key was created and no secrets/GTFS were added to mobile assets.

Resolved 23 moderate npm package-graph entries with tested, scoped glob/minimatch overrides; current audit is **0 known findings**. Framework versions were not blindly changed. Clean npm ci succeeds; native TS/tests/prebuild/export and Expo fingerprint creation pass. Deprecated tooling warnings and unresolved native Maven/C++ binary audit remain; zero npm findings is not a full security certification.

Native map now waits for validated configuration, retaining native layers/clusters and native route/stop fallback. Departures use a virtualized list. Protocol mismatch/invalid JSON cannot silently reuse cached schedules; ordinary network failure fallback, cancellation and versioned APIs are preserved. Optional bounded local JS milestone logging and a portable manual device measurement tool prepare actual startup/memory/frame capture without tracking passengers or adding services. No device-level improvement is quantified.

## Build blocker findings

One actual assembleDebug attempt failed before compilation while downloading Gradle (direct Java Network is unreachable). A later HEAD request using the existing approved proxy reached the Gradle redirect (307); this narrows the transport issue but is not a full distribution download/build. No proxy restrictions/TLS verification were bypassed.

Java 21's compiler module exists and executes, but its standard javac launcher is absent. Android SDK, reviewed licence records, platform/build tools, NDK, CMake, adb/emulator/KVM/device are missing. Official SDK metadata is reachable and confirms base platform package `platforms;android-37.0` (not the old `android-37` spelling), tools 37.0.0, NDK 27.1.12297006 and CMake 3.22.1. The preflight handles this directory layout. No SDK binary/licence acceptance was performed. The build driver fails immediately on these prerequisites, rather than repeatedly attempting unavailable builds or accepting agreements. R8/JNI/C++/AGP binary compatibility remains unverified.

Exact Windows/macOS/Linux instructions and expected output paths are in [Android build guide](android-build-step08.md). They use Android Studio/user-reviewed SDK setup, JDK 21, pinned wrapper/stack and no paid cloud build. Debug needs Metro. Bundled development-signed release/ARM64 embeds main app JS and must be tested with Metro stopped; transport still needs an authorised HTTPS backend or an already cached static reference. No public backend URL was invented. Plain local HTTP remains explicit debug-only.

## Actual verification

| Evidence class | Result |
|---|---|
| Backend | {counts['backend']} pass; original 59 retained, 6 added synthetic build/parser/security tests |
| Website | {counts['web']} retained/pass; production build passes |
| React Native | {counts['native']} pass; original 34 retained, 9 added source/component/security tests |
| Strict native TypeScript | Pass |
| Expo Android project generation | Pass; generated source, not APK |
| Android/Hermes JS export | Pass |
| Shared SDK compilation | Pass without browser dependencies |
| Real static transport HTTP | {http['passed']} pass against own API + pinned statewide GTFS |
| Synthetic failure HTTP | {net['passed']} pass against separate local fixture server |
| Dependency audit | 0 npm findings; native binaries unassessed |
| Gradle Android compilation | Blocked before compilation; no successful binary build |
| Emulator / physical acceptance | Pending; none available |
| Native screenshots | None |
| Real upstream GPS / passenger arrivals | None collected this step; no validated independent ETA |

The new native checks cover signing/checksum transforms, protocol/cache boundaries, body-read abort, deferred map fallback, virtualized schedule display and bounded private-data-free instrumentation. Python tooling tests cover ABI/build commands, licence/public-secret fail-closed checks, SDK directory mapping and honest archive/frame parsing. They do not prove Android/JNI rendering, gesture/permission behavior, OS background radio silence, R8 correctness or physical phone performance. The six actual local fixture HTTP cases cover outage, recovery, timeout, malformed/versioned responses and shared-cache request deduplication; they are not real GPS observations.

## Sizes and performance

| Metric | Result |
|---|---|
| Universal/debug APK / bundled universal APK | Unavailable |
| ARM64 APK / AAB | Unavailable |
| Installed app size | Unavailable |
| Cold/warm startup / first usable screen / map / results | Not measured |
| Android startup/process/JS/native/map memory | Not measured |
| FPS, dropped frames, battery | Not measured |
| Hermes export only | {m['hermes_export_bytes']:,} bytes |
| Export with assets/metadata | {m['export_total_bytes']:,} bytes |

The export excludes native libraries/resources/tiles; it cannot establish <40MB APK size, <2-second usable launch or 60 FPS. It grew slightly with reliability guards/instrumentation. Configured shrinking/ARM64/decoder options require actual builds and functionality checks before claiming savings. See [size](apk-size-analysis-step08.md), [startup](startup-benchmark-step08.md), [memory](memory-benchmark-step08.md), [frames](frames-benchmark-step08.md), [battery](battery-benchmark-step08.md), [security](security-audit-step08.md) and [native acceptance](native-acceptance-step08.md).

## Release assessment and next action

| Classification | Status |
|---|---|
| Source-ready | Yes: code/configuration/tests/export verified; ready for a real local Android build attempt |
| Binary-ready | No: no successful Android binary |
| Device-tested | No: acceptance/screenshots/measurements pending |
| Production-ready | No: binary/device, security/operational and permission gates remain |

Next: use the guide on an Android-equipped, user-licensed machine; build and inspect actual debug/bundled/ARM64/AAB outputs; install, stop Metro for bundled acceptance, validate MapLibre/R8/Hermes/navigation/permissions/offline/timezones/lifecycle and capture real screenshots and hardware data. Optimise measured bottlenecks rather than assuming dependency removal or JS export size represents mobile performance.

Public operation remains schedule-only. Reclaim display/redistribution, derived ETA/history retention, official/authorised fleet access, static GTFS licensing/attribution and production tiles remain unresolved. Independent ETA estimates remain experimental, with zero independently validated TransitGo predictions. No public deployment, publishing, account creation, communications, external agreement acceptance, unauthorised collection or charges occurred. Complete source handoff includes existing website/backend and pinned server GTFS; excludes dependencies, keys, env, runtime data and build outputs. [Copy-ready log](step08-log.md).
''')
print('Wrote Step 08 reports from actual evidence.')
