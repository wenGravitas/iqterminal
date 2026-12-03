# Trade Size R1 — implementation and qualification

Status: implementation in progress; not yet qualified.

## Incumbent infrastructure

The frontend worker owns Binance normalized execution feeds, Bybit session prints and a shared native Lighter execution pool. `NormalizedExecution` preserves exact decimal price, quantity and quote notional plus aggressor side and stable event identity. Binance public inputs are aggregate trades, not reconstructible individual fills. CVD, Ticker, Footprint and Trade Bubbles already reuse these consumers. No Market Participants indicator is implemented in this checkout; its proposed concepts are not an existing data authority.

Native lower panes use OpenAlgo shared time scale/data-layer coordinates, invisible anchor series and DOM-free primitives. Pane order, resizing, settings schemas, collection templates, timeframe visibility and disposal are owned by CandlePanel and the existing indicator framework. Trade Size extends those contracts and the single visible-dirty scheduler.

The companion retains Binance BTCUSDT Spot/USD-M and observed Bybit BTCUSDT linear execution tables in ClickHouse. Exact decimal notional is stored before aggregation. Binance checkpoint coverage and Bybit session coverage remain authoritative; missing source coverage must not become zero volume.

## Chosen data shape

Seven fixed groups or six validated ordered custom boundaries classify each published event before candle aggregation. Compact one-minute matrices contain exact buy/sell quote-notional sums and separate published-event counts. All display modes and minimum values operate on these same unfiltered matrices. The worker can fold minutes into the host candle timeframe without changing classification or requesting history on style changes.

Arbitrary custom boundaries cannot be reconstructed exactly from a coarse fixed histogram. R1 reaggregates bounded retained source ranges on the server for each classification profile. It does not approximate custom bins, send raw historical trades to the browser, add collectors or add raw archives. Aggregate caches and query admission are bounded; retained source history remains governed by incumbent retention.

Only one selected canonical venue/product/instrument contributes to a matrix. Stablecoin quote notionals use an explicitly labelled USD proxy (one USDT/USDC unit per displayed dollar); no external FX conversion is invented. Unknown contract multipliers, inverse units and non-USD quote conversions are unavailable until metadata supports an exact conversion.

## Venue contracts

- Binance BTCUSDT Spot: retained published aggregate trade IDs, not observable individual matching-engine fills. Count mode counts aggregate events. Spot IDs and history never share USD-M state.
- Binance BTCUSDT USD-M: retained public aggregate trades (the venue's aggregation interval may combine executions). Count and classification apply to that published aggregate, not a reconstructed constituent fill or parent order.
- Bybit BTCUSDT linear: explicit session-only public trade IDs through the incumbent shared execution service. Retained history is intentionally unavailable in R1: `ReplacingMergeTree FINAL` can expose a newer duplicate version before its session cursor is durably published. Reading at an older published cursor cannot establish a consistent retained cut. The HTTP retained endpoint rejects this source; no historical-error fallback selects session data silently.
- Hyperliquid perpetuals: session-only public matched trades, shared with the incumbent candle socket. The published `B`/`A` side determines aggressor direction; time and trade ID identify observations. Parent orders are not reconstructed.
- Lighter: session-only normalized public trade IDs through the incumbent shared execution pool. No historical or reconnect backfill is claimed.
- Unsupported units, inverse contracts without exact multipliers, non-USD stablecoin quotes, and markets without reliable execution sources show explicit unavailable status.

All stablecoin dollar values are quote-notional USD proxies. Session coverage begins when the source is subscribed, records reconnect interruptions and rejects observations outside its bounded deduplication horizon. Unknown history remains unknown rather than zero.

## Loading and storage

The browser requests compact one-hour minute pages and folds them into the host timeframe. Missing pages extend history incrementally; current pages refresh once per second. Wanted closed pages revalidate conditionally every 30 seconds to discover late retained observations and repaired coverage. The server returns an unchanged acknowledgement or replacement minutes, preventing cumulative double counting. Panning back to cached pages reuses them; style, text and minimum-display controls do not restart subscriptions or historical requests.

Browser aggregate caches are bounded to 16 MiB, 192 pages and four active classification profiles; session IDs to 65,536 per profile and seven days of minute matrices. Server aggregate caches are bounded to 24 MiB and 48 pages, with bounded SQL work, admission and response bytes. Trade Size adds **zero persistent storage**, no collectors, no raw archives and no retention extension.

## Scaling and presentation

Each candle column owns a zero axis. Signed delta extends to the appropriate side, Bid/Ask draws sell left and buy right, while volume and event counts use a neutral right bar. Minimums affect presentation only. Per-candle, per-row-visible, all-visible and fixed scaling compare the selected visible groups; a fixed maximum fills one half-column, clipping the bar while preserving the full numeric tooltip. Magnitude shading uses the selected normalized magnitude and sensitivity. Labels disappear when their measured width or row height cannot fit. Hidden groups keep their aggregated data.

## Qualification evidence

Deterministic tests distinguish exact bucket arithmetic, identities, reconnections and synthetic chart fixtures from genuine retained SQL and browser acceptance. See `artifacts/trade-size-r1/` and the completion report for exact runs and limitations. Pi Chromium browser tests use headless SwiftShader because the incumbent desktop-isolation guard refuses headed test windows; primitive draw CPU timings are not GPU frame times or foreground FPS certification.

## R2

Establish a durable Bybit execution publication cut before retained history; add instrument multiplier/FX metadata only with authoritative units; then consider reusable exact fine-grained distributions or bounded profile materialization if custom-query demand justifies it. Adaptive buckets, participant divergence, multi-venue aggregation and TWAP detection remain outside R1.

Hyperliquid R1 shares one instrument execution subscription across panes. Identical instrument consumers coalesce; a second distinct Hyperliquid instrument is explicitly unavailable until the first source closes, then Retry. Instruments are never mixed. Multiplexed distinct-instrument execution groups are an R2 extension.
