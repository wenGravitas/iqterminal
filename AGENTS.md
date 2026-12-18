# IQ Terminal

## Protected liquidation heatmap

Preserve the current Liquidation Map calculation and display. Obtain explicit user authorization for the specific change before modifying either, including indirect changes through shared code, settings, data, configuration or deployment. General permission to continue, optimize, research, merge or deploy does not grant this authorization. If equivalence is uncertain, stop and ask before proceeding.

Read [the pinned baseline](docs/liquidation-heatmap-baseline.md) before work that could affect the map. Keep reaction research separate and read-only against existing inputs. Never move or replace the baseline tag.

Adaptive (Original) is the protected reference display, including legacy manual overrides. Keep it as the default. Fixed and Rolling are opt-in presentation modes for Estimated OI only. Never feed their thresholds back into levels, profiles, tooltips or history. Read [the scaling record](docs/liquidation-heatmap-scaling.md) and run `node scripts/check-map-scaling.mjs` for authorized display work.

Follow /home/daz/.codex/AGENTS.md for Sol routing (Low reasoning for workers/subagents) and bounded Astra adviser escalation. Do not alter model configuration or substitute a different model silently.

Work within the current requested scope and preserve the existing native-DOM terminal architecture. Trading Foundation signing remains testnet-only; real venue acceptance and production trading require their separately documented authorization and validation.

Use docs/reference/terminal.png as visual authority: almost black, neutral charcoal, small system monospace, square compact controls, thin dock borders, restrained red/green. Preserve the custom Dockview theme.

Controls/configuration stay in native DOM; the dedicated worker owns public exchange connections, normalization, reconciliation and bounded shared caches. Chart kernels stay DOM-free with Float64 CPU time/prices and pixel-relative GPU geometry. Use incremental patches and the single dirty-visible-chart RAF scheduler. Dispose subscriptions, inputs, observers, GPU resources and workers. Respect the eight-context budget.

Fixtures and diagnostics require explicit development selection. Never use fixture data as a connectivity fallback. Distinguish deterministic tests, real venue checks and measured platform performance. Do not claim 60fps based on submission time or on another host. Keep dependency notices and lockfile. Run focused tests, typecheck/build and relevant browser checks after material changes.

## Branch workflow

Carry out all development in `/home/daz/workarea/iqterminal` on a dedicated `feature/<name>` branch created from the current shared `dev` branch. Do not develop directly on `dev` or create development worktrees. Preserve unrelated work already on `dev`. Commit and push development changes to the feature branch; merge the feature branch into `dev` (and push `dev`) only when explicitly requested by the user. Merge into and push `main` only when explicitly requested. Before starting the local client, verify it serves this checkout on the feature branch so recent fixes are not omitted.

## Chart settings and templates

All new chart indicators and drawing tools must use the shared settings framework
(`src/settings`), standard styling controls, timeframe visibility and applicable
template infrastructure. Exceptions must be technically justified and documented.
Render-only settings must not initiate unnecessary historical data requests or
restart market subscriptions. Keep domain validation and the existing indicator
lifecycle authoritative; load settings UI lazily. New ordinary indicator fields
can declare `SettingField.presentation` instead of implementing a dialog.

Preserve manual visibility independently from timeframe eligibility and retain
hidden producers required by compositions or alerts. Presets preserve instance
identity; collection templates validate and remap dependencies and exact script
pins before replacing one chart. Never include drawings, trading credentials,
orders, positions, caches or workspace layout in indicator templates. See
`docs/unified-chart-settings.md` for contracts and validation expectations.

### Chart settings UX standard

Chart settings must be designed for traders. Select controls by meaning rather
than storage type: colours use shared swatches and palettes, opacity uses
percentage sliders, line widths and patterns use visual fixed choices, and text
uses familiar formatting controls. Equivalent settings across drawings and
indicators must use equivalent shared controls. Keep internal implementation
parameters out of ordinary settings; retain meaningful advanced analysis in
logical disclosures with authored labels and option names.

Register semantic presentation and compound plot groups through `src/settings`.
New line plots should support consistent solid, dashed and dotted styling where
practical. Preserve valid legacy custom values and alpha. Visually inspect new
settings in Chromium at desktop and smaller sizes in Dark and Ivory. Render-only
edits must stay render-only, including live slider preview: coalesce events and
verify that history, subscriptions and calculations are retained. See
`docs/chart-settings-r6.md` for registration examples and the migration audit.
