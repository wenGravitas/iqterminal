# Findings and bottlenecks

Severity describes production-charting impact, not an allegation of data corruption. **P0** blocks the proposed launch/latency contract; **P1** should be addressed before scaling historical use; **P2** is a bounded improvement. Confidence refers to the source fact; performance impact is separately qualified. No new performance test was run.

## Confirmed findings

### F01 — P0: frontend, backend and deployed financial contracts diverge

- **Subsystem / symptom:** build/release compatibility. Latest FE selects certified v5/v6 for session VWAP, while local BE `dev` rejects it.
- **Root / evidence:** FE `src/feed/execution-aggregation-service.ts:67–83,133–151` selects the transport; `src/aggregation/certified-wire.ts:1–16` includes `session-vwap`. BE `src/aggregation-admission.ts:7–22` (`parseCertifiedAggregationRequest`) and `aggregation-jobs.ts:244–245` explicitly refuse it. Staging health/image labels show `25ed532`, not local `03364cf`. Existing `staging-certified-vwap.json` succeeds against that distinct deployment.
- **Impact / confidence:** confirmed reproducibility failure for that combination; high confidence. Not evidence that the deployed result is financially wrong.
- **Decision / benefit:** G01 identifies the deployed source, preserves the local unpushed hydration commit, reconciles shared contracts and pins a compatible release manifest. No blind overwrite or automatic merge.
- **Dependencies / risk / verification:** first gate; migration could lose an existing path if treated as copy-only. Run contract sync check, deterministic v4/v5/v6 compatibility and explicit old-client/new-server cases. Stage the resulting pair before promoting it.

### F02 — P0: TRev live delivery cannot meet the proposed latency budget

- **Subsystem / symptom:** live subscription. The next poll waits 500 ms after a read finishes; history shares the same per-group `busy` flag.
- **Root / evidence:** FE `ExecutionAggregationService.read`, `src/feed/execution-aggregation-service.ts:165–227`: one read, alternating pending history/live, 60 s timeout, then 500 ms scheduling. BE collector `src/server.ts:174–190` waits 250 ms in its durable intake loop. `GatewayAdmission.isCurrentHistoryPath` excludes aggregation (`src/gateway-admission.ts:12–16`).
- **Impact / confidence:** confirmed structural incompatibility with <100 ms event-to-visible and history-independent live delivery; high confidence. Exact present latency is unmeasured.
- **Decision / benefit:** G06 provides a cursor-scoped derived live stream and independent history lane; tune durable intake cadence only after measured commit cost. Preserve confirmed/provisional distinctions rather than silently presenting uncommitted totals as durable.
- **Dependencies / risk / verification:** G03/G05; high handoff risk. Verify duplicate overlap, missing-ID recovery, stale page rejection and ACK backpressure. Measure local receipt-to-paint and separately qualified exchange-to-paint latency under slow history.

### F03 — P1: serialized replay, projection and persistence create head-of-line blocking

- **Subsystem / symptom:** materializer/request owner. Even an inexpensive view read can wait for durable reconstruction work.
- **Root / evidence:** BE `AggregationJobs.owned` (`aggregation-jobs.ts:54–64`) serializes commands; `tick` performs SQL, reducer work, segment preparation, save and prune (`:337–375`). `FootprintMaterializer` runs ordinary footprint tick before aggregation (`footprint-materializer.ts:56–60`). `atomicWrite` fsyncs both file and directory (`history-state.ts:2`).
- **Impact / confidence:** coupling confirmed, high confidence; dominant milliseconds per stage unknown. Current lifetime `maxKernelMs≈250` is a diagnostic, not p95.
- **Decision / benefit:** G02 instruments stage timing; G03 separates immutable read snapshots from producer mutation ownership; G05 uses a resident reducer and bounded durable commit cadence with explicit recovery guarantees.
- **Dependencies / risk / verification:** G02/G04; never remove atomic publication checks to gain speed. Differential crash/reopen tests must prove no published cursor outruns durable content. Measure queue wait independently of reducer and fsync time.

### F04 — P1: candle formation is coupled to optional projections

- **Subsystem / symptom:** TRev/custom execution aggregation. New fine row geometry or Trade Size classification can create another raw replay even though candle boundaries are identical.
- **Root / evidence:** FE/BE `CandleAggregator` always maintains cells and UTC summaries; constructor key includes row size, classification and optional VWAP (`FE src/aggregation/engine.ts:23–50,82–109`). BE `requestKey` includes those dimensions (`aggregation-jobs.ts:112`); sibling reuse at `:200–206` supports coarser integer-multiple rows and compatible details but cannot refine missing bins or reclassify arbitrary size buckets.
- **Impact / confidence:** confirmed redundant possible formation work; high confidence; cost depends on request mix.
- **Decision / benefit:** G04 defines formation identity/checkpoint independent of projections; G05 stores reusable boundaries and exact primitive summaries. Coarse-to-fine or arbitrary classification still requires sufficient raw/statistical input, never invented detail.
- **Dependencies / risk / verification:** G01; high correctness sensitivity. Compare every execution assignment, OHLC, totals and closure across display/row/classification changes. Keep current reducer as the differential oracle during migration.

### F05 — P1: disposable derivative limits are not a durable history product

- **Subsystem / symptom:** reopening/presets. Warm work can disappear and canonical prefixes can become unreconstructable after raw TTL expiry.
- **Root / evidence:** BE `AGGREGATION_JOBS_LIMITS` is eight jobs/one-day TTL (`aggregation-jobs.ts:43–49`); eviction deletes descriptors, certified ranges and segments (`:171–179`). Nine standard TRev presets exist (`FE aggregation/spec.ts:54`). Canonical segments cap at 128/64 MiB (`BE aggregation-segments.ts:45–70`); certified catalogue caps four origins/128 refs/64 MiB (`aggregation-certified-catalogue.ts:4`).
- **Impact / confidence:** confirmed capacity/retention contract, high confidence; no claim that all presets are concurrently active today.
- **Decision / benefit:** G05 distinguishes durable common formation streams from evictable query projections and resident tails. G09 sets independent retention and reconstruction eligibility.
- **Dependencies / risk / verification:** G04; storage growth and migration risk. Test nine presets plus multiple geometries, reopen after eviction, expired raw prefix, and retained-segment repair. Never delete the last usable derivative merely because raw data would once have been reconstructable.

### F06 — P1: local sharing does not provide global cost or user fairness

- **Subsystem / symptom:** concurrent charts/users. Different families can each respect their own budget yet exceed aggregate admission or churn shared jobs.
- **Root / evidence:** generic FE scheduler two tasks (`history-scheduler.ts:9–24`); each liquidation-map client owns three (`liquidation-map/tile-client.ts:22–25`), two clients in router (`feed/liquidation-map-router.ts:14–17`). BE gateway four slots, SQL two with one non-current, archive runtime one (`gateway-admission.ts:1–16`, `sql-admission.ts:1–34`, `storage/oi-history-runtime.ts:15–24`). Aggregation uses global market jobs with no principal dimension.
- **Impact / confidence:** confirmed independent limits, high confidence; overload probability unmeasured.
- **Decision / benefit:** G03 introduces shared request/demand identity, reference-counted cancellation, per-principal and per-product cost budgets, priority classes and bounded backoff. Do not simply increase every limit.
- **Dependencies / risk / verification:** G02; starvation risk. Test two users sharing one product, one cancelling, fair progress for distinct markets, overload rejection, retry jitter and last-consumer cleanup.

### F07 — P1: recurring CVD history work is broader than necessary

- **Subsystem / symptom:** database history load. Seven-day canonical execution aggregation repeats periodically.
- **Root / evidence:** BE `CvdProjection.refresh` in `src/cvd-api.ts:15–28` rebuilds the retained seven-day `FINAL` aggregate every 60 s, or on authority/head changes; incremental changes also recompute a tail. Busy coalescing only covers one instance (`:43–61`).
- **Impact / confidence:** confirmed repeated full-range query, high confidence; CPU/read-byte share not measured.
- **Decision / benefit:** G07 serves revisioned persisted signed minute increments from canonical committed executions and updates only affected buckets. Retain periodic bounded audits rather than full-window refresh as normal serving work.
- **Dependencies / risk / verification:** G03/G05 common source/revision contracts; correction and reset semantics are the risk. Compare exact base/quote increments, resets, gaps, multi-venue inclusion and historical corrections against current queries on bounded retained windows.

### F08 — P1: “history” spans materially different products and clocks

- **Subsystem / symptom:** common UI and adapter semantics. Native candles, recorded sparse minutes, actual liquidations, inferred positioning and modeled liquidation heatmaps cannot share a generic completeness promise.
- **Root / evidence:** BE `recorded-minute-history.ts:8–25` explicitly identifies sparse noncumulative observations; `storage/datasets.ts:16–24,81–96` separates OI clocks and recorded products; FE `fixed-range-volume-profile.ts:10–26` is an estimate; `aggregation/indicator-compatibility.ts:6–24` preserves event restrictions.
- **Impact / confidence:** semantic integration risk confirmed by distinct contracts, high confidence; no isolated false-data display proven in this review.
- **Decision / benefit:** G07/G10 unify envelopes, not formulas: source/model version, coverage, event/receipt clock, resolution and assurance travel with every result. Keep unavailable combinations explicit.
- **Dependencies / risk / verification:** G01/G04; accidentally flattening provenance is high risk. Test mixed clocks, delayed OI, sparse intervals, exact-vs-estimated profiles, and event-domain composition refusal.

### F09 — P1: fine-grained persistence can amplify metadata and writes

- **Subsystem / symptom:** archive and derived storage. Tiny payloads may produce many objects/manifests; current aggregation repeatedly serializes and flushes retained state.
- **Root / evidence:** BE `aggregation-build.ts:36–57` restores/checks retained state each page; `aggregation-jobs.ts:161–169,371–374` persists every canonical tick. Storage sizing arithmetic in `docs/storage/capacity.md:72–78` yields 1,576,800 objects/year/source/geometry for unpacked minute footprint encoding and a 100k flat catalogue limit in about 69.4 days. These are model/synthetic results, not observed growth.
- **Impact / confidence:** amplification mechanism confirmed; production ratio unknown. High confidence in arithmetic, medium in future cost.
- **Decision / benefit:** G05/G09 pack immutable closed products with indexed ranges, separate small manifests and append/periodic checkpoints, account for revisions/orphans/backups, and batch safe retention maintenance.
- **Dependencies / risk / verification:** G04; crash durability and write amplification tradeoff. Measure compressed bytes/object count/WAL/fsync/restore time for dense and sparse streams; verify partial writes cannot publish coverage.

### F10 — P1: incremental chart updates still scan unchanged prefixes

- **Subsystem / symptom:** main-thread indicator CPU/allocations. A forming candle patch can traverse many unchanged bars.
- **Root / evidence:** FE chart `patch` calls `series.getData()` and VWAP `setData` (`src/chart/openalgo.ts:1238–1282`); `DailyVwapCalculation.update` compares from index zero with temporary arrays (`indicators/daily-vwap.ts:50–64`). Event CVD rebuilds retained lines at changed host close/axes (`chart/cvd-model.ts:75–104`, `indicators/cvd-data.ts:245–258`).
- **Impact / confidence:** confirmed O(retained-window) work, high confidence; interactive latency/GC severity unmeasured.
- **Decision / benefit:** G08 carries changed-index/revision information and persistent session prefix state; invalidates only affected suffixes, retaining repair correctness.
- **Dependencies / risk / verification:** G02; stale derived output if invalidation is too narrow. Differential append/replace/repair/retention-rollover tests plus Pi trace at 5,000 candles and multiple panes.

### F11 — P2: profile cache hits and soft draw budgets still permit long tasks

- **Subsystem / symptom:** drawing and rendering. Panning can allocate despite no financial input change.
- **Root / evidence:** FE `cachedProfile` filters/maps/stringifies all selected bars before checking the cache (`chart/fixed-range-volume-profile.ts:39–50`); estimator permits 100,000 rows (`:6–26`). Scheduler checks its 8 ms soft limit only after synchronous `draw()` (`chart/scheduler.ts:69–80`). Heatmap Path2D/native allocations are not fully represented by nominal raster bytes (`liquidation-map/tile-renderer.ts:6–19,30–59`).
- **Impact / confidence:** confirmed work/budget limitations; high confidence, measured harm unknown.
- **Decision / benefit:** G08 uses source-revision/range fingerprints and cached data-space geometry, then tiles/chunks work only where traces warrant. Retain Canvas2D and shared wall WebGL.
- **Dependencies / risk / verification:** G02; cache invalidation and tooltip precision risks. Pan/zoom/crosshair with unchanged data must trigger no history reads or recomputation; measure input latency, native memory and paint, not only draw submission.

### F12 — P0 capability gate: current execution-history venue coverage is narrow

- **Subsystem / symptom:** cross-venue TRev. Public trade adapters do not establish durable ordered replay.
- **Root / evidence:** FE `aggregationCapabilitySource` and `ExecutionAggregationService` accept Binance BTCUSDT spot/perpetual only (`feed/aggregation-capability.ts:6`, `execution-aggregation-service.ts:73–77`). Hyperliquid parses public individual trades (`hyperliquid-trades.ts:5–13`); Lighter pool is bounded live worker ownership (`lighter-execution-pool.ts:8–31`). Neither enters the reviewed backend canonical TRev source.
- **Impact / confidence:** confirmed application/storage limitation, high confidence. It does not prove the venues intrinsically cannot supply suitable history.
- **Decision / benefit:** G10 retains unavailability and qualifies each venue's ID order, replay horizon, granularity, exact units and gap recovery before enablement.
- **Dependencies / risk / verification:** G04/G06; false continuity is the risk. Independent bounded venue reconciliation and disconnect/duplicate/reordering cases are mandatory. Never treat native time candles as TRev source proof.

### F13 — P0 acceptance gate: current performance evidence does not qualify the target matrix

- **Subsystem / symptom:** release acceptance. Fixtures, one-off live checks and old receipts cover different paths and timer boundaries.
- **Root / evidence:** FE `docs/history-performance.md:68–89,138–150`; `artifacts/liquidation-heatmap-r2/native-performance-summary.json`; `artifacts/candle-aggregation-r1/staging-certified-vwap.json`. The latter explicitly excludes performance and reports a stale/partial origin despite visible points. Current HANDOVER records unresolved baseline test failures.
- **Impact / confidence:** confirmed evidence gap, high confidence; no inferred FPS or X280/desktop performance.
- **Decision / benefit:** G02/G11 define reproducible source/cache/platform labels, first-visible vs complete metrics and concurrent load matrix. Report failures independently.
- **Dependencies / risk / verification:** all implementation gates; benchmark pollution and misleading timers are the risk. Cold preflight must precede any materializing call. Foreground platform samples, real data reconciliation and restart tests remain distinct.

### F14 — P1: recovery and deployment health are not one operational contract

- **Subsystem / symptom:** production operation. Mixed releases, standalone containers, legacy compatibility paths and retained failed jobs complicate rollback and diagnosis.
- **Root / evidence:** current [runtime snapshot](evidence/runtime-snapshot.json), FE `HANDOVER.md` staging migration section, BE local `AggregationJobs.open` validates whole cache initialization (`aggregation-jobs.ts:65–110`). One corrupt required object can refuse owner startup; no per-job quarantine policy was established by this review.
- **Impact / confidence:** topology and fail-closed behavior confirmed; failure probability unknown. High/medium confidence respectively.
- **Decision / benefit:** G09/G12 define per-product quarantine/recovery without deleting authoritative bytes, immutable deployment manifest, health/freshness distinctions and reversible rollout.
- **Dependencies / risk / verification:** G01/G05; losing sole retained data during “cache cleanup” is high risk. Test corrupted object/checkpoint, disk-full publication, process death and missing source prefix in isolated staging fixtures, then qualified real-source recovery.

### F15 — P0 public-launch gate: arbitrary history computation lacks a public cost policy

- **Subsystem / symptom:** anonymous endpoint exposure. Small valid parameter changes can cause different expensive jobs and evictions.
- **Root / evidence:** BE `parseAggregationRequest` validates shape and range but has no principal entitlement/cost ledger (`aggregation-jobs.ts:384–405`); job cap is global per market. Gateway admission bounds concurrent slots, not cumulative distinct product creation (`gateway-admission.ts:1–16`). This is a private service today, not a proven deployed public vulnerability.
- **Impact / confidence:** confirmed missing reviewed product policy; high confidence. Anonymous scale cannot be inferred from health.
- **Decision / benefit:** G03/G12 publish free live from approved maintained products; owner-only bounded history/materialization initially; entitlement hook returns explicit permitted range/product/cost. Paid-history implementation itself is outside scope.
- **Dependencies / risk / verification:** G01/G03/G06; accidental public raw/rebuild route is the risk. Test arbitrary intervals, preset churn, forged identities, range expansion, cancellation abuse and honest 429/503 responses without affecting live collectors.

### F16 — P1: cache/resident budgets are fragmented and omit some native allocations

- **Subsystem / symptom:** browser/server memory scaling. Per-family budgets do not add up to a verified application limit.
- **Root / evidence:** FE ordinary history cache defaults 24 MiB (`feed/history-tile-cache.ts:2–10`), each liquidation cache 32 MiB (`liquidation-map/tile-cache.ts:19–24`), each renderer nominal 16 MiB (`tile-renderer.ts:30–42,72–74`), plus clones, decoded rows and Path2D/raster native storage. Backend range, candidate, job and object cache limits are separate.
- **Impact / confidence:** confirmed accounting fragmentation, high confidence; peak total and leak behavior unmeasured.
- **Decision / benefit:** G02/G03/G08 introduce a shared resident budget ledger, count encoded/decoded/transfer/renderer layers separately, and preserve visible/current working sets before LRU eviction.
- **Dependencies / risk / verification:** G02; eviction thrash and hidden composition consumers are risks. Measure 1/4/8 charts, both liquidation models, repeated workspace restoration and bounded GC/teardown plateaus on Pi/X280/desktop.

## Hypotheses that must not be promoted to findings without measurement

1. Exact decimal arithmetic may dominate large-preset replay; state restoration, JSON, validation and fsync may instead dominate. Instrument all separately before replacing arithmetic.
2. Private SSH/proxy transport may dominate some prepared-history loads. Old receipts show this in specific samples, not a current universal cause. Compare server-local and client resource timings without subtracting unsynchronized clocks.
3. ClickHouse physical ordering/`FINAL` may amplify replay reads. Current forced ID index and read ceilings mitigate it. Measure rows-read/accepted-row ratio on current quiet/volatile windows before a schema change.
4. Dense heatmap geometry may be the largest foreground cost. Current receipts also show acquisition dominating cold loads; renderer replacement is not justified by those results.
5. Per-job corrupt-cache quarantine could improve availability, but whether a derivative is independently rebuildable depends on raw retention and proof ownership. Never implement “delete bad cache and retry” as a generic recovery strategy.

These hypotheses become bounded measurement tasks in G02/G11. They do not authorize intrusive profiling or production changes during this review.
