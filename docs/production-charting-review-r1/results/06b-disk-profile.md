# G06b writer sync and device activity

15 December 2026 · [Earlier writer comparison](06b-writer.md) · [Measurements and SHA-256 digests](g06b-disk-profile.json)

## Scope

Three sequential private replays used the same deterministic six-phase burst fixture and the dedicated writer. Each replay scheduled 3,926 executions after a 58-row seed. A headed Chromium chart processed the G06 stream during a delayed history page and six forced reconnects. SQLite retained WAL, FULL synchronization, the 1,000-page automatic checkpoint policy and separate mirror reservation and confirmation. Every run had a fresh database and a disposable SQL mirror with networking restricted to loopback. The trial never wrote to shared ClickHouse.

The launcher traces fsync and fdatasync in the disposable process tree and keeps only the journal calls from a single writer thread. The verifier matches them against measured transactions, requires a WAL sync in each and excludes open and close work. Linux block statistics come from the capture directory's RAID1 volume and both underlying NVMe devices. A 5 ms sleep targets roughly 5 ms between reads. Scans are sequential. The timer, syscall trace, scheduling and storage sampling add overhead.

For each WAL sync, compare the peak outstanding requests on either physical drive in the preceding 25 ms using the last complete samples at both boundaries. This includes reads and writes in flight. A count of eight is a descriptive marker. Slow means at least 80 ms in a single WAL sync. The spanning window brackets entry and return and therefore covers more time for longer calls. Summed device time includes concurrent requests and may exceed wall time. Callback latency runs from scheduled receipt to the next animation callback after a focused chart draw covering that row. This is a local presentation proxy.

The first run sampled devices alone. Runs two and three also sampled cgroup v2 write counters every fourth scan. System totals include the SQL and history containers. User totals include the writer and browser. Parent and child counters must not be added together. The shared SQL service and both history materializers were observed read-only. No SQL logging, storage settings or shared services were changed.

## Results

| Run | Transactions | Time inside sync | WAL sync p50 / p95 / p99 / max, ms | Callback p50 / p95 / p99 / max, ms | Misses ≥100 ms | Misses overlapping a slow sync before acknowledgement |
|---|---|---|---|---|---|---|
| 1 | 1,909 | 98.05% | 16.20 / 23.26 / 30.69 / 183.18 | 45 / 73 / 97 / 219 | 27 | 11 |
| 2 | 1,926 | 98.02% | 15.94 / 21.00 / 27.61 / 279.04 | 45 / 70 / 124 / 340 | 52 | 41 |
| 3 | 1,944 | 98.11% | 15.73 / 20.35 / 26.38 / 181.31 | 46 / 84 / 184 / 206 | 151 | 96 |

Sync share uses transaction wall time. One transaction can issue multiple syncs. All 25 slow WAL syncs spanned a peak of at least 97 outstanding requests on one device. The preceding 25 ms showed at least eight requests for 15 of 25 slow calls versus 32 of 5,770 ordinary calls with complete lookbacks. Two ordinary calls (11.938 and 8.073 ms) had a sample boundary at least 15 ms stale. Both remain in the latency distribution and are excluded from comparisons. All slow calls had usable coverage.

### Shared writes

The second run prompted a comparison with common boundaries for both classes. Observe 50 ms before through 200 ms after syscall entry, bracketing both boundaries with cgroup samples. Divide bytes by actual interval length, which varied with sampling. The median measured window was 272–275 ms. The third run repeated this comparison. The 100 MiB/s marker is descriptive. All distributions in the accompanying JSON give median, p95, p99 and maximum.

| Run | WAL calls | Shared ClickHouse median MiB/s | Disposable SQL median MiB/s | Shared ≥100 MiB/s |
|---|---|---:|---:|---:|
| 2 | Ordinary | 0.59 | 0.17 | 52 / 1,920 |
| 2 | Slow | 282.74 | 0.10 | 11 / 11 |
| 3 | Ordinary | 0.58 | 0.17 | 32 / 1,942 |
| 3 | Slow | 322.83 | 0.14 | 6 / 7 |

The difference is visible before entry too. Using the last completed group sample at or before entry and a nominal 50 ms lookback, median shared writes were 2,908 and 2,000 KiB before slow calls versus 28 KiB before ordinary calls in both runs. These are host observations. Samples are asynchronous, nearby calls share windows and executions can share one delayed commit. Counters cannot establish which query, merge or writeback caused an individual stall. Shared query and part logs were unavailable. No logging was enabled.

## Decision

**G06 remains open.** Shared ClickHouse write bursts are the leading explanation for the worst stalls. Slow WAL syncs overlapped 148 of 230 callback misses before acknowledgement. The other 82 need separate analysis. A dedicated writer keeps the event loop responsive while the commit remains on the critical path. Keep FULL durability, normal checkpoints and commit-before-publication. Avoid changing shared database scheduling or collector cadence on this evidence alone.

The strongest next comparison is the same workload with the journal on an independent persistent volume and the SQL mirror on its current device. This host has a single mirrored data volume. A different directory on that volume would share both NVMe queues. An alternative on this host is a bounded test of more frequent writeback in a disposable competing writer, leaving shared services alone. No deployment, migration, production storage change or rollback occurred.

## Validation and release record

Each replay reconciled all 3,984 executions in SQL, recovered the reducer checkpoint and 310 bars after reopening, resumed six connections and advanced while earlier history was delayed. Independent checks covered wire prefixes, financial totals, all advancing visible draws and the released page. Callback p95 during the delay was 71 / 73 / 67 ms. No disposable SQL containers remained.

Server and frontend builds, type checks, the explicit ops compilation, aggregation contract and Ruff checks passed. All 54 selected server tests and 205 selected frontend tests passed. The frontend build retains the chunk-size warning. Synthetic device controls covered separation of prior and subsequent writes, incomplete or reordered data, invalid fields, counter rollback and swapped labels. Both previous sync profile summaries reproduced byte for byte.

Both repositories started with aligned dev and main. Server `86f8c7ce901ed4d681b297b1f34b650f56aec9d9` advanced to `51da437d85cf1fe0f39c72eb06eb20d57a81a9e8` with ops/g06b chart.ts, run.py, writer.ts and tests/g06b-journal.test.ts. Frontend `e004042c9bf4e02d9c0ba8d7f519a2aa5dcbcde8` supplied the chart build. Commit `ea0ccfadfe7be6589fec54d1bc75db2b6ce68728` updated scripts/g06/verify-sync-profile.py and added scripts/g06/check-disk-profile.py. Run one preceded the service counters. Run three exercised the final launcher.

## Reproduction

Use the [headed trial prerequisites](06b-durable-live-execution-and-publication.md) with Node 22.23.4, Python 3, strace 6.1 on PATH, the two partition-backed RAID1 members and the staging systemd Docker cgroups named in the launcher. Run from the server checkout. Set FE to the frontend checkout and INPUT to the pinned 664-row fixture. Keep raw counters and traces private. Host activity varies between replays.

```bash
set -eu
umask 077
trial=$(mktemp -d "$HOME/iq-disk-XXXXXXXX")
(cd "$FE" && VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm exec vite build --outDir "$trial/ui")
python3 -B "$FE/scripts/g06/check-disk-profile.py"
mkdir "$trial/capture"
cp "$INPUT" "$trial/capture/input.json"
python3 ops/g06b/run.py "$trial/capture" "$FE" disk
python3 -B "$FE/scripts/g06/verify-sync-profile.py" "$trial/capture"
```

## Follow-up

[ClickHouse writeback and merge synchronization](06b-writeback.md) reports paired counter observations and three isolated merge workloads.
