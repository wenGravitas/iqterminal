# G02 — Attributable tracing and resource-budget evidence

**Status: implemented, locally validated and deployed privately under the user’s authorization; native prepared and foreground Pi evidence is retained; mandatory cold/warm baseline acceptance remains outstanding. G02 is not complete.** No G03 work has started. Reviewed release prerequisites were promoted through `dev`/`main` and immutable-release guards. Later harness/evidence revisions are distinguished from deployed application pins.

Authoritative scope: [G02 goal](../goals/02-trace-and-budget-ledger.md), [R1 context](../README.md), [target architecture](../05-target-architecture.md), [roadmap gates](../07-implementation-roadmap.md), [measurement requirements](../06-performance-and-acceptance.md). G01's accepted source/release manifest remains the rollback baseline; the actual G02 deployment is pinned below. Implementation was performed directly, without DeepSeek or delegated agents, following the user's executor preference.

## Initial source and runtime preflight (before authorization)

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

The G01 web route remains the existing private Tailscale route. At this initial observation candidate image digests and an immutable instrumented release did not yet exist; null runtime fields in the original local manifest describe that historical state. G01's stopped rollback containers/images and state mounts remain available.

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
- New harnesses: `scripts/g02/{preflight.mjs,preflight.test.mjs,capture.mjs,prepare-native.mjs,pi-foreground.mjs,replay-overhead.mjs,source-manifest.mjs}`.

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
| Backend aggregation/trace/SQL/compression/catalogue suites | **237 passed** after committed-catalogue regression |
| Pure aggregate/native/cold-capacity preflight gates | **14 passed** after fail-closed, certified-range and current-view scope audits; earlier receipts retained |
| Browser fixture + existing execution worker regression | **4 passed**, headless Chromium on x64; includes the added early TRev workspace restore regression |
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
| Instrumented immutable source/image pair deployed privately | **Deployed privately; exact role/source/image pins recorded** |
| Genuine native prepared/warm TRev/cold eligible disposable receipts with exact source/cache pins | **Native prepared and foreground evidence retained; qualified cold/warm cases remain open** |
| Staging byte/row/cost reconciliation and whole-path on/off overhead limitations | **Worker byte/row totals reconcile; whole-path costs remain unqualified** |
| Foreground Pi long-task/input/presentation trace with actual platform/display | **Recorded on explicitly authorized i3 workspace 9; software-rendering and observed viewport limitations retained** |
| Final staging/platform acceptance and G02 completion | **Not accepted; G02 remains incomplete** |


## Follow-up completion audit

The requirement-by-requirement [acceptance audit](g02-evidence/acceptance-audit.json) reverified application source/build/lock/contract pins and every original log hash. It treats local fixtures and component integration separately from genuine deployment/platform proof. Mandatory runtime and Pi gates remain incomplete.

The audit found and repaired preflight conditions that could admit a missing source head or accept declared contract hashes without comparing them with the diagnostic snapshot. The current gate rejects absent/malformed source cuts, unknown cold retention, missing continuity/product metadata, contract/release mismatch and unqualified image tags. It uses the incumbent aggregation identity validator rather than JSON property order. Server inventory alone no longer qualifies resident/reopened client labels; native resident uses its separate pinned client receipt. The pre-deployment pure preflight suite passed **11 tests** (subsequently extended to 13); see [preflight-audit-tests.log](g02-evidence/preflight-audit-tests.log). Financial/frontend/backend application code, compiled artifacts, locks and existing historical data are unchanged by this follow-up. No staging operation or profiling had been performed at that audit.


## Executor-policy amendment and operational authorization

On 2026-12-11 the user instructed that whichever model reads a goal is responsible for implementing it and authorized deployment and profiling. All twelve goal documents, the review README and roadmap now use model-neutral implementation ownership; historical executor evidence is retained unchanged. Authorization applies to the documented G02 private deployment and bounded profiling plan, including its release prerequisites. It does not expand the plan to other goals, collector/SQL-proxy restarts, forced eviction, retention changes or public exposure. The earlier approval blocker is resolved.


## Authorized deployment and live qualification follow-up — 2026-12-11

Actual runtime pins are in [g02-deployed-release-manifest.json](g02-deployed-release-manifest.json). The original [local manifest](g02-release-manifest.json) and initial audit are historical receipts, not descriptions of the current deployment. The immutable web release is `8114db8f981329c13c99ad40a77d65cb4f0e43ca-149069dbfff3b92226f31842cfba8a4a7cd9be18-diag`, private port 8443 → loopback 4181. Existing financial flags are retained, including R2 tiles disabled. Ports 8444 and 8446 remain unchanged; no public exposure was added.

The gateway is source `f16599588af3317c419bf6c80e70817096c1cc4b`, image `sha256:bde7f28269820def85f221f9de2f764cc577c5ccf856791c4a7497ececaa9a6c`. Both materializers are source `149069dbfff3b92226f31842cfba8a4a7cd9be18`, image `sha256:01c2563ea79c40097575d02d3d0f8576bec2d21b51b28fe74c152e5c19f1283b`. The gateway bundle rebuilt at 149069 is byte-identical to f165, so it was not restarted solely to change a label. Web image: `sha256:d960dbb48425ecc2182f86f82b1646a79d05a9092c65027983ea5c0eaa43d292`.

Container replacement preserved configuration, mounts, runtime dependencies and limits; each incumbent was stopped before the replacement accessed its writable cache. G01 containers/images and subsequent stopped candidates remain available for rollback. Raw configuration snapshots are private mode 0600 under `/home/daz/.local/share/iqterminal-g02`; they are not published as evidence. Collectors and the SQL-admission proxy were not restarted. Their IDs, images and start times are checked against the pre-deployment snapshot. Backend and frontend exact changed-file lists are retained in the staging evidence directory. Gateway default serving SQL was compared over 32 cases against its retained source: byte-identical, zero SQL executed by the comparison. Receipt: [gateway-query-equivalence.json](g02-evidence/staging-20261211/gateway-query-equivalence.json).

Live reopen exposed an instrumentation defect: read-only inventory omitted committed certified catalogues when their owners were not resident. Backend 149069 now reads only the bounded committed catalogue metadata, verifies checksum/identity and stats referenced objects; it does not instantiate owners, read payload objects or create demand. Regression verifies unchanged source/page counters, job metrics and file bytes, zero range owners, and checksum-invalid metadata remaining unavailable. Full backend suite: **237 passed**; typecheck passed. These receipts are under [staging-20261211](g02-evidence/staging-20261211/).

Frontend harness follow-ups fixed the installed Playwright import, retained hash-addressed first-mark screenshots, included worker/backend/gateway receipts, and reserved metadata requests within the 64-request cap. Preflight now validates the exact committed origin envelope/cut independently of an incomplete canonical job’s older descriptor. Thirteen pure preflight tests pass. Capture revision `b85989ba7f8ee1148f36cfb5e15687f99196de6a` starts its bounded measurement at the user action, narrows trace categories, drops demand before trace draining, reads trace chunks at 1 MiB, preserves unavailable diagnostic outcomes, and writes a phase-specific failure receipt. None of these harness changes alters financial application code.

### Genuine Pi access and bounded attempts

Authenticated Tailscale SSH verified `pi5.tailc14e8b.ts.net`: Raspberry Pi 5 Model B Rev 1.0, aarch64, approximately 8 GB RAM, Debian Chromium 156.0.8078.129. An isolated temporary **headless** profile used loopback CDP 9332, viewport 1366×768 and SwiftShader. This is actual Pi stage evidence, but does not qualify foreground display, hardware-GPU presentation, physical input or FPS. Tailnet/CDP latency around 748 ms adds substantial observer cost; screenshot marks are externally observed upper bounds. No headed window or personal browser session was opened. Foreground workspace isolation has not been independently established.

The first cold preflight proved absence of disposable TRev 13/9-tick product `22447f2d94bc2ca4a78bd74daa146282406a65c882fd9d409b6bfdbc3cff4af8`, free job capacity, retained source continuity, exact geometry and source epoch `54675496d4f9cb7f504ea3dddb02d8d78dc516259bcbc7d9e12f74d61cf8e730`. The actual attempt created that single allowed derivative. Its recording is **unqualified**: setup consumed the timer budget, verbose compositor output reached the 8 MiB cap and was truncated, then an unavailable gateway diagnostic route returned an empty body that the old recorder failed to parse. No valid presented screenshot or final timing receipt survived. This is not a successful cold sample or a censored paint-latency measurement. Pre/post inventories and failed recording hashes are retained. The product and historical data were not deleted; the one-new-product budget is consumed.

The subsequent warm case uses the same product and a fresh isolated client. Read-only preflight pins its committed certified origin `08e907b602666a00eb309f9aa74d42135467296452f76e6de2b8c7281a73acce`, admitted source interval 1797004500760–1797004671776 ms and cut 3621281787. It does **not** claim the full current fifteen-minute request or future live tail was already prepared. Maximum new products: zero; measurement limit: 45 seconds; total market-data cap: 64 including three metadata reads. Its outcome is retained separately below.

The native prepared case has not been run: no isolated already-prepared real native client is available. Opening a chart to obtain its own prepared preflight would violate the documented procedure. No fixture or unproved cache class was substituted. A new cold identity would exceed the approved one-product budget; deleting/relabeling the existing product would invalidate the cache-state evidence. Both remain explicit acceptance gaps.


### Retained warm outcome and accounting

The warm recorder exited **2**, preserving a partial outcome rather than accepting it. It issued 31 page market-data attempts plus three metadata reads (**34/64** total), without exceeding the request cap or creating another product. A first-history mark at **14,834.4 ms** is tied to an unchanged generation/ID screenshot hash `ac50f55a48f06bab1a01e233ea586ed0001da4f82305d5d78a9c2a570aec8095`; coverage was **partial and stale at that mark**. No first-current, viewport-complete or indicator-ready mark was established. This observer-dependent single mark is not a performance percentile or a completion time. The visible screenshot says “Earlier candles not loaded.”

The parseable compositor file contains 30,336 events and 8,168,607 bytes, but the recorder’s data-loss/truncation flag is **true**. It cannot qualify a complete presentation timeline. The page observer retained one 415 ms long task and no physical input events. This headless SwiftShader result is not foreground Pi acceptance. The 45-second configured observation limit excludes setup and teardown; this run did not record an independent driver elapsed-duration receipt, so the exact action/stop boundary is not independently qualified. A subsequent harness-only fix uses the monotonic driver clock and records that duration; it is syntax/preflight checked, not live measured. No additional live sample was silently substituted.

[reconciliation.json](g02-evidence/staging-20261211/reconciliation.json) independently sums retained records: **1,755,275 decoded aggregation bytes** match the existing worker metric; **2,151 received candle updates** match the legacy update counter (2,141 unique resident bars are a different measure). Sixteen completed aggregation request records and one cancelled request account for seventeen issued requests. Including two capabilities responses gives 1,756,105 bytes on both transport and JSON-decode spans. Sixteen correlated HTTP content lengths match encoded trace bytes exactly; two transport records lack independent browser-header corroboration. Encoded compressed bytes are not equated with decoded JSON bytes. Nested elapsed spans are not summed as total latency.

Worker/main rings retained 125/61 records with zero drops or evictions. Backend/gateway rings were bounded at 512 but had evicted records from the longer shared owner run (11,840/7,010 evictions at the captured postflight); their histograms include work beyond this measurement and cannot be billed as warm-case whole-path costs. Missing stage detail, whole-path on/off overhead, indicator readiness, native allocations and complete memory ownership remain unavailable. Existing SQL proxy queue headers are usable; proxy-ring detail was not deployed. Local captured-replay overhead remains separate from this live attempt.

[artifact-index.json](g02-evidence/staging-20261211/artifact-index.json) retains exact byte/hash receipts for cold/warm pre/postflight snapshots, worker/backend/gateway records, screenshot and argument-filtered compositor files. JSON artifacts are gzip-compressed without changing their original bytes; verify the stored and decompressed SHA-256 values in the index. The invalid truncated cold compositor prefix is deliberately retained as failed evidence. No execution payloads, raw container environment/configuration, credentials or full workspace storage are published.

### Teardown, runtime state and next acceptance boundary

After closing the measurement’s owned client and releasing its demand, final bounded diagnostic snapshots were retained. All three G02 services were replaced with the **same images/source/configuration/state mounts and trace flag disabled**. They are healthy; disabled diagnostic endpoints return 404 by design. The first flag-disable health verifier incorrectly expected an exposed disabled diagnostic body, received the expected 404 and restored its previous gateway automatically. The verifier was corrected to require 404 and retried successfully; both attempts are recorded. An earlier image build’s invalid local `FROM sha256:` syntax also failed before any container replacement and was corrected to use an exact-ID-verified local base tag. Neither failure changed financial/query policy or data ownership.

Owned headless CDP/browser and tunnel have stopped. The diagnostic web release remains private on 8443; data collection flags are off. Original G01 and profiled G02 containers/images remain retained. Collectors and SQL proxy were compared to the **original** operational snapshot, not merely the latest retry snapshot: IDs, images and start times are unchanged. Existing staging checkout changes were preserved.

The documented one-new-product budget is consumed by the failed cold attempt. To obtain another absent cold sample requires authorization for **one additional disposable TRev identity**, with fresh nonmaterializing retention/continuity/object/capacity preflight, no eviction, and the same ≤60-second/64-request cap. The native case additionally needs an isolated already-prepared real native view (or separately authorized bounded preparation). Foreground Pi acceptance needs an independently verified isolated display/profile/CDP session; the repository headed-browser guard currently refuses unverified windows. No desktop isolation guard was bypassed. These are the remaining operational/input boundaries; general deployment/profiling authorization is already granted and is not being requested again.

**Final acceptance: incomplete.** Local instrumentation, contract alignment, deployment and partial live accounting are evidenced. A qualified cold sample, native prepared sample, complete foreground Pi/input/presentation evidence and final whole-path qualification remain open. No G03 implementation or G02 completion claim follows from these partial receipts. The [final audit](g02-evidence/staging-20261211/final-audit.json) verifies artifact hashes, private release identity, disabled diagnostic endpoints, unchanged source epoch, retention of all four original product IDs, exactly one added product and a final queued backlog of zero. [critical-stages.json](g02-evidence/staging-20261211/critical-stages.json) records observed stages and explicit unavailable attribution; it is not a fabricated whole-path total.


## Additional authorization and foreground Pi follow-up — 2026-12-11

The user authorized bounded native preparation and one replacement cold product, then explicitly designated **i3 workspace 9** for the foreground session. This resolves the previous access/display boundary. Dedicated temporary Chromium profiles were used; no personal browser CDP endpoint, tabs, credentials or profile contents were accessed. Read-only i3 metadata confirmed workspace 9 and its owned window on HDMI-1, 1920×1080 at 60 Hz. A foreground window was launched only after this explicit instruction, without changing the general headed-browser guard.

The backend image/source pair remains unchanged. The three diagnostic flags were temporarily enabled under owner run `g02-replacement-20261211`, then disabled again after the bounded attempts. The source-pinned release and existing financial/query/cache/persistence policies are retained. The updated [deployed manifest](g02-deployed-release-manifest.json) contains current container IDs and prior observations. Both source repositories are clean and published on their feature branches; no application-source rollout was required for these harness fixes.

### Native prepared view and foreground evidence

[Foreground evidence and acceptance index](g02-evidence/foreground-20261211/acceptance-and-artifacts.json) retains the source preflight, separate preparation receipt, exact native object hash, bounded trace, input events and screenshot. On the actual arm64 Pi (hostname `pi`, Node v22.24.0, 8,342,212,608 bytes RAM), preparation took **21.121 seconds and six market-data requests**. It obtained 1,000 accepted real native candles with ready coverage; the subsequent read-only resident preflight pinned thirty contiguous closed one-minute objects and their unchanged generation/source/hash. Preparation is explicitly separated from measured performance.

The Pi-local measured case exited **0**, observed for **3,239.656 ms**, and used **three market-data/metadata requests**. It retained complete, non-stale first-history and viewport-complete marks at approximately **3,201.5/3,201.7 ms**, tied to screenshot SHA-256 `fb04e8a554c59fc8df988d3f9ddae8b8a4804709dde7e959ee5a06d50c11f4ca`. The compositor trace is **701,161 bytes**, parseable and without its data-loss/truncation flag. The same sole owned window was verified foreground on workspace 9 before and after the case; the page reported `visibility: visible`. The screenshot was visually inspected and depicts the pinned closed native candles. This establishes the minimum foreground/input/presentation evidence; it does not prove physical scanout or FPS.

The native observer retained trusted **CDP-generated** pointer/click events and Event Timing durations (including 80 ms pointerdown and 72 ms click entries). These are not human physical-device latency measurements or independent samples for percentiles. Buffered long-task entries include preparation; do not sum them as measurement-only CPU time. First-current is correctly absent for this closed historical viewport, and indicator readiness remains unavailable because none was selected.

The observed GPU path was **ANGLE SwiftShader Vulkan software rendering**, with hardware GPU compositing disabled. No hardware-Pi GPU throughput qualification or 60fps claim follows. A planned 1366×768 viewport override did not survive the recorder’s CDP reconnect: the actual screenshot IHDR and independent window read establish **1918×969**. The [observed native manifest](g02-evidence/foreground-20261211/native-observed-manifest.json) records the actual geometry and raw-receipt hash while preserving the original planned viewport separately. Raw receipts are not rewritten. Future native preparation now pins the real physical viewport and capture rejects a reconnect mismatch.

The first remote-driver native attempt is retained as unqualified: its 22.903-second observation recorded complete candidate coverage and foreground input but no stable screenshot generation. Tailnet round trips allowed ongoing live model generations to advance between checks. Moving the recorder to the Pi’s local loopback CDP produced the successful native case above. No financial model or rendering algorithm was changed to force stable IDs. Recorder dependencies were the existing locked Playwright 1.64.0 packages, copied to a private temporary directory; no dependency or lockfile change was introduced.

### Replacement cold failure, window isolation correction and remaining gate

The replacement preflight proved absence of candle-only TRev **14/10 ticks**, product `14a988d896d00767dfcb2452903bdbb37c1cbaf568f07bb2aff4bfa51e8815cc`, retained source continuity, unchanged epoch and free capacity. A separate planning metadata request was reserved by reducing the recorder cap to 63, retaining an aggregate maximum of 64. The attempt created that single authorized product, then failed at the **15-second diagnostic-hook startup wait**. Its failure receipt records five page requests and one recorder metadata request (plus the separate planning read), no request-cap breach, unknown final measured duration and `measurementQualified:false`. No final painted-ID, worker or complete compositor receipt survived. It is not accepted as a successful cold baseline.

Investigation identified a foreground recorder defect: creating another Playwright browser context/window could let the class-only i3 check focus the original window rather than prove the actual chart target was foreground. The old check did not establish exact target ownership; this is a confirmed control defect, while the sole cause of the cold startup timeout is not proven. The recorder now **reuses the one blank page in a fresh dedicated default profile**, imports only its pinned one-panel storage values, creates no additional foreground window/context, requires exactly one owned window, and checks that same X11 window ID after measurement. It focuses only this verified window on authorized workspace 9. Native resident mode uses its already prepared sole window.

A separate real-Pi blank-page safety check confirmed the exact owned window was visible, focused and isolated on workspace 9, rejected an incorrect target window ID, and issued **zero market-data requests**. Early trace selection with a saved TRev workspace was also tested as an explicit deterministic fixture: application startup succeeds. All **four** readiness/early-selection/execution-worker browser checks pass; all **fourteen** pure preflight checks pass; frontend typecheck and harness syntax checks pass. These are local/safety validation, not a substitute cold sample. Bounded bootstrap-error evidence is now retained when startup cannot initialize.

Fresh read-only evidence shows the 14/10 product has an incomplete canonical state and no committed certified range. The earlier 13/9 prepared catalogue is outside the current live fifteen-minute request window. Both are explicitly rejected for a new warm current-view case; no chart was opened to manufacture their own warm preflight. Preflight now rejects such unrelated old prepared ranges during current-view navigation. A subsequent warm case can use a successfully created current cold product naturally, without another new identity or eviction.

All six present products remain preserved, including the four original G01 IDs and the two identities authorized across the two rounds. Source epoch is unchanged. The final snapshot has queued backlog zero. Collectors and SQL proxy still have their **original** IDs, images and start times. All three G02 services are healthy with trace flags disabled and diagnostic endpoints returning 404. Owned browser processes, local fixture server and loopback CDP/gateway tunnels were stopped; private evidence/profile directories were retained.

The replacement product’s absence budget is consumed. A concrete pending request asks authorization for **one further disposable 15/11-tick product**, then one warm case using that same identity, each within 60 seconds/64 requests and with fresh nonmaterializing continuity/retention/presence/capacity checks. No such product has been created. This is a new product-budget boundary from the recorded operational plan, not a request to repeat general deployment/profiling approval or workspace-9 authorization.

**Current acceptance: G02 remains incomplete.** Native prepared and minimum foreground Pi evidence are now recorded with exact platform/geometry/observer limitations. Qualified cold/warm cases and final whole-path acceptance remain outstanding. G03 has not started. The complete evidence, failures, decisions and release pins are retained for review; no failed attempt or unknown byte/cost is silently converted to a pass or zero.
