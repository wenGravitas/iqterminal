# Market selector verification

Implemented in the client shared `dev` checkout and the server's incumbent `feature/tiered-history-storage` branch. No production deployment was performed.

## Live coverage

All eleven rows below were selected through the normal chart header and picker. The remote-staging run used the new gateway bundle in a temporary, read-only container on the staging host, with no volumes, collectors or database imports, reached through its own SSH tunnel. Historical reads used that remote gateway; native WebSockets remained worker-owned. Every row loaded genuine historical candles, then recorded a subsequent native live update.

| Venue | Product | Native market ID | Historical candles loaded | Subsequent live source |
|---|---|---|---:|---|
| Binance | spot | `ETHUSDT` | 1,000 | native candle WebSocket |
| Binance | perpetual | `ETHUSDT` | 1,000 | native candle WebSocket |
| Bybit | spot | `ETHUSDT` | 1,000 | native candle WebSocket |
| Bybit | perpetual | `ETHUSDT` | 1,000 | native candle WebSocket |
| Bybit | inverse perpetual | `ETHUSD` | 1,000 | native candle WebSocket |
| Hyperliquid | perpetual | `ETH` | 1,000 | native candle WebSocket |
| Hyperliquid | spot | `@107` | 1,000 | native candle WebSocket |
| Hyperliquid | HIP-3 perpetual | `xyz:GOLD` | 1,000 | native candle WebSocket |
| Lighter | perpetual | `0` | 500 | native candles, 5s polling |
| Lighter | spot | `2048` | 500 | native candles, 5s polling |
| Coinbase Exchange | spot | `ETH-USD` | 300 | native candles, 5s polling |

Evidence: [`market-selector-remote-staging-live.json`](../artifacts/market-selector-remote-staging-live.json). It records full stable identities, the first/last historical candles, subsequent live candles, revisions and status. Discovery returned 7,882 listings across all eight source jobs in this run. No fixture mode was selected.

Direct development independently passed nine cases in [`market-selector-direct-live.json`](../artifacts/market-selector-direct-live.json). Hyperliquid ETH and HYPE Spot initially exceeded the live-update observation window; a bounded retry passed both, with 1,000 historical candles each, in [`market-selector-direct-retry-live.json`](../artifacts/market-selector-direct-retry-live.json). These timed observations are retained separately rather than being rewritten as first-attempt passes.

## Workflow and platform measurements

[`market-selector-workflow.json`](../artifacts/market-selector-workflow.json) records successful immediate focus, arrow/Enter selection, offscreen active-option accessibility, rapid A→B→C switching, exact workspace reload, favourites reload, narrow layout, Bybit subsequent live updates, visible 4h→1h Coinbase fallback and HIP-3 Gold sector browsing.

Search was measured on this **Raspberry Pi 5 Model B**, using headless Chromium while other validation was running. With 7,522 actual catalogue listings loaded, synchronous input/filter/paint work measured **15.3–42.7 ms**, with at most **14 row elements** mounted. This is main-thread picker work, not a foreground FPS or physical touch-latency certification. Before normalized search indexing the corresponding pass recorded 50–92 ms searches and a 180 ms first empty render.

[`market-selector-studies-history.json`](../artifacts/market-selector-studies-history.json) records the real-candle Volume/SMA market switch, matching SOL average, older-history panning, and the narrow fallback check. Additional touch checks use native touchscreen taps in a touch-enabled browser context. All five checks pass, including touch starring without changing/closing the chart picker and touch selection. Historical panning loaded a further 1,000 native minutes. Exact outcomes are recorded in that artifact.

## Sector sources and limitations

- Binance and Coinbase crypto spot product metadata identify crypto products; Bybit and Lighter listings without reliable asset-class metadata use Other.
- Hyperliquid Spot and native crypto perpetuals use venue-native token/market metadata. HIP-3 defaults to Other except the small exact-identity mapping documented against the [trade.xyz Specification Index](https://docs.trade.xyz/consolidated-resources/specification-index/). `xyz:GOLD` was verified against its XAU/USD gold definition. A deployer is never used as a sector.
- Coinbase Exchange supplies native 1m, 5m, 15m, 1h and 1d candles. Unsupported IQ intervals fall back visibly to 1h. Coinbase and Lighter live candles are cumulative native OHLCV polled every five seconds; they are not advertised as WebSocket candles.
- Hyperliquid historical snapshots are restricted to its recent 5,000 candles. All direct active series retain the incumbent bounded 5,000-bar cache. Sparse/no-trade intervals are not filled with synthetic candles.
- Bybit dated futures and Lighter outcome/event products are outside the requested Spot/perpetual catalogue.
- BTC-only footprint, depth, wall, OI and execution studies retain explicit coverage gates. Their settings remain recoverable. Symbol selection never enrolls a durable collector or changes retention/disk controls.
- This checkout has drawing settings templates; no pinned-symbol/symbol-independent chart-template API exists. Workspace duplication and exact dynamic identity restore have regression coverage.

## Checks

- Client: `pnpm exec vitest run --maxWorkers=2 --testTimeout=30000` — 184 passing files, 1,794 passing tests, four skips and one expected failure. Final focused identity/feed/script/context/history regressions also pass. `pnpm build` runs typecheck and the production build; both pass. The initial unconstrained Pi run hit existing crypto/large-data test timeouts; the bounded final run is the reported acceptance configuration.
- Server: six public-route/cache/compression and existing Spot/perpetual isolation tests pass; `pnpm typecheck` and `pnpm build` pass, including all production bundles.
- Seven static staging proxy/server tests.
- A fresh independent Sol finish review passed after successful-empty catalogue, Lighter availability and virtualized ARIA fixes. The skill's named reviewer preset was absent, so the fresh reviewer used its supplied finish brief. The script identity/unit delta was independently reviewed as well.
- Both source trees pass `git diff --check`. Existing large-bundle advisory remains on the client build.

The temporary remote verification container and SSH forward were removed; the existing staging history service remained healthy. The permanent staging/production gateway rollout is a separate action. No production trading or orders were exercised. Server commit: `6717b25` on `feature/tiered-history-storage` (pushed). The client change is committed and pushed on shared `dev`.

## Screenshots

![Search results](../artifacts/market-selector-remote-staging-search.png)
![Favourites](../artifacts/market-selector-remote-staging-favourites.png)
![Narrow favourites](../artifacts/market-selector-remote-staging-narrow.png)
![Narrow timeframe fallback](../artifacts/market-selector-narrow-fallback.png)
