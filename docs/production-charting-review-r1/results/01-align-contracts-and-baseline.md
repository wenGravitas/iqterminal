# G01 — Contracts and reproducible baseline: implementation result

**Status: local implementation and validation completed; G01 remains INCOMPLETE pending approved immutable staging deployment and genuine compatibility acceptance.** No G02 work was started. This result is an implementation record, not release approval or performance qualification.

## Source state and instructions rechecked

| Scope | Initial observation on this host | Candidate |
|---|---|---|
| Frontend | Clean `dev` / `origin/dev` at `592733b432f53f53db20d7d7cc30fa493db1bf25`; audit pin `4e8974e` superseded | Application commit `a389ee0f6e6fd211ba6cab1ee9b3d82b13a49460` on `feature/g01-align-contracts-baseline` |
| Backend | Expected adjacent checkout was absent. Restored an ordinary clone from the existing GitHub repository. `origin/dev` is `8056d9972ba38de111ebcb50d7dbf0e2280c84cf`; `main` / `origin/main` is `03364cf5695e422c537bd876dbf4a05627d9cf96` | `f95cafa16577733c2bebdb79c93699e9896f563d` on `feature/g01-align-contracts-baseline`, based on the audited local-dev commit `03364cf` |
| Deployment checkout | `/opt/iqterminal/staging`, `codex/order-walls-r2-release`, `491e7f24025ef56e4f909b593d3e9ec06321a7be`; dirty compose / ClickHouse configuration and existing untracked deployment/state directories | Untouched; not used as development source |
| Aggregation workers | Both image revision labels still identify `25ed532f0401a7f5c889e71e95decb246122563f` | Candidate not deployed |
| History API | Image revision `144971d2567a49ca6aa04d6f5d3eedf29438da80` | Existing gateway ownership recorded; no restart |

The hydration commit previously described as unpushed in the audit is now reachable from GitHub `main`; that current observation does not authorize changing branch alignment. Backend development started from the preserved audited local-dev revision, not the older GitHub `dev` tip. No existing refs were normalized. No development worktrees were created.

Read the authoritative goal and all requested supporting review documents in full. Followed frontend `AGENTS.md` and checked parent/nested instructions. The referenced `/home/daz/.codex/AGENTS.md` is absent; no replacement routing policy was invented. Initial implementation used DeepSeek/OpenCode. Following the user's explicit instruction, stopped its executors and completed the remaining matrix tests, review corrections, validation and evidence directly. No Codex subagents were used.

No push, merge to shared branches, deployment, public exposure, collector enablement, source query/materialization against staging, cache deletion, TTL/epoch change, restart or persisted-data migration was performed.

## Decisions and provenance

1. Located exact deployed commit `25ed532` through GitHub `feature/candle-aggregation-r1-complete`, tip `dba5e978bdf37a739d07016e5c6bfe32b75a3380`. Its parent is `03364cf`, which preserves retained-candle VWAP hydration. The dirty staging Git store lacked `25ed532`; a runtime label alone was insufficient provenance.
2. Reconciled that commit as backend `063b4f7`. `git diff 25ed532 063b4f7` is empty: the cherry-pick tree exactly matches the deployed source. Its existing immutable materializer bundle SHA-256 is `2c9fda4834f4b337042a05471ef8b401eb5cfbb82425de5bbcbd9bc1b9970608`.
3. Preserved `AggregationJobs.materializeSessionVwap` byte-for-byte from `03364cf`; method SHA-256 `76efdd43cf7acb71b2edc3a3750b7630792939a7bb3e628177601b1a400ce22e`. Certified projection remains a separate use of the incumbent exact `SessionVwapReducer` over certified candle UTC summaries. No VWAP formula or candle formation rule changed.
4. Kept default capability v1 schema unchanged because old clients reject unknown fields. Explicit `capabilityVersion=2` negotiates the certified detail list. The endpoint rejects duplicate/unknown version parameters. Canonical v4 VWAP remains supported independently of certified-detail advertisement.
5. New clients try v2 first. Only HTTP 400 with either exact bounded, validated message `Invalid aggregation capability market` or `Unsupported aggregation capability version` permits one v1 retry. Authentication failures, unrelated client errors, malformed bodies and network/server failures do not downgrade. An old server's v5/v6 advertisement alone cannot enable certified VWAP.
6. Unsupported certified VWAP stays refused through Retry. Capability gain can re-admit the matching source's subscription; another source cannot re-admit it. Canonical time-bar VWAP is unaffected by source-wide certified flags. Explicit fixture selection remains separate from real-source negotiation.
7. Ran contract sync in **check mode before implementation**: failed at `certified-wire.ts`, reproducing the audit. After the exact serving port, check passes. Write mode was unnecessary; no extra generated changes or import-extension drift were introduced.

Local commits: backend `063b4f7` (serving port), `c70b57a` (capability negotiation), `f95cafa` (matrix); frontend `610f4215` (negotiation), `a389ee0f` (review fixes). Results/evidence commits are separate from these application pins.

## Compatibility and feature flags

| Transport / scope | Candles | Footprint | Trade Size | Session VWAP |
|---|---|---|---|---|
| v4 canonical, old/new backend | Supported | Supported | Supported with six validated boundaries | Supported; retained-candle hydration preserved |
| v5 certified, old backend `03364cf` | Supported | Supported | Supported | Explicit refusal |
| v6 ranged, old backend `03364cf` | Supported | Supported | Supported | Explicit refusal |
| v5 certified, candidate backend | Supported | Supported | Supported | Exact origin summaries; missing UTC prefix stays partial |
| v6 origin, candidate backend | Supported | Supported | Supported | Exact retained origin summaries; no invented cross-origin prefix |
| v5 canonical fallback | Supported | Supported | Supported | Refused by incumbent canonical-to-certified adapter |
| v6 canonical historical selector | Supported retained history | Supported retained history | Supported retained history | Explicit refusal |

Unknown details are refused on every transport. v5 requires `CANDLE_AGGREGATION_CERTIFIED_ENABLED=1`; v6 additionally requires `CANDLE_AGGREGATION_RANGES_ENABLED=1`; aggregation serving requires `CANDLE_AGGREGATION_ENABLED=1`. Admission remains gated before job calls. A retained historical certified origin may expose only its own proof-backed partial summaries; nothing upgrades them into a missing canonical/session prefix.

| Client / server | Result |
|---|---|
| Old v1 client / new backend | Default v1 schema retained; existing wire behavior preserved. Old clients can already request certified VWAP and the candidate serves it. |
| New client / old backend | Explicit v2-query refusal permits v1 metadata; ordinary v4/v5/v6 behavior remains, while certified VWAP is refused locally without explicit detail support. |
| New client / new backend | v2 detail negotiation enables certified/ranged VWAP when the transport gates permit it. |
| Capability arrives after subscription | Existing canonical time behavior retained; unsupported event VWAP is blocked, including Retry; matching-source capability gain recovers it. |

Native DOM, OpenAlgo Canvas2D, Float64 financial authority, existing source ownership, workspace IDs, exact reducers and trading gates were retained. No renderer, aggregation architecture, source retention or scheduler redesign was included.

## Changed files

Frontend:

- `src/feed/aggregation-capability.ts`: explicit v2 schema and validated details, strict v1 compatibility.
- `src/feed/aggregation-capabilities.ts`: bounded negotiation and exact version-refusal fallback.
- `src/feed/execution-aggregation-service.ts`: certified VWAP gate, time-bar preservation, Retry refusal and source-scoped recovery.
- `src/feed/worker.ts`: negotiated detail wiring and explicit fixture behavior.
- `tests/aggregation-capabilities.test.ts`, `tests/execution-aggregation-service.test.ts`: compatibility, malformed/refusal, lifecycle and retry regressions.
- This result, JSON manifest, verifier and `g01-evidence/` receipts.

Backend:

- `src/aggregation-admission.ts`, `aggregation-certified-owner.ts`, `aggregation-certified-response.ts`, `aggregation-jobs.ts`: exact deployed serving reconciliation; canonical hydration retained.
- `src/shared/aggregation/certified-wire.ts`, `certified-wire-validation.ts`: reconciled shared contract.
- `src/footprint-materializer.ts`: explicit capability version validation.
- `tests/aggregation-admission.test.ts`, `aggregation-range-jobs.test.ts`, `aggregation-jobs.test.ts`: serving, detail matrix and capability acceptance.

## Reproducible baseline and final checks

Receipts are preserved in [`g01-evidence/`](g01-evidence/), rather than relying solely on temporary logs. Final independent checks used Node `v22.23.4`; initial execution used `v22.22.1`. Dependency locks were preserved. `npm ci` on the restored backend reported existing dependency advisories; no dependency changes were made.

| Check | Baseline / candidate evidence |
|---|---|
| Unchanged FE `592733b` | 23 focused files / 180 tests passed; typecheck/build passed |
| Known FE failures, unchanged source and candidate | Exactly 2 failed / 25 passed: Footprint Totals reload expectation (`showCandleDuration` field) and HTTP-error body cancellation (`vi.fn()` expected once, got zero). Assertions untouched. |
| Original BE `03364cf`, unmodified Git-archive test snapshot | 170 tests passed; the contract check fails at `certified-wire.ts` as expected. This is an unmodified Git-archive test snapshot, not a development worktree |
| Final FE focused aggregation / execution-VWAP set | 23 files / **190 tests passed** |
| Final BE `npm run test:aggregation` | Contract check plus **173 tests passed** |
| Both typechecks | Passed |
| FE `npm run build -- --mode staging --outDir /tmp/g01-candidate-fe-dist` | Passed with candidate SHA and manifest flags; existing bundle-size/dynamic-import warnings remain |
| BE full `npm run build` | Passed, including all bundle targets; subsequent backend change is test-only |
| Source-pair verifier | Passed; shared contract SHA-256 `fb356659acdd2e3e230633d8fbc07b24225ad29d894a894f9b950624e77698d7` |
| Explicit fixture browser | **6 passed** on frontend application commit `a389ee0f`; headless Chromium and a loopback Vite server from the feature checkout |

The backend matrix exercises v4/v5/v6 with all four details, IDs across detail views, v5/v6 origin identity, overlapping proven canonical IDs, partial mid-session VWAP, unknown details, refused canonical-history VWAP and unchanged raw-read count during retained projections/hydration. Existing suites cover malformed wire/session cases, expired/missing prefixes, canonical hydration and range continuity.

Browser command: `PLAYWRIGHT_BASE_URL=http://127.0.0.1:14173 pnpm exec playwright test tests/browser/execution-aggregation-vwap.spec.ts tests/browser/certified-aggregation.spec.ts tests/browser/execution-aggregation-worker.spec.ts tests/browser/execution-history-controls.spec.ts tests/browser/aggregation-capabilities.spec.ts --reporter=list`. These exercise VWAP source settings without resubscription, UTC clipping, event positions, certified/canonical metadata, source controls, unavailable earlier history and isolated historical Retry. The unavailable-history UI check injects an explicit fixture state; it is not genuine-source coverage. Saved logs/screenshots identify this distinction. Test-generated changes to older artifact paths were restored after copying the new receipts here.

No performance claim follows from these deterministic tests or browser durations. Other full-suite/browser baseline issues described in the review were not broadened into unrelated repairs or claimed to pass.

## Manifest, runtime ownership and R2

[`g01-release-manifest.json`](g01-release-manifest.json) pins both source commits, lock hashes, shared-file hashes, models, required flags, observed runtime image IDs/repository digests, route ownership and release prerequisites. Reproduce the committed-source contract check with:

```sh
python3 docs/production-charting-review-r1/results/g01-verify-manifest.py
```

Hash recipe: ordered UTF-8 filename, NUL byte, exact frontend source bytes for every listed shared file. Backend comparison permits only the sync script's explicit `.ts` import-extension rewrite. The verifier reads Git objects and does not modify either checkout.

Content-hashed local build outputs are preserved under `/home/daz/.local/share/iqterminal-g01/a389ee0f6e6fd211ba6cab1ee9b3d82b13a49460-f95cafa16577733c2bebdb79c93699e9896f563d`; see [`candidate-assets.json`](g01-evidence/candidate-assets.json). They are **unpromoted local build evidence**, not a deployed immutable release. Candidate runtime image digests deliberately remain null until that operational phase.

Current metadata was refreshed read-only, including image inspection and copies of the running web container's static route files. The observed 4181 release manifest identifies frontend `b626a48e…` / backend suffix `8056d99…`; its inherited image revision label identifies the base history image and is not frontend asset authority. Its route hash matches its release manifest, but it has no explicit aggregation route: requests match `/market-data` and the `server` history upstream `127.0.0.1:18911`. The candidate source explicitly routes aggregation/capabilities through `candleAggregation` at `127.0.0.1:18780`, then the history gateway chooses materializer `18788` / `18789`. Existing runtime observations cannot qualify that candidate route.

R2 isolated backend source is `origin/feature/liquidation-heatmap-r2` at `07b1b81f52674bfb34c3e37276a400446ebcfd85`, verified not an ancestor of the candidate. R2 is explicitly excluded, with `VITE_LIQUIDATION_HEATMAP_TILES=0` in the candidate build. The observed heatmap runtime uses separately bind-mounted R1 bundles under release `0b20154…`; image-base labels do not establish an integrated R2 source pair. Neither its runtime nor historical datasets were changed.

## Outstanding acceptance and approval boundary

Completed locally: compatible source reconciliation; preserved financial paths; contract and compatibility matrix; baseline failures separated; focused suites/typechecks/builds; explicit fixture browser checks; source-pair manifest and current runtime evidence.

**Mandatory open gates:**

1. Promotion/build of an approved immutable release under existing repository/release policy. `scripts/build-staging-release.mjs` remains unchanged: it requires a clean shared frontend revision equal to pushed `origin/dev` and `origin/main`, and backend SHA equal to local `main` / `github/main`. Current feature branches do not meet these promotion guards. No guard was bypassed, shared branch moved, backend remote alias normalized or push performed.
2. Approved staging-only deployment of the pinned compatible pair, preserving previous images, route files and both artifact namespaces. Capture resulting image digests and verify served immutable asset revision, route-manifest hash and actual aggregation upstream.
3. Bounded genuine compatibility browser run, v4/v5/v6/detail checks and independent candle/UTC summary moments. Select one retained BTC source/window and existing proven origin; compare identical candle execution bounds/IDs, exact volume and UTC-clipped summary contributions independently using the incumbent source semantics, including partial-prefix refusal. Record the source cut, bounds and raw-read ceiling before execution; do not broaden into benchmarks or cold replay. No such staging/chart requests were made in this task.

The next operational phase requires explicit authorization for feature pushes, promotion into `dev`/`main` and their pushes as required by the builder, then staging deployment and the bounded compatibility run. Production exposure/promotion, retention changes and G02 remain outside that request. Recheck all tips/runtime state immediately before any authorized promotion.

Rollback preparation: preserve the captured predeployment image digests/routes/flags and both old/new artifact namespaces, switch the frontend/backend serving pair together to the prior approved pair, and remove the candidate capability advertisement with that serving rollback. Current observed runtime is a rollback inventory, not newly qualified compatibility evidence. Do not roll back raw input, delete cache/history namespaces, reset epochs or reinterpret persisted IDs. No rollback was executed.

Unresolved issues: the two reproduced frontend baseline failures, absent referenced global AGENTS file, unpromoted immutable candidate and outstanding genuine staging acceptance. **G01 must not be marked complete until all mandatory staging gates pass.**

## Acceptance re-audit

A subsequent requirement-by-requirement audit rechecked the actual Git state, committed source pair, all 186 retained frontend/backend build files, validation receipts and current staging image identities. Both repositories were clean before recording the audit, with application and validation files matching the pinned commits. No additional local implementation gap was found. See [`acceptance-audit.json`](g01-evidence/acceptance-audit.json), which separates container revision labels from inherited image labels. The existing staging images remain in use; the three operational gates above remain outstanding. Continuation of goal work does not supply their required authorization. G01 remains incomplete pending that decision.

Operational status: **blocked pending explicit authorization**. The same promotion/deployment approval boundary has remained outstanding across three consecutive goal turns. Rechecking the clean feature branches and acceptance record reveals no further locally authorized implementation work. This status does not mark G01 complete or authorize any gated operation.

## Authorized operational phase

The user explicitly authorized feature pushes, promotion into `dev`/`main` and their pushes, staging deployment and bounded genuine acceptance ("yes please proceed"). The earlier approval blocker is resolved. Rechecked clean feature branches and remote tips before promotion. No push-triggered workflows exist in either repository. Deployment/acceptance is now in progress; G01 remains incomplete until evidence passes. DeepSeek remains stopped. Private original-container configurations and sanitized preflight evidence were captured before any service change; see `g01-evidence/operational-preflight.json`.
