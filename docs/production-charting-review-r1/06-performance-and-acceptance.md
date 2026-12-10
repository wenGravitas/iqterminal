# Performance and acceptance

## Proposed user-facing budgets

These are targets, not results. Evaluate p50/p95 and maximum separately; use at least 100 independent repetitions for a p95 qualification and report sample count/cache/source/platform. Small historical samples remain median/worst observations. A p99 needs a substantially larger series (at least 500, preferably 1,000); do not relabel the maximum of five runs as p99.

| Operation | Proposed p95 budget | Exact start / end | Feasibility and present evidence |
|---|---:|---|---|
| Live subscription → usable current chart | <1 s | User selection accepted → first valid visible current candle/frame with freshness/coverage status | Plausible for maintained products; unqualified for cold arbitrary TRev. Native source/network availability can dominate. |
| Warm first visible | <500 ms | Selection accepted → visible requested data from verified resident/disk cache | Some historical receipts approach/pass; not a whole-workspace claim. |
| Cold standard first visible | <2 s | Empty client cache, prepared server product, selection → first useful viewport subset painted | Target needs transport and startup optimization. “Absent derivative” is a different cold case and cannot inherit this promise. |
| Warm viewport completion | <1 s | Viewport demand generation → all admitted visible cells/bars ready with coverage checked | No network if resident; sparse/unknown cells still count as honestly covered if explicitly classified. |
| Cold viewport completion | <3 s | Empty client cache/prepared server product → complete admitted viewport | Current Pi history receipts miss this. Large overview may choose disclosed resolution, never silently shorten range. |
| Warm preset switch | <500 ms | Preset click → requested maintained product visible | Requires durable products and no raw replay. Unprepared custom presets are asynchronous. |
| Earlier page | <1 s warm | Navigation demand → genuinely earlier IDs visible and usable | Count newly added earlier keys, not repeated rows. Historical 32–19 receipt was 3.583 s. |
| Live execution → visible | <100 ms, network permitting | Report exchange-to-visible only with clock uncertainty; primary controllable metric is local normalized receipt → presented frame | Current 250 ms intake + 500 ms polling cannot meet it. Durable commit cost must be qualified; no speculative authority shortcut. |
| Loaded pan/zoom/crosshair | No history requests; p95 input response <50 ms, no sustained >50 ms long tasks | Input timestamp → resulting presented frame | Proposed interaction budget; do not infer 60fps from draw submission. |
| Workspace return | Reuse unchanged products; warm visible <500 ms after layout is ready | Report whole click-to-ready separately from data-ready-after-layout | Hidden producers/compositions and disposal require explicit lifecycle tests. |

Track **first candle**, **first live-current candle**, **first requested historical data**, **complete viewport**, **each indicator ready** and **all requested coverage** as different marks. A stale suffix, partial session, loading placeholder or HTTP 200 is not the corresponding success. A deliberately partial product can be useful, but the mark must say partial and retain the missing range.

## Critical-path attribution plan

The current review did not run intrusive profiling. Add low-overhead trace points in G02, then measure a bounded isolated workload with explicit approval. Use one correlation ID across layers and monotonic durations within each process; never subtract unrelated host clocks to invent stage latency.

| Stage | Source / current evidence | Required later measurement |
|---|---|---|
| Request scheduling / admission | FE shared two-task scheduler plus independent map schedulers; BE gateway/SQL/archive limits | Queue entry/start/end, priority, principal/product, cancellation, slot occupancy and rejection count |
| Product discovery / catalogue | Immutable catalogue/checkpoint readers and wall mutable lookup | Number of metadata objects/SQL rows, lookup time, cache hit class, manifest bytes |
| Database execution | `BE db.ts:5–18` exposes DB/query/decode/read-byte metrics; ID replay uses `FINAL` and forced index | Query duration, rows/bytes read versus accepted executions, SQL wait, query cancellation/drain completion |
| Object-store / local disk reads | Qualified snapshot object cache and local segment files | Object count, range/whole fetch, TTFB, bytes, cache tier, disk read duration; no provider guess |
| Decompression / JSON decode | Certified scan uses synchronous gzip/gunzip; histories use JSON/packed paths | CPU wall time, input/output bytes, peak transient allocation, decode failures |
| Normalization / exact decimals | Exact string parsing and 80-digit reducer | Separate normalization, Decimal operations and input validation; quiet/volatile record distributions |
| Formation / financial projection | One execution updates formation + cells/statistics today | Per-execution and per-page formation, cell update, size/session projection times; output cell count |
| Checkpoint restore / financial validation | Full checkpoint validation per page and immutable reads | Restore vs closed-slice validation duration and visited rows/cells; preserve trust-boundary validation |
| Certification / bridge | Conservative convergence scan, witness creation, financial replay, range join | IDs scanned, expansions, scan/replay/bridge times, candidate starvation, failed proofs and reason |
| Serialization / checksums | Repeated JSON sizes, sha256 and envelope construction | Serialization/hash CPU, bytes copied, old/new state size, allocation peaks |
| Durable publication | File fsync + rename + directory fsync, immutable segments/catalogue | Separate write, fsync, manifest commit, prune and recovery reserve; accepted cursor lag |
| Server live fanout | Existing durable broadcast/ACK stream; new derived stream proposed | Commit-to-enqueue, enqueue-to-send, queued bytes, dropped connection/resnapshot rate |
| HTTP/WS network | Old Pi receipts show header/transfer outliers | Browser resource timing and server durations, route/RTT/bandwidth context, compression, retries, bytes; do not attribute unexplained residual to one proxy |
| Worker validation / merge | Existing execution diagnostics record validation/apply totals | Per-batch decode/financial validation/merge, clone/transfer bytes, live gaps while history busy |
| Indicator model work | VWAP prefix scan, event CVD rebuild, TPO repair, map projection | Changed rows versus visited rows, duration, allocations, dependency fanout, hidden-consumer work |
| Main-thread geometry / layout | Canvas primitives, Path2D/raster caches, drawings/axes | Long tasks, layout/paint, profile signature/rebuild, raster reuse, native memory and GC |
| Presentation | RAF scheduler reports submission, not displayed frames | Foreground compositor/presentation trace where available, RAF distribution separately, input event timing and screenshots/visible IDs |

The 165,681-trade incident identifies a replay-behind-viewport symptom; it does not provide all stage times. Current health's lifetime 218,000 records/13.8 s kernel sum is not an end-to-end throughput benchmark. It excludes other work, mixes prior runs and is from a different deployed revision.

## Existing measured evidence and its limits

| Receipt / environment | Observed result | What it does not prove |
|---|---|---|
| October 13 Pi prepared footprint + book heatmap, five samples/scenario | Empty client/prepared server: first heatmap median 5.774 s, complete 5.935 s. Warm first 0.532 s, validated 2.182 s. Absent derivative: complete about 272.340 s. | Current revisions or new targets. Different baseline and viewport timer starts are explicitly documented. |
| October 16 Pi repeat | Cold fixed complete 12.323 s median/14.798 s worst; warm first 0.635/1.748 s. One cold sample: 225 ms server processing, 3.8 s headers, 8.6 s transfer, 131 ms decode, 58 ms merge, 693 ms cache writes. | That network/proxy is always dominant, or that smaller guards caused slower performance. Host workload differed. |
| December 7 TRev 400–250 warm, worker `9120abc` | 120 s, zero visible candles; replay behind viewport by about 3h28m | Current reproduction, renderer fault, isolated reducer throughput or cold first-use |
| Later TRev 32–19 on `f199736`, ARM64 | 2.512 s cold first display, 6.430 s Footprint; separate warm earlier-page result 3.583 s | Large preset, every market, durable restart, complete canonical history |
| Certified VWAP receipt, `cc74563` dirty client, deployed newer worker | 500 VWAP points, partial active origin, no page errors; receipt explicitly excludes performance | Full session prefix, independent moment reconciliation, live freshness or immutable release acceptance |
| R2 native Pi 24h /7d | Cold 8.388/14.114 s; cached 394/619 ms; heatmap RAF p95 50.7 ms, only 20 samples; cached navigation/display requests zero | Sustained 60fps, modern desktop/X280, thirty days, gap-free history/live handoff |
| Wall server-local recovery receipt | 43.175 s cold import /41.938 s first imported content; exact bounded wall/point comparison | Browser first paint or Pi responsiveness |

References: FE `docs/history-performance.md:68–89,138–150`; `docs/candle-aggregation-r1.md:1634–1768`; `artifacts/candle-aggregation-r1/staging-certified-vwap.json`; `artifacts/liquidation-heatmap-r2/native-performance-summary.json`; BE `docs/wall-derived-retention.md:83–92`. These remain historical, not tests rerun here.

## Reproducible benchmark matrix

Use a manifest per run with frontend/backend/image SHAs, protocol/model/source epoch, source cut, venue/instrument/granularity, exact spec/geometry/settings, requested and admitted window, cache preflight, machine/OS/browser/display/DPR, renderer, CPU/memory caps, route, throttling/background load and test harness commit.

| Dimension | Required cases |
|---|---|
| Venue | Binance BTCUSDT spot and USD-M perpetual; Hyperliquid and Lighter native/live routes; Bybit supported native/flow routes. Unsupported historical TRev must yield explicit unavailable, not be counted as a failure of an implemented source or a fabricated pass. |
| Aggregation | Native 1m/5m/1h; aligned custom 7m and calendar month; execution seconds; TRev 12–8,32–19,250–150,400–250; one admitted absolute-price custom spec |
| Presentation | Candles; Footprint at fine and compatible coarse rows; Totals; size bands; VWAP; OI/CVD/positioning panes; TPO; walls/book heatmap; both liquidation models separately and together where valid |
| View | Current, earlier page, short/24h/7d overview and longer history only if actually retained; narrow and full-height dense panels |
| Cache | Resident warm; browser reopened with persistent cache; empty client/prepared server; server derivative absent but source retained; source prefix expired; stale/corrected immutable generation |
| Lifecycle | Market/timeframe/preset switch; rapid stale-demand cancellation; workspace return/reload; hidden tab; close/reopen; reconnect; producer restart and cache reopen; source epoch change |
| Load | 1/4/8 charts; 1/10/50/100/500 users in staged isolated load; identical vs disjoint products; one slow consumer; cold stampede; quiet and genuinely observed volatile windows |
| Platforms | Raspberry Pi 5 8 GB, ThinkPad X280 16 GB, available modern desktop; record actual CPU/GPU/browser. No transfer of acceptance between them. |

Avoid an impractical blind Cartesian product. First run core functionality on every supported venue/aggregation pair. Then full timing on representative expensive paths and each platform, including the 400–250 incident reproduction. Finally pairwise interactions plus explicit worst-case 8-chart/concurrent-product scenarios. Publish skipped cells and reasons.

### Cold-state procedure

1. Pin an eligible source window and verify authoritative retention/coverage with a read-only preflight. Record exact product/spec and geometry descriptors, immutable references and browser cache state before any endpoint that could enqueue work.
2. For “empty client/prepared server,” use an isolated browser profile; do not erase the user's profile. For “absent derivative,” select a genuinely absent eligible product or use a separately approved disposable staging namespace. Never evict the last usable derivative when raw source has expired.
3. Start the timer at the declared UI action, preserve live subscription timing, and record every request including failed retries. End first-visible only after valid requested IDs are actually painted; end viewport completion only after coverage and all admitted visible data are checked.
4. Repeat with a stable cache class. Do not mix a warmed second attempt into cold samples. Alternate controlled A/B order when comparing implementations and preserve the same source cut.
5. Reconcile bounded output to independent source execution IDs/totals; compare event membership, exact cells, source gaps and session moments. Fixtures and captured replay remain separately labeled.

### Foreground and contention procedure

Run an actual foreground browser on each platform at its real display resolution. Record DevTools/Chromium traces for long tasks, event timing, GC, memory and compositor presentation where supported; RAF intervals are supplementary. Repeat pan/zoom/crosshair while cold history and multiple indicators load. No-network assertions apply only to already resident ranges. Track source receive-to-durable and durable-to-visible so history throughput cannot hide delayed live data.

A volatile-load test uses either a genuine observed burst with independent input counters or a controlled captured burst in an isolated replay environment. Label the latter replay; it does not establish current venue connectivity. Increase users 1→10→50→100→500 only after the prior tier stays within caps; stop on collector lag, disk reserve, sustained memory growth, timeout/retry amplification or correctness failure. Do not aim unbounded synthetic load at shared staging/production.

## Capacity model — assumptions, not a benchmark

Current TRev polling example: four charts/user, one distinct candle group/chart, nominal two polls/s gives `8U` requests/s. Adding one footprint group/chart gives `16U`; it already consumes the service's eight-group browser cap. More distinct detail groups can be refused. Responses that take longer reduce achieved polling rate but increase staleness; they do not establish healthy capacity.

| Users | Candle-only request model | Candle + Footprint model | Proposed streamed fanout example at 80 kB/s/user |
|---:|---:|---:|---:|
| 1 | 8/s | 16/s | 0.08 MB/s |
| 10 | 80/s | 160/s | 0.8 MB/s |
| 50 | 400/s | 800/s | 4 MB/s |
| 100 | 800/s | 1,600/s | 8 MB/s |
| 500 | 4,000/s | 8,000/s | 40 MB/s (~320 Mbit/s payload) |

The streamed example assumes four charts at 20 kB/s each, not measured output. Compression/protocol/TLS and history bursts are additional. Shared formation reduces computation toward the number of distinct source/spec products, while network fanout still grows with users. If a historical slot averaged 100 ms service, three slots would have an illustrative ceiling of 30 operations/s before queuing; real service-time distributions and cache hits must be measured. That arithmetic is not current capacity.

At one user, an uncached large TRev can still be slow; at ten, independent polls and detail groups stress admission; at fifty or more, current global job limits and lack of principal cost policy become design constraints. The 100/500 tiers require shared push delivery, immutable read scaling and measured egress/memory limits. No user tier is certified by the current health snapshot.

## Acceptance record

For each cell publish outcome, sample count, p50/p95/max, first-visible/complete timing, encoded/decoded bytes, SQL read amplification, object count, CPU, RSS/heap/native memory, long tasks, presentation/input latency, source lag, retries, cancellations and correctness checks. Record each failed gate separately. A full-suite baseline failure is neither silently waived nor attributed to a new change without reproduction. Keep a concise machine-readable summary plus raw traces sufficient for an independent reviewer.

Final acceptance requires no unexplained financial mismatch, no silent gap, no stale overwrite, bounded resource plateaus, recoverable restart/rollback, and the relevant declared performance budgets. Where a target remains infeasible, document the measured limit and keep the affected feature gated rather than redefining “ready.”
