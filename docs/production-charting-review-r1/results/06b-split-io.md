# G06b separate background writes and execution persistence

16 December 2026 · [Prior one-container trial](06b-alternating.md) · [Paired measurements and trace digests](g06b-split-io.json)

## Scope and design

Test whether limiting synthetic background writes alone can reduce chart latency while protecting SQL confirmation. Run three consecutive pairs. Each pair starts with both private ClickHouse containers uncapped, followed by a fresh pair of containers with the background container limited to 64 MiB/s. The execution mirror and journal remain uncapped throughout. The two-container control isolates the change in bandwidth policy. A comparison with yesterday's one-container timings would also reflect different host activity and available resources.

The launcher verifies the execution schema and ClickHouse image against staging. Each private container gets the same clone settings, two CPUs, a 6 GiB memory ceiling and its own temporary data directory. Both use a loopback-only network namespace. The mirror listens on port 8123. Only the synthetic table is created on port 8124. Both services use the same host RAID1 device. Verify separate cgroups, the policy at both ends of each run, and the absence of the other workload's table in each server. Remove both containers when the trial ends.

The additional traffic comprises two 1 MiB inserts per partition and one final merge, repeated 35 times. The policy covers those synthetic inserts and merges. It does not separate internal merges of the executions table or move any shared staging work. Both variants retain the same pinned fixture, durable journal with FULL synchronization, private SQL reconciliation, earlier history delay, six forced reconnects and independent financial checks.

## Measurement

Each replay starts with 58 bootstrap executions and measures 3,926 scheduled rows. Chart latency runs from scheduled receipt to the next animation callback after a focused chart draw covering that row. This is a local presentation proxy. SQL confirmation delay starts at the durable journal acknowledgement and ends at the first confirmed SQL cut covering that row. The columns headed peak MiB use rolling 250 ms cgroup write volumes. Shared SQL is the separate staging ClickHouse service. The six results below appear in run order.

Pooled percentiles use individual row timings. For the secondary comparison, keep the same scheduled execution in both members of a pair only when shared ClickHouse writes averaged below 100 MiB/s in both windows from 50 ms before to 200 ms after scheduled receipt. The windows are bracketed by completed cgroup samples. They do not depend on observed latency. Both analyses follow the prior trial's method. Executions can share a commit, browser callback and background burst, so the three pairs are the relevant repetitions.

## Results

| Pair | Background MiB/s | Merge container peak MiB | Shared SQL peak MiB | Chart p95 / p99, ms | Misses ≥100 ms | SQL p95 / p99, ms | SQL waits ≥1 s |
|---|---|---:|---:|---|---:|---|---:|
| 1 | Uncapped | 33.51 | 99.59 | 72 / 97 | 39 | 656 / 775 | 0 |
| 1 | 64 | 18.66 | 91.97 | 77 / 168 | 119 | 642 / 704 | 2 |
| 2 | Uncapped | 33.12 | 91.11 | 78 / 92 | 26 | 786 / 978 | 11 |
| 2 | 64 | 19.66 | 121.96 | 74 / 117 | 62 | 789 / 870 | 15 |
| 3 | Uncapped | 33.12 | 101.28 | 74 / 95 | 27 | 814 / 893 | 2 |
| 3 | 64 | 18.66 | 90.51 | 79 / 105 | 46 | 812 / 987 | 6 |

| Sample | Background MiB/s | Rows | Chart p50 / p95 / p99 / max, ms | Below 100 ms | SQL p50 / p95 / p99 / max, ms |
|---|---|---:|---|---:|---|
| All | Uncapped | 11,778 | 45 / 75 / 95 / 367 | 99.22% | 518 / 783 / 952 / 1191 |
| All | 64 | 11,778 | 46 / 77 / 118 / 350 | 98.07% | 516 / 762 / 891 / 1384 |
| Matched lower activity | Uncapped | 11,356 | 45 / 73 / 92 / 256 | 99.57% | 518 / 775 / 904 / 1191 |
| Matched lower activity | 64 | 11,356 | 46 / 73 / 97 / 350 | 99.09% | 517 / 762 / 891 / 1384 |

## Decision

**Reject the 64 MiB/s background cap for rollout. G06 stays open.** Peak background writes fell 41–44% in every pair, while the capped runs missed 100 ms more often in all three pairs. Pooled chart misses increased from 92 to 227. Of these, 68 and 87 respectively had already missed at journal acknowledgement. The remaining 24 and 140 crossed the threshold later. This classification does not isolate a browser or transport bottleneck because a commit just inside budget can leave very little time for delivery.

The capped runs had greater exposure to shared writes (308 scheduled rows versus 134). Removing both members of each affected match narrowed the p99 difference to 5 ms, but misses still increased from 49 to 103. SQL confirmation p99 improved from 952 to 891 ms overall, while the number of waits of at least one second increased from 13 to 23. Peak write volume alone was a poor guide to end-to-end chart responsiveness in these runs.

These are three fixed-order pairs on a shared device. They do not prove the cap caused the extra delay. The experiment also cannot determine whether splitting the real database would improve performance. Production collectors, the maintained product path and live trading are outside this isolated workload. Avoid introducing a second shared database or changing storage policy based on these results.

Further work should return to directly measuring initial and earlier-history loading, including the repeated full-window CVD work identified in G07. Keep the outstanding G06 latency gate visible independently. The 100 ms target is still missed and no durability guarantee was relaxed.

## Validation and release

All six consecutive runs passed the original coverage and timing checks without retries or exclusions. Each reconciled 3,984 execution rows in SQL and reopened the same journal bars and reducer checkpoints. The independent Decimal checks passed for the input fields, wire prefixes, financial totals, advancing draws and released page. All six reconnects in each replay resumed. All runs reached 310 bars. Chart updates continued through delayed earlier history. During that delay the uncapped callback p95 values were 165, 71 and 64 ms and the capped values were 66, 67 and 71 ms. Each synthetic database ended with 35 active merged parts and 9,175,040 rows. No trial containers remained and shared ClickHouse io.max was empty.

One shared collector health request returned HTTP 503 after the first pair. The immediate recheck and 25 additional periodic checks passed. The HTTP error body was not captured and its cause is unknown. The sampled collector identities and SQL admission identity held, overflow counters remained 83 perpetual and one spot, and sampled materializer failures stayed at zero. These point checks cannot establish continuous collector availability.

Both repositories started with aligned dev and main. Server `6558b4ef5f72fd73a2a1b92796689710d8d19734` advanced to `123f715c56ac42edb23d5c77b28ce6c27700335a` with ops/g06b/run.py and merge-load.ts. Frontend `507d487f38e3f285021464464108e64f6f06d2ed` supplied the chart build. Commit `ba2e69e37e18c4b9cd53e000b255dd628340db93` updates check-disk-profile.py, compare-clone-trials.py and verify-sync-profile.py. Only the private launcher and verification tooling changed. Shared services, collector cadence, historical data and retention were unchanged.

Both builds, type checks, explicit server ops compilation, aggregation contract verification, Ruff, 54 server tests and 205 frontend tests passed. The existing frontend chunk-size warning remains. Controls rejected capped execution persistence, policy drift, different devices, missing counters and invalid limits. Reanalysis reproduced the previous six-run one-container JSON byte for byte.

## Reproduction

Use the [clone prerequisites](06b-clone-io.md) with capacity for two concurrent private ClickHouse instances. Run from the server checkout, setting FE to the paired frontend checkout and INPUT to the pinned 664-row fixture. Keep each raw capture private. In the aggregate JSON, trial refers to the execution mirror, background to the separate synthetic workload and shared to staging. The ordered digests cover chart.json, disk.json and sync.log. Latency arrays show median, p95, p99 and maximum in milliseconds.

```bash
set -eu
umask 077
trial=$(mktemp -d "$HOME/iq-split-XXXXXXXX")
(cd "$FE" && VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm exec vite build --outDir "$trial/ui")
python3 -B ops/g06b/check_clone_io.py
python3 -B "$FE/scripts/g06/check-disk-profile.py"
python3 -B "$FE/scripts/g06/check-clone-comparison.py"
set --
for pair in 1 2 3; do
  for mode in split split64; do
    root="$trial/$pair$mode"
    mkdir "$root"
    cp "$INPUT" "$root/input.json"
    python3 -B ops/g06b/run.py "$root" "$FE" "$mode"
    python3 -B "$FE/scripts/g06/verify-sync-profile.py" "$root" >"$root.json"
    set -- "$@" "$root"
  done
done
python3 -B "$FE/scripts/g06/compare-clone-trials.py" "$@"
```
