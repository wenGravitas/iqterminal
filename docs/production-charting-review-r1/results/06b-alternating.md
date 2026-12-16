# G06b alternating clone write limits

15 December 2026 · [Initial staging clone trials](06b-clone-io.md) · [Paired results and trace digests](g06b-alternating.json)

## Design

Run three consecutive pairs, uncapped then 64 MiB/s each time, using the final launcher from the initial trial throughout. All six runs use fresh private staging execution clones on the same host. The original trial that motivated this follow-up is excluded from all six measurements. Each replay uses the same pinned fixture, 58 bootstrap executions, 3,926 scheduled executions, 35 synthetic partition merges, six forced reconnects and delayed earlier history. Docker caps apply only to the private ClickHouse container. The journal and shared services have no trial limit. All runs keep the same FULL commit-before-publication contract.

The comparison reruns the chart, disk and clone verifiers on the original private captures. It checks matching image, execution schema, device, merged parts, execution IDs and relative arrival times. It rejects repeated capture digests, incorrect policy order and overlapping scheduled periods. Digests in each JSON row are for chart.json, disk.json and sync.log in that order. Arrays of four latency measurements are median, p95, p99 and maximum in milliseconds. Each pair and each pooled comparison lists the control first.

Callback latency starts at scheduled receipt and ends at the next browser animation callback after a focused chart draw covering the execution. This is a local presentation proxy. SQL delay starts at the durable journal acknowledgement and ends at the first SQL confirmation covering the row. The write peak is the maximum clone cgroup volume in a rolling 250 ms window. Pooled percentiles use individual execution delays. Consecutive rows can share the same commit, rendering callback and background workload. The three pairs are the relevant repetitions.

### Shared disk activity

Keep every accepted row in the main result. For a secondary comparison, match each execution with the same scheduled execution in the other run of its pair. Retain the match only when both runs have shared ClickHouse writes below 100 MiB/s around that arrival. This uses the threshold from the earlier device profile and a fixed window from 50 ms before to 200 ms after scheduled receipt, bracketed by completed cgroup samples and normalized by actual elapsed time. The selection is independent of observed callback duration. Other sources of contention can remain.

## Results

| Pair | MiB/s | Clone peak MiB | Shared peak MiB | Chart p95 / p99, ms | Misses ≥100 ms | SQL p95 / p99, ms | SQL waits ≥1 s |
|---|---|---:|---:|---|---:|---|---:|
| 1 | Uncapped | 34.07 | 118.86 | 81 / 98 | 34 | 783 / 867 | 1 |
| 1 | 64 | 25.59 | 90.16 | 77 / 144 | 62 | 696 / 971 | 16 |
| 2 | Uncapped | 34.16 | 106.83 | 66 / 149 | 55 | 645 / 846 | 0 |
| 2 | 64 | 20.02 | 129.81 | 69 / 76 | 14 | 662 / 786 | 0 |
| 3 | Uncapped | 34.29 | 117.64 | 74 / 111 | 48 | 649 / 737 | 0 |
| 3 | 64 | 25.43 | 137.72 | 71 / 84 | 16 | 632 / 904 | 4 |

| Sample | MiB/s | Rows | Chart p50 / p95 / p99 / max, ms | Below 100 ms | SQL p50 / p95 / p99 / max, ms |
|---|---|---:|---|---:|---|
| All | Uncapped | 11,778 | 44 / 74 / 111 / 232 | 98.84% | 498 / 687 / 846 / 1003 |
| All | 64 | 11,778 | 44 / 71 / 91 / 326 | 99.22% | 480 / 666 / 929 / 1163 |
| Matched lower activity | Uncapped | 11,536 | 44 / 72 / 94 / 132 | 99.38% | 498 / 681 / 846 / 941 |
| Matched lower activity | 64 | 11,536 | 44 / 71 / 87 / 178 | 99.55% | 479 / 663 / 904 / 1163 |

## Decision

**Keep shared staging uncapped. G06 remains open.** The 64 MiB/s cap lowered peak clone writes in each pair by 25%, 41% and 26%. Chart misses fell in two pairs but increased from 34 to 62 in the first. Pooled misses fell from 137 to 92, a 33% reduction. The worst callback increased from 232 to 326 ms. SQL confirmations taking at least a second rose from one to 20 executions. Peak mirror lag upper bounds increased in all three pairs (144 to 156, 155 to 156 and 129 to 152 rows).

The shared write threshold was crossed around 144 uncapped arrivals and 109 capped arrivals. The matched subset retains 11,536 executions per condition. Chart misses fell from 71 to 52, but SQL waits of at least a second rose from zero to 14. The chart p99 difference narrowed from 20 to 7 ms. The observed reduction in clone write bursts is consistent. The chart benefit varies with the run and the SQL tail carries risk. These same-host, fixed-order trials cannot establish live collector reliability or predict performance under a full staging workload.

The next useful experiment is to isolate synthetic background merges in a separately limited ClickHouse container while keeping the execution mirror uncapped. Compare against an identical two-container control to isolate the policy effect. Keep shared ClickHouse, the existing data and collector durability unchanged. This would test separation of workloads before considering any production design change.

## Validation and release

All six consecutive runs passed the original financial, sampling and coverage checks without retries or exclusions. Each reconciled 3,984 execution rows including the seed, reproduced the checkpoint and all 310 bars after reopening, passed the independent Decimal prefix and visible chart checks, and resumed six forced socket interruptions. The chart advanced during delayed history with callback p95 ranging from 55 to 70 ms. All six clones produced 35 merged parts containing 9,175,040 synthetic rows each. Shared collector and SQL admission identities held at the health checks. Collector overflow counters stayed at 83 perpetual and one spot. Sampled materializer failures were zero. Disposable containers were removed and the shared ClickHouse io.max remained empty.

Both repositories started with aligned dev and main. Server `6558b4ef5f72fd73a2a1b92796689710d8d19734` supplied the unchanged launcher. Frontend `cb47aed94af07b95b7e29b2b67211d8e701f2c8b` supplied the chart build. Commit `95153b71285a1ba3994d4a1672c3032bac6bdef9` adds scripts/g06/compare-clone-trials.py and scripts/g06/check-clone-comparison.py. Evidence includes this report, its JSON and the link from the prior trial. No runtime application, staging service or historical data changes were made.

The aggregation contract check, clone and device controls, Ruff, frontend type check and build, and all 205 selected frontend tests passed. The existing frontend chunk-size warning remains. Comparison controls check latency pooling, paired selection, policy order, identity drift, duplicate traces, incomplete pairs, overlapping time ranges and missing or reordered executions.

## Reproduction

Use the [initial trial prerequisites](06b-clone-io.md), the pinned 664-row INPUT and a matching FE checkout. Run from the server checkout. The single process loop keeps the trials sequential and validates each capture before starting the next. Keep raw inputs and captures private.

```bash
set -eu
umask 077
trial=$(mktemp -d "$HOME/iq-alternating-XXXXXXXX")
(cd "$FE" && VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm exec vite build --outDir "$trial/ui")
python3 -B "$FE/scripts/g06/check-clone-comparison.py"
set --
for pair in 1 2 3; do
  for mode in clone clone64; do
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

## Follow-up

[Separate background and execution containers](06b-split-io.md) compares a background-only cap with an uncapped two-container control.
