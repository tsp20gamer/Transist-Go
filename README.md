# TransitGo

Android bus tracking and trip planning for **Hyderabad and Telangana**, focused on TGSRTC. The map uses GPS vehicle snapshots when the feed is available; an ETA is an estimate, not a guaranteed arrival time. No rider account or invite key is part of this design.

## Repository guide

- `mobile/`: bare React Native Android app, Hermes and MapLibre Native.
- `frontend/`: React/TypeScript web client.
- `backend/`: FastAPI, timetable import, journey routing and ETA logic.
- `shared/`: shared data definitions; keep it beside the mobile folder.
- `supabase/`: server-side live relay and schedule functions.
- `tools/` and `tests/`: import, diagnostics and regression tooling.

## Local development

For Android, see [the local build guide](mobile/README.md). From `mobile/`, run `npm ci`, `npm run typecheck`, and `npm test`. A native build requires the Android SDK, NDK and JDK listed in that guide. A build from this source is not a reproduction of the previously signed APK.

For the website, run `npm --prefix frontend ci` and `npm --prefix frontend run build`. For local timetable service, install `backend/requirements.lock.txt` in a Python virtual environment, place an authorized TGSRTC GTFS ZIP at `data/tgsrtc.zip`, import with `python -m backend.db data/tgsrtc.zip`, and start the service with `npm run dev` from the repository root.

See [Supabase setup](supabase/README.md) and [the data-source notes](api-integration.md). The repository does not deploy any services or enable ingestion. Keep service credentials, signing keys, rider location history, GPS caches and databases out of Git. Static and live transit data have separate attribution and usage terms.
