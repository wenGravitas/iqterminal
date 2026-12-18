# Footprint Imbalances R1 and R2

**Backlog · 18 December 2026 · no implementation started.** Resume the [G08 optimisation work](../production-charting-review-r1/results/08-incremental-frontend-work.md) first. Revisit this plan after establishing a repeatable workspace and history baseline and checking [G10 source capabilities](../production-charting-review-r1/goals/10-venue-and-event-capability-gates.md). Include both releases in [G11 qualification](../production-charting-review-r1/goals/11-platform-and-load-acceptance.md).

R1 makes diagonal imbalances and maximal stacks legible and consistent across footprint modes. R2 follows those stacks through later executions and confirmed closes. These describe past aggressive execution. They do not establish absorption, trapped traders, resting liquidity or a future reversal.

## Instructions when scheduled

Read [AGENTS.md](../../AGENTS.md), [HANDOVER.md](../../HANDOVER.md), [footprints](../footprints.md), [unified settings](../unified-chart-settings.md) and [settings UX](../chart-settings-r6.md). Recheck the checkout, current dev, remote alignment and applicable instructions. Start a fresh dedicated feature branch from then-current dev. Preserve unrelated work. The implementing model owns the work through audit, implementation, tests, screenshots and documentation. Commit passing milestones and push the feature branch only. Do not merge or deploy without a separate explicit request.

Protect the [original Liquidation Map](../liquidation-heatmap-baseline.md) and [all scaling modes](../liquidation-heatmap-scaling.md), including indirect effects through shared settings, chart rendering or data. No changes to their inputs, defaults, calculations, behaviour, tags or display. Stop for specific authorization if equivalence is uncertain.

Use existing footprint data. No extra exchange connections, subscriptions, endpoints, history reads for imbalance settings, server storage or services. Exclude EdgeBuilder, AI, research infrastructure, trading signals, automation, auction and exhaustion indicators, new alerts and unrelated refactoring.

## Phase 0 · establish the control

Planning snapshot at frontend `2dbedc76fb175d47964e6aa6e264c5429e574a20`. Verify these observations against the actual implementation base.

| Area | Trace and verify |
| --- | --- |
| Data | Follow `src/feed/{footprint,protocol,footprint-service,native-footprint-service,prepared-footprints,execution-footprints}.ts` through aggregation, coverage, revisions, historical replacement and live updates. Record which paths prove a classified zero, actual close and continuity. |
| Settings | Inspect `src/settings/footprint-schema.ts`, `src/indicators/model.ts` and `src/panel.ts`. Diagonals default on, stacks off, ratio 3 with choices 2/3/4, minimum 0.01 BTC. The panel couples stacks to diagonals and passes 2 or 0. Bid × Ask profile prioritises dominant text. |
| Chart | Trace `src/chart/{openalgo,terminal-footprint}.ts`, `src/footprint-cell-tooltip.ts`, `patches/openalgo-charts@2.6.0.patch` and the installed profile module. The display slice is viewport-dependent. USDT currently converts the threshold using a latest price. |
| Dependency | OpenAlgo's stack option is a minimum run length. Its diagonal direction and same-side maximal runs are useful references. It accepts a positive numerator against zero, sorts rows and repeats diagonal work for stacks during drawing. Confirm actual patched behaviour with fixtures. |

Capture starting screenshots, settings round trips, request/subscription counts, visible and retained data sizes, time and event candle results, CPU and allocation profiles. Record exact application and dependency versions, machine, browser, viewport, DPR, scenario, cache state and fixture seed. Use explicit fixtures only. Continue into R1.

## R1a · one authoritative calculation

Use a Jacktar-owned DOM-free module over canonical classified base quantities before currency projection. Feed one immutable result to the renderer, tooltip and R2. Reuse correct existing logic. If necessary add a narrowly scoped precomputed-input hook via the supported dependency patch. Avoid a second calculation in the draw path. Preserve unrelated consumers.

For bucket lower bound P and configured row increment S, use canonical integer bucket IDs on the existing grid. Buckets are half-open [P, P + S). Work from unrounded executions at source precision. For ratio R, 300% means R = 3.

| Direction | Dominant D | Opposing O |
| --- | --- | --- |
| Buy | Ask at P | Bid at P − S |
| Sell | Bid at P | Ask at P + S |

- Require both adjacent rows and classified sides, D > 0, D ≥ minimum and D ≥ R × O. Compare at full precision including equality. Never step across a hole. Missing neighbours at extremes, unavailable classification and capacity loss do not supply zeroes.
- For O = 0 require an observed zero and the explicit include policy. Reject zero versus zero. Display “No opposing volume” for an included zero denominator. Do not store an invented finite percentage. Base and notional display must classify identical rows.
- A developing bar may have provisional results. Confirm only a closed candle with sufficient final execution evidence. Mark incomplete or gapped inputs explicitly. Reconcile late data and retract superseded results. Never infer completeness from a timestamp alone.
- Scan both directions independently in price order. A gap or non-qualifying bucket ends a run. Emit one maximal stack per qualifying run of at least N buckets. Five consecutive levels at N = 3 yield one five-level stack. Allow multiple and opposing stacks per candle.
- Store direction, origin identity, lowest and highest bucket, full boundaries [L, U), count, summed D and O, maximum diagonal ratio with explicit zero status, aggregate ratio ΣD / ΣO when defined, and confirmation state. Sum each constituent comparison once. Do not average percentages.
- Scope `footprintIdentity()` and `footprintPosition()` to the source, instrument and aggregation domain. Use actual UTC attribution separately. Equal-time TRev candles remain distinct and ordered. Include direction and run boundaries in stack identity. Reconcile provisional splits and merges without duplicates.

## R1b · presentation, settings and migration

Use the existing native Footprint settings, presets, templates and workspace persistence. Follow the [terminal reference](../reference/terminal.png), shared colour pickers, percentage opacity sliders, line controls, conditional visibility and compact Dark and Ivory styling. No DOM nodes per cell.

| Group | Controls and defaults for new charts |
| --- | --- |
| Imbalances | Enabled. Ratio 200%, **300%**, 400%, 500%, 1000% or validated custom percentage. Minimum dominant volume 0.01 BTC for BTC. Show actual base-unit labels and document defaults for other instruments. Ignore zero by default. High-contrast text by default, also bold, coloured bold, outline or subtle fill. Separate buy/sell colours, suggested Dark #54FFAC and #FF6579. Verify Ivory contrast. |
| Stacked imbalances | Enabled, **3** consecutive levels, range 2–10. Thin outer bracket by default, alternatives cell outline, subtle fill or bracket with text. Width, separate directional colours and optional count such as 4×, off by default. |
| Extended zones | Off. See R2a for extension, visibility and age controls. |
| Failed stacks | Off. See R2b for windows, filters and markers. |

Version settings. Distinguish genuinely new charts from legacy layouts, partial records and templates. Preserve saved effective visibility, thresholds, colours and ratio. Legacy enabled stacks retain two levels and legacy positive-versus-zero behaviour. A previously gated-off stack must stay hidden. Preserve valid custom values on repeated save/load. Document intentional corrections to currency-dependent classification. Test reset, preview, cancel, apply and reload.

Make individual and stacked highlighting independent in all four combinations. Colour only the qualifying side in Bid × Ask ladder and profile. Place buy brackets outside asks and sell brackets outside bids across the complete run. Preserve profile intensity, POC, value area, exceptional volume and candle spacing. Avoid collisions. Suppress unreadable text at low zoom and retain compact markers where possible. In one-sided modes show direction only where unambiguous.

Extend the existing delayed cell tooltip without changing pointer handling. Show direction, compared price, actual dominant and opposing volumes with units, 100 × D / O as a percentage when defined, stack count, full range, summed dominant volume and confirmation state. Retain existing fields and instrument formatting. Identify base quantities clearly when the ladder shows quote amounts.

## R2a · extended zones

A confirmed stack creates one independent zone with its full [L, U) interval. Never merge overlaps. Keep lifecycle records separate from drawing limits and failure eligibility. Render restrained green/red fills around 8% opacity behind text and primary price information, thin configurable boundaries and no permanent labels.

- Offer Off, first retest, full traversal, close invalidation and age-only extension. Default age cap 200 subsequent candles and visible active limit 30. Validate bounded ranges, cap completed drawings separately, and document deterministic selection when crowded. Provide buy/sell toggles, untouched-only and tested visibility, historical completed visibility and completed opacity.
- Start observation with the next candle. Record origin, first and last retest, distinct episode count, maximum penetration, traversal, invalidation, expiry, completion candle and reason. Track provisional, untouched, tested, fully traversed, invalidated, expired and uncertain coverage. Keep events independently even if they coincide.
- Require evidence of trading inside the interval. Use genuine traded ranges for candidate intersections and observed rows to exclude gaps. Consecutive intersecting candles count once. Require an evidenced exit and re-entry for another episode. A missing interval proves neither. Do not reconstruct intrabar ordering from aggregated rows.
- Full traversal requires subsequent observed execution in **every constituent bucket**, accumulated across eligible candles. A jump across the interval cannot fill missing buckets. Track coverage compactly. Label penetration at the available price precision. Wicks may test or penetrate without invalidating.
- A closed candle invalidates a buy zone strictly below L or a sell zone strictly above U. Equality does not invalidate. Use authoritative OHLC for that candle domain. First retest, traversal and close-through are independent facts.
- End the drawn segment on the selected event or expiry candle, whichever occurs first. Process the final eligible candle before expiring. Historical completed segments end there. Unknown prior or intervening coverage cannot justify an untouched label. Do not fabricate origins beyond retained history.

## R2b · failed stacks

Keep detection independent of zone extension and all visibility switches. Preserve original buy/sell colours. Default to a small amber failure marker. Offer configurable colour, marker, optional dashed bracket, optional label and failed-only filtering.

| Case | Buy | Sell |
| --- | --- | --- |
| Same candle | Final stack and origin close < L | Final stack and origin close > U |
| Optional same-candle wick filter | Entire stack in upper wick | Entire stack in lower wick |
| Subsequent | First eligible confirmed close < L | First eligible confirmed close > U |

Test the full wick interval against actual OHLC and document boundary equality. Use the final footprint state. Provide independent same-candle and subsequent switches. When enabled default to same candle plus the next three candles. Support same only, 1, 3, 5, 10 or any subsequent candle through configured age. Count actual aggregation candles. Retest termination and hidden zones never shorten detection. Record the actual failure candle and reveal a confirmed marker only from that close onward. Preserve provenance when viewing earlier history. Do not infer the order of intrabar trades.

**Optional backlog enhancements.** A minimum absolute diagonal difference D − O could default to zero. A disabled-by-default mitigation view could shade observed traded buckets separately from untouched ones. Keep both outside core acceptance unless scheduled.

## Performance and recovery contract

- Cache by source domain, stable candle ID, data revision, grid and calculation settings. Verify ordering upstream or build a bounded adjacency index. Target O(populated rows) per dirty candle. No per-frame sort, full-prefix signature or financial recomputation on unchanged draws.
- Use eligible retained history independently of the visible rendering slice. Zoom, resize, pan, currency and style previews must preserve existing classifications, stack boundaries and lifecycle facts on unchanged data and grid. Clip only drawing. Rebuild from newly available history when warranted.
- Process new candles incrementally with bounded active state and expiry. On correction, prepend, replacement, reconnect or domain change, invalidate affected results and replay dependent history from a valid checkpoint or bounded snapshot. Avoid pairwise history scans. Reject stale generations and release old resources on detach.
- Preserve the shared worker, demand coordination, resident budget and dirty-visible-chart scheduler. Coalesce previews. Track rows visited, candles recalculated, cache hits/misses, active zones, replay length, retained bytes, task durations, requests and subscriptions. No new history traffic or restarts for local calculation or display changes.
- Repeat the control with dense retained history, developing updates, rapid pan/zoom and repeated close/reopen. Verify zero unchanged candle recalculations, a bounded dirty candle for ordinary updates, and stable subscriptions and retained state. Report before/after distributions and regressions. Use at least 100 independent observations for p95. Separate dispatch, RAF and presented-frame timing. Report Pi 5 results only from that device.

## Acceptance and handoff

Commit each passing milestone separately. Compare incremental output against full replay after every transition. Keep a reproducible evidence record with fixture inputs and actual source limitations.

- **R1 unit tests** cover both directions, exact thresholds, minimum, genuine zero, missing and non-adjacent rows, incomplete inputs, interruptions, 2/3/5-level and opposing or multiple stacks, maximal runs, unit invariance, equal-time TRev identity and saved settings migration.
- **R2 unit tests** cover both failure directions, wick-only conditions, window boundaries and expiry, re-entry and continuous tests, gaps, full traversal, wick versus close, simultaneous events, hidden zones, retest termination followed by failure, historical corrections, reconnects and live/history equivalence. Step through each prefix to detect lookahead.
- **Chromium** covers all four display combinations, ladder/profile and directional fallback, delayed hover values, zone termination, failure timing, templates and reload, Dark and Ivory at desktop and smaller sizes, dense and zoomed-out views. Exercise time and TRev, native and supported aggregated sources, BTC and USDT, historical and developing inputs. Verify network and subscription counters.
- Run focused Vitest and Playwright suites, typecheck and production build. Extend existing footprint presentation, tooltip, execution aggregation and history lifecycle tests. Check protected map parity for shared paths. Record unavailable or failing cases explicitly.
- Deliver six labelled screenshots showing diagonals, stacked brackets, untouched zones, retested and terminated zones, same-candle failures and subsequent failures. Update [footprints](../footprints.md) with definitions, examples, defaults, migration, coverage limits and measured costs.
- Report audit findings, files, tests, measurements, screenshots, limitations, branch and commit. Keep core work open until implemented and tested. No merge or deployment.
