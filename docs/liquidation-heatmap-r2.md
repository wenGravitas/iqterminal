# Liquidation Heatmap R2 candidate integration

Status: research candidate on `feature/liquidation-heatmap-r2`, **not a release**.
Estimated OI is now an explicit model selection, routed independently to the
prepared OI API. Conservative remains the saved-workspace-compatible default.
The candidate is not enabled in the incumbent staging client.

The frontend now distinguishes `estimated-oi-v1:<configuration hash>` inventory
from conservative full-inventory scenarios. OI leverage layers are disjoint and
sum; conservative scenarios continue to average. Filtering 75x is supported
without changing old saved leverage defaults. Heatmap values, current profile
rows and hover totals use the same accounting. Hover shows per-leverage BTC and
USDT at the liquidation threshold, and explicitly labels historical reconstruction.

The [backend research report](https://github.com/wenGravitas/iqterminal-server/blob/feature/liquidation-heatmap-r2/docs/liquidation-heatmap-r2.md)
contains causes, source audits, algorithms, warm-up sensitivity, event diagnostics,
storage measurements and every unmet release gate. In particular, approximately 29 verified
input days do not provide 30 displayed days plus warm-up, and both the initial and separate December 1
event diagnostics underperform their uniform baselines. There is no predictive-edge
or production-acceptance claim.

Initial fixture groundwork on the Pi: 66 focused frontend/R1 tests, typecheck, production build,
and three targeted browser tests pass. The browser tests are explicit fixtures,
using a separate compiled diagnostic build and owned preview on port 4199. They
verify old lifecycle/hover behaviour and new OI totals/labels; the preview exits
with the test runner. No existing local client is restarted.

```sh
pnpm exec vitest run tests/oi-inventory.test.ts tests/heatmap-*.test.ts tests/liquidation-map.test.ts tests/liquidation-heatmap-service.test.ts --maxWorkers=1
VITE_DIAGNOSTICS=1 pnpm build --outDir /tmp/iq-oi-r2-ui
pnpm exec playwright test --config playwright.oi-model.config.ts --grep 'persists settings|explicit fixture map hover|explicit OI fixture'
```

![Explicit fixture tooltip; not real-history visual acceptance](../artifacts/liquidation-heatmap-r2/fixture-tooltip.png)

## Integrated behaviour

The dedicated feed worker owns separate OI and incumbent service caches. OI
requires the exact Binance BTCUSDT USD-M instrument and never substitutes other
venues. Switching models disposes the old subscription and clears its data.
The model selector visibly applies OI defaults before Apply; subsequent display
choices are preserved. Unsupported source controls are locked and explained.

Current profiles use leverage-stacked bars, optional cumulative curves and a
visible-price-range POC. The POC and totals use the selected BTC or threshold
quote-notional units. Projection extends fresh current inventory six chart bars
by default, with lower opacity. Stale inventory is not projected. Historical
crosshair profiles remain available from prepared tiles. No projection is saved
as history. Model-affecting parameters currently use the single shared default;
arbitrary margin, weight, direction, closure and age controls remain unfinished.

## Real staging browser evidence

A separate production diagnostic build and owned preview on port 4196 use an
isolated OI backend on staging port 18896. The incumbent client is untouched.

The initial 12-hour harness run used stale chart indices while native candles
were still loading. Its extra navigation request targeted a different date;
it is not a valid cached-navigation measurement. The harness now loads genuine
native price history before fixing the viewport. The corrected run records:

| Headless Pi, genuine staging data | Result |
|---|---:|
| Complete 12-hour cold history | 1,654 ms |
| Cached 12-hour workspace reopening | 387 ms |
| Complete 24-hour cold history | 5,322 ms — fails under-3-second target |
| Cached 24-hour workspace reopening | 228 ms |
| Cached navigation historical requests | 0 |
| Display-change historical requests | 0 |
| Visible native price candles | 144 |

Evidence: `artifacts/liquidation-heatmap-r2/r2-real-12h-aligned.json` and
`r2-real-24h-covered.json`. The 24-hour run includes 288 native candles and
passes coverage and zero redundant request assertions.
These are headless software-rendered measurements, not native foreground frame
acceptance. The screenshot shows anchored bands and crossing termination; it
is not a reference comparison or proof of predictive usefulness.

![Genuine reconstructed 12-hour history](../artifacts/liquidation-heatmap-r2/r2-real-12h-aligned.png)

A separate warmed current-window follower passes the genuine public REST/browser
check: the profile advances with fresh source time and all six leverage layers.
Its deliberately short admitted history remains visibly partial. See
`real-live-profile.json` and `real-live-profile.png`; this is live continuity
evidence, not full-history or foreground performance qualification.

Still pending: bounded model variants/full settings, integrated full-history live acceptance,
complete 7-day reconstruction, 30 displayed days plus sufficient warm-up,
matched-range reference comparisons and foreground Pi performance qualification.
The initial reference browser connection was unavailable; a later isolated local
browser successfully accessed the public indicator (see below). The first 24-hour run began before the admitted history boundary and
correctly failed the coverage assertion. A subsequent fully covered run passes
correctness but misses the cold-load performance target. Two intervening setup
attempts failed because the owned SSH tunnel exited; restoring that tunnel
resolved the 502 without changing the candidate API.

No development/main merge or production deployment is performed. Rollback is to
continue using the incumbent client and stop only the isolated R2 containers and
owned preview/tunnel. Retain source and derived evidence.

Final integration checks: 72 focused R1/OI/profile/service tests pass; frontend
typecheck and production build pass. The fixture settings test verifies the
actual displayed draft is saved, including an unchecked projection setting,
locked unsupported sources and hidden inapplicable legacy lookback. Current
source delay is reported independently of retained history. The visible-range
leverage totals sit above the lower status area so the indicator legend cannot
cover them.

The longer live check found a genuine three-minute OI statistics publication delay.
The initial follower paused later marks and timed out; the corrected follower now
retains a causal base, continues genuine minute marks and reconciles delayed OI
without rewriting receipt-time history. The repeated real browser check requires
`oi-update-delayed` and verifies a later fresh mark timestamp. Current inventory
can therefore remain visible with an explicit OI-delay status; unreported openings
are not filled. Prepared profile ETags avoid repeated bodies/worker cloning while
still evaluating freshness. Follow-up service/profile/inventory tests: 15 pass.

The fixed-window conditional-profile rerun (`r2-real-24h-conditional.json`)
retains the same visible price/time bounds and passes coverage/cache checks, but
records 10,761 ms cold and 423 ms cached. The batch API reported 9.59 ms server
work while the browser's batch request took 9,669 ms, transferring 2,178,702 bytes.
A profile response was followed by a zero-body 304. Later materialization filled
the remainder of boundary tiles outside the fixed viewport, increasing acquired
bytes versus the earlier run; these are not identical transport workloads.
Neither run meets the cold target. Conditional delivery is a verified bandwidth
saving, not evidence that the cold gate has been fixed.


## Public reference observation

The local isolated browser reached [DMCharts](https://dmcharts.com/chart/) without
a login. Binance BTCUSDT perpetual, five minutes, and Follow chart were selected.
The supplied defaults are visible in `reference-settings-general.png`. The
`reference-binance-5m-default.png` capture shows approximately November 27–December
2, persistent horizontal bands, crossing terminations, leverage-stacked current
profile, cumulative curves and POC. It is not a matched-range acceptance image.
The site's 1D shortcut changed the timeframe to one minute; restoring five minutes
expanded the visible range, so the capture is deliberately not labelled 24-hour.

Public UI changes, without reading or reproducing proprietary implementation:

| Change from supplied defaults | Observed effect |
|---|---|
| Equal leverage allocation | Displayed 5x/10x quantities become equal; higher-leverage contributions rise relative to the decreasing allocation. Total changes from about 2.38B to 2.00B. |
| Half long, half short | Higher-leverage surviving totals differ; displayed total about 2.33B. |
| Disable falling-OI reduction | Retained displayed total increases to about 3.34B. |
| Maintenance margin 0.8% | Higher-leverage survival/profile changes; settled displayed total about 2.27B. |
| Age 24 hours instead of zero | Historical heatmap is clipped to the latest day; current profile/total remains broadly unchanged. This observed setting does not establish cohort expiry. |

These are live UI observations with rounded labels, not controlled replay or an
independent check of the reference's inventory units/formula. Values were not used
to fit the candidate. Early captures immediately after numeric edits preceded
recalculation; settled observations are marked in `reference-observations.json`.
Separate screenshots retain each comparison. Exact proprietary allocation,
warm-up and data coverage remain unknown. The candidate's independent model
and explicit maximum-position-age semantics must not be inferred from the
reference's similarly named display control.

The seven-day shortcut retains five-minute resolution; its capture is
`reference-binance-5m-7d.png`. Manual zoom produced the recent approximately
one-day detail in `reference-binance-5m-recent.png`. The reference POC changes
from roughly 57,563 to 59,413 as the visible price range narrows. These captures
are close in instrument/timeframe but not an exact time/price-range match to the
fixed candidate captures, and are not a passing comparative acceptance test.
