# G06 — Live updates and history handoff

**Open, 15 December 2026.** The isolated maintained BTCUSDT perpetual 12/8 trial passed the one-second subscription target. The sub-100 ms receipt-to-visible gate remains open. Shared staging has no always-on plan. See [the maintained trial](#maintained-live-product-trial) for scope and measurements. Collector cadence, collector identities, SQL admission and source retention remain unchanged.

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

**Remaining gates.** The sub-100 ms goal remains open. Even removing the whole collector delay would leave a large producer delay in this sample. Prioritize a producer cost breakdown and verify a genuinely maintained current product under repeated subscriptions. The subsequent isolated cadence comparison is recorded below.

### Rollback

Disable IQ_DERIVED_STREAM and drain the derived connections for rollback. The worker reports interrupted delivery and reboots via the compatible HTTP path. Keep the prior paired release, products, cursor and all source data intact.

## Producer latency and collector cadence follow-up, 15 December 2026

**G06 remains open.** The isolated intake trial missed the latency target even at the shorter interval. Live intake remains at 250 ms.

### Isolated collector comparison

The approved cap was ten minutes and 2 GiB. A private, disposable ClickHouse 25.8.16.34 container ran with networking disabled, one CPU, 1,536 MiB memory, a fresh disk directory and no shared data mounts. The harness entered only that network namespace and dropped privileges before running Node 22.23.4. The first attempt stopped during the 250 ms condition when a ClickHouse temporary file disappeared during disk accounting. The monitor was corrected to read the directory total despite transient renames. Only the complete fresh rerun below was scored. Peak sampled database directory apparent size was 1,223,575 bytes. The disposable container and database were removed.

The input was the second G06 BTCUSDT perpetual capture, IDs 3628155196–3628155859, file SHA-256 `a0365ade7b1f579249aabf32bafd941cbae4c89d87ddefd42c1bdc8b9569461e`. Replay the 664 executions at their original 32,395 ms trade-time spacing relative to a new local epoch. Model receipt at the scheduled time and use it as event time. Enqueue due rows through `normalize` and `ExecutionBuffer`, take at most 1,000 contiguous executions, await `ExecutionStore.persist` and sync the checkpoint file and directory with `atomicWrite` before advancing. Sleep after each loop, including empty polls. Recreate the executions table and execution_id index for each condition. Both runs used synchronous inserts, both persistence wait flags and both schema fsync settings. Compare every stored ID, execution identity, timestamp, trade bounds, side, price, quantity and independent fixed-point price × quantity against the input. All 664 matched in each run.

| Post-work sleep | Batches | Peak queued at drain | Scheduled receipt to drain ms | INSERT ACK ms per batch | Scheduled receipt to durable ms | Active parts at end |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 250 ms | 56 | 72 | 291 / 604 | 290 / 401 | 647 / 1,334 | 1 |
| 25 ms | 94 | 64 | 195 / 326 | 286 / 318 | 508 / 643 | 4 |

Pairs are nearest-rank p50 / p95. This short sequential test excludes exchange networking, shared SQL admission, competing live work and restart recovery. It increased insert count by 68%. End-of-run part counts depend on merge timing. Neither long-run write pressure nor collector reliability at 25 ms has been qualified. There is no live cadence change to roll back.

### Producer implementation

Server `4a77fb688c5c0d18faec32402a6d360089b9b502` follows `3008960`. In `src/aggregation-certified-owner.ts` independent checkpoint and segment writes now overlap. Both must settle before failure recovery or catalogue publication. Byte checks, financial verification, fsync, atomic catalogue replacement and pruning remain in place. In `src/products/live-stream.ts`, `src/footprint-materializer.ts` and `src/aggregation-jobs.ts` an attached subscriber grants its matching pending suffix the existing bounded catch-up share, up to three range turns before a pending canonical turn. Other near-head jobs retain the normal one-for-one split. No change to source continuity, SQL limits, product identity, retained history or wire format.

Run `node --import tsx ops/profile-producer.ts` on each revision using the same script. It exercises 24 ten-execution updates on a synthetic 12/8 tail with frequent segment eviction, a mock reader and an empty canonical interval. Both runs reached cursor 2240, 2,236 certified records and origin ordinal 1117. Stage time fell from 71.6 / 78.9 to 38.5 / 47.8 ms and total tick time from 137.5 / 145.9 to 103.7 / 113.3 ms (upper median / nearest-rank p95). These overlapping measurements isolate write costs and exclude live scheduling and SQL.

Server typecheck, build and shared contract check passed. The formation store, aggregation and stream tests passed 200 with two skips in default mode and 202 with zero skips under shared demand, private demand ownership and split formation. `tests/aggregation-range-jobs.test.ts` exercises matching subscriptions, bounded canonical progress and simultaneous write failures with rollback.

### Private staging follow-up

The [release receipt and measurements](g06-producer-release.json) pair frontend `41aa925613ff811f8f3d74ed1de61d771dd7e0bc` with server `4a77fb6` on slot 4181. Both repositories started aligned on dev and main. The frontend application is unchanged. The gateway and both materializers passed health and revision checks with the same mounts. Both collector identities, starts and SQL admission remained intact. All 33 health observations passed, with maximum collector lag 2,369 ms and peak materializer RSS 166,514,688 bytes. Rollback uses the previous slot 4180 and the three stopped containers identified in the receipt, preserving state.

After idle time and restart, the first 30 candles appeared stale at 18,863 ms after selection. The first observed live advance was about 21 s after selection. The stream recovered from two overflow resets during catch-up. While the browser held history for over three seconds the cursor advanced from 3628218257 to 3628218863. The panel then held 1,080 unique rows. Offline status, reconnect, settings and reload passed. Twenty warm workspace returns measured 30.75 ms median and 51.4 ms p95. No maintained plan was enabled. The independent snapshot verifier passed all 50 closed candles against 524 contiguous public aggTrades, IDs 3628217731–3628218254. This verifies a sample, not the entire catch-up interval.

| Exact cursor matches across collector health, worker and model (n = 10) | Median ms | p95 ms |
| --- | ---: | ---: |
| Oldest local receipt to durable update | 816 | 977 |
| Durable update to frame production | 1,011.5 | 1,842 |
| Production to worker receipt | 2 | 5 |
| Worker receipt to model observation | 11 | 16 |
| Model observation to next callback | 17 | 17 |
| Oldest local receipt to callback | 1,790 | 2,463 |

The earlier eight matches measured 1,311.5 ms median from durable update to production. Different market activity, backlog and small samples preclude attributing the full change to scheduling. Both p95 values are sample maxima. Animation callbacks are a proxy for visibility.

A separate read-only inotify probe matched 19 exact cursors from source checkpoint rename to first produced frame, including a 19,516 ms catch-up outlier. Median intervals were 919 ms before the last immutable object write began, 16 ms to link it, 30 ms to begin the catalogue, 23 ms to rename it and 38 ms to frame production. Filesystem event observation precedes some directory syncs and does not measure durable ACK. Independent medians do not add.

Excluding that first catch-up cursor, the pre-write wait had a median of 1,405 ms in six intervals containing a canonical job rename and 674.5 ms in twelve without one. Longer windows can themselves increase the chance of overlap. Next isolate scheduler wait, admitted execution reads and reduction before the first write. Also investigate why the recent origin takes multiple replay turns to appear after idle time. Keep the sub-100 ms and maintained-product gates open.

## Idle recovery and producer timing, 15 December 2026

Started from aligned dev and main on frontend `377adc81` and server `4a77fb6`. Server `8d81db9b0f2083d92848347bfdfa2307c707f01d` changes the idle refresh scheduler in `src/aggregation-jobs.ts`. After a candidate finds its convergence witness, finish up to 10,000 already-buffered executions in the existing 2,000-row replay turns before reading more of the stale suffix. Larger pending buffers still share turns with the incumbent. Canonical scheduling, the single candidate lease, full financial replay and proof, explicit gaps, source bounds and publication rules are unchanged.

`src/aggregation-certified-owner.ts` separates the active step from publication. The private materializer keeps the most recent 64 successful active-turn duration samples. The interval between active turns includes idle time, other jobs and waiting to enter the serialized owner. SQL time includes transport and SQL admission. The residual step time includes decode, validation and reduction. Publication includes file verification and cleanup. The durations have no product or trade identifiers.

`tests/aggregation-range-jobs.test.ts` verifies that a 4,100-execution recent suffix uses a single recent-window read, retains the old origin and exposes a pending gap. It also checks the duration samples against actual scheduler turns. Contract check, typecheck and build passed. Formation store, aggregation and stream tests passed 201 with two configuration skips by default and all 203 in shared-demand, private-owner, split-formation mode.

[Slot 4185 receipt and measurements](g06-recovery-release.json) pair frontend `377adc81` and server `8d81db9`. The first 500 rows appeared with live status after 5,595 ms, compared with about 21 seconds to first live status in the previous trial. During delayed history, the visible cursor advanced from 3628370065 to 3628370195. Reconnect, settings, workspace returns and reload passed. The independent Decimal check reconciled all 50 closed candles against 581 executions, IDs 3628369406–3628369986.

Live latency worsened during gap repair. Five exact matches measured median / p95 durable-to-produced times of 2,478 / 4,479 ms and receipt-to-callback times of 3,306 / 5,055 ms. In 22 active turns, median read time was 111 ms including 102 ms SQL admission, residual step time was 32 ms and publication was 200 ms. The 21 intervening gaps measured 1,806 ms median. The bounded timings array reports count, median and nearest-rank p95 per field. The inter-turn gap includes work on historical joins and canonical replay. The admission counter measures only time queued at the SQL proxy. The aggregation mutation queue had median wait zero.

A copy of the saved G05 BTCUSDT perpetual 12/8 product reopened in 1,549 ms under its recorded domain and source ceiling with SQL forbidden. Twenty reads of the last 500 closed candles plus forming state at revision 75, cursor 3610859644, returned the same digest and pinned manifest. Median / p95 read time was 21.5 / 22.6 ms. These are server archive reads of an older pinned product. Live maintained subscription acceptance remains outstanding. The earlier G05 canary authorization did not include a shared maintained plan.

## Catching up to the durable cursor during history repair

Frontend `00e33d55` and server `8d81db9` were aligned on dev and main before this step. Server `6ba1ccfce7316f4db3e39b4c1184c79a011ed36a` addresses two causes of stale output.

1. The source could advance after the first request pinned its target and before the scheduler started the read. In `src/aggregation-certified-task.ts` and `src/aggregation-certified-owner.ts`, only an already certified active suffix may include the newer committed target. Both targets must fit within 2,000 IDs. Require the previous ID and timestamp, the latest ID and timestamp, and every intervening execution in order. Continuity, retention, gap and financial checks still run. Witness searches, refresh candidates, bridges and historical reads keep their original bounds. A larger pending span keeps the earlier target.
2. Independent decisions about bridge work and canonical work could put three history turns in a row. In `src/aggregation-jobs.ts`, when both paths are pending and the subscribed suffix has data to apply, the intended cycle is live, bridge, live, canonical. Candidate discovery and recovery stay separately bounded. No extra SQL slot was added.

`tests/aggregation-certified-task.test.ts` checks identical financial state after combined and sequential replay, checkpoint restoration, missing first, middle or last IDs, changed timestamp and the bound on larger advances. `tests/aggregation-range-jobs.test.ts` checks two cycles with a pending bridge. Server typecheck, build and cross-repository contract check passed. The focused suites passed 203 with two default-mode skips and all 205 in shared mode.

### Measuring freshness

The exact-ID comparison can miss absorbed source updates. For a second measure, start at the first catalogue rename with a previously observed source cursor in each run, then consider source renames through the final catalogue rename. For each, measure time until the first subsequent observed active catalogue cursor reaches or exceeds that ID. Count unmatched observations separately. This measures publication progress, including work during offline and workspace changes. It does not prove individual execution membership or measure screen presentation.

| Private run | Reached source observations | Unmatched | Median ms | p95 ms |
| --- | ---: | ---: | ---: | ---: |
| 4a77fb6 | 75 | 1 | 1,114 | 2,537 |
| 8d81db9 | 76 | 5 | 2,936.5 | 4,640 |
| 6ba1ccf | 90 | 1 | 819 | 1,832 |

[Slot 4180 receipt and observations](g06-live-cut-release.json) record the last run. Stale rows appeared 1,841 ms after selection and the first visible live advance arrived about 4,480 ms after selection. The initial backlog was 8,833 executions, small enough to extend the existing origin in one turn. The prior trial required candidate recovery and gap repair. The timings are descriptive and cannot establish the isolated effect of scheduling under identical load.

The browser cursor advanced from 3628380450 to 3628380551 while history was held. Reconnect, settings, workspace changes and reload passed. The independent Decimal verifier matched all 50 sampled closed candles against 700 contiguous perpetual aggTrades (3628379705–3628380404). Neither collector nor SQL admission changed identity or start time. Thirty health samples passed. Maximum observed collector lag was 1,775 ms and peak materializer RSS was 149,020,672 bytes. Rollback uses slot 4185 and the recorded previous containers with preserved mounts.

Across 54 successful live turns, median read time was 140 ms including 118.5 ms admission. Remaining step work took 33.5 ms and publication 179.5 ms. Median gap across 53 intervals was 744 ms. Six exact cursor matches yielded the following observations. These small-sample p95s are maxima.

| Interval | Median ms | p95 ms |
| --- | ---: | ---: |
| Oldest local receipt to durable update | 849 | 1,023 |
| Durable update to frame production | 585.5 | 1,090 |
| Produced frame to worker | 1 | 7 |
| Worker to model | 9 | 15 |
| Model to next animation callback | 16 | 17 |
| Oldest local receipt to callback | 1,466 | 2,026 |

Twenty workspace restores took 31.3 ms median and 35.5 ms p95 to show cached rows. Only one first observation reached the last collector checkpoint rename observed by the start of the switch. Sampling the panel cursor on animation callbacks until one second after each switch found 17 of 20 reached that fixed target in time. Three right-censored misses prevent a passing p95. This diagnostic cannot establish freshness against a moving head or qualify an always-on product.

**Decision.** G06 remains open. The genuine maintained subscription gate still needs a current product. The receipt-to-visible target is missed even before delivery. Retain the 250 ms live setting and existing durable boundary. No tentative financial updates or live database changes were introduced.

## Maintained live product trial

**One-second gate passed in the isolated private profile.** The [trial receipt](g06-maintained-live.json) includes the 20 measurements, product identity, cursor targets, health bounds and financial hashes. The operator approved the bounded live trial. Frontend and server started on aligned dev and main at `452acfac` and `6ba1ccf`. Both changes used `feature/g06-maintained-live`. The browser loaded staged frontend `00e33d55` during the isolated trial. Server candidate code was committed unchanged as `8aad3373ab5303602ae3decb3dc919ad20a2a67d`.

### Change and trial design

A ready range previously needed a viewer request to acquire a new source target. In server `src/aggregation-jobs.ts`, shared demand now reopens cached range owners selected by the deployment's maintained product IDs. If a selected range is ready, the scheduler checks the committed source once and can admit an advance with no connected viewer. No new job or viewer lease is created. The selected owner uses the existing bounded read, gap checks, fair scheduler and durable publication path. The new `tests/aggregation-range-jobs.test.ts` case verifies idle exclusion, viewer-free progress, restart, no work at an unchanged head and withdrawal from the maintained set. Server contract, typecheck and build passed. Default tests passed 203 with three configuration-specific skips. Shared-demand, private-owner and split-formation tests passed all 206.

The private loopback harness ran G05 formation and the v6 owner with one explicit 12/8 ticks product. It selected a new **private** history floor at a verified timestamp boundary in the recent committed data. It did not re-anchor shared data or reuse the older G05 product as current. The G05 committed reader checked the collector checkpoint before and after each serial indexed read through SQL admission. Both owners consumed the same records. The test adapter retained a bounded in-memory copy, advanced the chart input only through the durable formation cursor and passed the G05 archive to the range owner. Consequently the v6 read timings exclude separate database reads. This is a staged-source canary with a short history domain. It does not measure a second full SQL replay or prove shared deployment performance.

The registry reopened at revision 6 with identical snapshot and manifest. After reopening the chart owner, the cursor advanced from 3628525761 to 3628525960 without a viewer. The normal Chromium worker used the private HTTP grant and derived WebSocket. Selection was timed against the live collector ID sampled just before selection, independently of the formation cursor. The first selection took 519 ms. Twenty subsequent workspace returns each triggered another grant and WebSocket. Each required at least 100 candles, live status, a panel cursor at or beyond the sampled target, and another animation callback. All 20 passed within one second. This fixed target and callback measure usability, not physical display or freshness relative to a continuously moving head.

| Measurement | Median ms | Nearest-rank p95 ms | Maximum ms |
| --- | ---: | ---: | ---: |
| Cached rows visible in panel model | 18.6 | 25.2 | 28.9 |
| Live panel reaches selection cursor plus callback | 341.4 | 538.9 | 631.9 |

The first attempt stopped on a transpiler helper missing in the browser evaluation. It contributed no timing observations. Both attempts together used 54 of 200 reads and 28,964 of 400,000 permitted execution rows including overlaps. The two processes finished within 43 seconds of the first guard sample, under the ten-minute cap. The private directory was under 28 MB after the trial against a 512 MiB cap. All 23 checks passed with more than 50 GiB free, maximum collector lag 1,423 ms, peak queue 52 and unchanged overflow counters. The isolated producer exited. No shared maintenance setting was enabled.

### Financial verification

The independent Python Decimal reducer moved unchanged in substance from `scripts/g05/verify-canonical-trial.py` to `scripts/g05/trev_oracle.py`. The 2,000-, 520,000- and 598,000-execution G05 captures all passed again. Run `python3 -B scripts/g06/verify-maintained-live.py PRIVATE_CAPTURE_DIRECTORY` against the successful trial capture. It verifies all 42 manifest links, checkpoint bindings, segment hashes and the independent 23-field financial replay at revisions 6 and 42. The first 12,000 executions produced 1,073 closed candles and one forming candle. All 12,880 executions produced 1,148 closed candles and one forming candle. Volumes, signed totals, membership and both saved 500-row tails agreed. The v6 sample also matched the G05 canonical fields after validating the epoch and anchor wrapper. A separate public Binance comparison with `scripts/g06/verify-stream-sample.py` passed 50 closed candles and 677 contiguous executions, IDs 3628525083–3628525759. No private captures or credentials are committed.

### Shared staging regression and outstanding gate

The [ordinary private staging receipt](g06-maintained-release.json) records slot 4181, frontend `452acfac3061b4259d158d6d26c4d432022636d5` and server `8aad3373ab5303602ae3decb3dc919ad20a2a67d`. The frontend changes after this build are offline verification and evidence only. Both shared materializers still have no maintained plan or maintained ID configured. The gateway and materializers retained their mounts. Both collector identities and start times and the SQL admission service were unchanged. All 30 guards passed. Rollback uses slot 4180 and the previous containers in the receipt. The frontend typecheck and production build passed with a chunk-size warning. All 317 focused frontend tests in 48 files passed.

On-demand first live display took 5,756 ms. The cursor advanced from 3628531864 to 3628531957 during delayed history. History returned 890 distinct rows. Offline, reconnect, settings, workspace returns and reload passed. Fifty sampled closed candles reconciled with 602 independent aggregate trades, IDs 3628531112–3628531713. One of 20 cached returns was already current at first observation. All 20 reached the last observed collector cursor at switch time within one second, p95 898 ms. This separate diagnostic uses observed checkpoint renames and panel cursor, without the isolated test's fresh socket and live-status assertions.

| Eight exact cursor matches on shared staging | Median ms | p95 ms |
| --- | ---: | ---: |
| Oldest local receipt to durable update | 790.5 | 895 |
| Durable update to frame production | 682.5 | 3,992 |
| Production to worker receipt | 2 | 37 |
| Worker receipt to model observation | 6.5 | 15 |
| Model observation to animation callback | 16.5 | 17 |
| Oldest local receipt to callback | 1,523 | 4,944 |

These p95s are sample maxima. The separate rename analysis matched all 93 source updates in its window, including those covered by a later cursor, at 796 ms median and 1,750 ms p95 to catalogue publication. Exact matches and covering cursors answer different questions.

**G06 remains open.** The one-second subscription target passed in the bounded maintained trial. The local receipt-to-presentation budget of 100 ms failed. The previous isolated 25 ms cadence experiment measured 286 ms median persistence ACK and increased insert count. The current isolated producer also spent 109 ms median on range publication alone. A cadence change by itself cannot close the measured gap. The follow-up below measures the two persistence paths separately. No live cadence, SQL policy, retention or financial authority change was made.

## Persistence timing follow-up

[Isolated timing counters](g06-persistence-profile.json) explain why reducing the collector sleep alone will miss the live latency gate. Server `27044629fd5933873c6f0b6ad072a75ceb3b12fb` changes only the standalone producer profiler. The deployed runtime is unchanged.

Repeated the earlier 664-execution replay at 250 ms and 25 ms in a disposable, network-isolated ClickHouse 25.8.16.34 instance. Same input SHA-256, spacing, table schema, index, wait flags, file and directory syncs, database resource limits and checkpoint procedure. Enabled query logging and profile events only in the disposable instance. After each condition, flush the log and take the latest matching completed executions INSERTs, one entry per acknowledged batch. The JSON arrays for ClickHouse events use native counter units. Other timing arrays use milliseconds. Both conditions reconciled all 664 rows and exact fixed-point values. Peak sampled apparent database size was 1,298,355 bytes. The container and database were removed.

| Per-batch median | 250 ms | 25 ms |
| --- | ---: | ---: |
| Batches in run | 58 | 94 |
| File / directory sync counts | 15 / 2 | 15 / 2 |
| File sync elapsed ms | 248.0 | 247.0 |
| Directory sync elapsed ms | 28.0 | 29.4 |
| Server query duration ms | 279 | 278 |
| Persistence acknowledgement ms | 280.3 | 279.7 |
| Subsequent checkpoint ms | 33.6 | 33.1 |

Per-execution scheduled receipt to durable update measured 621.9 / 843.0 ms at 250 ms sleep and 490.8 / 651.5 ms at 25 ms sleep (nearest-rank p50 / p95). Counters and wall time can overlap. Medians are independent. The live collector still uses the original setting.

Separately, `node --import tsx ops/profile-producer.ts` measured real file and directory sync operations in the synthetic eviction-heavy run. The profiler measures the union of pending sync intervals, including scheduling time, without skipping any flush. Across 24 turns there were 168 sync calls. Median / p95 tick duration was 100.9 / 112.3 ms. Time with a sync outstanding was 72.5 / 83.9 ms, with 26.4 / 39.0 ms outside those intervals. The run reached the same cursor 2240 and 2,236 certified records. This workload excludes collector and SQL time. Do not add its median to the intake experiment.

**Limit.** In both isolated conditions the database acknowledgement alone exceeded the entire 100 ms target at the median. A viable next experiment needs a faster durable commit path with the same failure and replay guarantees. Neither deferring the acknowledgement nor treating an uncommitted execution as final qualifies. The measured gate remains open.

## Focused follow-up

[The G06b durable publication trial](06b-durable-live-execution-and-publication.md) measured 63 ms p95 to a headless browser callback in both matched mirror runs. The full foreground presentation gate remains open.
