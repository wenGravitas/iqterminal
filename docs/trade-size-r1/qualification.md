# Trade Size R1 qualification

Status: historical/live, chart synchronization and settings qualification passed at DPR1 and DPR2. No production deployment.

## Implementation

Trade Size is a native synchronized lower pane, independent of candlestick/Footprint presentation, backed by worker-owned bounded minute matrices and exact decimal execution classification. Shared settings provide Inputs, Style, Text and Visibility, standard color controls, sliders, group toggles, persistence and templates. Historical aggregates come from a separate bounded read-only companion HTTP service using retained incumbent source tables; no new collectors, raw archives or persistent data are added.

See [architecture.md](architecture.md) for source semantics, quantity handling, storage bounds, loading, scaling and R2 work.

## Supported sources

| Venue and market | R1 coverage | Classification/count semantics |
| --- | --- | --- |
| Binance BTCUSDT Spot | Retained incumbent history and developing candle | Published aggregate event, not observable constituent executions |
| Binance BTCUSDT USD-M | Retained incumbent history and developing candle | Published aggregate event, not observable constituent executions |
| Bybit BTCUSDT linear | Explicit session only | Observed public execution IDs; no historical or reconnect backfill |
| Hyperliquid perpetuals | Explicit session only | Observed public matched trades through shared candle socket |
| Lighter normalized supported markets | Explicit session only | Observed public trade IDs through shared execution pool |

Genuine retained/live acceptance in this run covers Binance Spot and USD-M. The Bybit, Hyperliquid and Lighter session adapters have deterministic source/lifecycle coverage; this report does not certify fresh live-wire acceptance for those three venues.

USD-equivalent notionals use explicitly labelled USDT/USDC quote proxies, not external FX conversion. Inverse contracts and unknown multipliers are unavailable until authoritative unit metadata exists. Each pane selects one venue, product and exact instrument.

Retained Bybit history is deliberately rejected: a newer `ReplacingMergeTree FINAL` version may become visible before its recording-session cursor publishes. R1 does not claim a consistent historical cut there. Unit tests of retained projection mathematics and genuine SQL conservation do not qualify that publication lifecycle.

## Validation

- Frontend Trade Size focused tests: **34 passed across 5 files** (`/tmp/iq-tsize-front-final-focused.log`). Includes boundaries, side/notional normalization, fixed/custom matrices, duplicates, reconnect/session gaps, rollover, history replacement, periodic closed-page revalidation, persistence/templates and source transitions.
- Backend Trade Size focused tests: **17 passed** (`/tmp/iq-tsize-back-final-focused2.log`). Includes query/source/API bounds, exact aggregation, replacement/conditional revisions, source metadata and explicit Bybit rejection.
- Shared integration tests: **42 passed across 6 files** (`/tmp/iq-tsize-integration-tests.log`): indicators, templates, timeframe visibility, unified settings, history scheduler and feed service.
- Static staging proxy tests: passed (`/tmp/iq-tsize-static-tests.log`). Frontend typecheck/build and backend typecheck passed before the final session-only source restriction; backend final typecheck and dedicated Trade Size build passed; frontend final build is included in the combined visual release gates.
- Full repository suites were attempted, then interrupted because unrelated storage/KDF/performance tests created sustained Pi contention. These are **incomplete**, not all-suite passes. Logs are retained in `/tmp/iq-tsize-front-full-tests.log`, `/tmp/iq-tsize-front-bounded-full-tests.log`, `/tmp/iq-tsize-back-full-tests.log`. The unrelated Order Walls incremental performance test failed under concurrent load, then **passed alone** (`/tmp/iq-tsize-order-walls-idle.log`, 6.40 seconds suite duration).
- Genuine retained SQL fixed/custom conservation: **6 windows, 27,446 events**, all seven bucket buy/sell/count sums and deltas equal independent exact-decimal calculations. See [genuine-sql-qualification.md](../../artifacts/trade-size-r1/genuine-sql-qualification.md) and [genuine-sql-parity.json](../../artifacts/trade-size-r1/genuine-sql-parity.json). This is genuine retained-source arithmetic evidence; Bybit retained publication remains unqualified.

## Pi rendering measurement

Functional browser tests use this Raspberry Pi Chromium in **headless SwiftShader**, following the incumbent guard against unisolated headed test windows. Measurements are **primitive draw CPU duration**, not end-to-end frames, GPU completion or foreground FPS.

The initial 198-label fixture pass measured 40–85 ms on several warm draws and a 451.9 ms maximum. Removing per-label stroked glyph paths and caching measured text widths reduced the next equivalent pass to a 10.2 ms final draw and 64 ms maximum, with most populated samples around 9–33 ms. Both passes validated 35 candle-column coordinates against the primary chart transform and all seven row positions. No 60 FPS claim is made.

Final dark DPR2 browser: **2 passed** (58.8-second functional case, 33.5-second genuine case). All settings tabs and a Footprint coexistence screenshot were captured. Final DPR2 populated primitive draw: 9.8 ms last, 64.8 ms maximum; no foreground FPS claim.

Final DPR1 browser: **2 passed** (44.0-second synthetic interaction case, 24.6-second genuine source-backed case). The genuine case compared a resident closed minute's seven exact cells with a direct companion HTTP response, checked that subsequent polling preserved it without cumulative additions, changed to exact custom boundaries, switched to 5m and then Binance Spot, and confirmed explicit live Spot identity and loaded history. No page errors occurred. The functional case also validated pane resizing, native time transforms, tooltip row/group, all modes, invalid custom boundaries, render-only protocol isolation, templates/persistence and Footprint independence. Final DPR1 fixture render CPU maximum was 53 ms; last 40 ms. These remain software-rendered draw timings.

Genuine HTTP source-cut parity: **12 cases, 28,422 records across overlapping cases**, Binance Spot/USD-M × 24-hour-old/recent/developing windows × fixed/custom boundaries. Every per-bucket buy/sell/count and derived delta matched independent Python Decimal source rows at the response watermark. Eight closed cases returned conditional **304**; four developing cases advanced cursors and returned exact replacement patches. See [genuine-api-parity.json](../../artifacts/trade-size-r1/genuine-api-parity.json). This validates genuine candidate transport and live/historical calculation parity, independently of fixture behavior.

A genuine two-minute rollover also passed: 8,013 events across adjacent candle minutes conserved exactly through the replacement patch ([rollover evidence](../../artifacts/trade-size-r1/genuine-rollover-parity.json)). Serial one-hour page observations returned all 60 minutes with no source gaps: Spot fixed/custom 275.43/71.46 ms and 31,677/33,519 bytes; USD-M fixed/custom 74.32/311.23 ms and 33,535/34,007 bytes. Conditional requests returned 304 with no body in 3.27–540.82 ms; two used zero SQL queries, others performed a bounded changed-head check. These are single observations through shared staging admission, not a statistical latency benchmark ([page performance](../../artifacts/trade-size-r1/genuine-hour-http-performance.json)).

Screenshots: [dark DPR2 delta](../../artifacts/trade-size-r1/delta-dpr2.png), [Inputs](../../artifacts/trade-size-r1/settings-inputs.png), [Style](../../artifacts/trade-size-r1/settings-style.png), [Text](../../artifacts/trade-size-r1/settings-text.png), [Visibility](../../artifacts/trade-size-r1/settings-visibility.png), [Footprint coexistence](../../artifacts/trade-size-r1/footprint-with-trade-size.png), [genuine USD-M](../../artifacts/trade-size-r1/genuine-binance-perpetual.png), [genuine Spot](../../artifacts/trade-size-r1/genuine-binance-spot.png).

## Release and R2

No production deployment is authorized or performed. Trade Size qualification uses a finite temporary guarded staging harness chained through the incumbent SQL admission service, preserving its global query budget. Final staging release follows the separately authorized visual work and dev/main integration.

R2 should first establish a consistent retained Bybit publication cut, then authoritative additional instrument unit/FX metadata and measured foreground GPU/render performance. Reusable exact distributions or bounded profile materialization can follow measured custom-query demand. Adaptive groups, participant divergence, combined venues and TWAP detection remain excluded.

Hyperliquid R1 shares one instrument execution subscription across panes. Identical instrument consumers coalesce; a second distinct Hyperliquid instrument is explicitly unavailable until the first source closes, then Retry. Instruments are never mixed. Multiplexed distinct-instrument execution groups are an R2 extension.

Final additional native lifecycle regressions cover recovering from an explicit subscription-capacity conflict on Retry and distinct concurrent Hyperliquid instruments. These sources never mix silently.
