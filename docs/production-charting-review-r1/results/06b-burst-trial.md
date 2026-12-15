# G06b — Burst replay and interrupted subscriptions

15 December 2026 · [Earlier headed chart experiment](06b-durable-live-execution-and-publication.md) · [Measurements and trace digests](g06b-burst-trial.json)

## Scope

This is a deterministic stress workload on the real IQTerminal chart, worker and G06 WebSocket protocol. A private adapter constructs the catalogue, snapshots and patches over committed local rows. The collector, shared SQL service and deployment network are outside the experiment. Chromium runs headed in an authenticated Xvfb session. Each advancing chart draw must have focus and include the latest index in the visible range. The next animation callback is a presentation proxy. These measurements do not establish physical display latency or live venue performance.

Each run transforms the same pinned 664 BTCUSDT perpetual aggregate trades into a synthetic 3,984-row sequence under a separate epoch. Shift aggregate and trade IDs into disjoint ranges. Replay at 1×, 4×, 2×, 4×, 2× and 1×, rounding offsets down to milliseconds with 100 ms between phases. Carry the 12/8 reducer across boundaries, including the artificial price moves between repetitions. There are 58 bootstrap rows and 3,926 measured executions over 111,055 ms. Each variant uses a fresh database. Results are ordered, single-host observations over repeated inputs.

As in the earlier trial, withhold three closed bars, invoke the panel's earlier-history command and delay the response by at least 5.5 seconds while live updates continue. Return to present after seven seconds. Destroy the socket before admitting the batch covering zero-based execution 301 of each phase. Check for exactly six reopens, one initial snapshot, contiguous patch coverage and final SQL convergence. Include the interruptions in the reported distribution.

## Changes under test

1. **Control** uses the original 250 ms resume delay and separate SQL confirmation and reservation transactions.
2. **Fast resume** uses 20 ms for an unexpected loss (WebSocket 1006) with an accepted pin and no other resumable disconnect for five seconds on that subscription. Explicit server closes and repeated drops retain 250 ms. A failed resume still requires HTTP reconciliation. The worker never advances an unvalidated revision.
3. **Joint commit** also lets the disposable journal confirm one acknowledged SQL batch and reserve its successor in one SQLite FULL transaction when rows are waiting. Chains end after at most eight writes. On reopen, an unresolved reservation requires exact positive readback, even if the process died before submitting the reserved range. An absent row still needs operator resolution. This option is restricted to the isolated harness.

## Timing definitions

Nearest-rank quantiles weight each execution once. Scheduled receipt uses the modeled trade time. Admission wait ends just before normalization, and append time starts after normalization and includes the synchronous journal commit. The durable timestamp precedes formation and publication. Reopen time ends at the server's WebSocket upgrade request. Trigger callbacks measure the execution selected for each forced interruption through the chart callback.

Each miss at or above 100 ms is assigned once. First count executions already late at local commit. Next count those whose scheduled receipt to durable interval intersects a forced outage. The remainder crossed the budget later. These categories describe timing overlap and do not establish causality. Mirror overlap sums synchronous SQL bookkeeping time inside admission waits of at least 20 ms. Concurrently waiting executions can count the same interval.

## Findings

**Retain the shorter first resume. Keep joint commit experimental. G06 stays open.** Each run finished with all 310 bars after the delayed page merged and six reconnects. All values in the timing columns are milliseconds.

| Path | Callback p50 / p95 / p99 / max | Below 100 ms | Reopen range | Six trigger callbacks | Admission wait p95 | Durable p95 |
| --- | --- | ---: | --- | --- | ---: | ---: |
| Control | 45 / 73 / 95 / 306 | 3,889 | 251–252 | 300, 306, 295, 293, 265, 263 | 34 | 55 |
| Fast resume | 46 / 74 / 99 / 215 | 3,916 | 21–67 | 117, 56, 45, 43, 32, 45 | 33 | 57 |
| Joint commit | 46 / 69 / 92 / 229 | 3,901 | 21–56 | 34, 73, 30, 61, 36, 30 | 26 | 46 |

The clearest improvement was at the interruption itself. For fast resume, all six triggers improved and five met the budget. Its overall p95 was one millisecond slower. Across the three runs, 97 / 97 / 98 executions completed during the delayed response, with callback p95 of 63 / 66 / 58 ms. The next advancing draw with the page included occurred 30 / 117 / 87 ms after release.

| Path | Already late at commit | Overlapped outage | Other late callbacks | Waits ≥20 ms | Total wait for those rows | Mirror overlap | Peak lag upper bound |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Control | 14 | 21 | 2 | 865 | 24,937 ms | 11,453 ms | 126 rows |
| Fast resume | 8 | 1 | 1 | 812 | 23,521 ms | 10,540 ms | 127 rows |
| Joint commit | 23 | 0 | 2 | 573 | 14,893 ms | 1,839 ms | 139 rows |

The third run combined 307 pairs of bookkeeping writes. It reduced overlap substantially. Yet seven batches contributed 23 rows already late at commit, and one append transaction took 164 ms. The fast-resume-only run also saw a 202 ms transaction. Storage stalls remain intermittent. With one run per variant, differences in stall frequency cannot establish a causal effect. Next isolate commit time by measuring WAL checkpoint work, sync latency and event-loop delay over repeated runs before changing the durability path.

## Validation

- The independent Python Decimal reducer rebuilt all prefixes. It checked the financial wire fields, running totals, chart OHLCV, timestamps, execution boundaries and closed state. The three runs covered 3,786 advancing draws and 3,825 stream frames. A separate exact SQL comparison covered all 3,984 rows per run in chunks of at most 500, using each run's own timestamps. Journal reopen reproduced the reducer checkpoint.
- Each final result had volume 363.72, quote volume 16468903.9734, delta 6.204 and quote delta 280166.0862. Nine negative controls rejected a missing handoff, invalid reconnect time, invalid admission time, offscreen tail, missing final SQL acknowledgement, altered quantity, changed wire totals, altered intermediate price and missing merged history.
- The verifier reproduced both previous durable replay reports and all three previous headed comparisons. Its optional oracle observer copies the current member after each execution to avoid repeatedly reducing the same prefix.
- This remains an isolated replay. The measured improvement warrants a private real-source trial with the full maintained producer. The results cannot certify shared infrastructure, a physical display, sustained power-loss recovery or a universal sub-100 ms bound.

## Reproduction

Use the [headed trial prerequisites and fixture](06b-durable-live-execution-and-publication.md). Work from the server checkout. The capture directory must be owner-only and contain only the pinned input. A private sibling directory named ui holds the static build. Rebuild the isolated frontend for each variant. Set MODE to burst with the control frontend, burst with the updated frontend, then handoff with the updated frontend. Use the updated verifier on all three traces.

```bash
set -eu
umask 077
trial=$(mktemp -d "$HOME/iq-burst-XXXXXXXX")
mkdir "$trial/capture"
cp "$INPUT" "$trial/capture/input.json"
(cd "$FE" && VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm exec vite build --outDir "$trial/ui")
python3 ops/g06b/run.py "$trial/capture" "$FE" "$MODE"
python3 -B "$FE/scripts/g06/verify-chart-trial.py" "$trial/capture"
```

The runner uses loopback only, a disposable ClickHouse container and fresh authenticated Xvfb. It keeps the 240 s timeout, sampled 1,800 MiB storage stop, one CPU and 1,536 MiB container limit. Local journal limits remain 20,000 retained rows, 32 MiB of serialized batch bodies and 2,000 unmirrored rows. Raw data and display credentials stay outside source control.

## Change record and rollback

Both checkouts began aligned on dev and main. The frontend control was `b8ed72752ed4138cb0b6ddfe1684a089cad0286a`. Frontend `3239dd714168312f23ab329ee6a278e62574753d` updates product-stream.ts, its tests, trev_oracle.py and the two G06 verification scripts. Server `9637813118606bad9b64aec2f10987160596ddc6` builds on `f39a77baf8516b7cab0e60485abb72b1ed0cb0f6` and changes only the G06b chart, journal, launcher and journal tests. The control and fast runs preceded the joint-commit option and used the original single-batch drain. The combined run used the final bounded chain.

Frontend and server builds, both type checks, the explicit ops type check, aggregation contract check and Ruff passed. All 205 selected frontend and 49 selected backend tests passed. Coverage includes repeated loss, cancellation, overload, resume failure, lost SQL acknowledgement, the eight-write cap and process death between confirmation and next submission. The frontend build retained its chunk-size warning.

No shared deployment or migration occurred. The collector and SQL admission identities stayed unchanged, both collectors remained live at the guard checks and materializer checks passed. The disposable containers were removed. The frontend retry can be rolled back independently by restoring the prior product-stream.ts and its tests. The journal experiment is inactive unless explicitly selected.

## Live follow-up

[Journal sync profile and private live shadow](06b-sync-profile-and-live-shadow.md) reports the checkpoint comparison and genuine public-feed timing. G06 remains open.
