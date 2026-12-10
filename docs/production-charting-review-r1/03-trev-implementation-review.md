# TRev implementation review

## Formation semantics and exactness

The specification is version 1, either calendar/fixed time or asymmetric trend reversal with independently validated continuation/reversal distances and `ticks`/absolute `price` units (`FE src/aggregation/spec.ts:1–26`). Tick distances are positive integers; price distances may be fractional. There is no imposed continuation/reversal ratio. Stock pairs are 12–8, 21–14, 32–19, 50–29, 70–42, 100–60, 150–90, 250–150 and 400–250 (`:53–54`). Equivalent fixed durations share keys; months retain calendar semantics, weeks use Monday UTC (`:28–40`).

`CandleAggregator` uses an 80-significant-digit Decimal clone with half-even rounding (`FE src/aggregation/engine.ts:1–9`). Source decimal strings are validated; durable SQL fields are Decimal(24,8)/Decimal(38,16), transported as strings. This is a bounded-precision exact-decimal design for the supported input/state limits, not arbitrary mathematical precision. Display conversion to JS numbers occurs after validation; Float64 is appropriate for chart coordinates but must not replace financial authority.

The reducer behavior is explicit and internally coherent (`engine.ts:58–109`):

1. A candle opens at the first actual execution. Initial direction is unknown until a distinct price; subsequent candles inherit established direction.
2. Distance is measured from the current opening price. In the established direction, continuation closes; in the opposite direction, reversal closes and flips direction. Equality crosses.
3. The crossing execution belongs wholly to the candle being closed. The following execution opens the next candle. Each observed execution updates exactly one candle.
4. Real overshoot is retained. One execution can close at most one candle, even across a large price gap. No synthetic intermediate prices/bars receive volume.
5. Native tick scales tick-based thresholds and validates footprint row grouping; executed prices may be finer than that order-entry tick. Row labels are lower-bound bins, not replacement trade prices.
6. Sequence is the order authority; same-time executions remain distinct. A repeated retained execution ID with identical fingerprint is ignored; conflicting duplicates, non-increasing sequences and backwards time are refused. Bounded dedup cannot validate arbitrary old repeats; the caller must reconcile them from an authoritative checkpoint.
7. OHLC, base/quote volume, signed delta and extrema, cumulative source totals, per-price buy/sell values, UTC-day summaries and optional size/session statistics are updated consistently. Cells and day state are bounded; capacity refusal is explicit.
8. A checkpoint includes direction, current candle/cells, ordinal, sequence/time, dedup fingerprints and source totals. Restore validates before adopting state (`engine.ts:110–114`, `checkpoint.ts`). A checksum alone is not financial validation.

These are plausible TRev rules, not verified exact Exocharts rules. The repository's external reference does not define every execution-assignment/overshoot detail. No reference-stream parity test was found. The product should document its own semantics and avoid an exact-equivalence claim.

## Identity and domains

The inner candle ID uses source + aggregation spec + first execution (time bars use bucket start). Canonical wire identity adds source epoch, tick size and historical anchor (`FE src/aggregation/wire.ts`, BE `aggregation-build.ts:72–75`). Renderer coordinates are separate from UTC timestamps: canonical ordinals or execution-order positions place event candles, while real open/close times remain available for crosshair/session/indicator semantics. Drawing anchors preserve event identity rather than invent timestamp uniqueness (`FE src/aggregation/candle-domain.ts`, `drawing-anchors.ts`, `event-drawing-geometry.ts`).

The source anchor matters because TRev is path dependent. Starting from a different execution/direction can change all subsequent boundaries until a provable convergence. A deterministic session-only anchor is useful for immediate live-only display, but it creates a different domain. It cannot inherit canonical ordinals, CVD, VWAP prefix moments or saved drawing membership merely because prices later look similar.

## What v4, v5 and v6 actually implement

| Layer | Implemented authority and value | Limit / completion status |
|---|---|---|
| Reducer v4 / checkpoint v4 | Exact formation and financial state, shared frontend/backend implementation | Still the underlying reducer for all transports. Row geometry and optional statistics remain coupled. |
| Canonical transport v4 | Replay from a pinned complete source prefix, canonical ordinals and source totals, bounded snapshots/patches, ordinal segment paging | Requires complete initial prefix. `createAggregationBuild` refuses missing coverage. Retained checkpoints can extend after old raw data expires, but a missing unread prefix cannot be invented. |
| Certified transport v5 | Conservative convergence proof establishes a real suffix boundary without replaying the entire canonical prefix. Financial bars use local origin counters; global ordinal/CVD fields remain absent until an exact join is proven. | Does not prove the missing prefix, complete history or global session state. Bounded lookback may fail and fall back to canonical replay. A single-origin interface cannot represent every later origin transition. |
| Range transport v6 | Outer catalogue/scope/incarnation/revision around v5 financial frames; multiple retained origins, explicit pending/unavailable gaps, exact joins, suspended old forming candles and earlier-page selection | Implemented, bounded and useful, not globally complete. Four-origin/64 MiB limits, retained-prefix eligibility and bridge work remain. `coverage.complete` is intentionally false for certified frames. |
| Certified VWAP detail | Latest FE and staging `25ed532` support UTC-clipped session projections for the active certified origin | Local BE `03364cf` does not implement that certified detail. Current FE ignores event-VWAP viewport history demands (`execution-aggregation-service.ts:96–100`); outside-active-origin history remains unqualified. |

Relevant code: BE `aggregation-build.ts:18–28,60–112`; `aggregation-certified-task.ts:15–112`; `aggregation-certified-build.ts:10–61`; `aggregation-certified-catalogue.ts:4–54`; `aggregation-certified-owner.ts:60–185`; FE `aggregation/range-wire.ts:1–20`, `feed/execution-ranges.ts`, `feed/certified-candles.ts`.

Do not confuse transport version 5 with `AGGREGATION_BUILD_VERSION=5`, cache envelope version 7 or reducer version 4. They version different persisted/wire contracts. A replacement design must negotiate each explicitly.

### Certification, replay and bridging

`TrevConvergence` tracks conservative possible direction/opening states and only certifies a boundary when they agree. Its own comment expressly excludes global ordinal, CVD and VWAP authority (`BE aggregation-trev-convergence.ts:6–9`). The task begins near the source head, expands up to 200,000 IDs, retains compressed witness chunks, then financially replays the certified suffix in bounded pages (`aggregation-certified-task.ts:15,42–46,61–112`). This is not free: synchronous gzip/gunzip, JSON parsing, proof verification and a second financial reduction can occur after discovery.

The range owner may promote a fresh candidate when the active origin is more than 10,000 IDs and 30 seconds behind. It keeps a pending gap and suspends the old forming candle; bridges must prove the relationship before joining origins (`aggregation-certified-owner.ts:88–94,154–185`). Canonical ordinals and cumulative offsets are withheld until a valid join, rather than replacing local counters with apparently global values (`aggregation-certified-build.ts:39–43`). This is necessary correctness. The repeated multi-origin rescue machinery is partly a workaround for demand-driven catch-up and short raw retention; continuously maintained common streams should reduce how often it is needed, not remove the proof rules.

Range storage writes immutable proof/checkpoint/opening/join objects and segments before an atomic catalogue revision. Publication checks revision continuity, immutable origin binding and nonregressing horizons; prune only removes unreferenced known files (`aggregation-certified-store.ts:15–54`). Those rules should be retained. The cost of verifying, serializing and flushing them per quantum needs measurement and batching, not relaxed validation.

## Reuse versus replay in the current implementation

| User change | Boundary reuse now | Extra work / limitation | Target decision |
|---|---|---|---|
| Candle display/style, colors, line widths | Same formation spec | Some main-thread recomputation; no mathematical need for executions | Presentation-only revision; zero historical request |
| Candles ↔ Footprint | Server may reuse an existing compatible sibling | Separate FE groups/transport. Reducer already maintains cells even for candle-only job. | One formation lease, optional profile subscription |
| Coarser footprint row size | Yes if target is an integer multiple of retained finer row | Exact sums projected by `projectAggregationProfile`; no new boundary computation needed | Reuse fine sufficient profile; share projected tile |
| Finer or noncompatible row size | Not from coarse cells | New geometry job can replay raw data and repeat formation; expired prefix may be unavailable | Reuse immutable boundaries; replay only projection input if retained, else explicit unavailable |
| Trade Size class boundaries | Compatible existing class profile can reuse; otherwise another job | Current bucket totals cannot reconstruct arbitrary new boundaries | Fixed exact primitive distribution for admitted classes, or bounded projection replay; formation unchanged |
| Add/remove VWAP or other indicators | Some sibling reuse; local BE canonical VWAP can hydrate retained UTC summaries | Canonical hydration scans retained prefix; certified path differs by deployed version. Missing session prefix stays partial. | Independent versioned projection with explicit anchor/coverage |
| Viewport pan/earlier page | Existing rows/segments reused; not a fresh formation spec | Segment reads, exact validation, range backfill/bridge if missing; historical domain can have been evicted | Viewport index → immutable page; separate history priority |
| Session reset/calendar/source-price setting | Formation need not change | Session moments/price-source summaries must be sufficient; cannot infer an earlier unrecorded prefix | Projection identity carries session and calculation semantics |
| Workspace reload / return | Same persisted config and server job if still retained | FE group idle retention is short; backend TTL/eviction can remove derivatives; reopening may rebuild | Durable common product + bounded resident tail reuse |
| Different requested time range | TRev sibling keeps canonical anchor; time jobs include anchor | Discovery/paging and retention checks; no permission to reanchor silently | Stable formation domain; request range is demand only |
| Different TRev thresholds/tick definition | No | Genuine different formation stream | New spec/version; common presets premaintained, uncommon specs asynchronous |

Source: BE `aggregation-jobs.ts:112,116–159,194–240,303–319`, `aggregation-profile.ts:4–17`; FE `execution-aggregation-service.ts:67–83,153–156`. Reuse is more capable than “every setting always replays,” but materially less independent than a formation/projection architecture.

## Reconstruction of the 400–250 incident

The 2026-12-07 warm-cache receipt on worker `9120abc` and ARM64 client `3993079` records 97 HTTP 200 aggregation responses, no page errors and zero visible candles after 120 seconds. Progress moved from 1,681/81 to 165,681/163 records/pages; `observedThrough` still lay about 3h28m before the requested viewport. The canonical descriptor stayed at 258,000 incomplete records; failed jobs rose from zero to one, without an exposed cause (`FE docs/candle-aggregation-r1.md:1634–1661`, referenced failure JSON).

The observable cause of blank display was **replay had not reached the requested view**, not a rendering failure. The receipt does not attribute the complete 120 seconds among SQL, scheduling, reducer, validation or persistence, and “165,681 trades/120 s” is not a clean reducer throughput benchmark: it includes preexisting progress and shared jobs. From the captured deltas, approximately 164,000 new applied records over the gate is an end-to-end progress proxy only.

Later `f199736` adds a larger bounded certified read quantum and fair active-range scheduling. A smaller 32–19 cold run displayed 471 bars in 2.512 s and Footprint in 6.430 s; later warm earlier-page navigation added 500 bars in 3.583 s. A 400–250 run then received live candles and Footprint but failed the earlier-page assertion: 49 loaded candles added zero earlier keys (`docs/candle-aggregation-r1.md:1683–1768`). Later Spot paging/reload/reconciliation receipts improve that specific path further. None establishes first-ever cold 250–150/400–250 performance across markets or durable server-restart acceptance.

Current staging runs still newer `25ed532`; passive health alone cannot reproduce the old failure or certify its removal. The remaining structural problems—polling, geometry-coupled jobs, bounded lookback, serial persistence and disposable retention—remain visible in current source. G11 repeats the exact scenario with pinned revisions and strict cache preflight after the architecture changes.

## Indicators, persistence and unsupported combinations

Latest FE includes TRev Footprint, Totals, Trade Size, Daily VWAP, Market Conditions, OI, Multi-Venue CVD and Net Longs & Shorts pane paths (`aggregation/indicator-compatibility.ts:6–24`). OI/CVD sample actual close times and render on the event axis. Net positioning attributes observations by their actual interval end time. Their event-domain numeric outputs for native `chart-candles-v1` composition remain deliberately unavailable. Liquidations, liquidation map, Effort–Result, TPO/book heatmap/walls and other timestamp/session features must follow the actual compatibility matrix; a working custom-time adapter is not an event adapter.

Saved chart specs/presets and event drawings are retained independently from indicator templates. Unsupported instances should remain saved and show a reason, not be silently deleted or enabled on fabricated timestamps. Template and workspace migration must preserve exact source/spec/domain pins and exclude trading state/caches as existing contracts require.

## Future event aggregations

Formation/projection separation should support a common ordered-execution kernel interface, but each new algorithm requires an explicit semantic version. Volume, quote-volume, delta, tick-count and range bars are not interchangeable parameterizations of TRev. Before enabling one, fix threshold equality, whether crossing executions split or remain whole, overshoot, count granularity (aggregate record versus underlying matched trades), session anchor, zero/signed thresholds, duplicate handling and gap reset. This review selects **whole-execution assignment with explicit overshoot for the first extension**, consistent with current TRev, unless a separately named algorithm intentionally uses splitting. Never silently change counts when moving Binance aggregate trades to Hyperliquid individual trades.

Premaintain common TRev formation presets once per supported market, not every row width and indicator combination. Store closed boundaries/exact totals plus sufficient reusable primitive summaries; keep rare fine projections on demand with bounded input retention. Nine presets × two markets means 18 formation streams, not 18 × every geometry × every user. Their actual CPU/storage cost must be measured before enablement. This is the core decision carried into G04–G06.
