# G01 — Align charting contracts and establish a reproducible baseline — Result

Status: **locally review-ready; staging gate remains open.** G01 is not complete until the approved compatible candidate is deployed to staging and the bounded browser compatibility evidence is recorded. This document records all locally authorized implementation and validation exactly as executed, with acceptance gates stated honestly.

## Summary

The deployed source for the staging aggregation workers was located and reconciled. The FE/BE contract drift (F01) is fixed locally by porting the deployed certified session-VWAP serving path (commit `25ed532`) onto a feature branch from backend `dev`, and by adding an explicit capability-detail negotiation so an older server advertising v5/v6 no longer implies certified session-VWAP support. `ops/sync-aggregation-contract.mjs --check` passes, both typechecks and builds are clean, and the focused aggregation/execution-VWAP suites pass. Two pre-existing FE failures are reproduced and recorded separately; they are not regressions from this work.

## Step 1 — Recorded state (facts re-inspected)

| Scope | Observation |
|---|---|
| FE checkout | `/home/daz/workarea/iqterminal`, `dev` clean, HEAD `592733b432f53f53db20d7d7cc30fa493db1bf25` == `origin/dev` |
| FE feature branch | `feature/g01-align-contracts-baseline` from `dev`, HEAD `610f421565d2afac9ee6425358dc5872b2aada0e` |
| BE local dev | `/home/daz/workarea/iqterminal-server` (fresh clone), `main`/HEAD `03364cf5695e422c537bd876dbf4a05627d9cf96`, one commit ahead of `origin/dev` `8056d9972ba38de111ebcb50d7dbf0e2280c84cf` |
| BE feature branch | `feature/g01-align-contracts-baseline` from `03364cf`, HEAD `c70b57adc14cf57fbc35942938b7f1946749933f` (cherry-pick `063b4f7` + capability negotiation) |
| Deployed aggregation source | `25ed532f0401a7f5c889e71e95decb246122563f` "Serve session VWAP from certified TRev ranges" |
| Staging checkout | `/opt/iqterminal/staging`, branch `codex/order-walls-r2-release`, HEAD `491e7f24025ef56e4f909b593d3e9ec06321a7be`, dirty (`compose.yaml`, `ops/clickhouse.xml`); **not modified** |
| Image labels | history-api `144971d`; perpetual/spot footprint materializers `25ed532`; history-materializers `18579d9`; collectors `iqterminal-personal:8a13e9d`; immutable-web-4181 frontend `b626a48e`, backend suffix `8056d99` |
| `~/.codex/AGENTS.md` | referenced by FE AGENTS.md; **missing on this host** (bounded read-only staging metadata used instead) |

## Step 2 — Exact deployed source located

- `25ed532` is the direct child of `03364cf` (the preserved unpushed hydration commit), reachable from GitHub remote branch `feature/candle-aggregation-r1-complete` (tip `dba5e978`). Subject: "Serve session VWAP from certified TRev ranges".
- Its immutable built artifact exists in `/opt/iqterminal/staging/features/perf-history/artifacts/footprint-precision-25ed532...` with bundle sha256 `2c9fda4834f4b337042a05471ef8b401eb5cfbb82425de5bbcbd9bc1b9970608`.
- It was **not** present in the staging checkout object store, which is why the goal's "locate before dependent implementation" step was mandatory. Provenance is now verified: `25ed532`'s parent chain is `03364cf` → `8056d99` (`dev`), and `03364cf` is GitHub `main`/HEAD.
- The backend clone at the expected location was created from the verified GitHub remote without normalizing upstream refs; `dev` remains `8056d99` and `main` `03364cf`.

## Step 3 — Compatibility matrix

| Transport | Detail | Serving path | Old BE (`03364cf`) | New BE (this branch) |
|---|---|---|---|---|
| v4 canonical | candles | canonical reducer | ✓ | ✓ |
| v4 canonical | footprint | canonical reducer | ✓ | ✓ |
| v4 canonical | trade-size | canonical reducer | ✓ | ✓ |
| v4 canonical | session-vwap | `materializeSessionVwap` (retained-candle hydration) | ✓ | ✓ (preserved) |
| v5 certified | candles / footprint / trade-size | certified reducer | ✓ | ✓ |
| v5 certified | session-vwap | `certifiedVwap` (certified-origin projection) | **refused** (`aggregation-admission.ts`, `aggregation-jobs.ts`) | ✓ |
| v6 ranged | candles / footprint / trade-size | certified range owner | ✓ | ✓ |
| v6 ranged | session-vwap | `certifiedVwap` via certified range owner | **refused** | ✓ |
| v5 canonical fallback | session-vwap | `canonicalExecutionResponse` | refused (by design) | refused (by design) |

Unsupported combinations remain explicit refusals, never silent approximations:
- session-vwap outside the active certified origin (v5/v6) requires the certified detail; absent it, the new client refuses.
- canonical fallback frames reject `session-vwap` (no certified origin to project from).
- older clients (v1 capability, no `details`) keep working: v1 capability bytes are byte-identical, and old clients never send `detail=session-vwap`.

Capability negotiation:
- default (no query) returns v1 with an unchanged byte-shape (older clients unaffected).
- explicit `capabilityVersion=2` returns v2 with `details:['candles','footprint','trade-size','session-vwap']` when certified is enabled; `details:['candles','footprint','trade-size']` otherwise.
- new FE requests v2 and falls back once to v1 only on an explicit non-retryable query/version rejection; malformed v2 or network/5xx failures surface as unavailable (not masked as v1).

## Step 4 — Port/reconcile and capability-detail negotiation

- BE: cherry-picked `25ed532` (8 files: admission, certified owner/response, jobs, shared certified wire + validation, tests). This preserves `AggregationJobs.materializeSessionVwap` and adds the certified `certifiedVwap` path. `sync-aggregation-contract.mjs --check` passes after the cherry-pick (FE is the authority for the shared files).
- BE: `capabilities(certifiedEnabled, rangeEnabled, capabilityVersion=1)` now returns the unchanged v1 by default and a v2 with `details` when `capabilityVersion=2`; unsupported versions throw `Unsupported aggregation capability version`. The `/aggregation/capabilities` endpoint validates `capabilityVersion` (rejects duplicates and unknown values).
- FE: `decodeAggregationCapability` accepts v1 (unchanged) and v2 (validates `details`); `AggregationCapabilities.load` requests `capabilityVersion=2` with a bounded v1 fallback; `ExecutionAggregationPort.sessionVwapEnabled` gates certified session-VWAP subscription; refused subscriptions recover when the capability later gains the detail.

## Step 5 — Release manifest

See [`g01-release-manifest.json`](g01-release-manifest.json): FE/BE SHAs, shared-contract hash `fb356659acdd2e3e230633d8fbc07b24225ad29d894a894f9b950624e77698d7`, enabled protocols/details/models, runtime image digests, route ownership, required flags, and R2 backend explicitly excluded.

## Step 6 — Test baseline and reproduced failures

Baseline (unchanged FE `592733b`, recorded by the supervisor and referenced as evidence):
- focused suites: 23 files / 180 tests pass (`/tmp/g01-focused-fe-tests.log`)
- typecheck clean (`/tmp/g01-fe-typecheck.log`)
- vite build clean (`/tmp/g01-fe-build.log`)
- pre-existing failures: 25 pass / 2 fail (`/tmp/g01-preexisting-fe-tests.log`)

The two pre-existing failures are reproduced unchanged on this branch and are **not** regressions:
1. `tests/indicators.test.ts` — "registers Footprint Totals as an independent pane and preserves selected rows through reload" (deep-equal mismatch).
2. `tests/recorded-minute-history.test.ts` — "waits for HTTP-error response cancellation too" (`vi.fn()` expected once, got 0).

Neither touches files changed in this goal.

## Validation run on this branch

| Check | Result |
|---|---|
| `ops/sync-aggregation-contract.mjs --check` (BE) | pass |
| BE typecheck (`tsc --noEmit`) | clean |
| BE aggregation suite (`test:aggregation`, 172 tests incl. new capability-version test) | pass |
| BE esbuild `footprint-materializer` bundle | clean (1.0 MB) |
| FE typecheck (`tsc --noEmit`) | clean |
| FE vite build | clean |
| FE focused suites (aggregation-capabilities, execution-aggregation-service, execution-vwap, aggregation-session-vwap, certified/execution wire, range) | 82 tests pass (incl. new refusal / time-regression / recovery / fallback / v2-decode tests) |

New targeted tests:
- BE `aggregation-jobs.test.ts`: v1 bytes unchanged, v2 `details`, unsupported version rejection.
- FE `aggregation-capabilities.test.ts`: v2 decode, old-server v1 fallback, no fallback on malformed/network.
- FE `execution-aggregation-service.test.ts`: certified session-VWAP refusal; time series not refused; refused subscription re-admitted on capability gain.

## Invariants verified

- No fabricated session prefix, canonical ordinal or CVD: `certifiedVwap` uses the certified candle's own UTC-day summaries and ordinals.
- `materializeSessionVwap` (canonical retained-candle hydration) preserved; not replaced by the certified-origin path.
- Old wire versions and saved workspaces remain readable: v4/v5/v6 paths unchanged; new optional detail field is a separate explicit capability version (v2), never added to v1.
- No source epoch reset, TTL change, cache deletion, new collector, or legacy-journal genesis.

## Acceptance gates (honest)

- **Done locally:** reviewed compatible source pair; passing contract check and targeted checks; independently recorded baseline failures; immutable release manifest; source-location evidence.
- **Not done (requires separate authorization):** staging deployment of the approved compatible candidate; bounded genuine browser compatibility evidence against the deployed pair (verified immutable asset revision and actual proxy route, not a mutable dev client); genuine candle/UTC summary moment comparison. G01 therefore remains **incomplete** without staging.

## Rollback

Revert the feature branch (FE `610f4215`, BE `c70b57a`) to the previous compatible pair; the serving/capability flag is the existing `CANDLE_AGGREGATION_CERTIFIED_ENABLED` gate (disabling certified also removes the advertised session-vwap detail). Both artifact namespaces and unpushed local work are preserved. No raw input is rolled back and no persisted ID is reinterpreted.

## Exact blockers recorded

1. **Staging gate (primary):** no approved compatible candidate is deployed, so the browser/staging compatibility evidence cannot be produced locally. G01 is review-ready but not complete.
2. `~/.codex/AGENTS.md` referenced by FE AGENTS.md is missing on this host; bounded read-only staging metadata was used instead. No model substitution or delegation was performed.
