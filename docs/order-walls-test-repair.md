# Order Walls test repair

The three failures found during Alerts R1 qualification were stale test assumptions, reproduced against the shared dev checkout. No wall detector, renderer, source subscription or production default was changed by this repair.

- `order-wall-top-levels.test.ts` now expects the intentional default-off Visible Range Only setting introduced in `af3c95b`. It also checks that an explicit saved `true` preference remains enabled.
- `order-walls-chart.test.ts` explicitly enables visible-range styling for the test that compares visible and retained strength references. It still verifies both colours, retained segment count and unchanged exact value runs.
- `wall-workspace-viewport.test.ts` supplies the tooltip element required by the panel contract and checks that hiding wall display cancels its tooltip while retaining the active source. Hiding the chart still releases the source.

The corresponding dark/light browser checks now use the shared settings dialog and its Inputs/Style/Text tabs. They verify the default-off setting, explicit opt-in, unchanged source request, retained episodes, footprint mounting, and saved settings after reload. Explicit fixture selection remains required.

## Validation

- Full frontend suite: **2,230 passed**, one expected failure, four skips; no failures across 249 passing files. Run serially on the shared Pi with `pnpm exec vitest run --maxWorkers=1 --testTimeout=60000` (501 seconds).
- Three repaired files: **59 tests passed**.
- Dark/light Order Walls browser checks: **2 passed**, no page errors; [receipt](../artifacts/order-walls/test-repair-browser.json).
- Static gateway: **11 tests passed**.
- Merged backend: typecheck, complete build and **35 Alerts tests passed**.

The integrated staging release is packaged from aligned, pushed dev/main revisions using the normal immutable release builder. Its private HTTPS endpoint is https://sd-fn-01.tailc14e8b.ts.net:8443/. The previous frontend remains the rollback target; the isolated 8446 qualification frontend and unrelated 8444 mapping are preserved. The merged Alerts evaluator uses its existing owner-scoped durable state on loopback 18920.

A production UI check against the deployed exact revisions must verify genuine trigger/toast, reload persistence, definition deletion and retained history with diagnostics disabled. Its receipt is separate from these deterministic browser results. Use `scripts/qualify-alerts-candidate.mjs --integrated-release --allow-private-live-probe --url <private HTTPS origin> --frontend-sha <deployed SHA> --backend-sha <deployed SHA>`.

## Cold-source activation found during deployment

The first live UI check found a genuine companion defect: a source gap discovered in pre-activation retained executions consumed a new strict condition as an established baseline. The alert stayed active without an event despite fresh prices satisfying its target. Its exact qualification definition was removed after diagnosis. Two strict-condition regressions failed before repair; a separate crossing regression protects the no-inferred-crossing rule. The companion now keeps first-comparison eligibility for a new activation through that baseline; all 35 Alerts tests, typecheck and the rebuilt entry point pass. The corrected backend is promoted to both dev and main before repeating integrated staging qualification.
