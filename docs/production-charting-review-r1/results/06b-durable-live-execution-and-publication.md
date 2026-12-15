# G06b — Durable live execution and publication

15 December 2026 · Isolated feasibility experiment. [G06](06-live-stream-and-history-handoff.md) remains open.

## Question and method

Can a chart advance from committed executions while historical storage catches up? Test one source, Binance perpetual BTCUSDT, and one 12/8 TRev product. Keep the 100 ms local target and the existing production persistence contract unchanged. Compare three paths with the same 10 ms loop sleep and single ordered input.

- **Inline** waits for the real execution INSERT with persistence acknowledgement and an atomic checkpoint file.
- **Journal** commits only to a private SQLite WAL with synchronous FULL. This isolates the cost of the new durable boundary.
- **Mirror** uses that WAL and a serial asynchronous ClickHouse writer. Delay the writer 1.5 s, suppress its first successful acknowledgement, reopen the journal and require exact database readback before advancing the historical cursor.

The live cursor advances after a successful transaction containing exact normalized rows and a checksummed head. The existing formation kernel consumes those rows in order. Changed bars travel over a loopback WebSocket to a minimal canvas in headless Chromium. Derived product files stay outside this path. Reopening and replaying the journal must reproduce all rows, bars and the kernel checkpoint. Both SQL paths require the exact row count and field-by-field reconciliation before teardown.

Use the same pinned 664 aggregate trades as the G06 persistence profile, IDs 3628155196–3628155859, spanning 32,395 ms. Shift trade times to each run's start, model local receipt and event times from the shifted schedule, and include wait for the next ingestion turn. Each execution is charged to the first drawn cursor covering it. The next animation callback after drawing is a timing proxy. These same-host millisecond clocks cannot measure physical presentation, exchange delay or latency in the full IQTerminal client. Trials reuse the trace, so they do not represent independent market samples.

## Results

[Per-run quantiles, counts and SHA-256 digests](g06b-durable-live.json). Forward ran mirror, journal, inline. Reverse ran inline, journal, mirror in a fresh container. Values are nearest-rank milliseconds. Commit is per batch. Other latency columns start at scheduled receipt and weight each execution once.

| Order | Path | Commit p50 | Durable p95 | Draw p95 | Next callback p50 / p95 / p99 / max | Below 100 ms |
| --- | --- | ---: | ---: | ---: | --- | ---: |
| Forward | Mirror | 14.03 | 45 | 47 | 35 / 63 / 79 / 92 | 664/664 |
| Forward | Journal | 13.20 | 40 | 45 | 33 / 60 / 66 / 151 | 662/664 |
| Forward | Inline | 311.94 | 650 | 652 | 491 / 667 / 766 / 822 | 0/664 |
| Reverse | Inline | 314.37 | 655 | 657 | 445 / 663 / 670 / 724 | 0/664 |
| Reverse | Journal | 13.45 | 38 | 42 | 34 / 57 / 66 / 151 | 663/664 |
| Reverse | Mirror | 13.17 | 39 | 46 | 34 / 63 / 69 / 101 | 663/664 |

In each mirror run, the browser covered 21 executions before history first advanced. SQL confirmation p95 was 646 / 655 ms. The backlog peaked at 68 / 77 rows and drained 397 / 379 ms after the final send. Durable local admission let the chart progress independently. Historical reads must still respect the slower SQL cursor.

An exploratory run before the matched trials used a 25 ms inline control, no lost acknowledgement and only final browser parity. Its mirror covered 663/664 below 100 ms with a 174 ms maximum. It is excluded from the matched results. Sporadic storage stalls remain material even without a mirror.

## Financial and recovery evidence

The independent Python Decimal reducer rebuilt all 1,145 captured frame prefixes from validated source fields across the six matched paths. All 23 fields agreed for every bar, including open bars, execution boundaries, extrema and both cumulative deltas. Each path finished with 50 bars, 664 trades, volume 60.62, quote volume 2744817.3289, delta 1.034 and quote delta 46694.3477. The verifier rejected changed side, changed intermediate quote delta, missing final acknowledgement and send before commit in each run.

The journal binds one epoch, source and starting ID. Exclusive ownership, canonical fixed precision and exact notional, contiguous IDs, nondecreasing execution times, a rolling hash and SQLite integrity checks guard recovery. Admission stops at 2,000 unmirrored rows, 20,000 retained rows or 32 MiB of serialized batch bodies. Input batches are bounded to 1,000 rows and 1 MiB. The runner samples total capture storage once per second with a 1,800 MiB stop and limits the replay to 240 seconds.

Before submitting SQL the journal records the reserved end ID durably. On restart only exact positive readback advances an outstanding reservation. A missing or conflicting result stops the writer, including a crash between reservation and submission. No blind resend. A safe way to resolve proven absence is still needed. The two real lost-ack trials passed, as did process kills immediately after local commit and after reservation, injected transaction abort, corruption, contention, malformed input and a blocked writer at capacity.

## Decision

**Proceed to an isolated integration trial. Keep the 100 ms target and leave G06 open.** Use the real G06 subscription and foreground chart with a private shadow source, then measure normalized receipt to presentation under concurrent history loading, reconnects and burst traffic. Require a consistent snapshot at the historical cursor plus a contiguous journal suffix through the live cursor. Reject gaps and epoch changes. Verify exact historical convergence before any handoff.

The prototype keeps the whole bounded log and reducer in memory during replay and uses synchronous SQLite calls on the event loop. Sustained backlog, compaction, durable directory creation, power loss, disk failure, recovery after history loss, multi-owner failover and slow consumers need separate proof. Process kills cover only process failure. A faster laboratory result alone cannot change which store owns production truth.

## Reproduction and change record

Both branches started from aligned dev and main. Frontend base `6dff37e0a6789056c116ca3dbad7112d6a4e0dae` supplies Playwright and the unchanged G05 oracle. Frontend additions are this report, its JSON, the G06 link and two scripts below. Server base `27044629fd5933873c6f0b6ad072a75ceb3b12fb`, experiment `9204790436b7ded11dd7be755f9366daa53660b2`, adds `ops/g06b/{journal.ts,replay.ts,run.py}` and `tests/g06b-journal.test.ts`. The first matched run used the private forward launcher before adding order selection, capture directory guards and formatting. The second used reverse selection. Neither checkout changes application code.

Use Node 22.23.4 (experimental node:sqlite), Python 3.11, Chromium 149.0.7827.55 at /usr/bin/chromium, both installed workspaces and the local clickhouse/clickhouse-server:25.8.16.34 image. Run from the server checkout as an unprivileged user with local Docker access and noninteractive sudo for nsenter. The launcher creates a disposable network-disabled container limited to 1 CPU and 1536 MiB. It joins only that network namespace and drops privileges before starting Node. Use a fresh owner-only directory for each order. The exact private input is required. Raw captures stay outside source control.

```bash
# FE is the frontend checkout. INPUT points to the pinned G06 input.json.
set -eu
umask 077
for order in forward reverse; do
  capture=$(mktemp -d "$HOME/g06b-$order-XXXXXXXX")
  cp "$INPUT" "$capture/input.json"
  python3 ops/g06b/run.py "$capture" "$FE" "$order"
  python3 -B "$FE/scripts/g06/verify-durable-live.py" "$capture" > "$capture/report"
  python3 -B "$FE/scripts/g06/check-durable-live.py" "$capture"
done
```

Validation passed for the shared aggregation contract check, server typecheck and build, explicit NodeNext typecheck of both experiment TypeScript files and Ruff on all three Python scripts. The aggregation, stream, formation-store, execution-commit-journal and G06b tests passed 226 with three disabled by default. All three passed separately with IQ_SHARED_DEMAND=1. The two Python control suites passed 5/5 each. Both matched browser runs passed all financial and SQL checks.

**Release and rollback.** No deployable change. Private staging remains on slot 4181, release `452acfac3061b4259d158d6d26c4d432022636d5-8aad3373ab5303602ae3decb3dc919ad20a2a67d-diag`. Pre/post guards verified the same collectors and SQL admission service, live intake and healthy materializers. No changes to cadence, history, shared routes or retention. Disposable containers were removed. To discontinue the experiment, stop running the launcher. No production migration or rollback is required.
