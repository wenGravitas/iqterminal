# G04 — Separate exact candle formation from optional projections

## Objective and prerequisites

Extract a projection-independent formation kernel and identity while preserving every current time/TRev execution assignment. Address F04, F08 and F12. Require G01's compatible source pair and G02 instrumentation; coordinate the shared product envelope with G03. This goal does not enable a new source, replace persistence or alter candle semantics.

The model reading this goal is responsible for implementing it. Read current AGENTS and use dedicated feature branches from `dev`; preserve unrelated work and no development worktrees. No deploy, merge, push, source replay, cache deletion or trading enablement without applicable authorization. Fixtures are explicit.

Repository roots: FE `/home/daz/workarea/iqterminal`; BE `/home/daz/workarea/iqterminal-server`. Source paths below are relative to the named repository.

## Files and exact design

FE `CandleAggregator` in `src/aggregation/engine.ts`, `validateAggregationCheckpoint` in `src/aggregation/checkpoint.ts`, specification and exact session/size helpers in the same directory (`spec.ts`, `session-statistics.ts`, `size-statistics.ts`, `session-vwap.ts`, `wire*.ts`). BE synchronized equivalents plus `createAggregationBuild`/`advanceAggregationPage`/`restoreAggregationBuild` in `src/aggregation-build.ts`, `compatibleAggregationRows`/`projectAggregationProfile` in `src/aggregation-profile.ts`, and `AggregationJobs` request/sibling reuse in `src/aggregation-jobs.ts`. Proposed modules: shared `formation.ts`, `formation-checkpoint.ts`, `projection.ts`, with versioned adapters to the incumbent `CandleAggregator` outputs.

Formation identity is source domain (venue/market/instrument/granularity/epoch/order/units/tick), algorithm/spec/version and origin/anchor. It excludes row size, size-class boundaries, session display settings, indicator selection and viewport. Formation checkpoint holds direction, current exact OHLC/totals/extrema, first/last execution, next ordinal, source cursor, bounded dedup and known prefix totals. Price cells, arbitrary size buckets and session projections have independent identities/checkpoints.

Minimum proposed interfaces, using existing validated `AggregationSpec` and exact decimal strings:

```ts
interface FormationIdentity {
  source:{venue:string;market:string;instrument:string;granularity:string;
    epoch:string;orderVersion:number;clock:'event'|'observed';unitsVersion:string;tickDefinition:string};
  algorithm:'time-v1'|'trev-v1'; reducerVersion:number; spec:AggregationSpec;
  origin:{kind:'canonical'|'certified'|'session';id:string;firstExecution:string};
}
interface FormationCandle {
  id:string;firstExecution:string;lastExecution:string;ordinal?:number;originOrdinal:number;
  openTimeMs:number;closeTimeMs:number;closed:boolean;
  o:string;h:string;l:string;c:string;baseVolume:string;quoteVolume:string;
  baseDelta:string;quoteDelta:string;minDelta:string;maxDelta:string;executionRecords:number;
}
interface FormationCheckpoint {
  version:number;identity:FormationIdentity;sourceCursor:string;direction:-1|0|1;
  nextOriginOrdinal:number;current:FormationCandle|null;
  prefix:{known:boolean;baseVolume?:string;quoteVolume?:string;baseDelta?:string;quoteDelta?:string};
  dedup:readonly {id:string;fingerprint:string}[];
}
interface ProjectionIdentity {
  formation:string;kind:'profile'|'size'|'session-vwap';version:number;
  parameters:unknown; // Validate with a kind-specific schema before canonical hashing.
}
```

`ordinal` is present only with a proven canonical prefix; `originOrdinal` is always local to its declared origin. Primitive delta extrema retain incumbent ordering semantics. Each projection checkpoint adds the formation source cursor/revision and sufficient-input version so it cannot attach cells/session moments to a different membership snapshot. Unknown fields/invalid decimals must fail validation; `unknown` parameters are not an unchecked serialization escape hatch.

Keep the current whole-execution assignment: threshold equality closes, crossing trade belongs entirely to closing candle, next execution opens next, overshoot retained, at most one close/execution, no synthetic volume. Preserve 80-digit Decimal behavior and all input/refusal bounds initially. No Float32 or rounded financial authority.

## Sequence

1. Define the new formation/projection contracts and a table mapping every current checkpoint/wire field to its owner. Mark sufficient inputs for exact UTC-clipped VWAP, delta extrema, profile bins and size bands. Do not assume final totals can recover path-dependent statistics.
2. Extract formation transitions behind an adapter; feed the same ordered execution into formation and subscribed projections in one atomic page transaction. A failed projection must not publish inconsistent membership. Define whether the projection can fail independently while the formation remains valid, with explicit projection-unavailable status.
3. Preserve candle IDs via a versioned compatibility mapping where semantics are identical. New origin/version identity must be explicit when not identical. Keep canonical and certified counters distinct.
4. Implement exact row coarsening from sufficient native-tick-compatible bins. Refinement unavailable from coarse data must request bounded projection input within existing candle first/last IDs, never recompute boundaries or invent cells.
5. Implement size-band compatibility: exact unions of retained bands may project; arbitrary new thresholds need sufficient distribution/raw input. Keep current exact requested-band path until independent projection replay is ready.
6. Adapt current v4/v5/v6 responses without changing financial results. Leave durable namespace and public flags unchanged; G05 handles new storage.

## Invariants and exclusions

Source ordering/dedup/gap rules unchanged; no fresh anchor silently replaces canonical history. Session-only domains never inherit canonical prefix values. Display/settings changes cannot change formation identity. Native time composition stays separate where it does not need executions. Future volume/delta/tick/range algorithms are interface considerations only, not implemented here.

## Validation

Unit/property: compare incumbent and extracted kernels on equality/reversal/overshoot, repeated timestamps, finer-than-tick prices, conflicting duplicates, backwards time, malformed late rows, capacity boundaries and every checkpoint split. Compare exact candle membership, OHLC, volumes, base/quote deltas/extrema, UTC parts and optional statistics. Verify failed batches do not partially advance accepted cursors.

Integration: one formation stream with candle-only, fine/coarse Footprint, multiple size-band consumers and VWAP yields unchanged boundaries; remove/add projections without source restart. Restore old checkpoints through adapters, refuse invalid identities. Run focused FE/BE aggregation suites, shared-contract check, typechecks/builds.

Browser fixture: display/style/indicator/row changes preserve candle IDs and source subscription; unsupported refinement remains visible. Approved staging shadow: bounded exact source cut on Binance spot/perpetual, independently reconcile contiguous execution IDs and financial totals. Benchmark formation CPU separately from projection/validation; expected benefit is less duplicate work, not an assumed speedup.

Rollback: retain incumbent reducer and wire adapters behind a flag; no old state is overwritten. New checkpoint version is additive and cannot be read as old state accidentally.

**Done:** exact differential parity, independent formation key/checkpoint, explicit sufficient-input projection policy and no setting-driven formation rebuild. G05 may then persist the new products.
