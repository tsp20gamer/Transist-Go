# TransitGo — bare React Native Android app

Current app: **0.9.0**, React Native 0.88.1 / React 19.3.0, Hermes, New Architecture, native MapLibre 11.5.1. Native source/build setup does not use Expo, EAS, Expo Go, a WebView or an account. The website/FastAPI backend remain separate and unchanged.

**Current verification:** TypeScript, native unit/component tests, local API integration and a standalone Hermes export pass. Android SDK/JDK prerequisites are missing in the assistant's build environment; no APK or device rendering is claimed until compilation succeeds. See `../docs/bare-native-report.md` and `../docs/bare-native-log.md`.

## Build on your Windows PC

1. Extract the ZIP completely. Keep `mobile/` and sibling `shared/` together under `TransitGo/`.
2. Install **Node.js 24 LTS** and **Android Studio** using their official installers. Review their terms yourself. Android Studio supplies a full JDK (`jbr`); no cloud account/build subscription is needed.
3. Open Android Studio **SDK Manager**, enable package details and install Android platform **37.0 / API 37**, build tools **37.0.0**, NDK **27.1.12297006**, CMake **3.22.1** and Android platform tools. Review/accept the SDK agreements personally. Do not substitute a canary/beta platform.
4. If auto-detection does not locate your installation, set `ANDROID_HOME` to the SDK folder and `JAVA_HOME` to Android Studio's `jbr` folder, then reopen your terminal. Common Windows paths:

```text
ANDROID_HOME=C:\Users\YOUR_NAME\AppData\Local\Android\Sdk
JAVA_HOME=C:\Program Files\Android\Android Studio\jbr
```

5. Double-click **`mobile/BUILD-APK.bat`**. It installs the locked npm dependencies, validates tools and builds a bundled ARM64 APK with a **local Android development key**, R8/resource shrinking and embedded JS. It never creates production signing credentials, uploads code, accepts SDK licences or enables live collection.
6. Only after a successful build/verification, the file will exist at **`mobile/artifacts/transitgo-arm64.apk`**. Copy that real file to an ARM64 Android 7+ phone and install it. It runs without Metro or a development server. It is a personal-test package, not a Play production release.

If a command fails, keep the full terminal error. Do not rename a ZIP or JS bundle to `.apk`. A build cannot be guaranteed before its native toolchain and dependency compilation have actually run.

## Terminal builds (Windows/macOS/Linux)

From `TransitGo/mobile`:

```sh
npm ci
npm run typecheck
npm test
npm run android:check
npm run android:apk:arm64
```

Linux/macOS: install the corresponding Android Studio/SDK/JDK, set `JAVA_HOME`/`ANDROID_HOME` if needed, then run `sh BUILD-APK.sh`. The generated Gradle wrapper and its published checksum are checked in; a separate global Gradle installation is unnecessary. Local builds download normal Gradle/Maven/npm dependencies as required, but SDK auto-download is disabled and missing tools fail clearly.

Other targets: `npm run android:apk:debug` (requires Metro for JS), `npm run android:apk:bundled` (multiple ABIs, development-signed release) and `npm run android:aab`. Release builds are unsigned by default in Gradle; the personal-build scripts opt into the development key explicitly. Never publish using that key. Real artifact reports record exact size/hash/ABI only after output verification.

## Offline demonstration

Default APK configuration opens the clearly labelled **OFFLINE DEMO · archived 26 Nov 2026 timetable**. It contains one real 90U/B trip excerpt (nine bus stops) and 36 forward direct scheduled stop pairs. It is not current service or proof that a bus operated.

- Map: native offline canvas with supplied GTFS stop/shape geometry; no street tiles, GPS buses or tile downloads.
- Planner: archived sample date/time is prefilled. Tap **Find bus journeys**, expand steps, view the shape and save a static reference. **Load archived sample journey** restores the example.
- Routes: explore the included route variant, scheduled calls and favourite stops/routes.
- Nearby: lists sample stops, explicitly not your current surroundings. Location actions are disabled in demo.
- Saved: demo favourites/journeys/Home/Work/recents are separate from normal data. Themes/settings remain functional.

Other dates/reverse travel/unsupported stops can return no route. The demo never fabricates transfers, walking, fares, vehicles or predictions. The unchanged bus-stop name containing “Metro Station” does not add Metro transport. Static excerpt/derived data: ODbL 1.0; see `src/demo/LICENSE-NOTICE.md` and `schedule.json`. Contains data provided by TGSRTC · reclaim.city · OpenStreetMap contributors.

## Backend connection and development

Normal statewide search, scheduled departures and routing require the separate FastAPI backend and imported statewide GTFS. That database remains on the server and is never bundled into this app. No public backend URL is invented or deployed. Open Settings to leave demo and configure an authorised HTTPS URL ending in `/api/v1`.

The backend's existing README/setup is at `../README.md`. For a local Android emulator development build, set the following nonsecret configuration **before building debug and starting Metro**:

```powershell
$env:TRANSITGO_API_URL="http://10.0.2.2:3000/api/v1"
$env:TRANSITGO_LOCAL_HTTP="1"
$env:TRANSITGO_DEMO_DEFAULT="0"
npm run configure
npm run android:apk:debug
npm start
```

For a USB phone, use `adb reverse tcp:3000 tcp:3000` and the explicit debug-only URL `http://127.0.0.1:3000/api/v1`. A phone's localhost is not the PC. Do not expose the backend publicly. Bundled releases reject local HTTP settings and remain HTTPS-only. Unset these variables before a standalone demo build.

Only `TRANSITGO_API_URL`, `TRANSITGO_DEMO_DEFAULT`, `TRANSITGO_LOCAL_HTTP` and optional local timing flag `TRANSITGO_BENCHMARK` are read into `src/config/build.json`. No credentials, pilot token or provider key belongs in configuration. SDK v1/shared TypeScript code remains platform-independent; transit routing/GPS/ETA computation stays on FastAPI.

## Privacy and testing limits

Foreground location uses a bounded one-shot request with Android coarse/fine permission; approximate permission is accepted. No watch, passenger location history, background location permission, analytics or notification service is added. Network status uses native OS connectivity, without third-party HTTP reachability probes. Queries pause on inactive screens/background and live data still requires backend capability and a runtime-only authorised session token. Demo/public mode never exposes private GPS or unvalidated ETA.

Unit/component/navigation tests use simulated native events/transport fixtures, except tests explicitly using the attributed archived GTFS excerpt. They are not emulator/device evidence. MapLibre autolinking/config and JS export pass; native map rendering/startup/RAM/FPS/battery/APK size are pending a real build/install. Android is the only configured native platform here; iOS project generation/build is not verified.
