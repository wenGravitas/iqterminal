# G09 — Qualify packed storage, retention and recovery

## Objective, findings and prerequisites

Make durable chart products recoverable and bounded across source expiry, cache eviction, restart, corruption and disk pressure. Address F05 (request cache is not durable history), F09 (object/write amplification), F14 (mixed lifecycle/recovery ownership) and F16 (aggregate resource limits). Require G05 immutable formation products and G07 history adapters; G02 instrumentation supplies measurements. This goal establishes measured capacity and recovery evidence, not a promise of unlimited history.

The model reading this goal is responsible for implementing it. Read current AGENTS and use dedicated feature branches from current `dev` in FE `/home/daz/workarea/iqterminal` and BE `/home/daz/workarea/iqterminal-server`. Preserve unrelated changes; no development worktrees. Storage writes to external services, retention changes, retirement/deletion, restart/restore and disk faults require explicit operational authorization. Build and validate the concrete local plan first. No production fault injection, source TTL extension or deletion is authorized by this handoff. Trading remains excluded.

## Existing entry points and new contracts

BE `AggregationJobs.open/save` in `src/aggregation-jobs.ts`, `atomicWrite` in `src/history-state.ts`, canonical/certified segment stores, `CatalogueIndexClient.open/publish/rowsAt/putProof/restoreAppend/sealRestore` in `src/storage/catalogue-index-client.ts`, `CatalogueIndexCore` in `catalogue-index-core.ts`, `HistoricalArchive` in `storage/archive.ts`, `ArchiveBackup` in `storage/backup.ts`, `ArchiveSnapshotInspection` in `storage/archive-snapshot-restore.ts`, `openRestoredCheckpoint` and `CheckpointRestore` in `storage/checkpoint-restore.ts`. Wall precedent: `WallCacheRetention` (`src/wall-cache-retention.ts`), `verifiedWallViewKey`/manifest validation (`wall-history-chunks.ts`), `wallDerivedCapacity`/`wallDerivedStartupCapacity` (`wall-derived-capacity.ts`). Do not replace these authenticated publication/lease boundaries with a generic recursive cleanup.

Proposed `src/products/lifecycle.ts`, `quarantine.ts`, `storage-budget.ts` and an owner-only offline inspection/restore command. Minimum persisted metadata:

```ts
interface RetainedProduct {
  product:string; generation:string; sourceCut:string; manifestHash:string;
  kind:'raw'|'formation'|'projection'|'archive'|'backup';
  bytes:{encoded:number;decodedUpperBound:number;metadata:number};
  range:{from:number;to:number}; dependencies:string[];
  state:'active'|'quarantined'|'retiring';
}
interface RestoreProof {
  product:string; generation:string; manifestHash:string; sourceCut:string;
  target:string; verifiedAtMs:number; verifierVersion:number;
  objectCount:number; bytes:number; semanticDigest:string;
}
interface RetirementDecision {
  allowed:boolean; reason:string; references:number; activeLeases:number;
  recovery:'retained-source'|'verified-backup'|'policy-expired'|'none';
}
```

A copy/upload receipt is not a restore proof. The proof binds source/domain, immutable content and independently checked semantics. Retention policy must explicitly state whether intentional expiry may remove the last copy; absence of such authority means preserve it. A client cancellation cannot authorize retirement.

## Packing, indexing and lifecycle algorithm

1. Inventory actual namespaces, references, leases, active/failed jobs, source retention and backup proofs using nonmaterializing reads. Account raw, formation, projections, encoded/decoded caches, indexes/WAL, temporary compression, orphan generations, rollback copies and backups separately. Reject startup budgets below retained required state; do not clean up silently to fit.
2. Pack immutable closed rows by bounded source/time/ordinal ranges and decoded bytes. Keep the initial 4 MiB decoded serving-unit ceiling, with row/metadata limits enforced before allocation and decompression. Compare 1/8/32/128 minute or equivalent candle-span packing on dense and sparse samples; choose by measured read/write amplification and the byte ceiling, not a universal 32-frame rule. Reuse schema/model descriptors by hash.
3. Index time, ordinal and first/last execution IDs so viewport reads select bounded packs. Correction writes a new immutable generation and updates lookup only after validation. The immutable content identity includes the source token/cut; mutable request lookup is not authority. Retain the previous committed generation through rollback and active-reader leases.
4. Publish content before reference, fsync according to incumbent durability contract, then atomically advance manifest/checkpoint. Reconcile uncertain publish outcomes by exact ID/hash/head inspection; never blindly retry a mutation whose commit status is unknown. Batch checkpoints only when the durable cursor and bounded replay contract remain valid.
5. Quarantine a corrupt product/generation with a durable reason record, preserving original bytes. Independently validated products may serve; an untrustworthy shared catalogue/root must fail the affected owner closed. Do not downgrade shared corruption to a harmless per-product error. Restore only from a verified predecessor/source/backup with explicit coverage loss if necessary.
6. Retirement uses one owner, source-pinned references, read/transfer leases and a persisted candidate journal. Revalidate immediately before atomic retirement; use a bounded grace/quarantine stage and delete only enumerated known files after policy approval. Never retire a sole usable derivative on an assumption that expired raw source can rebuild it. Reserve collector priority, rollback space and in-progress publication headroom.
7. Preserve current wall-specific defaults until measured evidence and approval justify changes: 2 GiB derived cap, 160 MiB step headroom, 20 GiB free floor at the reviewed revision. These are not general budgets for all products. General storage admission sums reservations across owners before new build work starts.
8. Restore into a separate empty namespace, verify catalogue chain/object hashes/source pins/financial semantics, open through the real reader, then prepare a reversible pointer switch. Keep the old namespace. Measure discovery, download, validation, reopen and first usable chart separately. No automatic switch to an unverified backup.

## Capacity qualification

Collect at least seven complete representative UTC days including an observed volatile period, recording sample gaps. Distinguish accepted canonical records and gross bytes written from physical replacing-table rows and net retained occupancy. Measure corrections, TTL/retirement, compression by dataset, object count/request count, index/WAL growth, fsync bytes/time and transient peaks. If seven qualified days are absent, leave capacity acceptance pending.

Produce 7/30/90-day scenarios by source/preset/projection, active users and generations/backups. Include observed p50/high-day rates and an explicitly chosen reserve; mark assumptions. The older depth rates were partial-day extrapolations and CVD/candle storage rates partly assumed. Do not reuse them as measurements. Do not extrapolate BTC as observed rates for every instrument. Report the maximum supported retained product set within actual usable capacity, not only total disk size.

## Migration, validation and rollback

Introduce format/index versions in an additive namespace. Existing flat/indexed catalogues and old readers remain accessible through explicit adapters. Migration reads bounded pages, validates old content, writes new packs and records a resumable checkpoint; it does not delete originals. Preserve source epochs, IDs, exact Decimal authority and old wire formats. New compression dependencies require notices/lockfile and deterministic decode bounds.

Unit: pack boundaries and sparse indexes, decompression bomb/length/hash refusal, manifest source binding, correction generations, lease expiry/races, reference cycles/unknown files, budget reservation release and quarantine isolation. Crash integration at content write, fsync, manifest rename, index commit, retirement journal/rename and restore pointer selection. Reopen must reproduce exact accepted IDs/totals or explicit missing coverage, never an invented prefix.

Run BE storage/aggregation/wall/catalogue/backup suites, shared contract check and both typechecks/builds. Browser checks cover source-expired history, partial restored range, corrupt optional projection with valid candles, reopen and source/model switching. Approved isolated staging tests use a quota-limited disposable filesystem/object prefix for disk-full/corruption/process death; never fill shared host storage. Perform one genuine-source restore with independent bounded candle/profile/CVD reconciliation, and separately label deterministic fault fixtures.

Acceptance metrics: bounded object/metadata/decoded allocation; no published cursor beyond durable content; zero loss of acknowledged durable input through qualified restart; stable collector lag during archive/retention; measured restore time and chart resumption. Record actual RPO/RTO before proposing a service promise. A health endpoint or server-local import time is not browser recovery evidence.

Rollback selects the prior compatible reader/namespace and disables new writers/retirement. Preserve both generations and any uncertain-commit evidence; never restore an old source cursor over accepted newer input. **Done:** packed migration is resumable, quarantine/retirement/restore are proven, seven-day capacity evidence is qualified, and explicit product retention limits fit measured storage plus reserves. Missing operational approval or observation duration leaves those gates open. G10 may proceed in parallel; G11 requires this evidence for historical launch claims.
