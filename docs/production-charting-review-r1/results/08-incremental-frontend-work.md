# G08 — Incremental chart work, partial qualification

The frontend can progress alongside G05. Commit 04d6c549 introduced tail updates for native Daily VWAP, reversible wick touches and explicit invalidation for managed fixed profiles. Retention changes and unsupported repairs can recompute. Event VWAP retains its separate UTC summaries. The browser test sets the displayed percentage and checks its persisted fractional value.

The follow-up on feature/g08-cvd reuses the closed event CVD prefix only on identified source deltas with stable axes, end times and settings. The binary search includes repeated equal ends and revisits developing candles. Host changes, snapshots and uncertain ranges fall back to full work. Managed profiles and map renderers share a 128 MiB cache allowance. Charges estimate 256 bytes plus 64 per profile row and reserve 16 MiB per map renderer. Refusal skips caching. These estimates exclude transient allocations, workers, browser-native paths and GPU memory.

## Local checks

With VITE_INCREMENTAL_CHARTS=1 and VITE_SHARED_DEMAND=1 and again with defaults, 89 focused Vitest files yielded 725 passes and one opt-in skip per run. Typecheck and Vite build passed with a chunk-size warning. Chromium passed 14 fixture checks covering formation, aggregation worker, both VWAP paths, profile, CVD, shared demand and maps. Three intercepted map checks initially failed because the worker requires staging data mode. All three passed on local Vite with VITE_DATA_MODE=staging and VITE_LIQUIDATION_HEATMAP_TILES=0. No production source was substituted.

## Earlier open gates (superseded by G08g below)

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

## 18 December 2026 — G08c multi-chart indicator admission and recovery

Frontend baseline `110f67285f444f60cdf0551a503049bc313f72e2` (served code `8b8fc0cd` on 4185). Change `7b737a8a1c7b9a23d974f2f79fffb538a6ae7edc`. Server checkout `b4cee20ca521627d5ee17bd95a43a38e40a964b5` unchanged. No server admission, routing, collector, financial computation, map calculation or display changes. Headless Chromium on the staging host only.

### Observations and decision

- Both baseline layouts hit collector query capacity on reload. Four panels saw HTTP 503 for raw OI. Eight saw 503 for raw OI and net positioning. The separate traced eight-panel control also captured a CVD capacity refusal. All requested a one-second delay. Three OI requests started within 1 ms on reload, two were cancelled and the surviving request was rejected. The first sampled OI segments appeared at 10,237 ms. No visible positioning bars were recorded through ten seconds of live observation after reload readiness.
- `src/feed/staging-raw-open-interest.ts` collects subscription changes over 16 ms before dispatching the current venue union. Last release cancels pending and active reads. The ten-second refresh interval remains unchanged. This trades a small first-read delay for fewer cancelled reads. Native instrument subscriptions retain their separate path.
- `src/history/indicator-page.ts`, `src/feed/staging-net-positioning.ts`, `src/feed/cvd-service.ts` and the OI poller replay a deferred v1 GET once for HTTP 503 with explicit Retry-After of 1–5 whole seconds. The same window, cursor, subscriber lifetime, signal and original deadline govern recovery. Persistent failure returns to existing stale/error handling. No extra retry for missing, invalid or longer delays. The historical page policy stays separate.
- A local alternative shared the two native sockets with indicator polls. It still produced OI and positioning refusals and could block candles behind slower studies. Kept the original pools.
- The local eight-panel candidate saw both OI and positioning refused on reload. Each replay returned 200. Both had visible signals at 1,644 ms. This is a pair of live samples with different market and cache states, not a latency guarantee.

### Evidence

- `scripts/g08/run.mjs` now samples each panel and optionally records request timings with `G08_TRACE=1`. See `scripts/g08/README.md`. A 503 may appear as a failed transfer when the rejected body is cancelled. Count the HTTP status separately from subsequent recovery. First segments and visible bars are sampled at 100 ms and do not certify complete history or a presented frame.
- `node scripts/g08/recover.mjs` injected a single 503 per endpoint into an isolated local diagnostic browser, then used live reads. Identical URL replays for OI, positioning and CVD started at 1,005, 1,012 and 1,003 ms respectively. All three showed data at four seconds.
- Typecheck/build, 253 focused Vitest cases and five workspace tests passed. Changed tests cover the retry bound, cancellation, replacement subscribers, venue union and original positioning observations in `tests/{indicator-page,net-positioning,raw-open-interest}.test.ts`. The resident OI conflict test advances its first fake clock by 16 ms and retains all data assertions.
- Browser checks passed for the OI SMA and three map cases (compact hover, journal crossing and timeframe handoff). Two additional ordinary diagnostic tests failed identically on the candidate and a build from the unchanged baseline archive. CVD axis gutter timed out locating Aggregations and net positioning range saw zero bars in its fixture. These fixture tests remain open.

### Private deployment and remaining bottleneck

Merged to dev and main. HTTPS 8443 reported `7b737a8a1c7b9a23d974f2f79fffb538a6ae7edc-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` on 4180. The backend SHA records the paired checkout only. Previous slot 4185 is the rollback reference. Reproduction used `G08_TRACE=1 node scripts/g08/run.mjs eight full` and the corresponding four-panel command with Chromium 149 at 1800 × 900.

- Four panels opened in 412 ms and reloaded in 1,045 ms without HTTP errors or timeouts. First OI segments appeared at 225 ms after reload.
- Eight panels opened in 522 ms. On reload one raw OI read was refused with Retry-After 1. Its replay started 1,000 ms after the response headers and succeeded. OI segments appeared at 1,431 ms and positioning bars at 447 ms. No phase timed out. Native readiness across all panels took 3,263 ms, slower than the 1,390 ms traced baseline.
- Four native reads started within 1 ms. Response headers arrived 764, 1,535, 2,278 and 3,039 ms after their respective starts. Server `src/server.ts` serializes out-of-cache Binance REST reads, with a 300 ms minimum spacing, venue weight checks and cooldown. This pattern is consistent with serialized venue latency. The browser trace cannot assign every millisecond to an upstream component. No exchange safeguards were relaxed.
- A second eight-panel run opened in 566 ms and reloaded in 3,503 ms. Positioning was refused twice, including the first retry. It stayed absent through the ten-second observation. This motivated the following amendment.

### Repeated refusals

The revised direct OI and positioning policy permits up to three retries with minimum delays of 1, 2 and 4 seconds when explicitly requested by HTTP 503 Retry-After (1–5 s). Longer advertised delays within that range take precedence. The same 12 s deadline still includes all waiting and transfer. CVD retains a single retry because it occupies a shared scheduler slot. Normal stale/error behavior applies on exhaustion.

The revised local recovery probe refused OI and positioning twice each and CVD once. Positioning reissued the original window at 1,005 and 3,010 ms, OI at 1,005 and 3,008 ms and CVD at 1,002 ms. All showed data at five seconds. Typecheck/build and 254 focused tests passed, including repeated refusal, timer cleanup and positioning recovery.

### Final G08c staging sample

Release `a03f617c5a722834b4abac7ea57edd28497ce69f-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` reached dev and main and was verified on private HTTPS 8443, slot 4181. Previous slot 4180 retains the one-retry policy. No backend deployment.

| Panels | Open | Reload | First OI on reload | First positioning on reload |
| --- | ---: | ---: | ---: | ---: |
| 8 | 521 ms | 1,403 ms | 1,441 ms | 442 ms |
| 4 | 2,122 ms | 1,940 ms | 424 ms | Not selected |

No phase timed out. Eight-panel reload had one HTTP 503 for OI. The retry started 1,000 ms after the refusal headers and finished with HTTP 200. One transient positioning read was cancelled during mounting before the successful request. Four panels had no recorded HTTP errors. The stronger repeat-refusal case was verified locally under controlled conditions. The final live run did not reproduce consecutive 503s.

The evidence supports earlier indicator recovery in these samples. It does not show lower overall reload latency. G08 remains partial. Prioritize native interval startup and reuse under serial venue admission next, with separate measurements for first usable rows, authoritative validation and stale or missing coverage. Preserve current candle reconciliation, venue limits and protected map behavior. Multi-panel sustained capacity, presentation and wider financial gates remain open.

## 18 December 2026 — G08d native candle reload

Frontend base `58ab96b87e649c0dc2717cf2ddf4e56e79060ab0` with `a03f617c` served on 4181. Frontend `76512648e4d5fb7a473c47f337c6cdcdcd036057` merged and pushed to dev and main. Backend checkout `b4cee20ca521627d5ee17bd95a43a38e40a964b5` unchanged. No venue concurrency, cache TTL on the server, source data, collector or historical storage changes.

- A panel joining a preloaded group can receive stream rows before its first native status. With no saved view it requested a recent history page despite the in-flight bootstrap. `src/panel.ts` extends the existing loading guard to this gap for eligible ordinary native charts. Explicit saved views and older requests still pass. The fresh bootstrap, stream revisions and viewport validation retain ownership.
- A four-chart local proxy experiment with live staging upstreams at 1366 × 768 counted four bootstrap and four additional from-based reads on both navigation and reload before the guard. Several were cancelled. With the guard each navigation issued only the four bootstrap reads. This is a request count, not a measure of upstream exchange calls saved.
- `src/native-reload.ts`, `src/main.ts`, `src/panel.ts` and `src/style.css` provide a dated noninteractive loading preview of the last 96 consecutive closed OHLC bars from a live, bootstrap-ready panel. At most eight visible panels contribute on non-persisted page hide. One sessionStorage record is bounded to 96 Ki characters and consumed on next startup. Only a reload can display it, with a matching key, interval and current closed boundary. A record older than 60 seconds is rejected. Preview use ends within five seconds of restoration. Unavailable storage, invalid OHLC, gaps and missing closed bars produce a miss.
- Scope is staging Binance BTCUSDT spot and perpetual standard time candles. No fixtures, event or custom aggregations, footprint, saved history views, depth heatmap or liquidation map panels. The SVG lives in the loading layer. No preview values enter chart series, indicators, drawing coordinates, alerts, order logic, known times or coverage. Conflicting stream data, authoritative history, failure, gesture or selection change dismisses the preview. It does not accelerate the original venue fetch.
- `scripts/g08/run.mjs` and README distinguish first sampled preview, native readiness and from-based history traffic. A local eight-panel run sampled previews on all eight at 203 ms with native readiness at 1,404 ms. OI and CVD refusals were still observed. Timing and coverage signals remain independent.
- Build and typecheck passed. 344 focused cases and five workspace tests passed. The opt-in legacy live map acquisition test was skipped. Eleven browser cases passed across the two diagnostic builds, including all nine map controls, the footprint interval regression and the new reload case. `tests/native-reload.test.ts` covers tab isolation, expiry, continuity, identity and corrections. `tests/browser/native-reload.spec.ts` holds the new response, checks the displayed preview stays outside live data, injects a conflicting stream candle and verifies corrected history after release. Both protected model directories have no diff against the pinned tag.

### Private staging receipt

HTTPS 8443 reported `76512648e4d5fb7a473c47f337c6cdcdcd036057-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` on 4185. The backend SHA identifies the paired checkout only. Rollback reference is the previous frontend on 4181. Reproduce with `G08_TRACE=1 node scripts/g08/run.mjs eight full` and the matching four-panel command. Chromium 149, headless on staging, 1800 × 900. No Pi display use.

| Panels | Open readiness | First cached preview on every panel on reload | Reload native readiness |
| --- | ---: | ---: | ---: |
| 8 | 594 ms | 203 ms | 1,613 ms |
| 4 | 1,785 ms | 169 ms | 1,047 ms |

Both layouts made four bootstrap requests for the four distinct intervals at open and four at reload. No additional native page was dispatched in either opening or reload phase. Each backfill gesture triggered a page with HTTP 200 headers followed by a cancelled transfer. Eight panels also had one cancelled page in the later live phase. One OI 503 occurred on eight-panel reload and one on four-panel open. Both recovered on the first retry. No phase timed out.

These single live observations distinguish an early cached reference from validated data. They do not establish an overall latency reduction or frame presentation. G08 remains partial. Trace remaining native page cancellations and venue-dependent cold startup before any wider rollout. No server admission change, exchange rate adjustment or source validation relaxation is implied.

## 18 December 2026 — G08e native history during a drag

### Failure and scope

Replayed the G08d eight-panel run. Chromium reported a cancelled page after HTTP 200 while the chart grew from 1,000 to 1,080 candles and validated 110/110 slots. The browser event alone cannot establish data loss. A separate controlled light layout exposed a real failure. Moving ten bars at a time for eight steps generated three cancellations before headers and five 503s. The chart remained at 1,000 rows, failed with 30/110 loaded and timed out.

On eight-panel reload the four distinct native requests started within 1 ms. The proxy recorded upstream durations of 268, 571, 879 and 1,169 ms against collector totals of 265, 567, 608 and 595 ms. Serialization stayed below 2.3 ms. These timings include queueing and do not isolate Binance network time. The server serializes venue reads with at least 300 ms between starts. This change leaves that gate and all cold bootstrap reads intact.

### Implementation and checks

Frontend base `bf4792059336bbfae408b75fff0dbb84780da5ef`, implementation `ab6ce808da10710f1c66885fc4793fb80e09ab52`, merged to dev and main. In `src/panel.ts`, ordinary Binance BTCUSDT native time candles at the left edge opt in after bootstrap. The client, protocol and staging service pass this hint to `src/feed/native-candle-history.ts` inside the browser. Map and heatmap panels, footprint and pending restored ranges stay on the original path.

For an eligible overlapping view up to 744 slots wide, start the existing 1,000-row request 256 slots earlier. A moving view inside that page joins its scheduler request before the previous consumer releases it. Only the current view can apply results. Validate source and order from the wire start, admit only missing closed rows in range, carry unconfirmed presentation markers through the drag and retry sparse responses at the exact visible start. A jump outside the page or panel release drops obsolete interest. No additional page cache, archive changes, collector edits or data migrations.

Focused Vitest suites passed 361 with one skipped. New `tests/native-candle-history.test.ts` cases cover both scheduler modes, final-window values, release, jumps, sparse retry, presentation revalidation and opt-out/width bounds. Five workspace checks, typecheck, production build, staging build, six ordinary and five staging-build Playwright checks passed. Both protected map source directories matched `liq-heatmap-baseline-2026-12-18`.

### Private staging receipt

HTTPS 8443 on 4180 served `ab6ce808da10710f1c66885fc4793fb80e09ab52-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` (72 assets, 55 precompressed). The backend revision identifies the unchanged paired checkout. Rollback reference is the G08d frontend on 4185.

Reproduce with `G08_PAN=1 G08_TRACE=1 node scripts/g08/run.mjs light full` and substitute `eight`. See `scripts/g08/README.md` for sampling details. Chromium 149 headless, SwiftShader, 1800 × 900. The timed check includes the eight 35 ms steps and verifies both the exact 80-bar shift and full native coverage.

| Layout | Page reads during drag | Validated slots | Drag to ready | Open | Reload |
| --- | ---: | ---: | ---: | ---: | ---: |
| Light | 1 | 110/110 | 306 ms | 282 ms | 383 ms |
| Eight | 1 | 110/110 | 308 ms | 640 ms | 1,421 ms |

Each deployed run ended the gesture with 1,080 candles. Both recorded HTTP 200 then Chromium `net::ERR_ABORTED`, while the worker decoded 1,000 rows (145,846 bytes) successfully. Neither run timed out or saw a native 503. On eight-panel reload one positioning and one OI request returned 503. Each endpoint returned 200 on the next attempt.

G08 remains partial. These are individual live diagnostics with different market windows. The cancellation event after successful decoding is still unexplained. Next investigate contention between cold native reads and indicator recovery on multi-chart reload. No foreground hardware qualification or p95 claim.

## 18 December 2026 — G08f multi-chart reload contention

### Diagnosis and implementation

Frontend base `18ce717674ca4c11a1d601d898d8d25d4cb5b903`, change `514f02f5503d2d838d2e830870a9ddcf8e418bf6` merged to dev and main. The proxy has independent two-socket native and history pools. The collector admits ordinary HTTP work only below three active queries and reserves a fourth slot for streams or health. Overlapping pools can exceed that allowance. The previous eight-panel sample had two HTTP 503s during reload. A fresh control on that same release had none. The contention is intermittent.

`src/feed/collector-reads.ts` coordinates requests in one staging worker. With two or more outstanding native reads, allow one concurrent v1 liquidation event, positioning, raw OI or CVD read across those services. Promote waiters in order at response headers or error. Resume normal proxy admission as soon as native demand drops below two. Skip cancelled consumers, keep caller deadlines and pass through original URLs and responses. At 16 queued callbacks, further requests use existing proxy admission. This is a local scheduling aid. It cannot reserve server capacity across tabs or prevent refusals while cancelled server work finishes.

`src/feed/worker.ts` injects the wrapper into the five services. `src/feed/liquidation-service.ts` exports its existing transport to preserve its socket, clock and stream URL. Map feeds are separate and do not use this wrapper. No changes to exchange pacing, collector limits, source validation, stored data, model or rendering. Roll back via the G08e frontend on 4180.

### Local evidence

- `tests/collector-reads.test.ts` covers order, capacity release, failure, cancellation before and during promotion, unchanged requests, scope and overflow. Focused Vitest ran 611 passing tests with one skipped. Typecheck and production and staging builds passed. Eight ordinary and five staging-build Playwright checks passed, including map timeline and hover, candle reload, liquidation replay and OI SMA. Both protected map directories matched the pinned tag.
- `node scripts/g08/recover.mjs` against the local staging build injected two 503s each on OI and positioning and one on CVD. OI retried at 1,008 and 3,012 ms, positioning at 1,003 and 3,006 ms, and CVD at 1,002 ms. All showed data at five seconds.
- Two local eight-panel reloads and one four-panel reload saw no refusals. Eight-panel positioning and OI were first sampled at 429/544 ms and 1,129/1,129 ms. The four-panel OI sample was 424 ms.
- The second local eight-panel live phase crossed 15:00 UTC. Four native history pages for 1m, 5m, 15m and 1h aborted before headers within 132 ms of dispatch. The first chart still confirmed 27/27 slots. A subsequent live OI poll got 503 then recovered on the first retry. A possible cause is the interval boundary preceding stream confirmation. The trace alone cannot prove causality. Investigate this race separately and keep incomplete candles unconfirmed.

### Private staging receipt

Private HTTPS 8443 reported `514f02f5503d2d838d2e830870a9ddcf8e418bf6-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` on 4181, 72 assets including 55 precompressed. Backend SHA identifies the unchanged paired checkout. Headless Chromium 149 on the staging host, 1800 × 900, SwiftShader. Reproduce with `G08_PAN=1 G08_TRACE=1 node scripts/g08/run.mjs eight full` and substitute `four`.

| Release and panels | Reload candle readiness ms | First positioning sample ms | First OI sample ms | Reload HTTP 503s | Drag to ready ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| G08e eight, prior | 1,421 | 1,629 | 1,429 | 2 | 308 |
| G08e eight, repeat | 2,729 | 465 | 465 | 0 | 838 |
| G08f eight, first | 1,404 | 746 | 849 | 0 | 301 |
| G08f four | 1,031 | absent | 523 | 0 | 310 |
| G08f eight, repeat | 1,435 | 444 | 534 | 0 | 296 |

No recorded HTTP errors or phase timeouts in these three deployed runs, including the ten-second live phases. Each eight-step drag validated 110/110 slots with one history page. The four-chart layout omits positioning. Study samples use the existing 100 ms probe and indicate first observed data, without certifying completeness or frame presentation. The clean control shows why these runs cannot establish a universal speedup or eliminate intermittent contention. G08 remains partial, including the rollover investigation and outstanding foreground and hardware qualification.

## G08g on 18 December 2026

**Implemented and deployed. Performance qualification remains open.** See [the recorded samples](g08g-performance.json). No G09 work or backend deployment is included.

### Sources and release

- Started from aligned frontend dev/main `dd8ffd62b2f453e3ba245a365bb7539235de7431`. Implemented on `feature/g08g-revisions` at `61ae3477b3856ba3bf242af4fb02f853360969d2`. Pushed the feature branch and fast-forwarded dev and main together. The results branch contains only measurement tooling and records.
- Verified private HTTPS port 8443 against release `61ae3477b3856ba3bf242af4fb02f853360969d2-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` on loopback 4185. Same server revision, shared demand, incremental charts and diagnostics enabled. Rollback target is the preceding frontend `514f02f5503d2d838d2e830870a9ddcf8e418bf6` with that server on 4181. Disabling VITE_INCREMENTAL_CHARTS on a clean rebuild selects full host snapshots and legacy profile invalidation/key behaviour. Compact profile geometry requires release rollback to revert.
- No changes to historical storage, collector cadence, backend, pinned map calculation, display or staging map flags. Both map source directories match the respective `liq-heatmap-baseline-2026-12-18` tags.

### Changed work and costs

- `src/panel.ts`, `src/chart/{data-revision,cvd-model}.ts` and `src/indicators/cvd-data.ts` carry the sorted merge's source revision, domain, first changed member and retention information. Event mapping revisits one of 4,999 rows for a moving close, two for close plus append and 410 of 5,000 for an interior repair in the differential test. Missed generations, structural changes and refusal rebase from bounded data. Equal ends, confirmation boundaries and actual UTC times remain distinct from chart coordinates.
- `src/indicators/daily-vwap.ts` and `src/chart/{openalgo,daily-vwap}.ts` repair a single historical time bar through the affected UTC session and retain later sessions. Wick-touch dependencies still replay when necessary. Drawing and autoscale start near the visible range. Rollover can use full data. Event VWAP retains its own summaries.
- `src/chart/fixed-range-volume-profile.ts` retains Float64 estimated volume and the first peak on ties. The four-entry managed cache checks intersecting repairs explicitly. The compact maximum uses 812,508 backing bytes plus an allowance of 512 bytes. A local Node diagnostic with 5,000 bars spanning rows 1–100,000, step 1 and a rounded 900-pixel projection measured median 0.45 ms to bin and 0.29 ms to project, over 100 repetitions after ten warmups. This excludes canvas submission. No new scheduler or unfinished values.
- `src/chart/resident-budget.ts`, `src/history/budget.ts` and `src/feed/{history-json,history-scheduler,native-candle-presentation-cache,worker}.ts` allocate disjoint limits under one 448 MiB estimate per terminal and dedicated worker. Cache/raster 128, prefix models 64, running reads and optional pages 128, transfer 64 and numerical maps 64 MiB. Shared requests reserve once through drain. Idle leases evict first. Model refusal falls back to full calculation. These limits cover tracked allocations only. Short-lived computation, uninstrumented models, Path2D and native/GPU allocations have no calibrated upper bound. Unknown native bytes remain null.
- `src/feed/{client,native-candle-history,protocol,staging-service}.ts` allow an abortable wait for the remaining part of the first 350 ms at eligible native live boundaries before a missing-last-slot read. No synthetic close or coverage credit. A saved range can re-anchor once after the price gutter settles, guarded against navigation and selection changes. Map panels are excluded.

### Validation

- Default Vitest passed 2,783 with one expected failure and six skips. The flagged focused run passed 1,185 with one expected failure and three skips. Typecheck and production build passed with a bundle size warning. Six G08 script checks passed. Added or extended tests in `tests/{cvd,daily-vwap,fixed-range-volume-profile,native-candle-history,native-candle-projection,resident-budget}.test.ts`.
- All 15 selected ordinary Chromium and seven local staging-mode checks passed. Covered VWAP, profiles, event CVD, workspaces, TPO, walls, liquidations, hidden OI dependencies, map interactions, footprint history and native reload. Fixed stale test controls and explicit saved-range reopening in `tests/browser/{tpo,native-candle-history,heatmap-r1-acceptance,heatmap-r2-acceptance}.spec.ts`. Initial TPO and saved-range checks failed before those fixes. Staging-mode checks with intercepted responses are separate from live receipts.
- Opt-in local map builds with genuine staging tiles used fixed Binance perpetual 5m windows. Conservative R1 with BTC rendered 13,619 cells over 24 h. An earlier inherited quote-currency selection returned no projected cells. R2 rendered 4,696 cells over that day but **failed complete coverage**. Recorded gaps [1797575010000,1797575047047) and [1797578910000,1797578945579) total 72,626 ms. No data filled or rewritten.
- Compared R2 separately over [1797531600000,1797574800000), generation 2362. Both builds showed 145 bars, the same time and price bounds, 1,208 cells and 830,676 raster bytes. Zero tile requests on navigation, style edit and warm reopening. Cold/warm samples were 147/123 ms before and 187/84 ms after. In the 1366 × 768 screenshots all left-panel differences were within rows 383–404 at the changing live price line and label. The unrelated right-hand live chart and clock also differed. This is a fixed-window parity check, not a 24 h coverage pass.

### Foreground interaction and repeated disposal

The Pi 5 ran Chromium 156.0.8078.129, HDMI-1 1920 × 1080, viewport 1800 × 900, ANGLE Vulkan SwiftShader. Only the owned browser on i3 workspace 9 was accepted. `scripts/g08/{fixture-browser,interaction,presentation,retained}.mjs` use explicit loopback fixtures, 5,000 bars and Daily VWAP per visible panel. See the script README and `presentation.test.mjs`. The control and candidate were built with identical diagnostic flags. No history requests during the fixture pan and zoom.

| Pi 5, eight visible charts | Control | G08g |
| --- | ---: | ---: |
| Synthetic presses | 300 | 300 |
| Chromium display-linked press pairs | 127 | 123 |
| Input to display-linked frame p95 ms | 46.93 | 41.89 |
| Pointerdown EventTiming p95 ms, all 300 | 39.39 | 39.47 |
| RAF interval p95 ms | 16.8 | 16.8 |
| Long tasks in this run | 51 and 54 ms | none |
| Max scheduler pass ms | 29.1 | 13.9 |

**Loaded press target met on this fixture.** Counted process-local Chromium EventLatency MOUSE_PRESSED pairs with both surface and display trace identifiers. No durations imputed for unlinked presses. This is browser presentation feedback, without measuring physical scanout or every movement in a drag. A preliminary 150-press run had only 75 and 64 linked frames. The first longer candidate connection ended without a receipt and was repeated. Handler duration, GC, callback spacing and presentation are separate in the JSON. Scheduler passes can still exceed the 8 ms soft budget. The sample does not establish a general speedup.

| All charts back with 5,000 bars, five switches | Control range ms | G08g range ms | G08g tracked model bytes |
| --- | ---: | ---: | ---: |
| Pi 1 | 230–391 | 202–296 | 2,560,000 |
| Pi 4 | 558–635 | 591–695 | 10,240,000 |
| Pi 8 | 1,032–1,298 | 1,074–1,418 | 20,480,000 |
| Host headless 1 | 50–76 | 51–93 | 2,560,000 |
| Host headless 4 | 113–211 | 112–129 | 10,240,000 |
| Host headless 8 | 197–278 | 189–215 | 20,480,000 |

**Pi 4 and 8 failed the 500 ms workspace gate** on both builds. This measures reconstructing all charts after destroying them. No claim about first paint or preset latency. Every switch to empty removed all panels. Subscription counts on return stayed at 1, 4 and 8 respectively and charged bytes stayed fixed. Eight-chart Pi post-GC JS grew from 40,656,640 to 41,387,584 bytes across five candidate returns. This short run supports stable reservations and subscriptions but cannot certify a heap plateau. The staging host was headless i5-13500 Chromium 149.0.7827.55 SwiftShader. No connected desktop display and X280 offline. Neither foreground hardware result is available.

### Deployed diagnostics

Fresh headless HTTPS runs of `scripts/g08/run.mjs` with G08_TRACE=1 and G08_PAN=1 reached 110/110 slots after eight rapid history steps in 326 ms for one chart and 308 ms for eight. One decoded native page each. Resident navigation issued zero native pages. Eight-chart resident activity included two CVD reads. Reload readiness was 393 and 1,410 ms respectively. Neither run had HTTP 4xx/5xx, phase timeouts or reported application errors. Chromium reported some failed transfers including native responses with HTTP 200 where the worker confirmed successful decode. Browser failure records are retained separately. Live data, caches and connection conditions varied. These are diagnostic samples.

The Pi finished both foreground HTTPS runs and returned to its original workspace. One/eight cold open measured 5,891/5,855 ms, reload 2,213/5,619 ms and history drag 1,192/736 ms. Both reached 110/110 requested slots and decoded a single 1,000-row native page. The eight-chart open recorded a 1,074 ms task and one raw OI HTTP 503. The next OI request started 993 ms after that failed response ended and returned 200. No phase timed out. The status alone cannot identify the rejecting component. Two proxy capacity tests passed. No collector limits were changed. The previous release's incomplete foreground run lost focus at reload and was excluded.

### Longer disposal check

A separate 60-return headless fixture with eight charts held exactly eight candle subscriptions and 20,480,000 reserved model bytes on every return. All charts reached 5,000 bars in 178–318 ms. Backing storage ranged from 3,085,028 to 3,088,706 bytes. Post-GC JS rose from 40,578,256 to 43,605,264 bytes, so a flat total heap cannot be inferred. The recorded 20-return pilot and the 60-return repeat are independent.

For diagnosis a separate 40-return run sampled CDP HeapProfiler snapshots and Memory.getDOMCounters at returns 2, 20 and 40. Only counts and self sizes were retained for the report. At 2 and 40 Chromium reported two documents, 8,293 DOM nodes and 2,765 event listeners. Object self bytes increased by 700 and were identical at 20 and 40. The largest growing category was V8 code, up 1,984,796 bytes, followed by native self sizes including browser performance entries. These findings support stable application objects in the fixture. They cannot establish a bounded GPU footprint.

### Decision

Retain the deployed revision and the enabled rollback options. The measured Pi input result and structural tests pass. Do not mark the full G08 performance gate passed. Foreground X280 and desktop receipts are unavailable. Four/eight panel rebuilds on Pi, live startup tasks, intermittent OI refusal and native memory calibration remain open. The next performance investigation should separate synchronous chart construction, fixture delivery, data installation and first paint on the slower platform. Keep the 5,000-bar readiness condition and the existing disposal guarantees. The recorded R2 gaps are a separate source-coverage issue.

## G08h · Workspace reconstruction · 18 December 2026

**Shipped to private staging. The multi-chart return gate remains open.** The Pi 5 eight-chart median fell by 229 ms (20%) in the matched repeat. Every four- and eight-chart candidate return still exceeded 500 ms. One chart met the target. No change to historical depth, financial calculations, map behaviour, server or storage.

### Changes and controls

- Started from aligned frontend dev/main `2dbedc76fb175d47964e6aa6e264c5429e574a20`. Fast-forwarded and pushed both branches to `feature/g08h-workspace` at `e957bc074dee333a81ba43913a4bb50f9f291c7e`. Backend stayed on `b4cee20ca521627d5ee17bd95a43a38e40a964b5`. The results commit only adds evidence and clarifies probe timing.
- The host CPU profile implicated layout reads in pane controls and theme resolution during construction. In `src/panel.ts` reuse static SVG templates, use existing plot bounds and observe toolbar children for overflow. In `src/alerts/chart-bridge.ts` resolve the warning colour on first use. Panels still own their nodes, handlers and disposal. A local experiment hiding the workspace during mounting showed no further benefit and was discarded.
- In `src/aggregation/candle-domain.ts`, `src/chart/openalgo.ts` and `src/feed/native-candle-state.ts` avoid a duplicate time identity index, redundant snapshot copies and building a retention set for an empty version table. Preserve event IDs and positions.
- In `src/feed/{worker,candle-wire,client}.ts` transfer plain 256–5,000 row snapshots as eight Float64 values per row when incremental charts are enabled. Charge the transfer reservation through synchronous handoff and release on refusal or error. Reconstitute the original candle objects before dispatch. Ordinary cloning remains for patches, extra metadata, event rows, unsupported shapes and insufficient budget. The worker keeps its source data. The measured eight-chart fixture transferred 2,560,000 bytes per return. Live snapshots carrying extra fields may see no transport gain.
- Private HTTPS 8443 switched from port 4180 to 4181. The [measurement record](g08h-performance.json) includes the verified release ID and flags. Roll back via the previous frontend release (control SHA, same backend and diagnostic suffix). Disabling incremental charts bypasses the transfer path alone among these changes.

### Matched local runs

Use the G08h `scripts/g08/retained.mjs` for both builds per the [runner instructions](../../../scripts/g08/README.md). Same flags, Daily VWAP, empty workspace and five full returns. Each chart must be visible with 5,000 bars. Each sample removed every outgoing chart and recovered exactly one candle subscription per panel with stable model charges. No page errors or pan/zoom history reads. The table shows medians in ms. The candidate ran first in this repeat.

| Platform | Panels | Control ready | Candidate ready | Candidate range | Mount before → after | All first draw calls returned before → after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| i5-13500 headless | 1 | 57 | 53 | 45–56 | 13.0 → 9.5 | 44.4 → 31.9 |
| i5-13500 headless | 4 | 122 | 110 | 92–117 | 31.5 → 26.5 | 99.5 → 86.8 |
| i5-13500 headless | 8 | 203 | 173 | 161–184 | 65.3 → 55.1 | 167.8 → 147.0 |
| Pi 5 foreground | 1 | 247 | 241 | 184–284 | 62.5 → 66.2 | 201.4 → 200.1 |
| Pi 5 foreground | 4 | 611 | 556 | 517–618 | 192.3 → 159.4 | 558.1 → 527.3 |
| Pi 5 foreground | 8 | 1162 | 933 | 871–1353 | 345.5 → 318.3 | 1141.2 → 877.7 |

Both machines used Chromium with SwiftShader and an 1800 × 900 viewport. The Pi 5 ran in the foreground on i3 workspace 9 and returned to workspace 1. Earlier exploratory Pi medians for eight charts were 1,747 → 1,280 ms before the final probes and reservation checks. Load varied. These short runs establish neither a tail percentile nor a universal speedup.

For eight Pi charts, first installation began at 618 → 568 ms and the last ended at 1,049 → 805 ms. Total time inside installation calls fell from 163 to 106 ms. Control layout fell from 114 to 15 ms. These timings overlap. The delivery observer runs after the existing worker handler here, so its timestamps include installation. Neither worker execution time nor compositor presentation can be isolated from those callbacks. Ready includes Playwright polling. Model charges stayed at 20,480,000 bytes for eight. Post-GC JS rose from 40,861,392 to 41,569,220 bytes over five returns. A plateau and native memory remain unverified.

The separate eight-chart Pi input check recorded exactly 100 display-linked pairs from 300 presses, p95 44.93 ms and max 161.06 ms. All-press pointerdown EventTiming p95 was 38.95 ms. RAF spacing p95 was 16.8 ms. Seven long tasks reached 103 ms and one scheduler pass reached 33.4 ms against an 8 ms soft budget. The loaded press target passed on this fixture only. No physical scanout measurement or foreground X280 or desktop result.

### Validation and private staging

- Typecheck and production build passed with a chunk-size warning. Vitest passed 2,790 with diagnostic flags and 2,789 with defaults, respectively five and six skipped and one expected failure each. Six G08 runner tests passed. New coverage in `tests/candle-wire.test.ts` and `tests/aggregation-candle-domain.test.ts` checks transfer fidelity, metadata and budget fallback, invalid packets, ordering, identity and retention.
- The initial Chromium run passed 25, skipped five isolated alerts checks and reproduced two failures on control. Watch level requires staging mode. The immediate-refresh test read diagnostics before initialization. In `tests/browser/pane-indicator-headers.spec.ts` wait for panel creation after each reload, preserving immediate refresh and both order assertions. The staging-mode rerun passed all ten selected checks including both failures and the new overflow regression in `tests/browser/workspaces.spec.ts`. All five alerts checks passed with the isolated service.
- Eight pinned canvas comparisons passed. Both local and served genuine Binance perpetual 5m tests covered 145 bars from 1797531600000 to 1797574800000 ms, with 7,540 fixed, 952 rolling and 1,208 adaptive cells. Navigation, visual edits and warm return made zero extra requests. No wider coverage claim.
- Served light and eight-panel runs used `G08_PAN=1 G08_TRACE=1 node scripts/g08/run.mjs <name> full`. All native panels reached ready through reload and live. Backfill reached 1,080 rows. Pan readiness was 330 ms for light and 327 then 313 ms for eight. The first eight-panel opening received HTTP 503 on raw OI, net positioning and CVD. Reload received another net positioning 503. The full repeat returned no HTTP failures. Treat these intermittent refusals as unresolved, independently of native readiness. The real runs use different data volumes from the reconstruction fixture.

**Next investigation** Measure worker generation and main-thread queuing separately, including layout between synchronous mount and the first install. On the Pi that first install alone starts after the eight-panel deadline. Profile Dockview layout and rendering before further changes. Preserve disposal, full-depth readiness and map parity. Track the indicator refusals separately. G08 remains open.

## G08i · First chart paint during workspace restoration · 18 December 2026

**Private staging update. G08 remains open.** The matched i5 run reduced median readiness by 31 ms with eight charts. Only the local host has a matched final comparison. See the [five-return samples and staging record](g08i-performance.json).

### Implementation and baseline

Started from aligned dev and main at `4532c62c1216cec1ffd717e8b30c43f3cf8f7287` (G08h runtime `e957bc07`). Both branches fast-forwarded to `feature/g08i-construction` at `2881eb6fb9efc2861345bccb28107e856cdb52c3`. Server stayed at `b4cee20ca521627d5ee17bd95a43a38e40a964b5`. No backend, storage, market subscription, candle, indicator or map calculation changes.

- `src/chart/openalgo.ts` keeps the first unsized empty draw queued for up to one more scheduler frame. An initial empty resize can join that pending draw. A populated chart, a previously painted bitmap and journal capture retain synchronous resize or capture handling. No timer or second rendering loop. The fallback draws even when no snapshot arrives.
- `src/panel.ts` limits the change to incremental time candles with no scripts and either no indicators or only Daily VWAP. Footprints, event bars and charts configured with the Liquidation Map keep their existing paint path. The drawing sidebar builds icon and label content when each menu opens. A prototype deferred entire buttons. The final implementation preserves every button, tool ID, accessible name and active state immediately for discovery and keyboard use.
- `scripts/g08/{stamp-worker.mjs,retained.mjs,README.md}` describe and measure the synchronous fixture path. The optional temporary worker instrumentation runs only on disposable copies. The staging build comes from clean source. The main thread receives the original message fields after the probe removes its timestamps.

### Timing evidence

Same diagnostic flags as G08h, fresh panels with 5,000 bars and Daily VWAP each, identical probe, 1800 × 900 viewport, Chromium 149 SwiftShader on headless i5-13500. Candidate then control, five returns each. Medians in milliseconds. Readiness includes automation polling. Draw times refer to completion of the first scheduler call with data for all visible charts. No compositor or physical presentation claim.

| Charts | Ready before → after | Mount | First worker post | First handler entry | Last install | All first draws |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 74 → 52 | 11.0 → 11.5 | 9.0 → 9.9 | 29.8 → 15.6 | 44.8 → 22.7 | 51.1 → 36.3 |
| 4 | 118 → 99 | 31.5 → 28.4 | 7.9 → 7.3 | 62.7 → 38.7 | 94.1 → 71.6 | 98.7 → 80.2 |
| 8 | 186 → 155 | 61.0 → 54.5 | 7.4 → 7.3 | 103.6 → 78.2 | 145.6 → 118.2 | 151.4 → 127.1 |

The eight-chart median delay from first worker post to handler entry fell from 97.3 to 70.7 ms. Median empty rendering callbacks fell from 24 to zero. This includes scheduling and concurrent main-thread work and cannot isolate a single cost. App teardown removed all outgoing panels each time. Model reservations stayed at 20,480,000 bytes for eight, one candle subscription per chart, no fixture history reads on motion and no page errors. Five returns cannot establish a memory plateau.

The Pi 5 foreground control posted the first eight-chart response at 42.2 ms and entered the handler at 745.4 ms. Its median mount alone took 485.7 ms. Readiness varied with load. The control medians were 287, 933 and 1,285 ms. An experimental version that delayed whole menu buttons measured 304, 778 and 1,170 ms. That version was discarded. A repeat lost foreground on i3 workspace 9 and was excluded.

Final-build foreground Pi restoration and loaded input remain unverified. No foreground desktop or X280 measurement. The previously measured Pi p95 belongs to G08h. Keep the 500 ms gate open.

### Validation and rollout

- Typecheck and production build passed with the existing chunk warning. Vitest passed 2,790 with diagnostic flags and 2,789 with defaults. Five and six skipped respectively, one expected failure each. Six G08 runner tests passed.
- Chromium passed 36 of 37 in the general selection initially. The border test also failed on the G08h control. Trade History opens in the bottom border already. Moving it back into that group collapsed the border. Updated `tests/browser/workspace-borders.spec.ts` to verify its actual location and retain the reload assertions. The corrected test passed on both builds. Same-group moves remain outside this tuning change.
- All 12 staging-mode history, resize, pane and restoration checks passed, including stalled candle delivery in `tests/browser/workspaces.spec.ts`. Drawing checks in `tests/browser/{drawing-sidebar,drawing-tools}.spec.ts` cover delayed graphics, menu focus and placement. Updated setup for the already-open Object Tree and numeric timeframe inputs. Four of five selected tool checks passed together, and the corrected placement check passed on rerun.
- Eight pinned pixel comparisons passed. Local and deployed OI tests used the same genuine Binance perpetual 145-bar 5m window from 1797531600000 to 1797574800000 ms. Fixed, rolling and adaptive counts remained 7,540, 952 and 1,208. Navigation, style edits and warm return made zero additional reads.
- Verified private HTTPS 8443 release on port 4185 with shared demand, incremental charts, diagnostics and history tiles enabled. Previous G08h diagnostic release on 4181 retained for rollback. Disabling incremental charts restores the prior initial-paint path. A full rollback also restores eager menu graphics.
- Served light and eight-panel runs reached native price readiness on reload and live. Pan readiness measured 321 and 289 ms. Both reached 1,080 rows during backfill. The first eight-panel opening received HTTP 503 with Retry-After 1 on raw open interest and net positioning. The response bodies were unavailable to the browser observer.
- For one additional served eight-panel run a temporary Playwright worker probe classified a clone of failed market responses by matching known error strings. It made no additional requests. The sole 503 occurred on raw OI during reload and matched `Query capacity; retry`. At the recorded server revision, `src/server.ts` returns this response on a refused HTTP query admission. This identifies the repeat failure only. The initial two responses remain unclassified. All eight native price panels reached live readiness on the repeat.

**Next investigation** Trace which overlapping requests occupy server query slots during restore and reload. Check whether identical indicator work is shared, whether cancelled work releases capacity promptly and whether refused panels recover. Keep current-data reservations intact. Separately repeat foreground workspace restoration when the Pi is available and profile the remaining Dockview construction cost.

## G08j · Shared collector backoff and unattended monitoring · 18 December 2026

**Private staging deployed. Overnight observations pending. G08 remains open.** Frontend dev/main base `aeac83338859d903f00f053abffcb25ef0c1062a` with G08i deployed. Merged and pushed `feature/g08j-query-pressure` at `7814ebdab04ca6396943eb11f6cc68dfd303cda7`. Private HTTPS 8443 now serves port 4180. Previous release `2881eb6f` on 4185 remains available for rollback. Server unchanged at `b4cee20ca521627d5ee17bd95a43a38e40a964b5`. See [release and browser measurements](g08j-performance.json).

### Diagnosis and implementation

The G08i trace had raw OI and positioning 503s five milliseconds apart. One repeat confirmed collector query admission. The server refuses HTTP work at three active operations and allows up to four for stream or health work. Two native sockets plus a study can still encounter other active work. A worker cannot see every caller. In G08i a rejected study immediately released the next queued request while the original consumer waited to retry.

`src/feed/collector-reads.ts` now shares a one-second pause across the four existing v1 study GET routes when the collector returns HTTP 503 with Retry-After 1. One waiting study goes first after the delay. Another qualifying refusal extends it. A successful response after the pause restores normal scheduling. The last cancelled waiter removes the timer. Existing deadlines, cancellation, FIFO ordering, the 16-waiter bound and overflow bypass remain. Cancellations cannot prove that the server has already stopped work. The original service owns retries. No new requests, market connections, changes to live stream priority, backend limits, data, maps or historical storage.

This targets repeated refusals. It cannot prevent the first rejection, coordinate different browsers, or distinguish every source of a one-second 503. It can delay other studies under pressure. No added pause on the ordinary success path. The collector guard does not change request identity or combine different windows.

### Validation

- Vitest passed 2,792 with release flags and 2,791 with default flags, one expected failure each and five/six skipped respectively. Seven collector tests include controlled-clock recovery, repeated refusals, cancellation, overflow and bypass. Typecheck and production build passed with a chunk-size warning.
- Twelve staging-mode Chromium checks, eight G08 script tests and eight pinned map canvas comparisons passed. In a separate controlled local browser run the proxy returned genuine staging data after synthetic refusals. CVD retried at 1,432 ms and OI and positioning at about 2,440 and 4,463 ms. All three rendered. These values include shared queue waits.

- Served one/eight-panel open measured 274/455 ms, reload 427/1,436 ms and pan 352/308 ms. The eight-panel run observed liquidation, OI, positioning and CVD content at 536/536/712/1,016 ms on open and 641/941/855/941 ms on reload. Nine monitored requests ended with Chromium ERR_ABORTED, eight after HTTP 200 headers. No observed 503 or phase timeout. Neither the single G08i control nor the local G08j comparison saw refusals either. These samples do not establish a lower natural refusal rate. The served map test again matched 7,540 fixed, 952 rolling and 1,208 adaptive cells on the pinned 145-bar window, without extra history reads.

### Overnight run

Use the [runner instructions](../../../scripts/g08/README.md) to reproduce. `scripts/g08/run.mjs` now records request equality within a session without publishing URLs and can classify worker 503 copies in a diagnostic browser. `scripts/g08/overnight.mjs` launches a fresh headless eight-chart session every 30 minutes. Each exercises open, settle, navigation, backfill, interval changes, reload and live follow-up using the verified private release. The planned 26 samples span 12½ hours. This is intermittent monitoring. It excludes continuous heap, foreground display and Pi acceptance.

The user service `iqterminal-g08j-20261218.service` uses a standalone script copy and installed Playwright on the staging host. It cannot invoke an AI model or change deployments. No restart, 13-hour runtime cap, 3 GiB memory cap, one browser scenario at a time and 50 GiB free-space floor. Release drift, sustained errors and missed intervals stop the run. Stop manually with `systemctl --user stop iqterminal-g08j-20261218.service`. The output directory is `~/.local/state/iqterminal/g08j-20261218/report/`. Read `morning.md` first and inspect `samples.json` for missing study markers, refusal classifications, matching URL recovery and maximum task times. Neither browser health nor indicator visibility alone proves complete source coverage.

Started 18:29:30 CET on 18 December. Last sample scheduled for 06:59:30 CET on 19 December, subject to the stop conditions. The first run completed with all readiness marks, 307 ms pan, zero HTTP 503s and no page errors. First reload marks for liquidation/OI/positioning/CVD were 430/730/730/834 ms. The remainder is pending. No unattended code changes or follow-on goals.

## G08k · Restored spot CVD · 19 December 2026

**G08 stays open.** Median first CVD content in the paired long-interval trials reached 533.5 ms, still above the 500 ms target. Both markets took longer. Review [the run receipts](g08k-performance.json) before treating first content as a measure of completeness.

### G08j overnight control

The unmodified G08j release completed 26 of 26 half-hourly attempts before deployment. All had readiness observations and 21 had no HTTP or page errors. Five 503 responses recovered on the same URL, one native candle request, one OI and three positioning requests. The final live positioning retry completed after 1,109 ms. No worker probe failures. Median CVD first content was 1,024 ms on open and 548 ms on reload. Median pan readiness was 319 ms. These are control observations only.

### Implementation and scope

Frontend base `e5fa661fe6a4c40d8a0a480083c36a329ca97327`. Merged and pushed `feature/g08k-cvd-startup` at `2bed4c0f8903c42a7bb8a8db481a822c87f1efa8` to dev and main. Server unchanged at `b4cee20ca521627d5ee17bd95a43a38e40a964b5`. The control used the G08j staging bundle at `7814ebdab04ca6396943eb11f6cc68dfd303cda7`.

- In `src/feed/`, startup-selection and restore-bootstrap identify visible, timeframe-eligible saved Binance BTC charts with explicit Binance spot CVD and no additional native instruments. One temporary worker command via protocol and worker starts the recorded spot read on shared-demand staging with tiered CVD off. Direct and fixture feeds do not prime.
- cvd-service reuses the pending read or validated snapshot when the real panel subscribes. There is no temporary client, extra timer, chart calculation, emitted preview or persisted financial cache. Cancellation releases an unclaimed source. A conflicting first subscription takes priority.
- collector-reads permits a spot CVD request alongside one other study while multiple native reads are pending. The gateway directs spot to a separate collector. Existing shared refusal cooldown, recovery probe, deadline, overflow and cancellation behaviour remain. No changes to historical storage, signed volume arithmetic, anchor resets, market subscriptions or protected map behaviour.
- `scripts/g08/run.mjs` records navigation-relative worker resource timing for initial CVD snapshots when tracing. First CVD is a 100 ms sample of nonzero drawn segments. Both requires segments and points in both Binance models. Neither checks every rendered point or certifies coverage. Snapshot requests may fail and retry.

### Paired results

Headless Chromium 149.0.7827.55 on the staging x64 host, 1800 × 900. Run `G08_LOCAL=1 G08_TRACE=1 G08_CAPACITY=1 G08_PAN=1 node scripts/g08/run.mjs eight full` against each build behind the same private loopback static proxy and live upstreams. Every run used a fresh profile then reload. No foreground Pi measurement. Times below are medians in ms, G08j → G08k.

| Trial | First CVD open | Both open | First CVD reload | Both reload | All panels ready open | All panels ready reload |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 102 s apart | 1,271 → 533.5 | 2,324.5 → 1,375.5 | 535.5 → 307 | 535.5 → 678.5 | 658.5 → 550.5 | 1,615.5 → 1,879.5 |
| Closely spaced | 539 → 560 | 610.5 → 587 | 741 → 284 | 830 → 580 | 561 → 713.5 | 1,523 → 1,408 |

Each row includes four runs per build. The first round used the precompressed control and ordinary uncompressed local candidate. The second used release compression on both. Local candidate metadata was a proxy stub. Both rounds used the same candidate source and shared-demand flags. The second round favoured warmer caches, with one control still observing slow full reads. The server refreshes seven days of signed executions periodically and on coverage changes. Browser timings do not establish which server query ran. These are small, variable samples.

All 16 runs passed the overnight readiness checks. Open OI returned one 503 per build. Candidate reload also had a perpetual CVD 503. Each recovered on the same URL within 1,192 ms. Combined median reload liquidation content moved from 429 to 537.5 ms. On the slowest candidate reload all four native requests started together with upstream durations of 759, 1,511, 2,308 and 3,068 ms. The candidate improves first CVD most when initial reads are slow. No general acceleration of warm studies or reduction in refusals is established.

### Validation and release

- Vitest with release flags passed 2,796 with one expected failure and five skips. Defaults passed 2,795 with one expected failure and six skips. Eight G08 runner tests, typecheck, production build and staging build passed. Existing bundle size warning remains.
- Unit coverage in `tests/{cvd,startup-selection,collector-reads}.test.ts` checks signed base and quote equivalence, coverage, eight clients, in-flight transfer and abort, eligibility and shared 503 recovery. Controlled Chromium refusals recovered CVD at 1,049 ms and OI and positioning by 4,092 ms.
- The previous browser suite failed three scenarios on both builds. Updated `tests/browser/cvd-axis-gutter.spec.ts` and `cvd.spec.ts` for current controls and override tooltip, required candle revisions and the distinction between an absent timestamp and a null venue sample. All eight CVD cases then passed on both. New `cvd-startup.spec.ts` held spot pending, verified candle and perpetual progress, checked signed quantities and continued polling at revision 1 with one initial snapshot per market. Twelve chart regression tests and eight protected map canvas comparisons passed.

Private staging now serves `2bed4c0f8903c42a7bb8a8db481a822c87f1efa8-b4cee20ca521627d5ee17bd95a43a38e40a964b5-diag` via 8443 → 4181. The previous G08j bundle remains on 4180 for rollback. The manifest matched the active release. Served single/eight-chart open measured 253/891 ms, reload 452/1,418 ms and pan 296/302 ms. The eight-chart check observed CVD at 710 ms on open and 340 ms on reload, both markets at 1,610 and 537 ms. One successful snapshot per market on each navigation. No HTTP or page errors or phase timeouts. Chromium recorded six and eleven aborted reads respectively. The served map matched 7,540 fixed, 952 rolling and 1,208 adaptive cells on the pinned window without additional history requests.

Next isolate collector refresh cost from browser work with captured watermark and coverage parity. On the served open, spot started at 92 ms but headers arrived at 660 ms. A faster client alone cannot meet 500 ms on that sample. Keep tracking liquidation reload latency and both CVD sources alongside the first visible segment.

## G08l · Recorded CVD repair and period connectors · 19 December 2026

[Timing and release receipts](g08l-performance.json) cover the private frontend release and separate read-only collector comparisons. **G08 remains open.** Collector timings alone cannot certify chart latency.

### CVD display

Frontend branch `feature/g08l-cvd-periods` started at `0a345c32`. Merged and pushed `ebd6c322f5435d17f59b690662d4e13a3a6a0a16` to dev and main. The initial private 8443 release on port 4185 paired it with server source baseline `b4cee20ca521627d5ee17bd95a43a38e40a964b5`. The integrated release below supersedes it.

`src/indicators/cvd-view.ts` draws a dotted connector between adjacent periods. This distinguishes a reset from signed trading flow. The previous endpoint, next opening amount, coverage, calculation, hover boundaries and numeric outputs stay independent. Nulls, missing time steps and recorded gaps break connectors. `src/chart/cvd-model.ts` carries real event sample ends for gap checks on ordinal axes. Updated `docs/cvd.md` and `docs/cvd-tiered-charts.md`.

- Vitest with release flags passed 2,796 with one expected failure and five skips. Typecheck, production build and staging build passed with the existing bundle size warning. Nine CVD browser tests, one delayed startup test and twelve chart regressions passed in Chromium. The new `tests/browser/cvd.spec.ts` case checked actual canvas pixels, samples and hover across a reset and repeated on the served build.
- Eight pinned map comparisons passed. The served fixed/rolling/adaptive checks retained 7,540/952/1,208 cells without extra history requests.

### Server validation

`feature/g08l-cvd-refresh` at `6384453ccdcbb63dffb5c7a707b5a1f806d154c5` adds optional Binance v1 repair reuse. See server `docs/cvd-repair.md` for preconditions, fallback, operator checks and rollback. `src/cvd-api.ts`, `src/cvd-repair.ts` and `src/server.ts` preserve the 60-second full repair decision, individual signed base/quote sums, FINAL, the captured ID and existing revision model. Stable full UTC days can be reused after two identity checks, leaving both edge dates to re-read. A new process still needs its initial seven-day read. No historical writes, changes to retention, tiered CVD, Bybit, subscription cadence or map data.

- Fixed-head trials used the same live execution tables, four simulated evaluation times per market spaced 60.5 seconds apart, alternating query order. Each pair checked all exact decimal strings and the complete 10,080-minute response. The first call read the full range. The median of three subsequent comparisons fell from 220 to 43 ms for spot and 594 to 110 ms for perpetual.
- Server `ops/compare-cvd-refresh.ts` then compared successive actual checkpoints a minute apart with a fresh process for each market. The spot repeat measured 217 → 50 ms and perpetual 398 → 67 ms, including both metadata checks. Each repeat aggregated 1,440 edge minutes. All decimal rows, coverage, bucket values, revisions and watermarks matched. These are small serial comparisons on the staging x64 host with supplied live status. They exclude browser transport, queueing and drawing.
- `tests/cvd-repair.test.ts` covers proof bounds, corrections and revision deltas, concurrent part changes, missing metadata, misplaced data, ahead-of-checkpoint IDs, day rollover, coverage changes, late incremental updates and read failure. All ten focused CVD tests passed. Typecheck and production build passed.

### Approved private rollout

Server dev/main and both remotes aligned at `6384453ccdcbb63dffb5c7a707b5a1f806d154c5`. The complete server suite passed 2,304 with ten skips. The read-only comparison CLI also typechecked separately. The user explicitly approved two sequential private collector restarts with continuity checks.

Each staging image retains its prior service base. Baseline rebuilds matched both running server bundles byte for byte. Applied only the CVD change to spot `8a13e9d` and perpetual `370518de`, enabled `IQ_CVD_REUSE_CLOSED_DAYS=1`, and retained the stopped containers and their images. See JSON for bundle hashes, rollback names, timestamps and execution ID ranges. These are private image overlays. A future Compose recreation needs the matching image and flag. No schema, retention or historical data changes.

- Spot stopped at 06:23:51 UTC and returned live at 06:23:56. All 136 execution IDs across the stop were present exactly once. Checked again through 676 IDs after the first repeat repair. No reported gap.
- The first perpetual preflight found a busy query proxy and stopped before the switch. After the queue drained, perpetual stopped at 06:25:31 UTC and returned live at 06:25:57. All 324 execution IDs across the stop were present exactly once and the subsequent check covered 1,193. No reported gap.
- Pre/post checks matched 10,077 closed minutes on each market, excluding the moving edge and most recent two minutes. Both first post-switch reads used a full calculation. The next served refresh took 108 ms for spot and 117 ms for perpetual. Independent full projections at the same timestamps and IDs matched every bucket, unit, status, watermark and coverage field. This check excluded process-local revisions. The paired isolated comparisons above also checked revisions.
- The integrated private web release on 8443 → 4180 pairs `ebd6c322` with `6384453`. Previous port 4185 retains the visual release. The connector browser test and all three served map counts passed again. The light workspace opened in 271 ms, reloaded in 444 ms and panned in 312 ms.

### Remaining latency

Four served eight-panel runs started 85 seconds apart. Median first CVD content was 536 ms on open and 331 ms on reload. Both Binance models held points alongside rendered segments at 884 and 676.5 ms respectively. Median pan readiness was 301 ms. The first open encountered one OI 503, recovered on the same URL after 1,253 ms. No CVD HTTP failures. The previous loopback rounds and this served series differ in load and serving path. These small samples cannot establish a browser improvement from collector timings alone.

Spot snapshot responses completed 137–155 ms after navigation, well before the sampled first draw. Perpetual reads started 279–1,479 ms after navigation. Next trace study admission, panel construction and rendering after response delivery. Avoid increasing collector concurrency without checking capacity refusals. The 500 ms median first-content target remains open. No new Pi or laptop measurements.

One live readiness check remains unresolved. Run four reached ready on all eight charts at reload. At the final sample both 1m panels still had 1,000 bars and reported live with ready history, but the viewport reported loading. There was no timeout or HTTP failure. The run ended there, so subsequent recovery in that run is unknown. A separate 22.5-second observation sampled both panels every 150 ms across the next minute rollover. Both remained ready and advanced to 1,001 bars at 06:33:00.484 UTC. This did not reproduce the earlier condition.

## G08m · CVD first draw and minute rollover diagnostics · 19 December 2026

[Measurements and release manifest](g08m-performance.json). Frontend parent `097de8dd`, implementation `0f856726`, unchanged server `6384453`. Private diagnostics 8443 → 4181. Rollback is the G08l pair on 4180. No collector restart or change to subscriptions, storage, market calculations, period connectors or Liquidation Map in G08m.

### What changed

- In `src/chart/cvd-model.ts`, seek to the first changed timestamp once per source and advance through the sorted points. Full snapshots still rebuild the timeline. Carry stays inside the same anchor period. `src/feed/cvd.ts` prepares total and group membership once per projection, including event charts. Exact decimal addition, member order and missing-source semantics stay intact.
- In `src/feed/{worker,cvd-wire,client}.ts`, the incremental staging worker transfers large fixed-shape v1 snapshots in fresh Float64 buffers. Each point uses four numbers and four flags in a fifth slot. All series must qualify. Exact text, additional fields, native instruments, small batches under 256 points, deltas and denied transfer reservations retain the original clone path. The client restores the existing event shape before dispatch.
- Added suffix and wire tests in `tests/{cvd,cvd-wire}.test.ts` and an opt-in observation in `scripts/g08/{run.mjs,README.md}`. The two Vitest runs passed 2,798 default and 2,799 with release flags, with one expected failure each and six/five skips. Typecheck and production build passed, as did eight G08 runner tests, 22 Chromium tests (nine CVD, one CVD startup and twelve chart regressions) and eight pinned canvas comparisons.

### Controlled measurements

On the staging host (i5-13500, Node 22.23.4), alternating old/new code with three warmups and twenty timed samples per variant gave the following medians.

| Operation | G08l | G08m |
| --- | ---: | ---: |
| Clone or pack, transfer via structuredClone and unpack one 10,080-point snapshot | 6.204 ms | 0.427 ms |
| Update and derive after spot, then again after perpetual, 10,080 points each | 10.946 ms | 6.106 ms |

The first test excludes worker scheduling. The second uses daily BTC venue lines. Synthetic minutes 1–10,080 from 7 December UTC use base quantities `(23*n + 47*sourceIndex) % 257 - 128` and quote ×1024. All 32 old/new line comparisons matched across one/two sources, aligned/staggered missing rows, numeric/decimal text, venues/overlapping groups and BTC/USDT.

Four alternating loopback pairs used fresh Chromium 149 profiles at 1800×900, headless SwiftShader. The b runs used the prior release. The c runs used precompressed candidate assets with local stub metadata. Temporary worker and animation frame probes ran in both. The standard first-content sample polls for CVD segments about every 100 ms. “Both” also requires points in both Binance models. Neither proves presentation time or full financial coverage.

| Median ms | b open | c open | b reload | c reload |
| --- | ---: | ---: | ---: | ---: |
| Worker subscription sent | 261.5 | 277 | 118 | 119.5 |
| First frame observing derived total | 412 | 400 | 278.5 | 306.5 |
| First frame observing segments | 595 | 548 | 312 | 323.5 |
| Standard first CVD content | 602 | 530 | 333.5 | 338.5 |
| Both | 626 | 589.5 | 736 | 884.5 |
| Eight panels ready | 611.5 | 568 | 1,620 | 1,879 |

The faster isolated operations did not produce a consistent reload improvement. A control CVD retry and a candidate OI retry both recovered. One startup trace saw spot HTTP finish at 160 ms, subscription at 282 ms and segments at 508 ms. Panel construction and the wait from model readiness to rendering remain significant. These small live samples cannot attribute the full difference to the changes.

### Private staging

With the standard runner and `G08_CAPACITY=1 G08_PAN=1 G08_TRACE=1`, the light workspace opened in 264 ms, reloaded in 425 ms and panned in 295 ms. Three serial fresh-profile eight-panel runs without the temporary probes gave these medians.

| Median ms | Open | Reload |
| --- | ---: | ---: |
| First CVD content | 533 | 339 |
| Both | 710 | 654 |
| Eight panels ready | 1,181 | 1,834 |

Median pan readiness was 289 ms. No capacity refusals, retries or readiness issues were recorded by the standard eight-panel checks. All twelve initial CVD reads returned HTTP 200. Open spot responses finished at 115–183 ms and perpetual requests started at 400–685 ms. The initial 1m native candle upstream times were 1,520.4, 275.2 and 1,032.6 ms. Treat that variability separately from CVD rendering.

The additional `G08_BOUNDARY=1` run is excluded from those medians. A viewport can report loading when the local minute has advanced and one final closed candle is still awaiting stream confirmation. The existing native history code allows up to 350 ms from the boundary before issuing the fallback read under those conditions. Existing fake-clock tests cover confirmation, timeout, cancellation and older gaps. No readiness flags or gap handling changed.

Both 1m panels reproduced the G08l symptom twice on 19 December UTC. At 06:53:00.109 the viewport showed loading, at .262 it was ready and by .516 bar 1,001 was present. At 06:54:00.144 it showed loading, at .294 it was ready and by .649 bar 1,002 was present. History stayed ready and both feeds stayed live at every observation. No 1m HTTP read was recorded during the live phase. The measured 153 and 150 ms between samples are approximate. These recoveries are consistent with the live-edge grace period. They cannot establish what happened after the earlier G08l capture ended.

The served Liquidation Map check matched 7,540 fixed, 952 rolling and 1,208 adaptive cells with zero additional history requests on scale changes.

**G08 remains open.** Median first CVD content still exceeds 500 ms. Profile workspace construction and initial pane layout between subscription, derivation and first visible segments next. Track both markets and native price readiness independently. No new Pi or X280 measurements.

## G08n · Initial indicator header layout · 19 December 2026

[Measurements and release manifest](g08n-performance.json). Frontend parent `a0700ffe`, implementation `ac152ea6`, unchanged server `6384453`. Private diagnostics 8443 → 4185. Rollback is the G08m pair on 4181. No collector restarts or changes to stored data, subscriptions, financial calculations or the Liquidation Map.

### Scope and validation

The control Chromium CPU profile attributed about 129 ms to synchronous workspace restore, including repeated pane geometry reads while Dockview was still attaching panels. In `src/panel.ts`, reuse the layout frame already scheduled by subscribe during synchronous chart initialization. The guard applies only to incremental time candles without studies whose indicators consist entirely of CVD, raw OI, liquidations, daily VWAP or net positioning. Panels with a Liquidation Map and script studies retain their existing path. Subsequent header changes remain synchronous. Indicator creation and feed subscriptions proceed immediately.

`tests/browser/cvd-startup.spec.ts` holds back spot history while checking for the CVD header, controls, candle history and perpetual values. After releasing spot it checks for one header, visible controls, expected values and no duplicate snapshot reads. All 23 Chromium checks passed including CVD, pane layout, workspace restore and history regressions. Vitest passed 2,798 default and 2,799 release-flag tests with one expected failure each and six/five skips. Typecheck, production build, eight runner tests and eight pinned map comparisons passed.

### Six loopback pairs

Fresh profiles on the i5-13500, headless Chromium 149, SwiftShader, 1800×900. Both variants used compressed assets behind the same local proxy with live staging data. The b control used G08m and c used candidate assets with stub release metadata. Test order was b1 c1 c2 b2 b3 c3 with about 28 seconds between starts, then c4 b4 b5 c5 c6 b6 at 35 seconds. At the first animation frame observing panels the active indicator render counters summed to 26 for every control open/reload and seven for every candidate. These counters cover work before that sample, excluding later layout.

| Median ms | Control open | Candidate open | Control reload | Candidate reload |
| --- | ---: | ---: | ---: | ---: |
| CVD subscription | 285.5 | 270.5 | 115 | 114 |
| First frame observing CVD segments | 489.5 | 444.5 | 302 | 278 |
| Standard first CVD sample | 483 | 457.5 | 332 | 276.5 |
| Both Binance models with segments | 699 | 624 | 778 | 681 |
| All panels ready | 516.5 | 695.5 | 1,381 | 2,309 |
| Slowest initial native response upstream | 271.35 | 572.35 | 1,169.7 | 1,975.4 |

Median pan readiness was 308 vs 322.5 ms. The frame probe and standard 100 ms sampler run independently. Neither proves presentation time or full source coverage. First CVD improved in this sample, while whole-workspace readiness regressed. Native reads start before dock construction in `src/main.ts`. On reload the difference in median slowest native upstream time alone was 805.7 ms. The server serializes Binance REST calls behind a shared rate gate and uses a two-second native response cache. Live cache state and venue timing were uncontrolled.

All runs passed readiness checks. Three candidate reads received query-capacity 503s, one each for CVD, net positioning and raw OI. Each recovered on the same URL after 1,041, 1,512 and 1,192 ms respectively. Each overlapped outstanding native requests in the browser. No control refusals or second-round refusals. The browser does not observe collector slot occupancy. These results cannot isolate the cause of the refusals or establish a general workspace speedup.

### Private staging

The standard runner with `G08_CAPACITY=1 G08_PAN=1 G08_TRACE=1` recorded 300/676/311 ms for light open/reload/pan. Three fresh eight-panel runs measured first CVD at 488, 476 and 417 ms on open. Median first content was **476 ms open and 332 ms reload**. Both Binance models held points alongside visible segments after a median 713/534 ms, with a worst open of 1,814 ms. Median all-panel readiness was 524/1,418 ms. Pan readiness was 310, 379 and 796 ms. No readiness failures. Net positioning recovered from a reload 503 after 1,424 ms and raw OI recovered from an open 503 after 1,333 ms. The served Liquidation Map check matched 7,540 fixed, 952 rolling and 1,208 adaptive cells with zero extra history requests on scale changes.

**G08 stays open.** The three served opens met the 500 ms first-content target on this host. Neither full-source latency nor pan stability is settled. No new Pi or X280 measurements. Next isolate native candle request queue time, cache hits and collector admission during reload with matched cache conditions. Keep the existing venue rate and query limits, and check cancellation before increasing concurrency.

## G08o · Native request queuing and foreground qualification · 19 December 2026

**G08 remains open.** [Measurements and release manifest](g08o-performance.json). Frontend parent `7bea351d`, implementation `327adc25`, unchanged server `6384453`. Private diagnostics 8443 → 4180. Rollback is the G08n pair on 4185. The shipped changes measure the existing behaviour. No new collector concurrency, restart, cache policy, financial logic or Liquidation Map changes.

### Native admission experiment

`scripts/staging-static-server.mjs` now times native proxy entry to socket assignment in Server-Timing. This is included in upstream time, which ends at response headers. Collector total time includes venue waits. A fast collector response suggests cache reuse but does not prove a hit. `scripts/g08/run.mjs` records the new timing and optionally waits six seconds after the setup browser exits to reduce cache warming. See `scripts/g08/README.md` for flags. Added a proxy test using three simultaneous requests and two sockets.

Tested a disposable incremental worker change that admitted one latest native read per Binance market at a time, keeping historical pages independent. The worker counted queued demand for study admission. Ten focused tests passed including cancellation and failure release. The eight-chart loopback runs used the same proxy, precompressed assets, fresh headless profiles and four native intervals. The b control used G08n and c used candidate assets with a placeholder manifest. Order was b1 c1 c2 b2 with the six-second wait, then c3 b3 b4 c4 with ordinary setup. The first request start to last response completion includes client queuing.

| Native span in ms | Control | Serial candidate |
| --- | --- | --- |
| Open after setup delay | 1,918 / 1,170 | 1,178 / 1,173 |
| Open immediately after setup | 56 / 274 | 812 / 579 |
| Median of four reloads | 1,504 | 1,521 |
| Worst reload | 2,093 | 2,601 |

All 64 native bootstrap responses returned 200. No study refusals in either variant. Peak measured proxy wait fell from 1,273 ms to 0.7 ms. The candidate shifted waiting to the worker and could hold a cached interval behind a slow read. The immediate runs had different collector durations and uncontrolled cache state. There was no repeatable end-to-end benefit to justify that risk. Removed the experimental scheduler before release. The collector still serializes venue REST work and enforces the existing rate gate. Do not infer queue occupancy or exact cache state from response time alone.

### Private staging and verification

With `G08_TRACE=1 G08_CAPACITY=1 G08_PAN=1`, first CVD samples were 449/328 ms open/reload after the setup delay and 468/350 ms with immediate setup. Both sources took 2,018/533 and 468/739 ms. A perpetual CVD query encountered a 503 in the first run and recovered in 1,123 ms. In the second reload, the 1m bootstrap and a separate 1m page both returned 503. The bootstrap retry succeeded 2,644 ms later. The page had no same-URL success. Both 1m charts reached 1,000 bars and ready viewports by the final sample. We cannot assign these two native refusals to a particular admission layer from the available headers.

All-panel open/reload took 1,555/1,404 ms and 486/3,477 ms. Pan took 311 and 289 ms. The two served traces verify the timing fields and expose substantial variability. Typecheck and production build passed. Vitest passed 2,798 default and 2,799 release-flag cases, one expected failure each and six/five skips. All 24 runner/proxy checks, 23 Chromium regressions and eight pinned map comparisons passed. Served map counts were 7,540 fixed, 952 rolling and 1,208 adaptive with no extra history requests on scale changes.

### Fixed fixture qualification

1800×900, SwiftShader, time candles with Daily VWAP, 5,000 bars on each panel. The diagnostic fixture bundle used in the trial was byte-identical to the clean build after removing worker serialization. Each median covers five returns. Trials closed the original panels, returned to the saved workspace, checked exact bar counts, stable active subscriptions and model reservations and saw no history requests on resident motion.

| Host | One chart | Four charts | Eight charts | Eight-chart mount | First installation |
| --- | ---: | ---: | ---: | ---: | ---: |
| Headless i5-13500 Chromium 149 | 44 ms | 120 ms | 148 ms | 47.5 ms | 78.2 ms |
| Foreground Pi 5 Chromium 156 | 319 ms | 761 ms | 1,346 ms | 482.1 ms | 816.6 ms |

In a separate 60-return headless soak, all eight charts returned in 117–322 ms. Eight candle subscriptions and 20,480,000 reserved model bytes remained constant. Post-GC JS heap grew from 40,882,576 to 43,583,612 bytes. Backing storage was 3,092,224 then 3,088,607 bytes. A long-term JS heap plateau remains unverified.

Headless display-linked input p95 was 29.31 ms (274 of 300 presses). Foreground Pi on workspace 9 yielded 60 linked samples from 300 presses, below the required 100. Its all-press pointerdown EventTiming p95 was 41.72 ms, RAF interval p95 16.8 ms and longest recorded task 60 ms. These measurements cannot qualify presented input latency. The original workspace 3 was restored.

`scripts/g08/interaction.mjs` now supports up to three independent trace blocks. The extended Pi attempt lost foreground focus between blocks and was discarded. Workspace 3 was active on exit. During this attempt Pi temperature reached 82.9°C with `get_throttled=0x80008`. Recheck host conditions before comparing further runs.

The Pi fails the four- and eight-chart warm-return gate. At eight charts the median first installation already starts after the 500 ms deadline. A separate local CPU profile showed Dockview layout and geometry reads during restore. Reproducing the bottleneck on the target device requires a stable foreground session. The X280 was offline and this host has no foreground desktop display. The user requested that unavailable hardware be recorded as outstanding. No claim of G08 qualification.

## G08p · Native bootstrap recovery and cooled Pi retest · 19 December 2026

**G08 is incomplete.** [Measurements and release manifest](g08p-performance.json). Frontend parent `41824626`, implementation `c93b91b2`, unchanged server `6384453`. Private diagnostics 8443 → 4181. Rollback is the G08o pair on 4180. No new service, restart, data migration, financial change or Liquidation Map edit.

### First native bootstrap failure

The G08o native recovery took 2,644 ms. That capture did not retain the Retry-After header, so its eligibility is unknown. Both the history gateway and collector advertise one second on admission refusal. `src/feed/staging-service.ts` now allows the first failed native bootstrap to retry on the existing refresh tick at least one second after an HTTP 503 with exactly that header. The previous first delay was at least two seconds. Repeated failures retain exponential backoff. Other status codes, header values, older history pages and footprint requests retain their paths. No extra timer, fallback data or new success-path requests. `scripts/g08/run.mjs` records whether a 503 carried the one-second header.

- `tests/staging-service.test.ts` checks the eligibility matrix, shared retry, repeated failure, no premature snapshot and cancellation on last release. `tests/browser/native-reload.spec.ts` injects one local 503, checks identical URL recovery and verifies 1,000 candles with the expected closed value.
- Three controlled Chromium runs per release measured request-to-retry at 2,722 / 2,813 / 2,884 ms before and 1,858 / 1,834 / 1,845 ms after. Median improvement was 968 ms. These are isolated failure measurements.
- Typecheck and production build passed. Vitest passed 2,803 default and 2,804 flagged cases, one expected failure each and six/five skips. Eight runner tests, 24 Chromium checks and eight pinned canvas comparisons passed. Served map counts matched 7,540 fixed, 952 rolling and 1,208 adaptive cells with zero extra history requests during scale changes.
- Two fresh served eight-panel runs using G08o flags passed without refusals. With the setup delay, first CVD took 450/333 ms open/reload, both models 710/633 ms, all panels 1,323/1,584 ms and pan 325 ms. With immediate setup these were 573/344, 573/540, 598/1,858 and 292 ms. Neither live run exercised the retry. This pair does not establish a sustained sub-500 ms first-content median.

### Foreground retest and blockers

The user enabled the external fan. Pi 5 Chromium 156 SwiftShader, 1800×900, foreground i3 workspace 9, verified return to workspace 3. G08p and clean G08o fixture builds matched byte for byte. During the extended input test temperatures sampled 68.6–69.2°C and the run ended at 64.2°C. Status was `0x80000` at checks. The separate return test ended at 63.7°C.

- Fixed eight-panel interaction, three 300-press blocks. 46, 46 and 45 display-linked pairs, 137 of 900 total. Linked p95 **51.539 ms** and max 58.135 ms. The <50 ms target failed. All-press pointerdown EventTiming p95 was 36.865 ms, RAF interval p95 16.8 ms. Six long tasks lasted 51–74 ms. No history commands during input. The linked subset is sparse and does not establish physical display latency.
- Five 5,000-bar workspace returns per layout gave medians of **223 / 666 / 1,296 ms** for one/four/eight charts. All checks for subscriptions, reservations, retained bars and resident motion passed. Four and eight charts failed the warm-return budget. Cooling coincided with lower medians but host load was uncontrolled.
- Eight-chart median synchronous mount took 441.1 ms. The first 5,000-bar installation began at 699.3 ms and the last ended at 1,157.1 ms. Even eliminating installation time alone cannot meet this sample's deadline. Next isolate Dockview layout, chart construction and dispatch on a controlled foreground target before changing workspace lifetime or retention.
- Foreground comparison remains blocked by the offline X280 and unavailable desktop session. Per user direction those gates remain outstanding. Headless results cannot replace them. The Pi failures remain independent of missing hardware.

## G08q · Restore candle panels after dock positioning · 19 December 2026

**G08 stays open.** [Measurements and release manifest](g08q-performance.json). Frontend parent `b53f6528`, change `adf7b1c9`, unchanged server `6384453`. No changes to the worker, financial models, data, subscriptions or Liquidation Map.

### Decision

A foreground Pi CPU profile during an eight-chart return attributed about 45 ms to geometry reads while Dockview measured the floating overlay host, and 49 ms to position reads in frame callbacks. The cost includes pending browser layout. The independent panel renderer was preparing the contents before Dockview had positioned the slots.

In `src/panel.ts` a detached incremental time-candle panel with no scripts and either no indicators or only Daily VWAP stays out of layout through initialization. A microtask queues its reveal after Dockview schedules overlay positioning, in time for the frame paint. Feed work starts immediately. Disposal before the microtask skips registration and disposal before the frame cancels it. Already attached panels, footprint, event bars and charts with other indicators keep the original behaviour. Disable incremental charts to restore the previous path.

- Revealing in the microtask alone reduced Pi mount time from 250 to 220 ms but delayed readiness from 712.5 to 736.5 ms. Rejected.
- A preliminary first-frame reveal improved readiness from 722 to 676 ms. Moving the layout guard late in initialization then measured 714.5 to 728.5 ms. Kept the early guard with frame cancellation and tested again in paired blocks. Exploratory runs were separate browser launches with six or ten returns per build. Host load varied.

### Paired results

`G08_PAIRED=1 node scripts/g08/retained.mjs` now supports matched fixture builds on loopback ports 4173 (control) and 4174 (candidate). See `scripts/g08/README.md`. A temporary copy of the same probe selected these ports for the Pi run. The checked-in version also asserts a populated draw on every chart. One browser per host, fresh page per block, five returns each in control/candidate/candidate/control order. All 40 samples had eight populated draws, eight candle subscriptions, 5,000 bars per chart and no history requests on resident motion. Both hosts used 1800×900 SwiftShader. The Pi 5 ran foreground Chromium 156 on workspace 9 and returned to workspace 3. Temperature was 55.4°C before and 59.8°C after the paired test. The i5-13500 ran headless Chromium 149.

| Median ms | Pi before | Pi after | i5 before | i5 after |
| --- | ---: | ---: | ---: | ---: |
| Synchronous mount | 242.8 | 204.2 | 48.85 | 43.1 |
| First snapshot installation begins | 420.25 | 381.9 | 74.3 | 73.7 |
| Last installation ends | 610.5 | 577.8 | 117.4 | 114.3 |
| Last chart submits its first populated draw | 746.85 | 691.85 | 125.75 | 129.75 |
| All models ready | 740.5 | 719.5 | 150 | 148 |

Pi readiness block medians were 751, 695, 756 and 701 ms. The pooled readiness improvement was modest and individual blocks overlapped. The headless last draw regressed by 4 ms. Ready polling and first draws are independent. Neither measures physical presentation. These ten returns per build do not qualify a p95. The Pi still exceeds the 500 ms gate before all snapshots finish installing. Next profile the gap between mount and first installation and the repeated installation/draw work. The previous Pi input failure and missing desktop/X280 receipts remain open.

A separate 60-return headless candidate soak measured 123–163 ms with a median of 132 ms. Eight candle subscriptions and 20,480,000 reserved model bytes remained constant. Post-GC JS heap grew from 40,885,376 to 43,591,628 bytes. The sample does not establish a long-term heap plateau.

### Validation

`tests/browser/workspaces.spec.ts` now disposes a panel during same-task restore, withholds snapshots and verifies the surviving panel has a visible toolbar, a sized plot and an empty draw before releasing data. Both Vitest configurations passed (2,803 default, 2,804 flagged, one expected failure each and six/five skips). Typecheck, production build, eight G08 script tests, eight pinned map comparisons, 24 staging-mode Chromium checks and 16 fixture workspace/tab checks passed.

Private release 8443 → 4185. Rollback is the G08p pair on 4181. Two eight-panel runs with G08o flags passed without capacity refusals, retries or readiness issues. With delayed setup, first CVD content took 421/328 ms open/reload, both models 810/728 ms, all panels 1,287/1,364 ms and pan 314 ms. Immediate setup measured 458/350, 531/1,035, 649/1,389 and 292 ms respectively. The live layout mixes eligible and ineligible panels and includes variable upstream times. These runs check deployment and cannot isolate a CVD speedup. The served Liquidation Map reproduced 7,540 fixed, 952 rolling and 1,208 adaptive cells with zero extra history requests during scale changes.

## G08r · Daily VWAP replay on workspace return · 19 December 2026

**G08 stays open.** [Measurements and release manifest](g08r-performance.json). Frontend parent `140830ac`, change `918a573f`, server unchanged at `6384453`.

### Decision

Five instrumented foreground Pi returns on a disposable control build put the first worker post at 24–39 ms and its main-thread handler at 380–448 ms. The third trace included about 51 ms of layout and 28 ms of major GC between workspace mount and first installation. Batching toolbar geometry reads in a shared observer did not bring the first installation forward (386.45 → 393.75 ms in a separate paired trial). Discarded that prototype.

In `src/indicators/daily-vwap.ts`, store copied candle fields alongside the corresponding accumulated state. Compare fields directly and compact surviving naked levels in order in a private working array. Copy the levels before processing the provisional wick so a correction can restore them. This avoids separate input arrays and a filter allocation per candle. The shared candle-based calculator uses this representation in both flag modes. The execution-backed source, thresholds, weighted arithmetic, UTC resets, worker, chart scheduling, subscriptions and Liquidation Map are unchanged.

### Paired results

Same fixture and flags as G08q. Run `G08_PAIRED=1 node scripts/g08/retained.mjs` with control on loopback 4173 and candidate on 4174. ABBA, five eight-chart returns per block, 5,000 candles with Daily VWAP per chart. Pi 5 8 GB Chromium 156 foreground on workspace 9, restored workspace 1 (57.6–60.4 °C endpoints). Headless i5-13500 Chromium 149. Both 1800×900 SwiftShader. Median milliseconds across ten returns per build.

| Metric | Pi control | Pi candidate | Headless control | Headless candidate |
| --- | ---: | ---: | ---: | ---: |
| Mount | 214.1 | 215.15 | 41.4 | 39.0 |
| First installation starts | 396.1 | 410.95 | 69.3 | 67.1 |
| Total Daily VWAP work | 26.0 | 17.1 | 7.9 | 7.5 |
| Total installation work including VWAP | 102.65 | 80.4 | 27.3 | 28.05 |
| Last installation ends | 604.15 | 595.75 | 107.95 | 107 |
| Last first populated draw submitted | 718.1 | 710.15 | 115.6 | 115.1 |
| All models ready | 730.5 | 729.5 | 141 | 141 |

Installation and VWAP totals are nested. The Pi readiness block medians were 713, 701, 760 and 748 ms. The calculator improvement does not establish an overall readiness improvement. Headless installation work rose 0.75 ms. The probe observes JS submission and separately polls readiness. Neither measures physical presentation. A 60-return headless candidate soak measured 127–211 ms (median 142.5). Eight candle subscriptions and 20,480,000 reserved model bytes remained constant. Post-GC JS heap rose from 41,351,204 to 44,059,680 bytes, insufficient evidence of a plateau.

### Validation

`tests/daily-vwap.test.ts` covers multiple levels disappearing and reappearing, earlier result stability and append after a corrected wick. A separate local comparison against the parent matched all 240 steps across three price sources and 60, 300, 3,600 and 43,200 second intervals. Compared points, levels, developing time split and work counters after snapshot, repairs, wick changes, append, gap, invalid input, truncation and reset.

Both Vitest configurations passed (2,804 default, 2,805 flagged, one expected failure each and six/five skips). Typecheck and production build passed with a chunk size warning. Eight G08 runner tests, eight pinned canvas comparisons, 24 staging-mode Chromium checks and 18 fixture browser checks passed, including both Daily VWAP cases.

Private staging 8443 → 4180, rollback G08q on 4185. Two eight-panel runs with G08o flags reported no readiness issues. With delayed setup, first CVD content took 465/338 ms open/reload, both models 733/727 ms, all panels 1,423/1,381 ms and pan 305 ms. Immediate setup measured 625/328, 625/1,827, 684/1,380 and 310 ms respectively. The second reload saw one raw open interest query refusal and successful retry after 1,154 ms. Its perpetual CVD request started at 1,585 ms. Panel readiness can precede both CVD models. Six/eight aborted requests were recorded across phases. These variable live runs do not isolate replay savings. Served Liquidation Map validation reproduced 7,540 fixed, 952 rolling and 1,208 adaptive cells with zero extra history requests during scale changes.

The 500 ms Pi return target, previous Pi input miss and unavailable foreground X280 and desktop measurements remain open. Next isolate the browser's first resize and paint across the eight chart canvases before changing workspace restoration. Monitor query refusals separately from client work.

## G08s · Workspace control initialization · 19 December 2026

**G08 stays open.** [Measurements and release manifest](g08s-performance.json). Frontend parent `b3e43eab`, test corrections `64ab5e7c`, implementation `c20ef798`, unchanged server `6384453`.

### Decision

In a disposable headless probe, wrapping ResizeObserver and canvas size setters before navigation showed 16 width and 16 height assignments across eight panels before the first installation in the sampled return. The chart-stage callbacks took about 0.7 ms combined. This excludes browser layout and compositing. No change to canvas sizing or the renderer. The same probe counted 24 footprint-control calls and 40 drawing-object renders across the return. The closed market and placement dialogs contained 31 and 32 descendants per chart.

- In `src/panel.ts`, create each of these dialogs on demand, reuse it and dispose it with the panel. Market discovery still starts on open. The market, selection and pane choices come from the current panel.
- Only during synchronous initialization of detached incremental time-candle panels with no scripts and no indicators other than Daily VWAP, reuse the interval selector's initial synchronization and populate tree rows once after provider registration. Capability notifications still refresh independently. Catalog reconciliation and persistence remain synchronous.
- The standalone dialog trial advanced median first installation on Pi from 430.5 to 402.35 ms but overall readiness moved from 773 to 804 ms. Tested the combined change separately. No financial, worker, subscription, persisted format or Liquidation Map changes.

### Paired results

G08r fixture, flags and machines. Eight visible panels with Daily VWAP and 5,000 candles each. Run `G08_PAIRED=1 node scripts/g08/retained.mjs` with control on loopback 4173 and candidate on 4174. Five returns per block. Pi 5 8 GB Chromium 156 foreground 1800×900 SwiftShader on workspace 9, restored workspace 1. ABBA then BAAB using the same bundles and a temporary copy of the runner with the port order reversed. Endpoints 59.3 → 62.6 and 58.7 → 62.0 °C. Headless i5-13500 Chromium 149 SwiftShader ABBA. Median ms, 20 Pi and 10 local returns per build.

| Metric | Pi control | Pi candidate | Headless control | Headless candidate |
| --- | ---: | ---: | ---: | ---: |
| Mount | 221.9 | 206.45 | 39.7 | 36.05 |
| First installation starts | 400.5 | 362.9 | 68.3 | 64.8 |
| Last installation ends | 612.5 | 593.05 | 104.55 | 104.4 |
| Last first populated draw submitted | 727.45 | 712.15 | 112.05 | 112.0 |
| All models ready | 743.5 | 722 | 135.5 | 136 |

Pi readiness block medians were 767, 792, 705, 752 then 719, 750, 696, 692. The first order alone regressed by 10 ms. Installation work itself rose from 95.35 to 100.9 ms pooled. The consistent benefit across machines was earlier setup. Readiness is noisy and last draw measures JS submission. A separate 60-return headless candidate soak measured 120–204 ms (median 129.5), stable eight candle subscriptions and 20,480,000 reserved model bytes. Post-GC JS heap rose from 41,295,188 to 43,946,508 bytes. A long-term plateau remains unproven.

### Validation

Typecheck and production build passed with a chunk size warning. Both Vitest configurations passed (2,804 default, 2,805 flagged, one expected failure each and six/five skips). Eight G08 runner tests, eight pinned map comparisons and 24 staging-mode Chromium checks passed.

All 32 unique fixture browser cases passed across preview and Vite development server. Initial preview had 28 passes and four failures. Two tests imported TypeScript modules and needed the dev server. Two stale assertions also failed on the parent. Updated `custom-time-aggregation.spec.ts` to check a supported 7m Totals pane and exactly one added subscription per the compatibility audit, and `object-tree.spec.ts` to check current drawing action labels from the journal bridge. Both passed on parent and candidate previews. All 12 dev-server cases passed including the imports. Extended `composition-market-switch.spec.ts` and `composition-orphan-pane.spec.ts` to check no dialog before use and one after repeated operations.

Private staging 8443 → 4181, rollback G08r on 4180. Both eight-panel runs finished without unresolved readiness errors. With delayed setup, first CVD content took 418/340 ms open/reload, both models 1,115/533 ms, all panels 1,912/1,390 ms and pan 301 ms. Immediate setup measured 570/328, 570/1,730, 600/2,388 and 300 ms respectively. Eight requests aborted across phases per run. These are live observations with variable upstream timings.

The second reload returned HTTP 503 with one-second retry instructions for raw open interest and 1m native candles. The native response recorded 775.6 ms queue time and 776.2 ms upstream time. Successful retries followed after 1,060 and 1,366 ms respectively. The second CVD market request began at 1,590 ms. Investigate overlapping reload reads and backend admission next, preserving recovery and capacity limits. Served Liquidation Map validation reproduced 7,540 fixed, 952 rolling and 1,208 adaptive cells with zero extra history requests during scale changes.

The 500 ms Pi return target, previous Pi input miss and unavailable foreground X280 and desktop measurements remain open.

## G08t · Collector admission during restore · 19 December 2026

**G08 stays open.** [Trial receipts and current private release](g08t-performance.json). Frontend parent `e5d06732`, diagnostics `2c4652b2`, server parent `6384453`. Rechecked the active G08s frontend (`c20ef798` on 4181), gateway base `8a13e9d` on 18911 and perpetual collector base `370518de` with the G08l CVD overlay. The manifest identifies paired source revisions. It does not imply a full server rebuild.

### Diagnosis

The previous G08s second reload captured `capacity:true` directly from both HTTP 503 bodies. Both were collector query refusals, including the 1m read previously summarized as unknown. The native proxy wait of 775.6 ms is included in 776.2 ms upstream time. It is not evidence that Binance took 776 ms for the rejected request. The collector admits HTTP only while fewer than three slots are occupied, including stream or health work. Replay can use the fourth slot. Exact occupants at the time of those refusals are unknown. `scripts/g08/{run.mjs,overnight.mjs,overnight.test.mjs,README.md}` now include native refusal classification, direct response evidence and admission timings when present.

### Rejected frontend trial

A local instrumented worker command trace saw positioning subscribe, unsubscribe, subscribe on each eight-panel open and reload. The candidate kept the last token in a microtask, flushing before any viewport command. It avoided transient subscription work but also changed ordering relative to other studies. The full comparison does **not** justify shipping that change. Restored `src/feed/client.ts` and the candidate-only tests. No new frontend runtime deployed.

Loopback staging proxy on 15883, precompressed G08s production assets versus the disposable client change, same private upstreams. Chromium headless, fresh profiles, eight panels, G08s full pan, capacity and trace flags. A temporary Worker.postMessage probe logged positioning command types and relative times. Trials b0 c0 c1 b1 used immediate setup and b2 c2 c3 b3 waited six seconds after setup. b is control, c is candidate. The placeholder local manifest was not deployed. Each row pools four opens and four reloads per variant.

| Metric | Control | Candidate |
| --- | ---: | ---: |
| Positioning subscribe or release commands | 24 | 8 |
| Positioning requests dispatched during open/reload | 14 | 7 |
| Cancelled positioning requests in those phases | 6 | 0 |
| Collector query refusals across studies | 3 | 4 |
| Median first positioning content, ms | 586.5 | 990 |
| Median first raw OI content, ms | 537.5 | 1,194 |
| Median readiness, ms | 1,360 | 1,735 |

All seven refused reads later returned 200 on the same URL within the same navigation after 1,058–1,448 ms. All eight runs met the runner readiness checks. Counts exclude positioning polls dispatched after readiness. Variable cache warmth, venue latency, host load and small samples preclude attribution of the timing regression to command ordering alone. Candidate validation passed typecheck, production build, 2,806/2,807 Vitest tests default/flagged, 25 browser checks and eight pinned map comparisons. Nine G08 script tests passed after reverting the trial.

### Server candidate

In `src/query-admission.ts` and `src/server.ts`, opt in with `IQ_CHART_QUERY_WAIT=1`. Up to two native candle, net positioning, raw OI or CVD GET requests can wait up to 200 ms before executing. The queue holds no query slots. Releases promote in arrival order only when the original admission check passes. Disconnects remove waiters. Expiry or overflow returns the existing 503 and one-second retry instruction. No changes to the HTTP ceiling, replay reserve, heatmap limits, venue cadence, financial calculations or storage. The default remains immediate refusal.

Six focused `tests/query-admission.test.ts` cases passed. In a separate local HTTP harness, occupy three HTTP slots plus one replay, issue one candle and one OI GET, release one HTTP slot after 45 ms and replay 20 ms later. No query began while replay still occupied the third slot. Immediate mode returned two 503s. With waiting enabled, both returned 200 after 73/86 ms including 12 ms of simulated query work each. Peak active count during those queries was three and all slots drained. This synthetic check cannot establish a staging speedup.

Private staging preflight with the revised diagnostic runner against the unchanged G08s deployment took 1,414/1,413 ms to readiness on open/reload and 292 ms for pan. First CVD content arrived after 519/332 ms and both markets after 1,210/728 ms. No HTTP 503 or readiness issues were reported in this run. Contention remains intermittent.

Server revision `708d4577d79f1635fa4f97551836de920e12ab46`. Server typecheck and build passed. A local rebuild of the G08l perpetual overlay matched the active bundle byte for byte (`36f8356509d173cf2de7d604445b9ac7e25153a368ab623d18eafd6af5cf2b59`). Replacing only the admission and server modules yielded syntax-checked candidate `6362bc1076236bf4063933a830f1dca9d88db2ebfc439f57db09555a7f81b3e1`.

The full server suite passed 2,308, skipped 10 and failed zero. Both repositories' dev and main branches include the passing changes. The locally built perpetual image `iqterminal-g08t-server:708d4577-370518de` (`sha256:ac096600a6a2601f16b8db4ccb8d8c906470ea97f0583ed32e51f43ecf33602e`) passed a network-disabled, read-only Node syntax check. The unchanged running image `sha256:e9c897f37eae60bdd39190bd1110f9b3dbec7d64393a87a0b352f7c7823592ab` was healthy with zero restarts.

**Before the trial** — Approval requested for one private perpetual collector trial. No collector was restarted and waiting is not active. After approval, recheck health and image identity, retain rollback, verify contiguous execution IDs and unchanged closed CVD minutes across the switch, then repeat paired startup and reload observations including admission wait and retries. The prior Pi return and input misses and missing foreground X280 and desktop receipts remain open.

### G08t approved private trial, 19 December 2026

[Deployment and browser evidence](g08t-trial.json) records the unchanged frontend manifest and the separately deployed perpetual overlay. After approval, switched only the private Binance perpetual collector to the candidate image above with `IQ_CHART_QUERY_WAIT=1` and `IQ_CVD_REUSE_CLOSED_DAYS=1`. Verified the running bundle digest. Preserve the image and both flags if recreating with Compose. For rollback stop the replacement first, restore retained container `iqterminal-server-g08t-rollback-80895c7ba14a` as the sole writer and repeat continuity checks. Spot, historical storage and public services were unchanged.

Stop began at 08:56:11.277 UTC. Live collection resumed by 08:56:36.917 and health passed by 08:56:48.052. All 853 execution IDs across the switch were distinct and consecutive. The follow-up verified all 4,222 IDs from 3639487853 through 3639492074 inclusive with unchanged gap records, no queue overflow and zero restarts. Base and quote CVD matched for 10,078 shared minutes excluding the latest two. Snapshot latency was 22 ms before, 427 ms cold and 23 ms warm.

Compared four eight-panel Chromium opens and four reloads per version via loopback, two immediate pairs and two pairs six seconds after seeding. Times are medians in milliseconds.

| Observation | Previous control | Trial |
|---|---:|---:|
| Open ready | 923.5 | 987 |
| Reload ready | 2081.5 | 1484 |
| Pooled ready | 1360 | 1352.5 |
| Both CVD markets | 931.5 | 632 |
| Native request span | 1178 | 1181.5 |
| HTTP 503 count | 3 | 0 |
| Cancelled positioning reads | 6 | 6 |

Live windows and caches differed. No measured trial admission reached 1 ms in those eight navigations. The observations do not establish a causal speedup. Two additional private HTTPS pairs reached readiness in 1306/1381 and 604/1384 ms. One CVD request waited 3.12 ms and returned 200. All twelve trial navigations passed readiness without a 503. Four simultaneous HTTPS reads (1m and 5m candles, perpetual CVD and observed OI) returned 200 with a maximum wait of 7.29 ms on 5m. The protected map browser test passed in 6.7 s with zero additional history requests on mode changes.

Pan readiness took 838/303/295/308 ms via loopback and 657/314 ms over HTTPS. The slowest two coincided with one and two aborted 5m page requests respectively after HTTP 200 headers, with server totals of 802 and 273/275 ms and admission of only 0.02 ms each. Trace page cancellation against viewport changes and tile coverage next, before changing concurrency. Keep the bounded trial enabled on private perpetual only. G08 remains open for the Pi return and input misses and outstanding foreground X280 and desktop measurements.

### G08u consecutive left-edge history reads, 19 December 2026

**Correction to G08t.** Chromium reported aborted requests after HTTP 200 headers, but worker diagnostics recorded successful decodes of 1,000 candles each for t0 and both served1 pages. The chart reached the exact 110-slot target. Browser transport flags alone cannot establish discarded work. The reproducible delay came when a second drag step followed a completed read. A new padded start bypassed the perpetual collector's two-second, exact-key cache.

Frontend `0c69806492eac035f42b88ba1e6e66cbf04eb1ad` changes `src/feed/native-candle-history.ts` and its unit tests. For overlapping leftward edge drags inside the previous page, keep its start for at most one second after a dense, closed prefix arrives. Repeat reads do not extend the deadline. No retained OHLC, additional requests, wider displayed ranges or inferred coverage. Every reply still passes normal identity, ordering, revision and closed-row checks. Archive reads are excluded. Explicit retry and disconnect clear the deadline.

**Reproduction.** See `scripts/g08/README.md` and the opt-in split drag in `scripts/g08/run.mjs`. [Browser evidence](g08u-pan.json) includes the private staging host's headless Chromium 149 measurements, 1800 × 900 with SwiftShader. Alternated previous G08t control build (b) and candidate (c) through loopback port 15883, eight panels, tracing and capacity diagnostics, two 40-bar movements. A temporary runner waited up to two seconds for the first 40 bars. The committed diagnostic fails explicitly if this deadline is missed. All six reached 110/110 with two page reads, no timeouts or 503s.

| Median ms across three runs each | Control | Candidate |
|---|---:|---:|
| First page, browser | 291 | 283 |
| Second page, collector | 270.60 | 1.17 |
| Second page, browser | 287 | 7 |
| Whole split pan | 623 | 347 |
| Open ready | 690 | 558 |
| Reload ready | 1382 | 2982 |

Control second reads changed the page start by 40 slots each time. All three candidate pairs retained identical starts. The timing is consistent with cache reuse. It does not directly count venue calls. Whole pan times were 590/1105/623 versus 821/347/344 ms. Live venue and host load varied, including concurrent validation during part of the trial. The first candidate lost time on the first read. Reload was also slower in two trials, with up to 2,012 ms collector total and 2,015 ms proxy queue on different unpaged native requests. The optimisation applies only to paged reads. No general startup improvement established.

Validation passed 58 focused tests, typecheck, production build, full Vitest (2,811 passed, one expected failure, five skipped), and 14 Chromium regressions covering native history, reload, capacity recovery, map loading, gestures and restored workspaces.

**Private staging.** Deployed frontend only on port 4185 with the previous release retained on 4181. Manifest references server `708d4577`. The active perpetual collector remains the G08t overlay, healthy with zero restarts. Fixed-range map acceptance passed in 6.2 seconds with 7,540 fixed, 952 rolling and 1,208 adaptive cells and zero extra history requests per mode. No map changes.

On served HTTPS the split drag took 337 ms, including 7 ms for the second page (0.77 ms collector). The ordinary eight-step rapid drag took 287 ms with one page. Both reached the correct 110/110 viewport, no 503s or timeouts. Open/reload took 554/1409 and 663/1867 ms respectively. These small headless samples do not qualify foreground latency.

**G08 stays open.** Next separate the collector's serial Binance wait and venue fetch time on native bootstrap misses before considering any concurrency change. The previous Pi warm return (722 ms) and linked input p95 (51.539 ms) still miss their budgets. No new foreground measurements on Pi, X280 or desktop.

### G08v Binance queue diagnostics and duplicate reads, 19 December 2026

**Acceptance blocked by a live financial discrepancy.** See the [decision record](g08v-rollover.md) and [bounded evidence](g08v-evidence.json). On unchanged private staging, native five-minute and one-minute REST candles were labelled closed with inconsistent prices and volumes around rollover. The final stream event disagreed with the +3.5 s REST sample at two one-minute boundaries. This predates the candidate. Keep duplicate sharing disabled until the separate finality decision, validation and restart approval.

**Sources and scope.** Started from frontend `87e3b2c0` and server `708d4577`. Frontend `0ebe0dcd` includes the new G08 read timing parser, unit checks, one-minute/five-minute rollover probe, runner and documentation. No UI bundle changes. Server `8f48c3a6d9ba1fbeb67ba3f328dbaa6f122a07ea` touches `src/server.ts`, `src/native-candle-reads.ts` and `tests/native-candle-reads.test.ts`. On successful v1 native reads, measure the wait behind other requests, pacing or cooldown, fetch through headers and JSON body read separately. Label cache, venue and shared responses. `IQ_NATIVE_SHARE_READS=1` would allow identical concurrent misses to share one result. Default off. Keep the two-second cache TTL, eight-request venue bound, 300 ms start spacing, exchange rate controls and HTTP/replay limits unchanged. No projected improvement for four distinct cold intervals from sharing alone.

**Control.** Eight-panel private Chromium trace with the updated runner on deployed G08u reached open/reload in 659/1431 ms and 110-slot rapid pan in 327 ms without phase timeouts or page errors. In a separate overlapping HTTPS burst the two 5m reads consumed 517 and 789 ms of collector time. The 1m request waited 442 ms for a proxy socket. All 999 previously closed rows agreed in that non-boundary pair. The existing collector cannot attribute venue stages. This control ran during local validation.

**Local experiment.** Exercised the native endpoint branch and serial venue function against a loopback HTTP stub, 60 ms response delay, simultaneous 5m/5m/1m reads followed by a warm 5m read. Disabled vs enabled upstream calls were 3 vs 2. Completion of the 1m request moved from 665 to 363 ms. The duplicate joined for 74 ms. Verified closed status, quote volume and later cache hit. This demonstrates a mechanism on an isolated fixture. It is not a measured staging improvement.

**Release boundary.** Private HTTPS still serves `0c69806492eac035f42b88ba1e6e66cbf04eb1ad-708d4577d79f1635fa4f97551836de920e12ab46-diag` with the G08t collector. Reproduced its running overlay bundle `6362bc1076236bf4063933a830f1dca9d88db2ebfc439f57db09555a7f81b3e1` byte for byte before replacing only the server and native read modules. Candidate bundle `ed1aa869253f1c0151e2f13bcc0dbe2cd2368fb52ebebb8809c0fd3137dac15f` in local image `sha256:a970a899bcae7993f1dc877ccb34beccf46e8fc945f21e19f57e9ebb6778dfc9` passed network-disabled read-only syntax verification. It contains no rollover fix. No restart, deployment, history rewrite, map or source assignment changes.

**Validation.** Server typecheck and build passed, 13 focused tests passed and the full suite passed 2,313 with 10 skipped and no failures. The 11 G08 runner checks and 67 frontend native history and trace tests passed. The private rollover check failed on the existing discrepancy as recorded above. Both repositories' dev and main include the diagnostic changes. G08 remains open for financial resolution, staged performance acceptance and the prior Pi, X280 and desktop gates.

### G08w native candle finality and shared reads, 19 December 2026

Approved after the G08v decision record. Started from aligned frontend `61dd28f5` and server `8f48c3a6`. No historical rewrite, collector cadence change, new persistent store or map calculation/display change.

- Server `91c2a3bb` in `src/native-candle-reads.ts`, `src/server.ts` and `tests/native-candle-reads.test.ts` partitions the cache and pending read by candle interval boundary. On every delivery, including a cache hit or join, compare native stream finals by timestamp, exact OHLC, base volume and quote volume. A disagreement keeps the REST value provisional. No stream prices are copied into REST. Without a stream final, a recent REST row needs the adjacent successor and elapsed end time. The last row of an explicitly paged 1,000-row historical response may still close when it predates the latest elapsed interval. An unpaged stale tail has no such exception. This preserves deep pagination without trusting wall clock alone for the latest close.
- Frontend `f3820bb4` in `src/feed/staging-service.ts` distinguishes a recent final exchange event from a local REST receipt timestamp. A recent final wins both arrival orders, including retries. Older exchange events and reopening a closed bar remain rejected. Historical REST repairs outside the recent interval remain possible. Added service and native reload browser tests. In `scripts/g08/native-rollover.mjs` and the runner README the +3.5 s sample may still be provisional, and two later observations must agree with the stream and be separated by more than the cache lifetime.
- Four additional cases in `tests/browser/native-candle-history.spec.ts` failed on both G08u and the candidate. Startup deliberately clears absolute ranges. Commit `07afbabd` exercises the existing panel reopen path, checks the current Candle history label and gates initial bootstrap so the unrelated startup panel cannot populate the fixture cache. All six cases passed on G08u and twice on the candidate. No production restore changes.
- Typechecks and builds passed. Frontend flagged Vitest passed 2,814 with one expected failure and five skips. 125 focused tests, 11 runner checks, 14 Chromium regressions and the new finality correction browser case passed. The six native history browser cases overlap the 14 by two. Server focused tests passed 18. The full server suite was launched before restricting the capped-page exception to explicit pages. The final restriction was separately checked with focused tests, typecheck and rebuild.

**Private rollout.** Both dev and main were aligned and pushed. The full server suite passed 2,318 with 10 skips and zero failures. [Manifest, continuity, timings and rollover observations](g08w-evidence.json) record the frontend release on private HTTPS port 8443 (local 4180, previous 4185). Only the private perpetual collector restarted. Rebuilt G08t baseline digest `6362bc1076236bf4063933a830f1dca9d88db2ebfc439f57db09555a7f81b3e1` byte for byte before replacing the native reads and server modules on the existing perpetual overlay. Verified running SHA-256 `38993e5fcd450011fde461eb0c777db3222af80475cd62c20ecd63adb59b6ff2`. Preserve the overlay, `IQ_NATIVE_SHARE_READS=1`, `IQ_CHART_QUERY_WAIT=1` and `IQ_CVD_REUSE_CLOSED_DAYS=1` when recreating the service. For rollback stop the replacement first and restore the retained, stopped `iqterminal-server-g08w-rollback-c237abdb3f41` as sole writer with the same continuity checks. That image predates the finality correction. Spot retained the original container and start time.

Stop began at 10:08:15.642 UTC. Live by 10:08:40.927 and healthy by 10:08:51.564. Verified 159/159 distinct consecutive execution IDs across the switch and unchanged gaps. Base and quote CVD matched for 10,078 shared minutes excluding the latest two. The fixed map test passed in 6.4 s with 7,540 fixed, 952 rolling and 1,208 adaptive cells, no extra history reads per mode.

**Measured admission.** Two simultaneous 5m reads plus a staggered 1m request and subsequent warm 5m read used two venue calls. The duplicate joined for 269.81 ms. Both 5m responses were identical with 999 common closed rows. The last initial response completed at 633 ms versus 1,132 ms in the G08v overlapping control. Venue times and loads differ. This shows sharing, not a general latency guarantee. The split-pan eight-panel reload had four distinct venue reads with 258–261 ms through headers, up to 300 ms of collector FIFO wait, 40 ms of pacing and 569 ms of proxy socket wait. These are separate stages, with socket wait already inside upstream duration. Keep the existing Binance pacing and recovery limits.

**Rollover acceptance.** Both control runs crossed the boundary and failed on conflicting closed observations. Both deployed runs crossed the boundary, kept every mismatching early sample provisional and passed the two independent later reads against the final native stream event. OHLC and both volume fields were compared without rounding. The table shows base volume only. These are individual live boundaries on different candles, not a population estimate.

| UTC boundary | Interval | Early REST samples (BTC) | Final BTC | Outcome |
|---|---|---|---:|---|
| 10:01 | 1m | 74.713, 77.728 | 78.292 | Control incorrectly closed |
| 10:05 | 5m | 247.121, 247.121, 247.121 | 247.817 | Control incorrectly closed |
| 10:10 | 5m | 365.36, 365.196 | 365.92 | Provisional until agreement |
| 10:11 | 1m | 47.210, 47.110, 47.252 | 47.294 | Provisional until agreement |

Rechecked 1,673 consecutive execution IDs (3639541976–3639543648 inclusive) with no duplicates, gap changes, queue overflows or automatic restarts. Eight-panel headless Chromium on private HTTPS reached 110/110 for split and rapid pans in 382/293 ms, with 571/613 ms opens and 1380/1394 ms reloads. No phase errors, timeouts or 503s. First split backfill used the venue and the second was a confirmed cache hit.

**G08 stays open.** No new foreground Pi, X280 or desktop qualification. Four distinct cold native intervals still serialize. Next measure how much of first useful display depends on waiting for all four and test independent panel readiness before considering any exchange pacing change. Spot did not restart or receive the collector overlay. The finality checks cover the recent native stream window. No retroactive certification of older history.

### G08x restore the focused chart first, 19 December 2026

**Finding.** Charts already become usable independently. On G08w the fourth group in the eight-panel layout waited for three unrelated Binance intervals because native restores followed grid traversal order. The all-panel readiness condition in the runner did not gate the UI.

From aligned frontend `0849d4cf`, implementation `5b9036e3` in `src/feed/restore-bootstrap.ts` moves the active tab of the saved active group to the front of the existing eight-view admission list. Other views keep their relative order. No change to layout, hidden tabs, number of reads, retries, visibility gates, price calculations or finality. A missing or out-of-budget group leaves ordering alone. No server changes, exchange pacing changes or collector restarts. Backend remained `91c2a3bb`.

**Reproduction.** Added optional group selection and active panel reporting to `scripts/g08/run.mjs` and documented it in `scripts/g08/README.md`. Run `G08_ACTIVE_GROUP=4 G08_SETTLE_SEED=1 G08_TRACE=1 G08_CAPACITY=1 G08_PAN=1 node scripts/g08/run.mjs eight quick`. Compared previous (b, G08w) and new (c) diagnostic builds via loopback port 15883 with `G08_LOCAL=1`, in order b1 c1 c2 b2 b3 c3 c4 b4. Chromium 149 headless with SwiftShader, 1800 × 900 on the staging host. [Run evidence](g08x-startup.json) includes the private release and timing receipts. Both loopback builds carry a generic local release label, so use the variant key to identify the build.

All eight trials confirmed the requested panel `chart-perf-3` was active. Each made four distinct venue reads for eight panels. No cache hits, 503s, timeouts or phase errors. Each timeframe is shared by two panels. Candle times sample more than 50 installed bars and a ready viewport every 100 ms. The workspace metric is independently polled. Neither measures presentation to a display.

| Median ms, four runs per build | Previous | Focused first |
|---|---:|---:|
| Selected 1m | 1325 | 590.5 |
| 5m | 531.5 | 792.5 |
| 15m | 720 | 1064 |
| 1h | 1072.5 | 1320.5 |
| All panels ready | 1326.5 | 1314.5 |

The selected chart was last in all controls and joint first in all candidates. Prioritisation trades latency between panels. There is no demonstrated overall speedup. Candidate c1 took 3415 ms overall, including 1000 ms through venue headers and 248 ms for the first body and decode. Its selected panel took 1411 ms. Retained all observations. These live windows are small, with uncontrolled upstream variability.

**Validation.** `tests/restore-bootstrap.test.ts` covers nested groups, hidden tabs, unchanged layout and cleanup, missing focus and the admission cap. `tests/browser/native-reload.spec.ts` holds a 5m request open, verifies the selected 1m panel is ready, checks worker subscription order and verifies one read per timeframe. 139 focused tests, 11 runner checks, typecheck, production build with chunk size warning and 20 Chromium regressions passed. Flagged frontend suite passed 2,818 tests with one expected failure and five skips.

**Private staging.** Deployed frontend only to port 4181, with G08w retained on 4180. HTTPS group 4 reached the selected 1m chart in 536 ms and all panels in 2280 ms. The last 1h read spent 1003 ms fetching headers and 252 ms receiving and decoding its body. The default first group reached 5m in 421/530 ms on open/reload and all panels in 1292/1625 ms. Rapid pan took 308 ms with 110/110 slots. No 503s, timeouts or phase errors. Fixed-range map acceptance passed in 6.0 seconds with unchanged fixed, rolling and adaptive counts (7540/952/1208), no additional history requests per mode. The perpetual collector remained healthy with zero automatic restarts.

**G08 stays open.** No new foreground hardware runs. The previous Pi return/input misses and outstanding desktop and X280 checks remain. For overall latency, measure the duration of receiving the venue response body separately from parsing and check the contribution of slow requests to the serial queue. Preserve candle finality, current queue bounds and rate controls.

## G08y · Native candle response overlap · 2026-12-19

**Scope.** Server `a722b680` on `91c2a3bb`, runner `69dbfffd` on `74354990`. [Measurements and release hashes](g08y-evidence.json). No frontend application, Liquidation Map, aggregation, candle finality, retention or subscription changes.

**Control.** Private HTTPS diagnostic frontend `5b9036e3`, G08w perpetual collector. With `G08_ACTIVE_GROUP=4 G08_SETTLE_SEED=1 G08_TRACE=1 G08_CAPACITY=1 G08_PAN=1 node scripts/g08/run.mjs eight full`, the selected 1m chart had candles in 508 ms, all eight panels were ready in 1351 ms and pan took 318 ms. Reload after interactions selected 5m and took 1581 ms overall. The 1h response spent 246.88 ms after headers and the following 1m request waited 532.40 ms in the queue. Four venue reads each on open and reload. Zero phase errors or timeouts. The runner samples data readiness. It does not measure frame presentation.

**Design.** The collector defaults to serial REST. With `IQ_NATIVE_BODY_OVERLAP=1`, only native candle requests can release the FIFO after successful headers with a positive integer minute weight inside the existing thresholds. At most two bodies can be outstanding, with eight total pending requests, a monotonic 300 ms minimum between starts, the existing timeout and rate cooldowns. Recovery, depth, metadata and open interest drain prior bodies and run exclusively. A body or JSON failure rejects its own read and frees its slot. Diagnostics split delivery including text decoding from JSON parsing and mark actual overlapping starts. No speculative requests or additional cache.

**Replay.** Ran `node_modules/.bin/tsx ops/benchmark-binance-rest.ts` on the staging host over loopback with Node 22.23.4, Intel i5-13500. Two lanes requested four pages of 1000 synthetic rows. All 48 returned arrays matched the fixture. The delays approximate G08x observations. Each row gives the elapsed milliseconds until the last page returned in each trial, in execution order.

| Response pattern | Serial | Enabled | Enabled | Serial |
|---|---:|---:|---:|---:|
| Normal | 1169 | 1169 | 1166 | 1169 |
| Several delayed bodies | 3275 | 2321 | 2325 | 3283 |
| Only final request slow | 2160 | 2157 | 2161 | 2160 |

The clustered case saved 956 ms on average (29%). Normal responses fit the pacing interval and a final stall has no following request to advance. These synthetic samples cannot establish a typical live benefit.

**Validation.** Server typecheck and production build passed. Full suite passed 2329 with 10 skips and zero failures. The 30 focused tests include an aborted-stream check added after the full run started. Standalone benchmark typecheck passed. Frontend typecheck, isolated production build (existing chunk size warning), 12 G08 runner checks and 10 Chromium native history and reload regressions with controlled responses passed. Both code changes fast-forwarded and pushed to dev and main.

**Release.** Reproduced the G08w bundle byte-for-byte on the 370518de base. Overlaid only server.ts, native-candle-reads.ts and binance-rest.ts. The new image passed the offline read-only syntax check.

**Approved private trial.** Only the private perpetual collector restarted. It returned live in 5.9 s. The first continuity check found 317 unique sequential executions and identical base and quote values across 10,077 closed CVD minutes. Spot retained its original container and start time. The previous perpetual container remains stopped and available for rollback. G08y is enabled here only, with the previous CVD, admission and sharing flags retained.

| Eight-chart Chromium run | Venue reads on open | Open ms | Reload ms | Pan ms |
|---|---:|---:|---:|---:|
| G08w control, selected 1m | 4 | 1351 | 1581 | 318 |
| G08y, selected 1m | 4 | 1322 | 1365 | 318 |
| G08y, split drag | 1 | 554 | 1416 | 355 |
| G08y, rapid drag | 0 | 465 | 1922 | 327 |

The selected 1m candles appeared in 567 ms versus 508 ms in the control. On split reload, 5m delivery took 224.79 ms and parsing 1.64 ms. The 15m read started while that body was outstanding. On rapid reload the 1h request overlapped the 493.17 ms 15m body. Delivery of 1h itself took 259.11 ms. The last two reads waited 768 and 848 ms at the native gateway before collector admission. Overlap worked twice, but a slower reload remains in the sample. Cache state, focus after interaction and live response times varied. These observations do not establish an overall speedup.

All three runs reached eight ready panels with 1000 bars per panel on open and reload and 110/110 pan slots. No HTTP errors, timeouts or phase errors. Browser cancellations included four native page reads during settle and backfill. The fixed-range map test reproduced 7540/952/1208 cells for fixed/rolling/adaptive with zero additional history requests per mode. No frontend or map changes.

**Financial checks.** Both 1m and 5m probes crossed their boundaries on venue reads. Both late snapshots (+6.8 and +10.5 seconds) matched final stream OHLC and base and quote volumes. No earlier closed observation conflicted. Extended restart verification found 3832 distinct and consecutive IDs, 3639966851 through 3639970682, with no overflow or automatic restart. The collector was live with 694 ms ingestion lag at that check.

**G08 stays open.** Pi 5 and X280 were offline on Tailscale, with no foreground desktop available here. The prior Pi return and input misses still need a foreground retest. Keep the two-request limit and measure gateway wait separately from collector pacing on subsequent cold restores.
