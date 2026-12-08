# Candle aggregation R1A: remaining implementation and acceptance checklist

R1A continues the open Candle Aggregation R1 work. The parent status and
historical evidence remain in [candle-aggregation-r1.md](candle-aggregation-r1.md).
Merging or deploying the current integrated candidate is a staging handoff, not
completion of R1A or R1.

## Implementation

- [ ] Add an optional **Candle duration** row to Footprint Totals for Trend
  Reversal (TRev) candles. It is enabled by default. Keep native-timeframe
  behavior unchanged and avoid new market subscriptions for this display-only
  field.
- [ ] Complete the remaining TRev indicator adapters in the parent compatibility
  matrix. Keep unsupported combinations explicitly unavailable with saved
  settings intact until their aggregation-specific semantics are implemented.

## Genuine-source history and lifecycle acceptance

- [ ] Qualify cold first-use for the large TRev presets (`250–150` and
  `400–250`) with the exact descriptor absent before selection. Record time to
  first visible candles, Footprint/Totals readiness, source progress and the
  actual visible range. Keep warm-cache results separate.
- [ ] Exercise current-to-earlier-page navigation, viewport switching and
  workspace reload for the same selected preset. Wait for the matching candle
  identities and Footprint page before comparing replays; independently
  reconcile bounded returned pages against contiguous venue execution IDs.
- [ ] Verify historical/live handoff across reconnects and aggregation-worker
  restart, including page-cache/checkpoint reopen. Preserve explicit gaps and
  incomplete coverage; do not infer complete history from a successful page.
- [ ] Repeat bounded genuine-execution checks across available Binance Spot,
  Binance USD-M perpetual, Hyperliquid and Lighter sources. Record unsupported
  capabilities and source limitations; fixtures are only for deterministic
  tests and must be selected explicitly.

## Measured performance and release acceptance

- [ ] Measure cold and warm first-visible latency, earlier-page latency,
  preset-switch/reload latency, bytes transferred, retained memory, CPU and
  foreground responsiveness on the Pi and each available staging source. Pin
  build, venue, preset, window, viewport and browser conditions. Do not infer
  FPS from request or submission time, or transfer a result between hosts.
- [ ] Run the focused deterministic frontend/backend suites, typechecks and
  production build for each R1A code increment. Keep those results separate
  from genuine venue acceptance and measured performance.
- [ ] Publish a result for every gate with linked receipts and explicit bounds.
  R1 remains open until all required implementations and acceptance gates in
  the parent specification are satisfied.
