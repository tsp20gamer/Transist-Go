# TransitGo public live bus map · Supabase Free

This source replaces the undeployed invite-only package. The public Android
map opens without an account, a user key or a timetable server. Nothing here
needs a personal computer running after deployment. This archive is source,
not an installable APK. The separate timetable backend and offline demo stay
unchanged. Public GPS uses a schematic canvas rather than making public tile
requests without an agreed map tile source.

## Stage without GPS or billing

1. Use a dedicated **Free** Supabase project. No card or paid add-on.
2. Apply the migration in `migrations/` to the clean project. The current
   snapshot and its RPCs are inaccessible to the database's anonymous and
   authenticated roles.
3. Deploy the `transitgo-live` Edge Function (entry point `index.ts` plus
   `logic.mjs`; set `verify_jwt = false` for this function only). The GET
   handler is public and read-only. Leave `TRANSITGO_PUBLIC_FEED_ENABLED`
   unset or false, and do not install a cron job. GET then returns
   `enabled:false` and no buses without querying the database or provider.
   POST ingest rejects anonymous callers and is not to be called from the app.
4. Build Android with `TRANSITGO_PUBLIC_LIVE_URL` set to the public project
   URL (e.g. `https://<ref>.supabase.co`). This is a URL, not a secret. Map
   opens without any setup for the end user. In an unconfigured test build,
   exit Offline Demo and use Settings → Live bus map to enter the URL. Never
   include a Supabase service role, database password, or scheduler key.
5. Verify anonymous GET returns the disabled state, missing or wrong scheduler
   credentials receive 401 on POST, and anonymous database RPCs are denied.
   Check the Android build without Metro before distributing it.

## Switch on only after the feed is cleared for public use

Confirm the live feed provider permits continuous public display/redistribution,
the polling frequency, and latest-snapshot storage on hosted Postgres
(including normal database backups/WAL). Confirm attribution/licence obligations.
The fact the provider offers a public endpoint does not settle all these
questions. Do not use real GPS to demonstrate the disabled staging setup.

Follow the opt-in instructions in
`operator/ACTIVATE_ONLY_AFTER_FEED_APPROVAL.sql`. It sets up a single provider
poll per 30 seconds regardless of viewer count. The phone refreshes the visible
area only while Map is open and foregrounded. Anonymous GET requests never
trigger a provider call. Only recent positions can be returned, up to 250
per viewport, and the new snapshot replaces the old one. There is no history
API. Vehicle markers use temporary pseudonyms rather than raw vehicle IDs;
driver identity, licence plates and predictions are not copied.

Supabase Free is not an unlimited public service: traffic counts against
Edge Function and egress quotas, and a free project can pause. Before any
broad rollout, review usage and add a public gateway/cache with enforced
request limits as needed. Never upgrade without the owner's approval. Use
`operator/DISABLE.sql` to stop the cron job and clear the stored snapshot
if permissions end or usage approaches the free limit.

References:
- https://supabase.com/pricing
- https://supabase.com/docs/guides/functions/function-configuration
- https://github.com/reclaimchennai/tgsrtc#live-feeds

## Local verification

Android TypeScript, 65 Jest tests and the standalone Android Hermes bundle
passed. The Map screen test starts in a configured build without an account,
invite, or timetable server, shows a simulated current bus, and hides a stale
one. PGlite applied the actual PostgreSQL SQL and exercised the function with
synthetic data: anonymous map reads, no anonymous writes or direct RPC access,
no upstream calls with the feed disabled, stale filtering, and snapshot expiry.
No hosted GPS, signed APK, or physical phone was tested.
