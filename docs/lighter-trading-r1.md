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

## Account discovery increment

The existing Add Account form now offers **Find my accounts** for Lighter. The existing account worker calls `accountsByL1Address`, verifies the response owner and every account owner/native index, bounds pagination to four pages/100 accounts and rejects conflicting identities or repeated cursors. Network/environment edits fence old results. Worker request timeouts now cancel the individual job without aborting other consumers; disposal still terminates the owner worker. Discovery only saves read-only identities.

- Authoritative schema: official SDK `docs/SubAccounts.md` and `docs/Account.md` at observed upstream commit above (the list uses `index`, not the detail endpoint's `account_index`).
- `pnpm exec vitest run tests/lighter-account-discovery.test.ts tests/trading-foundation-adapters.test.ts tests/trading-foundation.test.ts --maxWorkers=2`: 57 passed.
- `pnpm exec playwright test --config tests/browser/trading-layout.playwright.config.ts --grep 'Lighter onboarding'`: 1 passed, isolated mocked venue response, no credentials or execution.
- `pnpm typecheck` and `pnpm build`: passed on Node 22.22.0. Existing bundle-size advisory remains.
- Genuine mainnet public discovery returned 246 markets; BTC perp native ID 1 and ETH perp native ID 0. This is discovery evidence, not authenticated acceptance.
- New documentation routes listed by Lighter's current `llms.txt` returned errors through direct fetch and browsing; official SDK source is the available contract evidence. Do not infer undocumented permissions from those unavailable pages.

## Shared ticket and chart draft increment

The existing ticket now selects saved read-only accounts and BTC/ETH perpetuals. A controller-owned draft binds the account, environment and native perpetual ID, and drives both ticket fields and the incumbent main-chart overlay. Limit midpoint following, explicit price/drag, market bid/ask indications, independent SL/TP price/cash/percentage units and incumbent risk allocation share one projection. Account changes fence pending reads and discard executable input. Selecting this path locks the incumbent signer and blocks accidental dispatch through the Hyperliquid route. Switching back retains the original Hyperliquid ticket.

This increment is read-only. It does not qualify execution, protection or live order modification. Public account snapshots do not establish authenticated working-order completeness. The initial increment used account-reader quote refreshes. The subsequent continuous-quote increment below replaces that ownership for active Lighter tickets. Analysis overlays currently support matching-base perpetual charts; wider product comparability remains a release review item.

Verification on Raspberry Pi 5, Node 22.22.0 / pnpm 10.18.1:

- `pnpm typecheck` and `pnpm build`: passed after the native-identity change; existing bundle-size advisory remains.
- `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts`: 1 passed after the native-identity change (27.7 seconds total). Existing ResizeObserver warning remains.
- Focused shared-draft/controller/book tests: 21 passed, including native-ID substitution, wrong-asset quote rejection and stale account fencing.
- Existing trading model/controller/worker/vault/owner/foundation suites plus draft: 141 passed before the additional native-identity regression.
- Existing trading browser suite: 18 passed initially; three unchanged flows failed because the new summary reused an existing locator class. After assigning the summary its own class, those three passed. No assertions were removed.
- New isolated browser workflow verifies one ticket, midpoint/explicit/market pricing, real pointer dragging on the native chart, protection fields, account switching and a 720px viewport using mocked public responses. Evidence: `artifacts/lighter-trading/draft-ticket.png` and `draft-ticket-narrow.png`. These are fixture checks, not venue acceptance or foreground frame-rate measurements.
- Installed the existing locked SDK into a private local virtual environment; `lighter-signing-worker.py --check-install` loaded the official native signer on Linux ARM64 with no keys. The repository SDK pin remains unchanged.
- A genuine public `order_book/1` subscription supplied a snapshot and subsequent updates. Observed `begin_nonce` chained to the previous `nonce`; offsets were not contiguous. No authenticated account or mutation was involved.

Still required: continuous quotes and feed recovery, authenticated account/order reconciliation, isolated local execution policy and ownership, native execution/protection qualification, performance evidence and release/deployment gates. No mainnet mutation, deployment or acceptance claim is made.

## Continuous execution quotes

The existing account worker now owns a shared Lighter WebSocket per environment, with at most eight native books, 32 consumers per book and 8,192 levels per book. Quotes publish at most every 100ms; native sequence gaps, invalid/crossed books, transport failure and ten-second stalls invalidate freshness and reconnect with 500ms–30s backoff. Pings receive pongs. A successful snapshot alone does not reset repeated-failure backoff. Account switching and final ticket release unsubscribe; old worker callbacks are fenced. REST refreshes cannot overwrite streaming BBO or refresh its stale timestamp. These subscriptions never start collectors.

A genuine mainnet public probe on the Pi received BTC native market `1` quotes with advancing nonces `29275583699`, `29275584429`, `29275584604` (bid/ask approximately 59,630). First valid output arrived after 2,163ms including connection and snapshot; this is one connection observation, not a latency benchmark. The probe exposed current WebSocket `order_book.code=0`; the validator now accepts that known success code as well as the previously assumed 200, retaining all sequence and level checks. No authenticated routes or mutations were used.

Validation, Node 22.22.0 / pnpm 10.18.1:

- `pnpm exec vitest run tests/lighter-quote-client.test.ts tests/lighter-quote-stream.test.ts tests/lighter-quote-book.test.ts tests/order-draft.test.ts tests/trading-controller.test.ts tests/trading-foundation.test.ts tests/trading-foundation-adapters.test.ts --maxWorkers=2`: 80 passed. Includes shared ownership, bounded reconnect, heartbeat/stall, wrong native market, stale generations and worker failure fencing.
- `pnpm typecheck` and `pnpm build`: passed; existing bundle-size advisory remains.
- `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts`: 1 passed (12.0s). Dedicated-worker WebSockets are not intercepted by Playwright's socket routing here, so the test rewrites only its served module endpoint to an isolated loopback fixture server. It verifies continuous quote updates, REST overlap, native chart dragging and account-switch socket cleanup. An intermediate run was interrupted by source edits triggering Vite reload; the unchanged final assertions passed with a stable source tree. Existing ResizeObserver warning remains.

This is public BBO integration only. Mark/account state still follows bounded REST reconciliation; executions, broader orderflow and authenticated account/order streams remain separate unfinished work. No deployment or mainnet execution activation occurred.

## Execution ownership and draining

Reproduced a second service starting for the same native account with a different ledger (`Missing expected rejection` in the new regression). The local service now acquires private, user-owned account and credential locks under `~/.local/state/iqterminal/execution-owners` before creating adapters. Account names and ledger filenames cannot bypass them. A persistent scope-to-ledger binding prevents a subsequent restart from silently choosing fresh history. Environment is part of each identity. The incumbent registry already rejects duplicate account aliases; an additional service check rejects sharing a credential identity across separate execution addresses.

Shutdown rejects new admission, shares one close promise, drains admitted commands and awaits native signer process exit before releasing ownership. Uncertain command reservations remain in the durable ledger. Partial startup failure releases only acquired locks; cleanup refuses to delete a replaced lock. These are local-user ownership guarantees, not distributed coordination across machines. A second host using the same key remains outside this ownership mechanism and must not be run.

Do not delete a stale lock or change a ledger binding to make startup succeed. First verify the prior process has stopped, preserve the bound ledger and reconcile unresolved orders. Ledger migration requires explicit operator review; no automatic stale-lock removal or migration is implemented. The ownership-directory override exists only for explicit fixture adapter injection, not the runtime environment or HTTP API.

Validation on Node 22.22.0:

- `node --experimental-strip-types --experimental-transform-types --test --test-concurrency=1 scripts/trading/execution-ownership.test.mjs scripts/trading/testnet-service.test.mjs`: 22 passed. Includes second-ledger exclusion, persistent binding, environment isolation, partial acquisition cleanup, replaced-lock preservation, duplicate credential rejection and a controlled uncertain-command shutdown barrier.
- `python3 scripts/trading/lighter-signing-worker.test.py`: 5 passed.
- `pnpm typecheck` and `pnpm build`: passed; existing bundle-size advisory remains. No UI change required a new browser run in this increment.

Authenticated read integration and mainnet policy remain unfinished. The service still rejects mainnet configuration; no live service was started or real order sent. Native child-exit waiting is implemented but real signer shutdown during an authenticated order remains part of external acceptance.
