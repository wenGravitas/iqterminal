# R6 settings UX audit and control contract

Base: `af3c95b`. The current terminal identity remains compact native DOM, square controls, neutral Dark/Ivory and small monospace. Domain models, settings keys, presets and lifecycle retain ownership.

## Baseline audit

Chromium fixture captures and the tab-by-tab inventory are in `artifacts/chart-settings-r6/`. TPO spreads a single plot's appearance over several full-width rows; CVD renders inherited colours as black swatches with empty hex text. Every ordinary colour repeats swatch, hex field and a raw recent-colour dropdown. Opacity, stroke width and text size use unrestricted-looking number inputs. Some analytical selectors expose serialized names; millisecond durations obscure their purpose. Long help competes with controls. Existing custom tier and Fibonacci editors must inherit the same colour interaction.

TradingView references: [horizontal line](https://www.tradingview.com/support/solutions/43000518124-horizontal-line-drawing-tool/), [trend line](https://www.tradingview.com/support/solutions/43000518095-trend-line/), [rectangle](https://www.tradingview.com/support/solutions/43000516984-rectangle-drawing-tool/). Their separation of Style/Text/Coordinates/Visibility and grouping of stroke colour, width and pattern guide this extension; Basis keeps its own visual identity.

## Control inventory and migration contract

| Meaning | Shared presentation | Stored representation |
| --- | --- | --- |
| Colour | Swatch, anchored palette, recent/custom colours; Auto when supported | Original hex including alpha; empty inherited value |
| Opacity | Percentage range slider and live output | Existing fractional or percentage number |
| Stroke width | Visual fixed menu, including retained custom legacy width | Number |
| Stroke pattern | Solid/dashed/dotted line preview menu | Supported domain string |
| Plot appearance | Compact labelled compound row | Individual original keys |
| Font size | Bounded size menu retaining custom legacy values | Number |
| Bold/italic/alignment | Named segmented formatting controls | Original boolean/enum |
| Display mode | Authored options, segmented for small sets | Original enum |
| Analytical period/price/threshold | Bounded precise number with units | Original number |
| Duration/time | Human unit conversion or UTC datetime | Existing milliseconds/seconds |
| Advanced analysis | Collapsed disclosure, retaining validation and draft | Original keys |
| Multi-choice sources | Named checkboxes/chips | Original array |
| Levels | Dedicated bounded editor with shared colours | Original level objects |
| Timeframe restriction | Supported family enablement and bounded selectors | R2 versioned visibility model |

Essential visual and source settings remain visible. Advanced analytical parameters remain available in a disclosure. Internal archive/cache controls are omitted from ordinary settings without deleting their saved values. Shared style properties must be labelled as shared; no fake independent plot capabilities.

## Shared registration examples

Keep stored values and domain validation authoritative. Presentation metadata selects the control; it does not reinterpret a calculation as visual work.

```ts
const fields: ChartSettingField[] = [
  { key: 'color', label: 'Line colour', kind: 'color', tab: 'Style',
    impact: 'render', allowEmpty: true, plot: { id: 'price', label: 'Price' } },
  { key: 'opacity', label: 'Fill opacity', kind: 'number', tab: 'Style',
    impact: 'render', min: 0, max: 1, step: .01,
    presentation: { type: 'opacity', scale: 100, unit: '%' } },
  { key: 'width', label: 'Line thickness', kind: 'number', tab: 'Style',
    impact: 'render', min: 1, max: 4, presentation: { type: 'width' },
    plot: { id: 'price', label: 'Price' } },
  { key: 'pattern', label: 'Line pattern', kind: 'select', tab: 'Style',
    impact: 'render', presentation: { type: 'pattern' },
    options: linePatterns, plot: { id: 'price', label: 'Price' } },
  { key: 'size', label: 'Font size', kind: 'number', tab: 'Text',
    impact: 'render', min: 6, max: 96, presentation: { type: 'font-size' } },
  { key: 'text.bold', label: 'Bold', kind: 'boolean', tab: 'Text',
    impact: 'render', presentation: { type: 'segmented' } },
  { key: 'alignment', label: 'Alignment', kind: 'select', tab: 'Text',
    impact: 'render', presentation: { type: 'segmented' },
    options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] },
  { key: 'radius', label: 'Bubble radius', kind: 'number', tab: 'Style',
    impact: 'render', min: 1, max: 24,
    presentation: { type: 'slider', scale: 1, unit: ' px' } },
  { key: 'windowMs', label: 'Observation window', kind: 'number', tab: 'Inputs',
    impact: 'compute', min: 1000, max: 300000, advanced: true,
    presentation: { type: 'duration', scale: .001, unit: 's' } },
  { key: 'anchorMs', label: 'Custom anchor', kind: 'number', tab: 'Inputs',
    impact: 'data', presentation: { type: 'datetime', scale: 1 } },
  { key: 'palette', label: 'Exposure palette', kind: 'select', tab: 'Style',
    impact: 'render', presentation: { type: 'gradient' },
    options: [{ value: 'amber', label: 'Amber', preview: exposureGradient('amber') }] },
  { key: 'period', label: 'Calculation period', kind: 'number', tab: 'Inputs',
    impact: 'compute', integer: true, min: 1, max: 250 },
];
```

For opacity already stored from 0–100, use `scale: 1`; do not rescale persisted values. UTC datetime conversion uses `scale: 1` for stored milliseconds and `.001` for stored seconds. Untouched fractional timestamps retain their original precision. Menus append an existing valid nonstandard width or font size instead of silently rounding it. Use `visible`/`enabled` for subordinate settings. `advanced: true` adds one native disclosure per tab. `plot` groups real shared controls; never imply independent colours or widths when the renderer shares them.

`series-style-schema.ts` supplies the same per-series visibility/colour/thickness/pattern contract to CVD and OI. Its flat presentation keys are removed before persistence. Fibonacci levels and Trade Bubble tiers use the shared palette and dispose its event listeners when their rows are rebuilt. Small multiselects remain named checkboxes. Precise periods, price anchors, financial thresholds and level ratios remain numeric.

## Renderer and lifecycle changes

VWAP and deviation bands now have independent real stroke patterns and widths. CVD and OI have per-series patterns/widths/automatic colours, preserving partial-coverage warning dashes. Walls support patterns in both the existing Canvas path and the retained WebGL2 fragment shader; a dash uniform changes paint without rebuilding market data. The exposure map has Spectrum, Amber and Blue ramps in both snapshot and tiled rendering. Order-book Heatmap's existing contrast choices now preview their gradients.

SMA appearance applies to its retained `p0` series. Only length/output-binding changes call the native study settings API, which otherwise detaches and recalculates the study. CVD no longer derives its numerical model for appearance-only settings. Shared live preview coalesces to one callback per animation frame and cancels pending callbacks before Cancel, commit or disposal.

## Coverage and deliberate exceptions

All 15 drawing tools use the shared palette, stroke selectors, percentage opacity, bounded font menu and formatting controls. Author text, generated labels and object labels retain distinct values and template semantics. Background/border controls disclose only when enabled. Data anchor times use UTC date/time inputs; viewport coordinates and prices remain precise numbers.

The audit includes Daily VWAP, TPO, CVD, OI, Order Walls, Order-book Heatmap, Liquidation Map, Trade Bubbles, Footprint chart settings, Footprint Totals, Liquidations, Net Positioning, Effort–Result, Market Conditions and Journal. Footprint remains a chart presentation, not an ordinary indicator pane. Additional script/SMA audit receipts are listed with validation below.

TPO's VAH/VAL colours and level widths remain shared where the incumbent renderer shares them. Opening-range and initial-balance highs/lows/midpoints retain their independent visibility but explicitly share range styling. Partial CVD/OI segments retain the coverage warning pattern even when complete segments use a chosen pattern. Naked VWAP gap rays retain their established dashed meaning. Script inputs retain declared types and pinned revisions: colours use the shared picker, while arbitrary numerical inputs stay precise. Script colours can participate in sandbox calculations, so their existing compute-on-commit policy remains authoritative; arbitrary scripts do not receive unsafe render-only preview.

The wall archive episode budget is omitted from ordinary settings while its saved value remains in the domain model. Analytical durations use seconds/hours, and Market Conditions calculation parameters move into Advanced. Source provenance remains available in a separate disclosure. Recent/custom palette colours are bounded session preferences, not market data or template payloads. No heavy UI dependency was added.

The shipped EMA overlay, Volume and Binance depth-band script dialogs and composed SMA also receive before/after captures. Legacy separate Net Longs/Net Shorts records migrate to the combined Net Positioning dialog, so they are audited as compatibility routes rather than additional independent indicators. Script source options use authored OHLC/depth names instead of provider variable identifiers.

The design detector found seven advisory colour findings, from existing liquidity gradient previews, the alpha checkerboard and a neutral popover shadow. There were no blocking findings. These intentional data/control previews are documented in DESIGN.md and its sidecar; they do not introduce new chrome accent colours.

Market Conditions now has genuine per-plot stroke width/pattern controls for score, ATR, band width, efficiency, choppiness and historical volatility, plus shared reference-level width/pattern/opacity. Its existing HV/reference dotted defaults are retained. Styling updates existing series without replaying their calculated data. Reference opacity composes once with any saved RGBA colour instead of appending an invalid second alpha channel. Detailed-only plot controls appear when Detailed mode is selected.

Financial thresholds declare `presentation: { type: 'amount', unit: 'USDT' }` (or USD/BTC as appropriate). The shared amount control groups digits for scanning, exposes the original precise number during editing, accepts valid grouped/scientific numbers, and retains the original number representation for validation and persistence. Tier labels follow the selected threshold currency. No currency conversion or rounding is performed. Effort–Result's initial lateness allowance is a stream implementation parameter and is omitted from the normal settings surface; its existing saved value remains preserved.

## Renderer capability audit

| Family | Real styling contract |
| --- | --- |
| Line/ray/trend/path/brush/drawing borders | Native renderer stroke properties; shared visual menus |
| VWAP and deviation lines | Independent width and solid/dashed/dotted patterns |
| TPO profile/key/opening-range/initial-balance/naked levels | Existing real line capabilities exposed as compact rows; shared properties labelled explicitly |
| CVD / OI | Per-series width, pattern, automatic/explicit colour and visibility; coverage warning pattern retained |
| Composed SMA | Retained series styling; calculation API used only for numerical inputs/binding |
| Market Conditions | Per-plot strokes and shared reference style; cached calculations and series data retained |
| Order Walls | Canvas stroke dash and retained WebGL2 shader dash; unchanged acquisition keys and geometry |
| Order-book Heatmap | Exact renderer palette previews for Dark/Ivory and percentage opacity |
| Liquidation Map | Spectrum/Amber/Blue in snapshot, tiles and profile rendering |
| Footprint / Totals / Net Positioning / Liquidations / Trade Bubbles / Effort / Journal | Cell, histogram, bubble or marker appearance; no invented line-pattern option for a non-line plot |
| Fixed Range Volume Profile | Native profile fill capabilities; unsupported line controls remain omitted |
| Shipped scripts | Declared input controls; supported plot rendering remains pinned to the script revision |

## Before / after captures

All captures use the explicit development fixture and compiled Chromium client.
The visual audit includes every tab; these paired images show representative Style/Text surfaces.

| Dialog | Before | After |
| --- | --- | --- |
| Horizontal line | [Before](../artifacts/chart-settings-r6/before-horizontal-line.png) | [After](../artifacts/chart-settings-r6/after-horizontal-line.png) |
| Trend line | [Before](../artifacts/chart-settings-r6/before-trend-line.png) | [After](../artifacts/chart-settings-r6/after-trend-line.png) |
| Fibonacci | [Before](../artifacts/chart-settings-r6/before-fib-retracement.png) | [After](../artifacts/chart-settings-r6/after-fib-retracement.png) |
| Text | [Before](../artifacts/chart-settings-r6/before-text.png) | [After](../artifacts/chart-settings-r6/after-text.png) |
| Daily VWAP | [Before](../artifacts/chart-settings-r6/before-daily-vwap.png) | [After](../artifacts/chart-settings-r6/after-daily-vwap.png) |
| TPO | [Before](../artifacts/chart-settings-r6/before-tpo.png) | [After](../artifacts/chart-settings-r6/after-tpo.png) |
| CVD | [Before](../artifacts/chart-settings-r6/before-multi-venue-cvd.png) | [After](../artifacts/chart-settings-r6/after-multi-venue-cvd.png) |
| Open Interest | [Before](../artifacts/chart-settings-r6/before-raw-open-interest.png) | [After](../artifacts/chart-settings-r6/after-raw-open-interest.png) |
| Order Walls | [Before](../artifacts/chart-settings-r6/before-order-walls.png) | [After](../artifacts/chart-settings-r6/after-order-walls.png) |
| Order-book Heatmap | [Before](../artifacts/chart-settings-r6/before-orderbook-heatmap.png) | [After](../artifacts/chart-settings-r6/after-orderbook-heatmap.png) |
| Liquidation Map | [Before](../artifacts/chart-settings-r6/before-liquidation-map.png) | [After](../artifacts/chart-settings-r6/after-liquidation-map.png) |
| Trade Bubbles | [Before](../artifacts/chart-settings-r6/before-trade-bubbles.png) | [After](../artifacts/chart-settings-r6/after-trade-bubbles.png) |
| Footprint | [Before](../artifacts/chart-settings-r6/before-footprint.png) | [After](../artifacts/chart-settings-r6/after-footprint.png) |

The same directory includes the palette/custom interface, thickness/pattern menus,
opacity/text formatting, Advanced, timeframe visibility, template selector and
Dark/Ivory desktop/smaller captures. Stable cropped shared-control snapshots
cover stroke, text and palette UI in both themes; they exclude market data and
clock regions rather than treating changing chart pixels as a regression.

Popovers reposition when Custom colour expands, keep their own internal scrolling
available, dismiss independently on Escape/backdrop, and consume Enter in precise
colour fields so it cannot submit the settings form. Palette selection recognises
case-equivalent HEX values while preserving their saved spelling. Every listener
and resize observer is released with its control.

The extensive drawing workflow now uses the actual palette and stroke menus. Its
functional-test deadline is 90 seconds rather than 60 to allow those additional
interactions on the Pi; history, persistence, scope and pixel assertions remain
intact. Collapsed-measure interaction waits for native visible-paint hit geometry
before right-clicking, rather than racing its scheduled render.


## Composite editors and render-only previews

A composite control can contain both analysis and appearance. Declare a conservative
`impact`, then classify the actual change and explicitly filter its preview:

```ts
{
  key: '$tierSnapshot', label: 'Trade size tiers', kind: 'custom',
  tab: 'Style', impact: 'compute', custom: tierEditor,
  classifyImpact: tierDraftImpact,
  renderPreview: tierDraftPreview,
}
```

Trade Bubble tiers use compact Name / Minimum / Buy / Sell rows. Name and colour
edits update retained records locally. IDs, thresholds, currency and tier choice
remain classification inputs. A preview copies only presentation properties onto
the baseline tiers; pending financial changes never leak into the worker. Cancel
restores the original styles. The worker acquisition key includes classification
properties only. This is a shared schema extension, not a second settings system.

## Compatibility and performance evidence

Saved domain keys, drawing identities, anchors, panes, scales, script pins and
versioned timeframe visibility remain authoritative. Presentation metadata never
enters saved settings. Existing fractional widths, precise thresholds and HEX
alpha values round-trip; automatic colours remain inherited. The regression suite
exercises undo/redo, persisted drawings, presets/defaults, collection templates,
transactional preview/Cancel and source/visibility lifecycle. Invalid custom input
blocks commit and retains the dialog.

These receipts use explicit fixture data on Raspberry Pi 5 with headless Chromium
and SwiftShader; they do not qualify live venues or native foreground FPS:

- [Slider coalescing](../artifacts/chart-settings-r6/slider-coalescing.json):
  80 synchronous inputs produce one scheduled preview. Dispatch timing is not
  paint latency.
- [CVD/OI paint and work](../artifacts/chart-settings-r6/series-style-work.json):
  real Canvas strokes, zero numerical derivations and zero worker commands for
  the tested appearance edits; saved settings exclude flat presentation keys.
- [SMA retained work](../artifacts/chart-settings-r6/sma-style-work.json):
  same API, zero settings resets/full calculations and applied renderer style.
- [Market Conditions retained work](../artifacts/chart-settings-r6/conditions-style-work.json):
  same series, zero data replacement and zero worker commands.
- [Wall shader pixels](../artifacts/chart-settings-r6/wall-shader-patterns.json):
  solid/dashed/dotted produce 1852/1116/464 occupied pixels; geometry builds stay
  at one and cumulative uploads stay at 44 bytes/two buffer uploads.
- [Bubble tier style](../artifacts/chart-settings-r6/tier-style-work.json):
  controlled execution, real Canvas fill, zero view subscription/settings updates,
  retained record and threshold during preview and commit.

Software-rendered wall paint timings in the receipt are slow and are reported as
observed. They establish genuine pattern application and retained geometry, not a
frame-rate claim. Foreground Pi GPU responsiveness and live-market soak remain
manual follow-up. Production services and trading configuration were not changed.


## Final validation and review scope

- `pnpm exec vitest run --maxWorkers=1 --testTimeout=15000`: **245 files passed,
  4 files skipped; 2,211 tests passed, 1 expected failure, 4 skipped** (2,216 total).
  The Pi run uses one worker and a 15-second functional test deadline. No domain
  or performance assertions were removed. Two wall tests now assert the default
  already shipped in base `af3c95b`, or explicitly enable the mode they exercise.
- Final focused settings/tier/timeframe contract recheck: **24/24 passed**.
- `pnpm typecheck`: passed.
- `pnpm build --outDir /tmp/iq-r6-production` with diagnostics disabled: passed.
  Both builds retain the existing large-chunk advisory.
- Diagnostics-enabled production-mode build to `/tmp/iq-r6-ui`: passed; this is
  the compiled client used by the Chromium tests, selected with `?fixture=1`.
- Final Chromium qualification: **20/20 passed** (2.4 minutes), covering complete
  native/drawing inventory, shipped scripts/SMA/legacy routes, themes/viewports,
  controls, popovers, real renderer application and six strict cropped snapshots.
- Combined settings/drawing regressions and focused rechecks: **52 distinct
  passing browser cases**, listed in [the case manifest](../artifacts/chart-settings-r6/passing-browser-cases.txt).
  This is an aggregate across runs, not a claim that one 52-case batch was run.
  The staging-only Level Watch toolbar case is outside the explicit fixture build;
  the opt-in R5 baseline benchmark was not used as R6 performance evidence.
- The earlier Footprint/Heatmap workflow now targets the shared dialogs and passes
  with its object count, overlay, visibility and execution assertions retained.
- Shared-control image comparisons pass in Dark and Ivory without relaxing the
  pixel comparison allowance. Full chart captures are audit evidence rather than
  unstable market-data screenshot assertions.
- Design scan: zero blocking findings, seven documented advisory data/control
  colour findings. `git diff --check` passes. No dependencies were added.

The browser build was served separately on task-owned port 4201; protected local
clients and staging previews were not replaced. The release scope is the feature
branch `feature/chart-settings-ux-r6`, based on `af3c95b`; no main merge or deployment.


Implementation commits: `cbdb97d` (shared controls/schema/dialog) and `17dbc1b`
(drawing/indicator migration and retained renderer work). The following
qualification commit contains browser tests, snapshots, audit artifacts and these
permanent development standards.
