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
