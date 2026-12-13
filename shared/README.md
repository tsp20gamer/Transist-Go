# Shared web / future Expo bus client

Import client.ts, contracts.ts, freshness.ts and design-tokens.ts as TypeScript source. No React DOM, browser storage, map renderer or GTFS archive is required. Use platform fetch or inject a compatible transport; AbortSignal cancellation and a configurable timeout are available. The API client throws TransitGoApiError with safe status/code/requestId/retry metadata and checks major version 1.

Generated contracts: run `python tools/export_contracts.py` after backend schema changes, then web TypeScript/tests. UTC absolute times and IST GTFS service dates are separate. Capabilities/config determine operating mode; a missing prediction is unavailable, not zero delay. This folder contains reusable code, not an Expo application or production credentials. See docs/mobile-integration.md for Step 07.
