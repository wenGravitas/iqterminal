# G05 — Maintained history

**Partial qualification.** The isolated capture replay and process restart passed. The service allowlist remains empty. No live routing or changes to source retention.

The server feature/g05-formation-store branch adds src/products/formation-owner.ts, formation-store.ts, formation-reader.ts, committed-reader.ts, producer-registry.ts and tests/formation-store.test.ts. Private callers must explicitly supply the source, epoch, canonical anchor and first execution, allowlist, admitted SQL reader, collector checkpoint provider and positive storage and recovery budgets. Only the nine stock Binance BTCUSDT TRev presets on spot and perpetual are eligible. Identical cursors share a committed read. Every execution ID must be contiguous. Coverage gaps, regressions, missing inputs and expired source coverage refuse progress.

The resident reducer writes immutable exact thin pages of up to 500 closed candles with a 4 MiB object cap. A content-addressed checkpoint and manifest precede the exclusive numbered commit. A failed publication fences the writer pending reopen. Old snapshots continue serving their own revisions. Time and ordinal indexes seek to the newest relevant segment. Reads verify hashes, domain, continuity and the existing thin financial validator. The forming candle is separate. Coverage is limited to the observed cursor. No projection or prefix beyond it is implied.

Local server typecheck and build passed. Seven isolated tests passed including concurrent append and pinned pagination, re-open, stale writer, corruption, orphan, uncertain acknowledgement, all nine perpetual presets, committed reader source changes and storage refusal. The live deployment does not serve this namespace. Unqualified retention stops admission at the configured days, space reserve, byte budget or generation limit. No automatic pruning. This implementation keeps old generations and checks all referenced pages on reopen.

The retained opening now has local tests. Live source qualification, certified join, independent projection persistence, materializer and chart integration, operational crash tests, measured retention and one qualified source/spec rollout remain open. No G05 acceptance is claimed.

## Local recovery follow-up

Server f273a0a adds a test only. Eight formation-store tests, typecheck and server build passed. The new test reconstructs six temporary directory states spanning a checkpoint, two segments, manifest and commit. With a torn pending file before any publication step, reopening selected the previous generation. Retrying matched uninterrupted publication including manifest hash, rows, cursor and forming candle. The last state recovered the new commit directly. This checks observable file states. Power loss and abrupt interruption remain untested. See the later clean restart below.

## Approved private restart on 15 December 2026

[Sanitized restart receipt](g05-shadow-restart.json) records server f273a0a and the input, output and manifest digests. The user authorized an isolated producer and restart using the existing 2,000-execution Binance BTCUSDT perpetual capture. IDs 3627338988 through 3627340987 were applied to the 12/8 TRev preset in four durable batches of 500. The epoch binds this shadow to the exact file. The starting point is local to this window and cannot establish earlier canonical ordinals or cumulative values.

Two separate processes independently matched the incumbent CandleAggregator on all 189 closed candles, the forming candle and newest 32 rows, excluding projection fields. Both returned the same product, incarnation, revision 4, cursor, manifest and output hash. The second process performed no append. The producer exited after verification. The isolated directory remains private, with 16 files using 737,622 logical bytes and 778,240 allocated file bytes. Limits were 64 MiB, one day and a 50 GiB free-space reserve. No source query, service restart, route change or pruning was needed. Collector and SQL admission identities and start times matched the pre-deployment record. Both collectors stayed live at all three probes, with unchanged overflow counters of 83 perpetual and 1 spot.

| Single diagnostic sample | Create | Reopen |
|---|---:|---:|
| Open and validate, ms | 16.54 | 54.77 |
| Read full capture, ms | 13.90 | 8.57 |
| Read latest 32 including comparison, ms | 1.73 | 1.74 |
| Peak process RSS, KiB | 117192 | 118576 |

Setup and four publications took 600.15 ms (about 3,332 records/s) and 154.16 ms process CPU. This includes setup, validation and storage. Separate fsync, projection and sustained ingestion measurements remain open. These are local filesystem samples, with no browser latency or p95 inference.

For reproduction the checked-in server runner accepts the same private perpetual.json capture and a fresh private directory. Use separate processes from the server checkout, with SHADOW_ROOT set to the absolute directory holding the capture.

```sh
node --import tsx ops/check-maintained-shadow.ts create "$SHADOW_ROOT"
node --import tsx ops/check-maintained-shadow.ts reopen "$SHADOW_ROOT"
```

The recorded run used a private driver. The checked-in version validates capture rows with the existing certified page normalizer, supports pagination and excludes normalization from publication timing. It passed a separate synthetic 2,000-execution, 1,000-closed-candle create/reopen comparison. No raw captures, access configuration or credentials are committed.

## Canonical input and read coverage

Server 84fd81189b32e2897c2b584a01c097fef8462f5e adds src/products/canonical-input.ts and ops/check-maintained-shadow.ts, and updates src/products/formation-reader.ts and tests/formation-store.test.ts. The private input derives the fresh TRev anchor from retained coverage and gaps. It probes only the opening minute, bounded at 250,000 scanned rows, 32 MiB read, 128 MiB memory and five seconds. Empty, inconsistent and moving openings refuse admission. It assumes the existing ordered source contract. No automatic rebase of an existing product is authorized. The reader reports the product domain, watermark, local ordinal and cumulative origin, unknown session prefix, available time and explicit gaps. A cursor millisecond can contain additional executions. Its rows remain visible but the millisecond is excluded from confirmed time coverage.

The shared contract check, both repository typechecks and builds and the standalone runner typecheck passed. The frontend build retains the existing chunk warning. The final server run with IQ_SHARED_DEMAND=1, IQ_PRIVATE_DEMAND_OWNER=1 and IQ_SPLIT_FORMATION=1 passed all 186 tests in formation-store and aggregation-* including the certified suites. A focused availability assertion initially expected one closing candle where two share the same millisecond. The corrected test requires both. Seven Chromium fixtures passed across certified-aggregation, execution-aggregation-{execution-history,footprint,ordinal-history,worker} and formation. These cover the incumbent adapters. Workspace reuse of the new product and independent projection loading still require chart integration.

Both repositories started from aligned dev and main at server f273a0a and frontend 748f2d9f. No running service imports this private entry point. The active web 3a615e17 and aggregation gateway fb2f8cec remain as recorded in [the web receipt](g08-private-release.json). Rollback for the shadow consists of leaving it stopped and retaining its files. The next live-source trial requires separate approval for a new isolated namespace and a bounded committed opening read.
