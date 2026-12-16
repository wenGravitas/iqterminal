# G07 history adapters and G06 replay follow-up

## 2026-12-16 · First indicator rollout

G07 remains open. This increment addresses the observed BTC chart gaps with the incumbent v1 APIs. The staging frontend baseline was `2c8d2f73`. The server baseline was `123f715c`, with materializers running `8aad3373`. Both repositories had clean, matching local and remote dev/main branches. Implementation revisions are frontend `035076e8` and server `13f1dcdd`.

### Replay diagnosis and safe recovery

The 12/8 BTCUSDT perpetual job had read through execution 3611131817 at 2026-12-08 15:12:11.083 UTC. The checkpoint's retention boundary was already 2026-12-09 06:19:28.436 UTC with no source gaps and an advancing durable head. The canonical replay cannot bridge those missing records. The independent certified catalogue was still readable, with its earlier boundary explicitly unavailable.

The server parks expired work without changing the domain, cursor or manifest. The same canonical request stays unavailable. An explicit retry can proceed if the required source returns. Health distinguishes expired prefixes with a ready certified range from actual failures. A new gap, source regression, missing checkpoint, failed range or unavailable active proof must still fail closed. No expired records were reconstructed. This does not extend historical TRev coverage.

### Shared indicator reads

The worker uses the shared history scheduler, bounded decoded JSON and cancellable retries for 429/503. A v1 adapter checks source attribution, window, ordering and continuation. A null cut for observed positioning is deliberate. Neither family has a durable revision contract on this transport. Both retain their own clocks. Missing records cannot establish a zero or complete coverage.

* Liquidations previously stopped paging after the oldest 20,000 reports. The live tail left an intervening 17 hours with 2,772 stored reports missing from the tested display. The worker now folds pinned pages into UTC buckets using the existing per-report filters and units. It retains up to 500 markers and buffers up to 4,096 live reports during catch-up. Only cursors beyond the pinned head enter the completed chart. The raw ticker, replay and alert caches remain bounded separately. Each chart has a 10,000-bucket, 128-page and 60-second limit. Capacity and retention boundaries remain partial.
* Historical Net Longs/Shorts rows retain exact decimal inputs, attribution, time quality, price pairs, flags, coverage and flow values needed by the chart. The original source records stay unchanged. History pages remain serial, newest first, with a 50 ms yield between pages. Live polling and the chart memory ceiling remain in place. The three-venue test previously stopped at 66 hourly buckets.
* Unsupported instruments and event projections remain gated. Positioning is an estimate based on perpetual observations. Liquidations are actual reports subject to venue sampling. The modeled maps remain separate.

### Validation before deployment

* Both builds, both TypeScript checks and the shared aggregation contract passed. Frontend suites covered 652 passes and one skip. A previously failing untyped HTTP error stream is now cancelled without waiting for its first byte. Typed JSON errors still preserve bounded public reasons.
* The replay suites passed 79 tests with three skips. The new restart case checks certified identity, expired retries without source reads and recovery after restored coverage.
* Chromium used the locally built staging bundle and real staging APIs. An independent Python Decimal reduction of 24,773 pinned liquidation reports matched 156 closed hours by venue, side and count within 0.00001 USDT. The comparison covered 52,941 positioning intervals across Binance, Bybit and Hyperliquid, with exact long, short, unclassified, OI delta and availability counts for 157 closed hours. Excluded the latest bucket of each family. This checks transport-to-chart parity, not upstream venue completeness. A separate run crossed a 503 during pagination and matched 25,073 reports and 52,929 intervals. Switching to 5m and 4h produced the expected bar widths. The 4h range extended before retention and was flagged partial.
* Earlier measurements reached 157 positioning hours around 17 seconds from navigation. Instrumented capture added overhead. This is a functional improvement, with no latency acceptance claim.

### Outstanding gates

The browser still reads individual v1 records. Persistent server-side aggregates, independently verified source cuts and corrections, CVD shadow parity, the remaining family adapters and wider browser and load acceptance are open. No collector, TTL, source archive, financial formula, G06b storage trial or trading configuration changed. Retention extensions need separate capacity evidence and approval.

### Private staging follow-up

Both shared branches received the initial release `3dd41f4f` / `13f1dcdd`. The two footprint materializers and frontend were replaced, preserving the previous containers and state mounts. The collectors, SQL admission proxy and history gateway stayed running. The server suites passed 1,194 tests with eight skips. The staging browser comparison on port 8443 verified 157 closed hours per family using 24,839 distinct liquidation reports and 52,967 observed positioning intervals, excluding the forming hour from equality checks. With instrumented transport, the 1h chart held 158 bars per family and positioning used about 24.2 MB by its internal estimate. Switching to 5m and 4h retained the correct bucket widths. The staging capture checked every returned report and interval against the chart, without treating quiet or missing sources as confirmed zeros.

During replay recovery the certified task transitioned from ready to certifying when its durable head advanced. The initial diagnostics briefly counted that normal catch-up as a failure. The follow-up distinguishes a usable certified state being extended from actual fallback. Canonical coverage stays unavailable across the expired boundary. Rollback uses the prior web slot and the matching previous materializer images with current state mounts. Never advance the missing cursor by hand.

### Shared history budget and isolated CVD comparison, 16 December 2026

The replay health release `148127d4` / `d71ed4ea` passed 182 aggregation tests with three skips. The private staging replay check reached 1,224 distinct candles during paging and recovered to 1,226 after interruption. One expired prefix remained, with zero failed jobs, range failures or history failures. Independent reduction checked 24,922 reports and 52,981 positioning intervals across 157 closed hours per family.

Frontend `e63c6f07` shares a single historical request slot across positioning, liquidation, CVD and open interest in the shared scheduler. Live updates remain separate. The local bundle against staging APIs passed the same hourly check with 24,972 reports and 53,010 intervals. Both builds and type checks passed, along with 658 frontend tests (one skipped), 84 focused server tests and the shared contract check.

ClickHouse rejected concurrent queries at the existing limit of eight before this change and again during testing. Collector logs show Code 202 around 07:07 UTC and during the serialized run at 07:14–07:15 UTC. The collectors recovered with unchanged overflow counters. This does not prove uninterrupted capture. The browser limit cannot reserve capacity across services. Further load testing and live aggregate comparisons should stop on pressure. No SQL limits changed.

Server `1e0c8ee` adds a disabled CVD minute comparison and historical read accounting. The network-isolated ClickHouse fixture matched independent decimal totals and ID bounds for synthetic Binance spot, Binance perpetual and Bybit perpetual through late arrival, correction and restart. Reopening an unchanged cut required no SQL. No production route consumes these objects. The frontend release manifest pins server source, while the two materializers continue running `d71ed4ea`. Private live CVD materialization requires separate authorization and healthy conditions. G07 remains open.

### Private CVD trial and SQL admission, 16 December 2026

The approved comparison ran from server source `1e0c8ee` against private staging, with the web release still at `51f9a1fa`. The limits were 12 serial background queries total, five minutes per market and 64 MiB in isolated storage. The trial stopped at the SQL pressure gate after three spot queries. Isolated storage including scripts and evidence measured 36,564 bytes. No collector, service, limit, shared route or historical data changed.

* Binance BTCUSDT spot epoch `01485b4866ad6200673e1d4b64b2ce6275a263f1584802115b8a9cd2227cb381`, durable execution head `4169769354`, UTC milliseconds [1797405960000, 1797406200000). Four minute buckets including the forming minute covered 4,488 executions. Independent signed decimal sums, record counts and first and last execution IDs matched every bucket. Candidate and reference each examined 4,942 rows and 296,652 bytes. The candidate returned 518 bytes in 161.7 ms including 155.5 ms queued. Unchanged reopen reproduced the snapshot without SQL.
* The third query selected an incremental delta. Before the affected minute could be recomputed, the combined SQL check failed. It checked drain state, queued current work, queue depth and oldest wait. The failing component was not logged separately. SQLite integrity passed with revision one and the original head intact. Incremental parity, live corrections, perpetual and Bybit remain unaccepted. No automatic retry.
* A separate 30-second passive sample found the admission proxy busy in 110 of 120 observations, background waiters in 89, queue depth at least four in two, and a maximum oldest wait of 503.65 ms. It completed 662 requests with no rejection. The perpetual depth log recorded Code 202 at 07:32:28 UTC after the trial had stopped at 07:29:40. Both collectors were live on recheck with unchanged overflow counters. The sample cannot identify the query responsible for saturation.

The v1 positioning endpoint executes in the perpetual collector and liquidation history runs in the liquidation service. Both use direct ClickHouse connections. Server `ec9d226` allows only their historical pages to opt into the guarded proxy via `IQ_INDICATOR_HISTORY_SQL_URL=http://127.0.0.1:18790`. Leave `CH_URL` unchanged. The selected path uses the existing four-second guarded transport, a 4 MiB wire cap, page row bounds and disconnect cancellation. Guard or SQL failure returns retryable 503 with no direct fallback. Ingestion, liquidation tail reads and other families retain their existing paths. This limits concurrent historical work across processes but cannot reserve capacity for all writers.

The isolated test uses `pnpm exec tsx ops/indicator-history-fixture.ts <local-clickhouse-image-id>` with a disposable network-disabled database. It matched direct reads for three venues including an exact correction, null and negative value, retained the head across tied liquidation timestamps and excluded a newer event. Three reads across two concurrent families peaked at one upstream request. Final focused tests passed 63/63 along with the build, type checks, fixture compilation and shared contract. Activation and rollback require controlled service restarts. Roll back by unsetting the option in the affected processes, keeping the same state and checkpoints. Neither staging activation nor contention resolution is claimed. G07 remains open.

The broad server run reported 2,229 passes, ten skips and one failure. Its sole failed fixture requested mode 0644 but inherited umask 0077, so the file was already private. The complete wall authority socket suite passed 15/15 with umask 0022, without changes to the test or permission checks. The positioning query was extracted during the broad run. The focused run and isolated fixture both used the final extracted query.

### Controlled activation and bounded replay, 16 December 2026

Following approval, activated guarded indicator reads in private staging only. Both services run server revision `ec9d2265eb55f5c154f855bf5f5a779e67901e60` with the opt-in URL above. Direct ingestion, retention, disk mounts, user, resource limits and health checks were preserved. The frontend remains `51f9a1fa` with its original build-time server reference `1e0c8ee`. This is a separate backend deployment. Spot, proxy and both footprint materializer identities were verified unchanged.

| Service | Image SHA-256 | Previous stopped container | UTC stop / observed live |
|---|---|---|---|
| Liquidations | `30a91452404f4682a5f091de660dd706d0411095b9663cf7970fc4aa80633f85` | `iqterminal-liquidations-admission-rollback-3e2c4da29d50` | 08:38:32.742 / 08:38:35.571 |
| Perpetual | `ba24f7ec29336fa594fc600c36fbf89f4f15fb3ec0dc991b0d801a6e58e419fb` | `iqterminal-server-admission-rollback-838bcd660602` | 08:38:57.600 / 08:39:03.451 |

Both images were built on their respective previous images and checked for bundle digest, runtime dependencies and syntax. Old processes exited cleanly before each replacement started. Rollback one service at a time by draining and stopping the replacement before restoring the saved container under its original name with current state. Never run two writers or restore a stale checkpoint.

* Both liquidation sources returned live with the durable head preserved at 271283. Shutdown and reconnect annotations overlap. Their union spans 13.376 seconds for Bybit and 3.451 seconds for Binance. These are unverified intervals. The perpetual execution checkpoint advanced from 3630813058 to 3630815759 without a recorded execution or OI gap. The process overflow counter reset from 83 to zero on restart. This cannot prove complete upstream capture.
* The same 07:00–08:00 UTC hour was read before, after and concurrently through private staging. Sorted-key JSON hashes of ordered record arrays matched each time. Liquidations at the pinned head returned 335 reports (`3c6df8aa1e241cddedf4653eefacc04caf96b6be971e7348da1ac8a9d8b4f1db`). Price/OI positioning for Binance, Bybit and Hyperliquid returned 336 intervals (`54064b1eed8e5141f9fa93dc1ec3d5a3454ccf989eff496ee12021c51f7796b6`). Paired wall times were 216 and 209 ms respectively. Single gateway samples increased from 11 to 89 ms and 112 to 124 ms respectively. Queue protection adds wait and these samples establish no speed improvement. No new Code 202 was observed during checks. Sustained contention remains unverified.

#### CVD comparison

After activation and healthy checks, the remaining approved budget covered five perpetual queries and four spot replay queries. Including three earlier queries this consumed 12 of 12 serial background queries, four minutes per market and 112,975 bytes across the three private trial directories. No producer was left running or connected to shared charts.

* Binance perpetual epoch `54675496d4f9cb7f504ea3dddb02d8d78dc516259bcbc7d9e12f74d61cf8e730`, UTC milliseconds [1797410220000, 1797410460000). Two genuine durable cuts advanced from 3630814748 to 3630814821, covering 3,821 then 3,894 executions. Only the forming minute changed.
* Binance spot used the original four-minute range and a copy of the intact first revision. The stopped delta query recorded upper ID 4169769417. A bounded committed-row lookup verified its timestamp 1797406179505. The replay used that historical head with current same-epoch coverage after checking retention, gaps and the newer durable cursor. It reproduced 4,551 executions, up 63 from the first cut. This was a reconstructed historical pin. The exact second checkpoint file was unavailable.
* Both updated snapshots matched independent signed decimal sums for base and quote, execution count and first/last ID per observed minute. Both reopened identically with no SQL. Perpetual incremental work read 17,110 rows / 1,027,381 bytes versus 16,750 / 1,005,355 independently. Spot incremental work read 35,614 rows / 2,136,972 bytes versus 17,807 / 1,068,486 independently, excluding the separate ID lookup. Queue wait accounted for 199 of 211 ms and 246 of 259 ms respectively. Changing a single stored minute does not imply a cheaper physical read.

G07 remains open. Prioritize reducing physical reads and measuring queue contention before enabling any persistent CVD producer. Outstanding evidence includes genuine correction and Bybit parity, broader family and browser coverage, load and latency acceptance. The initial authorization is exhausted.

### Reducing CVD reads on append, 16 December 2026

Server `6e2a544` follows `ec9d226`. Frontend baseline `9d9cf2ad` has documentation changes only. Both working copies and remote shared branches matched before implementation. This change affects the isolated shadow. The existing chart path and staging release remain unchanged.

The old candidate read every retained minute with an ID predicate and then recomputed the affected minutes. The actual source keys lead with event time after any fixed venue, market and symbol selectors. A normal append now recomputes from the prior open minute through the new head in one guarded background query. Per-minute minimum new ID, maximum ID, exact distinct count and count establish whether the new ID ranges cover the cursor advance. A gap or interleaved arrival triggers a separate read of the disjoint older range. The head is checked after both reads because a Bybit replacement can advance only the ingestion cursor in a closed minute. A missing head or invalid proof rolls back the transaction. Large jumps over 65,536 IDs avoid the distinct set and use a bounded full-window read. Corrections without cursor advances still require the separate audit.

Reproduce with `pnpm exec tsx ops/cvd-shadow-fixture.ts sha256:86e6acceeacb49202fd694b77b4f7fcd6e022b52a29b0568fbfb4b05e8f6b2e7` from the server checkout using the locally present ClickHouse image. The network-disabled disposable instance uses the three repository table definitions, 119,900 synthetic executions and an append of 100 executions in the final minute. The fixture compares the previous two-query plan and the new single query on identical records using ClickHouse read statistics. These are rows and bytes examined, not physical disk I/O or browser timings.

| Market | Minutes | Previous rows | New rows | Previous bytes | New bytes |
|---|---:|---:|---:|---:|---:|
| Binance perpetual | 4 | 18,816 | 5,312 | 1,129,102 | 318,791 |
| Binance perpetual | 60 | 125,312 | 5,312 | 7,518,862 | 318,791 |
| Binance spot | 4 | 18,816 | 5,312 | 1,129,092 | 318,786 |
| Binance spot | 60 | 125,312 | 5,312 | 7,518,852 | 318,786 |
| Bybit perpetual | 4 | 18,816 | 5,312 | 1,242,056 | 350,692 |
| Bybit perpetual | 60 | 125,312 | 5,312 | 8,159,687 | 350,692 |

Independent exact signed sums, counts and ID bounds matched across all six cases. Unchanged cuts issued zero reads. Sparse, late, correction and reopen scenarios also passed. Focused server tests passed 72/72 and frontend tests passed 170/170. Both builds, both type checks, fixture compilation and shared contract verification passed. A separate passive 30-second staging proxy sample saw 600 completions, zero rejections, 114 busy observations and 82 with background waiters out of 120. Peak observed oldest wait was 423 ms. This sample reflects existing workloads. It does not measure the effect of the disabled candidate.

G07 remains open. Fresh live comparison requires a new query budget. Sparse histories, fragmented parts and competing readers may give different results. No producer activation, collector restart, archive, shared route or TTL change accompanied this iteration.
