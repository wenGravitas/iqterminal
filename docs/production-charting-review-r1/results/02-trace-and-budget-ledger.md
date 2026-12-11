# G02 — Attributable tracing and resource-budget evidence

**Status: local implementation and validation prepared; mandatory staging and foreground Pi acceptance remain outstanding. G02 is not complete.** No G03 work has started. Both review candidates are committed and published on `feature/g02-trace-budget-ledger`; shared branches remain at the G01 baseline. Documentation/evidence commits after the pinned frontend application revision do not change its source tree.

Authoritative scope: [G02 goal](../goals/02-trace-and-budget-ledger.md), [R1 context](../README.md), [target architecture](../05-target-architecture.md), [roadmap gates](../07-implementation-roadmap.md), [measurement requirements](../06-performance-and-acceptance.md). G01's accepted source/release manifest remains the runtime baseline. Implementation was performed directly, without DeepSeek or delegated agents, following the user's executor preference.

## Source and runtime preflight

Work occurred in the existing development repositories, on separate `feature/g02-trace-budget-ledger` branches created from refreshed shared `dev`; no development worktrees were created. Frontend AGENTS instructions were reread; no backend AGENTS was present. The frontend-referenced `/home/daz/.codex/AGENTS.md` was unavailable. Existing backend aggregation/session-VWAP work and historical state were preserved.

| Pin | Revision / evidence |
| --- | --- |
| Frontend refreshed `dev` base | `09eb19f172da647a86fcf79bdca124e7634caad5` |
| Backend refreshed `dev` base | `f95cafa16577733c2bebdb79c93699e9896f563d` |
| Frontend application candidate | `f54c15a497e2afda47b8b957b2a7ee1376c2911b`; source tree `b8ddd0c1b7400869afe96085272a6cd8b5321900b2e57d072ced2074c3085ca2` |
| Backend application candidate | `f16599588af3317c419bf6c80e70817096c1cc4b`; source tree `637ace09eb33e92fb924e5dae0eb3112a920f5d87f426bb5a00eec891d6b7769` |
| Retained G01 immutable web source | `2488f8958dbf11203ad7a363cf8b880c0050105f` |
| Retained G01 materializer source | `f95cafa16577733c2bebdb79c93699e9896f563d` |
| Serving history gateway | `iqterminal-history-api`, `iqterminal-candle-aggregation:144971d` |
| Retained SQL admission service | `iqterminal-sql-admission`, incumbent `2efafd…` image |
| Staging checkout | `/opt/iqterminal/staging`, existing dirty deployment configuration; untouched |

Read-only Docker listing reconfirmed `iqterminal-web-2488f8958dbf-4185` and both G01 materializer containers with their source-pinned images. The current gateway and SQL proxy remain incumbent versions. No deployment, restart, route change, collector replacement, producer enabling, live chart request, live profiling load, manual eviction, archive mutation, retention/source-epoch change or public exposure was performed for G02. Local captured replays and explicit browser fixtures are validation, not staging acceptance or connectivity fallback.

The G01 web route remains the existing private Tailscale route. Candidate image digests and an immutable instrumented release do not yet exist; null runtime fields in the G02 manifests are deliberate. G01's stopped rollback containers/images and state mounts remain available.

## Implementation decisions and changed files

The full protocol, stage map, bounds, clock rules, memory unknowns, privacy policy and reproduction commands are in [g02-trace-schema.md](g02-trace-schema.md). Machine pins: [g02-release-manifest.json](g02-release-manifest.json). Shared aggregation SHA-256 `b58039a57f822696ff854f0a7f396e4f7db5ccd7f42c6526518de58f5ba8f960`; trace schema SHA-256 `8b5c108e165dfb900b259b94cbb6f590a4cf376779fd2fc73e0dbe523073f812`. Bounded operational case plan: [g02-benchmark-plan.json](g02-benchmark-plan.json).

Frontend changes:

- `src/history/trace-contract.ts`: strict versioned schema, bounded sampled ring/histograms, nested exclusive accounting, separate source-clock events, resident ledger and explicit native-memory unknowns.
- `src/history/trace.ts`, `readiness.ts`: explicit diagnostic selection, per-realm monotonic domains, synchronous correlation propagation, stable candidate/presentation receipts and disposal.
- `src/aggregation/engine.ts`, `trace-kernel.ts`: optional numeric Decimal-normalization accumulator; no per-trade trace records/objects or changed financial operations.
- `src/feed/history-trace.ts`, `history-scheduler.ts`, `history-json.ts`, `execution-aggregation-service.ts`: preserve legacy metrics and financial validation while measuring queue, transfer/bytes, JSON decode, validation, merge and resident cache hits; retain cancellation/supersession terminal states and actual requested/admitted source ranges/cursors.
- `src/feed/protocol.ts`, `worker.ts`, `client.ts`: optional diagnostic context/configuration/snapshots beside existing events; no financial wire/checkpoint version change.
- `src/chart/openalgo.ts`, `scheduler.ts`, `src/panel.ts`, `src/main.ts`: main model/draw boundaries, valid visible IDs/revisions, honest coverage/current/stale flags, explicit compositor receipt, native resident read-only preflight and lifecycle cleanup.
- `src/liquidation-map/tile-client.ts`, `tile-cache.ts`, `tile-renderer.ts`: discovery/renderer envelopes and measured packed/model buffer bytes, estimated raster bytes, unknown geometry/native/IDB bytes. No renderer or cache policy replacement.
- New tests: `tests/history-budget-trace.test.ts`, `tests/browser/history-budget-trace.spec.ts`. The existing `tests/history-trace.test.ts` is retained unchanged.
- New harnesses: `scripts/g02/{preflight.mjs,preflight.test.mjs,capture.mjs,replay-overhead.mjs,source-manifest.mjs}`.

Backend changes:

- `src/shared/history/trace-contract.ts`, `src/history-trace.ts`: byte-identical common schema; independent diagnostic async scope preserves existing `queryTiming` metrics and unique SQL cancellation ownership.
- `src/shared/aggregation/engine.ts`, `trace-kernel.ts`, `ops/sync-aggregation-contract.mjs`, `ops/sync-history-trace-contract.mjs`: shared numeric hook and reproducible contract checking.
- `src/db.ts`, `sql-admission.ts`, `sql-proxy.ts`, `history-gateway.ts`: additive correlation, SQL/body/decode/queue and proxy envelopes, private diagnostic snapshots. SQL text/parameters, priority, admission/concurrency and query-ID ownership are unchanged.
- `src/aggregation-jobs.ts`, `aggregation-build.ts`, `aggregation-certified-build.ts`, `aggregation-certified-task.ts`, `aggregation-certified-store.ts`: owner queue/deferred work, formation/normalization, restore/financial validation, decompression, manifest/publication/prune spans and terminal failures. Trace context is kept separately from persisted job state.
- `src/history-state.ts`, `storage/files.ts`, `storage/model.ts`, `storage/catalogue-index-client.ts`, `http-compression.ts`, `footprint-materializer.ts`: existing object discovery/read/hash, serialization, write/fsync and response boundaries; bounded read-only source-checkpoint/reference presence inventory.
- New `tests/history-trace.test.ts`: correlated gateway/SQL/producer integration, nonmaterializing inventory, failed publication and aborted consumer terminal states.

No dependency/lockfile, financial precision/value, source authority, reducer threshold, query parameter, checkpoint cadence, scheduling priority, concurrency or retention change was introduced. The backend retained-candle session-VWAP hydration implementation remains intact. No isolated R2 implementation was merged.

## Local verification and acceptance evidence

Logs and replay evidence are retained under [g02-evidence](g02-evidence/). Exact commands are documented with the schema. Toolchain: Node v22.23.4; existing repository package managers/dependency locks.

| Check | Local result |
| --- | --- |
| Shared aggregation contract and exact trace schema checks | Passed |
| Frontend focused suites, including JSON/native history/tiles/scheduler/execution aggregation | 14 files, **133 passed** |
| Backend aggregation/trace/SQL/compression/catalogue suites | **236 passed** |
| Pure aggregate/native/cold-capacity preflight gates | **11 passed** after follow-up fail-closed audit; original five-check receipt retained |
| Browser fixture + existing execution worker regression | **3 passed**, headless Chromium on x64 |
| Frontend and backend typecheck | Passed |
| Frontend ordinary and diagnostic builds; full backend build | Passed; existing frontend dynamic-import/chunk-size warnings retained |
| Existing G01 baseline pair recheck | **25 passed, 2 unchanged failures**; not weakened or fixed in G02 |
| Captured deterministic replay, G01/off/on | Identical financial checkpoint SHA-256; bounded local overhead receipt |
| Application source diff whitespace check | Passed; verbatim tool logs retain upstream whitespace |

The two unchanged G01 failures are `tests/indicators.test.ts` (Footprint Totals saved settings include `showCandleDuration:true`) and `tests/recorded-minute-history.test.ts` (HTTP-error cancellation expects one cancel after one microtask; receives zero). Their original assertions remain. The focused JSON cancellation/validation changes do not silently reclassify this baseline as green.

Trace unit evidence covers disabled clock/span-record allocation paths, strict sensitive-field rejection, fixed limits/ring eviction, overlapping/nested exclusive accounting and unfinished-child unknowns, cancellation/result labels, run disposal, native memory unknowns, exact byte counts, coalesced consumer ownership and worker resident-cache correlation. A deliberately broken diagnostic kernel clock does not suppress valid financial formation.

Backend integration uses the same HTTP tracing wrapper as the gateway, a local SQL transport fixture and genuine incumbent job/reducer code. One request ID/view ID follows the initial request into deferred producer work, SQL, normalization, publication and fsync. Read-only preflight leaves source/page calls, job metrics and file bytes unchanged. The separate diagnostic source reader and metadata stats cannot enqueue, refresh demand or materialize. Presence is explicitly metadata-only; it does not confer financial integrity or future availability.

Browser fixtures demonstrate a first presented closed candle with partial/stale coverage, a later two-candle complete viewport with distinct marks, no automatic paint mark from draw/request completion, missing indicator readiness kept unknown, disposal, early worker selection, and a bounded argument-filtered CDP compositor trace. This is deterministic fixture evidence, not genuine staging connectivity, actual foreground Pi/input performance, physical scanout or FPS.

### Replay interpretation

[replay-overhead.json](g02-evidence/replay-overhead.json) contains the final candidate source/revision, original G01 backend revision, captured-input hash, exact source epoch/cursor/granularity, platform, raw 24-sample distributions and financial result hash. The input is G01's 47 genuine retained aggregate executions, replayed 20 times per sample, with alternating G01/off/on blocks after bounded warmup. No source requests or arbitrary historical backfill occur.

Final replay medians per 940 executions: G01 13.230 ms, disabled 13.124 ms, enabled 13.437 ms. Enabled minus disabled median: 0.333 µs/execution; disabled minus G01: -0.112 µs/execution. The enabled observed sample range was 13.150–17.320 ms/940 executions. The sampled page retained 3 records (capacity 512), 940 measured normalizations and 0 diagnostic drops.

Read the receipt for absolute median overhead per execution and observed min/median/mean/max. Negative disabled-versus-baseline estimates are timing noise, not a speedup claim. No p95, whole-path HTTP overhead, platform throughput or FPS claim is made from this small x64 replay. Enabled transport/snapshot/compositor overhead still needs the approved staging cases.

## Operational plan — deployment and profiling authorized

The goal explicitly requires separate approval: “No deployments, profiling load, restart, cache eviction, archive mutation or public exposure without the corresponding authorization.” The roadmap separately names G02's “Instrumented deployment and bounded profiling run” gate. The user subsequently authorized deployment and profiling on 2026-12-11 ("you also have approval for deployment and profiling"). The approved private deployment and bounded three-case plan below may now proceed; foreground Pi access/display remains to be verified.

The concrete proposed scope is:

1. Promote the reviewed source pair through existing `dev`/`main` and immutable-release guards only after explicit authorization. Build a private diagnostic web release with G01's existing financial/data flags (including isolated R2 disabled) and exact FE/BE/contracts/image pins. No release guard bypass.
2. Replace only the private history gateway and two aggregation materializer containers with source-pinned instrumented bundles, cloning existing configuration/mounts/limits and adding the diagnostic owner/run/contract flags. Stop each incumbent before its replacement accesses the same writable cache; retain stopped incumbents and exact image IDs for rollback. Gateway entry source at the retained `144971d` baseline matches the G01 entry source; review transitive bundle deltas before replacement. Keep collectors and SQL proxy unchanged. SQL queue duration remains available through the incumbent header; new proxy-ring detail is explicitly unavailable until a separately approved proxy rollout.
3. Run **one sample each**: an already prepared native resident view, an exact warm TRev product in an isolated client, and one absent but eligible explicitly disposable candle-only TRev product. At most 60 seconds and 64 market-data requests per case; at most one new derivative, only with a free existing job slot. The incumbent TRev initial live read spans 15 minutes; record every actual request and admitted prefix/cursor, including its near-future live tail. Do not silently substitute a one-minute request or claim that future tail complete.
4. Obtain fresh read-only preflight receipts before the corresponding chart action. Stop for expired source, missing/unknown product/object/native presence, changed generation/spec/geometry, incomplete source continuity, capacity, validation/publication failure or inability to prove disposable ownership. Do not warm a chart to obtain its own preflight; do not delete any sole usable derivative. Preserve ordinary idle-lease/cancellation behavior and observe the existing ≤15-second idle demand lease plus in-flight completion after closing the run.
5. Capture a visible foreground Pi 5 8 GB session using an explicitly isolated profile/CDP connection, actual CPU/GPU/browser/display/route pins, bounded long tasks/input, and compositor/screenshot evidence tied to valid IDs/coverage. No Pi endpoint/display is currently supplied or assumed; no user desktop/headed window has been launched. Retain all retries and partial/stale outcomes. Treat missing platform/presentation/indicator evidence as unavailable rather than a pass.
6. Record exact deployed digests, release manifest, preflight snapshots, counters, all three bounded receipts and platform acceptance here before any completion decision. Rollback by disabling diagnostic flags and restoring retained G01 web route/gateway/materializer images/configuration; remove no data products.

The plan does not authorize or include collector/SQL-proxy restarts, forced eviction, archive mutation, retention changes, a long benchmark, public routes or G03. Runtime source cuts, product identities and Pi/browser/display values remain null until real read-only evidence is collected; the plan is not a fabricated benchmark manifest.

## Outstanding gates

| Mandatory gate | State |
| --- | --- |
| Local schema/instrumentation, financial regression checks and reproducible harness | Implemented and locally validated |
| Instrumented immutable source/image pair deployed privately | **Authorized; deployment pending** |
| Genuine native prepared/warm TRev/cold eligible disposable receipts with exact source/cache pins | **Authorized; fresh read-only preflight and bounded profiling pending** |
| Staging byte/row/cost reconciliation and whole-path on/off overhead limitations | **Outstanding** |
| Foreground Pi long-task/input/presentation trace with actual platform/display | **Outstanding; isolated Pi access/display needed** |
| Final staging/platform acceptance and G02 completion | **Not accepted; G02 remains incomplete** |


## Follow-up completion audit

The requirement-by-requirement [acceptance audit](g02-evidence/acceptance-audit.json) reverified application source/build/lock/contract pins and every original log hash. It treats local fixtures and component integration separately from genuine deployment/platform proof. Mandatory runtime and Pi gates remain incomplete.

The audit found and repaired preflight conditions that could admit a missing source head or accept declared contract hashes without comparing them with the diagnostic snapshot. The current gate rejects absent/malformed source cuts, unknown cold retention, missing continuity/product metadata, contract/release mismatch and unqualified image tags. It uses the incumbent aggregation identity validator rather than JSON property order. Server inventory alone no longer qualifies resident/reopened client labels; native resident uses its separate pinned client receipt. The latest pure preflight suite passes **11 tests**; see [preflight-audit-tests.log](g02-evidence/preflight-audit-tests.log). Financial/frontend/backend application code, compiled artifacts, locks and existing historical data are unchanged by this follow-up. No staging operation or profiling was performed.


## Executor-policy amendment and operational authorization

On 2026-12-11 the user instructed that whichever model reads a goal is responsible for implementing it and authorized deployment and profiling. All twelve goal documents, the review README and roadmap now use model-neutral implementation ownership; historical executor evidence is retained unchanged. Authorization applies to the documented G02 private deployment and bounded profiling plan, including its release prerequisites. It does not expand the plan to other goals, collector/SQL-proxy restarts, forced eviction, retention changes or public exposure. The earlier approval blocker is resolved.
