# G02 diagnostic trace and budget protocol v1

Implementation: FE `src/history/{trace-contract,trace,readiness}.ts`; BE `src/shared/history/trace-contract.ts` and `src/history-trace.ts`. Check exact shared bytes using `node ops/sync-history-trace-contract.mjs --check` in the backend. The existing aggregation sync includes the pure `trace-kernel.ts` numeric hook. No financial wire/checkpoint version changes.

## Selection, bounds and privacy

Default off. Backend requires both `IQ_HISTORY_TRACE_ENABLED=1` and a valid `IQ_HISTORY_TRACE_RUN`; optional `IQ_HISTORY_TRACE_SAMPLE_EVERY=N` (1–10,000). Frontend requires a development or `VITE_DIAGNOSTICS=1` build and explicit `window.__terminal.historyTrace.configure(runId, N)`. An isolated harness may set `window.__IQ_HISTORY_TRACE_SELECTION={runId,sampleEvery}` before application scripts, enabling startup tracing in the main realm and sending configuration before worker subscriptions. Ordinary builds ignore early selection; the debug API and worker configuration are diagnostic gated.

Each process/page/worker has a unique clock domain. The common schema allowlists run/request/view IDs, consumer generation, opaque product ID, source epoch/revision, protocol, stage, monotonic start/duration, counts (encoded/decoded bytes, rows, cells), cache tier, queue priority, retry, result and reason. Additional runtime fields are discarded. No tuples, prices, quantities, SQL, URLs, credentials, workspaces, free-form errors or per-trade logs are recorded. The legacy bounded history traces and Server-Timing format remain intact; their existing error/URL fields are not copied into protocol v1.

Limits: default 512 terminal records (constructor maximum 2,048); 64 child intervals per span; one fixed histogram per enumerated stage with buckets ≤1/4/16/64/256/1,024/4,096/>4,096 ms; 128 resident budget entries; 64 source-clock events; 16 readiness owners. Diagnostic errors drop records and increment a counter. Ring eviction has its own counter. Selection/reset invalidates old spans and clears diagnostic state. Disabled `begin` returns before clock reads or span/record allocation. Existing wrapper callbacks can still allocate at page/request granularity; no claim of zero total application allocation is made.

Sampling selects root spans; their children inherit sampling. Counters describe sampled observations, not the complete production workload. Independent roots created for deferred producer quanta or later rendering share correlation IDs, but are not children of an already finished HTTP response.

## Accounting and clocks

`durationMs` is inclusive process-monotonic elapsed time. `exclusiveMs` subtracts the union of completed child intervals, so parallel children do not double count. It is null if children remain active or the interval bound overflows. Do not sum inclusive spans, different roots, client/server durations, or nested legacy Server-Timing fields as end-to-end time. Histograms separately expose inclusive/exclusive totals and unknown-exclusive counts.

Decimal input parsing/positivity normalization in the incumbent reducer uses one page-owned numeric accumulator. The hook adds no per-trade trace objects and catches diagnostic clock failures. Its single record is tagged `timing=accumulated-synchronous`: duration is accumulated synchronous normalization time, **not a contiguous wall-clock interval starting at `startMs`**. The parent subtracts this disjoint synchronous contribution from its exclusive duration. It does not claim to isolate every Decimal operation inside formation; subsequent exact arithmetic remains reducer time. Algorithm, precision, source tuple representation and publication order are unchanged.

Source/durable timestamps have separate event kind, wall-clock domain and nullable uncertainty. Source timestamp events are aggregate checkpoint observations, not per-execution logs. No client/server/source wall-clock subtraction is used for latency. Exchange/received clocks not available at an aggregate boundary remain unavailable; no invented zero uncertainty.

## Stage coverage

| Boundary | Instrumentation / limits |
| --- | --- |
| Gateway, dispatch, consumer abort | HTTP finish/close and proxy spans; reuse existing request and view IDs. SQL cancellation ownership remains its separate unique operation ID. |
| SQL admission / execution / response / parse | Existing priority and admission rules unchanged. SQL proxy queue spans, SQL headers, body transfer, decoded bytes and decoded row counts. Legacy queue header remains available when the old SQL proxy is retained. |
| Producer admission / work | Serialized owner queue, deferred per-job request correlation in a separate bounded memory map. No trace metadata in durable financial checkpoints. |
| Discovery / object read | Catalogue reader RPC envelope and bounded filesystem object reader. SQLite worker internal queue/driver breakdown and S3 internals are unavailable without corresponding receipts. |
| Decompression | Certified scan-buffer decompression. Browser HTTP decompression is unavailable separately; browser-decoded transfer byte counts remain observable. Other unexercised archive codecs are explicitly unobserved. |
| Normalization / formation | Page-level accumulated Decimal normalization plus remaining incumbent reducer work. No reducer algorithm or threshold changes. |
| Restore / validation | Build restore, certified store/reference validation and worker response validation. Detailed validation subchecks remain inside their parent stage. |
| Persistence | Existing serialization/hash, file write, file fsync, directory fsync, catalogue manifest and prune boundaries. No new checkpoint or fsync cadence. |
| Worker / main / renderer | Transport/JSON decode, validation, merge, resident candle cache hit, chart snapshot/patch, draw submission, tile discovery, projection/path and raster envelopes. Projection stage includes existing path preparation; it is not a GPU execution timer. |
| Paint / indicators | External stable-candidate screenshot receipt required. Automatic compositor scanout, exact first physical display presentation, and unverified indicator readiness remain unavailable. |

Every snapshot enumerates stages with no sampled observations under `unavailable`. A receipt must explain each unobserved stage rather than treating it as zero. Long tasks and input event timing are captured in bounded browser observer arrays by the harness. A foreground Pi trace requires actual Pi/browser/display evidence; x64 headless fixtures do not qualify. RAF intervals and draw submissions are never FPS evidence.

## Resident ledger

Kinds: encoded cache, decoded rows, transfer buffers, model arrays, geometry estimate, raster estimate, untracked native. Known bytes and unknown-entry counts are separate; kind peaks survive owner release. Native bytes are always null. Transfer chunks/merged byte buffers and packed tile/model arrays use actual byte lengths. Strings, JS objects/maps, retained indicator internals, Path2D, browser/GPU driver allocations, IDB encoded-cache size and aggregate backend decoded state remain unknown where no reliable measurement exists. Canvas raster sizes are estimates. Backend disk checkpoint JSON bytes are labelled **disk**, not resident memory. There is no claim of whole-process memory closure.

Disposal releases temporary buffers, tile cache/renderer ownership and service ownership. Readiness owners tied to panel IDs disappear on panel disposal. Configuration off resets all diagnostic ledgers; no data products are removed.

## Read-only preflight and presentation

Private loopback materializer `GET /aggregation/diagnostics`, enabled only with the owner trace flag. Gateway pass-through: `/v2/history/aggregation/diagnostics` (optional existing market selector removed before internal forwarding); gateway trace ring: `/v2/history/trace-diagnostics`. Normal selected private frontend proxy prefixes remain unchanged. No public route is added or enabled by local implementation.

Inventory copies resident descriptors, committed catalogue references and source pins. It reads only the existing bounded native source checkpoint and uses at most 2,048 `lstat` calls for derivative descriptor/catalogue/object presence. It never calls application `source`, `tickSize`, `enqueue`, `tick`, SQL, payload readers, publication, eviction, or lease refresh. Filesystem metadata/source-checkpoint reads may affect OS metadata caches; derivative payload/application caches are not warmed. Metadata presence is not integrity validation or a promise against subsequent publication/eviction. Response cap: 4 MiB; source checkpoint cap: 4 MiB. Missing/oversized/unreadable metadata is unavailable and fails preflight.

`scripts/g02/preflight.mjs` accepts only saved read-only inventory and an exact manifest. It rejects release/epoch/spec/geometry/range/cut/object mismatches and unqualified cache classes. A disposable cold candle-only TRev key must match the incumbent identity recipe, source retention/gaps and a free job slot; it never creates or deletes a product. Warm derivatives may remain usable after raw-prefix expiry; an absent expired derivative cannot qualify as cold. Native venue cache/archive object inventory is not exposed by this aggregation endpoint and **cannot qualify a native baseline through this adapter**. Native resident acceptance uses the separate `window.__terminal.historyTrace.nativePresence(panelId)` view and `preflightNative` gate. This reads already accepted client candle IDs/revisions, selection generation, native version-ledger count and honest native viewport coverage, without subscription, request, materialization or cache mutation. It permits only a pinned contiguous closed one-minute window (≤1,000 objects) already resident in a real, current prepared client; fixtures, unknown/partial coverage and generation/source/revision drift fail. Native venue candles use their native source/generation/object digest, not a fictitious raw aggregate-execution epoch. A real pinned receipt remains an open staging gate, not a chart-probe fallback.

Readiness currently qualifies the base candle view; Footprint/other main modes and unverified indicator layers remain unavailable, rather than inheriting native-underlay completeness. It captures actual visible stable candle IDs/revisions from a submitted chart generation, alongside current/stale and complete/partial/unknown coverage. No completion mark is produced by request or draw completion. External capture requires unchanged candidate IDs/generation/coverage across a CDP screenshot and a retained SHA-256 digest. First-history may disclose partial/stale history; first-current excludes stale and requires the visible latest forming candle (a live feed status over historical closed bars is insufficient); viewport-complete requires complete, non-stale coverage. Indicator-ready remains null until separately verified. These marks bound the first externally observed presentation, not exact first physical scanout.

## Reproduction

Use Node v22.23.4 from `/home/daz/.nvm/versions/node/v22.23.4/bin`. Local-only commands:

```sh
# frontend checkout
pnpm exec vitest run tests/history-budget-trace.test.ts tests/history-trace.test.ts tests/history-scheduler.test.ts tests/execution-aggregation-service.test.ts tests/candle-aggregation.test.ts tests/scheduler.test.ts tests/heatmap-tile-client.test.ts tests/heatmap-tile-renderer.test.ts tests/heatmap-tile-cache.test.ts --maxWorkers=2
node --test scripts/g02/preflight.test.mjs
pnpm exec tsc --noEmit
VITE_DIAGNOSTICS=1 pnpm build
node --import ../iqterminal-server/node_modules/tsx/dist/loader.mjs scripts/g02/replay-overhead.mjs
# backend checkout
node ops/sync-aggregation-contract.mjs --check
node ops/sync-history-trace-contract.mjs --check
pnpm exec tsc --noEmit
pnpm exec tsx --test tests/aggregation*.test.ts tests/sql-admission.test.ts tests/sql-proxy*.test.ts tests/history-trace.test.ts tests/http-compression.test.ts tests/storage-catalogue*.test.ts
pnpm build
```

Fixture browser tests require a verified feature-checkout loopback Vite server and the existing headless/workspace-isolation policy. Run `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4192 pnpm exec playwright test tests/browser/history-budget-trace.spec.ts tests/browser/execution-aggregation-worker.spec.ts --reporter=list`. These are explicit fixtures, not a live-connectivity fallback.

`scripts/g02/source-manifest.mjs` pins current source revisions, full source-tree hashes, shared contracts, locks and local build artifacts without contacting staging. `scripts/g02/preflight.mjs MANIFEST.json READONLY-SNAPSHOT.json` only evaluates saved evidence. `scripts/g02/capture.mjs --authorized-profile MANIFEST.json OUTPUT` is reserved for a separately approved isolated private browser run; it fetches fresh nonmaterializing inventory before opening any chart. It refuses an unqualified manifest. The plan JSON intentionally contains null live source/product/platform values: it is not an executable or accepted runtime manifest.

The capture runner supports aggregate cases and a separate `action=native-resident` case on exactly one prepared private tab in an explicitly isolated profile. Native preflight is read-only and precedes the timed retained-window navigation; the runner never opens a native chart to discover whether it was prepared. Empty-client cases require a pinned single-target workspace, isolated browser context/profile and navigation action; tracing starts before application scripts and the timer uses navigation timing origin 0. Selection cases start immediately before selecting the chart. Retain all response statuses/retries up to 64 market-data requests and 60 seconds per case, then close only the explicitly isolated context/browser. Native prepared-view evidence remains required. The user made foreground Pi acceptance optional for G02 on 2026-12-13. A full input/compositor CDP trace, actual platform pins and live cache-class verification are required before interpreting the bounded observers as platform evidence.

The runner additionally captures an argument-filtered CDP timeline/input/compositor trace in an explicitly isolated browser with no existing application tabs: 4 MiB continuous trace buffer, 8 MiB artifact cap, 10-second drain deadline. Buffer loss/truncation fails capture acceptance. Trace collection starts before navigation and shares the 60-second case deadline. Platform acceptance remains false until the actual foreground Pi/platform/display and trace are reviewed.

Preflight follow-up: observed backend release/contract pins must match the manifest; image pins require SHA-256 digests. Missing source heads/continuity or unknown cold retention fail closed. Product identities use the incumbent aggregation validator. Server-only inventory cannot establish a resident or reopened client cache class; those labels require separate client evidence. The three planned cases remain native resident, empty-client/prepared-server TRev, and absent eligible disposable TRev.
