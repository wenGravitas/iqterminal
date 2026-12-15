# G06b ClickHouse writeback and merge synchronization

15 December 2026 · [Device profile](06b-disk-profile.md) · [Aggregate measurements and digests](g06b-writeback.json)

## Passive observation

The shared ClickHouse container on staging used the same RAID1 data volume as the private journal. File pages waiting for disk writes accumulated between bursts. Linux reported a 5 s periodic writeback setting and a 30 s dirty expiry setting. A preliminary 90 s counter survey motivated a paired 75 s observation. It combined 3,682 cgroup samples with 71 read-only snapshots of five aggregate system.events counters. No queries read financial records. The following table includes all one-second intervals with more than 20 MiB attributed to that container on the data volume.

| Offset, s | Device writes, MiB | Dirty page change, MiB | Peak in writeback, MiB | ClickHouse file write counter increase, MiB |
|---:|---:|---:|---:|---:|
| 6.08 | 78.80 | −75.73 | 32.20 | 0.06 |
| 27.09 | 80.90 | −75.69 | 42.54 | 1.86 |
| 47.09 | 66.07 | −63.32 | 26.79 | 0.01 |
| 53.10 | 37.57 | −35.89 | 20.04 | 0.05 |

Device writes tracked decreases in dirty pages much more closely than contemporaneous changes in WriteBufferFromFileDescriptorWriteBytes. This supports delayed writeback as a contributor. The counters have different scopes and sampling times. They cannot identify a specific table, establish which process initiated a flush or prove that a particular merge triggered a stall.

## Controlled replay

Use the [writer trial](06b-writer.md) and [disk profile](06b-disk-profile.md) with one additional synthetic MergeTree table in the disposable database. Insert two 1 MiB blocks of consecutive UInt64 values per partition every two seconds, starting at second one. Request a final merge of that partition, leaving more than 40 seconds after the last pair for delayed writes. Each run must finish with 35 active merged parts and 9,175,040 synthetic rows. The synthetic rows are isolated from the chart executions. All table settings apply only to the newly created test table.

The buffered control uses the default zero threshold. The paced variant sets min_compressed_bytes_to_fsync_after_merge to 1 MiB. Both use the same journal, FULL synchronization, private SQL mirror, separate acknowledgement transactions and pinned chart input. The private SQL cgroup includes the synthetic table and the mirror. Shared ClickHouse activity continues independently.

Use 444 consecutive quarter-second windows over the first 111 seconds. Boundaries use the last complete cgroup sample at or before each scheduled time. Rolling peaks use all sampled starts with a full 250 ms available. The final sample at or before each end can omit a partial interval. Values measure cgroup write accounting. They do not measure device service time.

The third variant keeps the buffered table settings. Roughly every 40 device samples, the private launcher looks only inside the synthetic table's resolved store directory. For each newly published large part file it requests Linux SYNC_FILE_RANGE_WRITE once. This asks for writeback without waiting for completion. It does not guarantee persistence or replace any fsync, commit, acknowledgement or SQL reconciliation. The launcher restricts this probe to the fresh disposable database and caps it at 105 files. The verifier requires 70 input files and 35 merge outputs. The experiment depends on the pinned Linux and ClickHouse file layout. Do not apply a file scanner to the shared database.

## Results and decision

| Mode | Private writes MiB | Rolling peak MiB | Windows over 4 MiB | Median / p95 merge ms | Chart p50 / p95 / p99 / max ms | Below 100 ms |
|---|---:|---:|---:|---|---|---:|
| Buffered | 170.8 | 21.37 | 9 | 4 / 6 | 47 / 82 / 136 / 234 | 3,812 of 3,926 |
| Merge fsync | 169.7 | 33.66 | 4 | 227 / 310 | 49 / 90 / 117 / 213 | 3,837 of 3,926 |
| Background | 172.1 | 4.66 | 35 | 4 / 6 | 43 / 74 / 129 / 193 | 3,836 of 3,926 |

**Keep the shared settings unchanged. G06 remains open.** Merge fsync increased median merge time by 223 ms and produced the highest peak. Background writeback distributed the synthetic writes across 35 smaller bursts with similar total volume. Its rolling peak was 78% lower than the buffered control. The 4 MiB counter rose because each scheduled pair plus merge writes about 4 MiB before metadata. The 105 background requests took 0.31 ms at median, 15.55 ms at p95 and up to 18.28 ms. Issuing them can itself stall a caller.

Each variant ran once. Shared ClickHouse rolling peaks varied independently at 73.44, 92.42 and 89.08 MiB. The concurrent workload and time-based windows prevent causal attribution of chart latency differences. All three p99 values exceeded 100 ms. Chart time runs from scheduled receipt to the next animation callback after a focused chart draw. The replay cannot establish production performance or physical presentation time.

The next useful test is a supported approach to spread writeback on a separate staging clone under representative insert and merge patterns. Include storage queue depth, merge backlog, collector delay, durability and chart latency. The private file probe is a diagnostic only. No kernel changes, shared table changes, collector restarts, migrations or application deployments occurred.

## Acceptance evidence

Each run produced the same 35 active merged parts with 73,443,972 total bytes. Each chart replay reconciled 3,984 execution rows, reproduced all 310 bars and reducer checkpoints after reopening and resumed six forced disconnects. The independent Decimal checks verified execution fields, wire prefixes, financial totals, advancing draws and the released page. Callback p95 during delayed history was 73 / 85 / 69 ms. The disposable containers were removed.

Both builds and type checks passed, including explicit server ops compilation, frontend contract comparison and Ruff checks. The frontend build retains the existing chunk-size warning. All 54 selected server tests and 205 selected frontend tests passed. The disk controls passed, three earlier device reports reproduced byte for byte and eight altered captures were rejected. These covered incomplete or reversed observations, counter rollback, field order, missing or reversed merge batches, wrong threshold and wrong row count.

Server dev and main started at `51da437d85cf1fe0f39c72eb06eb20d57a81a9e8`. Revision `3a27ed41a064e559a6bbdca4b5c527d820cee74c` changes the G06b launcher and chart harness and adds merge-load.ts and observe-writes.py. Frontend dev and main started at `608b5a88ac98dde08c25779f7191a9dd2601e63c`, which supplied the chart build. Revision `da8ae6bb006cfb491606c164a19174e8b9445fbd` updates verify-sync-profile.py and adds verify-writeback.py. The background variant was added after the first two runs. Earlier captures omit the optional hints field. The verifier checks all three modes.

## Reproduction

Use the [disk profile prerequisites](06b-disk-profile.md) on the same storage volume with the pinned ClickHouse version. Run from the server checkout. Set FE to the frontend checkout and INPUT to the pinned 664-row fixture. The observer reads shared aggregate counters only. Each replay launches a fresh private instance. Keep raw counters, traces and chart inputs outside Git.

```bash
set -eu
umask 077
trial=$(mktemp -d "$HOME/iq-writeback-XXXXXXXX")
python3 -B ops/g06b/observe-writes.py "$trial"
python3 -B "$FE/scripts/g06/verify-writeback.py" "$trial"
(cd "$FE" && VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm exec vite build --outDir "$trial/ui")
for mode in buffered paced background; do
  mkdir "$trial/$mode"
  cp "$INPUT" "$trial/$mode/input.json"
  python3 ops/g06b/run.py "$trial/$mode" "$FE" "$mode"
  python3 -B "$FE/scripts/g06/verify-sync-profile.py" "$trial/$mode"
done
```

## Follow-up

[Private staging execution clone](06b-clone-io.md) compares Docker device write limits with an uncapped control and measures SQL confirmation delays.
