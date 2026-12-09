# Candle aggregation R1: implementation status and contracts

Status: **R1 remains incomplete.** The shared specification, selector and preset
persistence, native-compatible custom time composition, execution-backed candles
and footprints, stable event renderer domain, drawings, Totals, Trade Size,
Daily VWAP, Open Interest, Multi-Venue CVD, Net Longs & Shorts, Market Conditions,
Order-book Heatmap and Order Walls custom-time adapters, and ordinal segment
pagination are implemented. The read-only perpetual staging check reports
the aggregation worker at `f199736` and history API at `144971d`; the Spot
aggregation check reports worker `iqterminal-candle-aggregation:8cda869-36ed021c46d0`.
Actual Binance BTC perpetual and Spot execution evidence and local ARM64
development-client evidence are bounded below. A recent Spot earlier-page
replay also matches across workspace reload and was independently reconciled
against public aggregate trades. This does not establish an immutable frontend
release or full R1 acceptance.

Outstanding work includes fast first-ever initialization for the larger TRev
presets; the warm Spot first-visible result below does not establish cold
first-use. Remaining TRev indicator adapters, additional venue execution
sources, full historical/live replay and cross-reconnect equivalence beyond the
bounded 500-candle/250-Footprint client reconnect check, server-restart
durability for page caches and the requested cross-venue performance matrix
also remain open.
Later sections record incremental evidence chronologically: older
statements about missing deployment, transport or pagination describe their
original increment and are superseded by the deployed sections at the end.

## Repository investigation

Frontend:

- `src/feed/protocol.ts`: fixed `Interval` union, separate chart preset list, and a fixed millisecond duration table. `Series` combines interval and instrument; `Candle.t` is the identity throughout native reconciliation.
- `src/panel.ts`: native chart-header selector, persisted chart selection, indicator lifecycle, history demand and footprint consumers. Aggregation must remain separate from display type and footprint row price.
- `src/feed/native-candle-history.ts`: viewport requests, missing-slot traversal and cache seeding use fixed duration arithmetic and timestamp keys. Calendar months and execution-driven candles cannot enter this path unchanged.
- `src/feed/native-candle-state.ts`: stream/REST reconciliation uses timestamp-keyed version ledgers. Replacing `t` with an artificial timestamp would corrupt actual-time semantics.
- `src/chart/openalgo.ts`: renderer/index series, native candle/footprint handoff, countdown and viewport callbacks. The native timestamp domain must be bridged explicitly to stable execution-candle IDs before multiple same-timestamp candles are enabled.
- `src/feed/prepared-footprints.ts`: fixed-time prepared tiles, independent full-cell and analysis-summary caches, bounded history scheduler and revision validation. These policies must survive the extension.
- `src/indicators/templates.ts`, `src/workspaces/model.ts`, `src/workspaces/panel-storage.ts`: existing persistence boundaries; indicator collection templates intentionally exclude chart layout and execution state.

Backend inspected in the adjacent `iqterminal-server` checkout:

- `src/execution-rows.ts` defines bounded exact canonical execution batches with monotonic execution IDs, decimal prices/quantities/notional, instrument identity and event/received timestamps.
- `src/execution-checkpoint.ts` projects durable execution horizon, retention and explicit gaps.
- Existing execution store, checkpoint/journal, history reader, footprint materializer/publication and storage canonical partitions are reused. The new opt-in derived endpoint runs inside the existing footprint materializer and history gateway. No second collector, SQL schema/publication migration or deployment has been introduced.

## New contract

`src/aggregation/spec.ts` defines validated, versioned time and asymmetric trend-reversal specs, canonical identities, labels, all 24 requested time defaults and all nine tick-based TRev presets. Equivalent fixed durations share keys. Calendar months remain calendar periods. Unit aliases preserve the distinction between minutes (`m`) and months (`M`).

UTC fixed periods align to epoch boundaries; weeks align to Monday. Calendar periods count actual months from January 1970, not a 30-day duration. This also defines nonstandard multi-month alignment, such as seven-month periods. Missing buckets produce no fabricated candles. Display mode and footprint row width are not aggregation parameters. Materialized footprint identities additionally include normalized row price and native tick size.

## Explicit TRev reducer semantics

Reference: [Exocharts Range-Based Charts](https://help.exocharts.com/hc/en-us/articles/4406163805969-Range-Based-Charts). The reference describes separate trend and reversal distances, a larger trend distance in its example, and menu ordering as trend then reversal. It does not fully specify execution assignment across gaps. No ratio constraint is imposed here; neither the presets nor either independently editable parameter establishes exact Exocharts parity.

The isolated reducer in `src/aggregation/engine.ts` currently implements these explicit rules:

1. Every candle opens at its first actual execution. Initial direction is unknown until the first distinct execution price. Later candles inherit the last established direction.
2. Thresholds are measured from the developing candle's opening price. In the established direction use continuation distance; in the opposite direction use reversal distance. Reversal switches direction. Equality crosses the threshold.
3. The crossing execution belongs entirely to, and closes, the current candle. The next execution opens the next candle. No trade is split or assigned twice.
4. Overshoots retain the real execution price. A gap can close at most one candle per execution; no synthetic intermediate candles or prices receive volume.
5. Same timestamps are ordered by canonical execution sequence. Event candles have stable source/spec/first-execution identities and independent logical ordinals, opening and closing timestamps.
6. Retained exact duplicates are ignored. Conflicting duplicates, decreasing sequences and backwards execution times throw before changing state. Older duplicates outside the bounded ledger require authoritative reconciliation. Reordering is a caller-owned source concern, not an undocumented reducer sort.
7. Price, quantity, quote notional, directional totals and per-price cells use exact decimal arithmetic. Footprint grouping uses the instrument tick grid. Quote delta uses supplied execution notional.
   Absolute quote-distance thresholds may lie between native ticks. Executed prices can also be finer than the order-entry tick, as supported by the incumbent footprint path; those real prices are retained. The native tick scales tick-based thresholds and footprint grouping, without rounding actual executions onto it. The first actual crossing retains its real traded price, without volume at the mathematical threshold.
8. Cell and duplicate state are bounded. Capacity refusal is atomic; it never silently discards executions or presents truncated cells as complete.
9. Versioned reducer checkpoints retain current candle/cells, direction, ordinal and execution horizon. Restore accepts an unknown decoded payload and validates exact fields, source/aggregation/grouping identity, cursor and duplicate order, OHLC/grid/boundaries, candle position, threshold state, footprint totals and retained execution contributions before publishing any state. Invalid restores leave the running reducer unchanged. Durable server envelopes still need independently bound provenance, checksums, source epochs, canonical coverage and historical anchor policies; reducer validation does not establish those.

## Validation performed

Fifteen deterministic tests exercise spec validation, defaults, UTC weekly/monthly/leap-year boundaries, equivalent duration keys, equality, continuation and reversal, overshoots, same-timestamp identities, duplicate conflicts, out-of-order refusal, atomic cell bounds, exact OHLC/quantity/notional/cell reconciliation, executions finer than the order-entry tick and checkpoint replay equivalence.

Eight additional checkpoint cases exercise untrusted JSON round trips, atomic malformed-state rejection, footprint/cursor reconciliation, UTC boundaries including the epoch-crossing week, bounded duplicate eviction, canonical scientific decimal strings and replay at every split of a repeated-timestamp/gapped-price stream. Validation is linear in the retained cells and duplicate window. These are deterministic reducer tests, not durable storage or live reconnect acceptance.

This is deterministic reducer evidence only. No Exocharts reference-stream comparison, genuine-venue aggregation acceptance, load benchmark, staging deployment or foreground Pi measurement has been performed.

## Remaining R1 work

- Integrate shared spec and stable candle identity across frontend/backend wire contracts, native history, chart persistence and all subscription/cache identities.
- Implement bounded canonical execution queries, deterministic historical anchors, validated durable checkpoints, on-demand derived caches, progressive pages and historical/live reconciliation using existing storage infrastructure.
- Supply ordered executions for second intervals and custom footprints. Native/lower-level time-candle composition is integrated; execution coverage and venue-specific availability still require acceptance.
- Complete selector integration with the TRev worker path. Compatible custom time selection and its workspace/template persistence are integrated.
- Bridge execution IDs and logical ordinals into the renderer while retaining real opening/closing times for crosshair, drawings, synchronization and session semantics. Disable time countdown for TRev.
- Complete the required trade/time/session indicator adapters. All installed native definitions are classified and incomplete combinations are blocked explicitly; this is not full TRev indicator support.
- Complete realistic replay integration tests, browser checks and cold/warm/pagination/switching/latency/transfer/memory measurements across available Binance, Hyperliquid and Lighter sources, plus resource-constrained-client acceptance. A production frontend is deployed to staging; that deployment alone does not satisfy these acceptance gates.

No incomplete combination is silently enabled. There are no benchmark or production-readiness claims for the requested R1 at this stage.

The sequenced follow-on checklist and acceptance gates are tracked in
[`candle-aggregation-r1a.md`](candle-aggregation-r1a.md). R1A remains part of
R1; it is not an acceptance claim or a scope reduction.

## Preset persistence and source planning progress

`src/aggregation/presets.ts` implements a bounded global preference repository with optional instrument overrides. It seeds all 33 requested presets and familiar time favourites. Add/edit/duplicate/delete/reorder/favourite operations preserve instance identity, validate before publication, and retain the previous session state if storage refuses a write. Invalid saved data is reported without overwriting it. The chart-header selector consumes this repository, including storage-event refresh across charts.

`src/aggregation/source-plan.ts` selects native candles or the coarsest aligned lower-level candles from supplied venue capabilities. It refuses upsampling and requires ordered executions for TRev and execution-derived statistics. Historical and live-only availability are distinct. Its bounded linear lower-candle projection keeps leading, interior and trailing missing source coverage explicit and never manufactures empty candles. The dedicated worker consumes this plan through `AggregationMarketService` for compatible native-candle compositions.

Additional deterministic tests cover preference CRUD/reload/isolation/capacity/storage refusal and source planning/composition/missing coverage. No new user-visible aggregation is enabled by these modules alone.

## Selector and header integration progress

`src/aggregation/selector.ts` and its token-based stylesheet provide grouped time/TRev choices, compact toolbar favourites, custom period/unit and tick/price editors, effective tick-distance previews, preset editing/duplication/deletion/reordering, global/instrument scopes, native modal keyboard focus, arrow-key navigation and Escape dismissal. The chart header uses this selector for native intervals and compatible composed time intervals; a damaged preference document leaves the incumbent native control available and preserves saved bytes. Availability reasons keep unfinished data combinations disabled rather than sending invalid requests.

The component caches its toolbar presentation to avoid recreating controls on unchanged chart metadata updates, responds to narrow chart widths with a disposed ResizeObserver, and disposes window listeners and its modal when the chart closes. Browser helpers now operate the visible selector instead of the replaced native dropdown. Existing native intervals and compatible custom time selections persist in the workspace schema. TRev configuration can be retained, but its execution-backed chart path remains gated.

The isolated UI browser fixture exercises time and TRev preset CRUD, favourites, tick-distance descriptions, keyboard navigation, narrow layout and disposal. Separate native-chart checks exercise actual interval changes, source candle spacing, reload persistence and dialog disposal. These are deterministic fixture checks, not live venue or staging aggregation acceptance.

The header integration currently passes 48 focused aggregation/preset/source/layout/indicator tests and build/typecheck. UI browser checks pass preset CRUD and keyboard/narrow-layout behaviour, header-to-native-feed fixture interval switching with verified candle spacing and reload persistence, no subscription changes from favourite edits, chart-tab keyboard ownership/reordering/reload, and selector cleanup. These counts describe this increment only; they do not satisfy the remaining execution aggregation, cross-venue historical handoff, staging or performance requirements.

## Worker composition integration

`Series.aggregation` carries the validated versioned spec independently from the legacy native adapter interval. Semantic candle identities use the aggregation spec rather than that adapter interval; equivalent legacy durations retain existing keys. Derived candles include a stable instrument/spec/bucket identity, actual bucket ending time and explicit lower-source coverage counts. These counts describe native OHLCV coverage, not execution or footprint coverage.

`src/feed/aggregation-service.ts` subscribes internally through the incumbent `MarketService`; it creates no exchange connections. Equivalent derived requests share one projection, and ordinary charts can share its native source. Worker-internal subscriber identities never escape to the client. Historical pages use the existing native history adapter and shared history scheduler with consumer-specific cancellation. A changed view cancels only that consumer; stale responses cannot mutate its replacement. Repeated ready, pending or failed demands do not initiate repeated reads; failures require an explicit retry.

`src/aggregation/time-composer.ts` applies cumulative native replacements, recomputing only affected target buckets. It validates a batch before mutation and retains at most 5,000 source candles per projection, preferring whole live buckets and then visible historical ranges. Evicted source revision hints and empty target buckets are released. Partial target coverage remains explicit. The service bounds projections and consumers to 32 each; unsupported execution-derived paths report unavailability instead of using the legacy adapter interval.

Deterministic tests cover shared sources, canonical identities, revisions and corrections, atomic refusal of malformed batches, bounded source/consumer state, independent cancellation, stale responses, repeated demands and explicit retry. The dedicated-worker browser fixture verifies two equivalent 7-minute requests share the existing source, source and derived live volumes reconcile, internal identities do not leak and unsupported TRev/footprint requests fail explicitly. This is fixture evidence. TRev chart integration, durable derived caches/checkpoints, live venue acceptance and performance benchmarks remain outstanding.

## Configuration and template aggregation identity

The chart configuration, layout validator and indicator collection template parser retain a valid versioned aggregation spec independently from display mode and footprint grouping. Invalid versions are rejected at strict layout/template boundaries; chart configuration repair drops an invalid aggregation while retaining a valid legacy market and interval. Existing fixed timeframe templates continue to select that timeframe, clearing a previous custom aggregation. Market-only templates preserve the target chart's selected aggregation. Explicit aggregation templates retain the actual spec through storage, reload and instance remapping, and the template manager displays its compact interval label.

Equivalent native intervals now share footprint cache identities even when represented by a different legacy adapter interval. Compatible time candles now use the actual aggregation for their selector, chart title, script context, history demand and drawing/indicator visibility. Seconds and TRev remain gated until their ordered execution paths are integrated.

## Time chart and visibility integration

`aggregation/selection.ts` resolves the actual selected spec and a compatible native adapter independently. For example, 7m uses 1m source candles, 20m uses 5m, 45m uses 15m and calendar months use 1d. Native intervals continue through the incumbent data path. The legacy native identity path avoids repeated spec scans. Market changes retain the actual requested aggregation when the destination can compose it.

`aggregation/time-domain.ts` provides fixed-duration detection, actual calendar navigation, constant-time bucket counting and closed-bucket viewport alignment. Renderer extrapolation outside loaded time candles uses these boundaries. Calendar countdown/elapsed duration uses the actual developing month's start/end. A TRev context disables the time annotation; TRev logical identity rendering remains separate unfinished work. Fractional viewport coordinates are snapped before worker reads.

Visibility schema v2 covers seconds, minutes, hours, days, weeks, months and a separate TRev eligibility flag. Numeric min/max periods support custom intervals. Full legacy v1 defaults migrate to unrestricted visibility; explicitly restricted v1 settings retain their minute/hour ranges and disable new families. Fixed-duration lower/higher shortcuts compare durations across units. Calendar-month shortcuts compare months only. Manual visibility is never rewritten by eligibility. Shared settings controls, indicator/drawing templates and journal marker configuration use this model.

The worker reports missing target slots, partial source coverage, failed reads and bounded source capacity through the existing history progress contract. It neither fabricates missing bars nor presents partial native OHLCV as complete execution history. Calendar and arbitrary-interval history use the same bounded source projection; no derived-data durability is claimed yet.

## Indicator audit and current compatibility

`aggregation/indicator-compatibility.ts` classifies every installed native registration; a registry-coverage test prevents newly registered definitions being omitted. This table describes current integration, not final R1 acceptance. Incomplete paths keep saved instances/settings, release their data consumers, and display a compatibility reason. Native-interval behavior is retained.

| Indicator | Source/time semantics | Custom time integration |
| --- | --- | --- |
| EMA and Volume scripts | Candle counts and actual candle OHLCV | Integrated; receives selected aggregation and context |
| Binance depth-band script | Timestamped book samples projected onto candles | Uses selected time bucket boundaries; venue eligibility remains authoritative |
| Composition SMA | Candle-count window over a declared output | Integrated; unavailable source outputs remain unavailable |
| Journal | Actual observation timestamps | Capture retains aggregation and actual visible ranges; event marker queries and context anchors use observed UTC time |
| TPO, session levels and opening ranges | Session/timestamp, independent one-minute history | Integrated; source requests explicitly clear the displayed aggregation |
| Trade Bubbles | Actual execution timestamps/prices | Independent execution clock retained |
| Footprint, per-candle profiles, POC/value area/imbalances | Ordered trades assigned to candles | Shared execution transport and renderer integrated; bounded source availability remains explicit |
| Footprint Totals and delta flips | Candle execution statistics; UTC extrema retain sessions | Integrated for execution-backed time/event profiles; anchored CVD, calendar/candle adjacency and observed UTC day parts |
| Trade Size | Trade classification projected onto candle windows | Execution-backed time/event projection integrated; source availability remains explicit |
| Multi-Venue CVD | Signed executions with actual session/reset times | Cumulative values sample at actual custom-time bucket ends; source coverage and reset periods remain explicit. Event/TRev remains blocked. |
| Open Interest | Timestamped observed levels | Custom-time candles sample at the selected bucket end; event/TRev candles sample at each candle's actual close and render on the ordinal axis. Source times and gaps remain explicit; chart-candle numeric outputs and script composition stay unavailable on event candles. |
| Net Longs & Shorts, legacy per-side records | Timestamped OI intervals and optional trade flow | Combined indicator projects retained intervals onto custom time buckets; event/TRev candles attribute each interval to the candle that owns its real attribution time and render on the ordinal axis. Gaps and unavailable intervals remain explicit; legacy records migrate normally |
| Daily VWAP | Session-based candle-volume price proxy | Execution-backed time/event UTC-clipped segments integrated with explicit source-prefix coverage; see generation 4 contract below |
| Liquidations | Reported-event timestamps and notional | Custom-time histograms use selected UTC bucket edges; TRev projection remains blocked |
| Liquidation Map | As-of exposure snapshots and source freshness times | Actual availability/freshness intervals project through the selected custom-time axis; TRev remains blocked |
| Effort–Result | Execution windows, outcome events and signed points retain actual timestamps | Integrated for custom-time charts without changing detector windows or execution subscriptions; TRev remains blocked |
| Market Conditions | Candle-count metrics plus duration/annualized volatility | Custom-time and TRev candles use selected candle identity/order, observed close times and explicit coverage; source gaps reset warmup |
| Order-book Heatmap and Order Walls | Actual book sample times and wall lifetimes | Custom-time bucket projection and viewport padding integrated; TRev remains unavailable |

The Footprint runtime, Trade Size, Daily VWAP, Market Conditions, Open Interest,
Multi-Venue CVD and Net Longs & Shorts adapters accept TRev observations with
stable IDs/ordinals, actual close times or the event axis. Other TRev runtime
indicator adapters remain gated pending their actual time/candle semantics. The
interval selector remains gated for TRev while broader integration is
unfinished. Dynamic script inputs retain real timestamps; this audit does not
claim verification of arbitrary user-authored script semantics or exact
Exocharts behavior.

Staged native-source composition borrows the existing `StagingFeedService` subscription and `NativeCandleHistory` viewport owner through `AggregationNativeReader`. It does not open a parallel public feed or bypass native history validation. Source stream/read versions remain separate from incomparable REST receipt and exchange event clocks. Provisional archive presentation is not promoted into complete derived candles. Each historical read releases only its own native consumer; internal readers never reach the UI. The incumbent 60-second staged history timeout and direct native routes for 30m/1d are retained. Direct/fixture native sources continue through `MarketService`.

## Current validation boundary

- 224 focused unit/integration cases pass across aggregation, presets, native history/reconciliation, staged source sharing, script context/composition, templates, visibility, journal capture/restore and incumbent feed services. The staged source integration uses an explicit local transport fixture and verifies one shared native socket and cache, independent historical consumers and release.
- Four dedicated-worker/chart browser fixture cases pass: source sharing and volume reconciliation, custom 7m creation/reload plus 45m/calendar selection, actual Volume/EMA output reconciliation at 20m, and native selector/reload preservation. Drawing and indicator visibility browser checks separately exercise no-op settings, restrictions, reload and responsive controls.
- Typecheck and Vite build pass. Existing chunk-size/static-versus-dynamic-import warnings remain; this is not a measured rendering-performance result.
- The opt-in `staging-custom-time-aggregation.spec.ts` performs real-source checks with no fixture fallback. Its initial attempt timed out before custom selection: the existing native Binance chart received history but reported expired stream heartbeat. Read-only probes confirmed a live execution collector, 1,000 current native REST candles and direct native WebSocket packets through the current tunnel. The local Vite WebSocket proxy did not complete the same handshake, including after a development-server restart. No live custom-aggregation, deployed-release or staging performance pass is claimed from this attempt.

Remaining R1 acceptance includes real-source replay and reconnect reconciliation, execution-backed seconds/TRev/footprints, the required indicator adapters, stable event-candle renderer identity, bounded durable caches/checkpoints, cold/warm/switch/pagination/network/memory benchmarks across the requested venues and a deployed staging browser run. These remain R1 work, not work silently deferred to R2.

## Execution-derived server integration in progress

The server now synchronizes the same spec, reducer and checkpoint validator from this checkout using `iqterminal-server/ops/sync-aggregation-contract.mjs`; `--check` detects drift. The only transform adds NodeNext import extensions. Both environments use pinned Decimal.js 10.6.0 with its MIT notice retained.

`iqterminal-server/src/aggregation-build.ts` consumes exact-string pages from the existing footprint execution reader. It retains the existing canonical `FINAL`, source scope, watermark, ID ordering and 2,000-row/1 MiB query bounds. A page advances atomically. No independent collector, raw-trade browser transfer or SQL publication table is added. Time history can mark a nonempty candle closed through confirmed source coverage without adding a synthetic execution. Output IDs include the source epoch and, for TRev, its persistent initialization anchor.

`AggregationJobs` runs one such quantum alongside the existing footprint materializer. It retains at most eight on-demand geometries, 500 closed candles plus a developing candle, 18,000 cells and 8 MiB of serialized state per geometry. Disposable derivatives have a one-day idle TTL and LRU eviction. Checksummed, atomically written checkpoints reopen under an independently configured source epoch; other epochs are not adopted. Warm extensions query only unread time/ID tails and can continue after already-processed raw data leaves retention. Newly reported gaps or missing unread retention refuse the result. Requests are serialized and bounded to 32 pending commands; jobs receive round-robin quanta. Ready polls avoid rewriting checkpoints except for coalesced idle-use metadata.

The existing history gateway proxies `/v2/history/aggregation` through its historical admission slots to the market-local footprint materializer. The route is opt-in while integration/benchmarks remain incomplete. It shares existing disk headroom and background SQL admission. Current viewports build only the observed source prefix and report the missing future tail explicitly. Internal wire parameters do not add chart settings UI.

This is not complete historical pagination or live chart acceptance. The current bounded cache reports discarded older candles rather than claiming full coverage; indexed checkpoint segments for backward pagination are still required. First-use TRev initialization scans from its explicit continuous retained source anchor, so fast initial loading still needs measured checkpoint/warm-start work. The footprint adapter, other venue execution sources, real-source/staging replay and requested performance matrix remain R1 work. Server operator details and test boundaries are in `iqterminal-server/docs/candle-aggregation-r1.md`.

## Stable candle identity and renderer domain

`Candle` retains its actual opening millisecond timestamp and adds optional event ordinal, stable aggregation ID and actual closing millisecond timestamp. Time candles keep their existing timestamp identities. Event reconciliation, patch coalescing and the actual panel merge use stable IDs and ordinal order, so multiple candles sharing timestamps do not overwrite one another. Identity/ordinal collisions and mixed-domain batches require an explicit source reset; they do not partially mutate a valid batch. Existing cache and patch queue bounds remain 5,000 and 512 respectively.

`aggregation/candle-domain.ts` is DOM-free and bounds its renderer mapping to 5,000 records. It maps event ordinals to private numeric axis coordinates, while actual times stay in the source records. These coordinates are not UTC timestamps and must not be exported or reused as time-based indicator inputs. Axis/grid labels and primary candle readouts project back to actual zoned time; fractional seconds retain milliseconds. The event countdown is disabled. Source event viewports emit ordinal demands plus a real observed-time envelope, separately from native time-history demand. No event interval duration or future trade time is guessed.

Prepending history retains ordinal anchors. Stored in-process view anchors carry their domain/context, preventing a native epoch-time window being applied as event ordinals. Time chart whitespace navigation now uses a matched fixed/calendar forward and inverse mapping, so sparse-to-dense loading preserves absolute views. Disposal clears the renderer mapping and candle arrays.

The dedicated browser fixture renders 32 same-timestamp candles in the actual chart, checks uniform logical geometry, correct crosshair ID/readout, millisecond closing/opening readouts, history-prepend stability, developing updates, ordinal viewport routing, native-mode restoration and disposal. This is explicit fixture evidence, not a live TRev or performance acceptance result. Custom time selection and Volume/EMA browser fixtures remain separate regression checks.

For this increment, 96 focused cases pass across 12 files covering identity/domain/panel merges, native reconciliation/services, calendar navigation, footprint view anchors, return-to-present, axis grid, market selection and wall lifecycle/warm caches. All three event/custom-time/Volume-EMA browser fixture cases pass; the final event-only rerun also verifies the ordinal viewport callback. Typecheck and Vite build pass, with the incumbent import/chunk-size warnings. Browser timing under the development harness is not an FPS, latency or cold-load acceptance benchmark.

The selector still gates TRev until drawing coordinate persistence, chart synchronization and compatible indicator/footprint projections are integrated. Native library drawing/script/export APIs still see the renderer's numeric domain and need those adapters; a visual fixture pass does not establish their correctness.

## Execution aggregation worker transport

`feed/execution-aggregation-service.ts` now connects explicit execution-backed candle subscriptions to the existing aggregate history route inside the dedicated worker. Compatible native/composed time intervals retain their existing service. Execution support is currently restricted to the incumbent Binance BTC spot/perpetual source, explicitly enabled staging mode or explicitly selected development fixtures. Unavailable sources fail with a retryable user action; fixtures never replace connectivity failures.

The shared versioned wire contract and decoder validate source/specification, epoch/anchor identity, exact decimal values, actual timestamps, candle order, coverage, continuation cursors and optional footprint reconciliation before worker publication. The reader has an explicit 8 MiB response ceiling; existing history readers retain their 4 MiB ceiling. Candle-only responses omit profile cells. Compatible coarser profile requests reuse observed cells without changing candle identities or synthetic volume.

The worker shares at most eight canonical groups and 32 clients per group, retains at most 5,000 candles per group, and keeps at most four idle groups for ten seconds without polling. Cancellation follows subscription/window ownership; stale responses cannot mutate replaced windows. Transient failures back off, source epoch changes reset the renderer domain, and reconnects use verified source cursors. Polling uses existing historical admission and does not consume a privileged current-data reserve. This is not yet a measured live latency guarantee. Historical time windows have bounded demand sharing; event ordinal pagination and viewport coverage memoization remain unfinished.

Diagnostics expose decoded response bytes, requests, changed candle counts and worker validation/apply durations. Server reduction timings exclude SQL/network latency. No such counter is a substitute for the requested real-market benchmark matrix. Ready incremental responses omit previously confirmed closed candles, and candle-only responses avoid traversing retained profile cells. Server health reports accounted cache bytes without serializing each profile on every poll.

The latest focused frontend run passes 77 tests across ten files, with typecheck/Vite build passing. The server aggregation suite passes 25 cases. The dedicated-worker browser fixture separately verifies two raw subscribers plus the actual panel share one group, same-timestamp candle retention, incremental append, epoch reset and restoration to native candles. These are explicit fixture checks using programmatic selection; the public selector remains gated and no deployed or real-venue acceptance is inferred.

## Ordered intrabar delta statistics

Execution candles now retain exact `minDelta`, `maxDelta`, `minQuoteDelta` and `maxQuoteDelta` along the ordered observation path, including the initial zero. Quote statistics use observed execution notional, never grouped row price multiplied by quantity. The crossing execution updates these statistics once in its closing candle; the next candle starts a new path. The footprint transport/rendering bridge consumes these statistics. The Totals adapter described below consumes these exact ordered-path statistics.

Reducer checkpoints, execution wire payloads, domain identities and disposable server derivatives used generation two for intrabar extrema; the source/session-statistics increment below advances them to generation three. Saved aggregation specifications, presets, workspaces and templates remain version one and retain their selected intervals. Older owned cache envelopes are discarded and rebuilt from available canonical executions; missing retention is reported rather than inventing historical statistics from final delta.

Checkpoint restore reconciles exact extrema against all retained executions. If the candle's first execution is retained, the entire path must match. With a truncated duplicate window, its implied starting delta and every retained suffix observation must fit the persisted extremes. Both checkpoint and wire validators also check joint reachability against buy/sell totals: separately plausible minima and maxima can still be impossible together. A checksum validates file integrity; it does not replace these financial checks or prove unavailable source history. Closed cached candles receive the same wire-level financial validation before warm use.

Focused validation for this increment passes 47 frontend cases across five files and 27 server cases. Both typechecks/builds and the native/execution dedicated-worker browser fixtures pass. It includes hand-calculated asymmetric quantity/notional paths, threshold and UTC boundary assignment, tiny quantities/zero quote notional, exact replay at every split, truncated-window restores, malformed extrema, obsolete cache regeneration and semantic corruption under a recomputed checksum. Exhaustive unit-sized trade paths through seven executions independently check the reachability constraints. These are deterministic correctness checks, not market performance measurements.

## Execution footprint transport and rendering

`ExecutionAggregationService` now also owns custom execution footprint subscriptions. Profiles share its canonical market/aggregation identity, cancellation, reconnect cursor, historical scheduler, explicit retries and eight-group/32-client bounds. A footprint group adds its independently selected price-row grouping; candle-only subscriptions keep their thin response contract. Native footprints retain their incumbent owners. Unsupported or disabled execution sources report an explicit failure, including in fixture mode unless an execution fixture was selected deliberately.

`feed/execution-footprints.ts` projects already validated exact execution profiles into the incumbent `FootprintBar` contract. It preserves actual opening/closing milliseconds, stable candle IDs and event ordinals. Buy quantities map to ask cells and sells to bid cells; quote values use observed notionals. Each group retains at most 300 whole profiles, 18,000 cells and 8 MiB of comparison signatures. It evicts whole older profiles rather than partial cells, reporting capacity limits and the retained ordinal boundary. The bounded tail is not yet the required arbitrary historical pagination implementation.

Delivery uses the existing generation/batch acknowledgement protocol. At most one current-generation batch is in flight; further updates coalesce by stable candle identity. Initial/new-subscriber snapshots and domain resets retain current data; incremental responses send changed profiles, and unchanged source snapshots stay quiet. Suspending the final consumer drops pending delivery and stops polling under the existing idle-cache policy. Retired-generation acknowledgements cannot release current delivery.

Panel caches retain real UTC seconds. Only renderer-owned copies use consecutive event coordinates in their private `time` field; original millisecond timestamps and first/last execution identities remain attached. Renderer readouts map through `CandleDomain`, and cell tooltips resolve the stable ordinal before formatting the actual timestamp and aggregation label. Footprint patch retention uses ordinals when timestamps coincide. Both worker and panel reject identity/ordinal conflicts before publishing a valid patch prefix. Overlapping historical/live responses compare the actual last-execution cursor: an older prefix cannot roll back newer quantities or confirmed closure. An older empty snapshot cannot delete a developing candle with a newer execution at the same timestamp. Existing native timestamp behavior remains intact.

The public interval selector still gates seconds/TRev until capability-aware selection, drawing/synchronization and the remaining indicator/history adapters are complete. Programmatic fixture selection is not a claim that these controls are released. Footprint Totals remains explicitly gated on custom aggregation until its summary adjacency, delta-flip and UTC/session adapters are implemented; this bridge does not silently reinterpret them using the native carrier interval.

Focused unit/integration checks pass 43 cases across seven files, including actual panel merges, slow-consumer coalescing, retries/cancellation, grouped source sharing, same-timestamp retention, older historical/empty-snapshot handoff and a 20,000-trade two-window cell bound check. The dedicated-worker browser case verifies actual footprint columns, numeric stats, pointer-hit/cell tooltip timestamps, per-candle delta-profile presentation without resubscribing, incremental totals, epoch reset and native-mode restoration. Its saved dark fixture image is `artifacts/candle-aggregation-r1/execution-footprint-fixture.png`. Native worker, execution-candle, return-to-latest and desktop/narrow dark/ivory tooltip cases have separate regression coverage. The tooltip helper was updated to the incumbent shared settings labels and recalculates pointer geometry while resize layout settles. These checks use deliberately selected fixtures. Real-source/staging acceptance and requested performance benchmarks remain outstanding.

## Source-prefix CVD and observed UTC day statistics

The shared reducer now retains exact source-prefix quantity/quote volume, signed deltas and observation count. Each candle carries its cumulative base/quote delta endpoint. These counters follow accepted executions through candle closure, duplicate reconciliation, retained-candle eviction and checkpoint warm starts; they do not restart at the visible footprint slice. Their scope is the explicit source initialization anchor, not an all-time financial or session-reset CVD claim. Time-history jobs may have different anchors. The Totals bridge below aligns their CVD endpoints only through matching observed execution endpoints.

Each footprint also carries observed UTC day parts with actual first/last execution times, observation counts, high/low prices and stable first-touch execution identities/times. A candle crossing midnight can therefore contribute different extrema to its real UTC days. Tied timestamps retain ordered first touches. Empty days and synthetic price observations are not inserted. This source data is required for the Totals UTC-extrema adapter; it does not turn a partial loaded history into a complete market day.

Generation-three checkpoints validate source counters against the retained execution suffix and exact developing-candle endpoints. Day parts reconcile count, price range, opening/closing identities, UTC boundaries and retained first touches. The wire decoder binds prefix counters to progress, consecutive CVD endpoints, the final applied endpoint and profile day-part identities. Closed cached bars receive the same financial/day validation on reopen. Integrity/provenance boundaries remain explicit: a checksummed cache is not proof of unavailable source history.

Both server derivatives and worker profile buffers retain at most 18,000 observed day parts, in addition to existing candle/cell/byte bounds; a reducer refuses a further day part before mutating its source cursor. Candle-only responses omit day/profile arrays and never traverse them. Profiles carry their CVD anchor and day metadata through the existing dedicated worker, with no additional collector, exchange connection or SQL query family. Recognized generation-one/two derivatives cannot seed these missing statistics and rebuild on demand from available canonical data.

Validation passes 70 frontend cases across eight files and 30 server aggregation cases, both typechecks/builds, the shared-contract drift gate and both execution-candle/footprint browser fixtures. New deterministic checks cover a 7m candle spanning midnight, event candles spanning midnight, first touches at tied timestamps, source CVD after 502 discarded candles and a raw-TTL warm extension, all checkpoint splits, malformed but checksummed cached statistics, old-generation regeneration, the 18,000-day-part bound and thin candle-only responses. The following increment integrates Totals summary/domain/session rendering; real-market replay, staging and performance acceptance remain R1 work.


## Execution Totals adapter

Footprint Totals now consumes the existing execution profile subscription for custom time and Trend Reversal aggregation, including conventional-candle display with Totals independently enabled. No additional collector, request family or raw-trade transport was introduced. Native timeframes retain their existing sources. Source availability remains explicit; enabling the indicator does not enable the still-gated public seconds/TRev selector or add other venue execution owners.

The worker retains at most 512 cell-free analysis summaries independently of its 300 dense profiles, preserving actual opening/closing times, stable identity, ordinal, execution cursor and validated coverage. The renderer projects event summaries to consecutive ordinal coordinates; equal timestamps never collapse. Delta-flip predecessor and reference windows count actual aggregation candles. Custom time adjacency uses real UTC boundaries, including variable calendar months; missing intervals remain missing. The baseline cache includes the aggregation domain and invalidates affected following candles through the same boundary function. Event preview uses the confirmed observed execution prefix without inventing a future close time or coverage gap. Stale/offline status revokes previews without declaring a candle closed.

CVD has an explicit, fixed source initialization anchor for the chart subscription. Different history-job anchors are aligned with exact decimal offsets only when the same candle has the same final execution endpoint in both prefixes. Contradictory bridges fail validation before changing counters. Disconnected history shows an unavailable value until a verified overlap connects it; price changes or visible-slice sums cannot fill missing execution deltas. At most 64 offsets and 512 lightweight endpoints are retained. A bounded anchor eviction may make disconnected history unavailable again. The tooltip identifies the anchor and disconnected scope. These counters do not claim all-time or session-reset CVD and remain distinct from the Multi-Venue CVD indicator.

UTC volume-row extreme markers consume each profile's observed day parts, including different days inside one straddling candle. First touches retain logical execution order when timestamps tie. They describe loaded observed executions, not a complete market day. Candle OHLC from the displayed aggregation cannot substitute for missing session data. Native-day markers continue to use their incumbent loaded native candle history. Volume, delta, ordered intrabar extrema and observed source-record counts retain their original financial meanings; only display CVD is replaced with the aligned source counter. OpenAlgo's numeric stats type uses a non-finite unavailable sentinel, which the existing pane renders as a dash and its tooltip as N/A.

Focused validation for this increment: 70 unit/integration cases across ten files pass. Both native Totals browser cases also pass after updating obsolete dialog selectors to the incumbent shared settings tabs and controls. The new actual-worker/panel browser fixture verifies 23 equal-timestamp event columns, closed and live delta flips, source CVD preserved through panning, observed UTC marker days, actual tooltip dates and anchor scope, render-only settings without resubscription, and independent conventional-candle/Totals display. Its dark image is `artifacts/candle-aggregation-r1/execution-totals-fixture.png`. This is deterministic fixture evidence; deployed acceptance and real-source/performance measurements remain outstanding.


## Journal clock adapter

Public renderer methods now map a chart-axis coordinate to actual epoch milliseconds and an actual timestamp to a loaded candle's screen coordinate. Journal context-menu actions use the former, including integer-millisecond rounding for fractional native-time clicks. An event-whitespace point with no observed candle supplies no invented timestamp. Snapshots take the renderer's actual visible-time range; an explicitly unavailable range stays unavailable rather than falling back to the event axis. Saved snapshot/config schemas remain unchanged.

Journal markers on Trend Reversal charts query the existing indexed local journal repository using the observed UTC envelope and project each record through the candle domain. The marker lane subtracts the plot origin from container coordinates exactly once. A time-only record at a timestamp shared by several event candles selects the last observed candle at that timestamp deterministically; it does not invent distinct timestamps or claim a candle-specific identity absent from that record. Missing observation gaps and future whitespace do not receive markers. Native and calendar markers retain their existing covered-bucket logic. Marker bounds, query debounce, generation checks, disposal and the shared visible-chart scheduler remain in use.

Seventeen focused journal/model/restore/indicator-audit tests pass. A dedicated-worker browser fixture seeds a real local journal entry with an explicitly tiny test image, verifies actual snapshot/context/marker-query times, same-timestamp placement and keyboard entry activation. It does not claim a realistic chart-image capture or market connectivity. The existing native Volume/SMA capture-and-restore browser case passes separately; its obsolete Add SMA button selector now follows the incumbent shared OK control. Full event drawing-document persistence, synchronization/export adapters and deployed acceptance remain R1 work.

## Drawing coordinate and history boundary

The pinned OpenAlgo drawing patch now exposes an atomic per-document coordinate mapper. Native forced updates cannot serve this purpose: they copy the current point array into older undo snapshots. The new mapper instead stages each live, undo, redo, pending and untracked document separately, materializes queued native host patches, validates all results, then commits without a new history step. It preserves prices, pressure, IDs, groups, viewport drawings and external callback identities. It deliberately bypasses tool editing constraints. Active input cancellation occurs before this transaction; rejection republishes the cancelled model to native layers and chart state rather than leaving a stale drag or preview on screen. The existing main-engine ESM, including its price-axis patch, is byte-identical to the incumbent version.

`aggregation/drawing-anchors.ts` defines the host's bounded canonical anchor format and pure projection logic. Event references retain source domain, aggregation, candle identity, first execution, observed opening time, ordinal and logical offset. Canonical point times use UTC rather than renderer ordinals. Distinct candles at one timestamp keep distinct references even when their native-time projection collapses to one coordinate. Style edits retain references; actual point moves recapture only moved anchors. The mapper integrates with native history in deterministic tests so every prior authored move survives event/native round trips and deletion/undo.

Known fractional drawing positions interpolate between loaded opening-time coordinates for geometry only; no candle or execution observation is created. Future or unloaded positions without a known clock retain their explicit logical offsets and remain unresolved in a domain that cannot represent them. Returning to the exact source restores the original fractional/future position. A source epoch change requires a matching observed first execution for the same aggregation; it cannot silently select an ambiguous timestamp tie. Time-only legacy documents retain their UTC interpretation regardless of the chart selected while reading them.

Metadata uses at most 64 JSON string chunks of 4,096 characters, with a separate 256 KiB byte limit, 512 anchors and 64 source contexts. This fits the incumbent native clipboard sanitizer, including a 512-point brush; no sanitizer limit was weakened. Unknown versions, malformed identities and oversized metadata are refused without mutating the supplied document. Render eligibility caches the host-owned metadata array so painting and hit testing do not repeatedly decode a large brush.

Forty focused drawing/anchor/history tests and typecheck/build pass. The browser fixture separately verifies rendered event-axis points and actual toolbar undo/redo after coordinate remapping. This is explicit deterministic evidence. The host lifecycle bridge across instrument swaps, file storage, settings, clipboard, journal and native date/duration labels is still being integrated; this format and dependency API alone do not constitute full event-drawing acceptance or enable the public TRev selector.

## Drawing lifecycle integration

`chart/drawing-lifecycle.ts` now wraps the existing native controller and
instrument drawing store. The outgoing projector stays installed throughout
the synchronous instrument save/load; incoming canonical documents then
project into the target domain. Same-instrument interval changes map live and
historical snapshots together, without replacing the controller or resetting
undo. Ordinary ticks do not remap an already resolved document. Pending UTC
anchors retry when new observed history reaches their timestamp, and source
epoch changes retain the existing execution-identity reconciliation rules.

The store encoder works from captured references independently of the active
chart. This matters when the native store retries a failed write for an
off-screen instrument. Storage refusals retain the native session document;
malformed/future metadata is hidden with a compact status notice and does not
overwrite the original bytes. Legacy UTC documents remain UTC, including
large native drawings that exceed the bounded event projection format.

Native copy/cut serialize before both OS clipboard and memory fallback;
paste projects before native offsets and history insertion. Stale asynchronous
paste and changed cut originals are refused, including disposal and
instrument switches. Calendar offsets use actual bucket boundaries. Shared
drawing settings display canonical UTC dates and explicit event offsets;
unknown future dates are disabled rather than given invented wall-clock
times. Render-only edits retain exact equal-timestamp candle references.
Journal capture supplies the same canonical document in both its dedicated
drawings field and embedded native chart state, and restoration projects
before replacing the native document.

The dedicated-worker browser fixture verifies equal-timestamp event drawing
creation, event/native/event round trips, undo/redo, canonical journal copies
and copy/paste offsets. Thirty-eight focused unit/integration checks and the
production build pass. Native drawing price-axis tags, shared settings across
15 tools, responsive coordinate/Fibonacci edits and journal capture/restore
also pass browser regression checks. The journal test now explicitly waits
up to 20 seconds for its initial 5,000 fixture bars; the previous five-second
limit failed before capture began on this client. These checks use explicitly
selected fixtures, not live market data. Native date/duration tool labels,
deployed acceptance and full R1 performance measurements still require
completion; this increment does not release the gated public selector.

### Native drawing clock labels

Forecast dates and measurement/forecast durations now use a per-chart clock
projection, separate from point geometry. Loaded fractional positions use
observed neighboring opening times; retained off-screen anchors keep their
known UTC positions. Equal-timestamp candles have zero elapsed wall time,
while their candle count remains distinct. Future positions with no observed
clock show a dash rather than an invented duration or 1970 date. Native time
charts retain their incumbent clock formatting. The resolver is removed with
the chart's existing drawing subscriptions.

Fifteen focused clock/lifecycle tests pass, including native tool rendering,
per-chart isolation, zero elapsed time, unknown future anchors and retained
off-screen clocks. The dedicated-worker browser regression also verifies an
actual forecast preview paints the source UTC date without a 1970 label,
while its geometry, undo/redo and clipboard round trip remain correct.

## Execution Trade Size adapter

Trade Size now uses the existing execution aggregation owner for custom time
and Trend Reversal candles. Native intervals retain their incumbent minute
source and resident-minute folding. Classification remains independent of
candle aggregation, display mode and footprint price grouping. Each accepted
execution contributes once to one of seven exact notional groups; equality
belongs to the higher group. Counts identify published aggregate records,
not underlying fills or reconstructed parent orders. Binance USDT notionals
retain the existing USD-proxy description.

The reducer optionally retains a version-one `tradeSizes` profile with six
validated boundaries and seven buy/sell notional/count cells. Unrequested
profiles cost no per-trade classification work. Classified reducer keys,
server derivatives, request identities and worker groups include normalized
boundaries. This additive profile does not change saved aggregation specs or
the generation-three source identity. Existing unclassified derivatives stay
valid; they cannot seed a classified checkpoint. Checkpoint and wire readers
reconcile count, signed notional and individual group bounds against candle
totals. Warm reads also verify the retained ordered execution suffix and its
remaining group counts/amounts before installing state.

The existing materializer endpoint accepts `detail=trade-size` with explicit
`tradeSizeBoundaries`. Responses omit dense footprint cells and UTC day
arrays. Classifications build on demand under the existing eight-job,
TTL/LRU, byte and scheduling bounds. Different classifications retain the
same candle source anchor and identities, but cannot substitute one another's
grouped values. Candle/footprint responses omit unrequested size profiles.
The current ordered-history source remains Binance BTC spot/perpetual;
unsupported sources report unavailable rather than falling back to minutes
or fixture observations.

The dedicated worker retains at most 512 grouped candles and one unacknowledged
batch per group. Slow consumers coalesce replacements. Acknowledgements remain
valid when the batch's first subscriber closes, and retired generations cannot
release a new epoch's delivery. Historical/live overlaps compare source
execution cursors; an older empty snapshot cannot erase a newer forming
candle. Disjoint time-history windows keep explicit coverage gaps, with at
most 64 merged coverage ranges. Ordinary unchanged polling stays quiet.

Renderer-owned Trade Size positions use event ordinals, while transport and
tooltip data retain actual UTC milliseconds and candle IDs. Calendar columns
use their real end boundaries. Native display modes remain independent;
style, normalization, font and minimum-value changes do not resubscribe.
Presentation arithmetic accepts exact reducer exponent notation without
widening native execution ingestion validation. The existing shared settings,
templates, visibility and disposal lifecycle remain authoritative.

Deterministic validation covers exact group equality, duplicate handling,
every historical/live checkpoint split, financial/group corruption, source
epoch resets, tied timestamps, calendar geometry, stale snapshot arbitration,
bounded delivery and source availability. The server aggregation suite passes
33 tests; the frontend focused suite passes 55 cases and the build passes.
The worker/chart fixture verifies separate tied columns, UTC
tooltips, live replacement, render-only settings, candlestick/footprint
independence, custom two-second UTC windows and native-mode restoration. Its image is
`artifacts/candle-aggregation-r1/execution-trade-size-fixture.png`. The existing
native Trade Size geometry/settings/template/browser fixture also passes.
These checks do not establish genuine market or deployed performance. Public
selector capability activation, deeper event pagination, other source owners,
remaining indicator adapters and final staging/benchmark acceptance remain
R1 work.

## Execution-derived Daily VWAP (generation 4)

Daily VWAP now has an optional authoritative `session-vwap` source profile for
custom time and TRev aggregation. The existing native minute-based path remains
in use for native intervals. Both paths use the existing indicator settings,
visibility, templates and disposal lifecycle. All three configured price sources
are delivered together; changing HLC3, HL2, close, bands or labels does not restart
subscriptions. This is selected-candle-price VWAP, not aggregation-invariant
execution-price VWAP.

Each candle is divided into observed UTC-day OHLCV segments. Each segment's base
volume weights its selected HLC3, HL2 or closing price. Weighted Welford moments
provide population deviation. Committed session moments are separate from the
replaceable developing segment, persist independently of a current candle, and
survive bounded candle eviction and warm reload. A midnight-spanning TRev candle
can therefore contribute separately to two sessions while occupying one logical
chart column. A verified source anchor after midnight makes that day's prefix
explicitly partial; the first execution need not occur exactly at midnight.

The ABV/BLW readout is a retrospective candle-duration proxy. Segment closing
price is compared with the resulting session mean. Time candles use their actual
bucket boundaries; event candles use actual opening and closing executions.
Developing support stops at the source owner's verified horizon. Missing event
intervals and empty UTC days accrue no duration; browser wall-clock time never
extends source coverage. Equality contributes neutral duration.

A complete session produces a naked VWAP level only after its UTC midnight has
been verified by the source horizon. No execution at midnight is required.
Subsequent UTC segments remove a level when their actual wick inclusively touches
it. Session identities retain UTC day, source mode and canonical anchor rather
than an event-axis coordinate. The source retains at most 512 naked levels across
all three modes and exposes its dropped-level count; this is a bounded history
scope, not a claim that every prior session is retained.

This profile reuses the canonical execution jobs, history admission scheduler,
worker delivery acknowledgements and source reconciliation. It transfers session
moments, per-candle endpoints and actual UTC parts, without footprint price rows
or historical raw trade streams. Worker and main-thread caches are bounded at
512 candles / 18,000 UTC parts. The renderer maps only matching source-domain,
candle-identity and execution-prefix data into private logical positions; UTC
readouts retain actual timestamps. Scalar CVD offset bridges cannot reconcile
VWAP moments from different anchors.

Disposable reducer, wire and derived-cache generation is now 4. Recognized older
derivatives rebuild from canonical executions instead of inventing missing day
OHLCV or session prefixes. Saved aggregation specs, presets, chart settings,
workspaces and templates retain their existing versions and migration contracts.
Valid checksums alone cannot bypass financial, prefix, day-part or identity
validation. This work does not activate unavailable public source capabilities.

Deterministic evidence includes UTC clipping, exact-threshold event closures,
current-null warm starts, every checkpoint split, source-horizon replacement,
corrupt prefix rejection, tied event columns, epoch reset, render-only settings,
empty time tails, and source-prefix retention after 1,002 event candles are
reduced to the 500-candle cache tail. Browser fixture image:
`artifacts/candle-aggregation-r1/execution-vwap-fixture.png`. These are controlled
fixtures and protocol tests, not real venue, staging or performance acceptance.

For this generation-4 change, the focused frontend regression run passed 174
cases across 25 files, and the backend aggregation suite passed 39 cases.
Frontend production build, backend typecheck, contract synchronization,
materializer bundle, and the two native gateway tests against both source and
bundled entry points passed. The backend change is `25bf6a5` on `dev`.
The final browser regression run passed all five cases: native VWAP rendering,
settings and persistence; native naked-level wick touch; execution Totals;
execution Trade Size; and execution VWAP UTC clipping, source changes without
resubscription, epoch reset and native-mode restoration. These used explicit
fixtures on the local Chromium client, not a deployed aggregation source.

## Source capability negotiation and native ticks

Execution aggregation obtains instrument ticks from the incumbent collector's
`/v1/capabilities`, where exchange metadata is already parsed. The derivative
owner makes no exchange request and has no constant-tick fallback. Metadata
reads are shared, bounded to 16 KiB / three seconds, identity-checked, and
cached for 30 seconds. An expired metadata read that fails cannot reuse stale
metadata. Instrument ticks participate in derivative request keys and candle
domain identities; older request-key envelopes without a tick rebuild as
disposable derivatives.

The materializer exposes `/aggregation/capabilities`, forwarded by the existing
gateway at `/v2/history/aggregation/capabilities?market=…`. Disabled sources
return an explicit disabled document. Enabled responses bind reducer version,
source epoch, tick size, aggregation kinds, canonical coverage and bounded
request limits. Capability availability does not prove complete history or
activate sources that are not deployed.

A bounded worker owner shares capability demand for the two supported Binance
BTC source identities. It uses the incumbent history admission scheduler,
validates small responses, polls only with subscribers, clears availability on
failure/offline, cancels departing demand and disposes timers. The chart header
uses this source state for interval availability and effective tick-distance
tooltips. Native candle intervals remain independently selectable. Explicit
fixture capability responses are created only after fixture selection and an
execution fixture has been supplied.

Capability validation passed 43 backend aggregation cases and 38 focused frontend
cases. The frontend production build, backend typecheck, both service bundles,
and source/bundled gateway forwarding tests passed. Tick-change replay verifies
that prior continuation cursors are dropped before rebuilding a candle domain.
Transport tests verify shared demand, disabled/offline behavior, polling lifetime,
last-consumer cancellation and exact gateway proxy paths. The native interval
planner still rejects unsupported high-resolution data without execution source
capabilities. Backend implementation: `0a842c1` on `dev`.
The broader aggregation regression suite passed 181 cases across 26 frontend
files. Three final browser fixtures passed: public interval selection for TRev
and one-second footprints, existing execution footprints, and the execution
worker/native-fallback guard. The selector activates only after a matching
worker capability response; the fixture test first proves the unavailable state
and then selects the real controls. Staging readiness was checked separately:
the collector was live, history backlog empty, and disk guard unpaused. That
health observation does not prove deployed aggregation availability.

### Staging readiness limitation

The readiness observation above concerned the prepared wall-history materializer;
it is not a clean bill of health for the independent footprint service. Direct
footprint health subsequently showed a failed current one-hour job and retained
failed historical jobs. The existing current Retry operation was exercised once.
It exposed `Footprint pinned source unavailable at execution head`: the job still
references a window preceding currently reported retained execution coverage.
No further retry, collector restart, raw-data mutation or aggregation deployment
was performed. Both collector identities/start times remained unchanged and the
live execution cursor advanced. See
`artifacts/candle-aggregation-r1/staging-readiness.json` for the exact observations.
Source-expiry recovery and native-profile readiness must be resolved before
claiming staged R1 acceptance; replacing the failed prefix with fabricated
history or calling this deployed validation would be incorrect.

## Retained source gaps and current-profile recovery

Execution-derived historical paging now retains its original SQL time window
while advancing the canonical trade-ID cursor. `readFrom` remains a retention
proof boundary rather than a moving query predicate. A higher ID with an earlier
in-window timestamp therefore reaches the reducer's ordering guard instead of
being silently omitted. Continuations require the incumbent execution-ID index
and retain bounded SQL guards. A regression fixture verifies atomic refusal and
unchanged financial totals for a nonmonotonic page. The 45-case aggregation suite
and 19-case native footprint suite passed for this change (`075816b` backend).

The stalled native current footprint path has a separate, explicit re-anchor
mechanism (`d959fb6` backend; `docs/current-footprint-recovery.md` in the server
repository). It probes an expired source pin, retains the entire predecessor,
repairs and proof/generation references as unresolved local evidence, and only
then checkpoints a new canonical current seed. Ordinary Retry does not reset
progress. Unknown skipped IDs are not converted into invented timestamp gaps or
empty candles. The client keeps a correction-coverage warning when live updates
resume. The operation is disabled by default and requires the native publication
owner and an explicit private-loopback plan/commit flow. Its v3 checkpoint
requires compatible API and worker readers; old binaries fail closed.

The final recovery suite passed 64 cases; separate publication/mutation checks
passed 90 with two local-S3 cases skipped. Compiled intake validation passed 18
cases and the actual materializer source/bundle passed disk-pause route checks.
Client status validation passed 49 cases, the frontend build/typecheck passed,
and two selector/footprint browser fixtures passed. These are local deterministic
and protocol checks. The subsequent deployed checks are recorded below.
R1 still requires generic TRev unread-gap segment recovery, indexed
historical pagination, additional source owners and the complete deployed/performance
acceptance work; this native recovery mechanism does not establish those.

## Deployed source and native recovery checks

The staging API and both footprint workers now use the R1 backend. Binance
BTC perpetual capabilities use `144971d`; spot uses `3e8044c`, which adds the
explicit `market=spot` parameter required by the incumbent collector metadata
route. Both report source-bound native tick sizes and reducer generation four.
Neither collector was restarted: IDs, start times and restart counts matched
before and after the targeted rollout.

The explicit one-hour native recovery produced checkpoint v3. Its parked
predecessor preserves the original accumulator and pending repairs, verified
against the immediately preceding checkpoint. The new current source reached
ready and continued advancing, with the unresolved correction warning retained.
All twelve previously failed historical jobs remain present. This operation
restores current availability; the skipped correction interval remains unresolved.

A first genuinely cold 30-second perpetual execution request returned thirty
one-second footprint candles after two polls in 535.54 ms, transferring 41,280
response bytes at the staging API client. Exact source totals report 878 trades.
This isolated API measurement does not establish chart cold/warm performance,
TRev initialization, historical completeness or the requested venue matrix.
Immutable image/source receipts and limitations are recorded in
`artifacts/candle-aggregation-r1/staging-backend-acceptance.json`.

A real browser run on the ARM64 development client additionally selected one-second
candles through the interval control, observed new live candles, loaded earlier
history and switched to footprints without changing aggregation. The test checks
the actual renderer and visible footprint statistics after using Latest. The
renderer calculates statistics for its visible slice, so the assertion deliberately
does not require all retained bars to be visible. The saved dark screenshot shows
genuine footprint cells. This is a local client with a deployed backend, not a
deployed frontend release or the full performance matrix. See
`staging-execution-seconds.json`, `staging-seconds-footprint.png` and the explicitly
gated `tests/browser/staging-execution-time-aggregation.spec.ts`.

An independent Python Decimal replay of all 878 exact canonical source executions
also reconciled the staged 30-second response: thirty candles, thirty-one cells,
OHLC, base/quote volume, signed delta and its ordered extrema, cumulative totals,
per-side cell statistics and exactly-once counts. The verifier and hand-calculated
negative cases live in the backend repository; the bounded receipt is
`artifacts/candle-aggregation-r1/staging-seconds-reconciliation.json`. Raw samples
remain private on staging. This proves the measured window, without extending
that claim to TRev, volatile periods, reconnects or other markets.

## Deployed bounded-scan validation

Both footprint workers now run backend `2a8dcb4`. The API and all unrelated
containers retained their identities; native checkpoint v3, its parked
predecessor and twelve failed historical jobs were preserved. A cold 30-second
perpetual API request returned thirty one-second candles in 547.46 ms over two
polls. Independent Decimal reconciliation verified all 776 source trades and
38 cells against OHLC, volume/notional, signed delta/extrema and source totals.
The actual-worker browser test again passed live seconds, earlier history,
footprint display and Latest with visible cells on the ARM64 client (32-second
test duration). These are single-window observations, not a representative
latency distribution, FPS result, TRev cold-start result or full R1 acceptance.
Receipts are in `artifacts/candle-aggregation-r1/staging-bounded-scan.json`.

## Ordinal history requests

The worker now requests existing derived history by exclusive candle ordinal,
independently of actual UTC timestamps. This preserves distinct tied-time candles
and avoids raw replay for retained archived pages. The chart requests earlier
ordinals near its loaded left edge; source/detail subscribers keep the incumbent
scheduler, cancellation and backpressure. History snapshots must remain below the
requested ordinal and cannot mix forward-cursor fields. Live polling retains
previously loaded older candles. A worker regression loads all 1,002 tied-time
candles and verifies their identities survive subsequent live polls.

The backend publishes financially validated immutable closed segments with its
checkpoint and bounded manifest, then prunes unreferenced managed files. Native
financial checkpoints and saved chart specifications are unchanged. Existing-domain
history requests do not initialize a replacement or extend the live horizon.
This increment is deployed to both staging footprint workers at backend revision
`5c88de9`. It does not resolve first-ever TRev cold-start latency, all remaining
indicator/source work or the full benchmark matrix.

The final worker/wire run passes 28 cases, including a lagging producer and a
viewport demand arriving before initial metadata. Active footprint, VWAP and
Trade Size producers receive ordinal demands independently of price history.
Three explicit-fixture browser cases pass for drawing history, footprint rendering
and actual chart-edge pagination. The latter verifies 1,002 unique candles sharing
one timestamp, requests at ordinals 502 and 2, and unchanged drawing anchors; see
`artifacts/candle-aggregation-r1/execution-ordinal-history-fixture.json`. These
checks do not establish real-source or deployed segment acceptance.

Staging canonical Binance perpetual validation aggregated 105,005 executions into
900 one-second candles. The latest 500 plus an older segment page of 400 had unique
IDs and consecutive ordinals; decimal candle totals reconciled to the source
checkpoint. Repeated older reads took 95–176 ms and added zero source pages or
records. This is a single-window backend measurement, not an independent raw-trade
audit, restart test, deployed browser test or TRev performance acceptance. See
`artifacts/candle-aggregation-r1/staging-segment-pagination.json`.

## Internal TRev convergence investigation

Backend `c88a437` adds a bounded conservative boundary checker, not yet used by
production initialization. All 81 backend aggregation tests pass, including
12,288 short paths against independent starting states and 100 historical
prefixes against the production reducer. Typechecking passes. Certificates bind
a known first execution, open and direction; they do not establish earlier
ordinal, CVD or session VWAP state.

A genuine, explicitly truncated 2,000-trade sample spanning 33.776 seconds
certified boundaries for the four smallest seeded presets, but not the remaining
five. See `artifacts/candle-aggregation-r1/trev-convergence-sample.json`. This is an
offline boundary probe, not complete-history financial reconciliation or a
production cold-load benchmark. Canonical replay remains authoritative until the
positioning and cumulative-statistics contracts are integrated and validated.

## Accepted fast-start contract (integration in progress)

A recent certified suffix must contain exact canonical candle boundaries, not a
provisional repartition that moves later. Keep the source epoch, canonical anchor,
`execution-aggregation:4` semantic identity and candle IDs. Version wire and
projection contracts separately. The event axis will use an independently
validated first-execution ordering key; canonical ordinal becomes optional
metadata. The renderer still gives candles consecutive logical positions.
`CandleDomain` now has an explicit execution-key mode, unused by current feeds.
Its bounded numeric keys leave Float64 headroom for fractional geometry; the
ordinal mode remains the default. Larger venue IDs require an explicit bounded
ordering-key owner, never lossy numeric conversion.

Before enabling this path:

- Persist source-bound proof provenance: normalized spec, effective thresholds,
  native tick metadata, source/epoch, canonical anchor, complete ordered scan,
  certified first execution/open/inherited direction, certifying execution,
  pinned watermark and verified coverage revision. The standalone checker is
  not sufficient provenance. Re-read the certified candle from its actual first
  execution and initialize its inherited direction, not zero.
- Type certified builds separately from canonical checkpoints. OHLCV, candle
  delta/extrema, footprints, UTC parts and trade-size statistics can be exact
  while canonical ordinal, anchored CVD and candle-price VWAP remain separately
  pending or unavailable. Missing prefix metrics must be absent, never zero.
  Exact prefix sums may enrich CVD without recovering ordinal or candle VWAP.
- Use exclusive first-execution pagination and domain/execution continuations.
  Historical suffixes must join through a verified overlapping boundary and
  common-endpoint state, comparing closed financial fields. Disagreement is a
  reconciliation failure. Continue live suffix updates while canonical prefix
  work proceeds under bounded fair scheduling. Metadata promotion at an equal
  endpoint must not roll back a newer developing candle.
- Version the drawing projection context, preserving source identity. V2
  anchors store stable identities and logical offsets using native
  `timeToIndexFloat`/`indexToTimeFloat`. V1 ordinal offsets migrate only across a
  proved contiguous run or known canonical ordinals; otherwise preserve them
  unresolved. Test fractional/future geometry, undo, prepend, eviction and
  numeric precision boundaries before activating the new axis.
- Preserve an expired prefix as unavailable until a checkpoint/archive proves
  it; do not silently change the canonical anchor or leave it pending forever.
  Actual source gaps/epoch/tick changes retain explicit reconciliation rules.

The next implementation order is optional metadata and stable keys, drawing
migration, sequence pagination, typed certified builds/live extension, verified
backward/canonical joins, and optional prefix enrichment. Cold acceptance still
requires measured time to a useful verified viewport for novel large presets.
If bounded convergence is insufficient, an exact threshold-seek/block-summary
accelerator remains required; displaying progress does not satisfy fast loading.

## Execution-key drawing persistence (integrated, axis not activated by feeds)

Drawing anchor schema two adds `event-key` references with stable candle and first
execution identity, observed opening time, and a logical candle offset. The
native chart's `timeToIndexFloat`/`indexToTimeFloat` own fractional and future
geometry; differences between execution IDs never count candles. Projection
context versions are independent of semantic source context, preserving the
canonical aggregation identity. V1 documents remain readable. Legacy offsets
resolve through known canonical ordinals and a contiguous loaded run; internal
history gaps stay unresolved. Geometry outside that run extrapolates only through
the native logical transform and supplies no invented UTC observation.

The existing lifecycle now applies this contract to capture, canonical restore,
clipboard, offset settings, clock labels and history. Missing/unsafe anchors stay
preserved and unresolved. Execution-key mode remains an explicit internal option;
current feed responses still use the incumbent ordinal axis until the upcoming
wire/metadata/pagination integration is complete.

Validation: 41 focused drawing/lifecycle tests pass; frontend typecheck/build
passes. Both incumbent drawing browser regressions pass. A separate explicit
fixture browser test exercises sparse execution keys with actual native axis
transforms, fractional/future offsets, undo/redo, history prepend and canonical
restore, with no page errors. This is development-fixture geometry evidence, not
real-source fast-start or deployed browser acceptance.

## Optional ordinal presentation contract

`Candle.aggregationOrderKey` now carries a validated first-execution ordering key
independent of `aggregationOrdinal`. Reconciliation and patch queues distinguish
native time, ordinal and execution-key contracts; mixed contracts require an
explicit transition. Exact event identity remains separate from both coordinates.
Ordinal metadata can arrive without moving a candle. Footprint position helpers,
hover lookup and Trade Size candle positions honor the independent key; native
viewport retention cannot mistake an ordinal-less event candle for a time bar.
Current server/worker responses do not activate this contract yet.

Validation: 45 focused domain, drawing and footprint tests pass; typecheck/build
passes. Two fixture browser cases pass for ordinal-less execution-key drawing
geometry and the incumbent worker/panel footprint flow. This does not establish
certified-suffix transport, unknown-prefix indicator handling or real-source
sequence pagination, which remain in progress.

## Execution-cursor history transport

History commands can now request an exclusive `beforeFirstExecution`. The worker
waits for canonical domain metadata, binds the request to that domain, shares
identical requests through the existing scheduler, and suppresses forward cursor
fields. Lagging producers use their own earliest observed execution. Candle,
footprint, Trade Size and VWAP demand paths carry the optional cursor; incumbent
ordinal requests remain compatible. Current response/candle generation is still
canonical; certified suffix construction and prefix availability are unfinished.

The 31 worker/wire cases pass. Client build/typecheck passes. Two development
browser cases pass for execution-cursor and incumbent ordinal pagination; the
new path recovers 1,002 unique candles sharing one timestamp through the actual
worker and panel, preserving drawing points without page errors. See
`artifacts/candle-aggregation-r1/execution-cursor-history-fixture.json`. Backend
`bc6cff6` has 84 passing aggregation tests. These are local fixture/contract checks;
deployed execution-cursor and real TRev cold-start acceptance remain outstanding.

## Certified TRev seed and promotion foundation

The shared reducer now has an explicit checkpoint-bound certified start. It
requires the actual first execution/open and inherited direction, refusing a
mismatched first trade or a restored zero direction. Canonical initialization
remains unchanged. Seeded replay matches canonical candle financial fields,
footprints and classifications while local counters stay separate. Worker
signatures include ordinal/CVD metadata so verified promotion can appear without
a new execution endpoint.

Backend `c9bd836` supplies separately typed source-bound proofs, bounded witness
revalidation, atomic suffix updates, cache restoration and exact canonical joins.
The 92 backend cases and typecheck/bundles pass; 30 focused frontend seed,
checkpoint and worker tests and the frontend build pass. Production job ownership,
wire/prefix-availability handling and measured fast initialization remain
unfinished. No live certified-suffix or new staging acceptance is claimed.

Certified suffix transport now has a strict version-5 projection, gated by an
explicit source capability. Execution keys position candles independently of
optional canonical ordinals; prefix CVD remains unavailable until verified.
Prefix acknowledgements permit metadata promotion without moving drawings or
retransmitting unchanged history. Exclusive execution cursors are required for
certified pagination. The deployed backend still advertises version 4.

Validation: 94 backend tests, server typecheck, 72 focused frontend tests and
frontend build passed. An explicit worker/browser fixture verified same-timestamp
candles, footprints, unavailable CVD and stable drawing positions through canonical
metadata promotion (`artifacts/candle-aggregation-r1/certified-worker-fixture.json`
in the frontend repository). This is deterministic fixture evidence, not live
staging acceptance or a cold-load benchmark. Production scheduling, pending and
canonical fallback responses, and measured fast initialization remain unfinished.

Version-5 pending certification is a separate strict response: no origin, candles,
local counters or cursor is permitted. The worker reports loading (or stale when
retaining existing data), polls again without inventing a continuation, and keeps
previous candles during a temporary pending response. Unavailable responses stop
that demand until Retry. Source, domain, geometry and request coverage are validated.
This contract is ready for scheduler integration; it is not yet advertised live.

Canonical replay now projects into v5 execution-key transport when recent-window
certification fails. Canonical origin is explicit, with a null first-execution
marker because the original trade may have been evicted; canonical anchor,
ordinals and cumulative statistics remain authoritative. The decoder requires
available ordinal/CVD metadata with zero offsets for this origin. Projection
reuses existing canonical pages without trade reaggregation, supports metadata
acknowledgements and exclusive execution history cursors, and retains the response
byte bound. HTTP admission, durable certified recovery and live acceptance remain
unfinished; live capability advertisement stays v4.

Fallback validation: 32 focused frontend tests, three owner integration tests,
both repository typechecks and two worker/browser cases passed. The browser
receipt `artifacts/candle-aggregation-r1/canonical-fallback-worker-fixture.json`
(frontend repository) verifies unknown-to-canonical metadata without changing
execution positions or drawing anchors. This is explicit fixture evidence only.

Backend `ba322e810460171cac5b35a112e4dc7825c873ea` is deployed to both staging
footprint workers with certified transport enabled. Immutable archive SHA-256:
`71c5400ad9637bc0a5d2fa63466cc569c91c99fa13ad384f1ce379156312bd10`.
Only worker image/build marker/certified flag changed. Runtime checks preserved
48 other containers, including both original collectors, resource limits, mounts,
commands and native state. Both gateway markets advertise wire versions 4/5.
The frontend deployment receipt is `staging-certified-deployment.json` under
`artifacts/candle-aggregation-r1/`; no staging checkout edits were changed.

One bounded genuine Binance perpetual TR 12–8 gateway probe returned its first
373 suffix candles at 4,650 ms (building, canonical prefix metadata pending).
The frontend receipt `staging-certified-first-data.json` records request timings
and progress. This measures first server data only: it does not prove independent
raw-trade reconciliation, browser latency, steady live catch-up, restart recovery,
large-preset cold loads or the required cross-venue benchmark matrix. Those
acceptance requirements remain unfinished.

The local ARM64 browser exercised the deployed v5 path with genuine Binance
perpetual TR 12–8: native readiness 26,790 ms, first event data 3,535 ms after
selection, and a later execution ID at 5,457 ms. Candles, footprints and disabled
countdown rendered without browser errors. However its final status was stale;
this is data-delivery evidence, not live acceptance. The receipt explicitly marks
that limitation (`staging-certified-browser.json`, frontend artifacts directory).

The browser gate now requires live status after switching to footprints. It
failed a 90-second idle-resume catch-up check: lag declined from 200,758 ms to
70,763 ms, with no browser errors. `staging-certified-catchup-failure.json` records
88 observations. A separate ten-second server sample processed 18,000 historical
executions while the source added about 2,800. Forward replay is progressing but
resuming an old cached suffix does not yet meet prompt live-display expectations.
The stronger test remains as a failing staging acceptance gate; idle-resume
latency must be addressed rather than hidden by weakening it. These observations
are not a controlled latency benchmark, cross-venue result or complete R1 acceptance.

Catch-up revision `b26a1d77416ff6e9504d37b7af94c0b3f5698e26` is now deployed
to both staging footprint workers. Archive SHA-256:
`3734840cd1277fdb8478445862b3a8faef90d204552f7e7fefa5b6adbee002ba`.
The collector identities and 48 other containers remained unchanged; the existing
certified source identity, first execution and financial cursor survived restart.
See frontend `staging-certified-catchup-deployment.json` for the deployment receipt.

The unchanged 90-second browser live-status gate failed again, with no browser
errors: lag fell from 658,098 ms to 164,071 ms across 86 observations. The saved
suffix was roughly nine minutes behind before this rollout, a larger backlog than
the baseline. During a separate 40.055-second observation, replay processed about
2,646 records/s while the source ID advanced about 273/s. This supports improved
throughput, not a controlled performance comparison or passing live acceptance.
The baseline failure is retained as `staging-certified-catchup-failure-baseline.json`;
the new failure and samples are `staging-certified-catchup-failure.json` and
`staging-certified-weighted-catchup.json` in frontend aggregation artifacts.

Forward replay alone cannot bound time to live after arbitrary idle periods.
The remaining fix needs bounded recent certification alongside retained history,
with explicit pending historical ranges and validated reconciliation. It must
preserve execution identities and exact statistics and must not discard the gap,
relabel incomplete history or relax the browser gate. This remains R1 work.

The shared scheduler/backend range integration is on server dev at `73b4c78`.
The frontend worker now implements explicitly selected v6 requests, scoped
acknowledgements, origin-bound historical pages and a separate catalogue event.
`ExecutionRanges` rejects regressing revisions/frontiers, conflicting metadata,
reopened joins and retired incarnations. Historical responses cannot replace the
live origin or advance its cursor/status timestamp. Active application wiring does
not select v6 yet: its port opt-in remains off until renderer components are ready.
The capability decoder accepts both existing `[4,5]` and gated `[4,5,6]` formats.

Candle, footprint and Trade Size snapshot removal is confined to the responding
origin. Explicit suspended IDs remove only unfinished candles: a later verified
closed version may return. Footprint bars and Totals summaries mark disconnected
cached runs, including same-timestamp origins; a nonempty cache no longer implies
continuous coverage. Pending CVD metadata preserves known unchanged/closed endpoints
and invalidates only a candle whose execution endpoint advanced without verified
canonical totals. Retry clears acknowledgements for a fresh reconciliation snapshot
while keeping established closed candles until validated replacement data arrives.

Worker/controller/projection tests cover stale metadata, scoped snapshots, explicit
suspension, closed-candle restoration, historical-status isolation, boundary marks,
CVD preservation and retry. The focused worker suite passed 57 tests before the
additional retry regression case; that case is separately checked with the service
suite. Typecheck/build and both existing certified fixture browser tests passed.
Browser evidence remains fixture-only, and the generated timestamp-only receipt
was not retained. No staging deployment or live acceptance is claimed here.

Before enabling v6, the renderer must select one actually contiguous cached
component across every axis-contributing series. A verified source join alone
does not prove that all intermediate candles are present in the browser cache.
That integration must retain origin-local ordinals separately from canonical
ordinals and execution identity, and expose or derive validated join offsets for
run detection. It must preserve a historical view when a fresh live origin arrives,
keep out-of-component drawing anchors unresolved, expose pending/unavailable
history boundaries and handle canonical-prefix data without losing known history.
These remain R1 work, alongside the unchanged genuine staging acceptance gate and
remaining market/benchmark/documentation requirements.

V6 joined edges now expose their verified origin-local ordinal offset. The server
reads that value from the persisted, semantically verified opening-join object;
it is not a canonical count or a quantity offset. Candle, footprint, Totals-summary
and Trade Size projections retain their immutable origin opening execution and
local ordinal separately from execution position and optional canonical ordinal.
Previously proved canonical ordinals remain attached to the same candle identity
when later prefix metadata is pending; contradictory ordinals are rejected.

`executionComponents` detects actual contiguous cached runs. It uses local counts
and verified join offsets, splitting at missing cached ordinals even after the
source join is complete. Available canonical ordinals can anchor a local run to
retained canonical-prefix data, without inventing missing bars or changing stored
metadata. Its selector preserves a historical execution-key pin when new live
ranges arrive and follows the latest available active run on request. Cached
history can remain selected after its origin is evicted from server storage.
The model is implemented and tested but is not yet connected to chart presentation.

The native DataLayer investigation confirms that every series contributes to the
shared time-point union, including hidden series. Renderer integration therefore
needs an allowed-key filter across that union, not just a price-series slice or
numeric range bounds. Retain the existing bounded raw series and time references;
restrict the indexed/sorted axis keys, append/rebuild paths and last indexed bar
to the selected run's actual candle keys. This also excludes stale indicator keys
inside gaps between nonconsecutive execution IDs. Preserve the captured view
before filtering, refresh the selected CandleDomain/drawing projection, and keep
out-of-component drawing anchors in their canonical document unresolved.

Price, footprint and classification jobs may certify at different executions.
Use the price producer's catalogue/run as the chart axis authority and filter
other producers by the same selected keys; do not replace that catalogue with an
independent profile or Trade Size catalogue. Host-candle indicators must receive
the selected run too. Component switching, all-series filtering, history boundary
UI and application v6 opt-in remain unfinished; staging is unchanged.

Validation for the local-position/component-model change: 71 focused frontend
tests and all 149 backend aggregation tests pass. Frontend/backend typecheck and
build pass. Both certified fixture browser regressions pass (13.5 seconds total),
covering stable positions/drawing anchors during prefix enrichment and canonical
fallback. This is not a v6 component-rendering browser pass or staging acceptance.

The maintained OpenAlgo patch now provides `DataLayer.setTimeFilter(keys | null)`
in its module/standalone builds and declarations, with the lockfile updated.
An active filter restricts the shared indexed axis to exact selected candle keys,
including for hidden/interstitial indicator series. Existing raw series/time
references remain retained. Reindexing visits at most the 5,000 selected keys,
not every retained producer timestamp. Clearing the filter restores the complete
time union. Last-bar lookup uses the last selected observation rather than an
out-of-component current bar. Unsorted/sparse input is rejected before mutation.

The real native DataLayer constructor is browser-tested for indexed/visible bars,
hidden timestamps, interstitial keys, raw retention, reference release, empty and
cleared filters, historical last-bar lookup and fractional precision near 2^40.
The test forbids enumerating retained time references while filtering. It passed
together with both existing certified fixture browser regressions (three tests,
18 seconds). Typecheck/build pass. The initial fixture run loaded the old Vite
optimized dependency; only the shared dev fixture server was restarted, after
checking its process group and checkout. Current fixture server is on port 5173.
No source throughput, FPS or staging acceptance claim follows from these checks.

The primitive is not yet enabled by panel/component selection. That integration
must also filter custom primitives' source arrays and indicator host candles:
filtering the native time union alone does not hide a custom primitive that
interpolates coordinates directly. Capture the view before changing the filter,
refresh only the selected CandleDomain and retain canonical drawing documents.
Profile arrivals must not reopen a newer price-candle endpoint in that domain.
V6 application opt-in and staging deployment remain unchanged.

Panel integration now selects a cached contiguous execution run and applies its
exact keys to the shared native axis, candle domain, indicator hosts and custom
footprint sources. Panning away from the live edge pins the historical run;
return-to-present selects the newest run while preserving event bar spacing.
Event view anchors use a known execution key plus logical offsets, rather than
inventing keys between source executions. Drawing documents remain unchanged
while out-of-component anchors are unresolved. Profile patches cannot roll a
newer price observation back to an older execution cursor. Footprint retention
uses an execution order-key cutoff independently of canonical ordinal metadata.

The real worker selects wire v6 only when the backend explicitly advertises it.
Staging still advertises v5; no new backend deployment has been performed.
The panel integration passed 71 focused tests, typecheck/build and four fixture
browser checks, including historical pinning, join recovery, drawing resolution,
zoom preservation and execution-key footprint retention. The new panel scenario
injects decoded responses through the real panel callback; it is not proof of a
complete worker-v6 or genuine staging history/live handoff.

Remaining R1 work includes explicit disconnected-history controls, viewport-aware
bounded history residency, canonical-prefix pagination, the complete worker-v6
fixture path, genuine staging acceptance and the outstanding performance matrix.
The existing newest-first cache limits can evict a requested historical window;
selected-run rendering alone does not solve that capacity policy.

Certified execution caches (v5/v6) now accept domain-bound presentation windows
in actual source execution keys. Each existing shared producer prioritizes its
subscribers' visible ranges and their most recently requested historical page,
plus a bounded live tail. Allocation is round-robin across demands, within the
unchanged 5,000 price / 300 profile / 512 Trade Size bar budgets. Footprints also
retain the existing cell, UTC-part and signature limits; whole source rows are
selected rather than splitting financial statistics. At most 32 subscriber
windows and 32 page windows exist per producer. A return-to-present command
releases that subscriber's history demand and cancels an obsolete read only when
no other subscriber still owns it. Stale semantic domains cannot change a pin.

Eviction carries exact removed identities in incremental price/profile/Trade Size
patches. A renderer removes those identities before applying financial updates;
removing an off-component price row does not reset the selected historical chart.
Acknowledged profile/Trade Size delivery bounds pending removal identities to the
producer bar limit and coalesces a stalled consumer to one resident snapshot if
that queue fills. History snapshots and source-domain resets remain authoritative.
This avoids turning each live cache eviction into a 5,000-bar worker transfer.
Capacity evidence is exposed separately from connectivity, with a candle-history
capacity message in the existing footer. The v5 path also selects proven
contiguous runs using origin-local counts, without claiming a v6 catalogue or
promoting those counts to canonical ordinals.

Focused tests include ten scheduled, domain-bound historical pages followed by
live overflow: the historical pin survives in a 5,000-row price cache and the
next live update contains 500 changed rows plus 500 removed IDs, rather than a
full cache snapshot. Profile and classified Trade Size observations reconcile
against the ordered fixture trade reducer before/after eviction and stalled ACKs.
These are deterministic tests, not measured venue throughput or staging evidence.
Legacy ordinal-v4 and custom time aggregation retention still use their incumbent
policies and require a separate history-residency audit. Remaining R1 work also
includes disconnected-history controls, canonical-prefix pagination, the complete
worker-v6 fixture path, genuine staging acceptance and the performance matrix.

Validation for this retention/delta integration: 80 focused tests in nine files,
frontend typecheck/build and five fixture browser scenarios pass. Browser coverage
includes certified/canonical metadata stability, shared-axis filtering, execution
Trade Size display switching, footprint-mode presentation commands and exact
visible/off-component removals. The removal scenario confirms that deleting an
off-component price identity performs no selected-chart snapshot, while removing
the last selected profile clears its renderer without deleting unrelated cached
profiles. These are local dev fixture checks; staging deployment and the unchanged
genuine-live acceptance gate remain outstanding.

V6 canonical-prefix pagination now uses the reserved request selector
`originId=canonical` with an exclusive `beforeFirstExecution` and matching
`historyDomain`. The incumbent job translates that cursor using its retained
ordinal manifest, then projects bounded canonical candles into the existing
financial v5 frame. A canonical history frame may carry the verified live
catalogue for context, but may not be accepted as a live acknowledgement. The
worker keeps its active catalogue and live cursor independent of that historical
frame, including when canonical replay has progressed beyond the live task.
Origin pagination selects by the actually retained first execution, so pruning a
certified tail cannot make the earlier canonical archive unreachable.

Historical canonical and certified-origin pages return closed candles only.
An unfinished replay candle remains on its live producer; historical progress
stays loading until the requested prefix is closed, without requiring replay to
reach the current market head. Financial coverage remains explicitly incomplete.
Already suspended forming observations are filtered before candle, footprint,
Trade Size and CVD projection; a verified closed observation of the same identity
is still accepted. Historical transport errors have their own bounded retry
schedule and do not mark the live price stream stale or acknowledge its cursor.
The primary chart footer reports loading, unavailable or exhausted earlier data.
Neither historical patches nor other aggregate receipts refresh a source heartbeat
from receipt time: the panel and feed observer use the worker's explicit status.

Drawing projection now runs after the native axis receives snapshots and new
candle keys. This matters when UTC timestamps tie or a future logical drawing
offset resolves to a newly arrived execution key. Source identities and canonical
drawing documents remain authoritative; no inferred execution IDs or synthetic
elapsed time are persisted for those offsets.

The server regression replays an explicit 14,001-record fixture, pages more than
500 earlier candles from retained canonical segments, reconciles source counts,
volume and cumulative delta, and proves that paging does not read raw trades,
extend the build horizon or alter the live catalogue. It also proves a requested
prefix can be ready while canonical replay is still incomplete. These remain
local deterministic checks, not real-venue or staging performance evidence.
Custom-time/ordinal-v4 history residency, per-indicator historical error UI,
disconnected-history navigation controls, the complete worker-v6 fixture path,
genuine staging acceptance and the performance matrix still require their R1
completion checks. No staging deployment or flag change was made here.

Validation for canonical-prefix routing and axis-ordered drawing projection:
84 focused frontend tests in 13 files, all 151 backend aggregation tests, and
frontend/backend typecheck/build pass. Six fixture browser scenarios pass. The
panel scenario validates a decoded canonical page, separate earlier-history
messages, unchanged source status, recovery of saved drawing anchors and a future
logical offset moving to the actual new execution key without changing its saved
document. Full worker-v6 transport and genuine staging acceptance are still not
proved by these callback-driven renderer checks. Historical retry/navigation
controls remain part of the outstanding history UI work.


### Visible history navigation and scoped retries

Execution history now has a native control row below the chart toolbar. Earlier
and Later select retained contiguous ranges; Load earlier pins the chosen range
and requests the incumbent bounded historical owner. Latest explicitly resumes
following. Historical failures expose a keyboard-accessible Retry without
restarting a healthy live subscription. The row wraps in narrow chart panes and
reports the selected range and pending coverage gap without exposing identifiers.
It is separate from the incumbent hidden footer/Monitored Feeds notices.

An explicit history action supersedes saved viewport restoration and late
footprint bootstrap autofocus. Loading a sparse range retains candle width and
keeps known bars visible after pane resizing. Retry clones only the requesting
subscriber's history window; other consumers retain their in-flight read and the
live cursor is unchanged. Version 6 uses a scoped retry flag. Legacy version 5
reissues the historical read without that flag, because an older server could
interpret it as a live reset. Explicit source recovery retains its retry until
the live request consumes it, even if history is scheduled first.

Validation: 87 focused frontend tests, 152 backend aggregation tests, both
builds/backend typecheck, and seven local fixture browser scenarios passed.
The history-controls scenario additionally passes after sparse-pane resizing and
late footprint bootstrap assertions. The renderer scenario deliberately injects
metadata through the real panel callback after initializing an explicit worker
fixture; it does not establish full worker-v6 or genuine venue acceptance.
Per-indicator history error UI, custom-time/ordinal-v4 residency, full worker-v6
fixture coverage, deployed staging acceptance and the measured performance matrix
remain open. No staging deployment or gate change accompanied this work.

### Scoped worker fixtures and visible indicator history

The explicit development fixture transport now advertises and serves protocol 6.
It projects a supplied active frame plus at most four explicitly supplied history
frames, preserves scoped acknowledgements, returns unavailable for an unknown
origin, and sends only closed historical candles. Updating a fixture does not
recreate the worker service or discard its shared cache. These inputs remain
explicit diagnostics and are never a source-connectivity fallback.

A real-worker browser scenario verifies a new active origin, cached earlier-range
navigation, a display change to footprint, the matching earlier footprint page,
and return to latest. Additional transport checks reject wrong-origin and retired
incarnation acknowledgements. Existing version-5 prefix/canonical fallback browser
scenarios and the native history controls continue to pass. This expands worker
coverage but does not prove deployed source freshness or all reconnect races.

Visible indicator demand is now independent of primary candle left-edge paging.
A profile or Trade Size request seeks before a known successor candle's execution
identity, including within the middle of a larger cached price range. No execution
identity is inferred from a timestamp or by incrementing a source counter. The
worker seeks the supplied boundary directly instead of forcing sequential pages
from its earliest retained indicator candle. A controlled browser demand check
uses a 600-candle explicit fixture viewport at indices 100–110 and verifies that
both indicators request the actual known successor while price pagination stays
idle. That demand-projection check is separate from the genuine worker transport
scenario, and is not a network/performance benchmark.

Validation for scoped fixtures and visible indicator demand: 227 focused tests in
36 frontend files and frontend typecheck/build pass. Four local fixture browser
scenarios pass; the genuine staging scenario was skipped in that local run and
remains an outstanding acceptance gate. The final viewport-demand assertion also
passes in the scoped-worker browser scenario. Investigation confirmed custom-time
wire identity already excludes the warm anchor; different historical time windows
do not themselves require an identity migration. Their cache-residency behavior
still requires the separate bounded retention audit.

### Custom-time viewport residency

Custom-time execution candles now reuse the bounded ordered-window selector for
UTC millisecond positions. The execution-key wrapper retains its stricter positive
renderer-key bounds; UTC timestamps are not treated as execution
keys. Historical pages and subscribed viewports share the incumbent price,
footprint and size caches. A small recent tail continues updating alongside each
requested historical window. Returning to a current time viewport releases that
subscriber's historical owner and page priority, aborting only an otherwise
unowned request.

Existing limits remain 5,000 price candles, 300 profiles with the incumbent
cell/day/signature limits, and 512 size observations and CVD endpoints. Profile
summaries and proven CVD values follow the same viewport priority. CVD still
requires an actual matching execution endpoint to bridge independent warm
anchors; disconnected totals stay unavailable rather than acquiring an inferred
offset. No additional raw source pipeline or unbounded cache was introduced.

Deterministic checks page more than 5,000 custom-time candles through the actual
scheduler, apply subsequent live overflow, reconcile exact removal deltas, prove
one stable time domain across distinct warm anchors, preserve old requested data,
and release its priority at latest. Producer tests verify footprint financial
values, retained proven CVD and exact Trade Size consumer replacements under
pressure. All 231 focused tests in 37 frontend files and typecheck/build pass.
These are local fixture checks, not measured genuine venue or staging acceptance.

The matching primary time-candle viewport is also requested while displaying an
execution-derived footprint. Previously that path paged profiles alone, leaving
primary candle-based producers at the recent tail. Explicit execution fixture
selection now enables time-based client viewport commands; ordinary fixture mode
still suppresses them, and a fixture command cannot enable direct-mode footprint
history. Resetting fixtures clears that diagnostic selection.

The dedicated browser scenario pans beyond loaded custom-time data, waits for
matching primary/profile/size observations, applies later source records through
the worker, and verifies that the pinned profile and size data survive within
300/512 limits. It passes. Final focused validation now covers 233 tests and a
clean typecheck/build. The source is deliberately synthetic; this does not satisfy
the outstanding genuine staging freshness or cross-venue benchmark gates.

Final browser regression: seven local fixture scenarios pass (certified prefix,
canonical fallback, footprint, Trade Size, history controls, scoped worker ranges,
and custom-time residency). The genuine staging scenario is explicitly skipped
in this local run. A fresh read of the staging perpetual worker still advertises
wire versions 4 and 5 on the earlier b26a1d7 image; version 6 has not been deployed
or accepted by these tests.

### Scoped staging rollout

Backend revision 35adaed2ea4713acaefbb489017f083138c9b0d8 was built from a
SHA-256-verified immutable archive outside the dirty staging checkout. Only the
perpetual and spot footprint materializers were replaced. Both advertise wire
versions 4, 5 and 6 through the existing gateway. Source epochs, commands, mounts,
384 MiB memory and half-CPU limits are preserved. Exact container identity,
start-time and restart-count checks verified 48 protected containers unchanged.
Native checkpoint backups were captured without restoring or resetting jobs.
The sanitized receipt is `artifacts/candle-aggregation-r1/staging-scoped-rollout.json`.

The genuine browser scenario creates the first Binance chart if the workspace is
empty and requires version-6 responses. Its native-live, source
advance and 90-second footprint catch-up gates remain unchanged. Initial attempts
revealed failed chart construction and a stale dependency in the long-running local
staging Vite process (`setTimeFilter` absent). The local process was refreshed
with its environment preserved after verifying the shared dev checkout. These
setup failures are not evidence of successful source freshness. Genuine browser
acceptance remains pending until the gated run completes.

With the dependency refreshed, native startup succeeds and the genuine scoped
run reaches TRev. It then fails the unchanged 90-second first-data gate: the
worker returns HTTP 503, `Certified segment publication discontinuity`. This is
recorded in `staging-scoped-first-data-failure.json`; it is not acceptance.
Investigation reproduced the same failure when a volatile candidate evicts more
closed bars than its in-memory tail can retain before promotion. The backend fix
is under validation and has not yet replaced the first scoped staging image.

The volatile candidate-prefix fix passed all 154 backend aggregation tests,
contract sync, typecheck and build, and is now deployed as backend revision
56b6a017478bc87b93fdabf34df52d79837eef2f. Both scoped workers preserve the original
source epochs and resource limits; the 48 protected containers remain unchanged.
`staging-candidate-prefix-rollout.json` records this second isolated rollout.
The genuine browser gates are being rerun without relaxing the live requirements.

The candidate-prefix fix clears the range publication failure. The next genuine
run passes native live startup, TRev first data and subsequent source advance, but
fails footprint loading. A direct diagnostic receives 500 scoped price candles
with HTTP 200 and an HTTP 503 profile response, `Aggregation execution coverage
is incomplete`. The profile lookup incorrectly excludes the healthy certified
owner because its independent canonical prefix has expired. That geometry-reuse
fix is under backend validation; the live footprint catch-up gate is still open.

### Genuine scoped browser gate passed; R1 remains open

Backend 20c10ddc5078aac0e299e758d7fc93f044937f30 is deployed to both scoped workers.
The unchanged genuine browser gates now pass on the ARM64 development client:
native live data in 4,472 ms, TRev first data in 2,514 ms after selection, subsequent
source advance by 5,745 ms, 300 footprint observations and a live final source
status. The browser run completes in 16.2 seconds with no page errors, using
version 6. Actual retained state includes two origins and one pending gap; all
300 footprint canonical ordinals/CVD prefixes remain unknown. This is a real
source/browser gate, not independent raw financial reconciliation, deployed-client
acceptance or the complete performance matrix. The screenshot and
`staging-certified-browser.json` record the result.

A new, previously uncached Trade Size classification still returns HTTP 503 after
the shared canonical warm prefix has expired. The classification cannot be
reconstructed from price aggregates. Narrow architecture review recommends an
explicit persisted job descriptor separating the stable semantic anchor/options
from canonical replay availability, allowing the existing certified detail task
to classify genuine retained trades under the same domain. Existing v6 identities,
archives and sidecars must migrate without disposable-cache deletion. This fix
and earlier retained-raw certification remain required R1 work, not R2 deferrals.
Earlier closed persisted prefixes should also remain pageable when a later
canonical replay fails. Cross-venue benchmarks, full independent TRev financial
verification, remaining indicator/history integration and final documentation
still require their completion checks.

## Current staging evidence and first-use boundary — 2026-12-07

The shared `dev` checkout (`ba12d82`) was served by the local ARM64 Vite client
at `127.0.0.1:5173` against the private staging API. This is development-client
evidence, not an immutable frontend release. Remote staging was healthy and its
materializer backlog was empty; the deployed footprint workers still ran
`fb351ff`, before the latest local server `dev` commit `a56cf75`.

A refreshed health check found every Compose container healthy, the API-reported
Binance collector live, the materializer unpaused with an empty backlog, and the
disk guard unpaused with 98 GB free. The two failed host units were
`aide-check.service` and the unrelated Squawkdeck staging restore test. The
existing Vite process serves this `dev` checkout; the root page and proxied
history health routes both responded successfully. This verifies service and
client readiness, not aggregation acceptance by itself.

The focused frontend refresh passed 221 tests across 29 files, `pnpm typecheck`,
`pnpm build` and `git diff --check`. Build still reports the known dynamic-import
and large-chunk warnings.

The live browser matrix passed 20-minute candle composition, history paging and
live updates on Binance, Hyperliquid and Lighter. Switch times were 1.7s, 3.0s
and 4.6s; historical page times were 0.7s, 0.8s and 0.9s respectively. Lighter
returned 161 candles for its retained range and explicitly reported one
incomplete forming candle. Its Footprint view showed one live session bar with
`no backfill`; this does not establish historical coverage. The captured ARM64
heap rose from 31 MB to 47 MB across this browser journey; this is one sample,
not a bounded-memory or cross-venue performance qualification.

On the same client, the genuine Binance 12/8 TRev browser gate passed: first
data in 1.7s, source advancement in 3.2s, and 300 live footprint bars. The
one-second execution test paged history and rendered 459 candles and 300
footprint bars; interval switching took 13.1s and history paging 3.2s. A new
custom Trade Size classification on the certified 12/8 TRev domain returned
HTTP 200 throughout; the same owner also served a v6 Footprint response with
HTTP 200 and populated a 300-bar live view. Its history remained explicitly
capacity-limited, so this is not complete historical classification coverage.
See the current `staging-aggregation-matrix.json`,
`staging-certified-browser.json`, `staging-execution-seconds.json` and
`staging-trade-size-classification.json` receipts. They record the client URL,
checkout revision, source/worker diagnostics, response timings and limitations.

At this earlier increment, the stored independent Binance reconciliation
covered 50 closed 12/8 candles and 429 contiguous aggregate executions,
matching OHLC, volume, quote volume, delta/extrema, price rows and execution
times. A refresh attempt during that run could not connect to Binance's
aggregate-trade endpoint; the later bounded receipts below extend that
evidence to Binance Spot.

The separate first-use `TR 400–250` browser gate still fails at 120s against
the deployed `fb351ff` worker: it retained zero candles and reported pending
canonical replay. The capture says server-cache coldness was not established.
The current backend `dev` candidate `8cda869` includes the bounded unpinned
search up to 200,000 contiguous execution IDs and preserves version-one proof
semantics when reopening cached TRev ranges. The backend aggregation suite passes
165 tests; typecheck and build pass. This candidate has not been deployed or
measured against the staging source. Do not treat the bounded unit case as
first-use latency acceptance.

This increment does not close the other documented R1 gates: additional venue
execution aggregation, remaining indicator/time adapters, historical/live
replay equivalence across reconnect and gaps, or the cold/warm/pagination/
switching/transfer/memory matrix across venues and chart modes. No broad
performance or production-readiness claim follows from the samples above.

## Open Interest custom-time projection — 2026-12-07

`OpenInterestDataController` now tracks the actual ending time of each host
candle, including composed calendar and fixed custom-time buckets. Projection
uses the latest validated observation strictly before that bucket's exclusive
end, clamps future buckets to the current clock, and retains the original
source timestamp, freshness, unit verification, gap/reset and conflict rules.
Changing a custom time aggregation reprojects retained observations without
restarting the timeframe-independent raw feed. Numeric outputs stay aligned to
the selected candle opens. The indicator audit enables custom time only; its
TRev/event path remains explicitly unavailable.

Validation for this increment: 33 focused OI and compatibility tests pass across
three files; the production build/typecheck passes. The dedicated-worker browser
integration passes through the real FeedClient and worker with an explicitly
selected deterministic HTTP fixture. It checks custom 20-minute bars on a
five-minute native carrier, exact bucket-end source selection, retry behavior
and unchanged raw-history HTTP request count after changing aggregation. Its
JSON result and retry-state screenshot are
[`artifacts/candle-aggregation-r1/open-interest-custom-time-browser.json`](../artifacts/candle-aggregation-r1/open-interest-custom-time-browser.json)
and
[`artifacts/candle-aggregation-r1/open-interest-custom-time-retry.png`](../artifacts/candle-aggregation-r1/open-interest-custom-time-retry.png).
This fixture does not establish a genuine venue observation or TRev
compatibility.

This closes only the Open Interest custom-time projection gap. Net Longs &
Shorts, Effort–Result, Market Conditions, Heatmap and Order Walls still need
their own time-boundary adapters or a documented semantic reason to remain
disabled. Cross-venue execution sources, replay equivalence, first-ever TRev
cold-start latency, durable paging, and the broader staging/performance matrix
remain open.

## Multi-Venue CVD custom-time projection — 2026-12-07

`CvdDataController` now uses the selected time aggregation identity and each
host candle's actual exclusive end for numeric-output projection and history
viewport demand. Compatible history grids are selected from the target period
and source's one-minute base: 20-minute candles use 20-minute CVD points, 7-minute
candles use one-minute points, and calendar months use daily points. The worker
subscription remains timeframe-independent; changing the chart timeframe
reprojects retained values and updates only the bounded history viewport. CVD
continues to sample the latest confirmed cumulative observation at or before
the target end, preserve source/session reset times, and mark incomplete or
misaligned coverage partial. No finer-than-source trade detail is inferred.

Validation: 31 focused tests pass across CVD projection, native candle
projection and aggregation compatibility. `pnpm typecheck` and the staging-mode
build with tiered CVD selected pass, with the existing dynamic-import and
large-chunk warnings. Both warm and native-correction cases of
`tests/browser/cvd-tiered-chart.spec.ts` pass on the
isolated opt-in staging Vite configuration. The browser fixture renders 144
20-minute candles from a 5-minute native carrier, verifies actual bucket ends,
20-minute CVD points, aligned 144-value numeric output with complete fixture
coverage, correct warm/corrected totals, retained history through timeframe
changes, and one unchanged CVD subscription. The source and candle HTTP/socket
responses are explicitly controlled fixtures. This is deterministic browser
integration evidence, not genuine venue acceptance, production readiness or a
rendering-performance measurement.

This closes the CVD custom-time projection gap only. Net Longs & Shorts custom-time
projection is documented below. Effort–Result, Market Conditions, Heatmap and
Order Walls still need their own time-boundary adapters or a documented semantic
reason to remain disabled.
Cross-venue execution sources, replay equivalence, first-ever TRev cold-start
latency, durable paging, and the broader staging/performance matrix remain open.

## Effort–Result custom-time compatibility — 2026-12-07

Effort–Result's detector already uses its independent, ordered Binance execution
clock: a rolling 30-second evaluation window, actual-time signed points and
outcome seconds. It does not consume host candle counts or change its
calibration when the chart interval changes. Its overlay resolves those actual
UTC timestamps through the chart time scale, which also represents custom-time
candles. Custom-time charts are therefore compatible without rebucketing the
detector or changing its execution subscription. TRev remains blocked because
an event ordinal cannot represent these independently timed windows and
outcomes.

Validation: compatibility tests allow custom time and continue to refuse TRev.
The focused browser fixture selects a seven-minute custom interval, retains the
same explicit execution-fixture event identity, confirms one fixture
subscription, and verifies the event remains visible and hit-testable on the
custom-time chart. This is deterministic fixture evidence; it does not establish
genuine venue data, live detector acceptance or performance qualification.

## Net Longs & Shorts custom-time projection — 2026-12-07

`NetPositioningHistory` now groups retained timestamped positioning intervals by
the selected custom-time bucket. A timeframe change reprojects its existing
bounded observations in place; it does not change the raw positioning request or
restart the shared source subscription. The chart pane carries the selected time
spec for bucket-end labels, cumulative continuity and inclusive range-measurement
bounds, including actual calendar-month lengths. Missing/unavailable intervals
remain explicit and no missing candles or values are synthesized. The indicator
compatibility audit enables custom time and continues to block TRev/event bars,
whose source intervals do not have a supported event-candle projection.

Validation: 51 focused tests pass across Net Positioning, its pane layout and
indicator compatibility. They cover custom 20-minute grouping, retained-data
reprojection to calendar months, cumulative continuity across actual month
boundaries, inclusive range end times and explicit TRev unavailability.
`pnpm typecheck`, the production build and the diagnostics build pass; both builds
retain the known dynamic-import and large-chunk warnings. The focused browser
fixture passes through the chart selector with a seven-minute custom interval. It
verifies the existing positioning subscription count and request count stay
unchanged, retained intervals are present on the new grid, and the pane range
ends at the selected candle's actual aggregation end. Unrelated history routes
remain explicit 503 fixture refusals. This is deterministic fixture evidence,
not genuine venue acceptance, TRev support or performance qualification.

This closes Net Longs & Shorts custom-time projection only. The other time-boundary
adapter evidence is recorded below. Cross-venue execution sources, replay
equivalence, first-ever TRev cold-start latency, durable paging and the broader
staging/performance matrix remain open.

## Remaining chart time-boundary adapters — 2026-12-07

Market Conditions now keys its calculation frames by the selected aggregation,
uses each custom candle's actual end for continuity and alert timestamps, and
annualizes volatility using observed bucket durations. It excludes incomplete
composed candles. Coverage-only and aggregation-end corrections replay the
affected calculation even when OHLC is unchanged. Dashboard mode keeps the
custom chart frame alongside its configured native timeframe frames. TRev/event
candles remain unavailable for this indicator.

Order-book Heatmap records the collector's explicit prepared depth-tier period
and maps both edges of each observed bucket through the chart's fractional time
mapping. Raw 250/500 ms collector buckets keep their prior native-chart slot
semantics. Order Walls pads custom-time viewport requests by the actual prior
and following selected time buckets, then clips to retained history and current
time; wall observations keep their real timestamps. These adapters do not
increase retained depth history or create missing observations.

Validation: six focused Vitest files report 125 passed and one explicitly
expected-fail; `pnpm typecheck` and `pnpm build` pass. The build retains its
existing dynamic-import and large-chunk warnings. Four headless Playwright
fixture checks pass, including custom seven-minute candle ends and Order Walls
bucket padding. All browser/source assertions use explicit local fixtures; this
does not establish venue connectivity, deployed-worker acceptance, cold-start
latency or platform performance.

This closes the Market Conditions, Order-book Heatmap and Order Walls
custom-time compatibility gaps only. R1 remains incomplete: first-ever TRev
initialization, additional venue sources, synchronization and full historical/live
replay, durable paging and the broader staging/performance matrix remain open.

## Development validation refresh — 2026-12-07

The current primary `dev` checkout (`a66769d`) passes the six focused aggregation
and indicator Vitest files (95 tests), the four Market Conditions browser fixture
cases, `pnpm typecheck` and a diagnostics staging-mode Vite build. The browser
run used the existing Vite process whose working directory is this `dev` checkout.
Its injected `VITE_BUILD_COMMIT` is stale (`2922100`), so that runtime label is
not used as source or release evidence. The build retains the known dynamic-import
and large-chunk warnings.

The adjacent server `dev` checkout (`8cda869`) passes contract synchronization,
all 165 aggregation tests, `pnpm typecheck` and `pnpm build`. This verifies the
bounded first-use TRev candidate locally; it does not measure its first-use
latency against retained live executions.

The staging health preflight found the perpetual collector live, the history
materializer backlog empty, the disk guard clear with 98 GB free, and the local
history/current SSH lanes plus Vite proxy healthy. Both footprint workers still
run `fb351ff`; `8cda869` is not deployed there. `aide-check.service` and the
unrelated Squawkdeck staging restore test were the only failed host units. No
aggregation acceptance gate or performance matrix was run in this refresh.

Direct perpetual footprint-worker health reports aggregation enabled with eight
cached jobs, one pending and none failed. The cached job descriptors were not
enumerated, so this does not establish whether `TR 400–250` is server-cache cold.

These checks establish development build/test readiness and current staging
health only. They do not close R1's first-ever TRev live gate, additional venue
sources, cross-reconnect historical/live replay, durable paging acceptance or
the requested staging/performance matrix.

## First-use TRev preset measurements — 2026-12-07

Three first-use browser runs used genuine Binance perpetual executions through
the local ARM64 development client. A read-only inventory immediately before
each selection found no persisted job for that TRev spec; after the first data,
one matching descriptor existed. The perpetual aggregation worker reported the
same build (`9120abc`) before and after each run. All captured aggregation
responses were HTTP 200, the runtime reported `fixture: false`, and the browser
reported no page errors.

- `TR 70–42`: first data 4.597s, later live advancement 8.712s, and Footprint
  ready 1.025s after switching. The final panel showed 120 candles and 120
  footprint bars. See the [receipt](../artifacts/candle-aggregation-r1/staging-large-trev-r1-70-42.json),
  [cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-r1-70-42-cache-preflight.json)
  and [capture](../artifacts/candle-aggregation-r1/staging-large-trev-r1-70-42-footprint.png).
- `TR 100–60`: first data 5.405s, with 21 visible bars in the first-data snapshot;
  later live advancement took 21.268s and Footprint became ready in 1.678s. The
  final panel showed 359 candles and 118 footprint bars. See the [receipt](../artifacts/candle-aggregation-r1/staging-large-trev-r1-100-60.json),
  [cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-r1-100-60-cache-preflight.json)
  and [capture](../artifacts/candle-aggregation-r1/staging-large-trev-r1-100-60-footprint.png).
- `TR 150–90`: first data 4.622s, later live advancement 59.875s, and Footprint
  ready 0.880s after switching. The final panel showed 486 candles and 33
  footprint bars. See the [receipt](../artifacts/candle-aggregation-r1/staging-large-trev-r1-150-90.json),
  [cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-r1-150-90-cache-preflight.json)
  and [capture](../artifacts/candle-aggregation-r1/staging-large-trev-r1-150-90-footprint.png).

The client checkout was `f596b72` on `dev`, served at `127.0.0.1:5173`. Its
Vite process used this checkout as its working directory, but the injected
`VITE_BUILD_COMMIT` was stale (`2922100`); the receipt's Git revision identifies
the source checkout and is not an immutable release identifier. These runs
measure first data, live advancement and footprint readiness only. They do not
independently reconcile the 70–42/100–60/150–90 financial outputs, establish a
latency service level, measure render performance, or qualify other venues.

The cold `TR 250–150` browser gate did not pass within 120 seconds. Its preflight
found no matching TRev descriptor before selection and found one afterward; the
browser captured 95 successful HTTP responses and no page errors, but the final
frame still had zero visible candles (`records: 2000`, `pages: 48`). The selected
panel reported row price `1` while the aggregation requests used `0.1`, so this
receipt does not support a row-price-specific conclusion. It does show that this
first-use attempt produced no candles in the observed window. See the [failure
receipt](../artifacts/candle-aggregation-r1/staging-large-trev-r1-250-150-failure.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-r1-250-150-cache-preflight.json)
and [capture](../artifacts/candle-aggregation-r1/staging-large-trev-r1-250-150-failure.png).
The `TR 400–250` first-use gate also remains unaccepted; its earlier failures did
not establish a cold server cache.

The follow-up perpetual scheduler change in server commit `170f82c` alternates
bounded work between the active certified range and a refresh candidate, so
refresh scanning cannot starve the active range. Contract synchronization, all
169 server aggregation tests, server typecheck and build pass. This commit is on
server `dev` but is not deployed; current staging still reports worker build
`9120abc`.

A fresh staging readiness check found healthy Compose services, a live Binance
collector, an empty history materializer backlog and 97 GB free. The failed host
units were `aide-check.service` and the unrelated Squawkdeck restore test. This
readiness evidence does not turn the failed 250–150 gate into acceptance.

R1 remains incomplete. First-use initialization for 250–150 and 400–250,
additional venue execution sources, cross-reconnect historical/live replay,
durable paging and the broader staging/performance matrix remain open.

## Warm-cache large TRev browser attempt — 2026-12-07 UTC

The ARM64 `dev` client (`59ae61a`) ran the existing 250–150 descriptor in warm
mode against the currently deployed staging worker. A read-only preflight found
one matching job before selection (454,000 canonical records, incomplete).
The first v6 response carried 23 candles after 6.384 s. The gate then failed:
the latest execution did not advance during the following 90 s, and one
aggregation response was HTTP 503. The captured range progress remained at
27,749 records / 147 pages while the source watermark advanced. The post-run
preflight still found one incomplete job, now with 538,000 canonical records;
this separate canonical count does not establish successful range delivery.
Footprint acceptance was not reached. See the [failure receipt](../artifacts/candle-aggregation-r1/staging-large-trev-250-150-warm-validation-failure.json)
and before/after [cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-250-150-warm-validation-cache-preflight.json),
[postflight](../artifacts/candle-aggregation-r1/staging-large-trev-250-150-warm-validation-postflight.json).

Remote services and collection were healthy, the history materializer was
caught up, and the local browser used the `dev` checkout. Staging's worker image
was `8cda869`; its API build marker reported `9120abc`, while the backend `dev`
candidate is `170f82c`. The candidate's fair scheduling change is therefore not
validated by this attempt. This is a failed warm-cache delivery check, not
cold-start or live-stream acceptance. R1 remains open.

## Warm 400–250 staging recheck — 2026-12-07 UTC

A read-only readiness probe at 21:31 UTC returned HTTP 200 from the history
health endpoint and both v1 health paths. Binance collection was live; the
history materializer was caught up with an empty backlog and was not paused;
the root filesystem had about 103 GB free. The history API reported build
`144971d`, the perpetual aggregation worker reported `9120abc`, and the spot
footprint worker image was `8cda869`. The `170f82c` scheduler candidate remains
on server `dev` and is not deployed. `aide-check.service` and the unrelated
Squawkdeck `staging-restore-test.service` were failed host units. These health
checks are not aggregation acceptance. See the [bounded readiness receipt](../artifacts/candle-aggregation-r1/staging-runtime-health-2026-12-07.json).

The ARM64 client (`3993079`, branch `dev`) ran the 400–250 gate in explicitly
warm-cache mode. A read-only preflight found one matching persisted job with
258,000 canonical records and incomplete coverage; the same record count and
incomplete state remained after the run. The browser reported `fixture: false`,
97 aggregation responses with HTTP 200, and no page errors. The 120-second
first-data gate failed with zero visible candles. Replay progress advanced from
1,681 records / 81 pages to 165,681 records / 163 pages, but the last
`observedThrough` was still about 3h28m before the requested viewport start.
The worker's failed-job count changed from zero to one; the health response did
not expose a cause. Live-advance and Footprint gates were not reached. See the
[failure receipt](../artifacts/candle-aggregation-r1/staging-large-trev-400-250-warm-9120-failure.json),
[before/after cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-400-250-warm-9120-cache-preflight.json)
and [browser capture](../artifacts/candle-aggregation-r1/staging-large-trev-400-250-warm-9120-failure.png).

This is a failed warm delivery attempt on `9120abc`; it does not validate
`170f82c`, establish cold-start behavior, or close R1.

## Large TRev staging follow-up and candidate validation — 2026-12-07 UTC

A later ARM64 client run (`74d3409`) selected `TR 400–250` against the staging
worker build `8cda869`. Its 120-second first-data gate ended with zero visible
candles and zero Footprint bars. The captured browser error list was empty; 97
aggregation requests were counted, with 93 captured HTTP 200 responses and no
captured non-200 status. The final status still reported 1,681 trades applied;
certification progress was 162,000 records across 81 pages, with cursor
`3608193351` and source watermark `3608345751`. A separate 20-second diagnostic
also ended with zero candles (17 requests, 16 captured HTTP 200 responses). These
are failed delivery attempts, not first-data acceptance. See the [120-second
failure](../artifacts/candle-aggregation-r1/staging-large-trev-8cda869-failure.json),
[diagnostic failure](../artifacts/candle-aggregation-r1/staging-large-trev-8cda869-diagnostic-failure.json),
their [captures](../artifacts/candle-aggregation-r1/staging-large-trev-8cda869-failure.png)
and [diagnostic capture](../artifacts/candle-aggregation-r1/staging-large-trev-8cda869-diagnostic-failure.png),
and [post-failure cache snapshot](../artifacts/candle-aggregation-r1/staging-large-trev-post-failure-cache.json).
The post-run snapshot found the matching descriptor with 258,000 canonical
records and incomplete coverage; it cannot establish whether that server job
existed before selection.

The current server `dev` candidate is `f199736`, which uses the bounded
10,000-row / 4 MiB certified replay quantum and includes the fair active-range
scheduling change from `170f82c`. In the local server checkout, 29 focused
certified-build/task/range-job tests pass; the shared-contract check, typecheck
and full server build pass. The client `dev` checkout (`b8b9245`) passes 247
focused aggregation/indicator tests across 17 files. `pnpm build` and
`pnpm build:staging:diagnostics` pass with the existing dynamic-import and
large-chunk warnings. The diagnostics build was restored after the production
build so the existing preview continues to serve diagnostics assets. These are
local deterministic validation results.

A read-only predeploy preflight at 22:11 UTC reports the staging perpetual worker
still on `9120abc`; it finds one matching `400–250` job with 258,000 canonical
records and incomplete coverage. The history API reports `144971d`; the
collector is live, the history materializer is caught up and unpaused, and the
root filesystem has about 97 GB free. The two failed host units remain
`aide-check.service` and the unrelated Squawkdeck staging restore test. The
candidate has not been deployed or measured against this state. See the
[predeploy cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-predeploy-preflight.json).

No `400–250` staging acceptance, cold-start claim, cross-venue TRev acceptance,
historical/live replay equivalence, or broader performance qualification follows
from these checks. R1 remains open.

## Cold Binance TR 32–19 first-use display — 2026-12-07 UTC

The ARM64 `dev` client at source commit `6fa0fd4` ran against the staging
perpetual worker `f199736`. Read-only preflight found no matching `TR 32–19` /
`0.1` descriptor before selection; after first data it found one descriptor with
zero canonical records and incomplete coverage. The browser used genuine
Binance executions (`fixture: false`), received ten HTTP 200 wire-v6 aggregation
responses, and reported no page errors. First data appeared in 2.512 s with 471
visible bars; a later live execution advanced after 5.488 s, and Footprint was
ready after 6.430 s with 300 retained bars and four visible statistics. The
final panel held 475 candles. See the [browser receipt](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-cold.json),
[cold-cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-cold-cache-preflight.json)
and [capture](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-cold-footprint.png).

This validates a cold-cache live first-use display for one smaller Binance
perpetual TRev preset. The post-run descriptor had no canonical records at the
observed preflight, so the result does not establish completed historical
preparation, cold first-use for `250–150` or `400–250`, complete coverage,
durable paging, other-venue TRev, replay equivalence or performance.

## Pending-prefix handling and staging recheck — 2026-12-07 UTC

The client now selects the earliest certified origin while the range catalogue
reports earlier history as pending, keeps that page pending when the earliest
origin has not reached the requested boundary, and retargets the request when a
new earlier origin is certified. Five focused range/history test files pass
(26 tests); `pnpm typecheck` and `pnpm build:staging:diagnostics` pass. The build
retains the existing dynamic-import and large-chunk warnings. These checks
validate the client contract, not durable server paging.

A fresh read-only preflight at 23:52 UTC found the staging perpetual worker on
`f199736` and a matching 400–250 job with 258,000 canonical records and
incomplete coverage. The history API health endpoint reported `144971d`. The
worker snapshot also reported pending and failed jobs; this health state does
not identify their causes. The 400–250 ARM64 browser gate received live candles
and Footprint data, but the requested page before the first returned execution
was unavailable: 49 candles were reported as loaded, while zero earlier
execution keys were added. This is not earlier-page acceptance. See the
[failure receipt](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-400-250-history-owner-history-page-failure.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-400-250-history-owner-cache-preflight.json)
and [browser capture](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-400-250-history-owner-history-page-failure.png).

The stricter `32–19` ARM64 browser check ran through the verified `dev` staging
Vite client at `127.0.0.1:5173`. Genuine Binance data was used (`fixture: false`),
the page reported no browser errors, and v6 history responses were received.
The read-only preflight found one matching row-price descriptor before and after
selection, but it held zero canonical records at both points. First data took
4.599 s, a later live candle arrived after 8.825 s, Footprint became ready in
1.919 s, and the earlier page completed in 3.583 s. That page added 500 candles;
selecting the earlier range showed six visible candles and four visible
Footprint statistics, and returning to the live range showed four visible
candles and three Footprint statistics. See the [receipt](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-history-pending-fix.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-history-pending-fix-cache-preflight.json)
and [capture](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-history-pending-fix-footprint.png).

The 32–19 result validates this live earlier-page render path only. The client
was a mutable ARM64 `dev` checkout, the matching descriptor was empty, and the
test did not verify immutable-release behavior, reload persistence, full
historical/live replay equivalence, other venues, or a performance matrix. R1
remains incomplete: 250–150 cold first-use, 400–250 earlier-page continuity,
additional venue execution sources, cross-reconnect reconciliation, durable
paging and the cross-venue performance matrix remain open.

## Updated staging gates — 2026-12-08 UTC

The ARM64 `dev` client at commit `76723ed` ran the 250–150 gate in warm mode
against the staging worker `f199736` and history API `144971d`. Preflight found
one matching descriptor with 538,000 canonical records and incomplete coverage;
after the run it held 560,000 records and was still incomplete. First visible
data took 71.868 s, a later execution advanced the candle after 85.214 s, and
Footprint became ready in 2.571 s. The final panel showed 91 candles and 89
Footprint bars, with four visible candles and four Footprint statistics. This is
warm delivery evidence only: the job was already populated and remained
incomplete. See the [receipt](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-250-150-worker-followup.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-250-150-worker-followup-cache-preflight.json)
and [capture](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-250-150-worker-followup-footprint.png).

The same client passed the certified Binance `TR 12–8` smoke: native startup
took 4.269 s, first TRev data took 5.899 s, a later source execution advanced
within 7.612 s, and Footprint rendered. The final state included 500 candles,
300 Footprint bars, two certified origins and one pending gap; all 300
Footprint bars still had unknown canonical ordinals and CVD prefixes. The
client reached live status, but this does not establish complete canonical
replay or cross-reconnect equivalence. See the [receipt](../artifacts/candle-aggregation-r1/staging-certified-browser.json)
and [capture](../artifacts/candle-aggregation-r1/staging-certified-footprint.png).

These runs improve live delivery coverage for `250–150` warm mode and `12–8`
Binance TRev. They do not close `250–150` cold first-use, `400–250` earlier-page
continuity, full historical/live replay, other-venue TRev acceptance, durable
page persistence, or the cross-venue performance matrix. R1 remains incomplete.

## Warm 400–250 earlier-page render — 2026-12-08 UTC

The ARM64 `dev` client at source commit `8fd4ca0` ran the opt-in browser gate
against the staging perpetual worker `f199736`. The exact `400–250` / `0.1`
row-price preflight found one persisted descriptor with 258,000 canonical
records before selection and the same incomplete descriptor after the run. This
was a warm run, not a cold-start result. The client reported `fixture: false`,
16 aggregation responses all returned HTTP 200, and no browser errors. First
visible candles appeared in 1.341 s, a later source execution advanced the
candle in 10.063 s, and Footprint was ready in 2.129 s.

Loading one earlier page completed in 3.631 s and added 49 candles before the
previous first execution. Moving the chart to that earlier range showed eight
visible candles, eight populated Footprint bars and eight Footprint statistics;
returning to the live edge showed 12 candles, 12 populated bars and 12
statistics. The final panel held 154 candles and 133 populated Footprint bars.
See the [browser receipt](../artifacts/candle-aggregation-r1/staging-large-trev-r1-400-250-current3.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-r1-400-250-current3-cache-preflight.json),
[earlier-page capture](../artifacts/candle-aggregation-r1/staging-large-trev-r1-400-250-current3-earlier-page-footprint.png)
and [live-edge capture](../artifacts/candle-aggregation-r1/staging-large-trev-r1-400-250-current3-footprint.png).

This closes the earlier-page-to-visible-Footprint path for this warm Binance
perpetual run. It does not establish cold initialization, full source coverage,
reload or server-restart persistence, gap-free historical/live replay, other
venue support, or performance across devices. R1 remains incomplete.

## Earlier and later cached-range navigation on the current client — 2026-12-08

The ARM64 `dev` client at source commit `6ab488d` passed the updated
`32–19` Binance perpetual browser gate against worker `f199736` and history API
`144971d`, with `fixture: false` and no page errors. First visible data took
2.312 s, a later live candle arrived after 6.915 s, and Footprint became ready
in 7.826 s. The exact `32–19` / `0.1` descriptor existed before selection, but
the read-only inventory reported zero canonical records both before and after;
this is descriptor-existing evidence, not a warm-data acceptance.

Loading one earlier page completed in 2.989 s and returned 500 candles. The
browser then used the chart's earlier-range control and rendered eight candles,
eight populated Footprint bars and eight statistics in that older run. Returning
through the later-range control rendered seven candles, seven populated bars and
seven statistics in the active run. See the [browser receipt](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-current-segment-nav.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-current-segment-nav-cache-preflight.json),
[earlier-range capture](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-current-segment-nav-earlier-page-footprint.png)
and [later-range capture](../artifacts/candle-aggregation-r1/staging-large-trev-f199736-32-19-current-segment-nav-footprint.png).

This validates one mutable-client range-navigation path with incomplete
coverage. It does not establish persisted canonical paging, reload or
server-restart recovery, complete history, cross-reconnect replay equivalence,
cold initialization for `250–150` or `400–250`, other-venue execution
aggregation, or the requested cross-venue performance matrix. R1 remains
incomplete.

## Warm 400–250 page and viewport render — 2026-12-08 UTC

The ARM64 `dev` client at source commit `6ab488d` passed the warm
`TR 400–250` / `0.1` browser gate against worker `f199736`. Before and after
the run, the read-only inventory found the same matching descriptor with
258,000 canonical records and incomplete coverage. The run used genuine Binance
data (`fixture: false`) and reported no page errors. First visible candles took
0.902 s, a later execution advanced after 10.625 s, Footprint became ready in
2.124 s, and the browser gate passed in 41.5 s.

The earlier-page request returned 50 candles in 8.485 s and prepended them
before execution `binance:perpetual:BTCUSDT:agg:3609229378`. The renderer showed
an older viewport with eight candles, eight populated Footprint bars and eight
statistics, then a programmatic return to the active range showed 12 of each.
The page joined the same contiguous active run, so this did not exercise the
separate cached-range controls. The capture still says “Earlier candles not
loaded”; response coverage remained `complete: false`. See the [browser
receipt](../artifacts/candle-aggregation-r1/staging-large-trev-r1-400-250-current4.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-r1-400-250-current4-cache-preflight.json),
[earlier-page capture](../artifacts/candle-aggregation-r1/staging-large-trev-r1-400-250-current4-earlier-page-footprint.png)
and [active-range capture](../artifacts/candle-aggregation-r1/staging-large-trev-r1-400-250-current4-footprint.png).

This closes one warm page-to-viewport path. It does not establish cold first-use,
complete canonical coverage, reload or server-restart persistence, gap-free
historical/live replay, other-venue aggregation, or the cross-venue performance
matrix. R1 remains incomplete.

## Independent Binance reconciliation for TRev 12–8 — 2026-12-08 UTC

The ARM64 `dev` client at source commit `6ab488d` independently reconciled
50 closed Binance USD-M `TR 12–8` / `0.1` candles against the venue's public
aggregate trades. The checked source IDs were contiguous from `3609358452`
through `3609358931` (480 aggregate executions) across a 12.5-second candle
window. Exact checks passed for OHLC, base and quote volume, signed quantity and
notional delta extrema, price-row quantities and notionals, and first/last
execution times. The staging response was 1,069,300 bytes. See the [bounded
reconciliation receipt](../artifacts/candle-aggregation-r1/staging-independent-trev-reconciliation-2026-12-08-r2.json).

The response state was `building` and its coverage remained `complete: false`;
the result validates only these 50 returned closed candles. It does not establish
full-history coverage, another TRev preset or venue, or platform performance.
The earlier 12–8 live smoke and this bounded calculation do not close the
cross-reconnect, durable paging or broader staging gates. R1 remains incomplete.

## Warm 400–250 earlier-page and workspace reload replay — 2026-12-08 UTC

The ARM64 `dev` client served this checkout with the capability-refresh fix in
the working tree; the browser receipt records base revision `6ab488d`. The
staging worker remained `f199736`. Exact-spec/row-price preflight found one
matching `TR 400–250` / `0.1` descriptor with 258,000 canonical records before,
after first data, and at the end; coverage was incomplete throughout. The run
used genuine Binance executions (`fixture: false`) and reported no browser
errors. First data took 0.913 s, a later live update arrived after 13.139 s,
Footprint became ready in 1.375 s, and the earlier-page request completed in
8.396 s with 52 candles.

The earlier viewport rendered eight candles, eight populated Footprint bars
and eight statistics; returning to the active range rendered 12 candles, 11
populated Footprint bars and 11 statistics. After workspace reload, the
selector and Footprint mode were restored, the client used wire v6, and the
five checked recent closed candles replayed with matching identity, execution
bounds, OHLC, volume and closure state. The final viewport showed four candles
and four Footprint statistics. Captures use the project Dark theme. See the [browser
receipt](../artifacts/candle-aggregation-r1/staging-large-trev-capability-refresh-400-250.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-capability-refresh-400-250-cache-preflight.json),
[earlier-range capture](../artifacts/candle-aggregation-r1/staging-large-trev-capability-refresh-400-250-earlier-page-footprint.png)
and [active-range capture](../artifacts/candle-aggregation-r1/staging-large-trev-capability-refresh-400-250-footprint.png).

This validates one warm Binance page/render/workspace-reload replay path against
an incomplete mutable staging descriptor. It does not establish cold
first-use, complete source coverage, persistence of the earlier-page slice
across reload, server-restart recovery, full historical/live or cross-reconnect
equivalence, another venue, or the cross-venue performance matrix. R1 remains
incomplete.

## Cold Binance Spot TRev first-use — 2026-12-08 UTC

The ARM64 `dev` client at source revision `6ab488d`, including the working-tree
capability-refresh change, selected Binance Spot `TR 250–150` / `0.01` with no
matching descriptor or canonical records in the read-only preflight. The
deployed Spot worker was `iqterminal-candle-aggregation:8cda869-36ed021c46d0`.
The browser used genuine Binance executions (`fixture: false`); all observed
aggregation responses used wire v6 and returned HTTP 200, with no page errors.
First data appeared in 6.810 s, a later execution advanced the candle after
14.379 s, and Footprint became ready in 15.430 s. The final panel held 728
candles and 300 Footprint bars, with four visible candles and four populated
Footprint statistics.

After first data, the exact descriptor contained 28,000 canonical records and
coverage was still incomplete. The UI reported that earlier history exceeded
the retained source cache, and this run did not load an earlier page. See the
[browser receipt](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-250-150-cold-2026-12-08.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-250-150-cold-2026-12-08-cache-preflight.json)
and [Footprint capture](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-250-150-cold-2026-12-08-footprint.png).

This validates one cold-cache Binance Spot first-use path for `250–150`. It does
not establish cold first-use on Binance perpetual, complete history, historical
paging, reload or server-restart recovery, other-venue TRev, or the requested
cross-venue performance matrix. R1 remains incomplete.

## Warm TRev page replay after workspace reload — 2026-12-08 UTC

The ARM64 `dev` client at source revision `d7c211a` ran Binance perpetual
`TR 400–250` / `0.1` against staging worker `f199736`. The exact-spec/row-price
preflight found one descriptor with 258,000 canonical records before and after
the run; coverage was incomplete. The client used genuine Binance executions
(`fixture: false`) and reported no page errors. First data took 1.523 s, a later
execution advanced after 20.398 s, Footprint became ready in 3.360 s, and the
earlier-page request completed in 6.933 s with 54 closed candles.

After workspace reload, five recent closed candles replayed with matching
identity, execution bounds, OHLC, volume and closure state. The browser
re-requested the same earlier-page execution boundary and received the same 54
closed candles; the SHA-256 of the prior and reloaded page contents matched.
The reloaded earlier viewport rendered eight candles, eight populated
Footprint bars and eight statistics. The receipt records one initial legacy
Footprint request that returned HTTP 503 before capability refresh; the client
then used wire v6 and completed the candle and page replay. Across the 31
aggregation responses, 30 returned HTTP 200 and that one legacy response
returned 503. See the [browser receipt](../artifacts/candle-aggregation-r1/staging-large-trev-capability-refresh-400-250-page-reload-v2.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-large-trev-capability-refresh-400-250-page-reload-v2-cache-preflight.json),
[earlier-page capture](../artifacts/candle-aggregation-r1/staging-large-trev-capability-refresh-400-250-page-reload-v2-earlier-page-footprint.png)
and [reloaded-page capture](../artifacts/candle-aggregation-r1/staging-large-trev-capability-refresh-400-250-page-reload-v2-reloaded-earlier-page-footprint.png).

This validates one warm Binance page request, exact replay across a workspace
reload and rendered re-fetch against an incomplete staging descriptor. It does
not establish cold perpetual first-use, complete coverage, persistence across a
server restart, full historical/live or cross-reconnect equivalence, another
venue, or the cross-venue performance matrix. R1 remains incomplete.

## Real-staging native interval matrix — 2026-12-08 UTC

The ARM64 `dev` client at `235329e` passed
`tests/browser/staging-aggregation-matrix.spec.ts` against real staging APIs
and public venue feeds (`fixture: false`). Binance and Hyperliquid each reached
1,000 live native 1-minute candles. Their composed 20-minute charts loaded 287
candles; changing intervals took 1.008 s and 1.780 s, the earlier-range loads
took 552 ms and 742 ms, and the observed live updates followed 53 ms and 29 ms
later. Lighter loaded 162 composed 20-minute candles; its interval change took
4.744 s, earlier-range load 794 ms and observed update 12 ms. These are single
ARM64 dev-route observations, not performance qualification.

The Lighter 5-minute panel then displayed one session Footprint bar and cell.
Footprint status was live, while panel status was stale and coverage was gapped;
the source explicitly reports session prints only and no backfill. The request
log contains 36 HTTP 200 responses and five HTTP 502 responses, all for
`/market-data/v1/alerts/session`; there were no page errors. See the [browser
receipt](../artifacts/candle-aggregation-r1/staging-aggregation-matrix.json).

This confirms native-candle time composition on Binance, Hyperliquid and
Lighter, plus one live-only Lighter Footprint sample. It does not validate TRev
or execution-backed history on another venue, gap-free replay, historical
Footprint coverage on Lighter, sustained FPS, or the requested cross-venue
performance matrix. R1 remains incomplete.

## Live Binance execution-backed seconds — 2026-12-08 UTC

The ARM64 `dev` client at `235329e` passed
`tests/browser/staging-execution-time-aggregation.spec.ts` against genuine
Binance staging executions (`fixture: false`). Native readiness took 6.653 s;
switching to 1-second execution candles took 3.899 s, and the earlier-range
request completed in 1.806 s. The final chart held 446 candles, 300 Footprint
bars and six visible statistics in live Footprint mode. All 20 aggregation
responses returned HTTP 200, with no browser errors. See the [browser
receipt](../artifacts/candle-aggregation-r1/staging-execution-seconds.json)
and [capture](../artifacts/candle-aggregation-r1/staging-seconds-footprint.png).

This verifies one live Binance seconds/history/Footprint path. It is not TRev
first-use, another-venue execution support, full replay equivalence or a
platform-performance measurement.

## Certified Binance TRev live-update follow-up — 2026-12-08 UTC

The same ARM64 `dev` client passed
`tests/browser/staging-certified-aggregation.spec.ts` with real staging data
(`fixture: false`). Native readiness took 5.492 s, `TR 12–8` first data took
3.433 s, and a later source execution advanced the selected candle 5.798 s
after selection. The chart rendered 558 candles and 300 Footprint bars; all six
observed aggregation responses used wire v6 and returned HTTP 200, with no
browser errors.

The renderer still reported 300 of 300 Footprint bars without canonical
ordinals or CVD prefixes. The range catalogue had two origins and one gap. This
is live TRev delivery evidence, not gap-free replay or full historical/live
equivalence. See the [browser receipt](../artifacts/candle-aggregation-r1/staging-certified-browser.json)
and [capture](../artifacts/candle-aggregation-r1/staging-certified-footprint.png).
R1 remains incomplete.

## Warm Binance Spot TRev page replay after workspace reload — 2026-12-08 UTC

The ARM64 `dev` client at source commit `5a7ee62` ran Binance Spot
`TR 400–250` / `0.01` against staging worker
`iqterminal-candle-aggregation:8cda869-36ed021c46d0`. The exact-spec/row-price
preflight found one descriptor with 720,000 canonical records and incomplete
coverage before selection. It held 736,000 records after first data and 804,000
at the end, still incomplete. This was a warm-cache run. Genuine Binance Spot
executions were used (`fixture: false`); 54 observed aggregation responses all
returned HTTP 200, the browser used wire v6, and no page errors were reported.
First data appeared in 2.356 s, a later execution advanced after 10.967 s, and
Footprint became ready in 1.425 s.

The earlier-page request returned 500 closed candles in 1.172 s. The selected
earlier range rendered eight candles, eight populated Footprint bars and eight
statistics. Workspace reload restored the TRev selection and Footprint mode;
five checked recent closed candles replayed with matching identity, execution
bounds, OHLC, volume and closure state. Re-requesting the earlier page returned
500 closed candles; all overlapped the original page with an identical SHA-256.
The reloaded earlier viewport again rendered eight candles, eight populated
Footprint bars and eight statistics. See the [browser
receipt](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-profile-debug-2026-12-08.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-profile-debug-2026-12-08-cache-preflight.json),
[Playwright report](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-profile-debug-2026-12-08-playwright.json),
[earlier-page capture](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-profile-debug-2026-12-08-earlier-page-footprint.png)
and [reloaded-page capture](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-profile-debug-2026-12-08-reloaded-earlier-page-footprint.png).

This validates one warm Binance Spot page/render/workspace-reload replay path
against an incomplete mutable staging descriptor. It does not establish cold
server-cache behavior, complete coverage, server-restart durability,
cross-reconnect or full historical/live equivalence, another venue, or the
cross-venue performance matrix. R1 remains incomplete.

## Binance Spot warm TRev range render and reload replay — 2026-12-08 UTC

The ARM64 `dev` client at `328e1f5` served this checkout on
`http://127.0.0.1:5173`; the staging Spot worker was
`iqterminal-candle-aggregation:8cda869-36ed021c46d0`. A read-only, exact-spec
and row-price preflight found one `TR 400–250` / `0.01` descriptor with
1,066,000 canonical execution records before selection. It remained incomplete;
the descriptor held 1,212,000 records at the end. The browser used genuine
Binance Spot executions (`fixture: false`). All 80 observed aggregation
responses returned HTTP 200 and the browser reported no page errors.

First TRev data arrived in 5.894 s, the later live update in 18.372 s,
Footprint became ready in 2.502 s, and an earlier-history request returned 500
closed candles in 3.624 s. The selected earlier viewport displayed eight
candles, eight populated Footprint bars and eight Footprint statistics. After
workspace reload, the preset and Footprint mode were restored, five recent
closed candles matched exactly, and requesting the earlier boundary again
returned 500 closed candles with 267 exact matches against the prior page. The
reloaded earlier viewport also displayed eight candles, eight populated bars
and eight statistics. See the [browser receipt](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-post-range-fix-2026-12-08.json),
[cache preflight](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-post-range-fix-2026-12-08-cache-preflight.json),
[earlier-page capture](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-post-range-fix-2026-12-08-earlier-page-footprint.png)
and [reloaded-page capture](../artifacts/candle-aggregation-r1/staging-binance-spot-trev-400-250-post-range-fix-2026-12-08-reloaded-earlier-page-footprint.png).

`tests/browser/staging-large-trev-cold-start.spec.ts` passed this warm-path
run. `pnpm exec vitest run tests/native-footprint-chart.test.ts` passed all six
tests, and `pnpm build` passed typecheck and production bundling. The build
emitted dynamic-import and large-chunk warnings.

This verifies a warm Spot page/render/workspace-reload path against an
incomplete mutable staging descriptor and exercises the programmatic-range
Footprint refresh. It does not establish cold first-use, complete source
coverage, server-restart durability, full historical/live or cross-reconnect
equivalence, TRev on another venue, or the requested cross-venue performance
matrix. R1 remains incomplete.

## Binance perpetual TRev client reconnect replay — 2026-12-08 UTC

The ARM64 browser ran against the `dev` worktree at `9736b6d` through the local
staging client. The Vite process still advertised startup build marker
`235329e`; this was a hot-loaded development-client check, not an immutable
frontend release. The browser used genuine Binance perpetual executions
(`fixture: false`) and `TR 12–8`. The browser gate in
`tests/browser/staging-certified-aggregation.spec.ts` passed. All eight
observed aggregation responses returned HTTP 200 on wire v6, with no page
errors. Native readiness took 6.089 s, TRev data arrived in 7.350 s, and the
source advanced 9.157 s after selection.

The browser was offline for 1.013 s. After it came back online, live recovery
took 1.022 s and the execution cursor advanced. All 50 sampled closed TRev
candles and all 50 sampled closed Footprints matched their prior fingerprints;
none were missing or changed. The run reported no canonical ordinals or CVD
prefixes for those sampled Footprints, and the range catalogue retained one gap.
See the [reconnect receipt](../artifacts/candle-aggregation-r1/staging-certified-reconnect-browser.json)
and [capture](../artifacts/candle-aggregation-r1/staging-certified-reconnect-footprint.png).

This verifies recent closed-bar continuity across one client network reconnect
while the staging source stayed live. It does not establish source-collector or
server reconnect recovery, gap-free historical/live equivalence, independent
raw reconciliation, full-range coverage, or the cross-venue performance
matrix. R1 remains incomplete.

## Expanded Binance TRev reconnect and visible-render gate — 2026-12-08 UTC

The ARM64 `dev` client at `e44aef4` used staging Binance perpetual data
(`fixture: false`) for `TR 12–8`. Native live readiness took 4.699 s, TRev
first data 1.713 s, and a later source execution advanced in 3.724 s. All eight
observed aggregation responses returned HTTP 200 on wire v6, with no page
errors.

After 1.043 s offline, the client returned to live in 0.411 s and the execution
cursor advanced. All 500 sampled closed candles and 250 sampled closed
Footprints retained identical fingerprints: zero changed or missing. The
range catalogue went from one gap before recovery to zero afterward. Clicking
Latest restored a visible footprint viewport with six visible statistics;
the saved image shows the actual rendered cells. See the [browser receipt](../artifacts/candle-aggregation-r1/staging-certified-reconnect-500-browser.json)
and [capture](../artifacts/candle-aggregation-r1/staging-certified-reconnect-500-footprint.png).

This extends recent client-reconnect continuity and visible-render evidence.
The checked Footprints still had no canonical ordinals or cumulative CVD
prefixes, and the run did not independently reconcile these 750 sampled bars
to raw executions. It does not establish source-collector or server reconnect
recovery, complete historical/live equivalence, full-range coverage,
server-restart persistence, another venue, an immutable frontend release or
the cross-venue performance matrix. R1 remains incomplete.

## Binance Spot TR 250–150 earlier-page render and reload — 2026-12-08 UTC

The ARM64 Playwright client served this `dev` checkout at source revision
`e44aef4` and used deployed Spot worker
`iqterminal-candle-aggregation:8cda869-36ed021c46d0` with genuine Binance Spot
executions (`fixture: false`). The TRev candle request used `TR 250–150` and
row-price setting `0.01`; the Footprint display used row size `1`. The exact
descriptor preflight found 142,000 canonical records before and after the run,
with coverage still incomplete. Native readiness took 7.521 s, first TRev
data 1.580 s, a later source update 14.395 s, and Footprint readiness 9.171 s.

The earlier candle-page request returned 208 closed candles in 0.908 s. A
ready Footprint history response supplied 110 profiles across the selected
earlier viewport. The chart rendered eight visible candles, eight populated
Footprint bars and eight statistics. After workspace reload, the TRev preset
and Footprint mode returned, five recent closed candles matched, and the
re-requested earlier page's 208 candles had the same SHA-256 as the original
page. The reloaded earlier viewport again rendered eight bars and eight
statistics. The browser reported no page errors. During cache building, the
response log also recorded one HTTP 503 Footprint probe and an unavailable
candle response; the accepted ready page responses used wire v6 and HTTP 200.
See the [browser receipt](../artifacts/candle-aggregation-r1/r1-final-history-debug.json),
[Playwright report](../artifacts/candle-aggregation-r1/r1-final-history-debug-playwright.json),
[cache preflight](../artifacts/candle-aggregation-r1/r1-final-history-debug-cache-preflight.json),
[earlier-page capture](../artifacts/candle-aggregation-r1/r1-final-history-debug-earlier-page-footprint.png)
and [reloaded-page capture](../artifacts/candle-aggregation-r1/r1-final-history-debug-reloaded-earlier-page-footprint.png).

This verifies one warm Spot earlier-page candle/Footprint render and workspace
reload against an incomplete mutable staging descriptor. It does not establish
cold first-use, complete source coverage, server-restart durability, full
historical/live equivalence, another venue, an immutable frontend release or
the cross-venue performance matrix. R1 remains incomplete.

## Spot earlier-page renderer handoff and reload replay — 2026-12-08 UTC

The panel now defers a Footprint re-projection when an execution component
changes during a candle snapshot/patch, then replays the panel-retained bars
after the renderer has installed the new component filter. This closes the
race where an earlier Footprint page had reached the panel cache while the
chart renderer still held only the newer component. The focused
`aggregation-panel-identity` regression covers that ordering.

The ARM64 `dev` checkout hot-loaded from source HEAD `353cf20` through the
staging client at `127.0.0.1:5173`; the deployed Binance Spot worker was
`iqterminal-candle-aggregation:8cda869-36ed021c46d0`. The browser used genuine
Spot executions (`fixture: false`) with `TR 250–150`, TRev row price `0.01`
and Footprint row size `1`. The read-only exact-spec/row-price preflight found
one matching descriptor with 142,000 canonical records before selection,
after first data and at the end; coverage remained incomplete. First TRev data
arrived 5.634 s after selection, a later source update was observed 33.633 s
after selection, Footprint became ready in 2.343 s, and the earlier candle page
loaded 187 closed candles in 4.525 s.

That earlier range rendered eight candles, eight populated Footprints and
eight statistics. The later-range check rendered 12 candles, 13 Footprints and
12 statistics. After workspace reload, five recent closed candles matched
exactly; re-requesting the earlier page returned all 187 candles with the same
SHA-256, and the reloaded earlier viewport rendered eight candles, Footprints
and statistics. The response log contains 66 wire-v6 candle responses and 44
wire-v6 Footprint responses, all HTTP 200, plus one wire-version-unspecified
HTTP 503 Footprint probe. No browser errors were reported. See the [browser
receipt](../artifacts/candle-aggregation-r1/r1-pending-footprint-sync-spot-250-150-retry1.json),
[Playwright report](../artifacts/candle-aggregation-r1/r1-pending-footprint-sync-spot-250-150-retry1-playwright.json),
[cache preflight](../artifacts/candle-aggregation-r1/r1-pending-footprint-sync-spot-250-150-retry1-cache-preflight.json),
[earlier-range capture](../artifacts/candle-aggregation-r1/r1-pending-footprint-sync-spot-250-150-retry1-earlier-page-footprint.png)
and [reloaded-range capture](../artifacts/candle-aggregation-r1/r1-pending-footprint-sync-spot-250-150-retry1-reloaded-earlier-page-footprint.png).

This validates warm Spot page rendering, later-range rendering and workspace
reload replay against an incomplete mutable staging descriptor. It does not
establish cold first-use, complete source coverage, server-restart durability,
independent raw reconciliation, full historical/live equivalence, another
venue, an immutable frontend release or the cross-venue performance matrix.
R1 remains incomplete.

## Spot TRev first-visible viewport and page reload — 2026-12-08 UTC

The ARM64 browser used the `dev` checkout at `c234e70` through
`http://127.0.0.1:5173`, with the staging Binance Spot source and
`TR 250–150`. The exact-spec/row-price preflight found one matching
`0.01` descriptor with 142,000 canonical records and incomplete coverage
before, after first data and at the end. This was a warm-cache run. The browser
used genuine executions (`fixture: false`). All 99 recorded aggregation
responses were wire v6 and HTTP 200; there were no Playwright page errors.

The browser-test first-data gate now requires at least five candles inside the
chart's actual visible logical range. It observed 192 visible candles 5.549 s
after selection. Native readiness took 10.070 s, a later execution update was
observed 19.712 s after selection, and Footprint became ready in 2.209 s. The
earlier candle page returned 209 closed candles in 1.913 s. Its selected
viewport rendered eight candles, eight populated Footprints and eight
statistics. After workspace reload, the preset and Footprint mode returned;
five recent closed candles matched exactly, and re-requesting the earlier page
returned the same 209 candles with an identical SHA-256. The reloaded earlier
viewport again rendered eight candles, Footprints and statistics. See the
[browser receipt](../artifacts/candle-aggregation-r1/r1-first-visible-spot-250-150-2026-12-08.json),
[Playwright report](../artifacts/candle-aggregation-r1/r1-first-visible-spot-250-150-2026-12-08-playwright.json),
[cache preflight](../artifacts/candle-aggregation-r1/r1-first-visible-spot-250-150-2026-12-08-cache-preflight.json),
[earlier-page capture](../artifacts/candle-aggregation-r1/r1-first-visible-spot-250-150-2026-12-08-earlier-page-footprint.png)
and [reloaded-page capture](../artifacts/candle-aggregation-r1/r1-first-visible-spot-250-150-2026-12-08-reloaded-earlier-page-footprint.png)
and [final viewport capture](../artifacts/candle-aggregation-r1/r1-first-visible-spot-250-150-2026-12-08-footprint.png).

This measures a warm Spot first-visible path and bounded earlier-page render
and reload replay against an incomplete mutable staging descriptor. It does
not establish cold first-use, complete source coverage, server-restart
durability, independent raw reconciliation of the 209-candle earlier page,
another venue, full historical/live equivalence, an immutable frontend release
or the cross-venue performance matrix. R1 remains incomplete.

## Independent Binance Spot reconciliation for TRev 250–150 — 2026-12-08 UTC

The ARM64 `dev` client at source commit `782aa1b` supplied 50 closed staging
Spot TRev candles for independent reconciliation against Binance Spot public
aggregate trades. All 987 source IDs from `4158290961` through `4158291947`
were contiguous. Exact checks passed for OHLC, base and quote volume,
buy/sell quantity and notional delta extrema, row-price quantities and
notionals, and first/last execution times. The staging response was 823,314
bytes at row price `1`; the verification script hash is in the [receipt](../artifacts/candle-aggregation-r1/staging-independent-spot-trev-reconciliation-2026-12-08.json).

The response remained `building` with incomplete total coverage. This validates
the returned 50 closed bars only; it does not reconcile the separate 209-candle
earlier-page replay, full Spot history, other TRev presets or venues, or
platform performance. Cross-reconnect, server-restart durability and the
cross-venue performance matrix remain open. R1 remains incomplete.

## Binance Spot TRev earlier-page reload and independent reconciliation — 2026-12-08 UTC

The ARM64 browser used the `dev` checkout at source revision `0835326` through
`http://127.0.0.1:5173` with the staging Binance Spot worker
`iqterminal-candle-aggregation:8cda869-36ed021c46d0`. The run selected
`TR 250–150`, TRev row price `0.01`, and Footprint row size `1`; genuine Spot
executions were used (`fixture: false`). The exact descriptor was already
present with 142,000 canonical records and remained incomplete before, during,
and after the run. All 68 observed aggregation responses returned HTTP 200 on
wire v6, with no browser page errors.

First TRev data arrived in 2.370 s, a later live update in 14.963 s, and
Footprint became ready in 2.633 s. The earlier candle request returned 500
closed bars in 2.221 s. The earlier viewport rendered eight candles, eight
populated Footprints, and eight statistics; a later viewport rendered 12
candles. After workspace reload, the TRev selection and Footprint mode were
restored, five recent closed candles matched exactly, and the same 500-bar
earlier page replayed with an identical SHA-256. Its reloaded viewport again
rendered eight candles, Footprints, and statistics. The browser gate waits for
both history readiness and the matching prior candle identities before it
compares the replay. See the [browser receipt](../artifacts/candle-aggregation-r1/r1-recheck-replay-sync-spot-250-150-2026-12-08.json),
[Playwright report](../artifacts/candle-aggregation-r1/r1-recheck-replay-sync-spot-250-150-playwright.json),
[cache preflight](../artifacts/candle-aggregation-r1/r1-recheck-replay-sync-spot-250-150-2026-12-08-cache-preflight.json),
[earlier-page capture](../artifacts/candle-aggregation-r1/r1-recheck-replay-sync-spot-250-150-2026-12-08-earlier-page-footprint.png),
[reloaded-page capture](../artifacts/candle-aggregation-r1/r1-recheck-replay-sync-spot-250-150-2026-12-08-reloaded-earlier-page-footprint.png),
and [final viewport capture](../artifacts/candle-aggregation-r1/r1-recheck-replay-sync-spot-250-150-2026-12-08-footprint.png).

The exact earlier page from this browser receipt was independently requested
from staging and reconciled to Binance Spot public aggregate trades. Its 7,538
aggregate IDs were contiguous from `4158472372` through `4158479909`. Exact
checks passed for OHLC, base and quote volume, buy/sell delta extrema, price-row
quantities and notionals, and first/last execution times. The page response was
826,448 bytes. See the [independent reconciliation receipt](../artifacts/candle-aggregation-r1/staging-independent-spot-trev-500-replay-sync-2026-12-08.json).

This validates a warm, bounded Spot earlier-page reload replay and raw-source
reconciliation for one preset and one incomplete staging descriptor. It does
not establish cold first-use, complete source coverage, server-restart
durability, full historical/live or cross-reconnect equivalence, another
venue, an immutable frontend release, or the cross-venue performance matrix.
R1 remains incomplete.

## Warm Binance Spot TR 400–250 first-visible chart — 2026-12-08 UTC

The ARM64 browser served the `dev` checkout at source revision `9040e86`
through `http://127.0.0.1:5173`, using deployed Spot worker
`iqterminal-candle-aggregation:8cda869-36ed021c46d0`. The exact
`TR 400–250` / `0.01` descriptor already existed with 1,278,000 canonical
records and no complete cached ranges; after first data it held 1,310,000
records and still had no complete cached ranges. This was a warm-cache run
against genuine Binance Spot executions (`fixture: false`). All 18 observed
aggregation responses used wire v6 and returned HTTP 200, with no browser
errors.

Native readiness took 8.483 s, first TRev data 9.428 s, a later source advance
22.393 s, and Footprint readiness 2.448 s. The first snapshot contained 441
bars, 192 within the actual visible window. The final viewport rendered 14
candles, 14 populated Footprint bars and 14 statistics. The run did not request
an earlier history page; the capture reports that the history gap is
unavailable. See the [browser receipt](../artifacts/candle-aggregation-r1/r1-large-spot-400-250-warm-2026-12-08.json),
[Playwright report](../artifacts/candle-aggregation-r1/r1-large-spot-400-250-warm-2026-12-08-playwright.json),
[cache preflight](../artifacts/candle-aggregation-r1/r1-large-spot-400-250-warm-2026-12-08-cache-preflight.json)
and [capture](../artifacts/candle-aggregation-r1/r1-large-spot-400-250-warm-2026-12-08-footprint.png).

This verifies one warm large-preset first-visible and Footprint render. It does
not establish cold first-use, complete source coverage, earlier-page replay,
workspace reload, server-restart durability, full historical/live or
cross-reconnect equivalence, another venue, an immutable frontend release or
the cross-venue performance matrix. R1 remains incomplete.

## TRev Footprint Totals duration row — 2026-12-08 UTC

The Footprint Totals pane displays observed elapsed duration for TRev event
candles. The row is enabled by default, can be hidden through the shared
Style settings, and does not appear on time-based charts. It uses the existing
TRev opening and latest observed execution timestamps; no new data subscription
or viewport request is introduced by changing this presentation setting.

Validation passed for 37 focused deterministic frontend tests, typecheck and
the production build. The browser fixture reached the worker, chart, shared
settings and tooltip using an explicitly selected execution fixture. Changing
the duration setting produced zero candle/Footprint viewport or subscription
commands, with no browser page errors. Evidence: [receipt](../artifacts/candle-aggregation-r1/totals-duration-fixture-2026-12-08.json),
[browser spec](../tests/browser/execution-aggregation-totals.spec.ts) and
[capture](../artifacts/candle-aggregation-r1/execution-totals-fixture.png).
This does not provide genuine venue, reconnect, coverage-completeness or
performance acceptance. The other R1 implementation and acceptance gates
remain open.

## Binance perpetual TRev reconnect replay on current dev — 2026-12-08 UTC

The ARM64 Playwright client used the current dev source at b626a48 through the
local staging Vite client on 127.0.0.1:5173, with fixture mode disabled and
genuine Binance perpetual staging data. For TR 12–8, native readiness took
6.558 s, TRev first data took 12.340 s, and a later source execution advanced
13.912 s after selection. All seven observed wire-v6 aggregation responses
returned HTTP 200, with no page errors.

After 1.016 s offline, the client recovered live data in 11.067 s and advanced
its execution cursor. All 500 sampled closed candles and 250 Footprint bars
retained identical fingerprints: zero changed or missing. The execution
catalogue gap count fell from two to one, so an explicit gap remained. The
sampled Footprints had no canonical ordinals or cumulative CVD metadata.
Evidence: [browser receipt](../artifacts/candle-aggregation-r1/staging-certified-reconnect-500-browser.json)
and [capture](../artifacts/candle-aggregation-r1/staging-certified-reconnect-500-footprint.png).

This is one client reconnect on the staging source, served by the development
Vite client rather than the immutable production frontend. It does not prove
server restart durability, complete historical/live coverage, independent raw
execution reconciliation, TRev acceptance on another venue, or the requested
performance matrix. R1 remains incomplete.

## Binance perpetual reconnect with TRev Totals persistence — 2026-12-08 UTC

The ARM64 Playwright client used the `dev` worktree at `2ad5eb3` through the
local Vite client on `127.0.0.1:5173`. The worktree was dirty for the test,
including the Vite history-gateway target fix and the browser assertions; this
was not an immutable frontend release. The aggregation capability route now
returns the enabled Binance perpetual capability through the same history
gateway path used by the staging static server. Genuine staging executions
were used (`fixture: false`) for `TR 12–8`.

Native readiness took 8.691 s, TRev data arrived in 2.524 s, and a later
execution advanced 5.134 s after selection. All 25 recorded aggregation
responses returned HTTP 200; 23 carried wire v6 and two did not include a
`wireVersion` query parameter. There were no browser page errors. After a
1.419 s offline interval, live recovery took 0.774 s and the execution cursor
advanced. All 500 sampled closed candles and all 250 sampled closed Footprints
retained identical fingerprints: zero changed or missing. The range catalogue
had two origins and zero gaps at the end of this run.

After workspace reload, the TRev selection, Footprint mode and Footprint Totals
instance returned. The shared Style setting remained checked, and Totals
reported the duration row for all 300 retained Footprint bars. The capture
shows the rendered duration values. See the [browser receipt](../artifacts/candle-aggregation-r1/staging-certified-reconnect-totals-2ad5eb3-2026-12-08-browser.json)
and [capture](../artifacts/candle-aggregation-r1/staging-certified-reconnect-totals-2ad5eb3-2026-12-08-footprint.png).

The 300 retained Footprints still had no canonical ordinals or CVD prefixes.
This is one development-client reconnect and settings-persistence check. It
does not prove immutable-release rendering, complete history, independent raw
execution reconciliation, server restart durability, another venue, or the
requested performance matrix. R1 remains incomplete.

## Spot TR 400–250 cold-cache preflight — 2026-12-08 UTC

A read-only preflight inspected the Spot aggregation worker
`iqterminal-candle-aggregation:8cda869-36ed021c46d0` before selecting
`TR 400–250` at row price `0.02`. That exact geometry identity was absent, but
the same TRev spec already had a descriptor at row price `0.01` with
1,346,000 canonical records and incomplete coverage. The cold-mode guard
therefore refused the run before chart selection; the receipt records no
post-selection cache state. No cold first-use result is claimed. The guard
requires no persisted descriptor for the same market and TRev spec, in addition
to an absent exact geometry identity. See the [preflight receipt](../artifacts/candle-aggregation-r1/r1-cold-spot-400-250-row002-2026-12-08-cache-preflight.json).

## Immutable staging aggregation route check — 2026-12-08 UTC

The deployed private release remained frontend `b626a48` / backend pin
`8056d99`. Its release manifest returned HTTP 200 with 23 API routes, while
`/market-data/v2/history/aggregation/capabilities?market=perpetual` returned
404. The current `dev` Vite client returned HTTP 200 for that route and an
enabled Binance perpetual capability supporting TRev. See the [route-check
receipt](../artifacts/candle-aggregation-r1/staging-immutable-release-route-check-2026-12-08.json).

This establishes a stale immutable-route gap; it is not the required immutable
release browser check. The supported staging release builder requires a clean
commit shared by `dev` and `main`, while this R1 work remains on `dev` under the
repository branch workflow. The immutable-release rendering and persistence
gate therefore remains open.

## Daily VWAP source gate and perpetual reconnect replay — 2026-12-08 UTC

The ARM64 browser used the `dev` Vite client at source revision `04d9715` with a
dirty worktree and fixture mode disabled. The enabled staging capability was
`binance:perpetual:BTCUSDT`; the history API reported build `144971d`, and the
perpetual materializer image was
`iqterminal-footprint-precision:f199736e7ecf6c4002ae52d865d200c0dc887282-04c8bc334b5271d607ba695c72380e18fee4f56cfcefb12e4f5251c30f9fe7f5`.
The chart used `TR 12–8`, row price `0.1`, and genuine staging executions.

After a 1.020 s offline interval the client recovered in 1.571 s and advanced
its source execution cursor. All 500 sampled closed candles and 250 closed
Footprints retained identical fingerprints, with zero changed or missing
records and zero remaining catalogue gaps. After workspace reload the
Footprint Totals duration row remained enabled for all 300 retained bars.
These checks establish one bounded client reconnect and setting-persistence
path, not worker restart durability or complete history.

Daily VWAP remained unavailable. Four `session-vwap` browser requests returned
HTTP 503, both before and after workspace reload, and the chart accepted zero
VWAP bars and points. A separate read-only request for the same TRev profile
returned a 56-byte HTTP 503 JSON error: `Aggregation execution coverage is
incomplete`. The [source-gate receipt](../artifacts/candle-aggregation-r1/staging-daily-vwap-source-gate-2026-12-08.json)
records the API build, worker image, enabled capability and exact request
window. The [browser receipt](../artifacts/candle-aggregation-r1/staging-certified-reconnect-daily-vwap-04d9715-retry4-2026-12-08-browser.json)
and [capture](../artifacts/candle-aggregation-r1/staging-certified-reconnect-daily-vwap-04d9715-retry4-2026-12-08-footprint.png)
record the chart state. This is a source-coverage refusal, not Daily VWAP
acceptance; no fallback or partial VWAP data was accepted.

The client now reads at most 4 KiB from a non-OK bounded history response,
passes only short plain public error text into the active execution status, and
keeps the response rejected as data. Focused tests passed 8 cases across
`history-json` and execution VWAP status handling; `pnpm typecheck` and a Vite
production build to a temporary output directory passed. The build retained
the existing dynamic-import and large-chunk warnings. This browser run used a
development client rather than the immutable staging release. Complete source
coverage, immutable-release rendering, server-restart durability, other venue
acceptance, independent reconciliation of this profile and the performance
matrix remain open. R1 remains incomplete.

## Perpetual TR 12–8 Daily VWAP retention boundary — 2026-12-08 UTC

A read-only staging recheck at 20:21 UTC separated the VWAP request window from
the canonical TRev anchor. The retained `TR 12–8` / row-price `0.1` descriptor
starts at `1795955327766`; its 404,000-record canonical profile is incomplete
and has no VWAP state. The venue source retention begins at `1796156480693`,
leaving the canonical TRev anchor 201,152,927 ms before retained executions.
The exact requested VWAP window beginning `1796601600000` was fully covered
with no gaps, while the longer interval from the TRev anchor was incomplete
with an explicit `not retained/recorded` gap. The collector was live and the
aggregation capability remained enabled with zero gaps inside retained source
coverage.

The last genuine browser request for this profile returned HTTP 503 with
`Aggregation execution coverage is incomplete`, accepted zero bars and zero
VWAP points, and is recorded above. The later coverage/cache check did not retry
the VWAP endpoint or establish acceptance. Matching the chart's TRev candles
requires the expired canonical prefix or a validated VWAP state bound to that
profile; requested-window venue coverage alone is insufficient. See the
[retention-boundary receipt](../artifacts/candle-aggregation-r1/staging-daily-vwap-retention-boundary-2026-12-08.json).
Daily VWAP and R1 remain incomplete.

## Perpetual TR 12–8 Daily VWAP retry against the hydration build — 2026-12-09 UTC

The ARM64 browser used the `dev` client at `0ca223f`, with fixtures disabled,
and retried the genuine Binance perpetual `TR 12–8` / row-price `0.1` profile.
The perpetual aggregation worker was running build `03364cf` before the browser
receipt was created. The history API reported build `144971d`; its materializer
was caught up with zero live lag, and the collector reported live. The browser
received HTTP 503 for `session-vwap` with
`Aggregation execution coverage is incomplete`; it accepted zero VWAP bars and
zero points. The chart itself had 513 TRev candles and 300 Footprint bars, but
those do not count as VWAP acceptance. See the [browser receipt](../artifacts/candle-aggregation-r1/staging-vwap-hydration-03364cf-retry1-browser.json),
[VWAP failure receipt](../artifacts/candle-aggregation-r1/staging-vwap-hydration-03364cf-retry1-daily-vwap-failure.json),
[worker and readiness snapshot](../artifacts/candle-aggregation-r1/staging-vwap-hydration-03364cf-retry1-worker-health.json)
and [capture](../artifacts/candle-aggregation-r1/staging-vwap-hydration-03364cf-retry1-footprint.png).

The candidate backend commit's focused aggregation suite passed 170 tests,
including deterministic hydration from retained canonical TRev pages after raw
source expiry, and `pnpm typecheck` passed in the adjacent server checkout.
Those deterministic results do not change the genuine staging refusal. The
health snapshot verifies the deployed build and service readiness, but does
not establish why the requested profile was refused or prove successful VWAP
hydration. The host health check also listed failed `aide-check.service` and
`staging-restore-test.service` units; neither was changed during this work.

No fallback or partial VWAP data was accepted. The staging VWAP gate remains
failed and R1 remains incomplete; this run does not establish full source
coverage, server-restart durability, immutable-release rendering, other venue
acceptance or the performance matrix.

## Custom-time liquidation histogram adapter — 2026-12-09 UTC

The `native.liquidations` pane now buckets its reported liquidation events on
the selected custom-time UTC boundaries. Bar end times drive histogram width
and autoscaling, and the tooltip uses the selected aggregation label (with
second precision for second-based intervals). Report timestamps remain
unchanged. TRev/event-candle projection remains unavailable because the pane
does not define execution-candle membership semantics.

Validation passed 32 focused deterministic tests across four frontend suites,
`pnpm build` (typecheck and ordinary production bundle), and the browser fixture
`liquidation histogram follows the selected custom time aggregation` against
the running local `dev:staging` Vite client. The browser fixture selected 7m,
observed 420,000 ms liquidation bucket widths and reported no page errors. See
the [validation receipt](../artifacts/candle-aggregation-r1/liquidations-custom-time-2026-12-09.json),
[browser test](../tests/browser/liquidations.spec.ts), and engine/service tests.
The build retained the existing dynamic-import and large-chunk warnings. This
is deterministic fixture evidence, not genuine venue acceptance or a
performance measurement. It closes only custom-time compatibility for the
liquidations histogram; remaining TRev adapters and R1 acceptance gates remain
open.

## Custom-time Liquidation Map projection — 2026-12-09 UTC

`native.liquidation-map` is now enabled on custom-time charts. It keeps exposure
snapshots on their actual availability and freshness timestamps and projects
those intervals through the chart time axis; it does not aggregate stock
snapshots into candle buckets. Trend-reversal compatibility remains blocked.

The focused deterministic frontend suite passed 32 tests across four files,
`pnpm build` passed typecheck and the ordinary production bundle, and the
browser fixture selected 20m, injected a timestamped exposure sample and
rendered its tooltip on that chart. It reported no page errors. See the
[validation receipt](../artifacts/candle-aggregation-r1/liquidation-map-custom-time-2026-12-09.json),
[browser test](../tests/browser/liquidation-map.spec.ts) and
[compatibility test](../tests/aggregation-indicator-compatibility.test.ts).
The build retained the existing dynamic-import and large-chunk warnings. This
is deterministic fixture evidence, not genuine venue acceptance or a
performance measurement; R1 remains open.

## TRev Market Conditions adapter — 2026-12-09 UTC

Market Conditions now consumes complete TRev candles in stable ordinal order,
so candles that share an actual opening timestamp retain separate calculations
and plot points. Continuity and warmup use consecutive event ordinals; a source
gap or explicitly incomplete candle resets state. Annualized realized
volatility uses each event candle's observed close-to-close duration and stays
unavailable when the observed duration is zero. The view plots and shades on
the event axis, and alerts use stable candle identity plus the event kind.
Native and custom-time candle handling is unchanged. This does not enable the
public TRev selector, which remains gated on broader integration.

Validation: 47 focused tests pass across the Market Conditions engine and
aggregation compatibility suites; all five `market-conditions.spec.ts` browser
tests pass through the existing local `dev` Vite checkout; `pnpm typecheck` and
`pnpm build` pass. The new explicit execution-worker fixture produced 60
same-timestamp TRev candles with 60 unique identities. Its latest calculation
was ready, and the final indicator point aligned with chart ordinal 60; there
were no browser errors. See the [fixture receipt](../artifacts/candle-aggregation-r1/market-conditions-trev-fixture-2026-12-09.json),
[browser test](../tests/browser/market-conditions.spec.ts), and [engine tests](../tests/market-conditions.test.ts).
The build retains the existing dynamic-import and large-chunk warnings. This
is deterministic fixture evidence, not genuine venue acceptance or a
performance measurement; remaining R1 gates are still open.

## Certified-range Daily VWAP integration — 2026-12-09

Daily VWAP previously requested only the canonical v4 path. For TRev charts
served by the certified/range owner that replay can be expired or frozen while
the chart's actual candles come from the certified origin, so the profile was
refused with `Aggregation execution coverage is incomplete` even though the
chart candles existed. Version 5/6 transport now supports `detail=session-vwap`:
the server derives session VWAP from the certified origin's own retained candles
and archived segments, so every VWAP endpoint keeps the chart's execution-key
candle identity and (when available) canonical ordinal. A mid-session certified
start stays explicitly partial; no volume, session prefix or candle is invented.
The canonical v4 session-VWAP path remains in use for time charts, and no new
collector, exchange connection or raw-trade transport was added.

The shared certified wire carries an optional session-VWAP snapshot and per-candle
day-part endpoints, validated with the existing UTC-day and VWAP continuation
rules. `ExecutionVwap` now stores execution ordering keys/origin positions for
v5 frames, and the service selects v5/v6 for TRev VWAP once capability
advertisement permits it. VWAP remains confined to the active-origin retained
window; earlier canonical/other-origin VWAP history is not paged in this
increment.

Deterministic validation: all 171 server aggregation tests pass, including a new
certified-range VWAP case that checks per-candle day partitions, partial-session
identity and the source execution count; server typecheck and build pass and the
shared contract matches. Frontend focused VWAP/certified/range/service suites
pass 96 cases, with a new certified execution-key VWAP decode/projection test;
frontend typecheck and `pnpm build` pass with the incumbent warnings.

Genuine staging backend `25ed532` is deployed to both Binance perpetual and Spot
footprint workers (immutable bundles, isolated container replacement, source
epochs and other containers preserved). Direct v6 API probes returned HTTP 200
`session-vwap` frames: perpetual produced 274 candles, 12,619 trades and HLC3
`48232.559…` (partial session); Spot produced 500 candles, 6,000 trades and HLC3
`48183.971…`. The ARM64 browser gate
`tests/browser/staging-certified-vwap.spec.ts` then passed on genuine Binance
perpetual `TR 12–8` executions with 500 execution VWAP bars, 500 plotted points,
one HTTP 200 wire-v6 `session-vwap` response and no page errors. See
[`../artifacts/candle-aggregation-r1/staging-certified-vwap.json`](../artifacts/candle-aggregation-r1/staging-certified-vwap.json)
and its capture.

The browser capture reported the certified source status as `stale` while still
building, so this establishes genuine VWAP projection and rendering, not live
catch-up acceptance, an immutable frontend release, complete history, independent
raw-trade reconciliation of the VWAP moments or a performance measurement. The
remaining R1 gates (live catch-up, cross-venue execution aggregation,
server-restart durability, complete history and the measurement matrix) stay open.

## Open Interest on TRev event candles — 2026-12-09

Open Interest now renders on TRev candles. The existing projection already
sampled each host candle at its selected bucket end; it now also accepts the
event axis and samples each event candle at its real `aggregationCloseMs`
(skewed by the same one-millisecond as-of guard used for time buckets). Points
keep their actual observation and candle times for tooltips and diagnostics and
add an independent renderer axis used by autoscale, line drawing, visible-range
lookups and readout. Two event candles that share the same native open time
therefore retain separate sampled levels and separate axis coordinates.

`chart-candles-v1` numeric outputs require strictly increasing native candle-open
times, which event candles cannot provide. Rather than publish pseudo-times into
that contract, Open Interest marks its numeric outputs explicitly unavailable on
event candles; script composition from this indicator therefore keeps its saved
settings but stays unavailable until an event-domain output contract exists. The
supervised pane itself does not depend on those outputs.

Deterministic validation: 28 focused aggregation/open-interest suites passed 228
cases, including new projection and controller cases for shared-timestamp event
candles, close-time sampling, axis readout and explicit output unavailability.
`pnpm typecheck` and `pnpm build` pass with the incumbent warnings. The full
suite reports two failures (`tests/indicators.test.ts` Footprint Totals reload and
`tests/recorded-minute-history.test.ts` HTTP-error cancellation) that reproduce
unchanged on parent `3fb1e3e2` and are unrelated to this increment. The explicit
browser fixture `tests/browser/open-interest-trev.spec.ts` then passed against a
`VITE_DIAGNOSTICS=1` preview on this x64 host: 60 event candles shared one
native open time, the projection kept 60 independent points, the frame axes and
the pane anchor matched the chart's ordinal coordinates exactly, every sampled
level was complete, no `chart-candles-v1` output was available and the page
reported no errors. This is deterministic fixture integration, not genuine
venue or performance acceptance. See the
[deterministic receipt](../artifacts/candle-aggregation-r1/open-interest-trev-deterministic-2026-12-09.json)
and [capture](../artifacts/candle-aggregation-r1/open-interest-trev-fixture-2026-12-09.png).

This increment adapts the pane projection and axis only. It does not establish
genuine venue OI acceptance, cold first use, live catch-up, restart durability,
complete history, event-domain script composition or any performance result. The
remaining TRev adapters (Multi-Venue CVD, Net Longs & Shorts, Liquidations,
Liquidation Map, Effort–Result, Order-book Heatmap and Order Walls) stay gated.

## Multi-Venue CVD on TRev event candles — 2026-12-09

Multi-Venue CVD now renders on TRev candles. `CvdPlotModel.deriveEvent` samples
each included source at the host candle's real `aggregationCloseMs`, aggregates
total and named-group lines with the existing exact/decimal and unit rules, and
stores actual candle times separately from an independent renderer axis. The
pane draws, autoscales, end-labels and hover-interpolates on that axis, while
tooltips and diagnostics keep the observed UTC times. Numeric reset periods use
the actual sample period, so a daily/weekly reset still breaks the line. Sampling
a minute-bucketed cumulative inside a shorter event candle remains explicitly
`partial` rather than claiming an exact close-time total.

`chart-candles-v1` numeric outputs require unique native candle-open times.
They are therefore explicitly unavailable on event candles, as with Open
Interest; script composition from CVD keeps saved settings but stays unavailable
until an event-domain output contract exists. Time-chart derivation and outputs
are unchanged.

Deterministic validation: 43 focused aggregation/CVD/open-interest suites passed
383 cases, including new event-axis model and controller cases; the full suite
reports only the two failures that reproduce on parent `3fb1e3e2`. The explicit
browser fixture `tests/browser/cvd-trev.spec.ts` passed with 60 event candles,
two real close times, 60 axis-aligned samples, two distinct cumulative values,
an axis-aligned pane anchor, no available `chart-candles-v1` outputs and no page
errors. Together with the Open Interest, Market Conditions, order-flow and
composition checks, six fixture specs passed twice each. See the
[deterministic receipt](../artifacts/candle-aggregation-r1/cvd-trev-deterministic-2026-12-09.json),
[fixture receipt](../artifacts/candle-aggregation-r1/cvd-trev-fixture-2026-12-09.json)
and [capture](../artifacts/candle-aggregation-r1/cvd-trev-fixture-2026-12-09.png).

The same increment fixed stale dialog/timing expectations that blocked these
checks: the moving-average editor has explicit Add SMA/Apply actions and a stable
accessible name, revalidates its selected output on Apply even without field
edits, and the fixture specs now wait for scheduled draws, republished outputs
and asynchronous dialog status instead of reading them too early. These are
browser-harness and UX corrections, not genuine venue acceptance. Remaining TRev
adapters (Net Longs & Shorts, Liquidations, Liquidation Map, Effort–Result,
Order-book Heatmap and Order Walls) stay gated.

## Net Longs & Shorts on TRev event candles — 2026-12-09

Net Longs & Shorts now renders on TRev candles. `NetPositioningHistory` gains an
event-candle range set: observations are attributed by their real attribution
time to the event candle whose close first covers that time, with observations
newer than the last close owned by the forming candle. Buckets are keyed by the
unique renderer axis instead of the shared native open timestamp, so
same-timestamp event candles remain distinct, while actual open/close times are
retained for tooltips and hover labels. Time buckets, legacy record migration,
exact-decimal aggregation, quote projection and unavailable-interval handling are
unchanged.

The pane's axis step, hover summaries and range/measure summaries now use actual
candle durations for display and the axis coordinate for geometry; tooltips show
the observed UTC time even when the axis is ordinal or execution-based. The
cumulative reset behaviour and independent Longs/Shorts bands are unchanged.
Panel configuration passes the presentation event-candle ranges on every sync;
forming-close-only changes update the last candle without re-bucketing history.

Deterministic validation: 58 focused net-positioning/aggregation cases passed,
including new event ownership, shared-close axis and forming-candle cases. The
full suite reports only the two failures that reproduce on parent `3fb1e3e2`.
The explicit browser fixture `tests/browser/net-positioning-trev.spec.ts` passed
with 60 event candles, two real close times, two distinct axis keys present in
the chart axis, two attributed source intervals and four painted side segments,
with no page errors. Recorder-only browser specs
(`net-positioning-display`, `net-positioning-viewport`) still require staging
data and are not satisfied here. See the
[deterministic receipt](../artifacts/candle-aggregation-r1/net-positioning-trev-deterministic-2026-12-09.json),
[fixture receipt](../artifacts/candle-aggregation-r1/net-positioning-trev-fixture-2026-12-09.json)
and [capture](../artifacts/candle-aggregation-r1/net-positioning-trev-fixture-2026-12-09.png).

This is deterministic fixture integration only. It does not establish genuine
recorder/source acceptance, historical page qualification, cold first use, live
catch-up, restart durability or any performance result. The remaining TRev
adapters (Liquidations, Liquidation Map, Effort–Result, Order-book Heatmap and
Order Walls) stay gated.
