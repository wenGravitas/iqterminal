# G05 — Maintained history

**G05 qualified for one bounded private rollout.** Binance BTCUSDT perpetual TRev 12/8 passed process recovery, live committed-source extension, immutable archive reads and independent financial verification. The canary stopped at its approved ceiling. Shared routing and retention remain unchanged. The workspace check used a synthetic fixture. See the final section for scope and measurements. Earlier sections record progress at each revision.

## Initial implementation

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

## Paged storage and integration, 15 December 2026

## Final qualification on 15 December 2026

[Recovery matrix and canary receipt](g05-private-canary.json) covers the authorized staging tests against server cc2fc99c36f9750a1db1b93ea61711c234e7b05d, starting from frontend 7a02ed0c. Only tests, verification tools and evidence changed in this pass. The private release above remains deployed.

### Interrupted publication

Ten separate disposable copies started from generation 64. Each writer consumed the last four captured pages locally through the committed reader. The probe sent SIGKILL to its own Node process at the selected filesystem operation. A new process opened each copy and compared every one of the 327 reference files byte for byte after recovery.

- Before, partway through and after the checkpoint write, after its file sync, after the manifest link and directory sync, and during the partial commit write and after commit file sync, all eight recovered generation 64. Each replayed exactly 8,000 saved executions to reach 65.
- After the exclusive commit link and again after its directory sync, both recovered generation 65 with zero replay.
- The publication point is the exclusive link. The store has no rename or prune path. This tests process loss on this filesystem. Power loss and future G09 pruning are outside the evidence.
- The matrix used less than 504 MB under a 512 MiB limit, with a 50 GiB free floor and 21 successful health checks. No SQL, shared process restart or mutation of the seed occurred.

The reproducible drivers are scripts/g05/recovery-matrix.py and recovery-probe.mts. From the server checkout, the Python driver takes the private wide directory and a separate empty test directory with the site health.py guard. It runs Node 22 with tsx. Repetition on staging requires authorization for additional copies and process interruptions.

### Private 12/8 service canary

The process used maintainedService with serving enabled only for its own archive lookup, a copy of the verified seed and a live perpetual checkpoint, metadata and admitted SQL reader. The wrapper limited and recorded reads. The plan bound the existing product, incarnation, tick, epoch and canonical anchor. One day of storage and recoverability, 200 MiB product, 256 MiB total and 50 GiB free were enforced. No optional projection was enabled on the live source.

The first harness attempt used two different wall-clock request ends. The unconfirmed tail differed by 91 ms, so the comparison aborted before publication. The corrected test fixed the end time across reads. The interrupted SELECT counts against 40, leaving 39 successful serial indexed reads and 78,000 additional records. No extra reads were authorized or made.

The service published ten generations, including a final 6,000-record batch. Concurrent reads of the original snapshot stayed identical. The plan stopped at ID 3610859644, revision 75, below the observed head 3627930824. A further quantum made no query. Repeated earlier-page lookups returned the same 500 IDs and values. A changed anchor and unavailable Footprint projection declined coverage. The service closed, reopened in a separate process and served the same manifest without SQL.

Both processes matched the incumbent across 116 backward pages, 57,610 closed candles and one forming candle. The independent Decimal verifier matched all 23 fields and exact checkpoint totals over 598,000 trades. Volume was 64526.93, quote volume 3075850891.6717, delta -1489.352 and quote delta -70264928.0551. Run `python3 scripts/g05/verify-canonical-trial.py "$CANARY_ROOT" --canary` with the original wide capture in the sibling wide directory. The 2,000 and 520,000 checks also passed again.

| Observation | Result |
| --- | --- |
| Ten active quanta including capture and concurrent reads | 9.550 s total, about 8,168 records/s excluding guard waits |
| Process CPU during quanta | 2.628 s user, 0.099 s system |
| 100 file and directory syncs across ten publications | 1.978 s total, excluding the opening sync |
| 39 successful SELECTs | 5.737 s total |
| Latest 32 after each publication | 11.798 ms median over ten reads |
| Reopen including service startup / latest 32 after reopen | 1,557.206 / 8.047 ms |
| Reopened backward page median | 25.593 ms |
| 377 product files | 58,564,608 allocated bytes, growth of 8,298,496 bytes |
| Peak RSS including financial comparison | 345,620 KiB create, 331,140 KiB reopen |

All 31 canary checks passed. Maximum sampled lag was 1,522 ms perpetual and 2,057 ms spot. Queue maxima were 98 and 49. Overflows stayed at 83 and 1. Protected service identities and start times stayed fixed. The two test processes exited. The incumbent continues serving shared traffic. Private evidence remains on disk.

### Browser and release checks

The extended tests/browser/maintained-history.spec.ts passed in headless Chromium. It paged through 1,002 synthetic candle IDs, verified the latest 300 Footprint IDs and returned to candles. It then switched to another workspace and restored a newly constructed panel without publishing another fixture, comparing the entire restored suffix. The server fixture checks reuse without additional execution reads. This is separate from the live-source canary.

On the synthetic 2,004-execution Footprint fixture, process.cpuUsage around ProjectionOwner begin, observe and commit measured 0.316 ms, 41.946 ms and 126.866 ms respectively. These include instrumentation and other process work, including validation during commit. They are single-run diagnostic costs.

The shared aggregation contract matched. Both typechecks and builds passed with the existing frontend chunk-size warning. The formation-store and aggregation suites passed 192/192 with IQ_SHARED_DEMAND, IQ_PRIVATE_DEMAND_OWNER and IQ_SPLIT_FORMATION enabled.

**Acceptance decision.** This satisfies the G05 one-source, one-spec rollout gate at private canary scope. No shared-route rollout or always-on producer was authorized. The duration does not establish sustained write pressure or catch-up to the live head. The reader conservatively refuses a retention change during a query. The harness avoided starting a quantum near scheduled retention updates. Long-running operation across those updates needs further qualification before broader enablement. No browser first-visible speedup is inferred. Keep the shared plan disabled and retain the original and derived data.
