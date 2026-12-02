# Unified chart settings

The host owns a lazy native-DOM dialog (`src/settings/dialog.ts`). Domain models, validators, chart rendering, indicator lifecycle and drawing history retain their existing owners. Adapters flatten stable keys into presentation fields without migrating persisted settings.

Each field declares a tab, optional section, control kind, constraints and update impact: `render`, `compute`, `data`, or `lifecycle`. The strongest changed impact wins; unknown keys fail closed to lifecycle. Conditional controls use draft values. Ordinary indicators can provide declarative fields; genuinely specialised controls implement the same read/write/disable/dispose contract.

The dialog clones the opening state. Only validated render fields enter transient previews. Calculation and data fields wait for OK. Cancel and Escape restore the runtime baseline; OK sends one validated patch. Drawing previews use the native linked-preview layer and never enter persistence/history; native update records one undo step. Controls and modal DOM are disposed with their panel.

To add a setting, retain its domain validator and stable property, add a field in the adapter with its real bounds/options and supported rendering semantics, classify its impact, then test preview/cancel, persistence and relevant lifecycle behaviour. Do not expose renderer capabilities that do not exist. Settings modules remain dynamically imported by entry points.

R1 routes Horizontal Line, Daily VWAP and Footprint Totals into this framework. Drawing templates reuse the incumbent catalog; its per-tool default applies only to new placements. Indicator preset/default infrastructure and complete templates are scheduled for R4, with migration of the remaining drawing/indicator controls in R2/R3.

VWAP configure reports whether its source changed; style edits request paint without reprocessing candle data. Footprint Totals queues shared analysis refresh only when its analysis demand changes or a pane is created. These optimisations preserve the existing data-update paths.

## Validation record

Baseline: 240 test files passed, four skipped; 2,179 tests passed, one expected failure and four skipped. Baseline typecheck/build passed. R1 focused schema/drawing/VWAP tests: 33 passed. Browser: three passed, covering representative opening, invalid input, transient preview, Cancel/Escape, confirmed drawing edit and one-step undo.

Fixture headless Chromium on Pi (software rendering), one sample each: baseline startup 1,440 ms, VWAP open 178 ms, Totals 186 ms; R1 startup 1,910 ms, VWAP 192 ms, Totals 203 ms. Both recorded zero market-data HTTP requests during opening. These noisy single runs are diagnostic, not native foreground performance acceptance or real-source qualification. Before/after JSON and drawing captures are in `artifacts/unified-chart-settings/`. R5 will assess broader performance and interactions.

R1 full regression: 241 files / 2,182 tests passed, one expected failure and four skipped tests; typecheck and production build passed. Existing large-chunk warning remains. The existing lazy-settings browser assertion now opens the Style tab and confirms with OK; its persistence and lazy-construction assertions are retained.
Lazy-settings regression passed after restarting the task-owned preview server; the first attempt failed before loading the application with connection refused. Final representative dialog retest: two passed.
