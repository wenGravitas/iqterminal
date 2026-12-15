# G05 — Maintained history

**Partial qualification.** Both the isolated capture replay and the retained canonical opening trial passed, including clean restarts. The current generation limit blocks a full rollout. The service allowlist remains empty. No live routing or changes to source retention.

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

Both repositories started from aligned dev and main at server f273a0a and frontend 748f2d9f. No running service imports this private entry point. The active web 3a615e17 and aggregation gateway fb2f8cec remain as recorded in [the web receipt](g08-private-release.json). Rollback for the shadow consists of leaving it stopped and retaining its files. The subsequent authorization covered only the bounded trial below.

## Approved canonical trial on 15 December 2026

**The retained opening and restart passed. Full catch-up is blocked.** [Trial receipt](g05-canonical-trial.json) records server 84fd81189b32e2897c2b584a01c097fef8462f5e and both processes. Frontend 9e058a42 and server 84fd811 were aligned on dev and main before the trial. The active web and gateway stayed on 3a615e17 and fb2f8cec. No application deployment was needed.

The user approved one isolated perpetual BTCUSDT 12/8 producer, up to 2,000 committed executions, bounded read-only SQL, a 64 MiB namespace and one restart. The trial used collector metadata and the committed checkpoint, canonicalInput and one maintain registry tick. Two SELECTs went through SQL admission. The first resolved the minimum ID in the opening minute. The second returned the contiguous indexed ID window 3610110597–3610112596. Each had a 250,000-row scan limit, 32 MiB read cap and five-second timeout. Coverage began at 08:08:57.143 UTC on 8 December. The first trade arrived 235 ms later. The final millisecond at 08:10:05.106 remained unconfirmed.

The create process exited after one publication. A separate process opened the saved domain with fresh source reads disabled. Both matched the incumbent on 196 closed candles, the forming candle and newest 32 rows. The product, incarnation, revision, cursor, manifest and serialized candles agreed. Independent Python Decimal replay checked all 23 fields per candle, with 216.604 BTC volume, 10,310,333.0628 USDT quote volume, −12.748 BTC delta and −605,173.5806 USDT quote delta. No earlier prefix is inferred.

| Single diagnostic measurement | Create | Restart |
|---|---:|---:|
| Opening SQL, ms | 462.95 | No query |
| Execution SQL, ms | 504.70 | No query |
| Registry open, ms | 14.53 | 45.68 |
| Newest 32 read, ms | 7.40 | 8.92 |
| Entire published window read, ms | 7.30 | 7.82 |
| Process peak RSS, KiB | 128188 | 119924 |

The 702.22 ms registry tick included the execution query, private evidence capture and publication. Process CPU over that tick was 178.90 ms. Four product files used 370,533 logical bytes and 380,928 allocated file bytes. These single observations cannot establish p95, browser presentation latency or sustained throughput.

**Capacity decision.** The pinned head was 3627686007. The ID span from the retained first execution is 17,575,411. With contiguous IDs and at most 2,000 trades per publication, catching up requires at least 8,788 generations even with no new arrivals. FormationStore caps generations at 4,096 (8,192,000 trades maximum) and also caps indexed segments at 4,096. The trial's one-day and 64 MiB limits were intentionally narrow. Larger disk budgets alone cannot make this implementation catch up. Before routing charts, separate bounded SQL reads from durable publication frequency, page the segment index and test recovery across generation boundaries at the measured backlog scale. Preserve source, old generations and proof checks. No wider replay or retention change was performed.

Collector and SQL admission identities and start times matched the protected baseline. Both collectors were live at all four probes and overflow counters stayed at 83 perpetual and 1 spot. The isolated producer is stopped. Its artifacts remain private. To verify those saved files offline, run the following from the frontend checkout with TRIAL_ROOT pointing to the private trial directory. This reads the committed receipt, raw records, both candle exports and the on-disk manifest, checkpoint and segment chain.

```sh
python3 scripts/g05/verify-canonical-trial.py "$TRIAL_ROOT"
```

The verifier passed. This evidence covers a clean restart of a short retained prefix only. Complete catch-up, continuous operation, certified joins, projections, chart integration and operational crash qualification remain open.
