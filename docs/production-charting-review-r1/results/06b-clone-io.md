# G06b isolated staging clone and write limits

15 December 2026 · [Prior writeback experiment](06b-writeback.md) · [Measurements and trace digests](g06b-clone-io.json)

## Scope and safeguards

Test Docker's per-container device write bandwidth limit as an alternative to the experimental file scanner. Each fresh clone uses the staging ClickHouse 25.8.16.34 image, two CPUs and 6 GiB memory, the cache sizes, server memory ceiling, concurrency and background pool settings from ops/clickhouse.xml, and the staging execution schema. Check the local image against the running staging image. Recreate the execution table from the repository schema and index migration, explicitly including the staging index granularity. Compare the SHA-256 digest of the resulting ClickHouse table definition with the one read from staging before admitting any executions.

The clone covers the execution table and relevant server settings. It uses private credentials, loopback only, no swap, bounded per-query resources and a disposable database. It contains no copy of shared historical records or unrelated tables. The replay uses the same pinned fixture, six forced reconnects, delayed history page, dedicated writer, FULL commits and SQL reconciliation as the previous trial. It includes a controlled additional load of 35 pairs of inserts and 35 final partition merges, using the buffered table settings. These are synthetic writes. Live collectors and the maintained producer are outside this test.

Run the control without a limit and the candidates with 32 and 64 MiB/s on the clone's RAID1 data device. Verify the private cgroup io.max before and after each trial. The limit covers both synthetic merges and the execution mirror. It excludes the separate journal process. The host, both NVMe devices and shared workloads remain common to the runs. No kernel-wide tuning, shared cgroup change, deployment, restart or migration occurred.

## Measurements

Rolling peaks use completed cgroup samples inside the nominal 250 ms and one-second windows over 111 seconds. A bandwidth limit permits short bursts. Dirty plus writeback includes the clone's file pages waiting for or undergoing writes, sampled through roughly 42 seconds after the last synthetic pair. SQL confirmation delay starts at the journal acknowledgement and ends at the first confirmed mirror cut covering each post-seed execution. It includes backlog. The reservation interval runs from the end of reservation to the start of confirmation for each SQL batch and includes any interleaved worker operations. Chart latency starts at scheduled receipt and ends at the next browser animation callback after a focused chart draw covering that row. This is a presentation proxy. Distributions in the JSON report median, p95, p99 and maximum.

| Limit | Clone writes MiB | Peak 250 ms MiB | Peak 1 s MiB | Peak / final dirty and writeback MiB | Shared SQL peak 250 ms MiB |
|---|---:|---:|---:|---|---:|
| None | 170.96 | 34.19 | 34.32 | 34.16 / 0.93 | 96.82 |
| 32 MiB/s | 170.11 | 10.68 | 34.48 | 34.19 / 0.81 | 201.73 |
| 64 MiB/s | 170.94 | 19.2 | 47.11 | 47.09 / 0.52 | 105.94 |

| Limit | SQL confirmation p50 / p95 / p99 / max, ms | Executions waiting ≥1 s | Peak lag upper bound, rows | Reservation p99, ms | Merge p95, ms |
|---|---|---:|---:|---:|---:|
| None | 489 / 640 / 729 / 856 | 0 | 157 | 441 | 7 |
| 32 MiB/s | 517 / 1230 / 1368 / 1536 | 279 | 219 | 1087 | 7 |
| 64 MiB/s | 483 / 676 / 832 / 1176 | 27 | 126 | 551 | 8 |

| Limit | Callback p50 / p95 / p99 / max, ms | Below 100 ms | Callback p95 during history delay, ms |
|---|---|---:|---:|
| None | 48 / 81 / 108 / 231 | 3830 of 3,926 | 71 |
| 32 MiB/s | 46 / 71 / 112 / 222 | 3878 of 3,926 | 67 |
| 64 MiB/s | 46 / 72 / 79 / 270 | 3911 of 3,926 | 69 |

## Decision

**Keep shared staging uncapped. G06 remains open.** The 32 MiB/s limit reduced peak quarter-second writes by 69%, but the mirror took at least a second to confirm 279 executions, and chart p99 reached 112 ms. At 64 MiB/s the quarter-second peak fell 44% from control and the chart reached 79 ms p99. Still, 15 callbacks missed 100 ms and the slowest took 270 ms. SQL confirmation p99 rose from 729 to 832 ms. The largest one-second write volume and dirty page peak were both higher than control. All three finished below 1 MiB of dirty and writeback pages.

One accepted replay per variant cannot establish causation. Shared ClickHouse activity varied, and five of the five slow WAL syncs in the 64 MiB/s run overlapped shared writes of at least 100 MiB/s using the earlier fixed-window measure. The next comparison should alternate uncapped and 64 MiB/s runs with comparable background pressure and track both callback misses and SQL confirmation tails. A limit applied to the entire container affects foreground persistence as well as background work. These trials cannot establish live collector safety or maintained-path latency.

## Acceptance evidence and exclusions

In each accepted run all 3,984 execution rows reconciled exactly in the clone. The journal reopened with the same bars and reducer checkpoints. The independent Decimal checks passed for all execution fields, wire prefixes, financial totals, advancing draws and the released page. All six reconnects resumed and the chart advanced while history was held. Each replay ended at 310 bars. The extra merge workload converged to 35 merged parts containing 9,175,040 rows. The reported lag is an upper bound derived from durable and confirmed cuts.

The first capped launch stopped on a device-only cgroup row before the kernel had reported any I/O. The reader now accepts an empty initial row and rejects a populated row missing its write counter. The first 64 MiB/s capture had two sampling gaps of 79.43 and 67.49 ms, exceeding the existing 50 ms guard. Its hashes and gaps are recorded separately. It contributes no performance data to the comparison. The launcher moved the once-per-second storage walk to a single background thread for clone runs. A retry then stopped on a failed directory walk. The final launcher retries a failed walk once and requires a complete result. The accepted 64 MiB/s run used this change. The earlier accepted control and 32 MiB/s runs used synchronous size monitoring. All accepted runs use the same coverage gates.

Server and frontend builds and type checks passed, including explicit ops compilation and the aggregation contract comparison. All 54 selected server tests and 205 selected frontend tests passed. The frontend build retains its chunk-size warning. Ruff, cgroup fixtures and profile controls passed. Checks include stale limits, device mismatch, missing samples, altered schema digest and confirmation timing. Three device reports and three earlier merge reports reproduced byte for byte.

Both repositories began on aligned dev and main. Server `3a27ed41a064e559a6bbdca4b5c527d820cee74c` advanced to `6558b4ef5f72fd73a2a1b92796689710d8d19734` with ops/g06b chart.ts, run.py, clone_io.py and check_clone_io.py. Frontend `eb2dac2bde17be41699b8da080cbc644eef43312` supplied the chart build. Commit `40de39ad2de64e8680e1aa1bea2a6a7f0b31bb22` updates verify-sync-profile.py and check-disk-profile.py. All trial containers were removed and the shared ClickHouse io.max remained empty.

## Reproduction

Use the [device profile prerequisites](06b-disk-profile.md) and Docker cgroup v2 with per-device write bandwidth support. The launcher checks the running staging image, CPU and memory limits and execution schema. Run from the server checkout, setting FE to the frontend checkout and INPUT to the pinned 664-row fixture. Keep captures private. Every run creates and removes its own container.

```bash
set -eu
umask 077
trial=$(mktemp -d "$HOME/iq-clone-XXXXXXXX")
python3 -B ops/g06b/check_clone_io.py
python3 -B "$FE/scripts/g06/check-disk-profile.py"
(cd "$FE" && VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm exec vite build --outDir "$trial/ui")
for mode in clone clone32 clone64; do
  mkdir "$trial/$mode"
  cp "$INPUT" "$trial/$mode/input.json"
  python3 -B ops/g06b/run.py "$trial/$mode" "$FE" "$mode"
  python3 -B "$FE/scripts/g06/verify-sync-profile.py" "$trial/$mode"
done
```

## Follow-up

[Three alternating clone pairs](06b-alternating.md) compare the 64 MiB/s limit with uncapped writes under repeat workloads.
