# G07 — Adapt history families and persist incremental CVD

## Objective, dependencies and scope

Give native candles, execution products and specialist histories a common demand/coverage/revision boundary without replacing their financial algorithms. Replace recurring full-window CVD refresh with persisted signed minute increments. Address F07 (seven-day `FINAL` refresh every 60 s) and F08 (different clocks, precision and coverage). Require G03's shared demand/admission owner and G05's immutable storage/read contracts; G06 can proceed in parallel. G01 source compatibility and G02 traces remain prerequisites.

The model reading this goal is responsible for implementing it. Read current AGENTS; branch from current `dev` in each repository into a dedicated `feature/<name>`, preserve unrelated work, no development worktrees. FE is `/home/daz/workarea/iqterminal`; BE is `/home/daz/workarea/iqterminal-server`. No deployment, producer enablement, materialization or retention change follows from this handoff alone. Complete local changes before seeking any required operational approval. Trading and billing are excluded; fixtures require explicit development selection.

## Entry points and proposed contract

- BE `CvdProjection.refresh/snapshot` in `src/cvd-api.ts`, `recordedMinuteHistory` in `src/recorded-minute-history.ts`, `PublicationHistoryRuntime` in `src/storage/oi-history-runtime.ts`, and dataset validators in `src/storage/datasets.ts`.
- FE `CvdHistoryOwner` in `src/feed/cvd-history-owner.ts`, `CvdPlotModel.update/derive/deriveEvent` in `src/chart/cvd-model.ts`, `CvdDataController` in `src/indicators/cvd-data.ts`, `OpenInterestDataController` in `src/indicators/open-interest-data.ts`, `NetPositioningHistory.replace/apply/setEventCandles` in `src/feed/net-positioning.ts`, `LiquidationMapRouter` and `LiquidationHeatmapService` in `src/feed/liquidation-map-router.ts` and `liquidation-heatmap-service.ts`. Keep prepared footprint, wall, book-heatmap and TPO owners as adapters, not new copies of their reducers.
- Proposed BE `src/products/cvd-minute-owner.ts`, `cvd-minute-store.ts`; FE `src/history/family-adapter.ts` and family-specific adapters. Use G03's lease coordinator; do not add another independent scheduler.

Minimum versioned envelope, repeated here so this goal is executable alone:

```ts
type HistoryState = 'ready'|'partial'|'building'|'unavailable';
interface HistoryCoverage {
  requested:{from:number;to:number}; available:{from:number;to:number}[];
  gaps:{from:number;to:number;reason:string}[];
  sourceThroughMs:number; sourceCursor:string;
  prefix:{ordinal:'known'|'unknown';cvd:'known'|'unknown';session:'complete'|'partial'|'unknown'};
  state:HistoryState;
}
interface HistoryEnvelope<T> {
  version:1; product:string; incarnation:string; revision:number; sourceCut:string;
  source:{venue:string;market:string;instrument:string;epoch:string;granularity:string;unitsVersion:string};
  clock:'event'|'observed'; resolution:{timeMs?:number;priceStep?:string};
  assurance:'exact'|'recorded-sparse'|'inferred'|'modeled'; modelVersion?:string;
  coverage:HistoryCoverage; rows:readonly T[];
  next?:{segment:string;offset:number};
}
interface FamilyAdapter<T> {
  // Acquisition is reference-counted by consumer/generation in the common owner.
  acquire(demand:{consumer:string;generation:number;product:string;from:number;to:number}):
    {result:Promise<HistoryEnvelope<T>>;release():void};
}
```

Identity includes source, model/version, units, semantic parameters and native resolution; it excludes display color and consumer IDs. Revisions are monotonic only within an incarnation; a source correction or replacement must identify its affected interval. A stale generation cannot publish. Typed errors distinguish unsupported, expired range/prefix, capacity, corruption and transient transport. Required byte/row/deadline limits come from the admitted G03 demand and remain enforced inside the adapter.

## Algorithm and sequence

1. Map each family's existing metadata into this envelope before changing transport. Native OHLC is exchange-native, exact Footprint inherits execution authority, recorded sparse minutes stay noncumulative, positioning stays inferred, actual liquidations remain reported events, and modeled maps retain independent model IDs. Do not invent completeness where a provider supplies none.
2. Introduce a disabled CVD producer per supported canonical source, consuming only the incumbent acknowledged durable cursor. Store authoritative signed base and signed quote minute increments independently as exact decimal text; never derive quote delta by multiplying base delta by one price. Preserve the current numeric wire through an explicit checked conversion adapter.
3. Persist checkpoint `{sourceEpoch,sourceCursor,incarnation,revision,openMinute,segmentRefs,coverage}` atomically with source-pinned minute updates. Normal append updates affected minutes once. Dedup by the canonical source ID/order contract. A correction invalidates its affected bucket and publishes a new revision after a bounded canonical recomputation; if the source cannot identify corrections, use a bounded rotating audit with explicit uncertainty until reconciled. No unconditional seven-day serving refresh.
4. Initial bootstrap uses bounded source pages under build admission. An expired prefix stays unknown; zero is valid only for a minute whose complete source coverage proves no executions. Never turn a missing minute into zero through array filling. Keep periodic audits separate from ordinary reads and record SQL rows/bytes examined.
5. Serve immutable closed minute segments plus a small current tail. Session/reset/inclusion/timeframe calculations remain client projections. Shared overlapping ranges reuse the same validated input; changing a reset or color must not create server formation work. Source inclusion changes may acquire a missing source, not rescan already resident sources.
6. Migrate adapters in order: CVD, OI/recorded minutes, positioning/actual liquidations, then prepared footprint/book heatmap/walls/TPO and both liquidation models. Preserve each family's pagination, source leases, ACK rules and cancellation. A family lacking qualified durable history remains explicitly unavailable beyond its existing horizon.
7. Event candles use actual UTC open/close for observation attribution and separate renderer axes. Preserve the existing CVD/OI event-pane support and their deliberate numeric-composition refusal until a separate compatible domain contract is implemented. Do not use fabricated timestamp spacing as observation time.

## Invariants, migration and exclusions

Retain source granularity, exact source/model identity, manual/timeframe visibility and hidden producers needed by compositions/alerts. CVD reset history, partial sessions and absent contributors remain visible. OI delay must not imply map history corruption; current-profile failures preserve admitted immutable history. No new collector, TTL extension, arbitrary all-venue history promise, new indicator formula or consolidation of unrelated source clocks. Native DOM, Float64 CPU coordinates, relative GPU geometry and current renderers remain.

Introduce new envelopes through capability negotiation and old-wire adapters. Run old/new CVD in a separately budgeted shadow namespace before selecting it. Saved settings/workspaces and old clients remain readable. Do not overwrite the existing CVD archive or delete the current hot projection to prove cold behavior.

## Validation and benchmark gates

Unit/property: signed base/quote increments, no-trade covered minute versus gap, duplicate/out-of-order IDs, historical correction, source regression, checkpoint split/reopen, UTC reset boundaries, mixed source coverage and exact-to-number conversion bounds. Adapter contract tests reject model/source mismatches, out-of-window rows, false resolution, stale incarnation and incomplete pagination. CVD event attribution tests cover repeated timestamps and moving forming closes.

Integration: independent bounded canonical SQL aggregation versus persisted increments at one source cut; same result after restart/correction; two consumers share input while one cancels; display-only settings make zero history requests; a failed sparse/model adapter cannot alter another family's coverage. Run focused FE CVD/history/positioning/map suites and BE CVD/storage suites, shared contract check, both typechecks/builds.

Browser: native and TRev CVD/OI panes, reset and source inclusion changes, earlier-page navigation, delayed OI, both map models, unsupported long ranges, workspace reload and hidden dependent producers. Genuine staging comparison requires approved deployment/materialization; independently verify source IDs/totals on bounded Binance spot/perpetual and supported Bybit windows. Do not call fixture comparisons venue acceptance.

Benchmark: ordinary current CVD update examines only new/changed buckets; unchanged read performs no seven-day SQL replay. Record query/read-byte amplification, objects, encoded/decoded bytes, worker visited rows, first-visible/complete timing and live lag under cold history. Missing a UI timing target is a separate failed gate, even if SQL work improves.

Rollback: capability selects incumbent family paths; disable new CVD producer without deleting either namespace. Reconcile any accepted newer source cursor before choosing an older snapshot. **Done:** all named families preserve their semantics through common leases/envelopes, persisted CVD matches independent authority after correction/reopen, and bounded genuine staging/browser evidence passes. No approval means those operational gates remain open.
