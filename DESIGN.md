---
name: Basis Terminal
description: Compact, dockable BTC perpetual candle inspection.
colors:
  workspace: "#080808"
  chart: "#090909"
  chrome: "#111111"
  control: "#202020"
  divider: "#292929"
  text: "#c7c7c7"
  muted: "#858585"
  up: "#58a65c"
  down: "#ad5858"
typography:
  body: {fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, Liberation Mono, monospace", fontSize: "11px"}
  label: {fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, Liberation Mono, monospace", fontSize: "10px"}
rounded: {control: "0px", pane: "0px"}
spacing: {panel-gutter: "4px", compact-gap: "5px", command-gap: "6px", toolbar-inset: "7px"}
components:
  button: {backgroundColor: "{colors.control}", textColor: "{colors.text}", typography: "{typography.body}", rounded: "{rounded.control}", padding: "0 6px", height: "25px"}
  button-hover: {backgroundColor: "#2b2b2b"}
  select: {backgroundColor: "{colors.control}", textColor: "{colors.text}", typography: "{typography.body}", rounded: "{rounded.control}", padding: "0 6px", height: "25px"}
  chart-toolbar-button: {backgroundColor: "{colors.control}", textColor: "{colors.text}", typography: "{typography.body}", rounded: "{rounded.control}", padding: "0 6px", height: "23px"}
  dock-tab: {backgroundColor: "{colors.control}", textColor: "{colors.text}", typography: "{typography.body}", rounded: "{rounded.pane}", padding: "0 5px", height: "26px"}
---

# Design System: Basis Terminal

### Trading Accounts

Trading Accounts is an Operate pane within the existing terminal. It inherits flat square native controls, system monospace, theme tokens and thin Dockview borders. Account balances, positions, orders and histories use thin, scrollable tables in bottom Dockview tabs. The side ticket keeps order entry separate from account activity. Margin and leverage open an in-place dialog. Account connection is explicit; key/security options, risk planning and practice tools are collapsed until requested. Testnet entry review uses a named native dialog showing the complete public execution identity and entry-only scope, with focus placed on the TESTNET confirmation field. Service tokens remain session-only.

## Overview

**Creative North Star: "The Quiet Market Instrument"**

Basis is a compact, full-viewport workspace for inspecting native BTC perpetual candles. The retained reference guides the dense, neutral terminal chrome; the product keeps its original Basis identity. T0 is limited to dockable candle panels for Binance BTCUSDT USD-M and Hyperliquid BTC perpetuals.

Dark retains the original almost-black plotting surfaces and neutral charcoal dock chrome. Ivory uses warm paper plotting surfaces, pale controls and dark slate text. Both retain thin dividers and small monospace controls. Green and red carry directional market meaning; metadata stays muted.

**Key Characteristics:**
- Dockable candle charts in a fixed full-viewport shell.
- Compact native controls and restrained neutral layers.
- Green/up and red/down market cues.

## Colors

Neutral layers dominate, with no separate brand-color accent. The up and down colors carry market direction; workspace, chart, chrome, controls, dividers, text, and muted text use the neutral tokens above.

**The Market Meaning Rule.** Keep green and red paired with directional market meaning; do not use them as decoration.

### Light and dark themes

Theme references:

- Light: **Ivory** — [Ivory market-profile demo](https://marketcalls.github.io/openalgo-charts/demos/market-profile/index.html?theme=ivory).
- Dark: **Dark** — the original terminal palette, guided by `docs/reference/terminal.png`. This supersedes the earlier OpenAlgo Dark demo choice.

These palettes apply to charts, dock chrome, native controls, dialogs, readouts and the script editor while retaining compact spacing, monospace typography and square controls. Dark restores the existing terminal palette over the installed OpenAlgo 2.6.0 theme defaults. Ivory's chart overrides and chrome values are adapted from the referenced demo's `themes.js` with attribution in the Licences page.

| Role | Dark | Ivory |
|---|---|---|
| Workspace | `#080808` | `#f6f4ee` |
| Plot | `#090909` | `#f6f4ee` |
| Chrome | `#111111` | `#edeae2` |
| Control / input | `#202020` / `#0d0d0d` | `#fffefa` |
| Hover | `#2b2b2b` | `#e2e6e2` |
| Divider / soft border | `#292929` / `#1b1b1b` | `#b7bcb5` / `#d1d2c9` |
| Text / muted | `#c7c7c7` / `#858585` | `#202934` / `#485667` |
| Grid / axis text | `#1d1d1d` / `#858585` | `#e9e5dc` / `#485567` |
| Up / down | `#58a65c` / `#ad5858` | `#167260` / `#b54436` |
| Active control | `#92c5cc` | `#006a73` |

The footer Theme selector offers System, Ivory (light), and Dark. A valid saved choice wins; otherwise System follows the device preference, with Dark as the fallback. System clears the saved override. Theme changes retain chart instances, manual viewports, collected data and author-selected study colours. Liquidity quantity labels choose black or white against the composited cell/background rather than using a fixed light label colour.

## Typography

One system monospace stack serves the shell, controls, tabs, and chart labels. Tabular numerals keep changing prices and times aligned. Smaller labels are reserved for OHLC and status readouts; there is no display face.

## Layout

A new or reset Dockview workspace opens with one Binance BTCUSDT USD-M candle panel and the Object Tree hidden. Saved workspaces retain their panels and explicit Object Tree visibility. A command strip stays at the bottom while each chart takes the remaining height. At widths of 900px or less, the brand and instrument metadata hide, venue status tightens, and instrument selection can shrink.

## Elevation & Depth

The interface is flat, with no shadows. Dark tonal layers and thin borders distinguish dock groups and chart toolbars. Focus uses a narrow inset outline.

## Shapes

Buttons, selects, tabs, dock panes, and chart surfaces all remain square.

## Components

Buttons share one neutral style, with a brighter charcoal hover. Chart-toolbar actions are shorter; the native venue and timeframe selects keep the same treatment. Dockview tabs follow the custom Basis theme. Each panel has a compact selector toolbar; the fixed plot-top OHLC readout is omitted. A 500 ms dwell on a painted Footprint cell opens a bounded contextual card in the shared indicator-tooltip style. Connection status sits in a compact footer below the time axis and footprint statistics; enabled heatmap metadata occupies a separate footer row. Long text truncates with the full description on hover. Retry remains visible for failed or stale data; empty/error messages stay centred in the plot.

### Shared chart settings and indicator templates

Drawing and indicator settings extend the same compact native-DOM terminal chrome in Dark and Ivory. The square modal is bounded to 560px and the viewport with 12px clearance; its header, relevant horizontal tabs, help/status and Template/Cancel/OK footer surround a scrolling field body. Keep labels and controls in paired columns, grouped with quiet fieldset legends. Tabs use an understated underline for selection and support keyboard navigation; visible focus uses a narrow current-colour outline. Empty or inapplicable tabs and conditional fields stay hidden.

Standard Style/Text controls pair a colour swatch with editable hex text; supported line colour, width and style share a group with a small line preview. At widths up to 480px, tighten column gaps and omit the optional recent-colour selector while retaining the swatch and hex entry. Specialised level, timeframe and tier editors fit the same shell. Help and source provenance remain compact and bounded rather than displacing the action footer.

**The Protected Draft Rule.** Keep settings edits in one draft: validated appearance changes may preview, Cancel/Escape restore the opening state, and OK validates and commits once. Keep validation feedback in the dialog and focus the invalid field; disable actions while a commit is pending.

Indicator Templates sits beside Indicators in the chart header. Its compact native menu groups favourites before other saved templates. The searchable manager uses thin neutral row dividers, wrapping names and metadata, and explicit named actions that wrap on narrow screens. Search receives opening focus; status/error text stays visible in the dialog. Presets and collection templates share the incumbent square controls and theme layers. See `docs/unified-chart-settings.md` for persistence, scope and lifecycle contracts.

### Market Selector

The chart-header market control opens a native dialog in the existing Dark or Ivory theme, with square compact monospace controls and immediate search focus. Venue, Spot/Perpetual and sector filters sit beside the Favourites toggle. Windowed 48px rows pair a market name with muted venue, product and settlement details; separate inline SVG star buttons save exact market identities outside workspaces. Keyboard search navigation and selection retain a visible active row. The dialog fits a 390px viewport without losing search, filters or selection controls. Discovery failures and unavailable saved markets remain explicit; matching names never substitute another venue or native instrument. See `docs/MARKET-SELECTOR.md` for catalogue and public-candle semantics.

### Dockable workspace borders

Dockview's native edge tab strips keep panels along the left, right, top, or bottom of the workspace. While dragging a tab or group, 24px outer targets appear around the workspace; the active side takes the existing focus highlight. The tab context menu offers move-to-border and move-to-workspace actions in every group, with an expand/collapse action for edge groups. A compact square plus/minus control in each edge header remains available when its border is collapsed. Native Dockview splitters use a 120–800px edge size range; side borders open at 300px and top or bottom borders at 240px. Collapsed border content is treated as hidden, so its visible-only rendering stops until expanded.

### Order-book Heatmap

The shared catalogue and active-indicator list expose heatmap visibility and settings with compact square controls. Each candle interval owns one fixed heatmap column; forming quantities update in place. In Footprint mode the Footprint settings price level governs both layers, including fixed bucket boundaries and height; one-sided liquidity fills its row. The density palette sits behind candles and footprint marks, with bids and asks kept distinct; optional auto labels show quantity alone, sized to fit the cell with a quiet 12px cap; bid/ask side and BTC units remain explicit on hover. Hover identifies the resting side and quantity, average or peak mode, UTC time span, price range, and whether coverage is incomplete. Defaults use 0.85 opacity and full intensity at 100 BTC per $10 of price. The active toggle uses the theme accent. Settings open in a native, square dialog that stays within the viewport and scrolls at smaller sizes. Heatmap values describe observed resting liquidity, not executed trades.

### Liquidation Map

Settings reuse the compact native, square indicator dialog and its scrollable viewport layout. A labelled model selector separates Conservative, Estimated OI and Observed positions. Estimated OI explicitly follows Binance BTCUSDT USD-M; incompatible source controls are disabled, and switching into it visibly selects the supported leverage tiers, including 75x, and enables the profile extensions. The right-side stock profile can stack restrained leverage colours, with matching compact leverage totals and green/red cumulative long/short curves. A muted dashed POC guide identifies the largest visible-price-range row in the selected exposure unit. Optional current-inventory projection uses a faint fill, a dashed boundary and a default six-chart-bar extent; it represents carried inventory rather than a future observation. Coverage and model qualifications remain explicit in the settings.

## Do's and Don'ts

### Do:
- **Do** preserve the separate workspace, plot, chrome, and control layers.
- **Do** keep the original Basis identity and use green/red directionally.

### Don't:
- **Don't** copy logos or watermarks from the reference image.
- **Don't** turn flat dock panes into rounded, shadowed cards.
- **Don't** use market colors as general interface decoration.

### Tab cycling controls

The tab-strip cycle icon opens a small anchored popover just below the control, with seconds per tab and one Play/Pause icon button on the same row. Running groups show a Pause icon in the tab strip. The menu uses existing square controls, theme colours and a thin border; it clamps inside the viewport and dismisses on Escape or an outside click. No modal backdrop or central pointer travel.

### Footprint text and opacity

Bid/ask quantities grow with the price-row height and available column width, from 9px up to a restrained 24px semibold monospace. Compact rows keep compact text. Statistics appear only in the standalone Footprint Totals pane; the main chart has no embedded totals table or POC-row totals. The time axis belongs to the main price pane. Standalone totals use brighter 11px text and 18px default rows; optional row-maximum highlights use a thin neutral outline and bold text, with ties included across visible candles. Executed cell backgrounds default to 85% opacity (15% transparency), independently adjustable in Footprint display settings. Heatmap backgrounds retain their own opacity control and use muted, theme-aware liquidity colours with smaller labels so executed footprint cells remain in the foreground. Text remains opaque; saved explicit heatmap opacity is respected.

When a secondary pane is maximized, the main-chart indicator list is hidden so the focused pane header and restore controls remain unobstructed. Restoring all panes restores the list.

### Pane data readiness

Empty chart and indicator panes show a compact five-bar signal animation with the loading task and source detail. The signal uses the theme accent and becomes static under reduced motion; narrow plots show the signal alone with a full accessible label. Loading feedback yields to usable data without covering retained values. Empty results, unavailable sources and errors use static text rather than an endless animation. Pane headers, input and pane layout controls remain interactive. Market Conditions and Depth Matrix share the same feedback component.

### Effort–Result observations

Small directional zone segments begin at actual candidate availability, with a diamond marker and restrained R/B/U/? outcome notation. Buy-flow stalls use resistance red and sell-flow stalls support green. Segments stop at resolution; candles retain their original appearance. A compact status/evidence button has its own reserved chart-footer row below the plot and footprint totals. Hover evidence uses a flat theme surface and expandable provenance; the optional signed pane labels intensity as descriptive and shows warm-up/quality feedback rather than plotting missing observations as zero.

POC uses a solid one-pixel rectangular row border whose width follows the painted bid/ask cells, with two CSS pixels of clearance before backing-pixel alignment. This remains independent of value-area visibility. VAH/VAL retain their dashed horizontal guide endpoints, central candle gutter, extensions and chart-edge clipping. Both use light muted lavender on Dark and deeper mauve on Ivory.

### Floating drawing toolbar

A sidebar icon toggles a flat, square floating bar inside each chart. Pointer and Erase are fixed; an empty bar prompts “Drag drawing tools here”. Pinned tools reuse the sidebar icons and native tool state. Tool drags use a compact theme-matched icon-and-name preview. A small grip moves the bar, which wraps and stays inside its chart as available space changes. Pins are copied from sidebar tools and can be reordered without creating drawings. Per-chart visibility, normalized position and tool order persist with the layout; native tool defaults and templates remain authoritative.

### Multi-Venue CVD

The native lower pane reuses Net Positioning source-button sizing, selected state and keyboard focus for Venues/Aggregations, the shared market picker for inclusion, and a separately labelled legend for visibility. Thin stable source colours sit behind a thicker foreground-coloured total, with a subtle dashed zero and breaks at UTC resets. Compact quantity readouts name the unit; unknown samples remain gaps and qualified partial totals use dashed segments. Controls and legend occupy reserved space at the top; narrow panes scroll their legend rather than stacking overlapping end labels. Coverage stays in one subdued footer and the compact crosshair tooltip; details remain in diagnostics.

### Order Walls Top Levels

Top Levels uses a compact set of continuous native horizontal selection episodes, with four shared strength tiers and distinct bid/ask hues. The strongest levels have brighter warm colours and greater width; small quantity/rank changes remain within a line. Visible Range Only scales appearance independently of detection. Optional right-edge price/notional labels suppress overlaps. Native settings are grouped into Detection, Appearance and History, with confirmation advanced controls collapsed. Pending replay, partial observed ranking scope, unknown removals and evicted detail remain explicit. Existing Threshold Walls settings retain their mode.

### Fixed Range Volume Profile

The Position tools menu includes a two-anchor Fixed Range Volume Profile. Muted cyan (`#92b9c0`) volume bars, thin dotted range rails and short corner brackets give it a restrained HUD appearance. A solid POC guide and dashed VAH/VAL guides share the profile colour; the Ivory default uses darker teal (`#386e79`) for contrast. Rows use the footprint price level in Footprint mode and the instrument tick step in candle mode. The `EST` readout identifies candle volume distributed uniformly over each candle’s price buckets, not trade-by-trade volume; incomplete loaded history is marked `PARTIAL`. Ranges exceeding 100,000 rows show an explicit limit instead of silently coarsening. Native drawing settings, selection, handles, Object Tree, undo/redo and instrument-scoped persistence remain authoritative.

### Delta flip emphasis

Qualifying Footprint Totals delta cells (or the selected whole-column target) retain their solid confirmed or dashed live outline. Both receive a slow 3.2-second pulse of inset directional light; numbers and fill colours stay steady. The accent stays within the cell, without blur or spill into neighbours. Reduced motion uses a steady accent. Only visible expanded panes schedule overlay animation; hidden, collapsed and removed panes stop it.

### Monitored feeds

The footer popup presents each active feed as a compact name and status, with
recovery actions only when available. Reader diagnostics, transport modes and
heartbeat ages stay out of the default list. Recent activity retains at most 20
short connection, availability and recovery messages; repeated diagnostics and
subscription cleanup do not create activity. Liquidation Map failures and missing
mark coverage publish their own indicator status and a silent toast through the
shared notification policy, retaining any already loaded map.

### Shared execution draft

The existing trading ticket owns the account selector, execution instrument, size and optional stop/target fields. Advanced sizing stays collapsed. The main chart uses the same draft: dashed entry/protection lines carry the destination venue and actual destination prices, using the incumbent neutral/red/green trading palette. Public account mode is labelled read-only and keeps submission locked; incomplete authenticated orders are described as unavailable rather than an empty account.

### Candle interval selector

The interval selector is an Operate control in the existing compact native-DOM header. A short selected-interval button follows restrained inline favourites. Its square, viewport-bounded native dialog groups Seconds, Minutes, Hours, Calendar and Trend reversal, with small adjacent favourite controls. Global presets and instrument overrides use the same native scope selector. A paired-column editor offers period/unit or continuation/reversal with explicit native-tick versus quote-price units and effective price-distance feedback. Management keeps editing, duplication, deletion and within-group ordering explicit. Availability reasons describe unsupported data combinations; disabled presets do not start subscriptions. Focus remains visible, Escape returns to the trigger, arrow keys navigate choices, and narrow chart panes reduce the favourite strip before relying on the existing toolbar overflow.

Visibility settings use the same compact native controls for six time-unit families and an independent Trend reversal checkbox. Each family has numeric period bounds; an empty maximum means Any. The rows span the shared settings body, keep square inputs and use the existing restrained focus treatment. Eligibility changes preserve manual visibility and saved instance identity.

### Semantic chart settings controls

Chart settings retain the terminal's native DOM, 11px monospace, square controls,
thin dividers and Dark/Ivory tokens. Use compact plot rows with a visibility
checkbox, authored name, swatch, visual stroke thickness and pattern where the
renderer supports them. Ordinary colour values stay behind an anchored palette;
precise HEX/RGB entry belongs inside Custom colour. Percentage opacity sliders,
bounded font menus and familiar formatting toggles replace generic visual number
fields. Preserve nonstandard valid saved values as explicit menu choices.

The settings body scrolls independently; tabs and footer remain available. Keep
long descriptions in About these settings, meaningful analytical parameters in
Advanced, and internal cache/archive parameters out of ordinary dialogs. Palette
ramps depict chart data and may use the incumbent renderer's colours beyond the
chrome palette. The neutral checkerboard denotes alpha. These are intentional
data/control previews rather than new interface accent colours.

All new settings declare semantic presentation and real plot capabilities in the
shared schema, retain transactional preview/cancel and template semantics, and
receive browser checks at desktop and smaller widths in both terminal themes.
Render-only controls must preserve history, subscriptions and calculations. See
`docs/chart-settings-r6.md` for concrete registration examples and evidence.
