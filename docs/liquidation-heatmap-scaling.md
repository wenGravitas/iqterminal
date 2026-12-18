# Estimated OI heatmap scaling

On 18 December 2026 the user approved adding two opt-in presentation modes while protecting the original display. This change starts at frontend `aad177552b420ec1aa101f479cb6000becb9247b`, with server `b4cee20ca521627d5ee17bd95a43a38e40a964b5` unchanged. The [pinned baseline](liquidation-heatmap-baseline.md) and both original tags stay in place.

On the Binance BTCUSDT perpetual Estimated OI map, open Settings → Style → Heatmap scaling.

- **Adaptive (Original)** is the default for new and existing charts. The original renderer keeps its visible maximum and 10% floor for automatic Heat, other palettes and any legacy manual override. Switching back restores those settings.
- **Fixed** uses an absolute linear colour maximum. Starting values are 10 million native quote units and 100 BTC, stored separately. Minimum exposure is the cutoff. The colour maximum controls saturation, not which positions exist. This is the most consistent option when comparing zooms at the same price grouping.
- **Rolling 24h · loaded data** uses the peak projected amount across loaded price tiles in the trailing 24 hours ending at the earlier of the requested right edge and the committed watermark. The cutoff is the greater of 10% of that peak and Minimum exposure. No missing history is inferred. The reference can change as new tiles arrive, the time window moves, filters or grouping change, or a generation is superseded. Only scalar peaks are retained across zoom. The renderer discards off-screen metadata under pressure and on disposal. This is a display aid, unsuitable as a historical signal or for reaction research.

These modes affect the historical heatmap only. They leave aggregation, observations, price levels, timestamps, exposure, profile, POC, projection and hover values alone. Zoom can still change grouping and pixel detail. The modes do not request additional history.

## Verification

- `node scripts/check-map-scaling.mjs` builds the tagged map sources in memory and compares Chromium canvas RGBA bytes on fixed stock data. Eight combinations cover paths and rasters, two zooms, automatic and manual settings, and returning from both opt-in modes. All matched. Projected tuples were identical across modes.
- Typecheck and production build passed. Vitest passed 2,785 with one expected failure and six skips. Ten Chromium map tests passed across fixture and intercepted staging builds.
- An explicit local diagnostic build with genuine staging tiles used 145 Binance 5m bars from 1797531600000 to 1797574800000. With IQ_HEATMAP_SCALING=1 the fixed-window R2 browser test switched through Fixed, Rolling and Adaptive with no additional historical requests and the same manifest and viewport. Visible cells were 7,540, 952 and 1,208 respectively. Adaptive returned to its original count. These are rendered cells, not counts of positions.
