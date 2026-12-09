# Candle aggregation R1A: remaining implementation and acceptance checklist

R1A continues the open Candle Aggregation R1 work. The parent status and
historical evidence remain in [candle-aggregation-r1.md](candle-aggregation-r1.md).
Merging or deploying the current integrated candidate is a staging handoff, not
completion of R1A or R1.

## Implementation

- [x] Add an optional **Candle duration** row to Footprint Totals for Trend
  Reversal (TRev) candles. It is enabled by default. Keep native-timeframe
  behavior unchanged and avoid new market subscriptions for this display-only
  field.
- [x] Adapt Market Conditions to TRev candle identity, ordinal continuity and
  observed close-time volatility. Deterministic fixture and validation evidence
  is recorded in the parent [R1 status](candle-aggregation-r1.md).
- [ ] Complete the other remaining TRev indicator adapters in the parent
  compatibility matrix. Keep unsupported combinations explicitly unavailable
  with saved settings intact until their aggregation-specific semantics are
  implemented. Open Interest, Multi-Venue CVD and Net Longs & Shorts pane paths
  now sample or attribute at real close/attribution times and render on the
  event axis; their event-domain numeric outputs and script composition remain
  unavailable. Liquidations, Liquidation Map, Effort–Result, Order-book Heatmap
  and Order Walls are still gated.

## Genuine-source history and lifecycle acceptance

- [ ] Qualify cold first-use for the large TRev presets (`250–150` and
  `400–250`) only after a read-only preflight shows no persisted descriptor for
  the same market and TRev spec, and no exact geometry identity, before
  selection. Record time to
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

- [ ] Open the immutable staging release in a browser with genuine TRev data and verify that the duration row renders and persists; the local fixture and HTTP health checks do not establish this.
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

## Verified implementation increment — 2026-12-08

Footprint Totals now shows the observed elapsed duration of TRev candles by
default. **Show TRev candle duration** is a shared Style setting with render
impact; time-based charts omit the row. It reads the existing execution candle
opening and closing timestamps and adds no feed subscription or viewport
request. Missing timestamps remain unavailable.

The focused unit suite passed 37 tests across Totals layout, aggregation config
and chart present-view behavior. `pnpm build` passed typecheck and the ordinary
production build. The browser fixture also passed against the current local
`dev:staging` Vite checkout with `?fixture=1`; during the setting change it
recorded zero candle/Footprint viewport or subscription commands, and no page
errors. See the [fixture receipt](../artifacts/candle-aggregation-r1/totals-duration-fixture-2026-12-08.json),
[browser test](../tests/browser/execution-aggregation-totals.spec.ts) and
[capture](../artifacts/candle-aggregation-r1/execution-totals-fixture.png).
This is deterministic fixture evidence, not genuine venue acceptance or a
performance measurement. The remaining checklist gates stay open.

## Private staging frontend release — 2026-12-08

The immutable diagnostics-off production bundle built from frontend b626a48
with backend main source pin 8056d99 passed its bundle checksum and deployed
to the private [staging URL](https://sd-fn-01.tailc14e8b.ts.net:8443/). Its
release ID is
b626a48eb98493aa07094a3da8dd74d1a5744e75-8056d9972ba38de111ebcb50d7dbf0e2280c84cf.
The Pi build used ARM64 Node v22.19.0 and produced 54 assets plus 46
precompressed variants. The deployment record reports a passing health gate
on loopback port 4181.

Post-deployment checks returned HTTP 200 for the page, release metadata and
immutable main JavaScript bundle. The manifest matched both source SHAs.
Proxied Binance perpetual health reported a live collector and depth feed;
history health reported the pinned materializer caught up, zero live lag and
no error. See the [deployment receipt](../artifacts/candle-aggregation-r1/staging-frontend-deployment-2026-12-08.json).

This frontend rollout did not change or restart aggregation workers. The
running API and Spot materializer remained on their existing images; 8056d99
is the release's backend source pin, not proof that this worker candidate was
deployed. The browser access host was unavailable, so the immutable route was
not visually inspected. The separate staging Playwright reconnect check
through the current dev Vite client is recorded in the parent [R1 evidence](candle-aggregation-r1.md).
These checks establish deployment and bounded readiness only; they do not
close the remaining R1 venue, coverage, server-restart or performance gates.

## Verified implementation increment — 2026-12-09

Daily VWAP now works on certified TRev charts. v5/v6 transport accepts
`detail=session-vwap`, and the server derives session VWAP from the certified
origin's own candles/segments so endpoints keep the chart's execution-key
candle identity. Backend `25ed532` is deployed to both staging footprint
workers. Direct v6 probes returned HTTP 200 VWAP frames for Binance perpetual
(274 candles, 12,619 trades) and Spot (500 candles, 6,000 trades), and the
ARM64 genuine browser gate `tests/browser/staging-certified-vwap.spec.ts`
passed with 500 VWAP bars/points on `TR 12–8` and no page errors. The capture's
source status was `stale` while building; this resolves the prior
`Aggregation execution coverage is incomplete` refusal but does not establish
live catch-up, complete history, independent VWAP moment reconciliation,
server-restart durability or performance. VWAP history outside the active
retained origin, cross-venue execution aggregation, cold first-use,
reload/restart durability and the measurement matrix remain open.

## Verified implementation increment — 2026-12-09 (Open Interest)

Open Interest now accepts TRev event candles. Each candle is sampled at its real
`aggregationCloseMs` using the existing observed-level projection, and the pane
draws, autoscales and reads out on the same event ordinal axis as the primary
series. Same-timestamp candles keep independent identities and axis coordinates.
Its `chart-candles-v1` numeric outputs stay explicitly unavailable on event
candles because that contract requires unique native candle-open times; script
composition from this indicator keeps saved settings but remains unavailable.

Focused deterministic suites passed 228 cases across 28 aggregation and
open-interest files, including new event-axis projection and controller cases;
`pnpm typecheck` and `pnpm build` pass with the incumbent warnings. The explicit
browser fixture `tests/browser/open-interest-trev.spec.ts` passed against a
`VITE_DIAGNOSTICS=1` preview with 60 same-timestamp event candles: frame points
and pane anchor matched the chart ordinals, sampling was complete, no
`chart-candles-v1` output was available and there were no page errors. This is
deterministic fixture evidence on an x64 host, not genuine venue acceptance or a
performance result. See the
[deterministic receipt](../artifacts/candle-aggregation-r1/open-interest-trev-deterministic-2026-12-09.json).
The remaining TRev adapters and all genuine-source, lifecycle, release and
performance gates stay open.

## Verified implementation increment — 2026-12-09 (Multi-Venue CVD)

Multi-Venue CVD now accepts TRev event candles. Each included source is sampled
at the ring candle's real `aggregationCloseMs`, totals and named groups keep the
existing exact/unit rules, and the pane draws, autoscales, end-labels and
interpolates hover values on the event ordinal axis while keeping observed UTC
times for tooltips. Minute-bucketed samples inside shorter candles remain
explicitly partial. `chart-candles-v1` outputs and script composition stay
unavailable on event candles; time charts are unchanged.

Focused deterministic suites passed 383 cases across 43 aggregation/CVD/open
interest files, including new event-axis model and controller cases. The full
suite reports only the two pre-existing failures verified on parent `3fb1e3e2`;
typecheck and `pnpm build` pass. Six browser fixture specs (Open Interest and
CVD TRev, Market Conditions TRev, Open Interest SMA, order-flow and composition)
passed twice each against a `VITE_DIAGNOSTICS=1` preview, with two CVD-spec
failures still reproducing on the parent commit. See the
[deterministic receipt](../artifacts/candle-aggregation-r1/cvd-trev-deterministic-2026-12-09.json).
The remaining TRev adapters and all genuine-source, lifecycle, release and
performance gates stay open.

## Verified implementation increment — 2026-12-09 (Net Longs & Shorts)

Net Longs & Shorts now accepts TRev event candles. Retained source intervals are
attributed by their real attribution time to the event candle whose close covers
that time; newer intervals belong to the forming candle. Buckets use the unique
renderer axis while actual open/close times remain available for tooltips and
hover labels. Time buckets, legacy migration, exact-decimal aggregation, quote
projection and unavailable intervals are unchanged; event outputs and script
composition stay unavailable.

Focused deterministic suites passed 58 net-positioning/aggregation cases,
including event ownership, shared-close axes and forming-candle cases; the full
suite reports only the two failures verified on parent `3fb1e3e2`; typecheck and
`pnpm build` pass. The explicit browser fixture
`tests/browser/net-positioning-trev.spec.ts` passed with two attributed event
candles, axis-aligned keys, four painted side segments and no page errors. The
recorder-only browser specs still require staging data and are not satisfied
here. See the
[deterministic receipt](../artifacts/candle-aggregation-r1/net-positioning-trev-deterministic-2026-12-09.json).
The remaining TRev adapters and all genuine-source, lifecycle, release and
performance gates stay open.
