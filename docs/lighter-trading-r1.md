# Lighter trading R1 integration

The qualified Lighter public market-data implementation, including native session footprints, CVD and reported OI, is merged and deployed. Authenticated execution acceptance remains blocked; mainnet signing stays locked.

## Current qualification boundary

- Deployed immutable frontend: `8ce0bcbb3de07b421a8c9edc233edf601d5322e1`; backend unchanged at `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`. Diagnostics disabled. Private endpoint: https://sd-fn-01.tailc14e8b.ts.net:8443/. Rollback `f072a03` remains running.
- Shared dev/main product source: native footprint/chart integration and socket-drain follow-up; native CVD code `730f22c`; native OI code `efe2f0b`. Later release acceptance/evidence commits change no product source. No release tag changed; version remains 0.1.0.
- Genuine native ETH perpetual books, ordinary executions/ticker, candle history/live updates, CVD and reported USD-notional OI passed the diagnostics-off immutable bundle checks on loopback and deployed HTTPS. Direct/staging study checks include workspace reload and 720px screens. Session studies have no historical backfill. Spot candles passed earlier; real spot footprint/CVD ordinary-execution acceptance remains incomplete. OI is perpetual only; no base conversion or cross-venue counting equivalence is claimed. Collected depth/Totals still admit Binance BTC only.
- Latest complete frontend unit run: 2,077 passed, one expected failure, four existing skips; two additional client/shared-cache regressions passed afterward without product changes. Typecheck, normal production build, staging build with OI/tiered CVD selections, seven existing OI/CVD browser workflows and immutable release build passed on Pi5, Node 22.22.0 / pnpm 10.18.1. The exact command/evidence details are in the final increments below.
- Backend unchanged and previously qualified: 1,903 passed, zero failed, seven existing S3-emulator skips, typecheck/build passed. This frontend-only promotion did not rerun its unchanged suite or alter its services/configuration. No provider-storage acceptance inferred.
- Local compiled frontend now serves the same immutable release at http://127.0.0.1:4173 via the installed sandboxed `iq-local-terminal.service`; genuine native study browser acceptance passed. The local application and private market-data forwarding units are now enabled at login; see the Seamless wallet onboarding R1 handoff below. The vault starts locked; signing/read-only ports 8789/8790 remain unbound until an explicitly supported account connection requires reads.
- Protected and explicit opt-in unprotected **testnet** execution paths are implemented and fixture-tested. Mainnet stays read-only/locked in controller, HTTP service and Python bridge. `allowUnprotectedEntries` remains default false. Real credentials/funds are still absent; account ownership, permissions, fees, protection and order lifecycle require external acceptance. Foreground representative Pi performance and venue execution timings also remain unqualified.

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
- Existing SDK pin: `71dc79cd3cd499825f88b01adede2fe8aa183955`; remote HEAD observed `daf237b7e181b600c2a5fc2743c3a14731b5f2d9`. Upgraded in the authenticated-read increment below.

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

## Authenticated read-only service and SDK

Upgraded only the official SDK pin to `daf237b7e181b600c2a5fc2743c3a14731b5f2d9` (1.2.0), rechecked against current upstream HEAD. Other Python dependency pins are unchanged. Upstream native signer binaries are unchanged from the old pin. The installed private virtualenv passes `lighter-signing-worker.py --check-install` on Linux aarch64. This proves library loading, not credentials or execution.

The official SDK's `AccountApi.apikeys` now returns restrictions only for authenticated account reads. The bridge verifies the configured private key against the exact native account/key slot with `check_client`, uses a 60-second auth token, and rejects missing, wrong-slot, malformed or expired restrictions. Only public restriction fields leave the bridge; tokens and signing material do not. Authoritative sources at the new pin: `docs/ApiKey.md`, `docs/ApiKeyRestrictions.md`, `docs/ApiKeySeries.md`, `lighter/api/account_api.py` and `lighter/signer_client.py`. These fields do not establish withdrawal-disabled permission, and no such claim is made.

The existing service core now has two explicit factory profiles. `createTestnetService` retains testnet mutation gates; `createLighterReadOnlyService` accepts only mainnet Lighter read-only accounts. The latter verifies credential scope before account reads, coalesces concurrent reads, reuses native order normalization and exposes no mutation route. Its Python profile independently refuses placement, modification, cancellation, transfer and key-management operations. Mainnet and testnet retain separate endpoints, chains, account identities, ledgers and ownership scopes. An active-orders response with a continuation cursor is rejected as incomplete; the current active-orders API does not expose a cursor request parameter. Fills remain explicitly incomplete. Public pending-order count zero no longer claims authenticated order completeness.

Local launcher (not started with real credentials in this work):

- `IQ_TRADING_LIGHTER_READ_ONLY_CONFIG`: absolute path to a private configuration file using the existing accounts/credentialEnvs schema, with `environment: mainnet`, `mode: read-only` and venue Lighter.
- Each configured credential environment name holds only its dedicated API private key. Do not use an L1 wallet private key.
- `IQ_TRADING_LIGHTER_READ_ONLY_TOKEN`: independent random session bearer token (32+ characters).
- `IQ_TRADING_LIGHTER_READ_ONLY_LEDGER`: separate private durable ledger path; do not reuse testnet.
- Optional `IQ_TRADING_LIGHTER_READ_ONLY_ORIGIN` defaults to exact `http://127.0.0.1:4173`; port defaults to loopback 8790. Hosted-frontend connectivity is not yet qualified.
- `IQ_LIGHTER_PYTHON` points to the locked virtualenv Python. With these variables set privately, run supported Node with `--experimental-strip-types --experimental-transform-types scripts/trading/lighter-read-only-service.mjs`.

The subsequent normal-UI increment below connects this service to account setup and the ticket. No real configuration, keys, account response or token was read or recorded. Mainnet mutations remain unavailable.

Validation:

- Python bridge: 9 tests passed, including profile separation, mutation rejection, exact key slot and expiry.
- Service/ownership tests: 23 passed with fixture adapters, including verified read-only account response and denied mutation routes.
- Foundation/adapters/draft tests: 64 passed. An intermediate extraction accidentally sent mutation ownership checks through authenticated orders; the existing tests caught it, and the original public owner-check path was restored without changing assertions.
- Typecheck, production build and isolated ticket browser workflow passed. Browser evidence remains fixture-only, with the existing ResizeObserver warning; bundle-size advisory unchanged.

Remaining external checks: actual dedicated-key ownership/restrictions/tier/fees, authenticated reads, testnet order lifecycle and production-browser connectivity. No real-money operations, deployment or execution activation occurred.

The updated `pnpm test:trading:foundation` gate includes the new draft, quote, discovery and ownership regressions with bounded concurrency: 76 TypeScript tests, 23 Node service tests and 9 Python bridge tests passed.

## Normal account UI and authenticated working orders

The existing Trading Accounts panel now offers **Lighter authenticated account reads**. Its session token connects only to fixed loopback port 8790, with redirects refused, a 20-second deadline, a 2MiB decoded-body limit and shared in-flight refresh ownership. The controller owns the connection across widgets; closing the account setup does not silently discard the selected account's session. The password input clears immediately and neither token nor account snapshots are persisted. Configured service accounts can be added to the existing registry, but conflicting saved identities are rejected rather than silently redirected.

The selected ticket uses the exact matching verified native account/key snapshot. Balances and working orders flow into the existing bottom tables, and native order lines use the existing chart overlay. Disconnect or failure retains last observed rows, marks coverage unverified and keeps execution locked. Late responses cannot replace a newer session. Fill/order history remains explicitly unavailable in this service increment; no empty complete history is inferred. Public quotes continue through the account worker.

With the read-only service started and its exact allowed origin matching the local frontend, open **Accounts → Lighter authenticated account reads**, enter the service session token and connect. Select that named account in the normal ticket. Inspect **Balances**, **Positions** and **Open orders** in the bottom dock. The token is not the API private key. Use **Disconnect Lighter account reads** to remove this browser session's access; it does not alter venue orders. Hosted HTTPS-to-loopback connectivity is still unqualified.

Verification on Node 22.22.0 / Pi:

- `pnpm test:trading:foundation`: 81 TypeScript, 23 service/ownership and 9 Python tests passed. Added exact response identity, enabled-execution rejection, malformed/stale snapshots, session replacement, coalescing, disconnect cancellation and oversized-body cases.
- `pnpm typecheck` and `pnpm build`: passed; existing chunk advisory unchanged.
- `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts`: passed (18.5s) through normal Accounts controls and the bottom order tab, with mocked authenticated responses and isolated quote socket. Checks token clearing/non-persistence, matching equity, displayed order ID, retained unverified order on disconnect and continuing execution lock. The test caught a browser fetch receiver error, fixed by binding the transport to the browser global. Existing ResizeObserver warning remains.
- Narrow screenshot inspected; the account section and ticket retain the native compact theme. This is a fixture workflow, not real credential acceptance or a foreground performance measurement.

No real service credentials were supplied or loaded, no deployment occurred, and no mutation was sent. Remaining work includes fills/history, native position identity review, execution/protection lifecycle, production connectivity and release qualification.

## Native positions and bounded recent activity

Lighter positions now carry their native market ID and perpetual product, validated against venue metadata with sign and duplicate checks. Metadata is retained for 60 seconds per existing adapter. The chart and selected position readout match the native execution market; the testnet reduce-only service also requires that exact identity. A regression reproduced the previous same-symbol/wrong-native-market reduction being accepted and now passes.

The local read-only service adds the latest 100 inactive orders and 100 trade rows through the pinned SDK. Requests are authenticated, bounded by native endpoint limits and explicit timeouts, and activity refresh/retry is limited to once per minute. Continuation flags remain visible; neither an empty page nor absence of a continuation is presented as a complete historical ledger. Activity failure does not invalidate a successful current-account/working-order read; the UI retains prior activity rows with an unavailable status. Self-matches retain separate buy/sell identities.

Python serializes native order/trade IDs as decimal strings before JSON, preserving uint64 values. Read IDs beyond the SDK's signed-int64 mutation range remain displayable, but cancel/modify rejects them before native signing. This range follows the pinned SDK `ctypes.c_longlong` cancel/modify arguments. Current trigger prices are retained independently of execution-limit prices for stop-loss/take-profit market and limit variants; chart lines use the trigger price and the incumbent stop/target colors. A focused trigger regression failed before this correction.

Recent fills and order history now appear in the existing bottom tabs. Fill fee amounts are explicitly unavailable: the SDK exposes fee integers without sufficient unit documentation to qualify a conversion here. No zero fee is invented. The official `AccountPosition`, `Trade`, `Orders`, `Trades` and order API schemas at the pinned SDK revision are the contract sources. A genuine public mainnet `trades` request verified native BTC market 1, string IDs, millisecond timestamps and a continuation cursor. It was not an authenticated account query.

Validation on Node 22.22.0:

- `pnpm test:trading:foundation`: 92 TypeScript, 24 service/ownership and 11 Python tests passed. Covers native position/product mismatches, wrong-account and duplicate fills, uint64 preservation, signer range rejection, bounded activity retry, conditional trigger prices and native reduce-only scope.
- `pnpm typecheck` and `pnpm build`: passed; existing bundle-size advisory remains.
- Isolated ticket browser workflow passed, including recent-fill fee-unavailable labeling, partial-history status and exact display of order ID `18446744073709551615` in the existing order-history tab. Existing ResizeObserver warning remains. Account activity responses are fixtures, not authenticated venue acceptance.

No real account history, fees or protection lifecycle has been qualified; no deployment or mutation occurred. Mainnet execution, full account recovery qualification, performance measurements and release work remain unfinished.

### Native execution intent binding

The testnet confirmation now captures the reviewed native market ID and perpetual product. Lighter service commands require that identity to match current metadata; the signed adapter independently repeats the check, so a second metadata read cannot redirect a symbol-only intent. Identity is included in idempotency comparison and persisted before dispatch. Replacement reservations must retain the original native identity. Known-order cancellation retains its authoritative native identity and remains independent of quotes.

Existing version-1 ledgers remain readable. Legacy Lighter records without native proof are not migrated from current discovery: reconciliation returns unknown and retains their reservation for manual review. New reconciliation matches account, client ID, base, native `market_index` and product, requires one unambiguous result, and accepts only exact terminal statuses from the pinned official SDK's `lighter/models/order.py`. Partial-fill and pending-cancel text cannot satisfy the terminal predicate. The existing conservative fresh, complete, base-flat check remains required before reservation release.

Regression first failed by reaching signer dispatch for a mismatched/missing native intent. Verification on Node 22.22.0: `pnpm test:trading:foundation` (94 TypeScript, 24 service/ownership, 11 Python passed); `pnpm typecheck`; `pnpm build`; `pnpm exec playwright test --config tests/browser/trading-layout.playwright.config.ts trading-foundation.spec.ts --grep 'signing review'` (1 passed). Service tests include mismatched review identity, changed-identity idempotency rejection, durable identity, and restart of a legacy reservation with no release. These are local fixture/browser checks, not authenticated venue acceptance. Mainnet execution remains disabled.

### Fixed-size validation and protected IOC preparation

The incumbent allocator accepts an explicit base size within an independently validated stop/risk plan. It rounds down to native size precision, preserves a smaller requested size, and rejects an oversized request instead of silently sizing it to the full risk budget. Minimums, fees/slippage provision, account exposure, margin, reservations and risk caps remain enforced. The two size regressions failed against the prior implementation before this change.

Testnet service entries now accept protected IOC in addition to limit/post-only. The supplied fixed price must remain within a fresh destination bid/ask slippage bound (0–1,000 bps); relative-distance plans cannot rewrite that price. Native price rounding is inward, never beyond the authorized cap/floor. Both signed venue adapters recheck quote age after account authorization, before dispatch. A local IOC rejection is explicitly pre-dispatch, while transport uncertainty retains the existing unknown-outcome behavior. Known-order cancellation still does not require a quote. Exact execution terms are durably recorded before dispatch and validated before modifying the ledger. Restart preserves the reviewed size, price and idempotency result.

The Lighter mechanism follows the pinned official SDK `SignerClient.create_market_order_limited_slippage`: native market order with IOC time in force, explicit acceptable price and IOC expiry. IQ uses decimal inward rounding rather than widening a user's limit. Source: `https://github.com/elliottech/lighter-python/blob/daf237b7e181b600c2a5fc2743c3a14731b5f2d9/lighter/signer_client.py`.

Local verification on Node 22.22.0: `pnpm test:trading:foundation` passed 99 TypeScript, 26 service/ownership and 11 Python tests; `pnpm typecheck` and `pnpm build` passed. No UI changes or new browser qualification in this increment. This completes service primitives, not the unified ticket submission workflow. Fixed-size entries without a stop still need an explicit policy that does not fabricate bounded loss; optional protection and mainnet activation remain unfinished. No real venue mutation or deployment was performed.

### Native attached IOC protection

Added the bounded native grouped-order path needed before the unified ticket can safely submit checked SL/TP fields. A new Lighter IOC entry can carry one stop, one target, or both. The service requires the reviewed children to match its validated risk plan, assigns separate durable native client IDs, rejects collisions, and persists all child terms before dispatch. Individual modify commands cannot silently replace a group. Resting limit/post-only attached entries remain unsupported pending their protection lifecycle qualification.

The Python bridge uses the pinned SDK's `CreateOrderTxReq` and `create_grouped_orders`: parent limit IOC, opposite-side reduce-only conditional-limit children, zero child base amount for native executed-size attachment, and OTO/OTOCO grouping. It follows `examples/orders/create_grouped_ioc_with_attached_sl_tp.py` and `create_grouped_orders_cliend_order_index.py`; the official example documents executed-size attachment and cancellation on position sign change. Prices have explicit slippage bounds; a gap beyond a child's limit can leave protection unfilled. No browser synthetic stop or sequential unprotected-entry fallback is used. Invalid group terms never fall back to a plain entry. The bridge keeps ambiguous group results unknown, and the mainnet read-only profile rejects the operation.

A group transaction acknowledgment is not proof of active protection. Reconciliation retains the reservation unless the parent and every child have authoritative terminal proof, followed by the existing fresh complete flat snapshot. A child absent from bounded history remains unknown.

Validation on Node 22.22.0/Python 3.11.2: `pnpm test:trading:foundation` passed 100 TypeScript, 27 service/ownership and 13 Python tests; `pnpm typecheck` and `pnpm build` passed. An offline Pi check constructed the parent/children with the installed pinned SDK's real ctypes structures and loaded its ARM64 native library, without instantiating a signer, loading credentials, contacting a venue or submitting an order. Tests cover durable-before-dispatch children, native scales, distinct identities, no fallback, unknown outcomes, read-only rejection, and child-terminal reservation ownership.

This is local contract coverage, not real grouped-order acceptance. Normal ticket submission/session wiring, confirmed-protection status and warning UI, resting-order protection, and real testnet partial-fill/reduction behavior remain unfinished. Mainnet execution remains locked; no deployment in this increment.

### Shared authenticated testnet account session

The normal Trading Accounts connection now explicitly selects Mainnet read-only (fixed loopback port 8790) or Testnet (8789). Its existing session owner validates the environment, service execution policy, exact Lighter account/key identity, permissions, snapshot freshness and completeness. A testnet service may also contain incumbent Hyperliquid accounts; these stay in their existing flow rather than being imported as Lighter accounts. A mixed-environment response is rejected. Both profiles verify the actual Lighter credential before returning an authenticated snapshot. Recent activity uses the same bounded reader on testnet as on mainnet.

Changing the environment disconnects the previous session and clears the input token; late responses cannot populate the replacement session. Displayed observations are retained but marked unverified. Imported testnet accounts can be selected in the existing ticket, which receives authenticated testnet balances/orders and worker-owned testnet quotes. The ticket remains locked until submission/confirmation wiring is complete; connecting alone does not submit any command. Mainnet remains read-only.

Node 22.22.0 verification: `pnpm test:trading:foundation` passed 103 TypeScript, 28 service/ownership and 13 Python tests; `pnpm typecheck` and `pnpm build` passed. `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts` passed the mainnet-to-testnet account workflow, native scope, fresh testnet quote, token non-persistence, locked submission, narrow viewport and return to the incumbent Hyperliquid ticket. The narrow rendered ticket was inspected. An existing ResizeObserver-loop warning appeared during this browser run. These are isolated fixture/browser checks, not authenticated venue acceptance or foreground performance measurements; no deployment or real orders.

### Shared ticket testnet submission and recovery

The existing ticket now prepares and submits a Lighter testnet native IOC entry with an attached stop and optional target. It uses the controller-owned draft, resolves one fixed native price/size/protection review, requires explicit `TESTNET` confirmation, and refuses confirmation after draft generation/revision or local-service session changes. The service independently validates fresh account/quote data and the reviewed native account, API-key scope and market. Mainnet and diagnostic-fixture submission remain disabled. This qualified implementation subset requires Market plus a native stop; resting entries and an optional no-stop execution policy remain unfinished and are visibly unavailable.

The incumbent local session owns one bounded command request, with no automatic retry, a 20-second fetch/body deadline and a 32 KiB response limit. It restores outstanding attempts from the service ledger, retains unknown attempts through disconnect/reconnect and fences late results. The ticket displays an unresolved attempt and exposes a separate Reconcile action. Only explicit terminal/flat proof releases an unknown attempt; a missing history result does not. The service may prove that a new entry was never recorded under its single command owner, allowing a correctable pre-dispatch rejection without pretending that transport loss was a rejection. Exact account/key scope is part of both the command and its idempotency signature, including the incumbent foundation testnet form.

Confirmation shows account/index/key, native market, size, fixed IOC price, conditional triggers/limits, margin and estimated risk with costs. It explains that bounded conditional-limit exits can remain unfilled through a gap and that acknowledgment does not establish protection. Testnet connection labels now distinguish authenticated testnet access from mainnet read-only access. Shared ticket amounts identify USDC. Notional/margin reservation uses the higher of the order reference and current ask so a short IOC's lower price floor cannot understate known quote exposure.

Validation on Node 22.22.0: `pnpm test:trading:foundation` passed 111 TypeScript, 28 service/ownership and 13 Python tests; `pnpm typecheck` and `pnpm build` passed. Browser commands:

- `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts` — 2 passed, including normal (non-fixture) UI with isolated mocked transports: review, changed-draft rejection, one native grouped request, lost acknowledgment, no resend, explicit reconciliation, environment/token separation and fixture lockout.
- `pnpm exec playwright test --config tests/browser/trading-layout.playwright.config.ts --grep 'manual order confirmation|order review binds|explicit diagnostic|signing review'` — 4 passed, preserving Hyperliquid mainnet confirmation, account-change refusal, diagnostic signing prohibition and foundation review.

The existing ResizeObserver-loop warning appeared in the Lighter browser run; no assertions were removed. The final accounting-only change has focused short-IOC coverage. These results do not establish real testnet execution, native protection lifecycle acceptance, mainnet readiness, foreground Pi performance or deployment. Native working-order modifications, position reductions, confirmed protection warnings, remaining entry policies and external acceptance still need completion before the full release goal can finish.

### Known-order cancellation in the unified table

The existing Open orders table now offers Cancel order for authenticated Lighter testnet BTC/ETH perpetual orders. Review binds the exact account/key, native market and native order ID, requires typed TESTNET confirmation, and rejects account/session changes. Cancellation needs a fresh complete account snapshot but does not require a market quote. Mainnet remains read-only. The review warns that cancellation can race fills and native group rules can affect linked protection.

The existing bounded command owner persists unknown outcomes, prevents repeated dispatch, and exposes Check cancellation after acknowledgment loss. Terminal native order proof is recorded separately from account flatness; it neither claims that cancellation beat a fill nor releases another entry reservation. Reconciliation matches the native order ID as well as client ID, so externally placed orders sharing client index zero cannot collide. Stale or incomplete account observations cannot establish flatness. Retained table rows disappear only when authenticated account state removes them.

Local validation on Node 22.22.0: `pnpm test:trading:foundation` passed 114 TypeScript, 29 service/ownership and 13 Python tests; `pnpm typecheck` and `pnpm build` passed. `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts` passed both workflows, including normal UI cancellation with deliberately stale quotes, lost acknowledgment and explicit reconciliation with exactly one cancellation dispatch. The final service freshness check has focused service coverage. The existing ResizeObserver warning remains. This is isolated local transport/fixture evidence, not genuine testnet cancellation acceptance. No real orders, mainnet execution, deployment or service restart occurred. Position reductions, modifications and the remaining release requirements remain outstanding.

### Incumbent Hyperliquid 75% close preset

The existing Positions table now includes 25/50/75/100% closes. The added 75% action uses the same decimal round-down sizing, account/position/quote recheck, explicit confirmation and reduce-only IOC owner. Partial closes retain protective orders; a confirmed flat position still requires separate approval before protective-order cancellation. Lighter position-close wiring remains outstanding.

On Node 22.22.0, `pnpm exec vitest run tests/trading-model.test.ts --maxWorkers=2` passed 8 tests; `pnpm exec playwright test --config tests/browser/trading-layout.playwright.config.ts --grep 'position close'` passed 3 workflows for 25%, 75% and full close. The isolated mock transport verified exact 75% size and retained protection, without venue mutations. `pnpm build` passed, including TypeScript checking; the existing chunk-size advisory remains.

### Lighter testnet position reductions

The existing Positions table now prepares 25/50/75/100% or custom-size closes for the selected, certified Lighter BTC/ETH perpetual. A review binds the signed native position size, account/key/environment, market ID, exact rounded-down quantity and a fixed IOC price bound from fresh execution bid/ask. Mainnet remains read-only. Changed positions, stale quotes/accounts, expired reviews and account/session changes reject submission. The visible Close slippage field shares the ticket's setting. Custom input remains resident through quote updates; account changes clear it. Positions and Trading independently retain the same bounded quote stream, without keeping the chart's ticket overlay active after the ticket closes.

The service reuses native reduce-only IOC signing and the durable command ledger. A pending or acknowledged close blocks another close or entry in that native market, including after restart. Explicit reconciliation requires native terminal order proof and a subsequent fresh complete account read before releasing the close's pending ownership. This does not claim a full fill, a flat account or release another entry's risk reservation. A missing bounded-history result stays unknown. IQ neither synthesizes a stop for a reduction nor automatically changes protective orders. Native group behavior can affect protection; confirmed remaining protection coverage still needs its dedicated UI and real venue qualification.

Contract reference: the pinned [official Lighter signer](https://github.com/elliottech/lighter-python/blob/daf237b7e181b600c2a5fc2743c3a14731b5f2d9/lighter/signer_client.py) exposes reduce-only native order submission; the existing verified adapter/bridge supplies integer amounts and IOC expiry. No SDK, private credentials, deployment configuration or production execution policy changed.

Validation on Node 22.22.0: `pnpm test:trading:foundation` passed 118 TypeScript, 30 service/ownership and 13 Python tests; `pnpm exec vitest run tests/trading-controller.test.ts --maxWorkers=2` passed 12 tests, including independent quote ownership. `pnpm build` passed TypeScript checking and production bundling. The Lighter read-only/shared-draft browser workflow passed; the final combined normal-UI entry/cancel/close workflow passed with `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts --grep 'normal ticket'`. The expanded scenario has a 60-second ceiling because it deliberately waits for quote expiry before three separate recovery workflows. Intermediate failures exposed stale button refresh and an incorrect accessible slippage label; both were fixed without removing assertions. `pnpm exec playwright test --config tests/browser/trading-layout.playwright.config.ts --grep 'position close'` passed all 3 incumbent Hyperliquid close workflows. Existing ResizeObserver and bundle-size advisories remain.

Desktop and 720px screenshots: `artifacts/lighter-trading/position-close.png` and `artifacts/lighter-trading/position-close-narrow.png`. The narrow view was inspected after controls were wrapped. All mutation checks used isolated mocked transports; no real testnet/mainnet orders or deployment occurred. Mainnet activation, native protection-status UI, modifications, remaining entry policies and real-service acceptance remain unfinished.

### Native position-protection observations

Lighter positions and the shared ticket now show an expandable stop-coverage observation. It is derived only from fresh complete authenticated orders for the exact account/native perpetual and reducing side. The normalizer and local account transport preserve native trigger state and expiry. Positive-quantity stop orders waiting on a mark-price trigger can contribute coverage; parent-waiting, missing/unknown trigger states, zero-size children, in-progress requests and stale/disconnected snapshots cannot. Filled/canceled/expired stops do not count. Working stops without mark-price waiting proof are labeled for execution inspection, not represented as armed stops.

Coverage is the largest individually armed stop's remaining size divided by the current position, capped at 100%; linked orders are never summed. Expanded details identify the stop and target IDs, quantities, triggers and limits, and explain that orders may change or fail to fill. A successful transaction or configured draft never supplies coverage. Actual native group sizing and lifecycle acceptance remain part of real testnet qualification; zero-size native position-tied protection remains unquantified rather than being assumed to cover the position.

Sources: the pinned [official SDK Order model](https://github.com/elliottech/lighter-python/blob/daf237b7e181b600c2a5fc2743c3a14731b5f2d9/lighter/models/order.py) defines order and trigger states; the [official create-order circuit](https://github.com/elliottech/lighter-prover/blob/main/circuit/src/transactions/l2_create_order.rs) assigns conditional orders to mark-price trigger state and the pending account-order tree. The calculation is an IQ observation of those fields, not a venue guarantee of execution.

Node 22.22.0 validation: `pnpm test:trading:foundation` passed 124 TypeScript, 30 service/ownership and 13 Python tests. `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts` passed both workflows; the normal workflow was rerun successfully after the full-width detail-row layout change. It checks 100% then 50% observed coverage, parent-waiting state, missing stop, disconnected state, and ticket/table agreement. The final execution-inspection copy has a focused 5-test protection run. `pnpm build` passed typechecking and production bundling. Updated desktop/narrow `position-close` screenshots show partial coverage; the narrow layout was inspected. Existing ResizeObserver and bundle-size advisories remain. These are local fixture/browser results; no real venue orders, deployment or production activation occurred.

### Native modification quantity and version correction

Before enabling normal UI edits, a regression reproduced an incumbent adapter error: for a requested remaining size of 0.01 after 0.00766 filled, IQ sent native `baseAmount=1000` at five decimals instead of the required total `1766`. The fixed path adds validated prior fills to the requested remaining size. Active-order normalization now retains initial size, filled size and native order version; missing or contradictory quantities block modification instead of being assumed zero.

The service persists the exact native total and next order version before dispatch. The adapter checks those terms and preserves native conditional-limit order types when modifying their price/trigger. The Python bridge forwards the version and explicit configured API-key index to the existing SDK method, rejecting missing, zero or out-of-range versions. The installed SDK signature was checked offline for both arguments. No package pin or credential configuration changed.

The [official modify circuit](https://github.com/elliottech/lighter-prover/blob/main/circuit/src/transactions/l2_modify_order.rs) subtracts previously matched quantity from the submitted total and accepts a nonzero version only when it increases the stored version. This is a monotonic version fence, **not** compare-and-swap against every external writer: a writer using the venue's nil version need not advance the version. Fresh reviewed-term checks and explicit reconciliation remain required when wiring normal UI edits.

Node 22.22.0 validation: `pnpm test:trading:foundation` passed 132 TypeScript, 31 service/ownership and 14 Python tests. The quantity/version regression failed before the fix and passed afterward. Tests cover partially filled totals, conditional-limit preservation, missing/inconsistent quantity proof, version bounds, persist-before-dispatch terms, uncertain acknowledgment and restart idempotency. A focused adapter rerun and service modification check passed after tightening native scope validation. `pnpm build` passed typechecking and production bundling, retaining the existing bundle-size advisory. No UI changes or new browser acceptance in this increment; no real modifications or deployment. Normal table/chart modification review and outcome reconciliation are still outstanding.

### Reviewed modifications and durable observation

Lighter modification admission now requires the exact native order terms shown at review, including account/market/order identity, quantities, version, trigger state, expiry and order kind. Another edit to that native order is blocked until the prior attempt is rejected, observed or terminal. The persisted proof includes total size and preserved native kind/time-in-force. Optional fields are omitted consistently in memory and JSON; a regression caught and fixed a discrepancy before dispatch.

Reconciliation can observe the exact modified version, total, side, reduction flag, price and trigger in a fresh complete account snapshot, including after additional partial fills. A different or later version does not prove this edit. Legacy records without the proof remain unresolved. The durable observation survives restart and older client responses; it neither declares a position flat nor releases the controlling entry reservation. Terminal-order observation is likewise separate from financial flatness. External nil-version writers remain the previously documented limitation; these checks are not venue compare-and-swap.

Node 22.22.0: `pnpm test:trading:foundation` passed 135 TypeScript, 31 service/ownership and 14 Python tests; `pnpm build` passed typechecking and bundling with the existing chunk-size advisory. The focused service modification test passed again after adding terminal-with-open-position assertions. Coverage includes lost ACK, restart, second-edit exclusion, changed reviews, exact observation, later fills, legacy/incomplete proofs, stale client responses and retained reservations. No UI behavior was added in this increment, no real venue mutation occurred, and nothing was deployed. Normal order-edit controls/chart interaction and real testnet qualification remain outstanding.

### Normal Open orders exit editing

The existing Open orders table now exposes an expandable native exit editor for qualified Lighter testnet BTC/ETH perpetuals. It reviews remaining size, limit price and conditional trigger price while preserving side, reduction scope and native kind. Fields remain resident during account/quote refreshes; the original order stays visible through submission and unknown outcomes. The editor occupies a full-width detail row so its fields remain usable in a narrow dock.

Reviews are immutable, expire after 30 seconds and bind account/session generation, native order terms and the confirmed position size. A changed order/position, missing version/fill proof, inactive trigger, unsupported identity or imprecise/oversized amount blocks dispatch. A partial position close still permits shrinking an oversized exit. The existing local command owner retains unknown attempts across reconnect and prevents resubmission; “Check edit” uses the prior intent. Only authenticated observation updates the displayed native order. Entry-order editing still needs the original controlling risk plan and is explicitly unavailable in this UI; chart-driven live modification remains outstanding. Mainnet mutation stays locked.

Node 22.22.0 validation:
- `pnpm test:trading:foundation`: 140 TypeScript, 31 service/ownership and 14 Python tests passed.
- `pnpm exec vitest run tests/trading-controller.test.ts --maxWorkers=2`: 14 passed, including account/session/order/position/expiry fences and one-shot review consumption.
- `pnpm build`: typecheck and production build passed; existing chunk-size advisory remains.
- `pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts --grep 'normal open orders'`: passed after the final changes; lost ACK, resident inputs, original-order retention, reviewed native terms, reconciliation without resend, desktop and 720px screenshots.
- Same config with `--grep 'normal ticket'`: existing entry/cancel/close and protection workflow passed. The unchanged draft/Hyperliquid-switch workflow also passed during this increment. Combining all edit steps into the longer workflow initially reached an unverified-account state at a late protection assertion; the scenarios now run in fresh contexts with their original assertions and unchanged read limits. This does not qualify sustained real-provider activity near those limits.
- `pnpm exec playwright test --config tests/browser/trading-layout.playwright.config.ts --grep 'position close'`: all three existing Hyperliquid close workflows passed.

Screenshots: `artifacts/lighter-trading/order-edit.png` and `order-edit-narrow.png`. These are isolated Pi Chromium fixture results, not real trading or foreground performance qualification. Existing ResizeObserver warnings remain. No real credentials, orders, deployment, flags or collector configuration changed.

### Shared native exit proposals on the main chart

Live Lighter reducing orders now use one transient proposal in the existing controller-owned draft store. Open orders inputs and chart dragging update that same price/trigger/remaining-size state. The chart retains the solid authoritative order and draws a separate dashed amber proposal with native order ID and an unconfirmed label. Dragging a conditional order changes its trigger only; its execution limit remains explicit in the table. Discard removes the proposal. Escape restores only the drag's prior proposal, fenced against newer input or account changes.

Preview eligibility requires fresh authenticated native order identity, fill/version proof and supported active order semantics. This is separate from execution permission: mainnet read-only accounts can prepare a proposal, but cannot submit it. Testnet order lines remain suppressed on mainnet candle charts. The existing testnet table review consumes the shared proposal, binds its revision, and retains it through an uncertain result until explicit reconciliation observes the edit or terminal order. Changed native terms keep the proposal non-executable rather than silently rebinding it.

Node 22.22.0: `pnpm test:trading:foundation` passed 142 TypeScript, 31 service/ownership and 14 Python tests; the focused controller suite passed 14 tests. `pnpm build` passed typechecking and bundling. The Lighter browser `one ticket` workflow passed with real pointer drag, Escape, chart/table synchronization, preserved native price, discard, zero mutation requests, testnet overlay suppression and Hyperliquid switching. `normal open orders` passed its reviewed testnet modification and lost-ACK recovery workflow with the shared proposal. Three existing Hyperliquid browser workflows passed (`chart context|testnet panel|chart trade overlay bounds`), covering drag/review, environment isolation and repeated overlay cleanup. Existing ResizeObserver warnings and a fixture-only drawing-storage-key warning were emitted; the chunk-size build advisory remains.

`artifacts/lighter-trading/order-drag.png` shows the authoritative stop and separate proposed level on two analysis venues. Updated order-edit screenshots include Discard. These are local isolated fixture results on the Pi, not authenticated real-service execution, foreground latency measurements or deployment. Mainnet execution, entry-order edits, remaining live-position/ticket transitions and release qualification remain outstanding.

### Grouped protection expiry correction

The Python bridge now resolves the existing 28-day protection expiry once, as an explicit Unix-millisecond value shared by all children. The IOC parent retains expiry zero. Previously each child carried the SDK's `-1` sentinel. The [official Go signer](https://github.com/elliottech/lighter-go/blob/main/sharedlib/main.go) resolves that sentinel with a separate clock read per order, while the [grouped-order verifier](https://github.com/elliottech/lighter-prover/blob/main/circuit/src/transactions/l2_create_grouped_orders.rs) requires equal OTOCO child expiries. Crossing a millisecond boundary could therefore invalidate the group. No retry, unprotected fallback, signing permission or lifetime expansion was added.

A controlled advancing-clock regression failed before the fix for OTO and OTOCO; it now verifies one clock read, explicit identical child expiry and unchanged zero parent expiry. Node 22.22.0: `pnpm test:trading:foundation` passed 142 TypeScript, 31 service/ownership and 15 Python tests; `pnpm build` passed typechecking and bundling (existing chunk-size advisory). `python3 scripts/trading/lighter-signing-worker.test.py` also passed independently. This is local bridge conformance, not authenticated venue acceptance. No UI changed in this increment.

Resting-parent qualification remains in progress. The [official matching engine](https://github.com/elliottech/lighter-prover/blob/main/circuit/src/matching_engine.rs) triggers linked children using filled size when the parent becomes terminal; partial fills of a still-resting parent must not be described as active protection. The forthcoming limit/post-only path must preserve that distinction, the existing protection observations and terminal-child reconciliation. This correction does not enable resting protected entries or mainnet execution.

### Reviewed resting testnet entries

The existing Lighter ticket now prepares limit and post-only entries with native attached stop/optional target, using the same reviewed command, risk allocation, durable admission and unknown-outcome handling as IOC. Blank limit price resolves the fresh midpoint once at review; an explicit price stays fixed. Post-only is a compact Advanced checkbox and switching to Market clears it. Reviews state order kind, fixed price, 28-day resting lifetime and the possibility of unprotected partial fills while the parent is working. The current testnet policy still requires a stop; this is not the final optional-protection entry policy.

The adapter and service retain exact native identity, full-stop/risk-plan matching, bounded child execution prices and distinct child IDs. The Python bridge submits one native group: correct parent GTT/post-only TIF, identical explicit parent/child expiry, zero child base amounts and reduce-only opposite-side exits. No unprotected fallback or resend was added. Restart validation accepts the persisted kind; risk remains reserved until parent and all children are terminal and the account is independently flat. Mainnet stays locked, and entry editing still requires additional controlling-plan work.

Regression-first evidence: the two new draft tests failed on the prior Market-only guard, then passed after implementation. Local Node 22.22.0 validation passed 146 foundation TypeScript tests, 33 service/ownership tests, 16 Python tests, 14 controller tests and `pnpm build` (typecheck plus production bundle; existing chunk-size advisory). Isolated Pi Chromium `normal ticket limit` and `normal ticket post-only` workflows passed: normal controls, typed TESTNET review, changed-draft rejection, exact transmitted kind/price/native identity, lost acknowledgment, disabled duplicate action and reconciliation without resend. Service regressions cover all three entry kinds across a real local service restart, preserving child-terminal proof before reservation release. These are fixture/local-service checks, not authenticated venue qualification or foreground performance measurements.

The existing Lighter `normal ticket ioc` browser workflow also passed entry/cancellation/partial-close recovery, and Hyperliquid `testnet panel` passed its mainnet-chart isolation workflow. Both emitted the existing ResizeObserver warning. No deployment, real orders, credentials, collector settings or retention changed.

### Entry draft to observed exposure

A fresh, complete authenticated snapshot of the selected native perpetual now retires the entry proposal when a position or working non-reducing order first appears. The store increments the draft revision to invalidate old reviews, preserves the old values internally, and switches the ticket to management mode. Old draft entry/SL/TP lines disappear; authoritative position and order lines, including separately reviewed exit-edit proposals, remain. Entry controls are hidden and cannot alter the retired draft. Close slippage stays independently editable. The original Hyperliquid controls are restored when switching back to its incumbent connection.

“New entry” deliberately starts a blank proposal while retaining actual positions, orders and any independent exit-edit proposal. Subsequent refreshes of the same observed exposure do not erase that new draft. This action does not unlock execution, release pending intent reservations or cancel protective orders. Returning flat does not resurrect a previously submitted proposal. Stale/incomplete observations, wrong account/native market/product, reducing orders alone and terminal orders do not trigger the transition; the exposure observation timestamp cannot regress within the selected context. Account changes reset the transient mode. This is presentation/review state, not proof that a particular transaction filled.

Two regressions failed before the change, proving retained draft protection and inappropriate entry suppression. Local Node 22.22.0 checks: foundation suite passed 148 TypeScript, 33 service/ownership and 16 Python tests; final focused draft/controller suite passed 36 tests. Production typecheck/build passed after final styling (existing chunk-size advisory). The isolated Pi Chromium shared-ticket workflow verifies management mode, hidden entry fields, native-order editing, New entry reset without cancellation, zero mutation requests and return to Hyperliquid. The existing IOC entry/cancel/close recovery workflow also passed; its existing ResizeObserver warning remains. Updated `artifacts/lighter-trading/order-drag.png` shows the compact management ticket beside the authoritative stop and separate proposed edit. These are local fixture checks, not real execution, foreground performance qualification or deployment.

### Durable original entry plan binding

New Lighter entry records retain a bounded, whitelisted copy of the original reviewed risk plan alongside native execution and child identities. The service checks that persisted plan identity, side, price and slippage match the entry, and that any attached stop/target matches its retained protection allocation. Before a working-entry modification, the proposed plan must preserve original side, stop, risk authorization, targets, coverage and slippage/drift terms. Entry price/size and review time remain independently revalidated through the incumbent allocation. Existing attached child prices are validated against the proposed entry without pretending an individual parent edit changes those children. Partially filled entry edits remain explicitly unqualified.

A local-service regression reproduced acceptance of a fabricated replacement stop after restart (HTTP 200 instead of the required rejection). It now rejects changed stop/risk/coverage/target terms with zero modifications and accepts a valid price-only edit. Corrupt persisted plan identity/protection is rejected. Version-1 legacy records without the new field still load and reconcile, but cannot authorize entry edits from an invented plan; a restart test proves that boundary. Native reservation maxima, unknown-outcome ownership and child-terminal release rules remain unchanged. The normal Open orders entry editor remains to be connected to these original terms; this increment does not claim that UI path complete.

Node 22.22.0 local validation: `pnpm test:trading:foundation` passed 148 TypeScript, 34 service/ownership and 16 Python tests; `pnpm build` passed typechecking and bundling with the existing chunk-size advisory. After the final persisted-protection consistency check, the complete service/ownership suites passed again. No frontend behavior changed, so browser workflows were not rerun for this increment. No real venue mutation, credentials, mainnet activation or deployment occurred.

### Unfilled entry edits in the existing ticket and chart model

The authenticated testnet reader now imports a whitelisted original entry control from the durable ledger, binds it to account/scope/native market/client order ID and refuses changed or ambiguous controls. The controller carries that proof with the existing draft data. Open orders and the shared chart edit proposal can now prepare price/remaining-size changes for an unfilled limit/post-only entry with matching original authority. Review preserves the original stop/risk/target terms, explicitly says attached protection remains pending while the entry works, and fences the empty-position observation as well as native version/fill terms. Unknown outcomes retain the original order and proposal until existing explicit reconciliation observes the edit; no equivalent retry is sent.

Both browser preparation and service admission additionally require fresh authenticated observation of every original child: exact account/market/client ID, pending parent-trigger status, zero size, opposite reduce-only direction, native conditional-limit kind and original execution/trigger prices. A saved plan alone does not prove that its protection still exists. Missing, altered, active, duplicated or unrelated children prevent entry editing. Partial-fill entry edits, external entries without a durable plan, and mainnet mutation remain unqualified; they are not silently approximated or unlocked. Existing reducing-exit modification remains independent.

Node 22.22.0 validation passed: 150 foundation TypeScript tests, 34 service/ownership tests, 16 Python tests, 14 controller tests and production typecheck/build. Additional focused draft/local-reader checks passed after expanding child-proof and original/proposal-line assertions. The isolated Pi Chromium entry-edit workflow passed normal table controls, original stop review, one uncertain mutation, disabled repeat action, reconciliation without resend and unchanged child terms. The existing reducing-exit edit/recovery browser workflow also passed. The first new browser run used the parent row selector instead of the incumbent separate editor row; correcting that selector made the workflow pass without weakening assertions. The existing ResizeObserver warning and chunk-size advisory remain. Actual pointer-driven entry editing was not tested on a testnet chart because testnet overlays intentionally remain suppressed on mainnet candles; shared model/primitive behavior is covered by fixtures. No real authenticated mutation, deployment or mainnet activation occurred.

### Public candle release qualification

At code `a7aecca53d974d678a63276ae41e04f6b112cff9`, the normal market picker/chart passed real public-data checks both directly (`5173`) and through the staging proxy (`5174`). Lighter BTC perpetual native `1`, ETH perpetual `0`, and ETH spot `2048` each loaded 500 native historical candles and received a subsequent candle update. Perpetuals changed OHLCV; spot advanced candle timestamp. The spot result does not establish executed-trade or order-book acceptance. Both isolated browser runs recorded zero page errors. Catalogue discovery returned 220 Lighter listings and 7,883 total listings. Evidence is in `artifacts/market-selector-lighter-r1-{direct,staging}-verified-live.json`, with matching search, favourites and narrow screenshots.

The live verifier now requires a new candle timestamp or changed OHLCV; a revision-only update cannot pass. It records source SHA, observation time, browser version and changed fields. These checks ran on Pi ARM64 Chromium 156.0.8078.79 headless software rendering, not foreground performance qualification. Full frontend `pnpm exec vitest run --maxWorkers=2` passed 196 files/1,921 tests, with four existing skipped files/tests and one expected failure; no skips were introduced by this increment.

Read-only release preflight found deployed frontend `9c2086322f367cc89892b35b40bdbffed90a1f7c` and backend `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`. Existing Docker frontend/history/current services were healthy, with approximately 148 GB disk available. No service, ingestion or retention changes were made. Hosted HTTPS cannot connect to the signer under its exact loopback HTTP-origin policy; the supported local compiled frontend arrangement still requires browser qualification and reliable startup integration. Mainnet execution remains locked and real authenticated acceptance remains outstanding.

### Local read-only user-service template

`ops/systemd/iq-lighter-read-only.service` provides a deliberately non-installed user unit for the existing authenticated mainnet read-only entry point. It does not start signing or enable mutations. Before installation, create the private state directory `~/.local/state/iqterminal`, set the checkout WorkingDirectory, and create mode-0600 `~/.config/iqterminal/lighter-read-only.env`. Supply absolute `IQ_NODE` (qualified Node 22 binary), `IQ_TRADING_LIGHTER_READ_ONLY_CONFIG`, `IQ_TRADING_LIGHTER_READ_ONLY_LEDGER`, bearer token and each configured credential variable there. Keep the origin exactly the local frontend origin (default `http://127.0.0.1:4173`) and port 8790. Never put these values in the unit or repository. The unit restricts writes to the private state directory, uses umask 0077, drains on stop and does not automatically restart ownership/credential failures. Installation and actual credential/browser startup acceptance remain pending; this template alone is not service qualification.

The companion `ops/systemd/iq-trading-testnet.service` uses a separate `~/.config/iqterminal/trading-testnet.env` and the existing strictly testnet CLI. Configure `IQ_TRADING_TESTNET_CONFIG`, `IQ_TRADING_TESTNET_TOKEN`, `IQ_TRADING_TESTNET_LEDGER`, exact `IQ_TRADING_TESTNET_ORIGIN`, and optional port (8789 default), alongside the absolute Node path and dedicated testnet credential variables. Use a different ledger from mainnet reads. Neither template is enabled by the repository. To install a qualified template, copy it into `~/.config/systemd/user/`, run `systemctl --user daemon-reload`, then explicitly start the selected unit. Stop it with `systemctl --user stop <unit>`; inspect failures before restarting and never remove ownership locks as automatic recovery. Enabling at login is a separate deliberate `systemctl --user enable <unit>` action. These templates require user mount-namespace support for their filesystem sandbox; an unavailable namespace is an installation blocker, not permission to remove protections silently.

Backend code `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73` passed `pnpm typecheck` and `pnpm build` under Node 22.22.0. Full bounded backend tests remain in progress at this documentation update.

### Actual Chromium loopback boundary check

`node --experimental-strip-types --experimental-transform-types scripts/trading/read-only-browser-check.mjs` passed on Node 22.22.0 / Chromium 156.0.8078.79. An explicit fixture adapter ran behind the actual HTTP service while Chromium fetched across loopback ports, exercising real preflight/CORS: authenticated read 200, read-only mainnet state, invalid bearer 403, mutation 403, different localhost origin blocked, zero adapter mutations. Temporary servers/browser/ownership files are disposed. No browser security bypass or request interception was used. This proves the local HTTP security boundary only; compiled IQ UI integration, installed systemd sandbox and real credentials remain separate acceptance gates. Initial invocations used unavailable tsx, omitted the repository's transform-types flag, then requested forbidden port zero; the final command uses incumbent Node flags and a fixed isolated test port 19947.

Startup correction: both units now execute the qualified Node binary directly with `--experimental-strip-types --experimental-transform-types`, matching the existing service-test command. The frontend has no installed tsx command; requiring one in the first templates was incorrect. Both corrected units pass `systemd-analyze --user verify`, and the real Chromium boundary probe passed using those Node flags. Node emits its expected experimental transform warning. No new runtime dependency is required.

### Compiled-client local connection

`IQ_READ_BROWSER_COMPILED=1 node --experimental-strip-types --experimental-transform-types scripts/trading/read-only-browser-check.mjs` passed using the staging production bundle built at `988ef1a` with `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm build --mode staging`. The existing static server served the bundle on exact loopback origin `http://127.0.0.1:4173`; normal Accounts → Lighter authenticated account reads → session-token → Connect controls connected to the actual read-only HTTP service on 8790. The UI displayed authenticated mainnet reads connected with execution locked. Real Chromium preflight/authentication, wrong-token rejection, mutation rejection and wrong-origin blocking then passed with zero mutations. No routes were intercepted and no security bypass was used. This harness deliberately uses an explicit fixture adapter; it does not qualify venue credentials or a deployed immutable release. Initial fixture failures exposed missing verification metadata and `fillsComplete:false`; both were corrected to the incumbent validator contract, without changing product validation. The fixed-port test fails if another service owns 4173/8790 rather than replacing it. Temporary resources drain on exit. Backend full tests continue separately.

### Remaining startup and entry-policy gates

Actual user-manager probe `systemd-run --user --wait --pipe --collect -p NoNewPrivileges=true -p PrivateTmp=true -p ProtectSystem=strict -p ProtectHome=read-only /usr/bin/true` failed before launching the transient unit: `Process org.freedesktop.systemd1 exited with status 1`. Therefore static unit verification and direct CLI/browser acceptance do not establish installed user-service or sandbox startup on this session. Do not remove sandbox controls to mask that block; verify from a working Bookworm user manager before enabling either unit.

Optional-stop submission remains incomplete: `TestnetEntryCommand`, `TradePlan`, allocation, durable reservations and original entry-edit authority currently use a stop-based risk contract. Removing only the controller guard would not deliver an honest unprotected-entry policy. UI draft SL/TP toggles remain optional, while actual normal testnet entries explicitly require native stop protection. A separate bounded notional/margin authorization with explicit unbounded stop-loss risk is still needed to qualify unprotected fixed-size entries; risk-based sizing must continue requiring an independent valid stop. No fabricated stop or zero-risk substitution has been introduced. Real funded-testnet credential availability has been requested using configuration paths only, never secret values.

### User-manager diagnosis and sandboxed compiled probe

The earlier user-manager failure was traced to this shell's stale `DBUS_SESSION_BUS_ADDRESS` (`/tmp/dbus-…`), not absent Bookworm user-manager support. `loginctl` showed user 1000 active with linger enabled and `/run/user/1000/bus` present. Selecting that existing bus explicitly with `XDG_RUNTIME_DIR=/run/user/1000 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus` made the same sandboxed `/usr/bin/true` transient probe pass. No session configuration was changed.

The complete compiled account UI/service probe then passed under an actual transient user unit with `NoNewPrivileges=true`, `PrivateTmp=true`, `ProtectSystem=strict`, `ProtectHome=read-only`, checkout WorkingDirectory and `IQ_READ_BROWSER_COMPILED=1`. Command: prefix the existing probe Node command with `systemd-run --user --wait --pipe --collect` and those `-p` settings, using the verified user-bus environment above. It completed exit 0 in 8.795 seconds, with authenticated UI connection, rejected invalid token/mutation, wrong-origin block and zero mutations. This qualifies transient sandbox compatibility with an explicit fixture adapter and compiled bundle; it does not install either persistent credential-bearing unit or establish real venue acceptance. Earlier statements that user-manager startup was blocked are superseded by this diagnosis. Persistent-unit configuration still requires private credentials, absolute runtime paths and explicit installation.

### Disconnected account-session error fencing

A focused controller regression reproduced a late rejected local connection restoring its obsolete error after explicit disconnect. The connection catch now updates visible error state only while its generation remains current and the controller is alive. The caller still receives the rejection; pending ownership/drain and bounded admission remain unchanged. Regression failed before the fix (14 existing tests passed), then controller plus local-reader suites passed all 35 tests. Node 22.22.0 `pnpm build` passed typecheck and production bundling with the existing chunk advisory. This changes connection status fencing only, with no execution route or financial-policy change. Backend full tests remain running separately.

### Local compiled frontend startup template

`ops/systemd/iq-local-terminal.service` runs the existing static/proxy server at `http://127.0.0.1:4173` with Pi upstream routing, matching both local service origin defaults. Its private `~/.config/iqterminal/local-terminal.env` supplies absolute `IQ_NODE`, `IQ_STATIC_ROOT` (qualified immutable dist directory) and `IQ_RELEASE_FILE` (matching real release manifest). Adjust WorkingDirectory to the checkout containing the static server. Use the existing staging tunnels for upstream ports; this unit neither starts collectors nor substitutes fixtures when a tunnel fails. Static unit validation passed. No immutable manifest was fabricated for deployment, and this template is not installed/enabled. Install/start only after the normal release builder has produced the matched artifact; stop the frontend with `systemctl --user stop iq-local-terminal`. The private fixture manifest used by browser tests is not a release artifact. Keep the local frontend, read-only service and testnet service independently stoppable. User-manager commands in this shell require the verified `/run/user/1000/bus` environment described above.

### Accounts reopen and session-token recovery regression

The compiled reload/reconnect workflow reproduced a real Accounts dock defect: after workspace reload, footer Accounts selected its existing panel but left the bottom edge collapsed. A screenshot confirmed only the Trading Accounts tab strip was visible, with its controls hidden. Expanding the bottom edge after moving/selecting the incumbent panel fixes this existing-panel path. The compiled workflow then passed account connection, reload, normal footer reopen, empty token field, absence of the token in browser localStorage, reconnection and explicit disconnect clearing the field. Invalid-token/mutation/wrong-origin assertions still pass with zero adapter mutations. The first restored-layout attempts failed before the fix; a bounded layout-restoration pause alone did not resolve the defect. The browser harness retains the actual persisted layout and uses normal controls without force-clicks or DOM exposure overrides.

Node 22.22.0 production typecheck/build passed with the existing advisory. Complete foundation gate at `4e1fb62` passed 150 TypeScript, 34 service/ownership and 16 Python tests; subsequent product change only re-expands the existing Accounts dock, verified in the compiled Chromium workflow. This remains explicit fixture account evidence, not real credential acceptance or deployment.

### Completed backend release gate

Backend unchanged code `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`, Node 22.22.0 / pnpm 10.18.1: `NODE_ENV=test pnpm exec tsx --test --test-concurrency=2 tests/*.test.ts` completed exit 0 in 913.339 seconds, 1,910 tests total, 1,903 passed, zero failures/cancellations, seven skipped. The skips are existing signed/local S3 emulator integration cases (native ready/packed footprints, immutable graph, conditional-write absence, backup proofs, signed PUT/GET and spool restoration); they are not executed-provider evidence. No tests or integrity guards were removed/changed to obtain this result. `pnpm typecheck` and `pnpm build` also passed at the same backend SHA. The shell emitted an existing profile `nvm: command not found` warning, but commands used the explicitly qualified Node PATH. No backend source changes, collectors, retention settings, real storage queries or deployment were involved.

Latest frontend product code for the Accounts reopen correction is `f608416a729f01040d2be1a71fca5fbee69bb9cd`; its preceding build and compiled-browser run used the identical changed product source plus the token-workflow harness. Later documentation-only commits must not be confused with a new product build. Merge/deployment, optional-stop execution authorization, genuine funded-testnet and authenticated mainnet acceptance, and foreground Pi performance remain open.

### Final shared regression rerun after Accounts/session fixes

Frontend source `e80ddc327867af6c5c4ad9ce6169e8036de0ffeb` (product code `f608416a729f01040d2be1a71fca5fbee69bb9cd`) passed `pnpm exec vitest run --maxWorkers=2`: 196 passed files, four existing skipped files, 1,922 passed tests, one expected failure and four skipped tests; exit 0 in 86.61 seconds. No new skips. `pnpm exec playwright test --config tests/browser/trading-layout.playwright.config.ts --grep 'testnet panel|chart context|chart trade overlay bounds'` passed all three Hyperliquid browser regressions in 35.6 seconds, preserving draft drag ownership, mainnet/testnet chart isolation and repeated overlay/subscription cleanup. Existing ResizeObserver warnings remain. `git diff --check origin/main...HEAD` passed. Current fetched main/dev are ancestors of the candidate (42/39 commits behind at this check), with no divergent work to overwrite. Release-builder clean/aligned-ref requirements remain intact; this evidence does not itself authorize unqualified execution or claim deployment.

### Private service configuration admission

Both actual CLI entry points now read configuration through `readPrivateConfiguration`: absolute path, no final-component symlink, regular file owned by the running user, no group/other permissions, descriptor-bound read and a 256 KiB byte ceiling. This enforces the existing private configuration instructions before adapters/credentials start. It does not chmod files automatically or print their contents. Configure JSON files with mode 0600; private parent directories remain the operator's responsibility. The explicit programmatic fixture API remains unchanged.

Node 22.22.0 focused tests cover accepted private JSON, public permissions, symlink/directory/relative paths, oversized bytes and malformed JSON. The complete service/ownership/private-config command passed all 35 tests; `git diff --check` passed. The new regression is included in `pnpm test:trading:foundation`. This CLI-only change introduces no browser product or dependency changes; preceding production bundles remain applicable to frontend code. Actual credential-bearing startup remains pending.

### Real public BBO sequence qualification

At source `9318bd1`, `IQ_BOOK_EVIDENCE=artifacts/lighter-public-book-live.json node --experimental-strip-types --experimental-transform-types scripts/trading/lighter-public-book-check.mjs` passed on Pi Node 22.22.0. One real mainnet public WebSocket subscribed to ETH perpetual native `0` and BTC perpetual `1`. The incumbent `LighterQuoteBook` accepted a snapshot and four chained updates per market, with increasing native nonces and actual bid/ask changes. ETH 1663.71/1663.86 became 1663.70/1663.85; BTC 60064/60067.1 became 60064/60067.3. Evidence records native identity, first/last prices/nonces/times and observation count. The probe has a 45-second deadline, bounded message size, two books and explicit cleanup; it accesses no account or mutation route. This is real upstream normalization evidence, not worker/browser latency, reconnect acceptance, authenticated fee/account proof or order execution. The first invocation omitted the required transform-types flag; the documented final command passed in 2.435 seconds.

### Controlled real public-book reconnect

The public-book probe now performs two sequential connection rounds, explicitly awaiting the first socket's close event (five-second close deadline) before opening the second. Each round uses fresh incumbent book validators and requires snapshot plus at least three increasing chained updates for ETH `0` and BTC `1`. Second-round snapshots must not regress from the first round's last nonce. The final Node 22.22.0 run passed with actual changed bid/ask values in both rounds; evidence is `artifacts/lighter-public-book-reconnect-live.json`. Admission deadline remains 45 seconds per bounded round; no account access or mutation exists. This is controlled upstream resubscription and normalization evidence. Automatic worker reconnect/backoff, simulated gaps and shared-consumer ownership remain deterministic-suite evidence; this probe does not certify all browser recovery paths. The initial extension requested close without awaiting it; only the final recorded run asserts completed close before reconnect.

### Explicit draft without stop

The shared ticket now states `No draft stop · loss risk is unbounded by this plan` while its draft SL toggle is off. Enabling draft SL removes that message; the existing stop/target values, unit conversion and live protection observations remain independent. This avoids an empty price-loss row implying zero risk. It does not qualify optional-stop submission or cancel any live protection. Production typecheck/build passed. The normal shared-ticket browser workflow passed with assertions before/after SL enable, main-chart editing and return to Hyperliquid (18.1 seconds). An initial concurrently running production build invalidated the diagnostic page during the test; the isolated rerun passed without changing assertions or guards. Incidental regenerated screenshots were restored.

### Bounded local account workflow timings

The compiled read-only probe can record timing evidence with `IQ_READ_BROWSER_EVIDENCE`. The Pi Node 22.22.0 / headless Chromium 156.0.8078.79 run in `artifacts/lighter-local-read-timings.json` passed all connection/reload/token/security assertions with zero mutations: initial Connect click through confirmed status 368.9 ms, reconnect 164.1 ms, disconnect through cleared token/status 118.4 ms. These single observations include Playwright actionability and assertion waits; they are not isolated UI event latency percentiles, foreground chart performance or venue latency. Total probe duration was 5.282 seconds. Node probe/service process CPU was 711,881 user + 77,190 system microseconds and end RSS 195,239,936 bytes; Chromium/worker process usage is excluded, so this is not representative terminal memory/CPU acceptance. Actual signer/submission/confirmation latency remains unmeasured without real acceptance. The probe used the current production frontend source; adding instrumentation changed no product code.

### Optional-entry policy implementation decision

A narrow GPT-6 Astra adviser review, escalated after tracing the consequential risk/persistence contract choice, recommends a distinct unprotected entry authorization sharing the existing allocator/dispatcher/ledger. It must carry unknown loss, fixed quantity/notional only, account-wide exclusive admission and durable ownership through authoritative flat/child-terminal reconciliation. TP-only is unprotected. Reserving `maxRiskCash` as though it bounded actual loss is rejected. Legacy TradePlan remains stop-based; new variants must not weaken existing records or protected-edit authority. Initially reject unprotected entry modification while retaining cancellation/reduction. Mainnet remains locked.

First implementation stage: service configuration validates `allowUnprotectedEntries` as an explicit boolean, defaults it false and rejects true for the mainnet read-only profile. This field is policy scaffolding only: it does not bypass any current stop gate or admit new command variants. Allocation, distinct reservation semantics, strict ledger validation, restart/unknown/child reconciliation and reviewed UI combinations still need integration before the ticket gate can change. All 36 service/ownership/private-config tests passed under Node 22.22.0; no UI changed in this stage.

### Explicit unknown-loss authorization contract

Added `UnprotectedEntryAuthorization`/`EntryAuthorization` alongside unchanged stop-based `TradePlan`, plus a strict retained-term validator. The new variant carries `unprotected-exclusive`, explicit unknown-loss acknowledgment, exact fixed size/entry, optional one full-size native target, review expiry and existing slippage/drift bounds. It cannot carry a synthetic stop, numeric cash-risk field or arbitrary payload. Mixed contracts, wrong-side targets, partial/multiple targets and malformed decimal/bound terms are rejected. No allocator, ledger admission or ticket gate consumes this variant yet; it is the first typed contract stage, not enabled optional-stop execution. Node 22.22.0 foundation tests passed 40 cases including the two new contract tests; typecheck passed. Allocation and durable exclusive reservation integration remains the next required stage.

### Exclusive unknown-loss allocation stage

Added allocation for the explicit unprotected variant with null estimated loss and an exclusive reservation kind. Shared protected/unprotected context validation preserves identity, authenticated order completeness, quote/account freshness and review expiry checks. The new branch requires explicit opt-in, authenticated Lighter testnet, linear USDC, no positions, exposure-increasing orders, gross exposure or scoped reservations; it validates uncrossed BBO, drift, precision/minima, targets, conservative notional/leverage, and margin including entry fees. It does not manufacture stop or cash-risk values. Allocation is not yet admitted by the service/ticket; durable exclusive ownership remains next. Focused 41 tests and typecheck passed; complete foundation gate passed after fixing the new module import to include `.ts` for the existing Node runtime. No execution gate was removed.

### Reservation-presence and release preparation

Service entry admission, controlling-root lookup and allocation filtering now use an explicit reservation predicate rather than truthiness of numeric `risk`. The predicate preserves legacy protected roots and recognizes unknown-loss exclusive roots even with null risk; rejected/reconciled-flat/child records do not own root reservations. Existing exclusive roots block new entries across instruments, unprotected entry editing is explicitly rejected, and flat-release checks require account-wide absence of positions/orders for exclusive roots. All current stop-based records retain their normal base-specific release checks. Full foundation gate passed, including the new predicate regression and existing service restart/unknown/protection-terminal suites. The new authorization's strict ledger validation and admission/persistence remain unimplemented; no normal unprotected order can be submitted yet. This stage prepares the shared ownership rules without translating null loss into zero.

### Exclusive ledger restart validation

Version-1 ledger validation now understands strict exclusive roots: exact retained authorization/native execution identity and amount, null loss/authorized-risk values, no mixed TradePlan or stop child, matching target-only child where requested, and complete retained margin/notional until explicitly reconciled flat. Unknown reservation kinds, orphan new authorization fields and multiple active controlling roots in an exclusive account are rejected. Legacy protected records and their validators remain supported. Loading does not depend on the current opt-in, so disabling policy cannot erase existing ownership. Regression covers unknown and released records, TP-only matching/missing child, mixed risk fields, changed size/reduce-only identity and conflicting roots. Complete foundation gate passed under Node 22.22.0. No dispatch path creates these records yet; service admission/persistence and normal ticket integration remain next.

### Exclusive service admission and persistence

The existing testnet command owner now accepts a distinct `entryAuthorization` only for new non-reducing entries, rejects mixed protected plans/management operations, allocates through explicit policy and account exclusivity, and persists the retained authorization with null loss plus real margin/notional before dispatch. Native market/credential scope, idempotency, IOC protection, kind checks and optional target validation use the incumbent paths. Protected entry plans remain unchanged. Restart with policy disabled still loads ownership and returns an identical prior uncertain result without sending again; a second entry remains blocked. Regression proves policy-off zero dispatch, persist-before-submit, unknown outcome and restart/no-resend. The complete prior foundation gate and final 33 service tests passed. Normal ticket construction/review, local reader handling and full TP-only reconciliation acceptance still require integration; no mainnet route or normal optional-stop UI submission was enabled.

### Authenticated local exclusive-attempt handling

The local reader retains strict exclusive authorization terms with null estimated risk, treats acknowledged exclusive roots as account-wide active attempts across base selection, and rejects changed/removed authorization identity on refresh. Explicit flat reconciliation releases that duplicate-entry barrier; absence of a numeric risk value does not. Existing protected entry-edit control stays separate, so exclusive entries cannot accidentally use its stop-based modification authority. Regression covers cross-base blocking, immutable size authorization and release; 36 focused controller/local-reader tests, typecheck and full foundation gate passed. Normal ticket command/review and service-policy capability exposure are still pending; mainnet execution remains locked.

### Authenticated service-policy propagation

Account-read responses now expose `allowUnprotectedEntries` only from the actual testnet service policy; mainnet always reports false. The session reader defaults missing fields off for older services, rejects malformed/nonboolean values or a mainnet true claim, and clears policy on read failure/disconnect. Controller state carries this current capability for subsequent ticket preparation; no gate uses a saved browser preference. The existing ticket stop requirement is still intact pending its new command/review branch. Focused controller/reader tests passed 37 cases, typecheck, full foundation gate and production build passed on Node 22.22.0 (existing chunk advisory). No normal optional-stop order or mainnet mutation was enabled in this stage.

### Optional-protection draft review preparation

Added a separate typed unprotected command/review branch while retaining the protected command contract. It uses the same draft projection, fixed midpoint resolution or protected IOC bound, native precision and target-price conversion, then exclusive allocation. Fixed base/notional only, policy required, no stop field or synthetic TradePlan, optional target child, null estimated loss. Risk-based sizing without independent SL is rejected. Twenty-four draft tests, typecheck and full foundation gate passed on Node 22.22.0. Controller selection, explicit unknown-loss confirmation copy and local dispatch union still require wiring; no normal ticket stop gate was removed yet.

### Normal optional-protection ticket integration

The existing controller chooses protected review when SL is enabled, otherwise the exclusive unknown-loss review only when the authenticated testnet service advertises explicit opt-in. Confirmation states no stop, unavailable loss/reward-to-risk estimate, risk-cash limits not bounding loss and exclusive ownership until flat/terminal reconciliation. TP-only explicitly does not protect losses. Typed TESTNET confirmation, draft revision/session/expiry fencing, one local command owner and no resend remain in place. The local reader creates an exclusive provisional attempt with null loss before dispatch; it never uses zero as its estimated loss. Existing protected provisional compatibility is retained.

The normal plain and TP-only browser workflows passed (22.8 seconds): account/native identity, fixed limit, unknown-loss copy, changed-draft rejection, one lost-ACK dispatch, disabled duplicate action, reconciliation without resend and token nonpersistence. The first runs reproduced canonical property-order mismatch between provisional and returned authorization, causing authenticated refresh failure; provisional terms now use the same strict retained validator before immutable comparison. Full foundation gate, 38 focused reader/controller tests and final production typecheck/build passed. These are isolated fixture workflows, not real testnet acceptance. Mainnet remains locked, service opt-in defaults false, unprotected entry modification remains unavailable, and additional actual service TP-child/flat recovery qualification remains required.

### Plain and TP-only durable recovery qualification

The actual local-service fixture regression now covers plain and TP-only admission, persist-before-dispatch, lost acknowledgment, restart with policy disabled and no resend. For TP-only, an unknown child keeps the exclusive reservation even with a flat account. Terminal parent/child proof still cannot release it while ETH exposure remains elsewhere; account-wide flatness then releases monetary holds with estimated loss still null. All 34 service tests passed. Python bridge tests now cover native target-only OTO groups for buy/sell and IOC/limit/post-only parents: exactly two orders, zero-size reduce-only target, correct direction/type and shared positive resting expiry (IOC parent zero). Full foundation gate passed, including 17 Python tests. This is controlled fixture/local service conformance; genuine funded-testnet acceptance remains unavailable and mainnet execution remains locked. No product behavior changed in this test-only increment.

### Reviewed protected-plan admission bypass closed

The bounded adviser review found one consequential blocker: a direct Lighter command could submit a stop-based plan without its native stop, bypassing exclusive policy via a fictitious unsubmitted protection claim. A regression reproduced HTTP 200 before the fix. New non-reducing protected Lighter placements now require a matching full native risk-plan stop; no-stop/TP-only commands must use explicit exclusive authorization. Exact prior idempotent records and legacy ledger loading remain compatible; no validator was relaxed.

Service regression tests no protection, target-only, mismatched stop and 50% coverage under both opt-in settings, asserting HTTP 400/not-recorded, zero dispatch and no bypass ledger record. Existing stop-only/both-child, restart and release tests remain green. Full foundation gate passed, including 17 Python tests. Normal protected IOC, limit and post-only browser workflows also passed (three tests, 1.2 minutes; existing ResizeObserver warnings). The adviser found no other consequential defect in its bounded review, which is not real venue acceptance or full release certification. Full frontend rerun remains a separate running gate at this update.

### Published market-data/read-only release

Frontend dev/main were fast-forwarded and atomically pushed to `62963c291ecca318922cf2ce1e1d4cfd0038ee3b`. The guarded diagnostics-off immutable builder passed on Node 22.22.0 against unchanged backend `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`, producing 30 assets/22 precompressed assets. Existing private deployment completed successfully; served manifest confirms those exact SHAs at `https://sd-fn-01.tailc14e8b.ts.net:8443/`. New container `iqterminal-web-62963c291ecc-4181` is healthy, image ID `sha256:c2796720b78604ce662377671d7207dc3d1c3b263af63f484bd1056ed09aea64`; prior `9c2086322f36-4180` remains available for rollback. Incumbent history/current containers stayed healthy/running. No signer, credential service, mainnet execution, collector or retention change was activated.

Diagnostics-off isolated Chromium verification used normal market picker to select ETH perpetual native `0`, verified its venue-logo tab and Accounts visibility, and recorded zero page errors. Actual deployed-client public responses loaded 500 candles, then a subsequent native poll changed last close 1654.24 → 1654.02 and volume 26.9374 → 27.6398 at the same timestamp. Evidence/screenshots: `artifacts/lighter-production-release/`. This proves deployed public data/UI, not authenticated execution or foreground performance. Diagnostic global was absent. The temporary probe accessed no private account or mutation route.

Local unrelated artifact edit and generated untracked outputs were restored on dev from named stash `6034c54b4c9cbdb9f0b828f94baa4d4df4a98b53`; the stash remains as backup. This evidence commit is later than the immutable deployed product SHA and does not imply a rebuilt/redeployed artifact. Remaining real-account and foreground acceptance gates still apply.


### Installed local frontend and next account acceptance

The local compiled frontend unit is installed and running at **http://127.0.0.1:4173**; it is deliberately not enabled at login. Stable runtime `/home/daz/.local/share/iqterminal/runtime/node-v22.22.0-linux-arm64/bin/node` is byte-identical to the qualified build runtime, with its distribution/license files retained. Private mode-0600 `~/.config/iqterminal/local-terminal.env` points to immutable release `62963c2-8a13e9d`. The installed unit keeps the sandbox and exact loopback binding. Initial immediate curl raced startup; authoritative unit status and subsequent health succeeded. Ports 8789/8790 remain unbound: no signer/read-only credential service was installed or started.

1. Keep existing staging tunnels running (`pnpm tunnel:staging` from the checkout). Start the installed frontend with `systemctl --user start iq-local-terminal.service`; open http://127.0.0.1:4173. Stop it with `systemctl --user stop iq-local-terminal.service`. If this shell inherits the stale session bus, prefix commands with `XDG_RUNTIME_DIR=/run/user/1000 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus`.
2. Use Accounts → Add Account → Lighter to discover the public owner/account index and name the account. Public reads alone cannot authorize execution or prove complete working orders.
3. Configure a dedicated API key outside the repository using the existing private service configuration/credential environment flow documented above. Use separate mainnet-read-only and funded-testnet identities, files and ledgers. Never enter an L1 private key/seed in IQ. Configure exact owner, native account index and API-key index; obtain real restriction/tier/fee verification before execution acceptance. The service configuration JSON must be an owned private regular file (0600).
4. Install/start the appropriate credential-service template only once that private configuration exists. For mainnet reads use port 8790 and exact origin http://127.0.0.1:4173; in Accounts select Mainnet read-only, enter its session token, and Connect Lighter account reads. Tokens are not persisted. Mainnet execution remains unavailable.
5. Select Lighter BTC perpetual native `1` in the chart picker. Select the named account independently in Trading. Mainnet permits viewing/preparing drafts; it cannot submit. Complete genuine funded-testnet entry/modify/cancel/protection/partial-close/restart acceptance before any production-execution activation work.
6. First real-money order remains a separately deliberate user-supervised action after all gates: independently confirm account/environment/native instrument, direction/size/entry, actual tier/fees, SL/TP semantics and native working/fill state, then reconcile a partial/full close and remaining protection. No current flag or unit command enables mainnet submission. Disconnect account reads and stop the credential service when finished; this does not cancel venue orders.

Foreground measurement is externally blocked by `scripts/test-browser-i3-setup.mjs`: headed browser creation is explicitly refused because desktop isolation is unverified. DISPLAY and host-clock offsets exist, but are not isolation proof. This guard was preserved; no headless timing is substituted for foreground Pi qualification.

The installed local frontend's normal Chromium workflow also passed: matching immutable SHA, Lighter ETH selection/logo, Accounts visibility, 500 history candles and subsequent changed native OHLCV, diagnostic global absent, zero page errors. Evidence: `artifacts/lighter-production-release/local-candles.json`. This verifies genuine local proxy/public-data delivery, without credential access or venue mutation.

### Authenticated stream integration: private transport framing

Completion audit identified authenticated account streaming as still unimplemented; current 12-second REST refresh alone does not satisfy that goal requirement. The pinned official SDK commit already supports authenticated WebSocket connections (`lighter/ws_client.py`, `auth_token`/Authorization header and account_all subscription); no SDK upgrade is needed for that primitive. The official example is `examples/websocket/ws_auth.py` in elliottech/lighter-python. Private order-channel handling still requires bounded integration, and stream observations must not establish REST completeness.

First stage adds scoped child-event framing alongside existing serialized signer responses. Only account-invalidation events with exact native account/key and connected/changed/disconnected reason are accepted; extra token/financial/result fields are rejected. Events cannot consume pending responses, and malformed envelopes fail the transport with unknown outcome. The bridge maintains private revision/status for later invalidation consumption. Full foundation gate passed, including new framing regression. No upstream authenticated stream task or browser event route is active yet. This post-release development is on dev; deployed product stays `62963c2`.

### Private authenticated account stream consumer stage

Added a Python-only account stream consumer/supervisor using the pinned dependency's async WebSocket client and the official pinned SDK's Authorization-header/account_all contract. Auth tokens remain inside Python. Message/queue bounds, open/close/heartbeat timeouts, capped reconnect backoff, snapshot-before-update and exact native account channel validation are explicit. Updates coalesce to invalidation reasons only; no financial payload or token leaves the consumer. Cancellation propagates through the socket context. Two controlled async tests passed for scoped snapshot/update/heartbeat and invalid pre-snapshot/wrong-account updates. Included in the foundation command. This module is not yet started by the signer; lifecycle, backoff/coalescing tests, order-specific channel support and browser invalidation consumption remain next. No credential service or upstream private connection was started, and deployed product remains unchanged.

### Account stream reconnect/coalescing and signer lifecycle

The Python module is now importable as `lighter_account_stream.py`. A single task starts only after successful credential verification, remains inside the existing signer owner, and is cancelled/awaited before SDK close. Four deterministic async tests cover private header configuration, initial failure/backoff, cancellation draining the socket context, scoped snapshot/update, wrong/pre-snapshot updates, heartbeat and coalesced final dirty notification on idle. Full foundation gate passed (17 signer tests plus four stream tests). No actual configured credential service exists here, so no real private stream was opened. Dedicated signer start/close ordering regression, service/browser revision consumption and order-specific channels still require completion; account_all invalidations alone do not establish complete private orders. Mainnet execution remains locked; deployed frontend stays `62963c2`.

### Signer stream lifecycle regression

A dedicated bridge-level controlled test now runs two verification commands in both testnet and mainnet-read-only profiles. It proves one stream task starts, only scoped invalidation framing is emitted alongside both normal responses, cancellation cleanup completes before SDK close, and fixture credentials never appear in output. No real stream or credential is used. Full foundation gate passed, including 18 signer and four stream tests. Browser/account-read revision consumption and order-channel coverage remain pending; this is not deployed or authenticated venue acceptance.

### Bounded authenticated invalidation channel

The local service now exposes cursor-only `/v1/account-events?cursor=…` behind its existing exact Host/Origin/bearer boundary. Service-lifetime epoch prevents restart cursors being mistaken as current. Maximum 32 independent waiters, 20-second deadline, consumer abort cleanup and shutdown draining are explicit. Private signer events invalidate the cursor; responses contain no financial state, auth token or signing authority. Tests cover independent cancellation/capacity, invalidation coalescing, deadline/close release and authenticated mainnet cursor reads without account-read calls. Full foundation and final service suites passed. No browser consumes this channel yet, and real private stream acceptance remains pending. This dev-only service work is not deployed; mainnet mutation remains rejected.

### Session-owned browser invalidation reader stage

LocalReadClient now offers one owned cursor watcher: fixed authenticated loopback endpoint, 25-second request deadline, 1 KiB validated response, generation fencing, six-second change coalescing, minimum request cadence and capped error backoff. Replacing/disconnecting cancels the current fetch and timer; no token is persisted or added to the URL. A regression proves abort and no obsolete callback; 24 local-reader tests, typecheck and full foundation gate passed. The controller has not subscribed yet, so this stage does not change account refresh frequency. Burst/reconfiguration/controller tests and private-account/order-channel acceptance remain pending. Deployed product is unchanged.

### Controller consumes scoped invalidations

Successful local connection now owns the watcher. A changed cursor drives a coalesced private-account refresh through the incumbent in-flight reader, preserving current spec/quote and avoiding public market re-reads. Session generation, selected account, draft generation and snapshot timestamp fence late results. Failed reads retain observations but mark order completeness/authentication unavailable; periodic full refresh remains the independent fallback. Fake-timer regression proves cursor coalescing and no callbacks/requests after disconnect. Forty focused reader/controller tests, typecheck, full foundation gate and production build passed. Dedicated controller supersession tests, browser stream/reconfiguration and order-channel coverage remain pending; this is dev-only and not real account acceptance or deployment.

### Targeted controller invalidation fencing regression

Added controlled-promise controller tests proving selected-context supersession, session-generation supersession even with a newer result, rejection of older snapshot timestamps, and retention of current quote/spec plus admitted fills/order-history when ancillary history fails. Successful fresh snapshot remains authenticated/complete; tests assert that it did not enter the catch path. Forty-two focused controller/reader tests and typecheck passed. This is test-only follow-up to the existing dev implementation; no product/deployment change or real private-stream qualification is claimed.

### Private order invalidations and browser workflow

The current official reference at https://docs.lighter.xyz/api/websocket documents `account_all_orders/{ACCOUNT_ID}` with per-subscription `auth`, returning `update/account_all_orders` on the colon-qualified account channel. Python now subscribes using its private short-lived token and accepts only the exact native account channel. Order messages produce coalesced invalidations, never financial/account authority or command acknowledgments. The ordinary account_all channel remains the position/activity invalidation source. Stream reconnect/subscription events reconcile through the existing REST owner; missing stream completeness is not fabricated.

A controlled async test verifies exact authenticated order subscription, invalidation-only output and wrong-account rejection. Full foundation gate passed (18 signer/five stream tests). The normal shared-ticket browser workflow passed in 32.2 seconds: injected authenticated cursor change updates equity with no extra public market read, followed by existing account disconnect/testnet reconfiguration and Hyperliquid return. No product source changed during the run; incidental screenshots were restored. All private-stream evidence remains controlled fixtures; real credentials are unavailable, and this dev work has not replaced deployed `62963c2`.

### Integrated stream release gates and HTTP wait draining

At dev product `8c421df3c92ea018f4bb4bcc323ed1acd61b751c`, complete frontend `pnpm exec vitest run --maxWorkers=2` passed 196 files/1,933 tests, with four existing skipped files/tests and one expected failure, exit 0 in 105.71 seconds. Production typecheck/build also passed (existing chunk advisory). No skip or guard was changed. The authenticated cursor route now has an actual HTTP shutdown regression: after a request-admission barrier, concurrent service close settles the held wait with explicit closed status, awaits server termination and performs no account read. All 36 service/hub tests passed. Earlier hub-only tests remain independent cancellation/capacity coverage. This new increment changes tests/docs only; stream product remains on dev pending promotion and real credentials still block genuine private acceptance.

### Graceful private signer process shutdown correction

Release preparation found the bridge still ended stdin and immediately killed Python, preventing its new stream/SDK finally block from reliably draining. Close now sends EOF and awaits actual process close, with bounded SIGTERM after 10 seconds and SIGKILL five seconds later if required. Ownership release still follows confirmed child exit; neither a termination request nor timeout is treated as drain proof. Tests cover held graceful cleanup, fallback signal ordering, and a real isolated Node child completing asynchronous EOF cleanup/exiting without a signal. Full foundation gate and all three shutdown tests passed under Node 22.22.0. No real signer/account or deployment was involved in the regression. The earlier `36c6511` artifact was built but deliberately not deployed; a matching artifact including this correction is required.


### Stream release published and remaining market-data gap

Exact corrected artifact `6062e027417a398af7722fba4ace08dc8af3b321-8a13e9da93b895f8f6dc94cb8cd44d09485d2b73` passed the guarded builder and private deployment. Remote and installed local frontend now serve that frontend SHA with diagnostics off. Normal isolated Chromium picker/logo/Accounts workflow and actual responses passed on each: 500 ETH perpetual candles followed by changed OHLCV, zero page errors. Evidence: `artifacts/lighter-stream-release/`. The local frontend environment was updated to that immutable directory and only its user service restarted; ports 8789/8790 remain without configured credential services. No real private stream or order was opened. Preserved local work was reapplied from stash `63fe51c2c92cee05c9203a7ff2f249ecd0b8bd02`, retained as backup. Earlier `62963c2` release remains rollback history.

Completion audit found additional implementation work, not merely external acceptance: generic `supportsDepth`/footprint eligibility and the Order Book/depth-matrix registry remain incumbent BTC-specific, and ticker execution sources omit Lighter. Current Lighter BBO is a validated separate shared trading-worker stream, not full Order Book widget or live-execution integration. Those goal requirements must be implemented through existing worker/projection/subscription abstractions before completion. Historical walls/heatmaps remain explicitly outside this goal except existing generic support; no BTC fallback or collector expansion is permitted. Real account credentials and foreground isolation remain separate blockers, not substitutes for this code gap.

### Native Lighter depth projection kernel stage

Tracing confirmed staging depth routing uses Spot/Perpetual to choose incumbent Binance gateways; a Lighter registry label alone would silently read the wrong venue. The existing Lighter validated book now exposes bounded native depth (maximum 250 rows per side), exact price/quantity strings, native market ID/nonce and explicit truncation. `complete:false` prevents inferring full exchange depth. Returned arrays are independent copies. Eight focused book/stream tests and typecheck passed, covering ordering, exact quantities, caller mutation isolation, row bounds, retained accepted state after rejected gaps and clear. No widget/source routing uses this yet; the worker adapter must gate freshness and avoid presenting retained state as live after a gap. Dynamic source/product/base/quote identity and Order Book/ticker integration remain unfinished. No collector or deployment change occurred.

### Freshness-gated shared stream depth access

The existing worker-owned Lighter stream now exposes native depth only for an actively owned book with accepted snapshot and observation age 0–5 seconds. It returns venue/environment/native market ID/nonce/as-of and bounded copied levels; no extra socket or subscription is opened by reading. Gaps clear availability, reconnect requires a new snapshot, and final consumer disposal removes access. Nine focused book/stream tests plus typecheck passed. This is worker API preparation only, not Order Book widget routing or real depth completeness acceptance. Retained invalid kernel state cannot be mistaken for live through this API. Deployed product is unchanged.

### Order Book base/quote aggregation boundary

Depth columns/source definitions can now carry BTC/ETH and USDT/USDC unit identity while legacy sources default to BTC/USDT. Before adding Lighter routing, the common Order Book projection now requires each live contribution to match both its registered source units and the selected reference context. It never silently adds ETH to BTC or USDC to USDT totals. A regression failed before the fix (mismatched source remained live), then all 24 Order Book/matrix tests and typecheck passed. Incompatible contributions remain explicit lower-bound/unknown coverage. No ETH/Lighter source is enabled by this stage; units/source UI and live worker routing remain required. No deployment or collector change occurred.

### Native Lighter matrix-column adapter stage

A pure adapter now projects shared validated mainnet depth into the existing DepthMatrixBook rows. It binds a structurally valid Lighter catalogue identity to native numeric ID, active status, base/quote and freshness; BTC/ETH USDC quantities retain their actual units. The stream exposes a connection epoch, keeping reconnect provenance separate from native nonce. Snapshot application must validate/live before rows return; bounded levels always leave deeper coverage unknown, regardless of truncation count. Sixteen focused adapter/book/Order Book tests and typecheck passed, with final focused checks after snapshot-result validation. The worker must still obtain current authoritative catalogue metadata before activating a saved listing; shape validation alone is not proof of product metadata. Widget routing, unit-aware controls and real native depth UI acceptance remain unfinished; no source was enabled or deployed in this stage.

### Saved depth-source identity validation (development increment)

`CatalogueService.resolve()` now authorizes only an exact active identity from a
completed discovery within the existing 15-minute freshness window. Partial
publication and persisted display metadata cannot authorize a new source. Base,
quote, settlement, product, namespace, deployer and quantity convention must match;
current display text and precision are returned as a copy. Targeted discovery can
load `lighter:all` without starting every venue. This is a preparatory API, not yet
connected to Order Book activation. The adapter must also distinguish Lighter's
USD perpetual price quote from USDC settlement before that activation is enabled.

Validation: Node 22.22.0, `pnpm exec vitest run tests/catalogue-identity.test.ts
--maxWorkers=2` (2 passed); `pnpm typecheck` passed. No deployment or authenticated
venue qualification is implied by this increment.

### Native depth subscription owner (development increment)

`LighterDepthService` adapts the existing worker-side native book stream into
instrument-scoped matrix columns. It bounds consumers to 32, retains the stream's
eight-market bound, shares native subscriptions, releases consumers independently,
and marks retained rows stale after five seconds. Discovery revalidation revokes
changed/unavailable identities without presenting retained rows as live. Final
unsubscribe/disposal releases timers and socket ownership. It performs no history
or collector admission. This adapter is not yet routed into the normal widget.

Perpetual depth now accepts the actual catalogue contract (USD quote, USDC
settlement) and reports USD notionals. Spot reports its native USDC quote. Neither
is silently converted into USDT or combined with an incompatible incumbent book.
The prior adapter fixture incorrectly used USDC as the perpetual price quote;
it now follows discovery metadata and rejects that substitution.

Node 22.22.0 verification: `pnpm exec vitest run
tests/lighter-depth-service.test.ts tests/lighter-depth-column.test.ts
tests/lighter-quote-stream.test.ts tests/order-book.test.ts
tests/depth-matrix.test.ts tests/catalogue-identity.test.ts --maxWorkers=2`
passed 37 tests. `pnpm build` passed (including typecheck; existing chunk-size
warning). An initial typecheck caught an overly broad fake socket readyState type;
the fixture now uses the browser's exact readyState union. No real-service or
foreground-performance evidence is claimed for these deterministic checks.

### Normal Order Book integration (development candidate)

The existing Order Book now offers **Sources → Select Lighter market**, reusing
the searchable chart market picker. Native BTC/ETH spot and USDC-settled linear
perpetual books use their exact discovered identities. Choosing one replaces the
incumbent selected books; the Add source control returns to incumbent sources.
There is no implicit cross-currency aggregation. Legacy source keys and saved
settings remain valid.

The worker has an exclusive Lighter route before staging dispatch. Its source
must pass completed-discovery identity validation before any subscription opens;
metadata refresh is bounded and shared per source. Group/reference changes reuse
the existing native subscription. Initial price centering uses the selected
instrument, and saved viewport/identity restore without substituting BTC.
Unavailable/stale metadata retains displayed geometry but excludes it from live
financial totals. Native depth is bounded and incomplete; unobserved levels and
cumulative data without a proof remain explicitly unavailable. It never starts
trade/depth recording, a collector, or a private account subscription.

Real public browser evidence (isolated headless Chromium on the Pi, not foreground
FPS): ETH perpetual native ID `0`, `lighter:perpetual:0:USDC`, USD price / USDC
settlement, displayed live depth and cursor advancement, workspace reload,
720px viewport, and return to Binance selection. Evidence is under
`artifacts/lighter-order-book/`. An initial cursor-only check missed a miscentered
empty viewport. Screenshot inspection exposed it; the stronger check now requires
nonzero displayed liquidity and an in-range reference price. This does not qualify
private execution, historical depth, or foreground performance.

Additional checks cover coalesced rapid Retry (one replacement per second per
widget), preservation of other widget owners, native mixed-row layout, and the
identity-expiry boundary during synchronous subscription notification. That
boundary releases the newly acquired interest rather than leaving an escaped
socket. A later successful discovery can reactivate a revoked route. Incumbent
browser checks passed for modes/preferences/hover/reload, independent hidden
instances, legacy workspace migration and removal of every source with a late
old-source batch. The public Lighter browser check also exercises keyboard market
selection and Single/Compact mode switching after reload.

Qualification of this integration uses Node 22.22.0 and pnpm 10.18.1 on Linux
ARM64/Bookworm. Final `pnpm exec vitest run --maxWorkers=2`: 200 files passed,
1,951 tests passed, one expected failure and four existing skips. `pnpm build`
and `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 VITE_DIAGNOSTICS=1 pnpm build
--mode staging` passed, including typecheck (existing chunk-size warning).
`IQ_LIGHTER_PUBLIC_BOOK=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec
playwright test tests/browser/lighter-order-book.spec.ts
tests/browser/order-book.spec.ts --reporter=list`: five passed with Chromium
156.0.8078.79, isolated headless/software rendering. The real-public workflow now
also uses the normal Retry button. Its client API targets the current widget token,
including after replacement; departed tokens cannot retry. An eight-widget
capacity rejection produces an explicit unavailable result, retains no extra
subscription, and can be admitted by Retry after another owner leaves. Frontend
routing keeps this retry out of the incumbent hot reader.

An earlier interrupted final-suite attempt lost its process and temporary log
when the execution environment was replaced; it is not counted as a pass. The
fresh run above passed. The deployed health endpoint still reports frontend
`6062e027417a398af7722fba4ace08dc8af3b321` / backend
`8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`, healthy; this integration has not yet
been promoted or deployed. Backend source remains unchanged. Staging-backed
normal-widget qualification, live executions/ticker integration, and the separate
credential-dependent acceptance gates remain to be completed.

### Native execution normalization (development increment)

The [official WebSocket contract](https://docs.lighter.xyz/api/websocket) was
retrieved directly from the official site (the web-reader endpoint was unavailable).
A genuine `trade/0` subscription returned `subscribed/trade`, 50 recent ordinary
prints and a separate liquidation array. `parseLighterTrades` preserves the
snapshot/update distinction, exact price/size/notional strings, exact native
instrument identity and base/quote/settlement metadata. Maker-ask means buyer
aggression. Lossless native trade-ID strings remain authoritative above the
JavaScript safe-integer range; contradictory safe numeric IDs, wrong markets,
ambiguous sides, contract quantities and malformed financial values are rejected.
The reported nonce is retained without assuming a consecutive trade-batch
sequence contract. Liquidation payloads are not duplicated as ordinary trades.

`NormalizedExecution` gains optional exact-identity/unit fields; incumbent feeds
need no migration. This parser is not yet registered as an execution feed and
has not enabled Lighter footprints, CVD or Trade Ticker selection.

Node 22.22.0: `pnpm exec vitest run tests/lighter-trades.test.ts
tests/bybit.test.ts tests/ticker.test.ts tests/footprint.test.ts --maxWorkers=2`
passed 48 tests; `pnpm build` passed including typecheck. Explicit public check:
`IQ_TRADE_EVIDENCE=artifacts/lighter-public-trades-live.json node
--experimental-strip-types scripts/trading/lighter-public-trades-check.mjs`
passed against mainnet public data: 50 snapshot observations, two update batches,
two distinct subsequent live executions, bounded socket close. It used no account
credentials or mutations. Evidence excludes public account IDs and unrelated
payload fields. This proves native parsing of real public executions, not normal
widget integration, complete trade history, private trading or foreground latency.
Shared socket ownership and the existing ticker's BTC-specific identity/unit
assumptions still need integration before normal UI qualification.

### Shared native public book/execution owner (development increment)

`LighterQuoteStream.subscribeTrades()` multiplexes native trade and book channels
on the existing owner connection. The union remains bounded to eight native
markets and 32 consumers per market across both channel types. Trade delivery is
coalesced at 100ms, with bounded pending records/batches and an 8,192-ID ledger per
native market. Conflicting identities and delivery overflow produce an explicit
session gap and bounded reconnect. Snapshot kind is preserved; a consumer joining
after receipt does not receive already queued observations. Reconnect snapshots
are deduplicated against retained IDs. Late old-socket events remain fenced.
Quiet trade markets can remain connected through server heartbeats; missing
subscription snapshots and silent transports have separate bounded deadlines.
Books added to a mature connection receive their own snapshot deadline. Identical
callback functions still retain independent subscription interests.

The explicit real-public check used the production owner with ETH perpetual
native `0`: one physical socket, `order_book/0` plus `trade/0`, three book updates,
four live trade batches/five executions, another trade batch after releasing the
book consumer, and observed socket close after final release. Command:
`IQ_SHARED_EVIDENCE=artifacts/lighter-public-shared-live.json node
--experimental-strip-types --experimental-transform-types
scripts/trading/lighter-public-shared-check.mjs`. No account route or mutation
was used. This qualifies the shared owner API; the normal ticker/feed binding and
its BTC-specific unit/identity assumptions remain unfinished. The widget adapter
must enforce current catalogue identity and retain worker-owned shared lifetime.

Node 22.22.0: five focused files/22 tests passed; full `pnpm exec vitest run
--maxWorkers=2` passed 202 files/1,962 tests, with one expected failure and four
existing skips. Production `pnpm build` passed including typecheck, with the
existing chunk-size warning. The normal real-public Order Book browser workflow
passed (37.6s overall). Its evidence under `artifacts/lighter-order-book/` was
refreshed; it is isolated headless/software rendering, not foreground performance.

Trading browser evidence is composite: the eight-scenario fixture command
initially passed seven and hit its default 30-second overall timeout near the
final account-disconnect step of the larger cross-venue workflow. That workflow
now has a bounded 60-second allowance, like the other long ticket scenarios;
assertions and application/feed deadlines are unchanged. Focused rerun with
`pnpm exec playwright test --config tests/browser/lighter-trading.playwright.config.ts
--grep 'one ticket owns'` passed all steps (26.9s test / 32.1s overall). The earlier
broader run emitted two Vite ResizeObserver loop warnings in otherwise passing
fixture scenarios; it is not claimed to be warning-free or genuine venue execution.
No deployment or mainnet activation occurred in this increment.

### Existing ExecutionFeed adapter and shared lifetime (development increment)

`LighterExecutionFeed` implements the incumbent public `ExecutionFeed` interface
on an injected worker-owned stream. It requires the current catalogue identity
and a mainnet public transport. Subscription snapshots contribute no executions;
only subsequent validated update prints reach consumers. Each consumer has a
separate session boundary, token fence and release. Metadata revocation removes
that consumer's interest and reports an explicit failed state without fabricating
history; recovery requires an explicit resubscribe. Cached metadata checks are
bounded and stop when no active consumer remains. Connection gaps retain the
last observed status time. No collector, account route or archive read is started.

Depth adapters now distinguish privately owned streams from injected shared
streams. Disposal releases their own consumers, without disposing a foreign
owner. Disposed adapters cannot resurrect. Tests cover synchronous disposal during
the initial callback, expiry during admission, old release callbacks after reopen,
mainnet/testnet mismatch, snapshot exclusion, gaps and independent adapter cleanup.
Forty-one focused regressions passed; production build/typecheck passed on Node
22.22.0 (existing chunk-size warning).

The shared public probe now runs the actual execution adapter as well as book and
trade observers. One genuine ETH connection emitted four adapter executions
while excluding its subscription snapshot. A foreign trade observer continued
with another batch after adapter disposal; final socket close was observed. The
updated `artifacts/lighter-public-shared-live.json` records this public-only
result. The probe command remains the one above. This is not normal ticker UI,
private execution, full trade history or foreground performance qualification.
Native ticker identity/unit configuration and the final worker/widget binding
remain to be completed; this increment does not deploy or unlock mainnet trading.

Final full frontend run: `pnpm exec vitest run --maxWorkers=2` passed 203 files /
1,970 tests, with one expected failure and four existing skips. Focused command:
`pnpm exec vitest run tests/lighter-execution-service.test.ts
tests/lighter-depth-service.test.ts tests/lighter-depth-route.test.ts
tests/lighter-trade-stream.test.ts tests/ticker.test.ts --maxWorkers=2` (41 passed).

The subsequent real-public normal Order Book browser recheck did **not** pass:
it timed out waiting 45 seconds for ETH discovery while the picker still showed
Discovering. A separate local proxy request received no bytes in 20 seconds;
a fresh direct connection to `mainnet.zklighter.elliot.ai:443` timed out after
five seconds and another proxy request received no bytes in 12 seconds. This
establishes failed endpoint reachability from this host, not a global venue outage
or its underlying cause. That run was blocked before selecting/subscribing to the
book; it is retained as a failed/externally blocked check. The earlier genuine
execution-adapter probe succeeded before this reachability failure, and remains
separate evidence. No deadline/assertion was relaxed and no fixture fallback was
introduced to obtain a browser pass. Re-run normal UI qualification when the
public discovery endpoint is reachable, before promoting this candidate.
The final production build/typecheck also passed; Vite emitted chunk-size and
plugin-timing notices. These build diagnostics are not foreground Pi measurements.


### Native ticker identity and unit model (development increment)

Ticker configuration can retain an exact Lighter instrument, separately from
legacy multi-source BTC selections. Native base and quote units are validated
against that instrument; USD, USDC, USDT, BTC and ETH are not implicitly converted.
Exact normalized notional text is converted once for threshold comparison, rather
than multiplying two already rounded binary values. Native venue/product/market,
base/quote/settlement, granularity and scoped trade IDs must match before dedup or
notification eligibility. Spot and perpetual identities remain separate. Invalid
native preferences cannot silently restore BTC selection; incompatible native
ladders/display filters reset to native defaults with alerts muted for review.

Accepted matching rows remain available after a trading-status change; new
admission is stopped. Histograms use exact source/denomination matching and exclude
other assets. Financial source changes rebind feeds, while name, precision and
status changes do not reset their ownership. Legacy BTC liquidations retain their
BTC/USDT tier contract. Native ticker profiles are excluded from legacy trade-
bubble profile copying, preventing cross-currency reinterpretation. These are
model/interface changes; no native picker button or native worker provider was
enabled in this increment.

Node 22.22.0: final full `pnpm exec vitest run --maxWorkers=2` passed 204 files /
1,978 tests, with one expected failure and four existing skips. Focused native,
legacy ticker, histogram, hover, bubble and liquidation regressions passed;
production `pnpm build` (including typecheck) passed with the existing chunk-size
warning. Browser command used explicit development fixtures:
`PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test
tests/browser/ticker.spec.ts tests/browser/trade-bubbles.spec.ts --grep
"ticker reported prints|Trade Bubbles shares native order-flow" --reporter=list`.
The ticker alert/pause/shared-footprint/persistence workflow passed. The bubble
workflow failed before its ticker/bubble assertions, expecting a visible healthy
heatmap notice which was hidden with state live.

That exact bubble failure was reproduced against unchanged input
`8c87ce6270edd4a11b1f443bad6f19272fc7245d`: eight owned source files were backed
up, temporarily served at their input HEAD versions from the same dev checkout,
and then restored byte-for-byte after a guarded baseline check. Unrelated user
artifacts were preserved. The test assertion remains unchanged; the broader
browser gate is not claimed green. Resolve the notice-contract/test discrepancy
before final release qualification. No new genuine-native ticker UI or performance
acceptance is inferred from fixtures, and no deployment/mainnet activation occurred.

### Native ticker worker and normal UI integration

Builds on `e2e30e7`. Add Widget → Trade Ticker now offers the Lighter-logo
market action, reusing the searchable market picker for one exact native market.
The incumbent BTC multi-source picker remains available. Source changes reset
incompatible display/alert units with alerts muted; selecting a market does not
create a collector or private trading connection. Native rows, columns, settings,
notifications, hover cards and drawing rays use the actual base/quote currencies.
Perpetual USD prices/notionals remain distinct from USDC settlement.

The public-data worker injects one mainnet `LighterQuoteStream` into both the
native book route and a bounded execution-adapter pool. Eight cached native
profiles maximum, idle-only eviction, existing eight-market and 32-consumer
stream limits, batch/backpressure limits and per-consumer release ownership are
preserved. Idle profile lookup starts no I/O. Active metadata refresh starts at
ten minutes, before the existing fifteen-minute successful-proof expiry; a
failed refresh does not extend proof authority. Deferred catalogue callbacks
avoid reentrant subscription setup. Native ticker subscriptions require current
metadata and never fall through to a BTC provider. Snapshot prints establish
readiness but never become new ticker observations or alerts. No backfill is
claimed.

Native Retry targets the current worker subscription token, fences released
provider callbacks and preserves the admitted ticker ledger/dedup state. Both
UI and worker impose a one-second cooldown; teardown clears UI timers and the
last consumer releases native subscriptions and refresh timers. Fixtures must be
explicitly selected and cannot serve as connectivity fallback.

Focused checks cover proof refresh, idle ownership/caps, late callbacks after
Retry, retained observations, native labels/rays/chart identity and stale client
releases after reopen. The loopback browser workflow exercises the normal Add
Widget and market-picker controls, ETH/USD rows and logo, exclusion of snapshot
prints, narrow viewport and workspace reload. This is deterministic fixture
evidence. The stale browser helper using the retired radio-button chart picker
was updated to select exact identities through the current searchable picker;
the independent/hidden-ticker/teardown workflow then passed. The initial full
run caught a legacy monitored-feed label regression, which was corrected without
changing its assertions. A concurrent vault test timeout passed in an isolated
rerun with its original five-second limit. No vault implementation changed.


Verification for tested code `ab80e769147d812aa4a4d307ff45c8a1521f38f1`
(`2e8403d` worker + `ab80e76` UI; later handoff-only commit distinguished):
Node **22.22.0**, pnpm **10.18.1**, Raspberry Pi ARM64. Commands used the pinned
Node directory at the front of PATH.

- `pnpm test --maxWorkers=2`: **1,986 passed**, one expected failure, four existing
  skips / 206 passed and four skipped files. Final run 139.89s, without concurrent
  browser work. The initial run's legacy label failure and contended vault timeout
  are described above; isolated original-limit vault/client checks passed.
- `pnpm build`: passed, including typecheck.
- `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm build --mode staging`:
  passed, including typecheck. Both builds emitted existing chunk-size/plugin-
  timing notices. This is a build check, not staging-backed runtime acceptance.
- Diagnostics preview browser: chart-tab logo/reload check and ten incumbent
  ticker workflows passed on the first rebuilt run. The eleventh ticker workflow
  passed after the obsolete picker helper was corrected, using Vite on 5173.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test
  tests/browser/lighter-ticker.spec.ts`: passed (20.4s), explicit loopback fixture.
  A missing fixture nonce was corrected to satisfy the unchanged parser; reload
  now waits for normal workspace initialization before checking restored rows.
- `IQ_LIGHTER_PUBLIC=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec
  playwright test tests/browser/lighter-ticker-public.spec.ts`: passed (23.6s),
  **genuine public mainnet**, no fixture transport. Discovery returned HTTP 200
  with 246 records (220 active, 26 inactive) in the bounded check. Normal UI selected
  ETH perpetual, native ID **0**, identity `lighter:perpetual:0:USDC`, base ETH,
  quote USD, settlement USDC; successive newly observed trade IDs were
  `43015778849` and `43015778860`. Evidence:
  [public ticker observations](../../artifacts/lighter-ticker-public.json).

No new private account, real testnet mutation, mainnet authenticated read,
foreground performance, staging-backed ticker runtime or deployment qualification
is claimed. Backend remains clean at `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`;
its existing qualification was not rerun for this frontend-only increment.
Mainnet signing remains locked; collectors, retention, storage and live flags
were unchanged. Remaining release gates include the known bubble browser notice
contract, staging-backed native widget checks and the external account/performance
acceptance listed at the top of this handoff.


### Release checks, shared public widgets and narrow plots

Input `72a3a08`. Production correction committed as
`f66901bfca852c13dd69b6a976140dc12deb3e3c`; public-probe and evidence follow-up
`ab9ea9b3dd1a1da8d87edb4a59095d150417b934` contains no further product changes.
The handoff-only commit follows these revisions. Main/deployed artifact remains
`6062e02`; no promotion or deployment took place in this increment.

The earlier bubble workflow stopped first at retired status expectations. The
current UI deliberately hides healthy heatmap messages and routes unavailable
fixture wall data to monitored feeds. Assertions now require healthy live state,
the explicit unavailable wall state and the actual monitored error message;
hidden collection still requires the admitted record count to advance. Source
identity, tier, tooltip financial content, retention and teardown assertions were
retained.

Further diagnosis found a product defect: after dock resizing, an 86.328125px
footprint plot still reserved a 112px right gutter. Latest put its last execution
at x=-25.671875; the old test clamped that offscreen position onto the drawing
sidebar. Two focused regressions failed before the fix (candle and footprint).
Latest now bounds right space to one-third of the available plot, capped at the
existing 112px; normal-width spacing is preserved. The browser uses the real
Latest button and then targets the expected execution's painted geometry rather
than an artificial clamped position. The complete workflow passed, including
hover financial details, ticker pause/close independence, hidden collection,
panning, explicit source changes and disposal. Fixture screenshot:
[order-flow hover](../../artifacts/trade-bubbles-order-flow-1600x1000.png).
This resolves the previously recorded baseline browser gate; it is not evidence
of foreground Pi performance or real order-flow completeness.

The opt-in public probe now opens an ETH ticker and a native ETH book through the
normal Add Widget and picker controls. It counts genuine native WebSocket
construction/close events without replacing the transport. Both client modes
verified advancing new ticker prints, advancing book cursors, exactly one shared
native socket, continuing ticker updates after closing the book, and socket close
after the final consumer release:

| Client path | Native identity | Book cursor before → after | Shared socket |
|---|---|---|---|
| Direct development | `lighter:perpetual:0:USDC` | 29360837124 → 29360837351 | 1 opened / 1 closed |
| Staging-backed discovery | `lighter:perpetual:0:USDC` | 29360756907 → 29360758041 | 1 opened / 1 closed |

Both books had 160 projected viewport rows; quote USD, base ETH, settlement USDC.
WebSocket data is direct public mainnet in both cases; staging is the discovery
proxy path, not a durable Lighter collector. Evidence:
[direct](../../artifacts/lighter-ticker-public.json),
[staging](../../artifacts/lighter-ticker-staging-public.json).
Unused paint/layout diagnostic arrays were omitted from these compact receipts;
identity, rows, all source/cursor observations and socket counts were preserved.

Node 22.22.0 / pnpm 10.18.1, on the Pi, with the pinned Node directory in PATH:

- `pnpm exec vitest run tests/chart-present-view.test.ts --maxWorkers=1`:
  four passed after the two demonstrated pre-fix failures.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test
  tests/browser/trade-bubbles.spec.ts --grep 'Trade Bubbles shares native order-flow'`:
  passed, 26.7s, explicit fixtures.
- `IQ_LIGHTER_PUBLIC=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec
  playwright test tests/browser/lighter-ticker-public.spec.ts`: passed, 38.8s,
  genuine public data.
- Same public command with `IQ_LIGHTER_PUBLIC_STAGING=1` and base URL
  `http://127.0.0.1:5188`: passed, 42.9s. It also requires the proxied prepared-
  history health endpoint to be enabled. No fixture fallback.
- `pnpm test --maxWorkers=2`: 1,988 passed, one expected failure, four existing
  skips / 206 passed and four skipped files; 114.47s, no concurrent browser test.
- `pnpm build` and `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm build
  --mode staging`: both passed, including typecheck. Existing chunk/timing notices.
- `pnpm typecheck`: passed again after limiting the evidence summary fields.

Before the staging client started, remote Compose services were healthy,
collection was live, materializer backlog empty, archive lanes caught up, and
filesystem headroom about 148 GiB. Two unrelated failed maintenance units remain:
`aide-check.service` exit 7 and `staging-restore-test.service` exit 3. Their causes
were not remediated or inferred from the exit codes. No remote unit was restarted.
The existing direct Vite client on 5173 was preserved; a separate loopback staging
client on 5188 used the existing supervised split-tunnel script (18780/18781 and
prepared-wall lanes 18882/18883). Local proxy readiness was checked before browser
use. No collector, retention, storage, signing or live-feature configuration was
changed. Backend remains unchanged at `8a13e9d`.

Remaining release work includes the guarded clean-revision/immutable-artifact
promotion audit. External funded testnet, authenticated mainnet account/fee/key
checks and foreground Pi acceptance remain unresolved; public widget checks do
not satisfy those requirements. Mainnet mutation gates remain locked.


### Qualified market-data promotion and deployment

Qualified public-data/read-only source was fast-forwarded from main `6062e02` to
`f072a030974fcfa626144ece3bf93be761e07d63`, without switching the shared dev
checkout. No open frontend PR existed; the unrelated backend raw-OI PR #1 was
excluded. Backend main/GitHub main remain `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`.
No release tag was created or overwritten.

Nine local artifact files were SHA-256 inventoried and temporarily preserved in
stash `8f3dfc609bd09e889adb85969e980fcaa789a849` for the clean-build guard. Every
file was restored byte-for-byte and rechecked after deployment; the backup stash
was retained. Existing unrelated worktrees/branches were left untouched.

`pnpm build:staging:production -- --backend-sha
8a13e9da93b895f8f6dc94cb8cd44d09485d2b73` passed its clean-tree, aligned pushed
main/dev, backend-main and type/build guards under Node 22.22.0 / pnpm 10.18.1.
The immutable release has 30 assets / 22 precompressed assets, diagnostics false,
staging data mode and the incumbent history-tile selection. No integrity gate or
resource bound was relaxed. Product source is unchanged from tested `f66901b`;
`f072a03` adds only a production acceptance test after the later evidence/docs.

Before deploying, the exact immutable runtime/dist was served on loopback 4186
against the actual production public-data gateways through isolated 18910/18911
forwards. The diagnostics-off browser checked that `window.__terminal` was absent,
then used the normal Add Widget, market filters and chart-header controls. Genuine
ETH native ID 0 observations verified live books/prints, one shared socket and
last-consumer cleanup, 500 native historical OHLCV candles and a subsequent live
candle update. It passed in 46.4s. Initial test setup was corrected to unwrap the
existing release envelope and select venue/product filters before locating a row
in the virtualized full catalogue; no production code changed for these fixes.

`pnpm deploy:staging:release <immutable-release-directory>` passed checksum,
image/runtime ownership, candidate health, exact release and private HTTPS gates.
The deployed release identity is:

- Frontend: `f072a030974fcfa626144ece3bf93be761e07d63`.
- Backend: `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`.
- Image: `sha256:4160ed9d5448648bbc44113411394c563dadc6893132feb1ae0098ae3050a1a7`.
- Container: `iqterminal-web-f072a030974f-4180`, loopback 4180 / private HTTPS 8443.
- Rollback: `6062e02`, retained container `iqterminal-web-6062e027417a-4185`.

The same production public browser test passed against the deployed HTTPS origin
in 52.1s, including correct ETH/USD book units and all socket lifecycle assertions.
It loaded 500 candles; the last candle's native close changed from 1666.17 to
1666.23 and base volume from 76.7688 to 82.545 (normalized Float64 values in the
receipt). An initial five-second cold-start assertion stopped while the normal
workspace was opening; the standard bounded 30-second initialization wait then
passed the unchanged functional/data assertions. This is headless Pi evidence,
not a foreground latency/FPS acceptance or a five-second startup claim.

Command: `IQ_LIGHTER_PRODUCTION_PUBLIC=1
PLAYWRIGHT_BASE_URL=https://sd-fn-01.tailc14e8b.ts.net:8443 pnpm exec playwright test
tests/browser/lighter-production-public.spec.ts`. The opt-in test is skipped in
ordinary runs; it never supplies fixtures. Typecheck passed again after the test
setup corrections (`88a372d`); those changes affect no runtime source. Receipts
and screenshot: [production observations](../../artifacts/lighter-production-public.json),
[production UI](../../artifacts/lighter-production-public.png).

Post-deployment checks preserved 43 of 44 incumbent container identities. The
only retired container was the expected older rollback frontend
`iqterminal-web-62963c291ecc-4181`; the previously active frontend remains running.
Collection is live, disk pause false, prepared-history backlog empty, error empty,
and pinned archive caught up. No collector, retention, storage, signing config,
credentials or live feature flags were changed. The two earlier unrelated failed
maintenance units remain separately recorded. Temporary qualification server
4186 and its 18910/18911 forwards were stopped; the existing direct client 5173
and staging client 5188/split tunnels were preserved.

For public data, refresh the private IQ page. Use the chart header to select
Lighter/ETH; Add Widget → Order Book → Sources → Select Lighter market; Add Widget
→ Trade Ticker → Lighter-logo action selects its exact native execution market.
These are session prints and bounded live depth, not reconstructed historical
order flow. Native footprint/delta/CVD/OI integration remains uncompleted work
under the full goal, rather than an external-credential limitation. Both documented
private credential environment files were still absent when checked by existence
only. Real testnet acceptance, authenticated mainnet account/tier/fee/key checks
and foreground Pi measurements remain unqualified. Mainnet mutations stay locked.


### Native footprint accumulation core — not chart-enabled

Input main/dev `967693a`. Tested code
`5fb9d048c7997db33a1ad823ef9294903ffa3ac7` extends the existing bounded
`FootprintAccumulator`; it does not add a second accumulator or open a feed.
An explicit native profile binds Lighter venue/product/native ID, base, quote,
settlement, ordinary-trade granularity and the metadata tick grid. Native bars
carry `lighter-trade` provenance and their actual units. The legacy
`aggregateRecordCount` wire name remains a reported-record count, distinguished
by the explicit granularity. A native snapshot cannot restore into the legacy
Binance accumulator or a different native profile. Rejected restores leave
retained observations intact. First-bar partial coverage, explicit gaps, late
handling and 300-bar / 18,000-cell / 512-cell-per-bar hard caps are preserved.

Default Binance readers retain the existing compact durable-record contract:
static identity can come from the already validated stream envelope. Native
profiles require every identity field and scoped execution ID. An overly strict
initial default-path check rejected compact durable records; the unchanged
staging regression suite caught this and passed after preserving that incumbent
contract. Explicit foreign/native identities still cannot enter the legacy path.

A new regression demonstrated that the old generic footprint key collided for
native instruments differing in settlement. Keys now use exact `instrumentKey`;
legacy BTC keys remain unchanged. Six native regressions cover denominations,
product/identity collisions, gap/capacity behavior, restore and tick/profile
eligibility. Native-context construction itself is not a fresh-discovery proof;
the future subscription owner must retain the existing current-catalogue gate.

An [official AgentKit schema example](https://github.com/elliottech/lighter-agent-kit/blob/main/references/schemas-read.md#market-trades)
contains an aggressor-side annotation opposite to the current parser. No parser
change was made based on that comment. A bounded public REST/WS correlation
matched previously observed resting order IDs and unchanged prices to later
trades: two resting asks had maker-ask true (normalized buy), five resting bids
had false (normalized sell), and no contradiction appeared in the sample. The
final probe also rejects conflicting execution IDs and waits for request/socket
cleanup. It consumed 32 genuine new ordinary ETH executions into one explicitly
partial ETH/USD native footprint bar. Initial recent-trade snapshots and the
separate liquidation payload were excluded. This supports the current mapping
for these observations; it is not exhaustive provider or full-volume qualification.
Raw owner/account identifiers and raw resting order IDs are not retained.
[Public side/accumulation evidence](../../artifacts/lighter-native-footprint-side.json).

Node 22.22.0 / pnpm 10.18.1 on the Pi:

- Focused native/direct/durable/client regressions: 79 passed; collision test
  demonstrated failure with the old key before the final passing run.
- `pnpm test --maxWorkers=2`: 1,994 passed, one expected failure, four existing
  skips / 207 passed and four skipped files; 114.16s.
- `pnpm build` and `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm build
  --mode staging`: passed, including typecheck; existing chunk-size notice.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test
  tests/browser/ticker.spec.ts --grep 'ticker reported prints'`: passed, 22.3s,
  explicit fixtures; covers incumbent shared footprint ownership/persistence.
- `IQ_SIDE_EVIDENCE=artifacts/lighter-native-footprint-side.json node
  --experimental-strip-types --experimental-transform-types
  scripts/trading/lighter-public-side-check.mjs`: passed against public mainnet,
  12 bounded book reads, 32 new records, both maker-side cases and final close.
  Explicit `.ts` imports let the existing Node 22 tooling load the shared core;
  no runtime dependency or new compatibility mode was added. An earlier stricter
  diagnostic attempt expired because it did not refresh existing order sightings;
  it was not treated as successful evidence.

This increment remains on dev, not main or the deployed `f072a03` artifact. No
native footprint control is enabled. Next required work is the bounded shared
execution owner/publication path, native-unit controls/rendering and keeping
candle OHLC authoritative; no native footprint UI, CVD or OI qualification is
claimed. No collectors, storage, retention, trading gates or credentials changed.

## Native footprint shared worker increment

Tested code commit: `60f3c175fee325de42483f245ba04ab55f133769` on `dev`.
The following evidence/documentation commit changes no runtime code.

The worker now routes exact Lighter footprint subscriptions exclusively to a
session-observation owner over the existing `LighterExecutionPool`. It reuses the
incumbent accumulator and snapshot/patch/status protocol with generation and ACK
fencing. Eight configurations (including idle caches), 32 consumers per group,
300 bars, bounded cells, 8,192 deduplication identities and one outstanding batch
bound retained work. Only idle configurations can be evicted. Last-consumer
release stops that group's feed interest and the owner's flush timer; reopening
retains observations with an explicit gap. Other book/ticker consumers retain
their useful shared subscription. Retry cannot bypass a conflicting execution
identity or incompatible financial profile.

The client keeps exact saved scope for Retry of a capacity-rejected subscription
and fences released tokens. Native viewport commands cannot enter the staging
BTC footprint-history route. Explicit fixture selection denies native public
subscription creation; native data is never substituted with BTC fixtures.

Genuine public-mainnet worker checks passed on the Pi through both development
origins, with normal chart/ticker market selection and explicit diagnostics API
use for the still-gated footprint subscription:

- Direct `5173`: 20 accepted ordinary ETH executions; one socket opened/closed;
  zero footprint-history requests; retained/gapped observations after reopen.
- Staging-backed discovery `5188`: 41 accepted ordinary ETH executions; the same
  sharing, retention, final-close and no-history-request assertions passed.
- Evidence: [direct](../../artifacts/lighter-native-footprint-worker-public.json)
  and [staging](../../artifacts/lighter-native-footprint-worker-staging.json).
  These are worker API checks, **not native footprint chart UI acceptance**.

Reproduce with Node 22.22.0 / pnpm 10.18.1:

```sh
IQ_NATIVE_FOOTPRINT_PUBLIC=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test tests/browser/native-footprint-worker-public.spec.ts
IQ_NATIVE_FOOTPRINT_PUBLIC=1 IQ_NATIVE_FOOTPRINT_STAGING=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5188 pnpm exec playwright test tests/browser/native-footprint-worker-public.spec.ts
```

Focused owner/core/client/pool regressions initially passed 21 tests; the added
synchronous identity-failure cleanup regression is included in the final full
run. `pnpm test --maxWorkers=2` passed 2,003 tests, one expected failure and four
existing skips / 209 passed files and four skipped files (144.76s). An earlier
run overlapped a build and public browser work and hit the existing vault
scrypt test's 5s timeout; it was recorded as failed. The final full run passed
without that overlap; no timeout, validator or test assertion was relaxed.
`pnpm typecheck`, `pnpm build` and
`VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm build --mode staging` passed
(existing bundle-size notice).
The incumbent fixture browser workflow also passed unchanged:
`PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test
tests/browser/ticker.spec.ts --grep 'ticker reported prints'` (27.7s test,
31.2s including setup). Its first attempt reached the final settings-restore
assertion at the existing overall 30s limit and timed out; the unchanged rerun
passed. This is functional headless evidence, not foreground Pi performance.

Next, separate native footprint capability from collected Binance depth, carry
actual base/quote labels through controls and hover, and retain authoritative
native candle OHLC beneath partial execution coverage. Native CVD/OI and real
authenticated trading acceptance remain incomplete. No deployment or trading
activation is part of this worker increment.

## Native footprint chart increment

Runtime code: `e4ea4d38ed9d94259ddf1befee778107259ff8d3` on `dev`. Browser
harness follow-up: `0684667e89109ac71d8ed800f61f0d452ea4a30a`, followed by
successful `pnpm typecheck`; these follow-ups change no runtime code. This increment remains
unreleased; the deployed frontend is still `f072a03`.

Native footprint UI now admits structurally supported active Lighter linear
USD-quoted, USDC-settled perpetuals and USDC spot markets with numeric native IDs and
base quantities. Fresh metadata authorization remains in the shared worker.
Collected depth capability is unchanged: enabling a Lighter footprint does not
admit heatmaps, walls, positioning or Footprint Totals. Those source requirements
remain explicit in the existing indicator UI.

For native footprints, the price index and candle glyph OHLC come from the
incumbent native candle reader, including corrections and older-history demand.
Session observations cannot replace those price values or remove native time
slots when their own bounded cache evicts rows. An observation arriving before
its matching native candle is retained but waits for authoritative OHLC before
painting. Native candles do not create footprint cells, delta or backfill.
The incumbent Binance footprint price-index behaviour remains unchanged.

Settings and cell hovers identify actual base/quote units (ETH/USD for the
qualified perpetual), independently of USDC settlement. Persisted `btc`/`usdt`
selectors retain their legacy schema but mean source base/reported quote, with
no conversion. Global override notices use these same units. Session coverage
stays visible; empty ranges, waiting for native prices, unavailable feeds and
Retry retain their distinct meanings. Saved view restoration and deliberate
navigation fence the first footprint's live-edge focus.

Genuine normal-UI ETH perpetual (`lighter:perpetual:0:USDC`) checks passed:

- Direct `5173`: 500 historical native candles, a subsequent native candle
  update, three ordinary executions in the recorded footprint, actual painted
  cells with matching native OHLC, ETH/USD hover, narrow settings and reload.
- Staging-backed discovery `5188`: the same assertions passed, again with 500
  historical candles and three recorded executions. Both runs made zero BTC
  footprint-history requests and reported zero page errors.
- [Direct evidence](../../artifacts/lighter-native-footprint-chart-perpetual.json),
  [staging evidence](../../artifacts/lighter-native-footprint-chart-perpetual-staging.json),
  [desktop hover](../../artifacts/lighter-native-footprint-perpetual.png) and
  [narrow settings](../../artifacts/lighter-native-footprint-perpetual-narrow.png).
  The screenshots show the staging-backed run, Dark desktop and Ivory narrow.

Spot (`lighter:spot:2048:`) is **not live-footprint-qualified** by this increment.
Its normal-UI check loaded native candles and a subsequent update, then failed
its unchanged 40s new-execution assertion. The UI retained native prices and
showed “Waiting for session trades”. A bounded public REST check found the
latest spot trade 1,233 seconds old. No snapshot trades, candle volume or
synthetic records were admitted as new session executions.
[Spot recency evidence](../../artifacts/lighter-native-footprint-spot-quiet.json).
The opt-in spot test remains available and its missing real observation is not
converted to a fixture pass or a skipped failing assertion.

Public checks use Node 22.22.0 / pnpm 10.18.1 and isolated headless Chromium on
the Pi. They establish functional/data evidence, not foreground frame rate or
complete volume coverage. Reproduce perpetual acceptance with:

```sh
IQ_NATIVE_FOOTPRINT_PUBLIC=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test tests/browser/native-footprint-chart-public.spec.ts --grep 'ETH perpetual'
IQ_NATIVE_FOOTPRINT_PUBLIC=1 IQ_NATIVE_FOOTPRINT_STAGING=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5188 pnpm exec playwright test tests/browser/native-footprint-chart-public.spec.ts --grep 'ETH perpetual'
```

Remove the grep to run the separate spot acceptance as well. An initial direct
attempt was interrupted by a Vite reload during editing; it was not accepted.

The final bounded full suite (`pnpm test --maxWorkers=2`) passed 2,009 tests,
one expected failure and four existing skips / 210 passed files and four skipped
files (139.22s). Focused native-index/restore/unit/legacy presentation coverage
passed before the public checks. Regressions cover native candle corrections,
late/evicted footprint rows retaining the price index, waiting for genuine OHLC,
native base/quote hover data, override units and rejecting unsupported profiles.
`pnpm build` (including typecheck) passed with the existing bundle-size notice.
`VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm build --mode staging` also
passed, including typecheck. No history budget, collector, storage, retention,
execution policy, credential or signing gate changed.

Incumbent browser checks passed against the explicitly diagnostic staging build
on local preview `4173` (`VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging
VITE_HISTORY_TILES=1 pnpm build --mode staging`):

- `tests/browser/footprint-cell-tooltip.spec.ts`: passed, 27.4s, preserving its
  original 30s overall limit and all dwell/drag/quote/theme/bounds assertions.
- `tests/browser/currency-display.spec.ts --grep 'saved quote preference'`:
  passed, 9.9s, including the unchanged quote-scale assertion of at least 160,000.
- `tests/browser/currency-display.spec.ts --grep 'global quote override locks'`:
  passed, 44.0s, preserving its original 90s overall limit and local-choice,
  disabled-control and reload assertions.

These checks exposed stale harness assumptions that predate this increment:
the existing range-measure tooltip adds a second `.net-positioning-tooltip`
with `role=status`, the old Depth Matrix entry/settings names became Order Book,
quantity controls require Single mode, and Theme moved into the application
menu. The tests now select the intended `role=tooltip`, use current UI labels,
explicit Single mode and the incumbent theme helper. Bootstrap readiness is
awaited before checking panel visibility. No financial expected values or
timeouts were changed. An initial direct-dev positioning run could not use the
staging-only reader; running the staged fixture in its supported mode passed.
Failed intermediate attempts are not counted as successful qualification.
The regenerated legacy screenshots are excluded from this increment; only the
new native public-data screenshots/evidence are retained.

## Lighter physical socket drain increment

Tested runtime code: `3b6ee33e0fd780d85d070fae5db34c562493c275` on dev.
This candidate is not merged to main or deployed; the full-suite gate below
remains outstanding. The subsequent evidence commit changes no runtime code.

A controlled closing-socket regression reproduced 52 constructed sockets after
50 rapid final-release/reopen cycles while older sockets remained CLOSING.
The previous mocks transitioned directly to CLOSED, so they did not exercise
this real lifecycle boundary. Four of the initial five controlled assertions
failed before the fix; an already-safe early-close/backoff order passed.

`LighterQuoteStream` now retains ownership of its closing socket and starts no
replacement until CLOSED is observed. Existing reconnect backoff remains in
force regardless of whether closing completes before or after its delay. An
error observer adding another consumer cannot bypass backoff. After ten seconds
an uncompleted close is reported, but the deadline does not abandon the old
resource or authorize another socket. A failed `close()` call is also not drain
proof. Final-interest release/disposal cancels application timers, and a late
close cannot resurrect a disposed owner. Clock-forward expiry cannot orphan a
notification timer. The bound is one active-or-closing physical socket per
stream owner, not a claim about all independent browser/execution workers.

No book/trade parsing, nonce validation, trade side, authentication, signing,
wire format, request budget, market/consumer cap or history retention changed.
Quotes remain unavailable during recovery; accepted footprint observations keep
explicit session gaps. The optional public worker drain probe uses genuine
public ETH executions, three bounded reopen cycles, actual close events and a
peak physical-socket counter; it does not inject market payloads.

Seven controlled drain regressions, an integrated stale/recovery regression and
the affected quote/client/depth/native execution/footprint suites passed:
45 tests / nine files, Node 22.22.0,
`pnpm exec vitest run tests/lighter-quote-drain.test.ts tests/lighter-quote-stream.test.ts tests/lighter-quote-client.test.ts tests/lighter-depth-service.test.ts tests/lighter-depth-route.test.ts tests/lighter-execution-pool.test.ts tests/lighter-execution-service.test.ts tests/lighter-trades.test.ts tests/native-footprint-service.test.ts --maxWorkers=2`.

The overdue-close signal reaches execution consumers as the existing `stale`
state, so the chart/ticker recovery UI can expose Retry. It is internal status
metadata, not a change to exchange frames. Real closure then reopens the source
and requires a fresh snapshot; the snapshot still contributes no live prints.

Full-suite attempts before that final stale-status follow-up remained red:
`pnpm test --maxWorkers=2`: 2,015 passed, one failed vault timeout (5.271s),
one expected failure and four existing skips / 215 files, 197.53s.
`pnpm test --maxWorkers=1`: 2,013 passed, three failed vault timeouts
(5.068s, 5.017s, 5.018s), one expected failure and four existing skips,
295.97s. Vault source/tests were unchanged. A read-only host check reported
load averages 9.59/8.10/6.66, 712 MiB available memory and 1,837 MiB swap used;
no abandoned headless test browsers were found. No user browsers were closed,
no host policy was changed, and no test timeout or crypto parameter was relaxed.
A passing full run of the final candidate is still required before promotion;
focused checks cannot substitute for that gate.

`pnpm build` and `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 pnpm build --mode
staging` passed, including typecheck, after the final stale-status change.
Existing chunk-size notices remain. Genuine public ETH worker checks passed
with three rapid reopen cycles, two sequential sockets opened/closed and a peak
of one physical socket, both directly (`5173`, 56.3s test) and through staging
(`5188`, 35.8s test). Fresh ordinary executions arrived after reopening; zero
BTC footprint-history requests were made. These are actual close-event counts,
not close-request counts. Evidence:
[direct](../../artifacts/lighter-native-footprint-worker-drain-public.json),
[staging](../../artifacts/lighter-native-footprint-worker-drain-staging.json).

```sh
IQ_NATIVE_FOOTPRINT_PUBLIC=1 IQ_NATIVE_FOOTPRINT_DRAIN=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test tests/browser/native-footprint-worker-public.spec.ts
IQ_NATIVE_FOOTPRINT_PUBLIC=1 IQ_NATIVE_FOOTPRINT_DRAIN=1 IQ_NATIVE_FOOTPRINT_STAGING=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5188 pnpm exec playwright test tests/browser/native-footprint-worker-public.spec.ts
```

The normal ETH perpetual chart workflow also passed after this change on the
staging-backed path (44.5s test): genuine native candle history/update, painted
session cells with authoritative native OHLC, correct hover units, narrow
settings and reload. [Chart evidence](../../artifacts/lighter-native-footprint-chart-perpetual-drain-staging.json),
[desktop](../../artifacts/lighter-native-footprint-perpetual-drain.png),
[narrow](../../artifacts/lighter-native-footprint-perpetual-drain-narrow.png).
Earlier chart evidence files are preserved. No testnet/mainnet mutation,
provider-storage qualification or foreground Pi frame-rate claim is made.


## Native CVD session integration — 30 November 2026

Input dev/origin-dev: `64a8f66d30391c91e005df0430efdc0a48c58849`.
Tested implementation: **`730f22c8ad35acc81519364e6756eead47722974`**.
The evidence/handoff follow-up changes no product code. This increment is on
shared dev; main remains `967693a8b9cf6d0d612c82121569b1537c869861` and the
private deployment remains `f072a030974fcfa626144ece3bf93be761e07d63`.
Backend HEAD/github-main are unchanged at
`8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`; no backend code or runtime was changed.

The incumbent normal and optional tiered CVD coordinators now consume native
session observations through the existing Lighter execution pool/socket. They
retain their existing batch/ACK ownership; native data never enters the BTC
accepted-history owner, archive reader or collectors. New CVD on a Lighter chart
selects that exact native market. Sources remain explicitly fixed when changing
analysis charts, rather than silently following a different instrument.
Legacy configurations without a native profile retain their BTC capability gate.

Exact signed base quantity and executed quote notional use bounded decimal
arithmetic, including corrections and retained cumulative carry. The strict
legacy BTC/USDT response validator is unchanged. Native perpetual USD notional
is distinct from USDC settlement; spot USDC notional stays USDC. Incompatible
asset/currency totals are unavailable with an explanation, while individual
numeric outputs retain their actual units. No FX/stablecoin conversion occurs.

Native observations are provisional, ordinary session trades only. Subscription
snapshots are not backfill. Gaps, outages and unknown pre-anchor flow remain
partial; no empty minutes or historical candles are fabricated. Conflicting
execution IDs establish a sticky integrity barrier, preserving admitted values
through Retry. Whole-batch validation prevents partial admission on conflict.
IDs outside the bounded retained identity window are excluded with an explicit
coverage gap rather than risking double counting. These observations are not
permission to retire any durable source history.

Bounds remain explicit: three total active/resident source owners across legacy
and native paths (idle native entries yield to legacy admission), eight clients,
eight anchor configurations per native source, 10,082 minute contributions,
2,048 observations per batch, 8,192 recent IDs, 512 conservatively compacted gaps
and 250ms coalescing. Tiered presentation retains its 5,000-point/32MiB limits.
Final release stops that source's execution interest and timer; one consumer's
Retry cannot cancel useful shared live work. Fresh catalogue metadata is still
required to authorize a saved profile. Catalogue recovery initiates the incumbent
bounded discovery when necessary and rebinds after the proof arrives.
No retention, ingestion, signing, deployment or feature-gate policy changed.

### Verification and reproduced failures

Raspberry Pi 5 Model B Rev 1.0, Bookworm, Node **22.22.0**, pnpm **10.18.1**,
Chromium **156.0.8078.79**. Final checks on the implementation above:

| Check | Result |
| --- | --- |
| `pnpm exec vitest run --maxWorkers=2` | 2,049 passed; one expected failure; four existing skips; 219 files; 81.81s |
| `pnpm typecheck` | Passed |
| `pnpm build` | Passed, including typecheck; existing chunk-size advisory |
| `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 VITE_CVD_TIERED_HISTORY=1 pnpm build --mode staging` | Passed, including typecheck; existing chunk-size advisory |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test tests/browser/cvd.spec.ts` | All six legacy UI workflows passed, 56.4s |
| `IQ_NATIVE_CVD_PUBLIC=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test tests/browser/native-cvd-public.spec.ts` | Genuine public ETH perpetual UI/reload passed, 18.7s test |
| `IQ_NATIVE_CVD_PUBLIC=1 IQ_NATIVE_CVD_STAGING=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5188 pnpm exec playwright test tests/browser/native-cvd-public.spec.ts` | Genuine public ETH perpetual UI/reload passed with tiered CVD enabled, 20.1s test |

Focused coverage additionally exercises exact arithmetic rollback, product/unit
collisions, replay/conflict handling, shared ownership, bounded capacity/Retry,
stale ACKs/callbacks, offline retention, fixed source identity across charts,
explicit fixture isolation and native spot units. Native client Retry works with
tiered history off, targets the current token and rejects stale/unsubscribed or
fixture actions. Legacy Retry remains behind its existing tiered feature gate.

The live reload regression initially failed: fresh catalogue proof was missing
on a restored workspace and no native subscription recovered. Demand now starts
bounded discovery and catalogue readiness rebinds the saved source. The unchanged
40-second live-observation check then passed. A separate legacy group-save probe
exposed a needless resubscription caused by absent versus empty native selection.
A deterministic regression reproduced two subscriptions before the fix and one
afterward. Empty native selection is now normalized and legacy settings keep
their original shape. The old browser harness also needed its incumbent
application-menu helper and a bootstrap-readiness wait after reload; assertions
and timeouts were retained. Intermediate failed/interrupted runs are not counted
as passes.

Both genuine public runs loaded **500 native ETH perpetual candles**, then
received live ordinary executions and produced exact ETH/USD CVD observations
before and after reload. Native ID: **`lighter:perpetual:0:USDC`**. Each recorded
zero BTC CVD-history requests and zero page errors. The captured sample is one
forming source minute; it proves live session values, not historical CVD or a
long-duration curve. Desktop and 720×860 narrow UI checks ran headlessly on the
Pi; these are not foreground frame-rate measurements.

- [Direct evidence](../../artifacts/lighter-native-cvd-public.json)
- [Staging/tiered evidence](../../artifacts/lighter-native-cvd-public-staging.json)
- [Direct desktop](../../artifacts/lighter-native-cvd-public.png) and [narrow](../../artifacts/lighter-native-cvd-public-narrow.png)
- [Staging desktop](../../artifacts/lighter-native-cvd-public-staging.png) and [narrow](../../artifacts/lighter-native-cvd-public-staging-narrow.png)

Staging v1/v2 health and both local proxy lanes returned HTTP 200 before the
check. Only local Vite/tunnel processes were started; no live service was restarted.
Unrelated existing artifacts were preserved and regenerated legacy screenshots
were restored. No real storage provider was queried by this increment.

### Remaining boundary

Native spot CVD currently has deterministic identity/units coverage, not real
spot-execution qualification. Native OI is implemented in the following increment; neither study increment is deployed at this point.
Real authenticated testnet acceptance, mainnet account/tier/fee/key-restriction
verification and representative foreground Pi measurements remain outstanding.
The configured `lighter-read-only.env` and `trading-testnet.env` files were still
absent (existence-only check; no credential values read). No real-money orders,
modifications or cancellations were sent. Mainnet execution remains locked.
This increment is implemented and tested locally/publicly, not deployed or
qualified for real-money execution.


## Native Lighter open-interest session observations

Tested product commit: `efe2f0bc0b2355f7d6da646d2402193806c23841`, on shared dev after native CVD code `730f22c`. This section and the public receipts are documentation/evidence only. Backend remains unchanged at `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`.

The existing Open Interest indicator now binds new Lighter perpetual instances to the exact native chart listing. Saved sources remain fixed across analysis-chart changes; retargeting is explicit in Sources. Native spot/invalid profiles remain unavailable and never select BTC implicitly. The source is `market_stats/{native-id}` on the same worker-owned Lighter socket as books/trades. Its 8-market/32-consumer limits include stats; per-client ACK ownership, one-second coalescing, snapshot deadlines, freshness, actual-close drain and bounded retries remain enforced. Native and legacy observations share the existing 2,000-row/four-hour worker cache. Native USD observations never enter the BTC archive DTO/reader, and no collector or retention change is made.

The official [WebSocket contract](https://docs.lighter.xyz/api/websocket.md), [timestamp contract](https://docs.lighter.xyz/developers/reference/timestamps.md), [REST details schema](https://docs.lighter.xyz/api/orders/orderbookdetails.md) and official SDK were inspected. Genuine public ETH native ID `0` responses show different units for similarly named REST/WS `open_interest` fields. Consequently only the explicit string `open_interest_usd` is admitted, labelled **venue-reported USD notional**, with exact decimal text retained. There is no base-quantity conversion, halving or cross-venue aggregation. The venue whitepaper describes two-sided protocol OI, but this increment does not certify endpoint counting equivalence. API-server frame-generation milliseconds are identified honestly; they are not exchange transaction timestamps. Notional also changes with mark price. Session accumulation has no historical backfill, and unavailable/stale/conflicted intervals remain gaps.

Verification on Raspberry Pi 5 / Bookworm, Node 22.22.0 and pnpm 10.18.1:

- `pnpm exec vitest run --maxWorkers=2`: 2,077 passed, one expected failure, four existing skips, 224 files, 86.64 seconds. This includes the 28 initial new OI regressions. Two additional client/shared-cache tests subsequently passed independently; no product source changed afterward.
- `pnpm exec vitest run tests/native-open-interest*.test.ts tests/lighter-market-stats.test.ts tests/lighter-stats-stream.test.ts --maxWorkers=2`: 29 passed before the final shared-cache test; that file subsequently passed all five tests. The 30 focused cases cover genuine-shaped decode/identity, exact values, conflicts, shared limits, deadline/reconnect/drain, ACK ownership, metadata discovery, stale callbacks, explicit fixtures, source retargeting, automatic retry exhaustion and bounded manual recovery.
- `pnpm typecheck`, `pnpm build`, and `VITE_DATA_MODE=staging VITE_HISTORY_TILES=1 VITE_CVD_TIERED_HISTORY=1 VITE_OI_HISTORY=1 pnpm build --mode staging`: passed. Existing bundle-size advisory remains.
- `VITE_DIAGNOSTICS=1 pnpm build`, then `pnpm exec playwright test tests/browser/open-interest-sma.spec.ts tests/browser/cvd.spec.ts`: seven passed in 43.7 seconds. The first attempted run used the diagnostics-off production bundle, which intentionally exposes no test diagnostic handle; it failed at fixture initialization and was stopped. No application guard or assertion was weakened.
- `IQ_NATIVE_OI_PUBLIC=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 pnpm exec playwright test tests/browser/native-open-interest-public.spec.ts`: passed, 21.2 seconds. Genuine 500 native ETH candles, subsequent OI observations, USD outputs, source settings, 720px viewport and workspace reload, zero BTC-history requests and zero page errors.
- `IQ_NATIVE_OI_PUBLIC=1 IQ_NATIVE_OI_STAGING=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:5188 pnpm exec playwright test tests/browser/native-open-interest-public.spec.ts`: passed, 18.0 seconds. An earlier staging attempt loaded candles but received no OI samples within 40 seconds; a diagnostic rerun passed without a product change. This transient failed attempt is not erased or counted as successful service qualification.

Public observations and screenshots: [direct receipt](../../artifacts/lighter-native-oi-public.json), [direct UI](../../artifacts/lighter-native-oi-public.png), [narrow UI](../../artifacts/lighter-native-oi-public-narrow.png), [staging receipt](../../artifacts/lighter-native-oi-public-staging.json), [staging UI](../../artifacts/lighter-native-oi-public-staging.png). Short checks certify session observations rather than long-duration completeness, normalized counting conventions, historical OI or foreground frame rate. No authenticated account, real order, protection lifecycle, credential permission or provider-storage acceptance is implied. No signing service was enabled and no real-money mutation was attempted.


## Native studies promotion and personal deployment

Input frontend dev for this continuation: `a65c990f0844bd24c9d74598688c72528f62e699`; main `967693a8b9cf6d0d612c82121569b1537c869861`. Current remote refs were fetched. Native OI product commit `efe2f0bc0b2355f7d6da646d2402193806c23841` was followed by evidence-only `c2b225e` and diagnostics-off acceptance-test-only `8ce0bcbb3de07b421a8c9edc233edf601d5322e1`. Dev/main were fast-forwarded and normally pushed to that exact release revision. Backend main/GitHub main remain `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`, unchanged and clean. No other branch, PR, release tag or version was merged/changed.

`pnpm build:staging:production -- --backend-sha 8a13e9da93b895f8f6dc94cb8cd44d09485d2b73` passed every incumbent clean-tree, aligned/pushed branch, backend identity, typecheck and production-build gate. It produced 30 assets/22 precompressed assets, staging data mode and diagnostics false. Nine unrelated artifact files were SHA-256 inventoried and temporarily stashed in `3c4ad03184e9f4cd8896cbf08b650b3c5b965a4b`; all nine were restored byte-for-byte after deployment, and the backup stash remains. The shared checkout stays on dev.

Before deployment the actual immutable dist/server was served on loopback 4186 through separate 18910/18911 production-gateway forwards. `IQ_LIGHTER_PRODUCTION_PUBLIC=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:4186 pnpm exec playwright test tests/browser/lighter-native-studies-production.spec.ts tests/browser/lighter-production-public.spec.ts` passed both workflows (14.1s native studies; 22.8s books/prints/candles). These checks use the normal UI and observe real worker messages without injecting data; `window.__terminal` is absent. Temporary server and forwards were stopped afterward.

`pnpm deploy:staging:release <immutable-release-directory>` passed checksums, candidate health, current-runtime image ownership, exact manifest and private HTTPS gates. Release identity:

- Frontend `8ce0bcbb3de07b421a8c9edc233edf601d5322e1`, backend `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`.
- Container `iqterminal-web-8ce0bcbb3de0-4181`, image `sha256:9b35e5856d873ed03fced7b28f59688211ad30a6aaf45c67713d727f41c5d6d4`.
- Private HTTPS 8443 targets loopback 4181. Prior release/container `f072a030974fcfa626144ece3bf93be761e07d63` / `iqterminal-web-f072a030974f-4180` remains for rollback. Older `6062e02` frontend rollback was retired through the existing deployment policy.

The same command against `PLAYWRIGHT_BASE_URL=https://sd-fn-01.tailc14e8b.ts.net:8443` passed both workflows (19.8s native studies; 46.2s books/prints/candles). It verified ETH native ID `0`, actual ETH/USD units, shared socket ownership and cleanup, 502 native candle snapshot rows and a subsequent live update, native ETH CVD plus subsequent reported USD OI observations, zero BTC study-history requests and zero page errors. [Deployed studies receipt](../../artifacts/lighter-native-studies-production.json), [dark UI](../../artifacts/lighter-native-studies-production.png), [books/candles receipt](../../artifacts/lighter-production-public.json). This is headless Pi public-data evidence, not foreground FPS, private account or trading qualification.

Post-deployment health: collector live; disk pause false; materializer error empty; backlog empty; pinned archive caught up. 43 of 44 incumbent container identities remained unchanged; only the expected older frontend rollback retired, and the new frontend was added. No ingestion, retention, storage, feature flag, signer credential, account setting or unrelated service was changed/restarted.

The existing local compiled frontend's private environment file was updated only for `IQ_STATIC_ROOT`/`IQ_RELEASE_FILE` to the same immutable artifact. Initial start encountered an orphaned test preview on 4173; its exact checkout/PID/command were verified and that owned preview was stopped. The sandboxed user unit then started successfully and its served manifest matched `8ce0bcb`. `IQ_LIGHTER_PRODUCTION_PUBLIC=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:4173 pnpm exec playwright test tests/browser/lighter-native-studies-production.spec.ts` passed in 18.9s with real native observations: [local receipt](../../artifacts/lighter-native-studies-local-unit.json). The service binds loopback only and remains disabled at login. Existing dev clients/tunnels were preserved; signing/read-only ports 8789/8790 stay unbound.

### Use and remaining acceptance

Refresh the private IQ page, or open http://127.0.0.1:4173 for the local compiled frontend. Choose Lighter → ETH perpetual in the chart market selector. Add Footprint, Multi-Venue CVD or Open Interest from Indicators; new studies bind the exact listing and label session-only coverage/actual units. CVD and OI sources stay fixed across analysis-chart changes until explicitly retargeted. Local frontend start/stop: `systemctl --user start iq-local-terminal.service` / `systemctl --user stop iq-local-terminal.service`; existing `pnpm tunnel:staging` is required for its gateway-backed routes. No login auto-start was enabled.

The configured `~/.config/iqterminal/lighter-read-only.env` and `~/.config/iqterminal/trading-testnet.env` still do not exist (existence-only check). They must be configured privately via the documented dedicated-credential flow; do not put secrets in chat or repository. Funded testnet authentication, ownership/permission/tier/fee checks, native order/protection/reduction lifecycle, disconnect/restart reconciliation and supervised first-order acceptance remain prerequisites. The existing secure-service templates and account setup instructions above remain applicable. Mainnet signing must remain locked until those material gates pass, with the user's first real order deliberately initiated and supervised by the user. Do not treat this market-data deployment as live execution authorization or acceptance. No real-money order was submitted, cancelled or modified.

This final handoff/evidence commit changes no runtime source. The deployed and production-browser-tested revision remains `8ce0bcb`; subsequent documentation-only branch heads must be distinguished from that immutable artifact.

### Final request-counter audit

The original public OI/production-study browser matcher named `open-interest`, but the incumbent real routes are `/market-data/v1/raw-open-interest` and `/market-data/v2/history/raw-open-interest`. That counter alone did not establish the earlier zero-BTC-OI-request claim. The test-only matcher now covers the actual raw-OI routes, optional history prefix, and production CVD route. Runtime source and deployed artifact remain unchanged. Corrected normal-UI runs passed directly (22.4s), through staging (25.0s), and against deployed diagnostics-off HTTPS (16.6s), with zero matched legacy requests and zero page errors. Refreshed public receipts/screenshots above contain those reruns. The earlier local-unit receipt is explicitly annotated with its counter limitation; its genuine live observation/rendering acceptance remains valid. Final `pnpm typecheck` passed again. No timeout, guard or financial assertion was relaxed. This follow-up changes only browser verification, public evidence and this handoff.

## Seamless wallet onboarding R1 — secure import fallback

Starting frontend main/dev: `a9a40ed165073bf055748b31cfb89296040ec96b`. Dedicated branch: `feature/lighter-wallet-onboarding-r1`. Backend main remains `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`; no backend changes were required. Unrelated artifact edits and outstanding branches were preserved. Tested and deployed functional code: `7c5a4659fa918cf8d6aec656ac0a181f18bc121e`.

### Delivered scope and the wallet-registration boundary

The existing Add Account dialog now supports injected EIP-1193/EIP-6963 wallets, verified Lighter discovery, watch-only accounts and secure dedicated API-key import. A single active account is selected automatically. Names and verified native identities remain separate. Mainnet is the default; testnet watch-only discovery remains available. Authenticated managed testnet import is explicitly gated, with an explanation.

**IQ does not create, register, rotate or revoke venue keys.** The official `ChangePubKey` operation replaces a key at an index; its verified contract supplies no atomic create-only/expected-old-key condition. Complete index-255 discovery and an explicit missing-slot response cannot eliminate a competing external registration. Slots 0–3 are reserved; new dedicated imports use 4–254. The reviewed native wallet registration text also does not itself include environment or restrictions. IQ must not imply stronger wallet-signature scope than the official contract provides. The server rejects registration preparation in normal mode, exposes no signing/submission route, and never requests a real registration signature. Offline native preparation/pending-state helpers remain explicitly fixture-selected only. This is the user-authorized import fallback, **not completed wallet-mediated credential provisioning**.

Authoritative contracts: [API keys](https://docs.lighter.xyz/developers/integration-guides/api-keys.md), [complete key discovery](https://docs.lighter.xyz/api/api-keys/apikeys.md), [restrictions](https://docs.lighter.xyz/api/api-keys/set-api-key-restrictions.md), [official Python SDK](https://github.com/elliottech/lighter-python), [official Go signer](https://github.com/elliottech/lighter-go). The SDK remains 1.2.0 at `daf237b7e181b600c2a5fc2743c3a14731b5f2d9`.

| Area | Implementation / actual qualification |
| --- | --- |
| Wallet connection | Explicit multiple-provider selection; rejection, account/network changes, disconnection and late results are fenced. Unresolved provider approvals remain bounded across dialog reopen. Browser workflows use mock providers; a real installed wallet still requires user-supervised connection. WalletConnect/mobile transport is not included. |
| Discovery | Existing owner/account validation, pagination and request bounds; stale consumer cancellation; single-active-account selection; inactive identities remain visible. Native account IDs identify multiple choices; no undocumented account classifications or balances are invented. |
| Key import | Masked native 40-byte credential; wallet-shaped secrets rejected before transport. Complete public slot discovery; automatic index only when unambiguous, otherwise explicit existing-key selection. Native `CheckClient`, exact owner/account/environment/public key and authenticated restrictions are verified before connection. No mutation is used to guess a slot. |
| Permissions | Nonempty supported perpetual market lists, finite expiry up to 180 days, at most 16 markets/IPs, optional individual IPs; unsupported series and unrestricted/unlimited credentials are rejected. A fresh proof is obtained on confirmation; changed permissions require another review. The credential can trade its permitted markets; IQ's service remains read-only. |
| Vault | Deliberate passphrase unlock; Node scrypt N=32768/r=8/p=3 and AES-256-GCM; private owned directories/files, atomic writes, exclusive ownership and encrypted recovery records. No browser/workspace secret persistence or hosted custody. |
| Pairing | Exact installed loopback origin, Host and Fetch Metadata checks; HttpOnly SameSite=Strict cookie, in-memory CSRF, idle/absolute expiry and revocation. Final session expiry drains readers and locks the vault. No bearer-token copying, wildcard CORS or generic proxy/signing endpoint. |
| Reads | Reuses the incumbent mainnet read-only service and native account stream. Narrow same-origin account/event routes keep its bearer internal. Two independent event consumers leave command capacity available; REST reconciliation remains bounded. Existing completeness/freshness validation and shared controller ownership remain intact across workspaces. |
| Recovery | Credentials are encrypted before verification; failed/interrupted attempts remain resumable. Shutdown drains admitted work and late-constructed readers before locking storage. Native ownership locks and scope-to-ledger bindings remain enforced; no stale-lock removal or ledger reset. Selection now creates a fresh terminal account-read owner instead of reusing a disposed client. |
| Lifecycle | Rename, reconnect/review, vault lock, expiry warnings and explicit local removal. Permission changes, renewal/rotation and revocation use an honest guided official Lighter workflow. Local removal does not revoke keys, cancel orders or close positions; durable bindings/ledgers remain. |
| Execution | Mainnet Lighter execution stays locked in controller, HTTP service and Python bridge. Existing Hyperliquid functionality and explicitly selected legacy testnet workflows remain available. Improved onboarding is not execution qualification. |

The official [WASM signer](https://docs.lighter.xyz/developers/reference/wasm-signer.md) is now documented, but does not establish secure browser credential storage, XSS protection, multi-tab nonce ownership or durable intent recovery. Keep the pinned local signer for this release; no browser signer or hosted custody was introduced.

### Security and operating properties

Imported API keys necessarily pass through the masked browser input and RAM before authenticated same-origin loopback delivery. Automatic locally generated credentials would avoid that exposure, but are unavailable under the registration boundary above. Encrypted storage and origin checks do not protect against a compromised same-user process, root, a compromised browser/extension or XSS in the trusted application. Immutable JavaScript strings cannot be reliably zeroed. Loopback HTTP is not claimed to provide TLS. The browser receives neither the internal service bearer nor a generated private key.

Credentials live outside Git under `~/.local/state/iqterminal/local-accounts/credentials.v1.enc`; the read-only ledger is `mainnet-read-only-intents.json`. Native scope bindings remain under the incumbent execution-owner directory. Renaming/recreating a public record cannot bypass native ownership. Existing manually configured credentials and other ledger bindings are not silently migrated; a conflicting owner/binding requires explicit operator reconciliation. Back up the encrypted vault deliberately; no credential backup/synchronization was added.

The local launcher verifies Node 22.22.0, the pinned Python installation and native signer before serving the account gateway. The idempotent user-service installer preserves the private artifact environment, credentials and ledgers. It starts locked and never enables mainnet execution. A hosted page cannot install the daemon: future clean installations need the trusted local application package and its one-time installer. Ordinary onboarding after installation is graphical. Hosted static serving keeps `/local-account/*` unavailable and directs users to the supported local application.

For an operator installing the trusted local package, run the qualified Node 22.22.0 binary against `scripts/trading/install-local-accounts.mjs` first without arguments (verification only), then with `--apply --start --enable`. This is a one-time operator step, not an account-onboarding instruction. It requires the existing private immutable-release configuration at `~/.config/iqterminal/local-terminal.env` and the locked official Python/native installation; it deliberately refuses to invent those inputs or fetch an unpinned signer. Those prerequisites are installed and verified on this Pi. A turnkey clean-machine package/bootstrap is not delivered; a future clean installation must provision the qualified artifact/runtime/SDK before this installer. Historical deployment paragraphs above describe their contemporary state; this final handoff supersedes them.

### Verification

Toolchain: Node **22.22.0**, pnpm **10.18.1**, pinned Python SDK/native Linux aarch64 signer. No package/SDK upgrade or unrelated dependency change.

| Check | Result / evidence boundary |
| --- | --- |
| `IQ_ONBOARDING_TEST_PYTHON=~/.local/share/iq-trading-lighter-venv/bin/python pnpm test:trading:foundation` | Passed: 206 frontend tests, 111 Node tests (zero skipped, including actual offline native preparation), 20 Python bridge and 5 Python stream tests. No venue transaction submission. |
| `pnpm typecheck`; `pnpm build` | Both passed at the tested code SHA. Production release builder additionally checks clean, pushed main/dev and exact backend main. |
| `pnpm exec playwright test --config tests/browser/lighter-onboarding.playwright.config.ts` | Three isolated Pi Chromium workflows: wallet/watch/reload, masked import/permission review/paired reads/reload/rename/local removal/narrow layout, and rejected wallet connection. Venue mutations and signatures are mocked. |
| Existing trading-layout browser configuration | 22 cases passed across the full run and two focused reruns. The initial diagnostic-worker case navigated during Vite's first `viem/accounts` optimization; its unchanged security assertions passed on rerun. A duplicate hidden-label test locator was corrected without weakening assertions. |
| Existing lighter-trading browser configuration | Eight cases passed after a regression demonstrated disposed-client reuse. Midpoint, explicit/market pricing, real chart pointer interaction, account changes, order/protection controls, edits and uncertain-outcome fixture ledgers were retained. |
| Public Lighter provider | Genuine mainnet public account 0: owner verified, 6 discovered accounts, 10 key rows and 198 eligible active perpetual markets; BTC native market 1. No authenticated account or mutation. An initial Node connection timeout recovered on a bounded independent probe; no fixture fallback. [Receipt](../../artifacts/lighter-onboarding-public.json). |
| Local runtime / installer | Real encrypted empty-vault restart test and installer dry run passed; exact-origin/CSRF/Host/expiry, body deadlines, consumer cancellation, resource bounds, private proof substitution, local removal and shutdown barriers are deterministic tests. Installed production acceptance is recorded below. |

[Desktop permission review](../../artifacts/lighter-onboarding-import-desktop.png) · [narrow permission review](../../artifacts/lighter-onboarding-import-narrow.png). These screenshots show fixture accounts, not real user authorization. Browser runs also reported nonfatal ResizeObserver-loop warnings during viewport/chart transitions; no foreground frame-rate or zero-console-error claim is made. Production builds retain the existing large-chunk advisory.

No configured testnet account/token environment or installed authenticated testnet service was present. No authenticated testnet lifecycle, real wallet registration, real mainnet authenticated account or live order was qualified. Mainnet read-only acceptance awaits user import; real execution requires the existing bounded testnet/provider acceptance in this document, explicit activation and retained uncertainty/ownership controls.

### Integration, installation and rollback

Frontend main, dev and `feature/lighter-wallet-onboarding-r1` were fast-forwarded and normally pushed at functional revision `7c5a4659fa918cf8d6aec656ac0a181f18bc121e`. This final handoff/evidence commit is documentation-only; its branch head must be distinguished from the tested/deployed code. Backend remains unchanged at `8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`.

The immutable production build passed with `pnpm build:staging:production -- --backend-sha 8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`. Diagnostics are disabled. Local public artifact: `~/.local/share/iqterminal-staging/releases/7c5a4659fa918cf8d6aec656ac0a181f18bc121e-8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`. The managed local application runs from `~/.local/share/iqterminal/local-application/releases/7c5a4659fa918cf8d6aec656ac0a181f18bc121e`, independently of mutable checkout changes. Its source archive SHA-256 is `bd41d63eaa50dfe3f267a4422e121f018ea6c02a20c20feed52159a2ed646ee2`; production dependencies were installed offline with `pnpm install --prod --frozen-lockfile --ignore-scripts --offline` and archived source bytes verified.

Private HTTPS frontend deployment succeeded at `https://sd-fn-01.tailc14e8b.ts.net:8443/`, container `iqterminal-web-7c5a4659fa91-4185`, image ID `sha256:efdb79d2ddea9db0d49b3860e3e38ca8435741cfb8d3cccde8d87f74539206c9`. Fresh HTTPS health returned 200, release metadata identifies 7c5a465, and `/local-account/health` returned 404. No local credentials or provisioning/signing service were deployed to Hetzner.

User-level `iq-local-terminal.service` is enabled and active on loopback 4173; installer reapplication retained its running PID, and an explicit service restart returned healthy, vault locked/absent and execution disabled. The initial attempted install exposed incorrectly quoted systemd scalar paths; the old frontend was preserved/restored before correction. A new actual `systemd-analyze --user verify` regression failed before the fix and passed afterward, including a path containing spaces. The installer now verifies generated units before replacing installed configuration.

The installed production frontend passed sandbox-enabled isolated Pi Chromium checks: real document CSP, zero observed CSP violations, unauthorized vault access and missing CSRF both 401, HttpOnly SameSite=Strict session cookie, and genuine public discovery of six Lighter accounts. No real wallet extension, private credential or venue mutation was used. [Production receipt](../../artifacts/lighter-onboarding-production-accounts.json) · [production discovery screenshot](../../artifacts/lighter-onboarding-production-accounts.png). An initial public discovery timeout passed on an unchanged bounded rerun.

The chart acceptance probe initially found missing local SSH forwards (catalogues returned 502). Remote health was checked first and recovered without changing Tailscale configuration. New user-level `iq-staging-tunnel.service` supervises the incumbent unchanged five-lane bounded `scripts/staging-tunnel.sh`, using 18780/18781, 18882/18883 (remote wall gateway 18892), and 18894. It is enabled and active; no collectors, storage policies or unrelated services were changed. After restoration, `IQ_LIGHTER_PRODUCTION_PUBLIC=1 IQ_LOCAL_ACCOUNT_CSP=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:4173 pnpm exec playwright test tests/browser/lighter-native-studies-production.spec.ts` passed against the actual diagnostics-off 7c5a465 artifact. Native Lighter ETH CVD was live, reported USD-notional OI received subsequent observations, no BTC study request was substituted, and no page/CSP error was observed in that workflow. [Native studies receipt](../../artifacts/lighter-onboarding-production-studies.json) · [chart screenshot](../../artifacts/lighter-onboarding-production-studies.png). This public-data check is not authenticated trading acceptance or measured foreground performance.

The previous local/private production frontend was immutable `8ce0bcbb3de07b421a8c9edc233edf601d5322e1`, backend `8a13e9d`. Preserve its artifact/container for rollback. To return to static-only serving, stop/drain `iq-local-terminal.service`, restore `~/.config/systemd/user/iq-local-terminal.service.before-local-accounts` and `~/.config/iqterminal/local-terminal.env.before-local-accounts`, run user daemon-reload and restart the frontend. Preserve the encrypted vault and ledgers. The newly installed forwarding unit can separately be stopped/disabled when rolling back this operational addition; this does not stop remote collectors. The incumbent private frontend rollback script retains its prior immutable container. Do not delete credentials or ownership state during rollback.

### Normal use and remaining supervised acceptance

1. Open the installed local IQ at **http://127.0.0.1:4173**.
2. Open **Trading Accounts → Add account → Lighter**.
3. Connect your wallet for automatic discovery, or use the public-address fallback.
4. Select the existing account and give it a name.
5. Create/unlock the local vault and import an **already registered dedicated Lighter API key**. If needed, create and restrict it through the official Lighter application first; use explicit markets such as BTC and a finite expiry. Never enter an L1 private key or seed.
6. Review the verified market scope, environment and expiry; choose **Connect read-only**.
7. Select the account in the existing Trading panel. On subsequent launches, unlock saved accounts; do not reimport the key or copy a token.

Watch-only needs no credential or vault. Before changing/revoking venue authorization, inspect working orders and positions: key expiry/revocation is not order cancellation or position protection. Real wallet/provider connection and actual credential import remain user-supervised acceptance. Mainnet order execution remains a separate, locked goal.
