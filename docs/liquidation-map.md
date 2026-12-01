# Native Liquidation Map

On a BTC perpetual chart choose **Indicators → Liquidation Map**. Settings, visibility
and removal use the native Object Tree/header controls and survive workspace saves.
Select venues independently; leverage buttons filter model scenarios, not observed
account leverage. Unclassified observed positions have a separate toggle. Swing and
Scalping presets change filters/lookback without restarting server collection.

The cells show outstanding conditional exposure at native venue price thresholds.
They are not orders or confirmed liquidation reports. The cyan/green/yellow/red
scale represents filtered amount; fixed maximum 0 selects automatic scaling. BTC
is the common quantity. Native quote mode includes only a verified matching chart
quote; USD, USDT and USDC are not silently converted. Lighter quote denomination is
still unverified and excluded from that valuation. Source availability, sample age,
accounts, fresh/stale/located/unknown quantity and coverage appear in settings.

The right profile defaults to the latest snapshot, including when viewing older
history. Enable crosshair following for an as-of profile. Its filters and screen
price grouping match the map. It never sums positions over time. Hover reports
source/side/scenario contributions, native threshold, risk identity and historical
source coverage. Scenario ranges are uncalibrated model ranges.

Hyperliquid/Lighter are real bounded observed subsets, with inactive undiscovered
accounts missing. Binance inventory estimation runs but bands require a verified
current risk document. Bybit isolated scenarios use current public tiers and
explicit fee/funding assumptions. Coinbase derivatives are unavailable pending
verified gateway inputs. No source substitutes fixture data when unavailable.

The dedicated feed worker acquires bounded history, deduplicates requests, caches
up to 32 MiB and sends coalesced Float64 transferable buffers. Resident columns and
native canvas geometry survive normal horizontal navigation; detail changes retain
old coverage until replacement arrives. No exchange sockets, model estimation,
per-cell DOM or extra graphics contexts are added per chart. Hide retains warm data;
remove/dispose releases subscriptions and primitive resources.

## Validation and benchmarking

- `pnpm exec vitest run tests/liquidation-map.test.ts tests/indicators.test.ts`
- `pnpm exec playwright test tests/browser/liquidation-map.spec.ts` (explicit fixture UI lifecycle only)
- `node scripts/liquidation-map-live-smoke.mjs` (real staging data)
- `IQ_MAP_BENCH_URL=http://127.0.0.1:4183/ node scripts/liquidation-map-navigation.mjs`

The benchmark uses the same pan/zoom operations with the map hidden and shown and
records elapsed navigation, network calls, frame intervals, primitive CPU time,
resident counts, heap and errors as JSON. Headless Pi measurements are not foreground
acceptance. The current approximately 67 ms p95 result misses the 33 ms target in
both phases. Nonempty resident arrays are not proof of zero visual blank frames.
Keep quiet-Pi, foreground, cold/warm reopen and broader chart-switch acceptance
separate. Diagnostic globals exist only in explicitly enabled diagnostic builds.

Compiled staging releases use the incumbent versioned static-server deployment and
same-origin route manifest, including the separate Liquidation Map port 18894. The
Vite development server is not needed for deployed static assets. Do not promote a
candidate over the known-good staging release if its release gates fail.

Backend methodology, official capability references, retention/quotas and rollback
are documented in `iqterminal-server/docs/liquidation-map.md`. Real-data screenshots
and benchmark JSON are under `artifacts/liquidation-map/`; fixture UI tests are not
real-feed acceptance or evidence of predictive accuracy.

Worker diagnostics separate response-header latency, body transfer, JSON decode,
worker elapsed time, payload bytes and backend `Server-Timing`. Run
`scripts/liquidation-map-lifecycle.mjs` against a diagnostic compiled build to measure
cold acquisition, warm remove/reopen, timeframe changes, reload persistence and a
new live collection sample. Its cache test is distinct from an HTTP reload: a new
page creates a new worker, while server history remains durable. Overlapping pans
reuse cached coverage and request missing edges; server cursor resets explicitly
clear obsolete worker history before reacquisition.

Private candidate deployments may use a separate Serve HTTPS port and deployment
root. The deployment guard rejects existing ownership on the requested port while
preserving unrelated Serve ports. This permits candidate verification without
replacing the known-good staging release.

Validation at integration: 24 focused frontend/model/worker tests and the native
browser lifecycle/profile inspection tests passed (2/2). Static proxy/port-ownership tests passed
9/9. Full frontend runs had resource-sensitive 5-second timeouts in unchanged
trading-vault/order-wall checkpoint tests; both files passed separately (8/8 and
10/10). No test was disabled or its timeout increased. The full backend suite
passed 488 tests before the final storage/API additions; the final feature suite
passed 28 focused tests including restart/replay, compression/memory eviction,
idempotence, as-of pagination and quote valuation. Typechecks/builds passed.

The Lighter account response has no verified position event timestamp: its recorded
source time is explicitly a receipt-time proxy from the venue indexer, not settled
chain time. Hyperliquid supplies a source-reported clearinghouse time. Neither
observed subset is a verified exhaustive venue inventory.

The API uses gzip for JSON delivery when accepted, while existing binary wall
routes remain unchanged. Retained coverage entirely resident in memory is served
without rereading journal files even when the viewport begins before collection.
The isolated release slot pool includes 4184/4185 so candidate upgrades can retain
both the incumbent staging release and previous candidate without stopping them.

The final backend stores a compact byte-offset index for retained stock snapshots,
selecting time-bucket revisions before reading/decompressing cells. This avoids
rescanning all normalized account/trade inputs when navigating older history.
The index is rebuilt from the checksummed journal on restart; full-retention startup
latency has not yet been verified. A recent aligned sample was approximately
228 MB/day (1.60 GB/week); the feature quota is 2 GiB, resident payload cache 32 MiB,
and free-disk floor 40 GiB. These are bounds, not a retention guarantee.

In loaded-Pi compiled-client samples, the corrected resident-history/gzip path
reduced worker acquisition on reload from 20.1 s to 1.3 s; body time fell from
10.4 s to 27 ms. Warm remove/reopen issued zero network requests. Workload and
collection state evolved between runs; this is not a controlled accuracy or
quiet-machine claim. The 33 ms foreground frame target remains unverified.

The v3 model separately reports bootstrap, unresolved-input, conditional-crossing,
bounded-retention and legacy unlocated mass. Actual CEX collateral remains unobserved
for the entire estimated stock; this uncertainty overlaps scenario quantities and
is not added to them. Snapshot source statistics cover all scenarios, independently
of the currently filtered profile. Paid funding and indicated funding rates are
recorded separately; own-mark crossings use sampled venue marks.

Worker viewport updates retain one pending request per subscriber, freeze the
request grid metadata and cap shared flights at eight. A confirmed server cursor
reset advances a cache generation so obsolete worker and resident view data cannot
be reused after recovery. Late completion cannot repopulate a disposed service.

Fine time requests carry the preceding stock snapshot into a viewport boundary.
Time-resolution changes retain previously loaded coarse columns until finer
snapshots replace them; known empty/closed snapshots terminate older bands.
Changing price grouping requests a new display grid while server model history
continues unchanged. Benchmark screenshots can be redirected with
`IQ_MAP_BENCH_SCREENSHOT` to keep a clean release checkout.

Forming footprint totals use the current live execution bar, including executions
whose native price is finer than the order-entry tick. These prices are preserved
in OHLC and grouped into the selected price row without rounding onto another
row. This was verified against Binance aggregate execution 3537588311 at
57086.83; rejecting that execution had stalled the 5-minute current materializer.

Dense history uses adaptive time LOD. The worker initially targets roughly 64
as-of columns and retries at a coarser time interval if the retained payload or
transfer-cell budget would be exceeded. Learned resolution is reused on warm
reads. This preserves the requested time coverage, price grid, source/scenario
identities and stock-snapshot semantics; it never sums stock across time or
raises the 8 MiB per-payload, 32 MiB cache or 100,000-cell IPC limits. Loaded
coverage remains visible while replacement detail is acquired. The chart shows
an explicit loading message before the first response and distinguishes failures
with no loaded data from failures that retain an existing map.

Cell/profile hover uses the same native popup card styles as Net Longs/Shorts.
It groups source contributions using the map's scenario means (never the sum of
alternative scenarios), distinguishes observed subsets from model estimates, and
shows the snapshot, price interval, age, coverage and model/risk provenance. The
card stays inside the primary price plot, even when lower indicator panes are
present or reordered, and dismisses when the pointer leaves that plot. Repeated
pointer moves within one cell reuse its card content until data or age changes.

## Progressive history delivery

Cold multi-hour views request the recent edge first through the existing shared
reader and cache, then extend older coverage. Validated pages are displayed while
later pages are pending. `historyLoading` distinguishes partial admission from a
completed window; partial windows are never cached as complete coverage.

Progress updates are throttled to at most one per 500 ms per acquisition. Each
consumer retains one unacknowledged batch and at most one coalesced replacement.
ACK does not start another acquisition while the current one runs. Shared readers
survive individual consumer disposal; disposed listeners are removed. Disjoint
navigation and price/time grid changes fence superseded delivery. Small overlapping
live-edge movements can retain correctly timestamped data without starving reads.
The existing retirement boundaries, source proofs, revision precedence, request
limits, 32 MiB cache and 100,000-cell transfer limit remain in force.

Validation uses Node 22.22.0 / pnpm 10.18.1: 29 focused model/service tests pass,
including stalled later pages, ACK backpressure, independent consumers, late
viewport results, recent-first acquisition and errors after partial admission.
The new stalled-page browser regression fails against the previous service/view
and passes with progressive delivery. Headless sandboxed Chromium on the Pi also
passed tooltip/profile interaction and rendered genuine staging data. One observed
initial render took 3.3 seconds from opening the indicator; this is not a foreground
frame-rate or complete-history performance claim.

The existing browser empty-response test expects a hidden status despite returning
zero cells. It fails identically against the previous service/view, which correctly
shows "No Liquidation Map data available in this view"; its assertion was not
changed to conceal that baseline failure. Long-history completion and current
source freshness are separate from first-page rendering.

Repeated identical stock snapshots are also compacted when the column limit is
reached, before attempting another network acquisition or coarsening price bins.
A 2,100-column regression completes in nine pages at the original price grouping
and retains the first empty/removal boundary and subsequent reappearance.

Completed windows replace provisional columns inside their validated range, so
locally compacted geometry does not accumulate obsolete intermediate snapshots.
Adjacent coverage and newer exact-time revisions remain retained.

When local spatial compaction exhausts the history budget, acquisition no longer
re-downloads that same window at progressively wider starting grids. It halves
the requested time span toward the right edge until a bounded window fits (never
below one minute), reports `historyLimited`, and remembers that session-local
span for subsequent refreshes. The chart explicitly labels the admitted range
as partial history. Only the actual admitted range is cached; older coverage is
never inferred, and all retirement boundaries within that range remain intact.
This is a visible coverage fallback, not proof that the original lookback loaded.

## Verified candidate and remaining limits

Frontend tested code: `562ba55c26179698962803662ea3475eddbde251` on `dev`.
Backend tested/deployed code: `4b566edcd0c648ff4f5ed79843b2e24707941ad4`
on `dev`; only the isolated staging map service was updated. Its image ID is
`sha256:6817271eed3f94114938ea96d3a2bb42c1acff3dfeb2d900d56cc25f2d617959`.
The deployment retained previous container `iqterminal-map-previous-547a01af043f`
and the pre-deployment snapshot under the matching revision/bundle release ID.
No collectors, retention controls, trading services or source history were changed.
Neither repository's `main` was changed for this candidate.

Checks used Node 22.22.0 and pnpm 10.18.1:

- Frontend: `pnpm exec vitest run tests/liquidation-map-service.test.ts tests/liquidation-map.test.ts --maxWorkers=1` — 29 passed.
- Frontend: `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm build --mode staging` — typecheck and production build passed; existing large-chunk warning remains.
- Backend: `NODE_ENV=test pnpm exec tsx --test --test-concurrency=1 tests/liquidation-map-api.test.ts tests/liquidity-map.test.ts tests/liquidation-map-retirement.test.ts tests/liquidation-map-replay.test.ts tests/liquidation-map-source-validation.test.ts tests/liquidation-map-state.test.ts` — 44 passed. The API test was rerun after both pagination and time-budget changes and passed.
- Backend: `pnpm build`, plus deployment `pnpm typecheck` and the production map bundle — passed.
- Sandboxed headless Chromium: tooltip/profile interaction, stalled-page progressive rendering and explicit partial-history status passed using the existing browser harness with loopback dev client `5173` and `chromiumSandbox: true`. The pre-existing empty-response assertion failure described above remains separate.
- Genuine public staging data through the normal dev chart UI: Binance BTCUSDT perpetual, 5m; initial map data in 1.8 seconds, then 1,654 columns in an explicitly labelled 122-minute partial window. The cold run completed without a terminal error in about 3.5 minutes. This is **not** full four-hour coverage or fast full-history qualification. Screenshots were saved locally as `/tmp/iq-map-progressive-live.png` and `/tmp/iq-map-history-live.png`.

The loading/retry defect is addressed, but reference-image parity is not qualified.
Cold dense backfill remains slow and can require an explicit shorter-range fallback.
Binance located model bands still require a verified current maintenance-risk
document; Bybit model coverage can remain warming up/unlocated. Hyperliquid and
Lighter supply bounded observed subsets, not complete market positioning. These
limitations must not be hidden by drawing invented continuous bands or claiming
that a BTC price chart implies native Binance liquidation-model coverage.
