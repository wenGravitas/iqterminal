# G03 — Unify demand, sharing, cancellation and resource admission

## Objective and fixed architecture

Provide a common cost-aware demand coordinator while retaining specialist financial engines. Address F02, F06, F15 and F16. Require G01 compatible contracts and G02 trace/budget ledger. Common requests share immutable segment/product work; live delivery has reserved ownership; one consumer's cancellation cannot cancel another's work.

The model reading this goal is responsible for implementing it. Read current AGENTS, branch from current `dev` into dedicated feature branches, preserve unrelated changes and no development worktrees. Operational deployment/load/public changes require separate authorization. Trading and payment implementation remain excluded.

Repository roots: FE `/home/daz/workarea/iqterminal`; BE `/home/daz/workarea/iqterminal-server`. Source paths below are relative to the named repository.

## Exact files and new interfaces

FE entry points: `HistoryScheduler` in `src/feed/history-scheduler.ts`, `FeedClient` subscription/disposal in `src/feed/client.ts`, `ExecutionAggregationService.read` in `src/feed/execution-aggregation-service.ts`, `HeatmapTileClient` in `src/liquidation-map/tile-client.ts`, `LiquidationMapRouter` in `src/feed/liquidation-map-router.ts`, and `CvdHistoryOwner` in `src/feed/cvd-history-owner.ts`; preserve prepared-history validation in `src/feed/prepared-history.ts`. BE entry points: `GatewayAdmission`, `QueryAdmission`, `SqlAdmission` in their `src/*-admission.ts` modules, proxy dispatch in `src/history-gateway.ts`, `AggregationJobs.owned/tick` in `src/aggregation-jobs.ts`, and `PublicationHistoryRuntime` in `src/storage/oi-history-runtime.ts`.

Proposed modules: FE `src/history/demand-owner.ts`, `src/history/budget.ts`; BE `src/history/demand-registry.ts`, `src/history/cost-policy.ts`. Minimum shared contracts:

```ts
interface Demand {
  consumer:string; principal:string; generation:number; product:string;
  window:{from:number;to:number}; priority:'live'|'visible'|'prefetch'|'build';
  limits:{encodedBytes:number;decodedBytes:number;rows:number;deadlineMs:number};
}
interface Lease { release():void; signal:AbortSignal }
interface AdmissionDecision {
  allowed:boolean; reason:string; retryAfterMs?:number;
  costClass:'resident'|'immutable-read'|'cold-read'|'projection-build'|'formation-build';
}
interface ProductSnapshot<T> {
  product:string; incarnation:string; revision:number; sourceCut:string;
  coverage:{requested:{from:number;to:number};available:{from:number;to:number}[];
    gaps:{from:number;to:number;reason:string}[];sourceCursor:string;sourceThroughMs:number;
    prefix:{ordinal:'known'|'unknown';cvd:'known'|'unknown';session:'complete'|'partial'|'unknown'};
    precision:'exact'|'estimated';state:'ready'|'partial'|'building'|'unavailable'};
  rows:readonly T[]; next?:{segment:string;offset:number};
}
```

Product identity hashes validated source/model/spec semantics and excludes viewport/UI consumer IDs. An immutable segment key includes product, content hash and source revision; identical ranges with different source cuts do not coalesce as identical authority. Revisions order updates only within one incarnation. Source/epoch change requires a new domain, and a consumer generation rejects stale completion. Preserve family-specific units, clock, granularity and assurance as validated metadata/extensions to the envelope. Principal comes from an injected trusted resolver; never trust an owner/paid browser header.

## Implementation sequence and policy

1. Extract existing reference-counted scheduler behavior into a shared coordinator; migrate generic history and both map clients through one global budget with family sublimits. Preserve map newest-first order and source/model separation.
2. Normalize windows to immutable segment IDs where available. Maintain one in-flight fetch/decode promise per product+segment+revision; overlapping windows share common segments. A lease per consumer/generation tracks interest. Abort only after the final lease releases.
3. Keep priorities `live`, `visible`, `prefetch`, `build`. Reserve live/current capacity and use weighted fair rotation by principal then product for historical work. Keep existing conservative concurrency ceilings initially; do not raise SQL slots as part of this goal.
4. Before job creation classify existing immutable read, cold object read, projection build or formation build. Initial anonymous policy permits approved live products plus bounded recent bootstrap, **zero new historical builds**. Owner policy allows at most one new build and two visible historical requests concurrently per principal, subject to global limits. Make these explicit configuration, not measured capacity claims.
5. Bound queued requests, encoded/decoded/resident bytes and distinct products. Reject before enqueuing expensive work. Return typed capacity/rate-limit/retry metadata and bounded exponential backoff with jitter. Coalesce build promises so identical requests cannot stampede.
6. Separate producer retention from HTTP lifetime: maintained common producers remain; uncommon jobs stop after a bounded idle grace and persist resumable state. Last-consumer cancellation removes orphan prefetch/build demand without deleting committed products.
7. Expose queue age, active/queued by class, shared-hit counts, cancellation and rejection metrics through G02 diagnostics.

## Invariants and compatibility

No change to financial source validation, source cuts, SQL uncertain-outcome handling or current-data collector path. Cancellation does not imply a remote DB mutation stopped; retain drain/fencing contracts. Existing family adapters retain coverage/model clocks. Hidden indicator producers hold real leases; visual hiding alone must not cancel needed calculations. Existing API callers receive compatible errors or an explicitly versioned envelope.

## Validation

Unit: equal and overlapping requests coalesce; cancel A leaves B; cancel final consumer aborts; stale generation cannot publish; fairness after sustained live/visible activity; queue/byte limits; retry jitter bounded; anonymous arbitrary preset/range cannot allocate a build. Integration: two browser charts and two independent clients share server product work; disjoint products progress fairly; slow archive does not monopolize current lane; SQL cancellation/drain behavior preserved.

Browser: rapid market/timeframe/model/workspace switches, hidden compositions, map batch cancellation, live updates during slow history, no unnecessary request on return to resident range. Run focused scheduler/lease/gateway suites, typecheck/build both repositories. Approved staging load starts with 1 then 10 clients and stops on collector lag or resource guard; larger tiers belong G11.

Performance acceptance: shared identical segment request does one upstream read/decode per revision, live queue is independent of historical occupancy, queues/bytes plateau and no retry amplification. Record latency; do not claim the complete <100 ms target before G06.

Rollback: feature flag selects incumbent schedulers/admission; retain compatible leases until drained. No product deletion or source reset.

**Done:** common coordinator integrated into the listed major families, explicit cost policy, deterministic and bounded staging sharing/cancellation/fairness evidence, and unchanged financial outputs. G04 may run in parallel once the envelope is fixed; G05/G06 depend on this owner.
