# Production readiness

## Decision

**No-go for claiming the full current charting surface production-ready.** A narrow anonymous live launch is a reasonable target after G01–G06/G08 and the relevant G11/G12 gates qualify its exact enabled products. Owner and paid history require additional storage, coverage and admission qualification. This review did not deploy or approve a release.

| Product stage | Required boundary | Current assessment |
|---|---|---|
| Anonymous free live charting | Qualified native/live or maintained execution products; bounded recent bootstrap; no arbitrary historical rebuild | Possible incremental release, not yet accepted across the requested matrix |
| Owner historical charting | Explicit source/model/coverage, durable products, bounded asynchronous jobs, recoverable storage | Existing specialist paths are useful but heterogeneous; large TRev cold/restart and broader history gates remain |
| Paid historical access | Same correctness/recovery plus enforceable product/range entitlement and measured capacity/cost | Not ready to promise a retention/service level; payments implementation is outside scope |
| Trading | Separate signing, venue and production authorization | Remains gated and outside this review |

## Release blockers and qualification gaps

1. **Compatible source pair:** latest FE and local BE fail the read-only shared-contract check at `certified-wire.ts`. Staging workers implement a different newer certified VWAP contract. Resolve and pin the source pair; do not infer compatibility from successful health probes.
2. **Live isolation:** current TRev polling/history coupling and collector cadence conflict with the latency target. Qualify a derived push path at the existing durable boundary, with independent historical reads and explicit replay/reconnect behavior.
3. **Cold/common products:** first-ever large TRev and uncommon profile preparation remain different from prepared cold reads. Public defaults must not expose unbounded raw reconstruction or global cache churn.
4. **Coverage/source truth:** Binance BTC spot/perpetual TRev evidence does not qualify Hyperliquid/Lighter. OI clocks, inferred positioning, actual liquidations and modeled heatmaps need distinct assurance labels. R2's recorded history/live gap remains a gap.
5. **Durability:** persisted derivatives are bounded caches; source expiry can remove reconstruction options. Restart/corruption/disk-full/restore and backup qualification must precede historical service promises.
6. **Performance:** current Pi receipts miss several cold budgets; X280/desktop and realistic concurrent-user tiers are not newly measured. Existing 20-frame samples do not establish 60fps.
7. **Operational reproducibility:** staging has mixed revisions, standalone materializers, compatibility paths and several web releases. Produce a complete immutable manifest and rollback plan for the enabled charting routes.
8. **Regression baseline:** current HANDOVER records full-suite and legacy browser failures. Reproduce/classify them against the exact baseline; do not silently call the suite green or use old passes to waive new failures.

## Failure and recovery contract

| Failure | Required user/system behavior | Qualification |
|---|---|---|
| Exchange disconnect / duplicate / out-of-order input | Mark stale/reconnecting, repair by authoritative cursor, retain explicit gap if recovery impossible; no fixture fallback | Real-source bounded reconnect plus deterministic adversarial ordering |
| Database unavailable / uncertain insert | Do not advance accepted durable cursor on uncertain outcome; reconcile exact rows before continuation, no blind resubmission | Existing commit boundary regression tests and isolated failure injection |
| Slow historical query / object store | Live lane continues; cancel stale consumer work; typed retry/backoff and bounded queues | Slow-source/cancel/overload integration and live lag measurement |
| Corrupt derivative/checkpoint | Quarantine affected product, preserve bytes, serve unaffected products when independently safe; never invent a prefix | Corrupt object/hash/semantic state tests and recoverability matrix |
| Disk full / quota | Stop new derived work before reserve exhausted; preserve committed manifests and collector priority; visible reason | Isolated small filesystem/namespace tests, no shared-host disk filling |
| Materializer restart | Reopen last committed generation, validate pins, replay only uncommitted tail, preserve IDs and totals | Deterministic crash points plus bounded genuine-source restart receipt |
| Slow browser / background tab | ACK/backpressure coalesces bounded state or forces explicit resnapshot; no infinite queue | Throttled foreground/background lifecycle tests |
| Stale workspace/config/template | Preserve saved intent, reject unsupported combination with reason, do not attach old event IDs to a new domain | Reload/migration/unsupported-instance tests |
| Deployment rollback | Select prior compatible serving release; preserve both product namespaces and source history | Immutable staging rollback, then separately approved canary procedure |

The current single host/ClickHouse/collector and specialist producer owners are single points of service availability. Replication is not automatically required for a first owner/free-live release, but the service must state and test recovery expectations. No RPO/RTO is established by this review. Proposed initial qualification records actual detection time, accepted-data loss (target zero for acknowledged durable input), restore time and chart resumption; the owner chooses a service promise only after those measurements.

## Public resource and entitlement boundary

Keep operational routes, SQL, object keys, rebuild controls and internal health details private. Anonymous clients may select approved live products with bounded current bootstrap and per-principal connection/byte limits. A request for an arbitrary interval/preset, fine geometry, large range or uncommon projection must pass a cost policy before allocation. Existing schema validation and four-slot admission are not a substitute for this policy.

The history policy interface returns permitted source/product/range, maximum bytes/work and whether an asynchronous build is allowed. Owner history can have a broader policy than anonymous live. Paid-history authorization later uses the same enforcement boundary; this review does not implement billing, identity or payments. Never trust a client-supplied “paid” or “owner” flag.

Track admission/rejection, per-product producer lag, source freshness, gaps, failed/quarantined products, encoded/decoded/cache/native bytes, DB read amplification, object calls, commit/fsync time, queue age, retry storms, cold builds and unexpected history requests after display changes. Health should distinguish process alive, source fresh, product ready, partial coverage and degraded capacity.

## Verification performed in this review

- Read current AGENTS/HANDOVER, historical performance/aggregation/storage receipts and actual source in both shared `dev` branches. Initial frontend source was rechecked against the newer pulled revision; latest OI/CVD/positioning and liquidation-model changes are included.
- Verified source/reference drift and current Docker image/health revision metadata through bounded read-only SSH. Inspected hardware, memory/filesystem, limits and active ClickHouse parts metadata. The first metadata SQL quoting attempt failed harmlessly; the corrected query succeeded.
- Ran the existing read-only `node ops/sync-aggregation-contract.mjs --check`: **failed**, `Aggregation contract differs: certified-wire.ts`. No sync/write mode was run.
- No application unit/integration/browser tests were rerun, because no application code changed and this was an architectural review. Existing test receipts are historical evidence only.
- No browser acceptance, market-history endpoint, materialization, benchmark, service restart, fault injection, archive write, data deletion, configuration change, commit or push was performed. The parent performed only the separately user-authorized checkout/pull before review completion.

## What remains unknown

Current per-stage latency and p95/p99; accepted execution volume over representative complete days; durable source commit latency under volatile load; exact archive/object/backup occupancy and restore qualification; aggregate eight-chart memory/native allocations; real capacity at 10/50/100/500 users; current immutable browser route acceptance; and venue-specific ordered-history guarantees beyond implemented sources. Each has a named procedure in G02/G09/G10/G11, rather than a fabricated estimate presented as measurement.

The architecture can be improved without discarding the existing terminal or its financial checks. Completion means the selected enabled products pass their correctness, resource, lifecycle and performance gates on a reproducible release—not that every report file has been written or every endpoint returns HTTP 200.
