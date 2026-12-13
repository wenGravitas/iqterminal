# G02 — Add attributable stage timing and resource-budget evidence

## Objective and prerequisites

Instrument the existing chart/history path so optimization can be attributed to queueing, SQL, decode, formation, validation, persistence, transport, worker or rendering. Address F03, F09, F13 and F16. Require G01's compatible source/release manifest and baseline classification. Keep algorithms and source authority unchanged.

The model reading this goal is responsible for implementing it. Reinspect AGENTS and current branches; use dedicated feature branches from `dev`, preserve unrelated work, no development worktrees. No deployments, profiling load, restart, cache eviction, archive mutation or public exposure without the corresponding authorization. Do not use fixtures as connectivity fallback.

Repository roots: FE `/home/daz/workarea/iqterminal`; BE `/home/daz/workarea/iqterminal-server`. Source paths below are relative to the named repository.

## Files and fixed interfaces

BE entry points: `queryTiming` in `src/query-timing.ts`; `sql/query/insert` in `src/db.ts`; `SqlAdmission` in `src/sql-admission.ts`; proxy dispatch in `src/history-gateway.ts`; `AggregationJobs.owned/tick/save` in `src/aggregation-jobs.ts`; `advanceAggregationPage`/`restoreAggregationBuild` in `src/aggregation-build.ts`; `CertifiedAggregationTask`/`CertifiedRangeStore` in `src/aggregation-certified-task.ts` and `src/aggregation-certified-store.ts`; `atomicWrite` in `src/history-state.ts`; storage object/catalogue readers. FE entry points: `recordHistoryTrace`/`tracedHistoryJson` in `src/feed/history-trace.ts`; `HistoryScheduler.read` in `src/feed/history-scheduler.ts`; `ExecutionAggregationService.read/apply` in `src/feed/execution-aggregation-service.ts`; `readHistoryJson`/`readBoundedHistoryJson` in `src/feed/history-json.ts`; `Scheduler` draw loop in `src/chart/scheduler.ts`; chart `patch` in `src/chart/openalgo.ts`; `HeatmapTileClient`/`HeatmapTileRenderer` in `src/liquidation-map/tile-client.ts` and `src/liquidation-map/tile-renderer.ts`.

Introduce a bounded trace schema in proposed `src/history/trace-contract.ts` (shared equivalent on BE): `runId`, `requestId`, `consumerGeneration`, `productId`, source/protocol pins, stage, monotonic start/duration, encoded/decoded bytes, rows/cells, cache tier, queue priority, cancellation/retry/result reason. Add a resident-budget ledger distinguishing encoded cache, decoded rows, transfer buffers, model arrays, geometry/raster estimates and untracked native allocations. Unknown native bytes must remain unknown, not zero.

## Algorithm and sequence

1. Reuse current request correlation IDs and Server-Timing fields. Add missing spans around discovery/object reads, decompression, Decimal normalization, reducer, checkpoint restore/financial validation, serialization/hash, file write/fsync/manifest/prune, worker validation/merge and main-thread models. Do not double-count nested spans as total time.
2. Use monotonic clocks within a process. Preserve exchange/received/durable/source timestamps as separate events with clock uncertainty. Never subtract client/server wall clocks as a latency measurement.
3. Maintain bounded counters/histograms and a development/owner-selected sampled trace ring. Do not log execution payloads, credentials, full workspaces or every trade. Trace disabled overhead should be negligible; sampling must not allocate per-trade objects.
4. Add first-current/first-history/viewport-complete/indicator-ready marks tied to valid rendered IDs and coverage state. A request completion or scheduler draw call is not presented-frame evidence.
5. Add a read-only diagnostics snapshot endpoint/view that cannot enqueue materialization or warm cache. Include source/release pins, backlog age and budget usage; keep it private/diagnostic.
6. Prepare a benchmark manifest with FE/BE/image and shared-contract hashes, source epoch/cut/granularity, product/spec/geometry, requested/admitted ranges, platform/browser/display, route, limits and cache class. Preflight retention and exact product/object presence through nonmaterializing diagnostics before any chart request. Distinguish resident warm, reopened client, empty client/prepared server, absent derivative, expired source and corrected generation. Use an isolated browser profile for empty-client runs; never evict a sole usable derivative to create a cold case. Start at user action and end on valid painted IDs/coverage, retaining all retries. Capture a small approved baseline; no long benchmark is required to qualify instrumentation itself.

## Invariants and exclusions

No query parameter, financial value, checkpoint cadence or scheduling priority changes. No production high-volume tracing. No p95 claim from tiny samples. No renderer replacement, retention extension or arbitrary source replay. Instrumentation errors must not suppress data validation or corrupt publication; bounded diagnostic failure may drop trace records with a counter.

## Tests and measurement

Unit: stage nesting/accounting, bounded ring eviction, cancellation/result labels, disabled-path allocation behavior and no sensitive payload fields. Integration: one request through gateway/SQL/producer and one cache hit through worker; correlate IDs and verify sum/exclusive times. Test aborted consumers and failed publication have terminal trace states.

Run focused touched suites, typecheck/build both repositories. Browser fixture: distinguish first candle from complete viewport, mark stale/partial correctly, verify diagnostics disposal. Approved staging baseline: one native prepared view, one warm TRev and one cold eligible disposable product, with source pins; measure instrumentation on/off overhead on a captured deterministic replay separately. Under the user’s 2026-12-13 scope update, foreground Pi acceptance is optional for G02. Retain any Pi long-task, input and presentation evidence with platform limitations; no FPS conclusion from RAF submissions alone.

Benchmark acceptance: all listed critical stages are attributable or explicitly unavailable, trace overhead is measured and bounded, counters reconcile to actual bytes/rows, and cache-state preflight is demonstrably nonmaterializing. Do not set a numeric speedup target for instrumentation.

Rollback: disable tracing via flag and retain old metrics format; added fields are optional/versioned. Remove no data products.

**Done:** documented trace/budget schema, passing checks, reproducible harness manifest, small bounded baseline with exact limitations. G03/G04/G08 can then proceed in parallel using these measurements.
