# G05 — Maintained history

**Local prototype only.** No staging namespace, producer, service restart or operational fault injection. The default allowlist is empty in the sense that no registry is started by any service. No change to source retention.

The server feature/g05-formation-store branch adds src/products/formation-owner.ts, formation-store.ts, formation-reader.ts, committed-reader.ts, producer-registry.ts and tests/formation-store.test.ts. Private callers must explicitly supply the source, epoch, canonical anchor and first execution, allowlist, admitted SQL reader, collector checkpoint provider and positive storage and recovery budgets. Only the nine stock Binance BTCUSDT TRev presets on spot and perpetual are eligible. Identical cursors share a committed read. Every execution ID must be contiguous. Coverage gaps, regressions, missing inputs and expired source coverage refuse progress.

The resident reducer writes immutable exact thin pages of up to 500 closed candles with a 4 MiB object cap. A content-addressed checkpoint and manifest precede the exclusive numbered commit. A failed publication fences the writer pending reopen. Old snapshots continue serving their own revisions. Time and ordinal indexes seek to the newest relevant segment. Reads verify hashes, domain, continuity and the existing thin financial validator. The forming candle is separate. Coverage is limited to the observed cursor. No projection or prefix beyond it is implied.

Local server typecheck and build passed. Seven isolated tests passed including concurrent append and pinned pagination, re-open, stale writer, corruption, orphan, uncertain acknowledgement, all nine perpetual presets, committed reader source changes and storage refusal. The live deployment does not serve this namespace. Unqualified retention stops admission at the configured days, space reserve, byte budget or generation limit. No automatic pruning. This implementation keeps old generations and checks all referenced pages on reopen.

Still open are verified seeding from an authoritative canonical boundary, certified join and independent projection persistence, materializer and chart integration, bounded restart and crash tests on isolated staging, measured retention and write costs, and one operationally qualified product. No G05 acceptance is claimed.

## Local recovery follow-up

Server f273a0a adds a test only. Eight formation-store tests, typecheck and server build passed. The new test reconstructs six temporary directory states spanning a checkpoint, two segments, manifest and commit. With a torn pending file before any publication step, reopening selected the previous generation. Retrying matched uninterrupted publication including manifest hash, rows, cursor and forming candle. The last state recovered the new commit directly. This checks observable file states. Actual process interruption, power loss and staging restart remain untested.
