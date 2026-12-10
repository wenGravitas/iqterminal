# Current architecture

Use the pinned revisions and evidence definitions in [README](README.md). This chapter describes implemented paths; it does not imply all optional paths are enabled in staging or accepted for production.

## End-to-end ownership

```mermaid
flowchart TB
  V[Public exchange WS / REST] --> A[Browser worker native adapters]
  V --> C[Backend collectors and reconciliation]
  C --> J[Execution journal / source checkpoint]
  C --> DB[ClickHouse raw executions / depth / OI / events]
  J --> M[Footprint + aggregation materializer]
  DB --> M
  DB --> H[Depth history / walls / positioning / CVD services]
  DB --> X[Explicit archive export and publication]
  X --> O[Immutable objects + manifests + catalogue]
  O --> R[Qualified archive readers / object cache]
  M --> D[Derived checkpoints / segments / range catalogues]
  H --> D
  D --> G[History gateway and admission]
  R --> G
  C --> L[Current stream / native candles / health]
  G --> W[Browser feed worker and family caches]
  L --> W
  A --> W
  W --> P[Main-thread panel and indicator models]
  P --> S[One dirty-visible-chart RAF scheduler]
  S --> K[OpenAlgo Canvas2D + custom primitives]
  K --> GL[Shared detached WebGL2 wall accelerator]
  P <--> WS[Workspace settings / drawings / IndexedDB caches]
```

This is not one homogeneous feed pipeline. Native exchange candles can come through browser public adapters or staging native routes; execution-derived TRev is a backend product; historical walls have a prepared-reader/lease protocol; liquidation models use their own temporal inputs and immutable tiles. Those differences are often correct. Their duplicated demand, admission and cache policies are the integration problem.

### Public and durable source layers

The browser owns public exchange connections in one dedicated feed worker (`FE src/feed/client.ts:121–126`, `worker.ts:93–143`). `MarketService` shares canonical series and connection keys within the browser application and releases them on final unsubscribe (`service.ts:9–59`). This does not share sockets between browser tabs or users. Explicit fixture selection is gated by development/diagnostics and `fixture=1` (`startup.ts:7–8`); it is not a connectivity fallback.

Backend Binance collectors reconcile a durable aggregate-trade ID cursor with REST and WebSocket input. Normalization keeps decimal text and computes exact product text separately from display numbers (`BE src/core.ts:4–15`); coverage records retention, durable horizon and missing ranges (`core.ts:21–28`). The collector uses a bounded recovery plan, fails on timestamp regressions, and records gaps rather than assuming continuity (`core.ts:42–61`, `server.ts:150–194`). Binance aggregate-trade records are not individual matched trades; preserving `granularity` is essential for count-based future aggregations.

The execution store, commit journal and source cuts separate received input from durable accepted publication (`BE src/execution-store.ts`, `execution-commit-journal.ts`, `execution-source-cut.ts`). The current streaming path reads a durable cursor, sends bounded pages and requires acknowledgments; slow clients close instead of accumulating unlimited buffers (`server.ts:212–224`). A 250 ms collector loop remains part of the live latency budget (`server.ts:174–190`).

Books have snapshot/delta reconciliation, epochs and recorded coverage. `depth_records` is compressed JSON payload storage ordered by `(epoch,cursor,kind)` (`BE ops/depth-schema.sql:1–9`). Whole expired epochs are retired rather than isolated snapshots/deltas (`src/depth-retention.ts:3–5`); ordinary code advertises roughly 24–47 hours depending on epoch rotation. A retained book cannot be described as full exchange depth: partial outer regions, source feed and excluded liquidity remain meaningful.

OI, inferred positioning and actual reported liquidations are separate authorities. OI distinguishes source time and observation time; inferred longs/shorts carry method and quality; liquidation maps are models, not observed liquidation events. The [family matrix](04-history-and-storage-review.md) details each.

### Durable storage and publication

Raw Binance executions use `ReplacingMergeTree(receivedAtMs)`, daily event-time partitions, `(timeMs,id)` ordering and seven-day TTL (`BE ops/schema.sql:1–10`). Exact ID replay on that time-oriented store uses an additional minmax `execution_id` index (`ops/migrations/010-execution-id-index.sql:1–3`). Reads force canonical `FINAL` semantics and bounded memory/result limits (`src/history-footprints.ts:28–46`). This prevents a cursor from skipping duplicate revisions, but creates an impedance mismatch between physical time ordering and replay by execution ID. The index bounds it; it is not a sequential append log.

Prepared book tiles and footprint rows have feed/version/geometry/time identities and revisions. Source corrections use explicit publication fencing and revision reconciliation. Immutable payloads precede manifest publication; unreferenced objects do not confer authority. The archive layer adds dataset/source identity, content hashes, catalogue/checkpoint/backup evidence and qualified snapshot selection (`BE src/storage/datasets.ts:4–12,47,65–96`, `object-store.ts:7–24`, `oi-history-runtime.ts:21–60`). Importantly, default storage retention configuration is a plan and does not change collector TTLs; archive reading is disabled until explicitly configured (`storage/config.ts:5,45–51`).

TRev is currently a local derived cache under the footprint materializer root. Canonical job envelopes, closed-candle segments, certified proofs/checkpoints and range catalogues are filesystem objects. Atomic writes flush the file and containing directory (`BE src/history-state.ts:2`). A job is disposable after one day or capacity eviction; segments and range objects are removed with it (`aggregation-jobs.ts:43–49,171–179`). This is restart-aware caching, not a long-term historical service contract.

### Backend query, materialization and admission

The history gateway proxies or serves the relevant specialist service. Four managed serving slots reserve one for listed current routes; historical work can use three (`BE src/gateway-admission.ts:1–16`, `history-gateway.ts:46–59`). Aggregation is not in the current-path whitelist, so its live polling competes as history. The collector has another four-slot admission with one expensive heatmap at a time (`query-admission.ts:1–9`). Shared SQL admission allows two upstream HTTP operations, at most one non-current, with bounded queue/fairness (`sql-admission.ts:1–34`). These are transport slots, not proof that disconnected SQL work has stopped; drain/fencing requires the separate guard contract (`sql-history-guard.ts:1–5`).

Archive OI, native klines and recorded minute candle/CVD reads share a `PublicationHistoryRuntime` with one active request, 4 MiB/s and a 6.5 s request deadline (`BE src/storage/oi-history-runtime.ts:15–24,81–120`). Object bytes can be shared by hash, but decoding and request admission still need their own budgets. `SnapshotObjectCache` coalesces immutable objects, verifies hash/length and separates disk and decoded-row caches (`storage/snapshot-object-cache.ts:23–70`).

Ordinary footprint and TRev work run in sequence inside the same loop: `jobs.tick()`, then `aggregations.tick()`, then 25 ms delay (`BE src/footprint-materializer.ts:56–60`). Aggregation commands themselves share one promise tail, including request projection, cache open/migration, replay and publication (`aggregation-jobs.ts:54–64`). The state machine bounds work and avoids races, but a slow historical/storage operation can delay other requests. There is no per-user fairness in that owner.

### Browser transport, sharing and lifecycle

The generic history scheduler defaults to two tasks, deduplicates equal keys, fairly alternates layers at equal priority, and cancels underlying work only when the last consumer leaves (`FE src/feed/history-scheduler.ts:9–24`). It is not a global resource governor: prepared liquidation maps create separate three-task schedulers and separate caches for each model (`liquidation-map/tile-client.ts:22–25`, `feed/liquidation-map-router.ts:14–17`).

Native candle history repairs merge into incumbent revisions rather than overwrite newer live updates. Ordinary candles retain at most 5,000 rows and use a 50 ms bounded live flush (`FE src/feed/reconcile.ts:2–7,23–54`, `service.ts:65–105`). Several heavier families use one in-flight batch plus ACK/coalescing, acknowledged after main-thread callbacks (`client.ts:189–200`). This protects queues but does not prove callbacks are short.

Execution aggregation groups are keyed by detail as well as series: candles, footprint geometry, Trade Size boundaries and VWAP become separate client groups (`FE src/feed/execution-aggregation-service.ts:67–83`). A group has one `busy` read and alternates live/historical demand. A historical read can occupy it for up to 60 seconds; normal subsequent polling waits 500 ms (`:165–227`). Server siblings sometimes reuse their derivative, but client requests, validation and transport are still separate. Identical users can hit the same backend job; nonidentical geometry/classification can create another job. Identical requests in different browser tabs do not share the browser cache or worker.

Workspace and chart settings preserve saved instances and manual visibility. Data demand is distinct from visible views, retaining hidden producers needed by composition/alerts. Disposal aborts listeners, observers, subscriptions and worker ownership (`FE src/panel.ts`, `chart/openalgo.ts:1664–1670`, `main.ts:403–424`, `feed/client.ts:361`). Existing code is extensive here; production acceptance still needs repeated workspace-switch and teardown measurements. Persistent cache byte limits are serialized-storage budgets, not aggregate heap/native-memory ceilings.

### Rendering and indicator work

The normal chart uses OpenAlgo **Canvas2D**, selected at `FE src/chart/openalgo.ts:258–275`. Custom footprint, heatmap, drawing and indicator primitives sit around it. Order Walls optionally uses one detached shared WebGL2 accelerator composited into Canvas (`chart/wall-gpu-resources.ts:86–99`). Eight chart slots (`layout.ts:7`) are an application admission policy, not a measurement of eight allocated GPU contexts. Preserve the eight-context ceiling and measure actual contexts if future renderers allocate more.

The one dirty-visible-chart scheduler has an 8 ms soft budget, checked after each synchronous draw (`FE src/chart/scheduler.ts:3–5,69–80`). It avoids drawing hidden clean charts but cannot interrupt one expensive draw. Full-array work remains in bounded places: retention rollover, snapshot sorting, VWAP unchanged-prefix comparison, fixed-profile signature generation and some event-CVD/net-positioning projections. Exact affected paths and fixes are in F10/F11.

Time/candle calculations and execution calculations are not interchangeable. Native Daily VWAP is a candle-volume weighted price-source calculation, while execution TRev VWAP uses exact UTC-clipped summaries. Fixed-range VP is explicitly a candle-volume estimate. TPO uses minute/session input rather than host candle count. Current TRev OI/CVD panes sample actual candle close times, while their native chart-candle numeric composition outputs remain unavailable. This distinction should survive any shared interface.

## Runtime topology observed during this review

The staging root moved from `/opt/iqterminal` to `/opt/iqterminal/staging`; compatibility symlinks remain. The deployment checkout is dirty and at a different commit from reviewed BE `dev`. Current containers include collectors, ClickHouse, history gateway, separate spot/perpetual history and footprint materializers, wall preparation/serving/gateways, liquidation services/models, SQL admission and several immutable web releases. Four materializers and SQL admission were recreated as standalone containers according to current HANDOVER; metadata agrees that materializer labels differ from the older Compose-owned history API. Do not infer one reproducible deployment from a single checkout SHA.

Observed host: x86_64, 20 logical CPUs, 67.19 GB RAM, 48.51 GB available at the sample, 5.19 GB swap used; two nonrotating 476.9 GiB NVMe devices; root 77% used with 102.7 GB available. RAID level, object-store occupancy, end-to-end RTT and sustained resource headroom were not measured. Footprint/aggregation workers have 384 MiB and 0.5 CPU caps; history API 512 MiB/1 CPU; ClickHouse stats showed a 6 GiB limit. One liquidation-map container was near 942 MiB of its 1 GiB limit in a single sample; this is a reason to measure retained-state headroom, not proof of an imminent OOM.

The perpetual worker health reported two aggregation jobs, one pending and one failed, one retained range and about 2.24 MB cache envelopes; spot reported zero jobs. These are passive diagnostics, not an exact cold-preflight for a future request and not chart acceptance. A separate old failed-footprint backlog remains visible. No retry or cache mutation was performed.

The runtime evidence also shows the staging aggregation workers implement a newer certified VWAP path than local BE `dev`. The latest FE source is integrated with that newer contract. This is the first migration prerequisite: identify and preserve the actual implementation, then produce a compatible source/release manifest before concluding anything about a fresh build.
