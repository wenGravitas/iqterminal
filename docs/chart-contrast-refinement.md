# Chart contrast and comparison scale refinement

The terminal keeps its native chart/DOM architecture, theme and single visible-chart scheduler.

Order-book Heatmap is a background primitive painted before native series. Its enhanced dark palette is quieter and new instances default to 55% opacity. Settings presentation version 2 migrates only an unversioned exact incumbent default of 85% to 55%; other saved values remain intact. Once versioned, explicit edits—including 85%—survive normalization and reload. Shared indicator catalog/reset defaults match this contract. Aggregation, history, quantities, cache identity and market subscriptions are unchanged.

Footprint's Dark cell colors are clearer green/red (`#6cbe73` / `#cf6a6a`); Ivory and the explicit Terminal palette retain their established semantic colors. Theme changes apply the same colors as initial rendering. Existing opacity controls remain authoritative. Candles in the Footprint primitive explicitly paint at full opacity after cell fills; native candlestick series remain in front of background heatmaps. Price/cell edges retain backing-pixel alignment.

Market Comparison uses one native 64px percentage scale instead of two 90px columns, reclaiming 116px. End labels share that scale: percentage values stay intact, symbols can ellipsize and their complete names/values remain in titles and accessible labels. Collision separation remains active. Compact mode retains its direction icons and persistence.

Horizontal guides use the native axis tick geometry. Each market also has an endpoint dot and a restrained last-price guide, controlled by the existing Price lines toggle. Endpoints and labels use each managed series' own normalized price scale. Following the newest window leaves approximately eight CSS pixels of space after the forming point, making abrupt forming updates visible in narrow docks. No new baseline, price transformation, history request or RAF loop is introduced.

## Validation

- Focused preflight: 116 tests across nine files passed (Trade Size, heatmap, axis grid, comparison and native Footprint behavior).
- Final bounded regressions: 53 tests across four files passed, including opacity migration, shared indicator defaults, native source retry and explicit Hyperliquid single-instrument capacity.
- Frontend typecheck and build passed. Final browser run: **3 passed** (1.9 minutes): native contrast/scale/endpoint geometry, compact restore and Price lines persistence without resubscription.
- New explicit development-fixture browser test passed: background heatmap band, opaque foreground candles/Footprint, one 64px scale, 284px plot in a 360px widget, five bounded non-overlapping labels, native tick guides and all five endpoint coordinates equal their own series scale within 0.01px.
- Compact-mode persistence/restoration passed. Existing price-line toggle/persistence case passed.

Screenshots: [candles above heatmap](../artifacts/chart-contrast-refinement/candles-foreground-dark.png), [Footprint above heatmap](../artifacts/chart-contrast-refinement/footprint-foreground-dark.png), [comparison scale and guides](../artifacts/chart-contrast-refinement/comparison-compact-scale-dark.png). These use explicitly selected synthetic development data, not connectivity or real-venue acceptance evidence. Trade Size's genuine retained-data evidence is documented separately.
