# G06b — Journal sync profile and private live shadow

15 December 2026 · [Burst workload](06b-burst-trial.md) · [Measured distributions and hashes](g06b-sync-profile-and-live-shadow.json)

## Storage experiment

Retain SQLite synchronous FULL, a single journal writer, separate SQL reservation and confirmation transactions and the shorter abrupt-loss resume. Compare two runs of the same 3,984-row six-phase workload. Use the normal 1,000-page automatic checkpoint setting first and a 16,384-page interval second. The latter defers checkpoint work beyond this sample. The journal still synchronizes every commit. Each run uses a fresh database.

Trace only fsync and fdatasync in the trial's main Node thread using strace 6.1. Pair the calls by time and file with the measured SQLite transactions. Require a WAL sync inside every transaction. Use a sync on the main database during a transaction as the checkpoint marker. Exclude open and close work. Measure gaps between 5 ms timer callbacks. Synchronization and timer gaps overlap. Neither measurement isolates device service time from filesystem and scheduling delays. Tracing itself adds overhead.

| Measurement | 1,000 pages | 16,384 pages |
| --- | ---: | ---: |
| Journal transactions | 1,928 | 1,948 |
| Transaction wall time | 30.72 s | 30.56 s |
| Time inside sync calls | 97.61% | 97.65% |
| WAL sync p50 / p95 / p99 / max, ms | 15.64 / 20.10 / 26.98 / 202.49 | 15.59 / 20.13 / 27.95 / 319.66 |
| Checkpoint transaction durations, ms | 53.33, 97.47, 56.93 | None during intake |
| Timer gaps ≥50 ms | 99 | 79 |
| Total time in these gaps / outside transactions | 6.71 s / 0.54 s | 5.38 s / 0.44 s |
| Chart callback p50 / p95 / p99 / max, ms | 43 / 74 / 105 / 298 | 44 / 84 / 171 / 346 |

**Keep the normal checkpoint interval.** Ten of the eleven transactions taking at least 80 ms in the first run occurred outside a checkpoint. Six such transactions remained in the second run. Ordinary WAL syncs can stall the entire event loop. Deferring checkpoints alone does not solve the long tail. These are two observations, insufficient to rank the intervals statistically.

## Private live shadow

**Financial reconciliation passed. G06 stays open.** A separate public Binance USD-M BTCUSDT aggregate-trade socket timestamped messages on receipt, before parsing. A one-way pipe delivered the original records to the private journal producer. The producer used the normal checkpoint interval, separate SQL bookkeeping transactions, no syscall tracing and a disposable ClickHouse mirror. No production collector or historical storage was used. The existing G06 WebSocket implementation, worker and IQTerminal chart ran against the private formation adapter. The test did not exercise the deployed maintained-product service or its network path.

The socket was limited to 90 seconds or 6,000 executions. Observed 3,713 contiguous IDs from 3628976826 through 3628980538 over 89.6 seconds. Use the first 32 records to seed four bars and hold three closed bars back for history. A further 32 executions arrived while the chart bootstrapped. Count them in the complete post-seed sample and report the steady window separately, starting immediately after the earlier-history action.

| Measurement in ms | p50 | p95 | p99 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Exchange event timestamp to host receipt, all records | 133 | 465 | 481 | 636 |
| Receipt to callback, 3,681 post-seed executions | 47 | 88 | 268 | 781 |
| Receipt to admission, 3,649 steady executions | 8 | 49 | 82 | 212 |
| Journal append, steady | 14 | 23 | 124 | 245 |
| Receipt to durable commit, steady | 25 | 71 | 155 | 259 |
| Receipt to callback, steady | 47 | 87 | 171 | 269 |

Local callbacks were below 100 ms for 3,556 of 3,649 steady executions (97.45%). Of 93 misses, 61 were already late at commit and 32 crossed the budget later. The event-to-host row includes exchange clock uncertainty. The local measurements include the pipe, normalization, durable commit and subsequent delivery where applicable. Quantiles are independent. The next browser animation callback after a visible chart draw is a proxy for presentation. The live sample cannot establish actual physical presentation or identify the cause of each individual stall.

First callback from chart selection took 43 ms. During a 5,505 ms delayed page, 157 executions advanced with callback p95 of 69 ms. The next advancing draw with the page merged occurred 205 ms after release. One forced chart disconnect reopened in 22 ms and resumed with patches. No execution arrived during that brief outage. The independent public socket remained connected. The maximum measured SQL backlog was at most 301 executions, below the 2,000-row cap. All 256 post-seed SQL batches drained.

The independent Decimal verifier matched the public source fields, all 741 stream frame inputs, totals and 738 advancing visible chart draws. The chart and replay finished with 386 bars, volume 290.839, quote volume 13094578.737, delta −36.833 and quote delta −1657659.0376. The SQL count and exact row comparisons passed. Reopening the journal reproduced the formation checkpoint and bars. These totals describe the captured prefix only.

## Decision and validation

Retain the existing production persistence boundary. Next test an isolated single-writer journal worker so a slow mirror sync cannot block chart dispatch. Preserve FULL durability and never publish a row until its own append is acknowledged. Compare that change against the same captured workload and measure the remaining cost of the append itself. A separate worker alone cannot make slow stable-storage writes meet the deadline.

Both builds, type checks, the explicit ops compilation, aggregation contract check, Python lint, 205 frontend tests and 51 backend tests passed. The frontend build retained its chunk-size warning. The reader tests reject gaps, duplicates, incomplete streams, bad counts and messages after completion. Verification rejected seven altered live fields and two broken sync traces. All eight prior G06b reports reproduced from the original captures. Both replay profiles and the live report were reverified after formatting.

Both repositories started with aligned dev and main. Server `9637813118606bad9b64aec2f10987160596ddc6` advanced to `56d680c21fbccd81ceab3122c0c6dabfc7e273f6`. Changes cover the G06b launcher, chart harness, journal, public feed, shadow input and journal tests. Frontend `fa9c4d4e906c9e116379a7ac23fc1a2b62c4b810` gained the sync verifier and updates to the chart and durable-live verifiers at `1fbafc1c1843eb873b760e969fc17765485164ee`.

No application deployment, migration or retention change occurred. Shared service identity checks passed, collector overflow counters stayed at 83 perpetual and 1 spot, and materializers reported no failures. Disposable containers and Xvfb sessions were removed. The experiment requires explicit invocation. No production rollback is necessary.

## Reproduction

Use the [headed lab prerequisites](06b-durable-live-execution-and-publication.md) with strace on PATH for profiling. Run from the server checkout with FE pointing to the matching frontend. INPUT is the prior pinned 664-row fixture. The live mode requires public Binance connectivity and a fresh empty directory. It makes a new capture, so its values will differ. Preserve the private raw records and syscall logs outside Git. Only the aggregate JSON and hashes are committed.

```bash
set -eu
umask 077
trial=$(mktemp -d "$HOME/iq-sync-XXXXXXXX")
(cd "$FE" && VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm exec vite build --outDir "$trial/ui")
for mode in profile deferred; do
  mkdir "$trial/$mode"
  cp "$INPUT" "$trial/$mode/input.json"
  python3 ops/g06b/run.py "$trial/$mode" "$FE" "$mode"
  python3 -B "$FE/scripts/g06/verify-sync-profile.py" "$trial/$mode"
done
mkdir "$trial/live"
python3 ops/g06b/run.py "$trial/live" "$FE" live
python3 -B "$FE/scripts/g06/verify-chart-trial.py" "$trial/live" --live
```

## Follow-up

[Dedicated journal writer comparison](06b-writer.md) records two repeated burst comparisons and the remaining durability stalls.
