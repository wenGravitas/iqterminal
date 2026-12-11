# G11 — Measure platform, lifecycle and concurrent-user acceptance

## Objective and prerequisites

Qualify the exact enabled charting surface against reproducible correctness, latency, memory and recovery gates. Address F13's incomplete evidence and verify every resource assumption from F02–F16. Require G06 live delivery, G07 adapters, G08 frontend changes, G09 storage/recovery and G10 capability matrix. A narrower live-only candidate may exclude historical cells explicitly, but must satisfy every applicable gate; it cannot inherit untested historical acceptance.

The model reading this goal is responsible for implementing it. Read current AGENTS and use dedicated feature branches from current `dev` in `/home/daz/workarea/iqterminal` and `/home/daz/workarea/iqterminal-server`; preserve unrelated changes and use no development worktrees. No implementation redesign or threshold relaxation to make this qualification green. Stage/load/cache/fault actions require explicit bounded approval after the harness and run plan are reviewable. Never aim uncontrolled load at shared staging or production; no trading tests/orders are in scope. Fixtures/captured replay and genuine live evidence remain separate.

## Harness entry points and receipt contract

FE `scripts/benchmark-traces.mjs` (`finishResponseTraces`, `loadingObservationComplete`, `nativeClosedCoverage`), `scripts/staging-aggregation-cache-preflight.mjs`, `scripts/verify-staging-trev-reconciliation.mjs`, `scripts/pi-history-bench.mjs`, `scripts/summarize-history-benchmark.mjs`, existing `tests/browser` and history/aggregation browser tests. Inspect each script's request/mutation behavior before reuse. Use G02 stage IDs and G03 budget/queue diagnostics, G06 ACK/cursor traces and G09 restore proofs. BE shared-contract check remains `node ops/sync-aggregation-contract.mjs --check` from the backend root.

Add proposed `scripts/charting-acceptance.mjs`, a validated run-plan/receipt schema and a summary generator. No harness endpoint may reset source state or silently manufacture a cold cache.

```ts
interface AcceptanceCell {
  id:string; frontendSha:string; backendSha:string; imageDigests:string[];
  contractHash:string; capabilityReceipt:string; sourceCut:string; product:string;
  venue:string; instrument:string; granularity:string; spec:unknown; settings:unknown;
  requested:{from:number;to:number}; admitted:{from:number;to:number;resolution:string};
  platform:{cpu:string;gpu:string;ramBytes:number;os:string;browser:string;display:string;dpr:number};
  cache:'resident'|'reopened-client'|'empty-client-prepared-server'|'absent-derivative'|'expired-source'|'corrected-generation';
  load:{charts:number;users:number;distinctProducts:number;route:string};
  evidence:'fixture'|'captured-replay'|'genuine-source';
  outcome:'pass'|'fail'|'blocked'|'unsupported'|'not-run';
  samples:number; metrics:Record<string,{p50?:number;p95?:number;p99?:number;max:number}>;
  failures:string[]; rawArtifacts:string[];
}
```

Also record source epoch/order/units, actual browser asset revision, runtime limits, proxy route, cache preflight before any chart read, harness commit, background workload, measurement clock and uncertainty. Immutable run artifacts retain failed attempts and retries. `unsupported` is valid only when G10 says so; an enabled path that fails is `fail`, not skipped.

## Required matrix and execution order

1. **Functional coverage:** Binance BTCUSDT spot/perpetual; Bybit supported native/flow paths; Hyperliquid/Lighter native/live routes and only independently qualified execution history. Native 1m/5m/1h, aligned custom 7m/calendar month, execution seconds, TRev 12–8, 32–19, 250–150, 400–250 and one admitted absolute-price custom spec. Include Candles, Footprint fine/compatible-coarse, Totals, size, VWAP, OI/CVD/positioning, TPO, walls/book heatmap and both liquidation models separately/together where supported.
2. **State coverage:** current, genuinely earlier IDs, short/24h/7d overview and longer history only when retained; all six cache classes above. Exercise preset/market/timeframe switch, source correction/epoch change, workspace return/reload, hidden tab, close/reopen, reconnect, producer restart and cache restore. Include slow current consumer plus delayed history.
3. **Platform runs:** foreground Raspberry Pi 5 8 GB, ThinkPad X280 16 GB and an available modern desktop, each at its actual display/DPR/browser. Verify checkout and served asset SHA before timing. Do not substitute headless desktop for Pi acceptance. If a platform is unavailable, mark its cells blocked and do not claim its budget.
4. **Cost and load:** 1/4/8 charts; staged 1→10→50→100→500 users, identical versus disjoint products, cold stampede, slow consumer, quiet and genuinely observed volatile intervals. Advance only after the prior tier meets correctness and resource stop rules. Recorded volatile replay can stress capacity in isolation but is labeled captured replay, not live connectivity.
5. Avoid a blind Cartesian product: run capability correctness for every enabled venue/aggregation cell, full timing on representative expensive paths per platform, then pairwise interactions and explicit worst cases (eight charts, simultaneous map models, 400–250 TRev, fine Footprint plus live/history contention). Publish every omitted cell and rationale.

## Cold-state and correctness procedure

Pin a retained source interval and verify it nonmaterializingly. Use an isolated browser profile for empty-client tests. An absent derivative must be genuinely absent or in an approved disposable namespace; never delete the last reconstructable history. Record object/product presence before a chart request. Repeated warmed trials cannot count as cold observations.

Start timers at the accepted user action. End first-visible only after requested valid IDs are actually painted; mark first-current, first-history, viewport-complete and each indicator-ready separately. Verify coverage, admitted resolution and missing ranges. Earlier-page success requires new earlier keys. A partial stale suffix or HTTP 200 is not complete/current success.

Independently reconcile bounded canonical executions and exact OHLC/totals, whole-execution membership, profile cells, delta extrema, CVD increments, source gaps and UTC session moments. Preserve source granularity and model assurance. Test snapshot/delta overlap, stale page suppression, ACK overflow/reconnect, hidden producers, partial sessions and no fixture fallback. Cache hits must validate the same source/model revision.

## Fixed proposed budgets

| Operation | p95 qualification target |
|---|---:|
| Maintained live subscription to usable current chart | <1 s |
| Warm first visible / maintained preset switch / workspace data after layout | <500 ms |
| Empty client, prepared server, standard first useful viewport | <2 s |
| Warm complete viewport / genuinely earlier warm page | <1 s |
| Empty client, prepared server, complete admitted viewport | <3 s |
| Local normalized execution receipt to presented update | <100 ms, qualified separately from exchange/network clocks |
| Loaded pan/zoom/crosshair input to presented response | <50 ms; no sustained >50 ms long tasks; zero history reads for resident navigation |

Absent derivatives are asynchronous builds with measured progress/completion, not members of prepared-server cold targets. Disclosed coarser resolution may preserve a requested overview; silently shortening it cannot pass. Use at least 100 independent repetitions for p95; p99 requires at least 500, preferably 1,000. A 20-frame trace or five-run maximum is not a qualified percentile. Collect compositor/presentation evidence where available and report RAF intervals separately. No 60fps label from draw submission.

Record encoded/decoded bytes, SQL rows/bytes and amplification, object calls, CPU, RSS/heap/native memory, queue age, retry/cancellation, source/producer lag, GC, long tasks and input latency. Resident memory must plateau after repeated lifecycle cycles. Live must advance during delayed history. Identical user demands must share formation/segment work; network fanout still scales with users.

Before each staged load tier define numerical stop caps from current runtime budgets: collector lag, free-disk reserve, active/queued bytes, RSS, SQL backlog and error rate. Stop immediately on a financial mismatch, silent gap/stale overwrite, reserve violation, sustained growth or retry amplification. Preserve evidence and release only harness-owned clients/leases; do not restart shared services to hide a failure.

## Validation, result handling and rollback

Unit-test the harness's cache classification, timer boundaries, sample aggregation, failure retention, cancellation and resource stop logic. Integration-test one deterministic pass and intentional failure. Run relevant application suites, shared-contract check, FE/BE typechecks/builds and browser baseline. Reproduce/classify known baseline failures; never silently waive them or attribute them to this change without evidence.

Approved staging is mandatory for final genuine-source/load/recovery receipts. Keep platform runs coordinated so one machine's hidden load does not contaminate another's baseline. Investigate failed gates with trace evidence and open a bounded follow-up; rerun only affected cells after fixes plus necessary regression coverage. Do not rewrite a target as achieved because it was difficult.

Rollback stops harness-owned load, returns approved temporary flags/namespaces to their prior state and selects the prior compatible candidate if an operational test requires it. No source/cache deletion. **Done:** machine-readable and readable acceptance matrix with independent correctness proof, statistically qualified timings, measured resource/capacity limits, recovery evidence and explicit go/no-go by feature/source/platform/load. Any blocked/not-run/failed required cell remains a release restriction for G12.
