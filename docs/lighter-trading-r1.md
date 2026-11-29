# Lighter trading R1 integration

Work in progress; no execution qualification or deployment is claimed.

## Inputs and release boundary

- Frontend qualified main: `376c126d28a1e660be8e65bf5dc73ce81c1fd524` (deployed code `9c2086322f367cc89892b35b40bdbffed90a1f7c`).
- Candidate branch: `feature/lighter-trading-r1`, based on dev `3587a38c69660f2232fdff4a9bbd9a0cf4f9afe1`. Retains the requested monitored-feed, compact trading-panel and venue-logo changes after main.
- Backend main and deployed backend: `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`.
- Remote refs fetched; no frontend open PRs. Backend PR #1 (`codex/iq001-raw-oi-6bb5dc20`) is unrelated and excluded.
- Existing dirty `artifacts/net-positioning-range-browser-results.json` is excluded.
- Existing release manifest read over private HTTPS. No services changed.

## Reuse and gates

Extend the existing ticket, chart overlay and foundation readers/signing bridge. Keep credentials in the local service, not the browser or Hetzner. Mainnet mutations remain locked during implementation and external acceptance. No real-money mutations are authorized for automated verification.

Public catalogue/candle paths already include native Lighter IDs. The existing ticket/controller remains Hyperliquid BTC-specific. Foundation account reads and testnet adapters support Lighter BTC/ETH; public reads explicitly lack complete authenticated orders. Integration must preserve those distinctions.

## Verification log

- Reproduced missing SDK response misclassified as code 400 rejection. Missing, contradictory and server-error responses now remain unknown; no automatic retry or reservation release. Explicit venue rejection omits transaction identity.
- `python3 scripts/trading/lighter-signing-worker.test.py`: 5 passed (two added regressions failed before fix).
- Node 22.22.0: `node --experimental-strip-types --experimental-transform-types --test scripts/trading/testnet-service.test.mjs`: 15 passed.
- No real authenticated orders sent. Testnet credentials/funding and mainnet read-only account verification remain external acceptance requirements.

## Official contract sources

- [Documentation index](https://docs.lighter.xyz/llms.txt)
- [Official Python SDK](https://github.com/elliottech/lighter-python)
- Existing SDK pin: `71dc79cd3cd499825f88b01adede2fe8aa183955`; remote HEAD observed `daf237b7e181b600c2a5fc2743c3a14731b5f2d9`. No upgrade selected yet.
