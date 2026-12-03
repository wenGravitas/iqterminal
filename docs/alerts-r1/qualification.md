# Alerts R1 qualification

## Deterministic gates

- Companion: **35 tests passed** across tick-safe conditions, equality/touches/jumps/rearming, once/repeat/cooldown, expiration, owner isolation, revision conflicts, atomic retarget, idempotency, persistence rollback, provenance rejection, metadata changes, gap recovery, retention resynchronization, private HTTP/SSE, multi-client claims and real process recovery.
- The process test obtains a real OS flock, rejects a second evaluator, kills the authority with SIGKILL, restarts it against the same SQLite state, recovers a retained execution and verifies durable event IDs and delivery deduplication.
- Frontend: **13 client/layout/registry tests passed**. Snapshot/stream races, deletion tombstones, uncertain-write keys, delayed clock frames and authoritative availability refresh after tick changes are included.
- Frontend typecheck and vanilla production build passed, with output isolated under `/tmp/iq-alerts-r1-production-check`. Companion typecheck, full production build and the final Alerts entry-point rebuild passed. Shared contract sync and diff checks passed. Static gateway: **11 tests passed**.

## Browser evidence

The isolated development client served the primary `dev` checkout on loopback 4198; the explicit deterministic service used 18922/18923. No incumbent client was stopped. The development fixture query was selected explicitly; production candidate builds disable it.

- **Four Alerts checks passed:** frozen context price and creation defaults, reachable axis plus / Alt+A, reload/history/narrow widget, native drag/retarget/Escape/edit/pause/resume through manual scaling and resize, two visible tabs with all charts closed, and bounded cache rendering at 100/1,000/10,000 definitions.
- **DPR 2 geometry/drag check passed.** The high-DPI clock and axis labels use native chart CSS-coordinate transforms and DPR-aware paint geometry.
- **Desktop adapter check passed:** no permission prompt at startup or checkbox selection; one explicit permission request; one background notification with the durable event ID as its tag; master mute suppressed presentation while a second occurrence remained in history. This test simulates the Notification adapter and hidden state; it does not claim an OS popup or speaker check.
- **Four incumbent regressions passed:** chart order drafts and drag modifications (fully mocked), trade-overlay lifecycle, historical chart/journal capture with backup recovery, and drawing undo/redo/persistence. The journal tests now open the existing post action menu and wait for app readiness after reload.
- Multiple visible tabs produced **one** immediate notification and the **same one** durable occurrence. The final fixture run measured **387 ms** trade-submission-to-toast observation. Earlier repeated runs ranged from 323 to 655 ms; these are explicit fixtures, not public-feed latency claims.

The synthetic frontend cache check coalesced 64 invalidations to one scheduled view rebuild. At 10,000 records, that rebuild took **22.2 ms** on this shared Pi, with **100 DOM rows** and at most **128 guides**. An extreme off-screen target left the chart price range exactly unchanged. The test's bulk structured-clone ingestion and browser observation time are recorded separately; it is not a chart FPS certification.

Frontend receipts and screenshots are in `artifacts/alerts-r1-browser-*.json`, `artifacts/alerts-r1-frontend-cache.json`, `artifacts/alerts-r1-desktop-adapter.json` and `artifacts/alerts-r1-*.png` in the frontend repository.

## Engine benchmark on the actual Pi

Host: **Raspberry Pi 5 Model B Rev 1.0**, ARM64, Node **v22.19.0**, shared active desktop. Each case uses a real WAL/FULL SQLite store and 2,000 synthetic executions, paced in twenty-execution batches at **1,000 executions/sec**. Definition-creation setup is excluded. CPU percentage is one process / one CPU, including commit work. RSS is the process RSS at the end of the case.

| Alerts | Batch p95 ms | One-CPU usage | RSS MiB | Maximum batch ms | Queue p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100 | 18.89 | 11.9% | 92.8 | 79.78 | 59.97 |
| 1,000 | 23.69 | 16.8% | 115.1 | 55.35 | 108.16 |
| 10,000 | 13.71 | 29.0% | 187.9 | 801.42 | 798.22 |

The 10,000-alert case completed the paced input in **2.001 seconds**. Its first batch took **801.42 ms**, causing the initial queue delay above; this is a real cold-initialization cost. Batch-entry-to-durable-subscriber p95 was **801.41 ms**, including that cold first trigger batch. It excludes transport/browser delivery. Do not present the steady batch p95 as universal end-to-end latency.

The same workload with the ordered hint disabled (full-scan oracle) required **41.84 seconds** at 10,000 alerts, with **732.95 ms** batch p95 and **39.57 seconds** maximum modeled queue delay. The indexed engine caught up with the paced input; the full scan could not. A randomized equivalence test verifies that the index preserves full-scan trigger semantics.

Exact source hashes, CPU, memory, batch, cold-start, queue and durable-subscriber measurements: [indexed receipt](../../artifacts/alerts-r1/benchmark.json), [full-scan control](../../artifacts/alerts-r1/benchmark-full-scan.json). These measurements do not certify another host, OS notification delivery, or chart frame rate.

## Genuine public integration

The preliminary daemon check used the incumbent Binance public execution collectors over private SSH forwards, with **no frontend connected**. Both BTCUSDT USD-M Perpetual and Spot produced durable events, marked recovered where appropriate. Create-to-history observation was 2.456 s / 1.899 s. Probe definitions were deleted and history retained in the isolated probe state. The temporary daemon and its own forwards were then stopped. See [public-feed receipt](../../artifacts/alerts-r1/public-live-local-daemon.json). This is genuine public-feed integration, distinct from the fixture suite and the verified staging candidate receipt.

## Subsequent Order Walls repair and manual limits

The initial Alerts qualification found three stale Order Walls assertions: the intentional default-off `visibleRangeOnly` setting, a renderer test implicitly relying on its former default, and a panel mock missing the new tooltip element. The subsequent repair updates the default contract, explicitly enables visible-range styling in its renderer test, and supplies the tooltip mock while checking cancellation. All **59 tests in the three affected files pass**. Dark/light browser coverage now uses the shared settings dialog, opts into visible-range styling, checks that the source request remains unchanged, and verifies persistence after reload; **both checks pass**. Production wall behavior remains unchanged.

The subsequent full frontend run passed **2,230 tests**, with one expected failure and four skips, across 249 passing files. It ran serially on the shared Pi with a sixty-second test timeout. See [Order Walls repair qualification](../order-walls-test-repair.md).

Actual desktop permission, OS popup display and audible speaker output still require user interaction on the intended browser/OS. No funded account or real order was used. Continuous coverage is limited to Binance BTCUSDT Spot and USD-M Perpetual; all other canonical instruments remain explicitly unsupported, with no browser fallback.

## Staging candidate

The isolated private HTTPS candidate is deployed and healthy. Genuine Spot and Perpetual alerts triggered without a frontend, retained their single event across authority restart, and advanced their source cursors. The production browser independently verified chart creation, a real toast, reload persistence, deletion and retained history with diagnostics disabled. Disposable definitions were removed. See [deployment and rollback](deployment.md) and [live restart receipt](../../artifacts/alerts-r1/staging-live.json).

The integrated staging promotion also fixed a new-activation baseline bug discovered by the genuine cold-source UI check. The additional greater/less and crossing-gap regressions pass; see [repair and deployment qualification](../order-walls-test-repair.md). The final private production UI check passed against the corrected merged companion revision, including a real toast, reload persistence, deletion and retained history.
