# Target architecture

## Decision and alternatives

Select **E: a hybrid of common product contracts, persistent formation streams and selective materialization**, retaining the native-DOM terminal, OpenAlgo Canvas2D, existing exact financial reducers, ClickHouse and qualified immutable storage. The goal is predictable work per visible product, not a universal engine that erases source semantics.

| Alternative | Performance / correctness | Complexity / effort | Storage / operations / scaling | Migration / feature compatibility | Verdict |
|---|---|---|---|---|---|
| A. Optimize current paths only | Helpful JSON/query/render wins, but polling and coupled job identities remain | Lowest initial effort; retains growing special cases | Current cache churn and per-request work remain | Easy incremental rollout; weak future event-bar foundation | Necessary tactical work, insufficient alone |
| B. Common history/aggregation interfaces | Consistent coverage/cancellation/revisions and overlapping-input reuse | Medium; adapters required, no formula rewrite | Better cost accounting, does not itself eliminate replay | Strong fit for existing specialist services | Adopt |
| C. Materialize everything | Fast reads for prebuilt combinations | High and open-ended | Combinatorial presets × geometry × indicators × markets; expensive idle work | Hard to add custom settings without more products | Reject |
| D. Replace selected inefficient subsystems, retain the rest | Can remove a structural bottleneck: replace aggregation request/replay ownership, a replay-heavy CVD service or flat catalogue while preserving financial kernels and UI | Medium/high, bounded by a named subsystem; requires adapters and dual-path validation | Better isolation/indexing where needed; new local operational contract, no universal storage benefit | Credible incremental route with old/new product parity and rollback; risk concentrated at selected boundaries | Adopt selectively where E needs a new owner or index; do not replace a subsystem solely because it is unfamiliar |
| E. Shared contracts + durable common formation + bounded projections | Removes repeated path-dependent formation; live/history isolation; preserves exactness | Medium/high but separable goals | CPU scales primarily with active source/spec products; storage explicitly bounded; fanout scales with users | Versioned adapters retain v4/v5/v6 and native paths during migration | **Selected** |

Alternative D is credible on its own when a measured subsystem dominates: for example, replacing the current aggregation job/request owner with a resident producer plus immutable read service directly removes head-of-line coupling. Replacing only the renderer would leave that coupling intact. E selects such bounded replacement at formation/serving ownership while using B's common contracts and selective materialization. A wholesale renderer/database/terminal rewrite is a separate option and is not justified by the inspected evidence.

The first implementation should remain a single authoritative producer per source/spec partition with a small bounded worker pool. Distributed consensus, a new database and a general event-sourcing rewrite are not required. Multiple public serving instances may read immutable products later, but they must not race as formation writers.

## Ownership model

```mermaid
flowchart LR
  IN[Existing normalized collector] --> COMMIT[Existing durable commit acknowledgment]
  COMMIT --> HUB[Committed execution fanout]
  HUB --> FORM[Resident formation producers]
  FORM --> TAIL[Versioned current-tail snapshots]
  FORM --> SEG[Immutable closed formation segments]
  HUB --> PROJ[Optional exact projection producers]
  SEG --> PROJ
  PROJ --> PSEG[Profile / size / session segments]
  TAIL --> LIVE[ACKed live delivery]
  SEG --> READ[Indexed read service]
  PSEG --> READ
  READ --> HIST[Viewport history lane]
  LIVE --> FW[Shared browser product owner]
  HIST --> FW
  FW --> VIEW[Incremental models and current renderer]
  DEMAND[Demand / entitlement / budget coordinator] --> READ
  DEMAND --> PROJ
  DEMAND --> LIVE
```

1. **Collector:** retains the incumbent source/durability boundary. `ExecutionStore.persist` waits for persistence; `server.commit` advances the checkpoint then broadcasts (`BE execution-store.ts:52–60`, `server.ts:139–147`). Add a bounded committed-batch fanout at that boundary. Do not adopt the optional journal as a new authoritative append log or initialize it over legacy history: its own genesis contract prohibits that (`execution-commit-journal.ts:49–56`).
2. **Formation producer:** consumes each committed execution once for each admitted source/spec stream. It owns direction, current candle, boundary IDs and exact primitive totals. It does not own UI row width, color, selected indicator or viewport.
3. **Projection producer:** consumes formation membership plus sufficient execution/summary input. It maintains fine profiles, approved size bands or UTC session products independently. Missing finer information yields unavailable, not approximation.
4. **Storage/publication owner:** immutable closed segments plus a small checkpoint/manifest. One writer, explicit generation fencing, content-before-reference publication, source-cut binding and orphan recovery. Readers receive an immutable published snapshot and do not wait on producer mutation locks.
5. **Demand coordinator:** deduplicates common product/range segments, tracks consumers, prioritizes live/current over visible history over prefetch/build, and enforces per-principal and global byte/CPU/IO limits.
6. **Browser product owner:** one worker-resident formation stream per source/spec; indicator and display consumers select optional projections. Native candles and specialist histories use adapters into the same demand/coverage envelope, preserving their formulas and clocks.

## Proposed contracts

These are documentation interfaces, not code added by this review. G01–G05 introduce them behind a new negotiated capability; do not repurpose existing v4/v5/v6 fields.

```ts
type DecimalText = string;
type ExecutionId = string;
type ProductId = string; // hash of canonical semantic identity, never viewport/UI IDs

interface SourceDomain {
  venue: string; market: string; instrument: string;
  granularity: 'aggregate-trade' | 'individual-trade' | 'native-candle' | 'observation';
  epoch: string; orderVersion: number; clock: 'event' | 'observed';
  unitsVersion: string; tickDefinition: string;
}
interface FormationIdentity {
  source: SourceDomain;
  algorithm: 'time-v1' | 'trev-v1'; reducerVersion: number;
  spec: unknown; // validated discriminated union, canonicalized before hashing
  origin: {kind:'canonical'|'certified'|'session'; id:string; firstExecution:ExecutionId};
}
interface FormationCandle {
  id: string; firstExecution: ExecutionId; lastExecution: ExecutionId;
  ordinal?: number; originOrdinal: number;
  openTimeMs: number; closeTimeMs: number; closed: boolean;
  o:DecimalText; h:DecimalText; l:DecimalText; c:DecimalText;
  baseVolume:DecimalText; quoteVolume:DecimalText;
  baseDelta:DecimalText; quoteDelta:DecimalText;
  minDelta:DecimalText; maxDelta:DecimalText;
  executionRecords:number; // granularity remains in SourceDomain
}
interface ProjectionIdentity {
  formation: ProductId; kind:'profile'|'size'|'session-vwap'; version:number;
  parameters: unknown; // validated row grid, exact bands, session/source semantics
}
interface Coverage {
  requested: {from:number; to:number};
  available: {from:number; to:number}[];
  gaps: {from:number; to:number; reason:string}[];
  sourceCursor:ExecutionId; sourceThroughMs:number;
  prefix: {ordinal:'known'|'unknown'; cvd:'known'|'unknown'; session:'complete'|'partial'|'unknown'};
  precision:'exact'|'estimated'; state:'ready'|'partial'|'building'|'unavailable';
}
interface ProductSnapshot<T> {
  product:ProductId; incarnation:string; revision:number;
  sourceCut:string; coverage:Coverage;
  rows:readonly T[]; next?:{segment:string; offset:number};
}
interface ProductDelta<T> {
  product:ProductId; incarnation:string;
  fromRevision:number; toRevision:number;
  sourceAfter:ExecutionId; sourceThrough:ExecutionId;
  upserts:readonly T[]; removedIds:readonly string[];
}
interface Demand {
  consumer:string; principal:string; generation:number;
  product:ProductId; window:{from:number;to:number};
  priority:'live'|'visible'|'prefetch'|'build';
  limits:{encodedBytes:number;decodedBytes:number;rows:number;deadlineMs:number};
}
```

A response must expose selected resolution, model/source identity and explicit partial coverage. One boolean `ready` cannot mean first candle, live freshness, viewport history and all indicators are complete. Errors have typed reasons: unsupported source, missing prefix, retained range unavailable, building, capacity, rate limit, corrupt product and transient transport. Retrying a hard coverage refusal cannot silently create a new anchor.

### Formation checkpoint and segment schema

```text
formation/<product>/manifest:
  formatVersion, identity, incarnation, revision, sourceCut,
  committedCursor, checkpointHash,
  closedSegments[{hash, bytes, decodedBytes, firstExecution,lastExecution,
                  firstOrdinal?,lastOrdinal?, fromMs,toMs,count}],
  explicitGaps, prefixAvailability

checkpoint:
  formationIdentity, sourceCursor, direction, nextOriginOrdinal,
  currentCandle, exactSourceTotalsWhereKnown, boundedDedup,
  validationVersion

projection/<projectionProduct>/manifest:
  formationProduct, formationRevisionRange, sourceCut,
  parameters, segmentRefs, coverage, sufficientInputVersion
```

Closed formation boundaries are stable and exclude row geometry. Profile cells are keyed by candle ID and native-tick-compatible base bin; exact coarser bins sum base/quote buy/sell/count fields. Store per-candle execution first/last IDs so an optional projection can replay only its members without recomputing boundaries. For time bars, membership additionally follows the explicit bucket interval. Preserve exact delta extrema and UTC-clipped sufficient summaries where the existing semantics require ordered input; they cannot always be reconstructed from a final total.

Use existing exact Decimal text as authority initially. A later packed format may dictionary-code IDs/decimal scales and use checked integer coefficients, with overflow refusal and parity tests. It must not substitute Float32 or rounded row labels for authoritative prices. Float64/relative GPU geometry is a view representation only. Segment packing should be bounded by decoded bytes (initial design ceiling 4 MiB per read unit) and rows/time, not by an arbitrary one-object-per-minute rule. Choose actual compression/pack size from G02/G09 measurements, retaining the 4 MiB serving bound unless explicitly revised by evidence.

## Live-first behavior and handoff

The selected initial authority remains **durably committed source input**. A socket removes polling delay but cannot guarantee <100 ms if the collector commits every 250 ms. G06 instruments commit delay and qualifies a bounded smaller batch cadence (initial experimental candidate 25 ms, still byte/record capped) without changing the durability contract. If durable source latency cannot meet the budget safely, report the failed budget and keep the truthful measured behavior. A speculative precommit chart would be a separate future product decision, not an implicit shortcut in this plan.

For a subscription:

1. Register live delivery immediately and pin a published formation snapshot at source cursor `C`/revision `R`.
2. Buffer only bounded deltas after `C` while delivering the current visible tail. If the buffer overflows, require a fresh snapshot; never drop a trade and retain a complete flag.
3. Apply snapshot only for the requested product/incarnation/generation; then apply contiguous deltas with matching `fromRevision`. ACK after the worker has accepted them.
4. Fetch older visible segments independently. Historical closed rows may add/repair matching IDs, but cannot replace a newer revision or forming candle beyond their pinned cursor.
5. On reconnect, resume from acknowledged revision if retained; otherwise deliver a new snapshot with explicit coverage/reset reason. On source epoch or algorithm change, create a new domain and migrate view anchors only through a verified mapping.
6. Certified/canonical origins join only with the existing proof-equivalent boundary/offset relation. Until then, maintain distinct ranges and visible gaps; preserve suspended forming IDs.

Anonymous default products should be continuously maintained canonical common presets. If a requested TRev product is not provisioned, show a bounded preparation/unavailable state. An explicitly selected session-only mode may start at a deterministic acknowledged source cursor and expose its anchor, but it is not an automatic connectivity/history fallback. Saved session drawings stay in that domain.

## Scheduling, sharing and cancellation

Use one global browser history budget with per-family sublimits. Keep a reserved live lane that does not consume historical HTTP admission. Deduplicate by immutable segment/product identity; overlap is split into shared segment reads, not merely exact URL matching. Each consumer holds a lease; cancelling one removes only that lease, and cancelling the last aborts the pending network/decode work. Persistent common producer ownership is independent of transient consumers. Rare on-demand jobs stop after a bounded idle grace and persist a resumable checkpoint; they do not run forever because an HTTP client disconnected.

On the server, admission estimates cost before creating work: existing immutable read, cold object read, projection build or formation build. Use weighted fair queues by principal and source/product, with caps on distinct unprepared products, queued bytes and work time. Keep collectors outside history load. A rejected request returns retryability/backoff metadata without first enqueuing the expensive job. Add jitter to retries; one shared preparation promise per product prevents cache stampedes. No source mutation or cache warming occurs from a health/capability request.

## Retention and deployment migration

The migration is additive: versioned new product namespace, dual read adapters, bounded shadow comparison against current reducer/financial validators, then one market/preset at a time. Existing v4/v5/v6 remain readable until persisted workspaces and retained history have a supported adapter. Do not reinterpret old IDs or purge old derivatives during validation. Rollback selects the old serving route and retains new files as unreferenced diagnostic data; it must not require rolling source history backward.

Separate retention contracts:

- canonical input: current source TTL/qualified archive policy, unchanged until separately approved;
- common formation: durable retention independent of one browser's idle time;
- optional projections: cost-aware LRU/TTL within reconstructability constraints;
- current tails: bounded memory and small restart checkpoints;
- archives/backups: immutable packed products with verified manifest/restore evidence;
- failed/corrupt products: quarantine metadata, preserve bytes and emit a recoverability reason.

The implementation remains compatible with shared settings, timeframe eligibility, manual visibility and hidden producers. Style-only changes do not alter product identity. Collection templates retain exact dependency/script pins and exclude drawings, trading state, caches and layout per the existing contract.

## Product and public-access boundary

Free anonymous live charts use approved live products and bounded recent bootstrap. Owner history may request approved asynchronous builds with explicit progress. Later paid history checks a permission/range/product policy before reading cold storage or scheduling work. This review specifies the enforcement interface, not payments or authentication implementation. An identity supplied by a browser is not trusted entitlement. Public endpoints must not expose raw SQL, arbitrary archive keys, unrestricted preset generation or operational commands.

This design preserves the project's specialist financial engines while removing repeated formation and clarifying who owns live progress, historical preparation and resource use. Renderer replacement remains conditional on later evidence that the retained Canvas2D paths cannot meet the agreed interaction budget after unnecessary work is removed.
