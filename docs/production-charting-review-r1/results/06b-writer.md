# G06b dedicated journal writer trial

15 December 2026 · [Prior sync profile and shadow](06b-sync-profile-and-live-shadow.md) · [Measurements and capture digests](g06b-writer.json)

## Scope and safeguards

This private experiment tests whether SQLite FULL commits block chart dispatch on the Node event loop. The writer thread owns the existing journal and its SQL mirror. The main thread sends at most one append and one mirror request concurrently. It applies rows and publishes only after the writer acknowledges the expected committed cursor. A mirror reply updates only SQL progress. Errors stop the trial. A lost acknowledgement requires recovery from disk. No retry or speculative publication is allowed.

Both modes use the same WAL checkpoint policy, separate reserve and confirm transactions, SQL persistence checks, ledger bounds and chart build. The launcher restricts writer mode to the isolated burst experiment. Each run starts with an empty disposable database. None of the shared collector, staging chart routes, historical data or service deployments changed.

## Measurement

Replay the [six burst phases](06b-burst-trial.md) in headed Chromium with a delayed earlier-history page and six forced disconnects per run. Each replay uses 58 bootstrap executions followed by 3,926 scheduled executions over 111,055 ms. Latency starts at scheduled receipt, including time blocked before admission. It ends at the next animation callback after a focused chart draw covering that execution. This is a presentation proxy on one host. It cannot establish physical display latency, production performance or exchange-to-screen timing.

The first control started from the prior server revision. The remaining three runs use the same updated harness, including the 5 ms event-loop probe and per-stage report. The initial control also sampled the timer but did not save its gaps. Compare the instrumented control directly with the worker runs. Times are milliseconds. Each distribution in the JSON gives the median, p95, p99 and maximum. The first stream frame covering a row marks availability on the server and can precede a later successful delivery after a reconnect.
## Results

| Run | Callback p50 / p95 / p99 / max | Below 100 ms | Late at acknowledgement | Gaps ≥10 ms | Longest gap |
|---|---|---|---|---|---|
| Control 1 | 45 / 70 / 103 / 173 | 3847 (97.99%) | 3 | — | — |
| Writer 1 | 46 / 72 / 84 / 157 | 3911 (99.62%) | 5 | 5 | 12.59 |
| Control 2 | 45 / 88 / 130 / 237 | 3814 (97.15%) | 45 | 1514 | 234.4 |
| Writer 2 | 45 / 76 / 168 / 227 | 3880 (98.83%) | 44 | 1 | 11.2 |

| Run | Admission p95 | Durable acknowledgement p95 | Callback p95 during history delay | Executions during delay | SQL writes after seed | Peak SQL lag upper bound |
|---|---|---|---|---|---|---|
| Control 1 | 33 | 50 | 83 | 97 | 344 | 155 |
| Writer 1 | 27 | 50 | 78 | 102 | 338 | 146 |
| Control 2 | 39 | 59 | 60 | 97 | 342 | 154 |
| Writer 2 | 29 | 55 | 67 | 98 | 338 | 158 |

## Decision

**Keep the writer experimental. G06 remains open.** Both writer runs had fewer misses, with 61 of 7,852 callbacks at or above 100 ms versus 191 of 7,852 in the controls. Timer stalls fell sharply, yet the second writer p99 was worse than either control. The p95 from durable acknowledgement to callback was 34 ms in the instrumented control and 35 / 34 ms with the writer. Waiting for the writer can shift delay into the queue. Time from normalized batch to transaction start rose from 1 ms p95 to 10 / 9 ms. These repeated inputs share host conditions and adjacent rows share batch delays. Treat these observations as descriptive.

In writer run two, 44 of 46 misses were already late at acknowledgement. Three append transactions lasted 178, 151 and 131 ms. The 151 ms transaction started 64,912 ms into the replay. Two consecutive acknowledgements at 65,064 and 65,092 ms accounted for 38 late executions. A responsive event loop cannot publish those rows while the write is pending.

Both local NVMe drives belong to the same RAID1 data volume. No independent persistent data volume was mounted. The next local experiment should trace writer-thread sync calls alongside device queue activity. Repeat on independent persistent storage if available. Measure competing writes and the time spent waiting for the journal separately. Keep the durable boundary and normal checkpoint policy. A shared deployment would still need validation on the maintained producer path and its recovery and load limits.

## Validation

All four captures reconciled exactly in disposable ClickHouse and reopened SQLite with matching bars and reducer checkpoints. The independent Decimal verifier checked every input, frame prefix, origin total, advancing visible draw and final 310 bars. All six reconnects in each run resumed, and live chart updates continued through the delayed history response. The journal tests cover rejection of overlapping appends, a discontinuity, interruption during an append and whole-batch recovery.

Both builds and type checks passed, including explicit server ops compilation, aggregation contract verification and Ruff checks. The frontend build retained its chunk-size warning. All 54 selected server tests and 205 selected frontend tests passed. Seven altered traces were rejected, covering transaction order, early commit, premature frame, incorrect delta, invalid timer gap, missing SQL acknowledgement and wrong chart close. Three earlier burst reports reproduced byte for byte. All disposable SQL containers were removed.

The aligned server base `56d680c21fbccd81ceab3122c0c6dabfc7e273f6` advanced to `86f8c7ce901ed4d681b297b1f34b650f56aec9d9`. Changes cover ops/g06b chart.ts, run.py, writer.mjs, writer.ts and tests/g06b-journal.test.ts. Frontend base `ed95ad74f5927d00278f143edc9d10eaaadc6daa` supplied the chart build. Commit `0e7b85f36433609cb5151e7810e4ee8946ff9cee` updates scripts/g06/verify-chart-trial.py. Both repositories publish the experiment on dev and main. To use the inline control, select burst instead of writer in the private launcher.

## Reproduction

Use the [headed lab prerequisites](06b-durable-live-execution-and-publication.md) with Node 22.23.4. Run from the server checkout. Set FE to the frontend checkout and INPUT to the pinned 664-row fixture. The current harness includes timer diagnostics on all new runs. The private raw captures stay outside Git.

```bash
set -eu
umask 077
trial=$(mktemp -d "$HOME/iq-writer-XXXXXXXX")
(cd "$FE" && VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm exec vite build --outDir "$trial/ui")
for label in burst1 writer1 burst2 writer2; do
  mkdir "$trial/$label"
  cp "$INPUT" "$trial/$label/input.json"
  python3 ops/g06b/run.py "$trial/$label" "$FE" "${label%?}"
  python3 -B "$FE/scripts/g06/verify-chart-trial.py" "$trial/$label"
done
```

## Follow-up

[Writer sync and device activity](06b-disk-profile.md) compares journal stalls with host queues and shared ClickHouse writes.
