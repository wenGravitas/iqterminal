# G06 — Deliver derived live updates independently from history

## Objective and prerequisites

Remove TRev's 500 ms polling/history dependency and provide a cursor/revision-scoped live stream from the existing durable source boundary. Address F02/F03. Require G03 admission/leases and G05 maintained products, with G01 compatible contracts and G02 traces. Do not change source authority to uncommitted speculative trades.

The model reading this goal is responsible for implementing it. Read current AGENTS; use dedicated feature branches from `dev`, no worktrees and preserved unrelated work. Deployment, intake cadence experiments, network faults and restarts require explicit authorization. Trading remains excluded.

Repository roots: FE `/home/daz/workarea/iqterminal`; BE `/home/daz/workarea/iqterminal-server`. Source paths below are relative to the named repository.

## Source files and transport

BE `src/server.ts` (`commit`, `broadcast`, stream ACK/backpressure), `execution-store.ts`, `aggregation-jobs.ts`, `footprint-materializer.ts`, `history-gateway.ts`, G05 product owner/reader. FE `src/feed/execution-aggregation-service.ts` (`read`, `apply`, subscription/disposal), `execution-footprints.ts`, `execution-sizes.ts`, `execution-vwap.ts`, `execution-ranges.ts`, `client.ts`, `worker.ts`.

Add a negotiated derived-stream capability and proposed BE `src/products/live-stream.ts` / FE `src/feed/product-stream.ts`. Reuse the existing private current transport where practical; multiplex product subscriptions over one connection. Messages: subscribe(product, acknowledged incarnation/revision/cursor), snapshot, contiguous delta, coverage/reset, ACK and unsubscribe. Include product/incarnation/source cut, from/to revision and source cursor. Do not overload old wire fields.

Minimum new wire payloads:

```ts
interface StreamPin {product:string;incarnation:string;sourceCut:string}
interface StreamCoverage {
  available:{from:number;to:number}[];gaps:{from:number;to:number;reason:string}[];
  sourceThroughMs:number;prefix:{ordinal:'known'|'unknown';cvd:'known'|'unknown';session:'complete'|'partial'|'unknown'};
  state:'ready'|'partial'|'building'|'unavailable';
}
interface StreamSnapshot<T> extends StreamPin {
  type:'snapshot';revision:number;sourceCursor:string;rows:readonly T[];coverage:StreamCoverage;
}
interface StreamDelta<T> extends StreamPin {
  type:'delta';fromRevision:number;toRevision:number;sourceAfter:string;sourceThrough:string;
  upserts:readonly T[];removedIds:readonly string[];coverage?:StreamCoverage;
}
interface StreamAck extends StreamPin {type:'ack';revision:number;sourceCursor:string}
```

Subscribe/unsubscribe use product and consumer generation; a resume includes the last accepted incarnation/revision/cursor. Reset/coverage messages carry the same pin and a typed reason. `rows`/`upserts` use the independently validated financial product schema, not arbitrary objects. Worker validation checks product/source identity, exact quantities, stable IDs, byte/row bounds and a contiguous revision/cursor chain before ACK. Historical envelopes also carry manifest hash/revision, requested/available ranges and pagination. Incarnation change invalidates resume continuity; it cannot silently reinterpret older IDs.

## Exact handoff algorithm

1. At subscription, register a bounded delta buffer and pin a published snapshot at cursor C/revision R. Send the current visible tail first, with actual coverage/freshness.
2. After snapshot acceptance, deliver only contiguous deltas after C/R. Validate epoch/product/incarnation and revision chain; duplicate ACK/replay is idempotent. Overflow or unavailable resume causes an explicit fresh snapshot, never dropped trades with a complete flag.
3. History uses its own cancellable lane. Merge closed historical IDs only if their pinned revision is not older than retained state; never overwrite a newer forming candle. Per-consumer generation rejects stale viewport results.
4. ACK after worker acceptance; bound one in-flight plus coalesced pending state or a documented small byte queue. Slow consumers receive resnapshot/close reason and cannot block producer or other clients.
5. Reconnect resumes retained deltas when possible, else snapshot. Source epoch/algorithm change creates a new domain. Certified/canonical joins require existing proof-equivalent relation; unjoined origins retain gaps and suspended forming IDs.
6. Keep current HTTP v4/v5/v6 as backward-compatible fallback only when negotiated; no fixture fallback and no silent domain/anchor replacement.

## Collector cadence and latency

Current collector sleeps 250 ms after durable work; `ExecutionStore.persist` waits for database persistence. Socket delivery alone cannot meet <100 ms. Instrument receipt→durable→producer→visible. An explicitly approved isolated experiment may test a configurable 25 ms maximum batch delay while retaining record/byte caps and the same durable acknowledgment. Accept only if collector reliability, SQL pressure and storage writes remain within measured budgets. If it cannot meet the target, record the failed budget; do not weaken durability or introduce speculative totals in this goal.

## Validation and invariants

Unit/property: snapshot/delta overlap, duplicate and conflicting execution IDs, missing revision, source regression, reconnect, ACK timeout, overflow, cancellation, stale history, certified origin promotion and identity conflict. Exact whole-execution candle/footprint totals must match G04 oracle. No historical failure pauses live; no source gaps disappear.

Integration: slow/failed archive while live advances; two clients with different speeds; one disconnects without affecting the other; producer restart/resume; history page spanning current candle; new projection subscription shares formation. Run focused FE/BE transport/aggregation suites, contract check, typechecks/builds.

Browser: genuine source first-current, live execution advance, earlier-page navigation, workspace reload, offline/reconnect and settings changes. Independent bounded execution reconciliation proves no loss/duplication. Approved staging trials keep source/collector identity fixed and record all revisions/caps.

Benchmark: p95 subscription-to-usable <1 s for maintained products; report local normalized receipt-to-presented frame against <100 ms separately from exchange-to-visible clock/network uncertainty. Show live latency while historical reads are deliberately delayed. No FPS claim from submission timing.

Rollback: disable new capability and drain stream consumers to compatible HTTP path with explicit status; preserve products and source cursor. Revert cadence configuration independently of transport rollout.

**Done:** exact handoff/reconnect parity, independent live/history progress, bounded slow-consumer behavior and measured latency with limitations. A missed sub100 ms gate remains open even if functionality passes.
