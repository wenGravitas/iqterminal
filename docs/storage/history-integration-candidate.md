# History integration review candidate

This is implemented and tested locally with deterministic transports. It has not been tested against real storage providers or deployed. No shared branch, live service, retention policy, feature selection or source history was changed. Independent review precedes any merge into `dev`/`main`.

## Inputs and integration

| Repository | Actual input | Reviewed anchor |
|---|---|---|
| Frontend dev | `1cbf77b8e18b06269b06c12668b3d73fd6230a42` | `1cd2cc6c15aefefcefd63db253abcbfd4cb597a7` |
| Frontend storage | `35e742f09c8d0079090d7ab957d1ad5de6de15b4` | same |
| Backend storage | `6717b25d653940904209d117a00840c584d7ff1c` | `b94fca9b0226a03c5d802823879a40ddfd85665b` |

Both candidates use `review/history-integration-fixes`, in isolated sibling worktrees `iqterminal-history-review` and `iqterminal-server-history-review`. This follows the task's explicit branch/worktree instruction. Frontend merge `35ff5a3` takes all three storage-only commits into current dev. Its one conflict retains both archive-range dispatch and dev's resident-capacity consolidation. Newer CVD, OI, native candle, wall residency and market-selector work remain present. Backend starts from the current storage implementation, including subsequent real-history candidate and public-market gateway work; it does not replace storage with main.

The original frontend working tree's `artifacts/net-positioning-range-browser-results.json` remains untouched and uncommitted here. Neither shared checkout was switched or reset.

## Seven fixes

| Issue | Implementation | Meaningful local verification | Limitations |
|---|---|---|---|
| 1. WebSocket dependency | Exact `ws` 8.21.3; authoritative npm lockfile and existing deployment smoke assertion agree. No types or protocol changes. | Production-only install resolves 8.21.3 under Node 22.22.0; existing stream, watch subscription/ACK and local WebSocket liquidation API tests. | No live connection qualification. The [advisory](https://github.com/advisories/GHSA-96hv-2xvq-fx4p) patches 8.x at 8.21.0; [8.21.3 release](https://github.com/websockets/ws/releases/tag/8.21.3) stays on that compatible line. |
| 2. Initialization/shutdown | One-shot lifecycle marks closing synchronously, fences admission/construction/start, settles initialization, drains workers and maintenance, then closes archive/cold/store resources. Failure cleanup and concurrent close share one owner. | Original runtime probe fails with one start and zero stops; identical controlled production-runtime probe passes after fix. Barriers cover pre-worker, running worker/incomplete init, failure race, repeated close and disabled no-I/O path. | Existing worker `stop()` drain contracts remain authoritative; their native scheduler/producer tests also pass. No provider clients are exercised. |
| 3. Metadata deadline/Retry | Eight-second consumer deadline covers fetch and body; body cancellation releases reader; scheduler keeps drain accounting. Retry releases only this session's interest, coalesces clicks and fences old responses. | Header/body stall tests fail before fix and pass after; Retry with shared peer; ten clicks create one replacement; late old transport cannot replace new admission. | A shared useful transport remains owned by peers. The scheduler's existing two-active cap bounds overlap while abandoned interests drain. |
| 4. Hot/archive ownership | Catalogue-absent spans use the incumbent validated hot reader. Disjoint resident scopes preserve each tier's exact records/proofs. Authority reasons, invalid metadata, ambiguous selection and changed proofs never trigger hot fallback. | Empty 200 with hot data, mixed ownership, unavailable remainder, changed cached proof, retained invalid-source history, initial 404 compatibility and existing boundary/residency suites. | Hot attempts remain sequential, at most eight per plan and 48h per interval, with existing reader/cache caps. Larger or unavailable remainder stays explicit; absence never implies hot coverage. |
| 5. Resident navigation | Covered navigation touches residency and emits status only; financial reconciliation is requested on actual admission/revalidation/eviction. | Twenty cached pans cause zero `visibleSegments` reconciliation calls and no metadata/payload reads. Extensions, authority failures and capacity recovery retain existing coverage. | This proves reduced work, not foreground Pi FPS. |
| 6. Native candle scheduling | Native requests obtain scheduler admission first; one sequential archive lane per view supplies provisional observations concurrently. Native received/known slots, versions and sparse-page cache seeding keep precedence. | Stalled archive/native-ready regression fails before fix and passes after; both arrival orders, sparse/empty pages, correction/version tests, cancellation and reopen suites. | Archive observations remain provisional. Existing native page/range/cache bounds and archive deadlines remain unchanged. |
| 7. OI/CVD Retry UI | Monitored Feeds exposes source-specific recovery actions, loading text and capacity/conflict explanations. Actions capture subscription generation/viewport and suppress repeated clicks; data ledgers are retained. Recovery notifications do not reproject unchanged CVD. | Controller tests cover rapid clicks, unchanged failure, stale actions, reconfiguration, disposal and capacity. Existing worker suites cover automatic budgets/recovery. Browser actions use real FeedClient/worker with explicit mocked routes. | Browser failure status is seeded at the UI seam; automatic-budget exhaustion is tested separately in worker tests. Retry does not promise wider coverage or clear a conflict. |

## Reproducible validation

Host: Raspberry Pi 5 ARM64. Runtime: **Node v22.22.0**, matching backend `Dockerfile` and `ops/validate.sh`; npm **10.9.4**, pnpm **10.18.1**. The official ARM64 archive checksum was verified. No Node 24 result is counted. Commands below use:

```sh
export PATH=/tmp/iq-history-node22/node-v22.22.0-linux-arm64/bin:$PATH
```

Frontend unit tests (197 pass; no skips), followed by a 41-test native-candle rerun adding one explicit pending-correction case (198 distinct passing cases across the runs):

```sh
pnpm exec vitest run tests/archived-wall-ranges.test.ts tests/order-walls-archive.test.ts tests/wall-resident-history.test.ts tests/native-candle-history.test.ts tests/native-candle-presentation-cache.test.ts tests/native-candle-projection.test.ts tests/cvd-tiered-service.test.ts tests/cvd-history-client.test.ts tests/raw-open-interest-history-reader.test.ts tests/raw-open-interest-resident.test.ts tests/history-recovery-controls.test.ts --maxWorkers=2 --testTimeout=30000
pnpm exec vitest run tests/native-candle-history.test.ts --maxWorkers=2 --testTimeout=30000
pnpm typecheck
pnpm build
VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 VITE_WALL_ARCHIVE_RANGES=1 VITE_NATIVE_CANDLE_ARCHIVE=1 VITE_CVD_TIERED_HISTORY=1 VITE_OI_HISTORY=1 VITE_DIAGNOSTICS=1 pnpm build --mode staging
CHROMIUM_PATH=/usr/lib/chromium/chromium IQ_TEST_OI_HISTORY=1 IQ_TEST_CVD_TIERED_CHART=1 pnpm exec playwright test --config tests/browser/history-integration.playwright.config.ts
```

`pnpm build` includes typecheck. Default and selected-feature builds pass, retaining the existing large-chunk advisory. Browser configuration starts only its own loopback port 5186, refuses reuse, uses one headless worker and preserves the incumbent headed-browser guard. `/proc/self/timens_offsets` was present with zero offsets. No host clock, proof identity or financial assertion was changed.

Backend focused tests (61 pass; no skips), typecheck and all normal production bundles:

```sh
NODE_ENV=test node --import tsx --test --test-concurrency=2 tests/storage-runtime-shutdown.test.ts tests/storage-runtime-lifecycle.test.ts tests/stream.test.ts tests/watch-stream.test.ts tests/liquidations-api.test.ts tests/storage-cold-query-runtime.test.ts tests/storage-native-kline-scheduler.test.ts tests/storage-producer-checkpoint.test.ts
npm run typecheck
npm run build
npm ls ws --omit=dev
```

A separate temporary directory also received `npm ci --omit=dev --ignore-scripts`; `createRequire` from that directory resolved installed `ws/package.json` to 8.21.3 under Node 22.22.0. No emulator or compatibility flag was added to production.

The shutdown reproduction can be rerun against the original source without changing production code:

```sh
git show 6717b25:src/storage/runtime.ts > /tmp/iq-review-runtime-before.ts
NODE_ENV=test IQ_ARCHIVE_RUNTIME_TEST_SOURCE=/tmp/iq-review-runtime-before.ts node --import tsx --test --test-name-pattern='shutdown leaves no worker' tests/storage-runtime-shutdown.test.ts
```

Expected baseline result: FAIL (`1 !== 0`, started versus stopped). Without the source override, all five production-runtime shutdown tests pass.

Initial validation exposed four intended frontend failures. One existing native-cancellation test assumed archive-first scheduling; it now holds both responses, verifies the started native request is cancelled, and still forbids stale presentation. A CVD listener regression introduced while wiring recovery was fixed without weakening the existing no-reprojection assertions. The first browser run encountered a warm-CVD timing failure and an incompatible compiled-worker-only OI fixture. Unchanged dev passed warm CVD; a subsequent isolated candidate run passed it too. The OI harness now supports source workers and separately waits for Vite workspace readiness before its unchanged history assertions. The initial browser-config typecheck error was corrected with optional configuration access.

## Review boundaries and next pilot

All feature gates remain default-off. No validators, exact ledgers, carry-in requirements, revision precedence, recovery qualifications or accepted-history transitions were relaxed. No budgets were increased. Displayed history is retained through loading, retry, cancellation and failures. Archive observations and catalogue plans do not establish accepted/current history or authorize source retirement.

Review should scrutinize the hot-reader ownership boundary and the shutdown dependency order. They deliberately reuse incumbent validation/drain contracts. Node 22 ARM64 and headless deterministic browser evidence does not qualify production x64, real providers or foreground rendering performance.

Before a separate one-market, one-closed-day BTC candle-history pilot:

1. Complete independent review of both matching candidates and authorize the exact rollout/feature selections separately.
2. Qualify the real provider access, conditional writes, integrity, independent backup/witness and recovery requirements with the intended identities and resource limits.
3. Pin the market/product, UTC day, native source revision and authoritative candle comparison; confirm sealed coverage, source availability and rollback/configuration plan. Keep source history and retention unchanged throughout the pilot.

## Evidence and code identity

- Frontend production source and final build/browser validation: `28be93a67433c00270a1458f33987b1be911ad1c`. The 197-test run was at `876d30936c451d7363a02945445bc715e2b2f713`; `git diff --exit-code 876d309..28be93a -- src` proves identical production source. The intervening commit only types browser configuration and improves screenshot framing.
- Additional pending-correction regression and final typecheck: `c2b22bb10b194162384f4374e4f101b882d272ab` (41 native-candle tests pass). This is a test-only addition; `git diff --exit-code 28be93a..c2b22bb -- src` verifies unchanged production source.
- Backend tested code: `ecaf3ad484587f353ebe077af695f746fadf9372`.
- Final validation: 197 frontend regression tests plus the additional pending-correction case, 61 backend tests, three browser workflows, both frontend build modes, backend typecheck and normal production build all PASS. No selected check is skipped or blocked.
- The frontend commits after the final test-only head contain only this handoff, its index link and evidence; the final pushed commit is reported in the delivery message. Backend tested head is also its pushed head. Both pushes target only `review/history-integration-fixes`.

Evidence: [test/build/reproduction logs](../../artifacts/history-integration/), [browser JSON](../../artifacts/history-integration-browser-results.json), [OI Retry](../../artifacts/history-integration-oi-retry.png), [CVD Retry](../../artifacts/history-integration-cvd-retry.png). Screenshots show deterministic fixture observations, not real-service acceptance. The production-only npm install reports one remaining low-severity advisory outside the targeted ws update; its unsuppressed output is retained and no blanket dependency fix was applied.

The temporary browser server stopped and port 5186 was released. Existing client/server processes and shared branches remain untouched. No deployment or real-provider acceptance is implied by these results.
