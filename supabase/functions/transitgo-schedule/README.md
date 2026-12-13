# TransitGo static schedule Edge Function

The public, read-only Android API is `/functions/v1/transitgo-schedule/api/v1`. It needs no end-user key or login. It never writes passenger positions or returns server credentials. Live buses use the separate `transitgo-live` function and are not enabled by this work.

- Search/list route records and stops, view sample directional route patterns, open individual GTFS trips and their full ordered calls, and list local stops by viewport or distance.
- Get **published static** departures for the next two hours at an exact stop. `when` accepts a timezone-aware ISO timestamp and defaults to now. GTFS service-day calendars, date exceptions and times past 24:00 are supported.
- Find a direct route from available patterns with `/direct?origin=STOP&destination=STOP`, or scheduled direct **journeys** with `/journeys?origin=STOP&destination=STOP&when=ISO&mode=depart|arrive`. Timed journeys use the full published trip/stop-time index, not just the representative patterns. Depart/arrive search spans two hours from/until the requested time. No transfers, verified route geometry, walking paths, fares, real operation confirmation, or live ETAs.
- Coverage: 7,881 route records, 14,765 identified stops, 56,977 trips, 1,373,477 valid calls (37 lack a published time), 2 service calendars. The licensor's pinned archive snapshot is 11 Nov 2026, not a guarantee of current operation.

## Deploy and seed (operator only)

1. Generate assets using `python3 export.py PINNED_GTFS_ZIP mobile/src/archive/catalog.json /path/to/working-assets` (catalog path relative to wherever command is run). The generator pins SHA-256 and produces 132 gzip objects (25.3 MB total; largest 311 kB). **Do not** deploy data files in the Edge function bundle.
2. Apply `schema.sql` to the dedicated Supabase project. It creates only private tables and two strictly scoped service-role-only RPCs. Static assets have their own schema; existing live tables/functions are untouched. Inspect existing objects before applying; no anon table read/write or RPC execution is required. The public schedule function accepts only reads and reads internally using a server-only credential as the existing live function does.
3. Deploy `index.ts` as `transitgo-schedule` using `io.mjs`, `rpc.ts`, and `schedule.mjs`, with platform JWT verification off because Android riders must be able to read without an account.
4. Temporarily deploy **`transitgo-schedule-seed`** with entrypoint `seed.ts` and its dependencies `rpc.ts`, `io.mjs`. No other dependency. Generate a strong one-time seed token using Python `secrets.token_hex(32)` and keep it in the operator's process only, never APK, repository, message or query string. Write *only its SHA-256 digest* (hex after hashing the ASCII token) to the gate using SQL:

   ```sql
   insert into transitgo_schedule_private.seed_gate(one,digest,expires_at)
     values(true,decode('<SHA256_HEX_OF_ASCII_TOKEN>','hex'),now()+interval '20 minutes')
     on conflict(one) do update set digest=excluded.digest,expires_at=excluded.expires_at;
   ```

   Run `seed_upload.py /path/to/working-assets https://YOUR_PROJECT_REF.supabase.co/functions/v1/transitgo-schedule-seed` with the one-time token in the `TRANSITGO_SEED_TOKEN` environment variable. The script limits concurrent requests, refuses redirects, retries transient failures, and uploads the readiness manifest **last**. Asset writes are additionally validated by the database and refused once the token expires. The seed Edge function must not be used for data other than these public timetable assets.

5. Run `seal.sql` as soon as upload succeeds or once work stops: deletes the gate and drops the seed RPC. Delete/disable the temporary `transitgo-schedule-seed` Edge function; if this is not possible through existing permissions, SQL sealing already disables writes. Do not retain the seed token. The primary schedule code never contains the writer.
6. Verify 132 assets and an expected 25,319,464 compressed bytes server-side: `select count(*),sum(octet_length(gzip)) from transitgo_schedule_private.assets;`. Public tests: `/capabilities`, `/sources/status`, `/routes?q=277D`, `/stops?q=Charminar`, `/stops/9ahqTeb2/departures?when=2026-12-03T08:00:00%2B05:30`. Direct SQL reader/writer RPCs must not be callable by anonymous clients.

## Local verification

`ASSET_DIR=/path/to/working-assets node --test schedule.test.mjs`. Covers real pinned trips, IST service days, GTFS overnight times, stop order and query bounds. Set no asset dir to run the four small fixture/validation checks only.

## Sources

Contains data provided by TGSRTC; independent and not an official TGSRTC product. Derived static data from [reclaim.city's pinned repository](https://github.com/reclaimchennai/tgsrtc/tree/a53ab2ae775c094b9c2c15b09449a652a0cad64c), under ODbL 1.0 and DbCL 1.0 where applicable. [Original static GTFS archive](https://github.com/reclaimchennai/tgsrtc/blob/a53ab2ae775c094b9c2c15b09449a652a0cad64c/data/tgsrtc-gtfs.zip); the included generator provides the exact adaptations. The archive does not establish rights for public redistribution of current vehicle positions.
