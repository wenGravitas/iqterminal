# G01 — Align charting contracts and establish a reproducible baseline

## Objective and fixed decision

Make one source-pinned frontend/backend pair reproduce the intended charting contracts before optimization. This addresses F01, F13 and F14. Preserve native DOM, OpenAlgo Canvas2D, exact financial reducers, current source authority and trading gates. Do not redesign aggregation or repair unrelated baseline tests in this goal.

Baseline reviewed: FE `/home/daz/workarea/iqterminal` `dev` `4e8974ebe5238ad190df8d408f4889beb9d8f6bb`; BE `/home/daz/workarea/iqterminal-server` local `dev` `03364cf5695e422c537bd876dbf4a05627d9cf96`, one commit ahead of GitHub `dev` `8056d9972ba38de111ebcb50d7dbf0e2280c84cf`. Staging aggregation workers report `25ed532`; history API reports `144971d`; deployment checkout is dirty `491e7f2`. Reinspect these facts; they can change.

The model reading this goal is responsible for implementing it. Read current AGENTS, preserve dirty/unrelated work and create dedicated feature branches from current `dev`; no development worktrees. No merge to `dev`/`main`, push, deployment or public exposure without the applicable user authorization. Fixtures remain explicit and separate from genuine-source tests.

## Exact scope and source anchors

- FE `src/aggregation/certified-wire.ts`, `certified-wire-validation.ts`, `range-wire.ts`, `range-wire-validation.ts`; `src/feed/execution-aggregation-service.ts` subscription/capability selection and `ExecutionVwap.apply` in `execution-vwap.ts`.
- BE `ops/sync-aggregation-contract.mjs`, `src/shared/aggregation/*`, `parseCertifiedAggregationRequest`/`parseRangeAggregationRequest` in `aggregation-admission.ts`, `AggregationJobs.enqueueCertified/enqueueRanges`, `aggregation-certified-response.ts`, `aggregation-certified-owner.ts`.
- Preserve local BE retained-candle hydration `AggregationJobs.materializeSessionVwap`; do not replace it accidentally with the deployed certified-origin implementation.
- FE `HANDOVER.md`, `docs/candle-aggregation-r1.md`, `docs/liquidation-heatmap-r2.md`, and current immutable release builder/proxy configuration. R2 backend isolated source must be identified, not presumed merged into BE `dev`.

The known incompatibility is exact: latest FE permits `detail=session-vwap` on v5/v6; local BE rejects it at `aggregation-admission.ts:21` and `aggregation-jobs.ts:245`. The review's read-only contract check fails at `certified-wire.ts`.

## Implementation sequence

1. Record clean/dirty state, branch tips/upstreams and deployed image labels. Locate the exact source for deployed `25ed532` through repository objects/remotes or the immutable source artifact; compare only relevant files. Do not copy mutable staging files over the checkout.
2. Prepare a compatibility matrix for v4 canonical, v5 certified and v6 ranged transport, details candles/footprint/size/VWAP, old/new client-server combinations and feature flags. Pin unsupported combinations as explicit refusals.
3. Port/reconcile the already implemented certified VWAP contract and serving path into the feature branch, preserving canonical hydration and exact partial-session semantics. This is contract alignment, not a new VWAP formula. If deployed source cannot be located, stop dependent implementation and report that exact blocker.
4. Run sync in check mode first; use write mode only for the agreed shared contract, review generated import-extension-only differences, then rerun check. Add capability-detail negotiation so an older server advertising v5/v6 alone cannot imply certified VWAP support; older clients must continue to work.
5. Create a machine-readable release manifest listing FE/BE SHAs, shared contract hash, enabled protocols/details/models, runtime image digests, proxy route ownership and required flags. Document R2 as separately integrated or explicitly excluded.
6. Record the existing test baseline and reproduce only relevant known failures. Separate preexisting failures from regressions; do not weaken assertions to make a summary green.

## Invariants and migration

No fabricated session prefix, canonical ordinal or CVD. Certified VWAP outside retained active origin remains unavailable/partial unless existing proof supports it. No source epoch reset, source TTL change, cache deletion, new collector or automatic legacy-journal genesis. Old wire versions and saved workspaces remain readable; new optional capability fields must be backward compatible or use a new explicit capability version.

## Validation and acceptance

Unit: certified wire malformed/partial/session cases, capability negotiation, retained canonical hydration and unknown detail refusal. Integration: v4/v5/v6 matrix, same candle ID across detail views, missing prefix and historical origin refusal, old-client/new-server and new-client/old-server behavior. Run focused FE aggregation/execution-VWAP suites, BE certified/range/hydration suites, contract check, both typechecks and builds.

Browser: explicit fixture tests for VWAP settings, event axis and unsupported history; genuine staging check only after an approved compatible candidate is deployed. Verify immutable asset revision and actual proxy route, not merely a mutable dev client. Compare bounded genuine candle/UTC summary moments independently; keep performance out of this goal's acceptance unless measured under G02.

Rollback: revert the feature serving/capability flag to the previous compatible pair; preserve both artifact namespaces and unpushed local work. Do not roll back raw input or reinterpret persisted IDs.

**Done:** reviewed compatible source pair, passing contract/targeted checks, independently recorded baseline failures, immutable release manifest and bounded staging compatibility evidence. If staging approval is absent, local implementation can be review-ready, but the staging gate remains open. Next goal: G02.
