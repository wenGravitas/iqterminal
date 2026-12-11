# G01 evidence index

Source pins: FE application `a389ee0f6e6fd211ba6cab1ee9b3d82b13a49460`, BE `f95cafa16577733c2bebdb79c93699e9896f563d`. Documentation is committed separately. See the parent result and manifest for commands, scope and approval gates.

- `source-revisions.json`: final read-only local/remote ref observation; neither feature was pushed.
- `runtime-current.json`, `observed-proxy-routes.json`: read-only current Docker/image metadata, mounted release metadata and the observed immutable web route file. No chart request or materialization.
- `g01-be-baseline-*`: unmodified `03364cf` Git-archive snapshot; 170 tests pass, expected contract failure at certified-wire.ts. Adjacent FE and dependencies were symlinked only for deterministic tests; no development worktree.
- `g01-focused-fe-tests.log`, `g01-preexisting-fe-tests.log`: unchanged FE `592733b` baseline, 180 focused passes and two known failures / 25 passes in the separate baseline pair.
- `g01-final-focused-fe-tests.log`, `g01-final-be-aggregation.log`: final 190 FE / 173 BE passes and contract match.
- `g01-final-known-fe-failures.log`: same two known failures / 25 passes on final application code; no weakened assertions.
- `g01-be-matrix.log`: all 14 range-job tests including the new v4/v5/v6 detail matrix.
- `g01-review-fe-tests.log`: 42 capability/service checks including strict fallback, Retry refusal and source-scoped recovery.
- `g01-final-*-typecheck.log`, `g01-final-fe-build.log`, `g01-be-full-build.log`: successful typechecks/builds. Empty FE typecheck log denotes exit 0. Existing build warnings remain.
- `g01-final-browser.log`: six explicit fixture browser passes on final FE code. Screenshots and `certified-worker-fixture.json` are fixture receipts, not market data. Earlier browser logs are supplemental runs.
- `candidate-assets.json`: content hashes and local retained build-output path; not a promoted image or deployed immutable release. Backend build source c70b57a has identical application/dependency files at f95cafa (test-only follow-up).

Test log times follow the host's local clock; runtime/ref JSON timestamps are UTC. Browser durations are test-run durations, not performance qualification. Genuine staging compatibility, immutable-candidate asset revision/proxy validation and independent genuine UTC-moment comparison remain unperformed and require approval.
