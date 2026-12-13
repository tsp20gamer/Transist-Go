#!/usr/bin/env python3
"""Write reports from captured evidence; never fabricate live observations or accuracy."""
import json,re
from pathlib import Path
root=Path(__file__).resolve().parents[1];e=root/'evidence/step05'
load=lambda name:json.loads((e/name).read_text())
samples=load('gps-quality-samples.json');last=samples[-1];s=load('gps-quality-session.json');b=load('routing-benchmark.json');cpu=load('intelligence-benchmark.json');before=load('status-concurrency-before.json');after=load('status-concurrency-after.json')
summary=last['processing'];q=last['all_record_quality_counts'];recent=last['recent_quality_counts'];f=last['freshness'];n=last['total'];opportunities=summary['evaluated_stop_forecast_opportunities'];estimates=summary['experimental_predictions']
sessions=[load(name) for name in ['initial-gps-quality-session.json','gps-quality-followup-session.json','pre-stationary-guard-gps-quality-session.json','interrupted-gps-quality-session.json','gps-quality-session.json']]
total_success=sum(x['http_successes'] for x in sessions);total_requests=sum(x['http_requests'] for x in sessions);total_rounds=sum(x['rounds'] for x in sessions);coherent=sum(x['successful_refreshes'] for x in sessions)
yield_pct=100*estimates/opportunities if opportunities else 0
methods=', '.join(summary['prediction_methods']) or 'none eligible in this window'
quality=f'''# GPS data-quality investigation — Step 05

Real permitted private observations, 26 November 2026. Raw new GPS snapshots were processed in memory; only aggregate evidence was saved. The final three-refresh window ran from {s['session_started_at']} to {s['session_ended_at']}. Earlier evaluations are labelled initial, followup, pre-stationary-guard and interrupted. Together they completed {total_success}/{total_requests} successful HTTP requests across {total_rounds} refresh attempts; {coherent} snapshots were accepted as coherent. The interrupted window rejected one publication mismatch and recovered on its next refresh. Provider counters do not distinguish HTTP 200 from conditional 304; do not interpret them as a status-code trace or availability SLA.

## Confirmed snapshot findings

Reference instant for the final distribution: **{last['age_reference_at']}**, distinct from retrieval and later report-write times. Earlier samples preserve any later-write distribution separately. There are **{n:,} vehicle records**, not an operator-supplied roster of active buses.

| Individual GPS age | Records |
|---|---:|
'''
for key in ['LIVE','DELAYED','STALE','LAST KNOWN','UNKNOWN']:quality+=f"| {key} | {f.get(key,0):,} |\n"
quality+=f'''
| Quality check | Observed result | Interpretation |
|---|---:|---|
| Missing trip ID | {q['missing_trip_id']:,} / {n:,} ({100*q['missing_trip_id']/n:.1f}%) | Main confirmed association-data gap |
| Missing route ID | {q['missing_route_id']:,} / {n:,} | Same missing descriptor population in this sample |
| Missing service date | {q['missing_service_date']:,} / {n:,} | A dated trip cannot be confirmed by TransitGo without it |
| Advertised trip absent from statewide static feed | {q['assigned_trip_not_in_dataset']} | No ID-version mismatch observed among advertised trips in this sample |
| Advertised route/trip disagreement | {q['route_trip_inconsistent']} | No inconsistent advertised ID pair observed |
| Invalid coordinate pairs | {q['raw_invalid_coordinates']} | Coordinate bounds only; does not establish real-world accuracy |
| Out-of-range speed / heading | {q['raw_invalid_speed_mps']} / {q['raw_invalid_heading']} | Speed threshold 0–55 m/s, heading 0–360° |
| Duplicate entity IDs within feed | {q['duplicate_entities_within_feed']} | Repeated unchanged fixes across refreshes are a separate issue |
| Unchanged GPS timestamps since prior sample | {last['unchanged_gps_timestamp_since_previous_sample']:,} | Fresh requests often contain the same fix |
| Regressing GPS timestamps since prior sample | {last['regressing_timestamp_since_previous_sample']} | None observed in this short interval |

## Recent association funnel

Of {f.get('LIVE',0):,} recent fixes, {recent['assigned_trip_records']} carried a source trip. Of those, {recent['assigned_trip_missing_date']} lacked a service date, leaving {recent['assigned_trip_records']-recent['assigned_trip_missing_date']} with a dated descriptor before other checks. Among recent source-assigned records, {recent['assigned_off_shape_over_250m']} were over 250 m from the supplied shape and {recent['assigned_ambiguous_shape_position']} had ambiguous projections. These categories overlap; do not sum them as a disjoint waterfall.

The final strict engine accepted **{summary['source_confirmed_by_freshness'].get('LIVE',0)} recent source associations**. It also retained dated associations for older fixes as diagnostics, never as current moving vehicles or fresh predictions. Across all ages it recorded {summary['associations'].get('source_confirmed',0)} source-confirmed associations, {summary['association_evidence_counts'].get('source_stop_shape_order_inconsistent',0)} stop/shape-order failures and {summary['association_evidence_counts'].get('source_service_time_inconsistent',0)} service-time inconsistencies. Reasons are staged checks, not independent counts of every possible fault.

The strict definition adds active calendar/time-window, heading, ambiguity and monotonic stop/shape checks beyond Step 04. Different sampling times and rules mean this is not a before/after coverage-improvement claim. Step 04's 38 dated / 34 shape-qualified sample remains preserved.

## GPS intervals and movement flags

There were {s['observed_positive_gps_interval_samples']:,} positive timestamp advances between sampled fixes: minimum {s['gps_interval_seconds']['min']} s, median {s['gps_interval_seconds']['median']} s, p95 {s['gps_interval_seconds']['p95']} s, maximum {s['gps_interval_seconds']['max']} s. These are **timestamp advances seen in sparse samples**, not a complete update-cadence distribution. Large advances can follow an old fix becoming current. They do not imply a universal GPS refresh interval.

The final processing pass flagged {summary['quality_flags'].get('heading_disagreement',0)} heading and {summary['quality_flags'].get('speed_disagreement',0)} speed disagreements against recent displacement. These are conservative heuristic flags, not independent proof of a faulty sensor: turns, sparse sampling and coordinate error can also explain them. Impossible jumps, invalid/future/missing timestamps and out-of-order data are rejected by tests and code; absence in this sample does not prove absence in production.

## Static geometry and schedule limitations

The installed dataset has {s['static_geometry_and_time_quality']['trips']:,} trips, {s['static_geometry_and_time_quality']['trips_missing_shape_id']} without resolved shape IDs and {s['static_geometry_and_time_quality']['calls_missing_coordinates']} calls missing coordinates. The geometry index contains 6,589 source shapes. It retains supplied geometry rather than treating a straight chord as a verified road.

There are {s['static_geometry_and_time_quality']['estimated_timepoint_calls']:,} `timepoint=0` calls. Timetable estimates and incomplete/misaligned geometry can limit time and direction consistency checks. A shape within 250 m is insufficient when ordered stop projections reverse or overlap. The earlier 39.9 km assignment anomaly remains an example of why source IDs alone are unsafe.

## Confirmed causes versus hypotheses

Confirmed: missing descriptors and dates, stale/repeated fixes, measurable supplied-shape separation, ambiguous geometry and source schedule/shape consistency failures explain losses under the implemented gates. Current Reclaim documentation describes position-only publication when a bus cannot be matched and heuristic assignment to available timetables; source-assigned does not mean independently verified operational duty.

Hypotheses requiring operator/field evidence: depot/deadhead runs, actual route deviations, outdated timetables, different operational trip identifiers, GPS error, incomplete geometry and changes in duty/vehicle allocation. The sample cannot identify which explains an off-shape record. No operator active-bus roster or independent duty/arrival observations were available, so fleet coverage and true false-match rate remain unknown.

## Experimental outputs and validation

The final probe considered {summary['inference_sampled']} of {summary['inference_candidates_total']} unmatched recent records for inference. It produced {summary['associations'].get('experimental_inference',0)} route-only experimental associations. Candidate searches are bounded and can be truncated on dense overlapping corridors; truncated/ambiguous searches do not become confident assignments. This is not full-fleet inference coverage.

It generated **{estimates} experimental stop estimates for {summary['vehicles_with_experimental_predictions']} vehicles**, using `{methods}`. There were {opportunities} evaluated upcoming-stop opportunities (up to five per source-confirmed vehicle), for a scoped engineering generation yield of {yield_pct:.2f}%. This is not passenger-wide prediction coverage. Earlier, less strict input/policy samples are labelled separately and are not pooled as an accuracy result.

**Independently observed arrivals: 0. Validated TransitGo predictions: 0.** MAE, median error, RMSE, within-two/five-minute accuracy, calibrated uncertainty and fleet/passenger prediction coverage remain unavailable. Raw positions were not persisted by the new evaluation. Public mode stays schedule-only.

Evidence: `gps-quality-samples.json`, `gps-quality-session.json`, labelled initial/followup/pre-stationary-guard/interrupted files, `prediction-accuracy.json`, static index metrics and tests. Sources: [Reclaim docs](https://api.reclaim.city/docs/), [source generator/repository](https://github.com/reclaimchennai/tgsrtc), and the pinned statewide GTFS. The direct documentation web open returned 403; indexed source text and the separately successful feed requests are distinguished.
'''
(root/'docs/gps-data-quality.md').write_text(quality)
report=f'''# Step 05 completion — TransitGo

Implemented in the existing statewide website. Steps 01–04 source and tests are retained; Local is not the main focus. No native application, public deployment, paid service, account, credential reuse or unauthorised persistent live collection was enabled.

## Delivered functionality

- Raw-preserving GPS normalization/quality processing, bounded chronological histories, duplicate/out-of-order/jump detection, stationary/noise flags and explicit estimated positions.
- Static R-tree/mmap geometry, route progress and remaining-distance calculations; source-confirmed versus multi-cue experimental route candidates, variants, heading/time/calendar evidence and explicit route/trip ambiguity. No proximity-only passenger assignments.
- Explainable, abstaining experimental ETA engine, schedule-delay candidate evaluation, optional authorised historical baseline interface and unsupported dwell/missing evidence handling. No ML model or calibrated interval claimed.
- Permission-gated indexed history with deduplication, bounded batches, compression/export, retention and chronological aggregation. History is disabled and no history DB was created. Default provider coordination persists metadata rather than GPS payloads; a single private worker remains the safe default.
- Scheduled, provider-predicted and TransitGo experimental times remain separate. Transfer-risk overlays do not reorder or replace scheduled journeys. Existing route, map, saved, nearby, Local and schedule fallback remain.
- New arrival cards, intelligence diagnostics, quality/progress information and statewide manual-observation search/capture/provenance/CSV. Default manual saves omit raw GPS coordinates.
- Versioned `/api/v1` APIs, runtime OpenAPI, generated standalone TypeScript contracts and a cancellation/timeout/version-aware shared client for future Expo reuse. GTFS and heavy processing remain server-side.

## Actual evidence and validation

{total_rounds} bounded refresh attempts across labelled short windows completed {total_success}/{total_requests} successful HTTP requests. Of these attempts, {coherent} coherent snapshots were accepted. One publication mismatch was safely rejected, followed by recovery; HTTP success alone did not mean usable data. These are success counters, not proof of a long-term SLA or a 200-only status trace. The final snapshot at {last['age_reference_at']} contained {n:,} records: {f.get('LIVE',0):,} live, {f.get('DELAYED',0):,} delayed, {f.get('STALE',0):,} stale, {f.get('LAST KNOWN',0):,} last-known and {f.get('UNKNOWN',0)} unknown. {q['missing_trip_id']:,} lacked trip/route IDs and {q['missing_service_date']:,} lacked dates. See the detailed GPS report for the non-disjoint association funnel and limitations.

An earlier pre-stationary-guard sample generated six experimental estimates for four vehicles. A final guard now abstains on reported speed zero even when older intervals moved; those earlier estimates are not claimed as outputs of the final policy. The final strict sample had {summary['source_confirmed_by_freshness'].get('LIVE',0)} recent source-confirmed associations, {summary['associations'].get('experimental_inference',0)} sampled route-only inferences and **{estimates} experimental estimates across {summary['vehicles_with_experimental_predictions']} vehicles**. **No prediction was independently validated against an actual passenger arrival.** Accuracy metrics and calibrated uncertainty are null. Inferred assignments and experimental estimates are excluded from public recommendations.

The engine evaluates up to five upcoming calls per qualified vehicle. It generated {estimates}/{opportunities} forecasts in that scoped sample ({yield_pct:.2f}%); this engineering yield is not fleet or passenger coverage. Missing observations and an active-bus denominator remain unknown.

## Performance measurements

| Measurement | Step 04 | Step 05 |
|---|---:|---:|
| Routing peak process RSS | 428.1 MiB | {b['process_peak_rss_mib']} MiB |
| Uncached median | 470.74 ms | {b['uncached_median_ms']} ms |
| Uncached p95 | 777.08 ms | {b['uncached_p95_ms']} ms |
| First uncached query, excluding initialization | 1078.49 ms | {b['cold_first_query_ms']} ms |
| Cached repeat | 0.12 ms | {b['cached_repeat_ms']} ms |

The same 28-query static audit still verified {b['itineraries_audited']} itineraries. Timings are environment samples, not a controlled hardware experiment or production guarantee. The routing engine still has a 24-hour horizon, maximum four transfers and a bounded alternative set.

The labelled synthetic CPU benchmark validated 10,000 observations in {cpu['gps_validation_10000_ms']} ms. Four static spatial queries measured {cpu['spatial_query_median_ms']} ms median, {cpu['spatial_query_max_ms']} ms maximum; each hit the 24-shape candidate bound and was explicitly marked truncated. This is performance evidence, not real GPS or inference accuracy. Geometry-index build/load and the separate benchmark RSS are recorded independently.

Main JavaScript is now approximately 315 KB raw / 96 KB gzip, versus about 1.36 MB / 380 KB previously. The roughly 1.06 MB MapLibre chunk is deferred and skipped when WebGL is unavailable; Leaflet is loaded as fallback. A large vector chunk warning remains. Static API response-body sizes and screenshots are recorded separately from build estimates; no browser network-transfer total was measured.

## Tests and reliability

Final test/build logs are in `evidence/step05/`. **46 backend tests and 21 frontend tests passed**, retaining the original 30 backend and 15 frontend tests. The production frontend build passed. Two dependency deprecation warnings and the deferred vector chunk size warning remain. New tests cover GPS normalization/noise/order, wrong assignments, overlaps/opposing headings/trip ambiguity, progress/ETA/abstention/staleness, privacy/retention, schedule fallback, API contracts, SDK cancellation/version/receiver handling and scheduled transfer preservation.

An actual rendered-browser failure exposed an unbound fetch receiver in the shared SDK; it was fixed and regression-tested. The earlier intermittent diagnostics failure was reproduced against the actual SQLite database under concurrent ASGI requests: {len(before['failures'])}/{before['requests']} failed with SQLite thread-affinity errors. Request-owned connections now support FastAPI's worker-thread handoff. Afterwards {after['successes']}/{after['requests']} succeeded. This is an in-process concurrency test, not an upstream feed reliability claim.

Desktop (1363 × 936) and mobile (390 × 844 iframe) screenshots and actual browser API captures are in the QA evidence. The mobile document measured 390 px client/scroll width. Browser checks covered diagnostics, refresh/close, statewide stop search, labelled synthetic observation save/removal, arrive-by routing and upcoming arrival refresh. The initial iframe CSV download event timed out. Delaying Blob URL revocation and attaching the download anchor fixed the export path; a subsequent desktop download succeeded. Its single labelled synthetic row, empty raw GPS fields and unavailable prediction error were verified, and the QA entry was removed. This is export evidence, not actual arrival ground truth. The preview remains schedule-only. Public/browser screenshots do not show synthetic live buses or pretend private forecasts are publicly available.

## Unavailable or still experimental

All TransitGo estimates and inferred assignments remain unvalidated. No actual-arrival error, trained model, calibrated confidence interval, real dwell model, production historical ETA model, prediction-aware ranking or public-live permission has been established. Schedule-delay candidates are estimated passages, not observed arrivals. More advanced models are deferred until representative authorised history and held-out ground truth exist.

Operator tracking entitlement, Mappls project/fleet access and Reclaim display/derived-ETA/history/redistribution terms remain unresolved. Source interfaces and requirements are documented; no personal details or accounts were submitted. Existing static attribution/licensing and map-tile limits remain.

Physical Android testing, GPU MapLibre rendering, forced full-device offline behavior, long-duration reliability and field validation of routes/transfers are pending. Static index construction should be run before a larger multi-worker pilot; metadata-only coordination does not distribute GPS payloads or preserve them across restart. Cross-host state coordination remains future work.

## Recommended next step

Obtain written source/retention/derived-prediction rights and an operator assignment reference, then collect permission-compliant, independently observed arrivals across representative routes/times. Freeze a baseline and evaluate a held-out chronological period before enabling prediction-aware passenger ranking. After Step 05, proceed directly to website hardening/performance (Step 06), then Expo/TypeScript native bus application development (Step 07). Metro acquisition and multimodal integration are removed from the roadmap; dormant protocols remain untouched.

## Handoff

Complete source ZIP, retained pinned statewide GTFS, database/index setup tools, quality/architecture/validation/source-acquisition reports, API/OpenAPI/TypeScript contracts, test/performance/evidence logs and actual screenshots. Databases, derived geometry/routing arrays, dependencies, runtime permissions/credentials and duplicate static archive body are excluded. Follow README setup commands. The source handoff is private and does not grant upstream redistribution rights.
'''
(root/'docs/step05-completion.md').write_text(report)
print('Updated GPS quality and Step 05 completion reports from captured evidence.')
