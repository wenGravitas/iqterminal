# TPO Profile

The native TPO indicator builds a profile for the selected daily, weekly, monthly, Asian/Tokyo, London or New York period from one-minute OHLC candles. Existing layouts default to daily UTC. Source history remains keyed by venue, market, symbol and one-minute aggregation; each period has its own calculation/cache identity. Changing period uses already loaded minutes without restarting the source stream or refetching history. Display-only controls and Local/UTC clock changes do not change the period boundaries.

## Profile periods

Choose **Inputs → Profile period** in TPO settings. The selection is saved with the indicator and participates in individual presets and chart templates.

| Selection | Profile boundaries |
|---|---|
| Daily | 00:00 UTC to the next UTC midnight (the legacy default) |
| Weekly | Monday 00:00 UTC to the following Monday |
| Monthly | First day 00:00 UTC to the next calendar month |
| Asian · Tokyo / TSE | The clock/Market Pulse popup’s TSE open intervals, combined into one profile per local trading date |
| London · LSE | The popup’s LSE open interval for each local trading date |
| New York · NYSE | The popup’s NYSE open interval for each local trading date |

Session periods use the exact shared calendar implementation in `src/market-sessions.ts`, including exchange-local timezones, DST, holidays and early closes. Tokyo’s morning and afternoon form one profile: lunch minutes contribute no TPOs, consume no bracket letters and are not counted as missing candles. Opening range and initial balance use active trading minutes from the selected period open. Weekends/full holidays do not create synthetic session profiles. Calendar years outside Market Pulse’s verified coverage remain unknown; no session schedule is inferred there.

Weekly/monthly profiles may start before the retained minute-source window. Such profiles report their missing minutes and cannot originate proven naked levels. The source retention remains unchanged (90 UTC days for Binance, the recent 5,000-minute window for Hyperliquid). Naked levels begin at the selected profile’s actual close and are tested against subsequently observed candles, including candles outside cash-session hours. For non-daily periods the naked lookback and age labels are measured from that close. An opening/initial balance range is capped at the active length of its profile.

A period change clears old-period geometry and guards against delayed calculations replacing a newer selection. Inactive calculation models are released while completed profiles remain in the bounded cache. Monthly rendering clips bracket columns horizontally as well as clipping rows vertically. Recent-first loading also searches back across weekends/holidays for cash sessions, without repeatedly recalculating every active client’s provisional profile.


## Profile calculation

The model uses one-minute OHLC candles, not trade prints. Within each bracket it aggregates the minimum low and maximum high, then treats every tick between those bounds as touched for that bracket. This is an OHLC range-derived approximation: it does not reveal the path between prices, represent volume, or guarantee tick-exact trade activity. Brackets are 15, 30, or 60 minutes long, giving 96, 48, or 24 brackets per UTC day. Candle lows are rounded down and highs up to the configured exchange tick size. A row contains the distinct brackets whose aggregated range overlaps that row; `TPO count` is the number of those brackets, not the number of candles or trades.

Automatic row size is `ceil(tick span / 96)` exchange ticks, with a minimum of one tick. Row bins are anchored at zero using `floor(tick / rowTicks) * rowTicks`. A positive manual row size is the requested ticks per row. To bound memory, the engine caps a profile at 2,048 rows; if needed it raises the effective row size to at least `ceil(tick span / 2,048)`. Each session reports requested and effective row sizes and whether this capacity limit changed the effective size.

The POC is the row with the most TPOs. Ties prefer the row nearest the session's price midpoint, then the lower row. Value area starts at the POC and expands one adjacent row at a time, preferring the larger neighboring count and the lower row on an equal count, until it reaches the configured percentage. A daily session remains developing until all 1,440 one-minute intervals are covered; other periods use their actual active-minute windows. Missing intervals are counted explicitly and prevent a profile from being marked complete. The opening range and initial balance are computed from the first configured active minutes of the selected period; the developing initial balance is shown by default, while its half and full range projections are drawn only after the range completes.

Naked POC, VAH, and VAL candidates begin at the origin profile’s exclusive closing instant. The engine scans later one-minute candles for the first candle whose high-low range spans a candidate. A gap before a touch makes the level unknown because an earlier touch could have occurred in the gap. Tested candidates retain both their first-touch time and the current coverage end: “Stop at first touch” ends the ray there, while “Continue faded” keeps its original full-opacity segment and draws a faded segment through the latest covered minute. Same-price intervals are batched for drawing, while the worker retains each origin level and status.

Letters and blocks both use the actual bracket memberships in each row. When the bracket column is wide enough, letters show the bracket label in its own column; block mode draws a separate compact cell for each bracket. At tighter zoom, the renderer falls back to a row silhouette so cells remain legible. Profiles, ranges, and levels are clipped to the plot rectangle and use CSS-pixel coordinates with the current device-pixel ratio.

## History sources and limits

The worker requests one-minute history from the venue's public candle API. Binance retains a rolling 90 UTC days of history plus the current partial UTC day (at most 91 × 1,440 minute slots). Hyperliquid is capped at its latest 5,000 one-minute candles, and its in-memory coverage rolls forward with that source window. This matches the recent-candle window available to this client; older days are reported as unavailable instead of being filled with fixtures.

After a live-data reconnect, the worker attempts bounded gap repair: up to the most recent seven days for Binance or 5,000 minutes for Hyperliquid. A failed or incomplete repair remains a coverage gap and marks affected naked levels unknown; automatic retries use exponential backoff from one minute up to 15 minutes. Manual Retry forces history requests and resets that backoff.

The worker requests one-minute history from these venue endpoints:

- Binance USD-M perpetual: `https://fapi.binance.com/fapi/v1/klines` (`BTCUSDT`, `1m`, bounded pages of 1,000 candles).
- Binance Spot: `https://data-api.binance.vision/api/v3/klines` (`BTCUSDT`, `1m`, bounded pages of 1,000 candles).
- Hyperliquid perpetual: `https://api.hyperliquid.xyz/info` with `candleSnapshot` (`BTC`, `1m`, day-sized pages).

The request shapes and candle limits follow the [Binance Spot Kline API](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints#klinecandlestick-data), [Binance USD-M Kline API](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Kline-Candlestick-Data), and [Hyperliquid candle snapshot API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint).

Each response is shape-checked before use. Binance rows must have candle-array fields that pass the shared OHLC/time validation; Hyperliquid rows must report the requested native coin and `1m` interval and pass the same validation. Pages are filtered to the requested coverage window, sorted by UTC open time, and deduplicated by timestamp. A newer source revision replaces an older candle. Historical corrections and inserted backfill minutes rescan naked levels over retained minute coverage and rebuild affected period profiles; signature-matching unchanged profiles can be reused from cache.

Minute pages and complete period profiles are cached separately from depth and footprint data. The dedicated TPO history cache is bounded to 48 MiB. Pages from the most recent three days are requested again on reload; older pages can be reused. Corrections to older history are not discovered automatically unless the live source reports them or the user selects Manual Retry, which forces history requests. A failed refresh may use a valid cached page while the status reports partial coverage. Worker live updates are serialized per source so a delayed cache write cannot emit an older model after a newer candle revision; disposal suppresses pending emissions.

## Local verification

The deterministic engine and service tests cover bracket membership, tie-breaking, row caps, opening range and initial balance coverage, gaps, first-touch naked state, cached-page reuse, live patches, historical revisions, repaired gaps, update ordering, and disposal during a delayed write. The native primitive tests assert actual letter and block canvas operations plus the zoomed-out silhouette fallback. Playwright checks use the explicit diagnostics fixture and cover chart settings, timeframe changes, timezone display preference, venue isolation, multi-day UTC geometry, and DPR 2 plot clipping. These fixture checks do not establish live venue availability or platform performance on other machines.

## Recent-first startup

TPO retains its full 90-day minute-source window, three-request concurrency cap, cache validation and final profile calculations. Cold history loading now requests the newest three pages first, publishes recent profiles with a `loading` status, then backfills older pages. The initial profiles retain their observed/missing minute counts; naked levels wait for the full history model. The final snapshot replaces the provisional sessions. Adding another TPO client to an already loaded source reuses that source and its profile model instead of starting another history reload. A failed history page no longer ends that page worker and leaves later pages unattempted.

A deterministic blocked-page regression verifies that recent sessions arrive while older requests remain unresolved, that naked levels are withheld, and that the final developing-day profile is identical. The 90-day worker benchmark with an explicit 2ms delay per fixture page measured first recent-profile delivery at 58.5ms versus the full snapshot at 1245.7ms (132 pages). Previously the first profile waited for that full-load boundary. These are local fixture worker timings, not live venue latency, browser paint time or FPS. Full historical completion still depends on venue response times.

A separate fresh-browser observation against the shared-dev client using real staging/public-market data produced the first recent TPO render after 2.21s, while the final history snapshot arrived after 50.73s. The run had 17 failed history pages and retained 114,441 / 130,779 expected minutes, so its final coverage was partial. It is not a complete-history acceptance or controlled before/after performance comparison. See `artifacts/tpo-startup-performance/live-worker-and-render.json`. The 29 focused worker/calculation tests, three browser scenarios (settings/lifecycle, bracket direction, DPR-2 geometry), and typecheck/build passed. Browser fixture tests now seed their market catalogue explicitly and use the current shared settings dialog contract.

The selected-period extension passed 75 focused calculation, calendar, cache, settings and template tests plus five browser scenarios. The period scenario verifies all six choices, exact shared-calendar geometry, no extra history requests when switching, preset application, reload persistence and a 390px settings view. Fixture artifacts are in `artifacts/tpo-periods/`; they do not establish live complete-month history or platform FPS.
