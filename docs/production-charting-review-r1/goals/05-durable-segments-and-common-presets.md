# G05 — Persist formation segments and maintain admitted common presets

## Objective and prerequisites

Replace disposable request-owned formation work with durable common formation products and immutable indexed reads. Address F03, F05 and F09. Require G03 demand/admission and G04 exact formation contracts, with G01/G02 pins/tracing. Preserve existing source authority and financial proof checks; do not redesign the collector journal.

The model reading this goal is responsible for implementing it. Read current AGENTS; use dedicated feature branches from `dev`, no development worktrees, preserve unrelated edits. New producer enablement, storage namespace, staging deployment, restart/fault tests and retention changes need explicit operational authorization. No source deletion or automatic cache eviction to fabricate cold tests.

Repository roots: FE `/home/daz/workarea/iqterminal`; BE `/home/daz/workarea/iqterminal-server`. Source paths below are relative to the named repository.

## Files and proposed ownership

BE `AggregationJobs.open/save/tick/response` in `src/aggregation-jobs.ts`; `AggregationSegments` and `validateAggregationManifest` in `src/aggregation-segments.ts`; page assembly in `src/aggregation-segment-page.ts`; `CertifiedRangeOwner` and `CertifiedRangeStore` in `src/aggregation-certified-owner.ts` and `src/aggregation-certified-store.ts`; materializer loop in `src/footprint-materializer.ts`; `atomicWrite` in `src/history-state.ts` and bounded storage file/object helpers. Proposed `src/products/formation-owner.ts`, `formation-store.ts`, `formation-reader.ts`, `producer-registry.ts`. Store immutable closed segments, a source-pinned manifest and small formation checkpoint; projections have separate identities.

Minimum persisted/read contracts:

```ts
interface FormationManifest {
  formatVersion:number;product:string;identity:unknown; // Validated formation identity below.
  incarnation:string;revision:number;sourceCut:string;committedCursor:string;
  checkpointHash:string;previousManifestHash?:string;
  closedSegments:{hash:string;bytes:number;decodedBytes:number;count:number;
    firstExecution:string;lastExecution:string;firstOrdinal?:number;lastOrdinal?:number;
    fromMs:number;toMs:number}[];
  gaps:{fromMs:number;toMs:number;reason:string}[];
  prefix:{ordinal:'known'|'unknown';cvd:'known'|'unknown';session:'complete'|'partial'|'unknown'};
}
interface ProjectionManifest {
  formatVersion:number;product:string;formationProduct:string;sourceCut:string;
  formationRevisionRange:{from:number;to:number};kind:'profile'|'size'|'session-vwap';
  parameters:unknown;sufficientInputVersion:number;segments:FormationManifest['closedSegments'];
  state:'ready'|'partial'|'building'|'unavailable';
}
interface PublishedRead<T> {
  product:string;incarnation:string;revision:number;manifestHash:string;sourceCut:string;
  rows:readonly T[];requested:{from:number;to:number};available:{from:number;to:number}[];
  gaps:FormationManifest['gaps'];next?:{segment:string;offset:number};
}
```

Validate `identity` as source venue/market/instrument/granularity/epoch/order/units/tick plus algorithm/spec/reducer version and canonical/certified/session origin/first execution; hash canonical validated semantics. Exclude viewport, row geometry and display settings. The checkpoint records that identity, cursor, direction, next local ordinal, current exact OHLC/volumes/deltas/extrema/first-last execution, bounded dedup and known prefix totals. Closed candles use stable IDs, actual UTC open/close and exact decimal text; canonical ordinals are absent when unknown. Projection parameters use kind-specific validated schemas. Every reader enforces row/encoded/decoded bounds and verifies hashes, source binding and financial semantics at trust boundaries.

One authoritative writer per source/spec/origin partition; readers use immutable published snapshots without joining the producer's mutation queue. Keep a resident reducer between quanta. Validate at input/publication/reopen trust boundaries; do not repeatedly reconstruct the entire resident reducer merely to advance a page. Preserve exact semantic validation of newly published closed content.

## Algorithm and sequence

1. Introduce a disabled-by-default new namespace and registry. Explicitly enumerate the nine stock TRev specs for each supported Binance market; maximum planned common set is 18 streams, not user×geometry multiplication. Enable one source/spec first after qualification.
2. Persist closed formation segments bounded by decoded bytes (initial 4 MiB serving unit maximum) and execution/time/ordinal indexes. Store hashes, source cut, count, first/last IDs and coverage. Tail retains at most 500 candles; existing financial/dedup bounds remain until separately justified.
3. Publish immutable data before atomic manifest/checkpoint reference. A commit records exact accepted source cursor and generation; crash before reference leaves an orphan, crash after reference reopens committed data. Keep the preceding committed generation until verification/retention permits retirement.
4. Separate durable common retention from resident LRU and optional projection TTL. Configuration declares days, bytes, source recoverability and disk reserve; startup refuses missing budgets. Do not silently apply the existing eight-job/one-day request-cache policy to maintained streams.
5. Add incremental live-tail consumption from the incumbent committed source boundary or bounded canonical reader until G06 fanout is available. Catch-up is lower priority than keeping an already current stream current. No collector/socket duplication.
6. Adapt existing canonical/certified range readers to the new immutable products. Reuse certified proof/join semantics; common maintained streams reduce rescue work but do not abolish it. Preserve old namespace and v4/v5/v6 adapters during migration.
7. Register optional profile/session/size producers with independent budgets and input sufficiency. Candles can be ready while a projection is building/unavailable; coverage communicates that distinction.

## Invariants and compatibility

No manifest may point beyond durable source or missing objects. No reassigned IDs, global ordinals inferred from suffixes, false CVD/session prefix, or silent gap bridging. Fine projection refusal must not corrupt formation. Old cache still readable; no epoch reset or legacy journal initialization. Existing settings/templates/workspaces preserve their intent and IDs.

## Validation

Unit: segment bounds/index seeking, atomic publication, duplicate content, generation conflict, corrupted hash/semantic body, source regression and explicit retention truncation. Crash-point integration before/after data write, fsync, manifest rename and prune; reopen must match uninterrupted replay. Test nine presets and multiple projections without formation eviction due to query churn.

Run BE producer/store/certified suites, contract check, both typechecks/builds. Browser fixture: earlier-page IDs match candles/Footprint, workspace return reuses product, loading one projection does not blank candles. Approved staging shadow compares a pinned real-source window to incumbent output, then restarts only the isolated producer and verifies collector identity/continuity unchanged.

Measure records/sec, formation/projection CPU, checkpoint/fsync cost, bytes/object counts, resident peaks and read latency. First-ever preparation remains an asynchronous build; do not claim <2 s for absent products. Common prepared first-visible targets are evaluated in G11.

Rollback: switch reader capability to incumbent namespace, stop only approved new producers, preserve new artifacts for diagnosis. Never remove raw input or last usable old derivative.

**Done:** restart-proven durable formation products, immutable read isolation, explicit registry/budgets and one qualified source/spec rollout; broader preset enablement remains measured and staged. G06/G07 can proceed.
