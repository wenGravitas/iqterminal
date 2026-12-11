# G08 — Make frontend work proportional to changed data

## Objective and dependencies

Remove full-prefix scans and allocation-heavy cache hits from routine chart updates, and enforce an aggregate browser resident budget. Address F10 (VWAP and event CVD reprocessing), F11 (profile cache signatures and synchronous draws) and F16 (fragmented memory accounting). Require G02 stage/budget instrumentation; adopt G03 demand identity when available. This goal can proceed alongside backend work. Preserve the native-DOM terminal, custom Dockview theme, OpenAlgo Canvas2D and shared wall WebGL design.

The model reading this goal is responsible for implementing it. Read current AGENTS, work in `/home/daz/workarea/iqterminal` on a dedicated `feature/<name>` from current `dev`, preserve unrelated changes, no development worktrees. No backend deployment, restart, cache eviction, trading changes or source changes are implied. Browser profiling is bounded and uses the verified feature checkout; real staging requests need their own scope if they can materialize data. Fixtures remain explicitly selected.

## Entry points and minimum interfaces

- `src/chart/openalgo.ts`: chart `patch` path around retained-candle rollover and `series.getData()`/VWAP update.
- `DailyVwapCalculation.update` in `src/indicators/daily-vwap.ts`; `CvdPlotModel.update/deriveEvent` in `src/chart/cvd-model.ts`; host timeline and derivation in `CvdDataController` (`src/indicators/cvd-data.ts`).
- `cachedProfile`, `fixedProfile`, `registerFixedRangeProfile` in `src/chart/fixed-range-volume-profile.ts`; `Scheduler` dirty-visible draw loop in `src/chart/scheduler.ts`; `HeatmapTileRenderer` in `src/liquidation-map/tile-renderer.ts`.
- Preserve `NetPositioningHistory.setEventCandles`' optimization for only a moving forming close (`src/feed/net-positioning.ts`) and OI's distinct actual times/axes (`src/indicators/open-interest-data.ts`). Reuse `src/settings` and indicator lifecycle/template registration for any diagnostic/control additions.
- Proposed `src/chart/data-revision.ts`, `src/chart/resident-budget.ts`; no alternative global RAF loop.

```ts
interface DataChange {
  domain:string; fromRevision:number; toRevision:number;
  kind:'append'|'replace'|'repair'|'prepend'|'truncate'|'reset';
  firstChangedIndex:number; removedPrefix:number; retainedLength:number;
  // Stable IDs identify members; UTC times and renderer coordinates remain separate.
  firstChangedId?:string; sourceThroughMs:number;
}
interface RangeFingerprint {
  domain:string; structureRevision:number; rangeRevision:number;
  firstId:string; lastId:string; count:number;
}
interface ResidentReservation {
  owner:string; kind:'encoded'|'decoded'|'transfer'|'model'|'geometry'|'raster';
  bytes:number; pinned:boolean; release():void;
}
```

Revision assignment belongs to the authoritative worker/model merge, not render frequency. A patch is accepted only when `fromRevision` matches; otherwise request a bounded model resnapshot. The range-revision index must notice repairs inside a range even when its first/last IDs and length are unchanged. Unknown native/Path2D bytes are reported separately; they must not be entered as zero measured bytes.

## Algorithm and implementation sequence

1. Carry changed-index, prefix-removal and domain revision through chart patches. Keep existing full `setData` as a reset/repair fallback. Avoid creating full arrays merely to determine whether the latest candle changed. Establish tests for retention rollover before optimizing it.
2. Give VWAP persistent per-session prefix accumulators and input revisions. Append and forming replacement replay from the earliest affected candle using the prior valid accumulator; UTC session change starts a new prefix. A repair invalidates through that session's end, and later sessions only if their inputs changed. Source/interval/settings changes explicitly reset the calculation. Preserve current candle-based approximation and partial-session labels; event VWAP continues using its exact UTC summaries rather than this approximation.
3. Retain CVD event mappings by immutable candle ID plus actual close time. Use a monotonic cursor/binary-search index for minute observations; append or moving forming close updates only affected event points. Earlier source correction invalidates the dependent reset period/suffix. Host structural changes (prepend, reorder/domain switch, retained prefix removal) rebuild only the affected mapping with a bounded full fallback. Keep per-source inclusion/reset settings in calculation identity and preserve gaps/nulls.
4. Replace fixed-profile filter/map/stringify cache keys with a range fingerprint and calculation settings `{step,valueArea,sourceKind}`. Maintain a chunk/range revision index so cache hits are O(log n) or bounded by touched revision blocks rather than O(selected bars). Price/volume repair invalidates intersecting profiles; pan/zoom/style changes reuse data-space results. Do not upgrade the drawing's estimated volume distribution into an exact profile claim.
5. Account resident caches, transfer buffers, model arrays, retained geometry and raster surfaces under one ledger. Reuse existing family sublimits initially, but reject/degrade admission before the aggregate configured ceiling is exceeded. Pin current/visible and hidden dependency-required working sets; evict unleased prefetch/LRU first. Dispose reservations on model switch, abort, chart close and worker termination. Native memory estimates require calibration from browser traces and explicit uncertainty.
6. Profile synchronous draws. Keep one dirty-visible-chart RAF scheduler and its existing soft budget; it cannot preempt a long `draw()`. Move expensive calculation/geometry preparation to incremental cached work or the existing worker where DOM-free. If measured geometry still exceeds budget, chunk preparation with generation cancellation; never show partially recomputed financial results as complete. Keep the current chart visible while a replacement prepares.
7. Retain heatmap model-specific caches, raster resolution caps and numerical tooltip input. Cache on data/model revision and transform class, not transient pointer movement. Any LOD change must preserve the requested time span or explicitly refuse; no silent range shortening.

## Invariants and compatibility

Financial state remains exact/authoritative upstream; Float64 CPU time/prices and pixel-relative geometry remain. No renderer/framework rewrite, new WebGL context per pane, dependency churn or alteration of the eight-context ceiling. No historical fetch or subscription restart from render-only settings. Manual visibility is independent of timeframe eligibility; hidden producers needed by alerts/compositions remain alive. All observers, inputs, subscriptions, surfaces, RAF registrations and reservations dispose. Existing settings/templates and drawing coordinates remain readable.

Introduce revision-aware methods beside legacy full-data APIs, migrate one caller at a time, and keep fallback paths for unsupported change kinds. Do not change persisted workspace schema solely for transient revision counters.

## Validation and performance gates

Unit differential tests compare incremental and full recomputation across append, repeated forming replacement, historical repair, prepend, truncation/rollover, reset/session boundaries, source inclusion and domain changes. Fixed-profile tests repair an interior bar without changing endpoints/count. CVD tests preserve actual UTC attribution with repeated event axes/times and explicit gaps. Ledger tests cover double release, cancellation, hidden leases and refusal before allocation.

Integration/browser: 1/4/8 charts with 5,000 retained candles where admitted; VWAP/CVD/OI/positioning, profiles, TPO, walls and both map models; pan/zoom/crosshair; theme/style/row changes; rapid timeframe/market changes; workspace return; close/reopen; background/foreground. Confirm zero history requests on already resident navigation or render-only settings. Verify exact values/readouts before and after repairs. Run focused touched suites, typecheck/build and relevant existing browser gates; record baseline failures independently.

Measure before/after on foreground Raspberry Pi 5 8 GB, ThinkPad X280 16 GB and an available modern desktop, each with actual browser/display/GPU recorded. Use fixed source/caches and repeat the same actions; report changed versus visited rows, allocation/GC, native-memory estimates, long tasks, input-to-presented-frame and RAF separately. Target loaded input p95 <50 ms and no sustained >50 ms long tasks; warm first visible/preset/workspace-data return <500 ms. At least 100 independent samples are required to qualify a p95; smaller runs are diagnostic only. No 60fps claim from submission timing or another host.

Expected structural acceptance: ordinary forming updates visit changed suffixes, profile cache hits do not serialize all selected bars, and memory/active subscriptions reach a stable plateau after repeated close/switch cycles. A failed hardware budget remains a failed gate even if unit parity passes.

Rollback: feature flags select full-data models/cache keys, with complete reset on switch; retain old stable rendering paths and release new reservations. **Done:** exact differential parity, revision-driven hot paths, bounded aggregate residency/disposal and foreground platform receipts showing the declared gates or explicit remaining failures. G11 owns final cross-feature load qualification.
