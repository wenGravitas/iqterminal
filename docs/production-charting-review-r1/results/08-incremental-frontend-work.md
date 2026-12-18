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
