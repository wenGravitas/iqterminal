# G02 local evidence

These receipts qualify local instrumentation only. G02 is not complete; no G02 instrumented staging release, genuine three-case baseline or foreground Pi acceptance has been run.

- `local-checks.json`: exact application source pair, changed-file inventory, check outcomes and log hashes.
- `replay-overhead.json`: final backend source-pinned captured deterministic G01/off/on replay. No live venue/staging request; no p95 or platform/FPS claim.
- `runtime-observation.json`: allowlisted read-only serving-container/source observations; no environments or credentials retained.
- `fe-tests.log`, `be-tests.log`, `preflight-tests.log`, `browser.log`: passing local focused checks and explicit fixtures.
- `fe-typecheck.log`, `be-typecheck.log`: successful, empty stdout/stderr.
- `fe-build-default.log`, `fe-build.log`, `be-build.log`: successful local default/diagnostic frontend and full backend builds; frontend chunk/import warnings remain.
- `contract-check.log`: exact shared aggregation and trace schema parity.
- `known-baseline-tests.log`: 25 passing and the same two G01 baseline failures, with original assertions retained.

The immutable release/source/build manifest and pending bounded staging plan are one directory above. No null runtime/platform/product field should be interpreted as measured acceptance.

- `acceptance-audit.json`: requirement-by-requirement completion audit, source/build/evidence revalidation and the follow-up harness revision. Completion remains false.
- `preflight-audit-tests.log`: 11 passing checks including missing-source/retention/contract and client-class negative cases; the original five-check log remains historical evidence.
