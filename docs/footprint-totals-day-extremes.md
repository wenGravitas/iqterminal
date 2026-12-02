# Footprint Totals: UTC day high / low

**Footprint Totals → Style → Highlight UTC day high / low** is enabled by default,
including for existing saved instances which do not yet contain the setting.
An explicit off choice survives saved layouts, presets and templates.

Only the **Total Volume** row is marked. Green identifies the first candle at the
UTC day's highest price; red identifies the first candle at its lowest price.
These are price extremes, not the largest/smallest volume values. The displayed
volume itself is unchanged. A candle containing both extremes receives a split
fill with green above and red below. Equal-price touches retain the earliest
candle. New highs/lows and OHLC corrections move the marks.

The calculation uses all **loaded native candle history**, including offscreen
candles, rather than the visible table's statistics slice. Partial source history
cannot establish an unseen day's true extremes; the settings help and cell
hover identify this loaded-history scope. Missing prices are not inferred and no
additional historical requests or exchange connections are created.

The existing native snapshots and patches update a bounded CPU day index. Ordinary
volume-only candle updates leave that index unchanged. Toggling the setting is
render-only, preserves the existing pane and data, and supports preview/Cancel.
The control is disabled while the Total Volume row is deselected, retaining its
stored choice. Highlights use the incumbent buy/sell palette and add no animation.

Validation includes UTC rollover, offscreen first touches, ties, same-candle high
and low, live changes, corrections, invalid prices and retention; Canvas drawing
checks ensure the colours follow price extremes rather than volume. Chromium
checks cover Dark/Ivory, a smaller settings viewport, default/preview/Cancel,
persistence and retained pane/subscription ownership. Captures are explicit
controlled fixtures in `artifacts/footprint-day-extremes/`, not live venue evidence.

## Validation receipts

- 54 focused unit/regression checks passed across eight files; the final
  high/low drawing and index recheck passed all 14 cases.
- Nine current Chromium cases passed: the two theme/persistence cases in
  `unified-settings-footprint-day-extremes.spec.ts` and seven existing shared
  indicator-settings cases. The tests use the standard headless settings launch
  configuration against a separate compiled diagnostic preview.
- Type checking and both diagnostic and diagnostics-disabled production builds
  passed. Existing chunk-size/build-timing advisories remain.
- The older `footprint-totals.spec.ts` workflow still targets the retired
  `.footprint-settings-dialog`/`.footprint-totals-settings` forms. Its first case
  timed out at the old Close selector; that legacy batch was stopped and is not
  counted among the passing checks. The test was not weakened or removed.

| Surface | Dark | Ivory |
| --- | --- | --- |
| Total Volume highlights | [Table](../artifacts/footprint-day-extremes/dark-table.png) | [Table](../artifacts/footprint-day-extremes/light-table.png) |
| Shared setting | [Desktop](../artifacts/footprint-day-extremes/dark-settings.png) | [Smaller viewport](../artifacts/footprint-day-extremes/light-settings.png) |
