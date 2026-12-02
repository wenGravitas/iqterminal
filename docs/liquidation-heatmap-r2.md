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

Still pending: bounded model variants/full settings, gap-free historical/live transition,
30 displayed days plus sufficient warm-up and matched-range reference comparisons.
Seven-day reconstruction and native foreground measurements are now complete;
the measured performance gates fail as detailed below.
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

Selecting the reference's seven-day range also changed its displayed total from
about 2.38B to 2.82B during the live session. The capture proves the displayed
change, but does not isolate history loading, warm-up or arriving source data.
The candidate must therefore retain its own canonical checkpoint identity across
navigation; this observation is not justification for recalculating inventory
from whichever candles happen to be loaded in the chart.


## Seven-day reconstruction and native Pi results

The isolated producer completed 8,442 canonical five-minute bars and exited zero.
Displayed history covers November 25 07:30 through December 2 07:30 UTC, following
approximately 22 days of warm-up. This is a complete seven-day admitted timeline,
not complete knowledge of positions: the final four minutes carry `missing-oi`.
The 11,552-row current profile reconciles to the checkpoint within 1e-10 relative
error: 43,878.85310855939 BTC model inventory, valued at $2,704,972,004.72 at its
anchored liquidation thresholds. About 36.21% of surviving quantity was born
before the displayed week. These are estimated inventory values, not liquidation
executions or actual exchange position totals.

The final runs used the actual idle Pi, sandboxed foreground Chromium
156.0.8078.79 and Broadcom V3D 7.1.7.0 through ANGLE OpenGL ES. The guard verified
the owned foreground window and restored the prior desktop after each run.
HTTP caching was disabled; application tile caching remained active.

| Native Pi, fixed final dataset | 24 hours | Seven days |
|---|---:|---:|
| Complete cold render | 8,388 ms — fail <3s | 14,114 ms — fail <5s |
| Cached reopen after workspace ready | 394 ms — pass <500ms | 619 ms — fail <500ms |
| Whole workspace reopen | 1,347 ms | 2,365 ms |
| Acquisition | 8,018.5 ms | 13,334.4 ms |
| Native five-minute candles | 289 | 2,017 |
| Selected heatmap time resolution | 5 minutes | 15 minutes, stock-safe overview |
| Initial historical HTTP requests | 2 | 7 |
| Cached navigation / display-change requests | 0 / 0 | 0 / 0 |
| Paired bare-chart frame p50 / p95 | 16.7 / 33.9 ms | 16.7 / 33.4 ms |
| Heatmap frame p50 / p95 | 33.8 / 50.7 ms | 33.4 / 50.7 ms |

Frame statistics use only 20 samples each and do not certify sustained 60fps.
The warm-render measurements exclude workspace setup; the separate whole-workspace
numbers prevent interpreting them as click-to-ready latency. Display changes
made no historical requests, but the seven-day harness took 1,085 ms including
its fixed 200 ms wait, so immediate response is not qualified. Thirty days
cannot be measured honestly with the verified input window available.

Evidence: `r2-native-24h-cropped.json`, `r2-native-7d-cropped.json`, corresponding
`-environment.json` files, and `native-performance-summary.json` under the R2
artifact directory. The initial seven-day native run took 45,202 ms cold and
790 ms cached. Repeated 10-second batch timeouts retransferred data. Batch-only
requests now have a bounded 30-second deadline; ordinary tile/metadata deadlines
remain 10 seconds, and cancellation still drains requests. This fixes needless
retries, not the release target. Native network runs were not a controlled A/B
benchmark, so the observed improvement is not attributed solely to code changes.

Dense rendering now crops each cached raster to its price tile's visible vertical
band while preserving the shared 16 MiB budget. The final seven-day run retained
22 surfaces using 6.10 MB; small navigation reused all 22 without rebuilds. Exact
Float64 projection remains the source of hover values. Projection event sorting
uses guarded safe integer keys instead of repeatedly decoding packed timestamps.
The chart permits 0.5-pixel minimum spacing so 2,016 five-minute intervals fit;
normal initial spacing remains seven pixels. Acquisition still dominates cold
latency, and seven-day initial geometry remains a substantial main-thread cost.

![Native Pi seven-day history](../artifacts/liquidation-heatmap-r2/r2-native-7d-cropped.png)
![Native Pi 24-hour history](../artifacts/liquidation-heatmap-r2/r2-native-24h-cropped.png)

Post-change validation: 135 focused R1/OI/native-history/restore tests pass across
20 files. The latest production build passes. A separate six-test legacy browser
suite fails because it expects startup to restore saved historical ranges, whereas
`latestOnStartupLayout` now deliberately removes them. Repeating its first test
with the old three-pixel spacing injected into the same bundle reproduces the
failure. This is recorded as an unresolved legacy suite mismatch, not counted as
passing regression coverage. Genuine seven-day browser acceptance exercises the
explicit history restoration path and passes coverage/cache assertions.


## Full-history live operation and restart

The same seven-day dataset now follows genuine Binance minute marks and five-minute
OI. `full-history-live-profile.json` records profile revision 42373 → 42375 and
source time 09:47 → 09:48 UTC, with all six leverage layers and the same prepared
dataset. The first capture explicitly reports delayed OI; the second includes the
subsequent OI reconciliation. Quantity changes from 43,538.5513 to 43,477.6703 BTC.
The headless browser check passes in about 1.1 minutes. This verifies current
profile progress, not a fresh foreground performance qualification.

There is a material transition limitation: offline history ends at 07:30 UTC,
whereas reconstruction and live catch-up finished later. Delayed replay retains
actual receipt times and does not manufacture a real-time publication history.
The resulting approximately two-hour historical gap is visibly labelled partial;
it is not silently joined to the new live columns. Gap-free historical/live
acceptance remains unmet and requires an explicitly versioned retrospective
catch-up before live handoff. A passing current-profile check does not clear it.

![Full-history dataset with fresh profile and explicit handoff gap](../artifacts/liquidation-heatmap-r2/full-history-live-profile.png)

The isolated full-history follower was gracefully stopped and restarted. Its
dataset was unchanged, generation advanced 345 → 346, source head 42376 → 42377,
and source frontier advanced 09:49 → 09:50 UTC. Independent profile/checkpoint
reconciliation passed on both sides of the restart. Backend artifacts
`full-live-before-restart.json` and `full-live-after-restart.json` retain the
ledgers; deterministic continuous-replay tests establish accounting continuity.
The small probe follower is stopped. The full-history candidate remains isolated
on staging; no incumbent client or service is switched to it.


A six-minute read-only observation sampled 37 times, spanning nine committed
source heads. Source age was 23.4–83.1 seconds, with no sampled age above the
90-second freshness bound. The nine current-period publications took 0.85–9.85
seconds, including delayed OI reconciliation and a mature-history base fold.
The initial stale catch-up consolidation took 44.97 seconds. No follower errors
were logged. This short sampled window includes the deliberate restart and is
not an uninterrupted long-running qualification; brief unsampled gaps remain
possible. See backend `full-history-operation-summary.json` and its raw logs.

Maximum logged follower RSS was 551.9 MB under its 1 GiB cap. Maximum pre-collection
derived usage was 8.171 GB, below 8 GiB; the final logged usage was 5.628 GB.
The four incumbent health endpoints still responded, with an advancing collector,
zero retries, fresh OI and an unpaused disk guard. The separate R1 prepared
snapshot remained old. This does not establish zero effect on every workload.


Implementation commits are retained on `feature/liquidation-heatmap-r2`: frontend
`5fd71da` (OI model UI/profile), `2703b81` (reference evidence), `bed2830` (bounded
rendering/native evidence); backend `6504c06`, `fd25c82`, `035e0e9`, `9e6f08d`,
and `0c4163c` cover integration, delayed OI, bounded tails/recovery and reconciliation.
Later evidence-only commits retain the full-history live results. Development,
main and production were not promoted. The external prerequisite remains older
independently verified OI timestamp semantics; engineering and validation gaps
listed above remain separate work, not excuses to claim completion.
