# G06 — Live updates and history handoff

**Open, 15 December 2026.** The private deployment and genuine-source handoff checks passed. Live latency exceeded the budget. The measured workspace returns do not qualify the maintained-product subscription target. See the staging results below. Collector cadence, collector identities, SQL admission and source retention remain unchanged.

## Revisions and release

- Started from aligned frontend b88bfa79 and server cc2fc99 on dev and main. Created feature/g06-stream in each checkout. The paired code revisions are frontend aab73df89dc67cbfddb237e278d29663bdbddd3e and server 86929798106cdc2bf0108f96f71e68b217aaa3a2, promoted to both shared branches.
- [Candidate, image hashes and measurements](g06-local-evidence.json) records the immutable staging web release, local Docker images, browser samples and health observations. Built with Node 22.23.4, diagnostics, VITE_SHARED_DEMAND=1 and VITE_INCREMENTAL_CHARTS=1. The web checksum list and both local bundle SHA-256 values passed verification. The existing dynamic import and large chunk warnings remain.
- Before the approved deployment the active private web slot was 4181, frontend 4bb2c8c3 and aggregation services cc2fc99. Both collectors remained on 8a13e9da and SQL admission on 2efafd08. Container checks found all six services healthy. The normal paired deployment permission is on record. The user subsequently approved the G06 service restarts and browser fault tests.

## Decisions and changed files

Server src/products/live-stream.ts, src/footprint-materializer.ts and src/history-gateway.ts implement a private capability. The new route goes to the aggregation gateway because the existing raw WebSocket endpoint uses a separately deployed collector service. The staging proxy selects the new path before the general aggregation HTTP rule. No new exchange connection or speculative execution source is used.

The materializer requires IQ_DERIVED_STREAM=1, shared demand, private owner, enabled aggregation, certified and range transports. An admitted live v6 HTTP result with an actual published scope and positive cursor can issue a short-lived X-IQ-Derived-V1 grant. Pending and unavailable responses cannot. Clients cannot supply a new query on the socket. HTTP remains the bootstrap, recovery and earlier-page transport. v4 and v5 keep their existing behavior. An initial snapshot is followed by cursor-scoped patches or explicit snapshots using the same decoded range catalogue and financial validators. The committed checkpoint file and producer publications wake subscriptions. The 50 ms file observation interval does not change collector cadence. The admission path still does work for each wake and requires load measurement.

Each worker multiplexes up to eight products per market over one connection. The server caps each market at 16 connections, limits incoming control frames to 4 KiB and bounds outgoing data by the existing 8 MiB response limit plus 16 KiB for the envelope. Each subscription has one outstanding frame and one dirty flag. ACK timeout is ten seconds. A reconnect can recover a retained acknowledged continuation for 30 seconds, with at most 128 entries. Process loss invalidates that memory. Missing resumes, overflow, conflicting revisions and validation failures return to the negotiated HTTP snapshot path. A new incarnation cannot silently continue an old chain.

Server src/aggregation-jobs.ts and src/aggregation-certified-owner.ts release the mutation queue for up to two admitted historical page reads with existing active owners, retaining the pinned catalogue and checking retirement. Builds and hydration remain serialized. Earlier pages use closed rows. X-IQ-Page-V1 binds requested bounds, available endpoints, next execution boundary, cursor and revision to the public catalogue digest. This digest identifies the public page manifest. Internal store hashes remain server-side.

Frontend src/feed/product-stream.ts and src/feed/execution-aggregation-service.ts validate the grant, generation, stream pins, row uniqueness, execution continuity, financial payloads, catalogue and coverage before ACK. Live delivery uses the existing worker merge and projection handlers. History retains separate abort and generation checks. An interrupted stream marks the group stale and requests a fresh snapshot. The shared src/aggregation/stream-coverage.ts is synchronized to server src/shared/aggregation/stream-coverage.ts by ops/sync-aggregation-contract.mjs. Staging route and proxy checks are in scripts/staging-proxy-routes.json and scripts/staging-static-server.test.mjs.

## Local validation

- Server tests/aggregation-range-jobs.test.ts exercised actual WebSocket publication, duplicate ACK, 100 coalesced wakeups, a slow client timing out, another advancing, resume after disconnect, and a delayed archive response. Execution 23 advanced while an older read stayed pinned. The certified origin began after four earlier records. The independent total uses only executions in its proven scope. The merged Footprint rows matched a full fresh read.
- Frontend tests/execution-range-service.test.ts and tests/product-stream.test.ts exercised delayed history, multiplexing, stale generations, timeouts, conflicting duplicates, resume, missing revisions and invalid cursors. The shared contract, both typechecks and both builds passed. Server aggregation and formation suites passed 194/194 with shared demand, private owner and split formation enabled. Defaults passed 192 with two shared-demand-only skips. Frontend focused suites passed 317/317 and the static proxy suite passed 14/14.
- From the server checkout run `node --import tsx ../iqterminal/scripts/g06/check-loopback.mts http://127.0.0.1:4460` with that frontend checkout served by Vite on loopback. A headless Chromium page used the real transport and decoder against the server implementation with synthetic financial frames. Thirty independent connections each accepted a snapshot and the subsequent delta. Subscription to first validated snapshot measured 9.8 ms median and 11.4 ms nearest-rank p95. This small transport fixture excludes HTTP bootstrap, archive preparation, worker scheduling and chart presentation. It cannot qualify the maintained-product target.

## Open acceptance and rollback

Thirty distinct perpetual collector health observations about one second apart reported 561–906 ms for receiveToDurableMs, median 814 ms and nearest-rank p95 890 ms. The collector uses the oldest local receipt in the latest committed batch. This is a sampled batch-age metric and cannot be interpreted as per-trade or presented-frame latency. Exchange-to-receive values are separate. The observed upstream delay alone exceeds 100 ms for these oldest records. The existing 250 ms post-work sleep and persistence acknowledgement were preserved.

## Approved private staging trial

[Staging receipt, financial sample digests and timing observations](g06-private-release.json) records both releases. The first paired candidate went to slot 4185. Chromium displayed its first 175 candles after 4,161 ms on initial preparation. A subsequent warm run showed 500 after 319 ms but took 14,420 ms from harness start to negotiate a stream. Each incoming head could move a ready producer back into catch-up before it answered.

Server 3008960e71655777996daf05893d8b4e05f28ab4 changes src/products/live-stream.ts and tests/aggregation-range-jobs.test.ts to permit an already published prefix during catch-up. Building coverage stays explicit. The aggregation contract check, server typecheck and build, and all 194 shared-demand server checks passed again. Integrated dev and main were rebuilt with frontend 97b93cb2d2629b7d3ca1258cf7fafb546a884723. This frontend revision adds evidence to the first build's code. Both materializers and the gateway restarted using preserved mounts. The private HTTPS 8443 route switched to slot 4180. HTTPS metadata and health passed. Running bundle digests, mounted state, source pins, container health, and protected identities and start times were checked. No G05 plan was enabled.

Across 49 health samples both collectors remained live. Perpetual and spot overflow counters remained at 83 and 1. Maximum observed lags were 1,280 and 1,994 ms. Free space stayed above 98 GB. No materializer failures were observed. Telemetry was collected by the isolated test client and existing health endpoints. Service tracing remained disabled.

### Genuine BTCUSDT perpetual 12/8 in headless Chromium

- The final release granted the stream on the first v6 response. After restart the first 500 rows appeared within 1,532 ms of selection with catch-up indicated. The cursor advanced from 3628151117 to 3628155609. The instrumented worker saw 25 acknowledged frames before the offline step.
- A browser-only hold delayed an earlier-page request for 3,300 ms. The displayed cursor advanced from 3628155617 to 3628155656 during the hold. Four earlier-page replies carried page manifests. Earlier history extended the displayed start from 3628145762 to 3628139552.
- A 1.7 s browser-only disconnect showed stale status and preserved 896 distinct candles. After reconnect the panel showed 1,399 distinct candles and advanced to 3628155873. Across the two connections before the settings check, 51 frames were acknowledged, including 49 deltas, with no reset. A row-price setting change and workspace switch preserved 1,427 distinct IDs by count and the same endpoints. Full reload restored 500 candles, followed by 15 acknowledged deltas. The first harness run had assigned a boolean instead of the returned panel. The corrected run and final deployment verified actual panel data.
- The 20 same-worker workspace returns had 34.95 ms median, 63.2 ms nearest-rank p95 and 103.9 ms maximum to at least 100 cached rows with execution IDs and one more animation callback. These timings do not require a freshly confirmed head. There was no active maintained G05 producer, so this is not a sub-second p95 qualification for maintained products.

### Independent execution reconciliation

Two disjoint WebSocket snapshot samples each covered 50 closed bars. Public Binance perpetual aggTrades returned contiguous ranges 3628146321–3628146949 and 3628155196–3628155859, respectively 629 and 664 executions. Running `python3 scripts/g06/verify-stream-sample.py SNAPSHOT_JSON AGGTRADES_JSON` on each private pair passed. The verifier checks unique IDs, contiguous membership, times, trade counts, OHLC, exact base and quote volumes, signed deltas, extrema and adjacent origin cumulative differences. The samples do not prove an absolute cumulative prefix or every execution between samples. No raw trades or private URLs are committed.

### Where time went

The final browser and collector ran on the same host clock. Eight exact cursor matches joined the health watermark, published frame and panel model. Observations skipped by the next frame were excluded. The first timestamp uses the collector's oldest receipt in the matching batch. The last timestamp is an animation callback following observation of the cursor, without compositor presentation confirmation.

| Stage | Median ms | Nearest-rank p95 ms |
| --- | ---: | ---: |
| Oldest local receipt to durable update | 819 | 928 |
| Durable update to derived frame production | 1,311.5 | 1,999 |
| Production to worker receipt | 1 | 25 |
| Worker receipt to model observation | 8 | 16 |
| Model observation to next callback | 17 | 17 |
| Oldest local receipt to callback | 2,136 | 2,816 |

This is a small diagnostic sample. Its p95 is the maximum. The production interval includes scheduling, admitted reads, formation and publication. Further profiling must separate those costs. Exchange timestamp skew is excluded. No FPS or physical presentation claim is made.

**Remaining gates.** The sub-100 ms goal remains open. Even removing the whole collector delay would leave a large producer delay in this sample. Prioritize a producer cost breakdown and verify a genuinely maintained current product under repeated subscriptions. A separately requested isolated cadence comparison has not run. Do not change the live collector to infer results.

### Rollback

Disable IQ_DERIVED_STREAM and drain the derived connections for rollback. The worker reports interrupted delivery and reboots via the compatible HTTP path. Keep the prior paired release, products, cursor and all source data intact.
