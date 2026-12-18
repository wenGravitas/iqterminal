# G08 — Incremental chart work, partial qualification

The frontend can progress alongside G05. Commit 04d6c549 introduced tail updates for native Daily VWAP, reversible wick touches and explicit invalidation for managed fixed profiles. Retention changes and unsupported repairs can recompute. Event VWAP retains its separate UTC summaries. The browser test sets the displayed percentage and checks its persisted fractional value.

The follow-up on feature/g08-cvd reuses the closed event CVD prefix only on identified source deltas with stable axes, end times and settings. The binary search includes repeated equal ends and revisits developing candles. Host changes, snapshots and uncertain ranges fall back to full work. Managed profiles and map renderers share a 128 MiB cache allowance. Charges estimate 256 bytes plus 64 per profile row and reserve 16 MiB per map renderer. Refusal skips caching. These estimates exclude transient allocations, workers, browser-native paths and GPU memory.

## Local checks

With VITE_INCREMENTAL_CHARTS=1 and VITE_SHARED_DEMAND=1 and again with defaults, 89 focused Vitest files yielded 725 passes and one opt-in skip per run. Typecheck and Vite build passed with a chunk-size warning. Chromium passed 14 fixture checks covering formation, aggregation worker, both VWAP paths, profile, CVD, shared demand and maps. Three intercepted map checks initially failed because the worker requires staging data mode. All three passed on local Vite with VITE_DATA_MODE=staging and VITE_LIQUIDATION_HEATMAP_TILES=0. No production source was substituted.

## Open gates

The ledger covers two retained caches only. Large profile misses are synchronous. Structural and host-close changes can still rebuild. Broader revision propagation, allocation, foreground 1/4/8-panel navigation, request counts and presented-frame percentiles remain unqualified. Pi measurements are optional per user direction. Disable VITE_INCREMENTAL_CHARTS at build time for legacy calculation paths.

## Private deployment on 15 December 2026

[Release receipt](g08-private-release.json) records frontend 3a615e17 and backend fb2f8cec. The prior 04d6c549 web slot remains the rollback target. The immutable web bundle passed checksum checks before and after installation. HTTPS release, collector and general health probes passed. The general history health route goes to the current service (8a13e9da). The aggregation gateway on 18780 independently reported fb2f8cec. Its aggregation capabilities matched the new web slot byte for byte. Gateway and materializer identities, mounts and flags matched the G04 manifest. Both collectors and SQL admission kept their container identities and start times. No persistent producer was enabled.

## 18 December 2026 · G08a workspace diagnostics and first G08b change

**Status** · Five workspace configurations measured. First footprint request reduction deployed to private staging. G08 remains open. See [measurements](g08a-workspaces.json), [recorder and timing definitions](../../../scripts/g08/README.md) and [current order](../07-implementation-roadmap.md).

Frontend checkout `7e4dce79` and server `b4cee20c` had documentation-only differences from the initial private release `74e3ebc63df50d556e624ed10a4b1ca802b2e6d5-a64d0d541b6e0dd463d02117acc0cfa4c0b58815-diag` on 4185. New private HTTPS 8443 release `a5a51b28ab774451ff169931ffb1b718d23a466d-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` on 4180. No backend code, financial model, liquidation map, retention or collector changes. To roll back, reselect the initial release with the existing staging deployment procedure.

### Before the change

Live Binance BTCUSDT perpetual, one run per case. Headless Chromium 149 on the i5-13500 staging host and foreground Chromium 156 on Pi 5 workspace 9, 1800 × 900. The first foreground attempt closed during navigation and was excluded. The owned window and focus were checked at milestones. The repeat heavy run reported SwiftShader at DPR 1. X280 was offline. The staging host lacked a desktop session.

| Layout | Headless open ms | Pi open ms | Pi reload ms | Pi longest opening task ms | Pi 5m → 1h ms | Pi return 5m ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Light | 269 | 7,103 | 2,340 | 641 | 1,970 | 1,055 |
| Typical | 739 | 13,582 | 3,559 | 1,092 | 1,915 | 1,537 |
| Heavy | 448 | 10,929 | 3,285 | 622 | pending at 12,111 | 329 |
| Four | 414 | 10,140 | 3,388 | 905 | 157 | 821 |
| Eight | 623 | 10,245 | 8,758 | 1,207 | 323 | 344 |

These are navigation-to-chart-state observations. Light has Volume and Daily VWAP. Typical has Daily VWAP, CVD, OI, net positioning and reported liquidations. Heavy measures footprint and estimated map, then adds a fixed range volume profile. Multi-panel layouts share four intervals. Normal opening checks current native epoch and ready viewport. Heavy checks initial footprint view and complete map tiles with cells. The first five-minute view generally had 1,000 native candles. Heavy uses a separate visible footprint count. The first visible chart can precede populated panes. In the typical Pi case sampled liquidation bars first painted at 15,145 ms. In the four-panel Pi case OI still had zero segments at the settling check. Keep these cases unqualified.

Fresh browser profiles were used after preparing the studies in a separate context. Shared caches and live market conditions could vary. Pan/zoom uses 40 mouse movement steps and four wheel events, so slower clients generate a longer gesture. Earlier navigation and add/remove include fixed observation waits. RAF gaps, long tasks and JS heap samples are diagnostic. No presentation percentile, 60 fps, total memory plateau, sustained load or desktop acceptance claim follows. Do not compare the two hardware columns as a controlled CPU experiment.

### Ranked findings and decisions

1. **Startup delivery and main-thread work.** In two separate heavy Pi observations the 586 kB main script started at 2,556 and 7,195 ms and took 2,343 and 4,735 ms to fetch. Opening long tasks reached 1,207 ms across the foreground matrix. Instrument the document, bootstrap, worker and first frame separately. In a local fixture experiment with 180 ms held per asset, hinting main alone advanced its request but the median of three chart-ready samples went from 686 to 700 ms. Hinting the dependency set in a second experiment gave 643 to 618 ms. No preload change shipped.
2. **Hourly footprint restore.** The 5m → 1h switch after navigating and returning left two footprint bars and the initial view pending despite a completed map. Both paired headless runs retained the same 4,382,000 ms range. Inspect the achievable logical range and restore tolerance before any proposed changes. Preserve the protected map and avoid silently widening the saved range.
3. **Request contention and repeated reads.** Pi observed a CVD 503 during the typical gesture, OI 503 on four-panel open and positioning 503 on eight-panel reload. A separate headless eight-panel open confirmed a positioning query-capacity rejection with Retry-After 1. Other 503 causes are unverified. Trace bootstrap and viewport demand together before adjusting admission. No server limits were raised.
4. **Switching and reuse.** The eight-panel return needed no additional native HTTP read. Light requested fresh snapshots on both switches. Distinguish shared live ownership from presentation-cache hits and required revalidation. G08c should measure time to first useful cached rows and validated completion separately.

### Footprint change and checks

In `src/feed/staging-service.ts` only a superseded overlapping viewport with unchanged analysis semantics inherits the validation deadline. Independent consumers, jumps, settings changes and manual retries remain independent. In `src/feed/prepared-footprints.ts` cached results still publish immediately as unvalidated. New network validations in a burst start at most once per 125 ms per moving view. A replacement inherits the fixed deadline, avoiding an indefinitely extended delay. Cancellation prevents obsolete validation. The first implementation delayed an analysis-setting change. The existing warmup test detected it and the scope was narrowed before release.

The same heavy gesture made 13 batch requests on private staging before and 7 after in headless Chromium. Three final local candidate probes made 7, 7 and 8. The Pi made 13 before and 13 after. Its slower gestures did not benefit by this measure. No general latency improvement is established. Post-deployment heavy and typical probes reported no page or HTTP errors. The hourly restore remained pending. Typical headless showed CVD, OI, net positioning and liquidation signals by 918 ms in the post-release sample.

- Typecheck and build passed. 202 focused Vitest cases and five Node workspace tests passed. New coverage in `tests/prepared-footprints.test.ts` and `tests/staging-service.test.ts` includes cached preview, cancellation, correction to empty, immediate retry, sharing, jumps and first/final validation in a rapid series.
- Browser controls used the same checkout built with the two runtime edits temporarily reversed. The same five of seven footprint presentation cases failed on both builds, including obsolete control labels. The same three selected footprint history lifecycle cases and worker totals case failed on both staging builds (restored range, early handoff and worker timeout). Shorter control timeouts were used for presentation selectors. No acceptance claimed for these suites.
- Liquidation map browser cases passed 6/9 in ordinary diagnostics and 7/9 in staging diagnostics on both revisions. The same cases failed in each matched pair. The ordinary build failed fixture status and pagination checks. Staging failed the compact hover and custom-time fixture checks. All nine cases passed in at least one mode. The protected map source is unchanged. No map default, fixture expectation or financial assertion was relaxed.
- Outstanding work includes fixed-source replay, actual presented-frame and allocation evidence, repeated load and disposal, held-open histories, remaining chart families, browser fixture repair, current desktop measurements and G07 financial and coverage gates.

## 18 December 2026 — G08b footprint interval restore and revision checks

Frontend base `4753a147`. Both code revisions reached dev and main. No server checkout changes, collector restarts, checkpoint rewrites, history deletion or protected liquidation map edits.

- `4531d373727c619b609d826feeb882914d9693da` changed `src/chart/openalgo.ts` and `src/panel.ts`. On an 1800 × 900 headless Chromium chart the 1,636 px plot at 320 px/bar spans 18,405 seconds at 1h. A saved 4,382-second view cannot be restored exactly. Before the fix a fixed window ending at 1797595200000 ms stayed pending with three footprint bars after four seconds. The candidate had seven at the same bounds, spacing and saved window. Both maps reported complete. Live cell counts varied.
- The exact restore contract remains strict. A time footprint at maximum zoom can settle with extra history on the left when the right anchor matches. It reissues visible demand once and preserves the saved window while clamped. No zoom limit, candle geometry or coverage rule changed. A subsequent pan or zoom away can save normally.
- `tests/footprint-view-anchor.test.ts` and `tests/browser/footprint-history-lifecycle.spec.ts` cover clamp detection, spacing roundoff, rejected mismatches and a deterministic 5m → 1h → 5m round trip. Typecheck/build, 268 focused Vitest cases, five workspace tests, one staging browser regression and nine map browser cases passed (six ordinary, three staging diagnostics). Earlier unrelated suite failures remain open.
- `scripts/g08/run.mjs` and its README now require the heavy BTCUSDT chart to include every visible closed bar start, at least one, alongside initial view and populated complete map tiles. A one-bar intermediate render previously passed in 67 ms. The revised check reports revision errors separately. It measures data availability, without certifying presentation or correction coverage.
- The first staging deployment on port 4181 switched in 365 ms, down from a prior 12 s timeout. The revised probe found a separate application error despite HTTP 200. Gateway 18911 (`8a13e9d`) rejects the v3 perpetual checkpoint. Gateway 18780 (`8aad3373ab5303602ae3decb3dc919ad20a2a67d`) supports v3. A read-only decode of the current checkpoint validated 24 jobs including parked-current checks.
- `8b8fc0cdd9e6c1cf6407b589f5a4c2fd5dc40c36` routes only v2 footprints and footprints-batch through 18780. Current, stream, v1, native, map and general history routes retain their targets. Changes cover `scripts/staging-proxy-routes.json`, `scripts/staging-static-server.mjs`, its test, `vite.config.ts` and `docs/production-staging-release.md`. Build and 18 static server and proxy tests passed. Local proxy logs include socket hang-ups during navigation, which can also occur on client cancellation. No browser HTTP failure was recorded in the local heavy run.

### Private staging receipt

HTTPS 8443 served `8b8fc0cdd9e6c1cf6407b589f5a4c2fd5dc40c36-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` on 4185. The backend SHA identifies the paired repository revision, not a gateway redeployment. The previous frontend on 4181 restores the old routes, including the v3 incompatibility.

- Compared one closed bar ending at 1797595200000 ms, row price 25, for each BTCUSDT spot and perpetual combination on 5m and 1h. Sorted JSON tiles matched between both gateways and the final HTTPS response for all four. The new route returned ready for all four and retained the unresolved source discontinuity on perpetual 1h. Moving watermarks can differ between serial reads. This is sample parity only.
- `node scripts/g08/run.mjs heavy full` on staging-host Chromium 149, 1800 × 900, recorded open 458 ms, hourly switch 293 ms (4/4 visible closed starts), return to 5m 102 ms (13/13), reload 220 ms. No phase timed out or reported a browser error or journal failure. A separate live round trip showed validated viewport history and retained the hourly earlier-correction warning. The original 4,382-second span returned on 5m.
- G08 remains partial. One headless run is not a latency distribution. Historical source discontinuities, broader financial validation, held-open and multi-panel capacity, cancellation attribution and presented-frame evidence remain open. No Pi retest in this pass.
