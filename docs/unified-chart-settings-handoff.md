# Unified chart settings integration handoff

Branch: `feature/unified-chart-settings-r1-r5`, based on `53e1fa8`. Intended integration target: `dev`. No main merge, production deployment or trading order was performed.

## Architecture and phases

A lazy native-DOM dialog delegates validation, persistence, history and lifecycle to their existing owners. This retains the terminal's compact Dockview styling and DOM-free chart kernels without adding another rendering or indicator lifecycle framework. Inputs, Style, Text, Coordinates and Visibility appear only when supported. Draft previews are transient; Cancel restores runtime state and OK commits validated settings.

| Phase | Result | Commit |
| --- | --- | --- |
| R1 | Shared schema, controls, transactional dialog and representative adapters | `690f953` |
| R2 | Drawing migration, coordinates, independent timeframe groups, legacy templates | `67d5432` |
| R3 | Native/script/composed indicator settings and timeframe-aware activation | `a0b89f0` |
| R4 | Individual presets/defaults and transactional complete indicator templates | `5feb2b7` |
| R5 | Integration scenarios, worker-command regression, responsive polish and developer standards | Final commit on this branch |

## Migrated coverage

Drawings: horizontal line/ray, trend line, rectangle, Fibonacci retracement, text, callout, arrow, path, brush, long/short position, horizontal/date range, vertical/price range and fixed-range volume profile. Registered native schemas remain authoritative. Coordinates, authored text and Fibonacci levels retain their own semantics.

Indicators: Daily VWAP, Footprint Totals, UTC TPO, Order Walls, Order-book Heatmap, Liquidation Map, Liquidations, Trade Bubbles, Multi-Venue CVD, Open Interest, Net Longs & Shorts and legacy side adapters, Effort–Result, Market Conditions, Chart Journal, composed SMA and scripted studies. Footprint uses the shared settings shell as a chart type. Session levels, opening range and naked levels are TPO controls; separate native registrations do not exist. Volume/delta scripts use their declared input schemas. Tick/source validation, coverage provenance and specialised tier editing remain available.

## Persistence and lifecycle

Drawing template version 1 gains an optional validated visibility extension. Legacy interval bounds map through explicit interval ordering. Drawing storage identity still excludes timeframe. Manual visibility is independent of effective timeframe visibility, and hidden objects are excluded from native picking as well as painting.

Indicator presets and collections use separate versioned records in a bounded local catalog with an injectable storage adapter. Defaults affect new instances only. Presets preserve existing identity/dependencies. Collections generate fresh identities and remap dependency, pane and scale references, preserving exact locally available script revisions. Imports cannot supply executable script source, unsafe prototype keys or credential properties. Malformed/future records and unsuccessful writes produce explicit errors without overwriting saved data.

Collection replacement validates before mutation, restores through the existing lifecycle, rolls back installation failures and records one chart-local undo operation. Later indicator/market edits clear that history to prevent stale undo from discarding subsequent edits. Symbol, venue, interval and chart type are preserved unless explicitly captured. Drawings, trading ownership and other charts remain outside the snapshot.

Hidden indicators release unnecessary indicator acquisition and painting, while visible numeric consumers retain required hidden producers. Configured alerts keep required calculation. Style previews/commits reuse data; R5 fixed an unnecessary Order Walls settings command by sharing the incumbent presentation-only key classification with the archive boundary.

## Performance evidence

Three alternating before/after samples on this Pi, explicit fixtures, headless Chromium with SwiftShader:

| Metric | Baseline median | Final median |
| --- | ---: | ---: |
| Startup to fixture candles | 1,858 ms | 1,759 ms |
| VWAP settings opening | 170 ms | 274 ms |
| Totals settings opening | 172 ms | 192 ms |
| Reported JS heap | 17.73 MB | 18.97 MB |

These small samples show an opening-time and heap increase; they do not establish statistical significance or a foreground performance budget. The shared dialog supports more controls and transactions than the original dialogs. No native FPS claim is made.

Instrumented style interactions across Walls, Heatmap, Map, TPO, Totals and Bubbles took 195–333 ms in the supplied integration run, with zero acquisition/settings/viewport restarts and zero observed market-data HTTP requests. Existing batch acknowledgements are expected. Five interval switches with all indicator groups disabled retained only the candle subscription and no Walls/Heatmap/TPO subscription or Map/Bubbles view. Queued status/batch delivery was observed; this is not a claim that all worker activity instantly stops.

Fixture template application measured 833 ms for scalping, 132 ms for auction, 159 ms for liquidity and 121 ms for swing. Exact script/composition restoration is separately browser-tested. Historical bytes and real venue throughput were not measured; zero fixture requests cannot establish live history performance. See [raw receipts](../artifacts/unified-chart-settings/) and `r5-performance-summary.json`.

## Validation and screenshots

Final gates passed: **244 unit files / 2,199 tests**, with one expected failure and four skipped tests; **32 browser cases** in 2.6 minutes; explicit typecheck; and the production-mode diagnostics build. Receipts are in `artifacts/unified-chart-settings/`. Earlier phases include focused and full unit suites, typecheck/build and browser cohorts. The final UI review passed all eight supplied desktop/narrow, dark/light settings and manager captures; the design detector returned no findings.

Representative captures:

- [Dark desktop settings](../artifacts/unified-chart-settings/r5-dark-1366-settings.png)
- [Dark narrow settings](../artifacts/unified-chart-settings/r5-dark-390-settings.png)
- [Light desktop templates](../artifacts/unified-chart-settings/r5-light-1366-templates.png)
- [Light narrow templates](../artifacts/unified-chart-settings/r5-light-390-templates.png)

## Exceptions and remaining acceptance

- Only selectable minutes (1/5/15) and hours (1/4) are exposed; unsupported seconds/days/weeks/months are not invented.
- Footprint is a primary chart type, not an independently timeframe-hidden indicator. Tickers retain their separate controls.
- A drawing attached to an indicator pane blocks collection replacement; move it to the price pane first. The chart library cannot preserve attachment to a replaced owner safely.
- Native source coverage is a snapshot when opening, matching prior dialogs. Script inputs conservatively trigger calculation because their semantics are arbitrary.
- The final fixture cohort excludes two pre-existing browser harness mismatches: Level Watch requires a staging build; an older Footprint/Heatmap test expects Footprint in the ordinary indicator picker. Their assertions were not removed. New coverage exercises the actual chart-type architecture.
- Real venue connectivity, staging market-data throughput, foreground Pi frame pacing, native colour-picker popups and screen-reader output are not certified by these headless results. No live trading acceptance was attempted.
- Existing production bundle-size warnings remain. No lint script is configured.

## Integration recommendation

Review the five phase commits and the OpenAlgo visibility-filter patch, then integrate into `dev` under the repository workflow. Build staging with its normal data-mode flags and confirm the served checkout contains the feature commit. Validate live source provenance, style changes without history reloads, hidden subscriptions, template rollback/reload and existing Level Watch on staging. Run foreground Pi interaction/frame-time and memory checks with populated expensive indicators before treating the performance gate as complete. Main merge and production deployment require separate authorization.

Implementation details and extension rules: [unified-chart-settings.md](unified-chart-settings.md), repository `AGENTS.md`, and `DESIGN.md`.
