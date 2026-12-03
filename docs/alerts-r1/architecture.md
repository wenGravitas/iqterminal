# Alerts R1

IQTerminal price alerts are owned by the private installation, independently of chart panels, timeframes and workspaces. The companion service is the sole evaluator. Unsupported markets never fall back to a browser evaluator.

## Boundaries and reuse

The frontend uses the native DOM, Dockview registry, chart coordinate transforms and `PriceLine` primitives. Alert guides return no autoscale extent. One bounded guide primitive selects visible targets by binary search and delegates line drawing, axis tags and hit geometry to native price lines. The existing dirty-visible-chart scheduler paints them; there is no alert RAF loop or per-alert worker. Alert IDs have their own interaction namespace and cannot enter trading order handlers.

`ChartActionMenu` supplies a provider registry for captured native context events. Alerts, existing camera/journal actions and applicable trading draft actions share it. Drawing context actions retain their existing owner. A menu captures price/time once; later cursor movement does not alter its target. Axis-plus controls stop pointer propagation before chart gestures. Double-click edits intercept chart reset behavior; Escape clears a drag preview. Only the atomic active-only `retarget` request persists a completed drag.

`AlertsClient` is independent of charts and workspaces. One private fetch SSE connection per tab combines a paginated definition snapshot with cursor-ordered events. Newer stream revisions win over stale pages, and deletion tombstones prevent resurrection. Session tokens remain in memory. Uncertain mutations do not retry automatically; the dialog keeps the same input snapshot and idempotency key for a deliberate “Check saved alert”. A changed form starts a new request.

The existing Notifications service owns master mute, volume, sound previews, in-app toasts and explicitly permitted desktop notifications. The new delivery adapter claims a durable event before attempting immediate presentation. The engine never places trades or modifies orders.

## Authority and persistence

The companion `alerts-server` entry point acquires a nonblocking OS `flock` for the private state directory before starting an evaluator. The directory must belong to the process user and have mode 0700; database files are 0600. A second process cannot own the same state. SQLite uses WAL, synchronous FULL, foreign keys and bounded pages. Definitions, runtime state, source checkpoints, event journal, request idempotency and delivery claims are separate tables.

A normalized source batch commits its execution cursor/checkpoint and qualifying trigger events in one transaction. Stable SHA-256 trigger IDs include alert identity, definition revision, source identity, execution sequence and occurrence. Delivery begins only after commit. Trigger/runtime writes are owner-scoped; definitions use revision compare-and-swap. An alert that fires during a drag cannot be reactivated by a late retarget.

The hot path reads in-memory source/condition indexes. Price samples convert to BigInt ticks once per source/tick group. An ordered threshold index selects the interval touched by the previous/current sample, together with alerts awaiting initialization. New alerts, recovery baselines and gap handling still receive their required first sample. A full-scan oracle test checks indexed behavior through touches, jumps, cooldowns, gaps and insertion. Other evaluators can omit the optional ordered-threshold hint and retain generic evaluation.

Persistence failure suspends the authority and causes supervised restart. Definitions and acknowledged trigger events are recovered from SQLite, rather than from browser state or chart history. Runtime baselines are reconstructed against the committed source checkpoint. The ordinary chart history/replay path never supplies alert samples.

## Continuous coverage and recovery

R1 supports **Binance BTCUSDT Spot and USD-M Perpetual** through the incumbent normalized, acknowledged durable execution collectors. There is one shared collector connection per demanded source, never one per alert. Metadata comes from the actual collector before saving a target.

Canonical keys include venue, product, native symbol, settlement and optional namespace. Binance Spot, Binance Perpetual, Hyperliquid, Lighter, Bybit and Coinbase identities remain distinct. Other instruments are explicitly unsupported until a continuous server adapter is registered. There is no local monitoring mode in R1.

A retained execution chain may resume only with validated contiguous sequence IDs and matching source identity. Such triggers are labelled **Recovered**. A reset, retention loss, invalid sequence or unobserved gap records the gap and requires a fresh baseline; it cannot invent a crossing between disconnected prices. Sources expose connecting, recovering, live, stale, gap, unavailable and error health. Fifteen seconds without a fresh authoritative trade makes price monitoring stale. Expiration waits for authoritative pre-expiry reconciliation or a bounded settlement state; no execution at or after the expiry qualifies.

## Exact conditions

- Crossing up: previous price strictly below target, current price at or above target.
- Crossing down: previous price strictly above target, current price at or below target.
- Crossing: either edge. Touching counts; standing at equality does not repeatedly fire. Leaving equality alone is not another edge.
- Greater than / less than: strict comparison. Equality rearms the condition. An already-satisfied condition may qualify on its first authoritative sample.
- Crossing initialization seeds a baseline and cannot invent an earlier crossing.
- Repeating conditions require rearming. A price standing beyond the target cannot repeatedly fire. An edge during cooldown is discarded, not deferred until the cooldown ends.
- Once-only becomes triggered durably. Editing settings preserves that lifecycle; Restart is explicit. Pause/Resume and retarget establish new activation state.

## API and trust boundary

The service binds to loopback, with Host, Origin and Fetch Metadata checks. It is deployed behind the existing private tailnet, same-origin application gateway. A single configured installation owner is the supported production identity boundary: any authenticated user of that private installation shares its alerts. This is not a public anonymous session endpoint or a multi-tenant login system. An external identity adapter may resolve bearer sessions to distinct owners; isolation and delivery claims are tested for two owners.

All routes are under `/v1/alerts`, proxied by the application under `/market-data/v1/alerts`:

| Method | Route | Contract |
| --- | --- | --- |
| GET | `/health` | Private service/source health and limits |
| GET | `/session` | Requires `X-IQ-Alerts-Client: 1`; returns installation owner and in-memory bearer session |
| GET | root | Owner definitions, `limit` up to 500 and opaque `after` ID |
| POST | root | Validated `AlertInput`; `Idempotency-Key` required |
| GET | `/:id` | Owner-scoped current record |
| PATCH | `/:id` | Edit input; `If-Match` revision and request key required |
| POST | `/:id/pause`, `/resume`, `/restart` | Empty JSON, revision and request key |
| POST | `/:id/retarget` | `{ "target": "83500.1" }`; active-only, revision and request key |
| DELETE | `/:id` | Revision and request key; history retained |
| GET | `/sources?instrument=…` | Capabilities; bounded targeted metadata discovery |
| GET | `/history?before=…&limit=…` | Durable trigger/source history, descending cursor |
| GET | `/stream?after=…` | Bearer fetch SSE; health heartbeat and committed owner events; reset after retention loss |
| POST | `/claim` | `{ "eventId": "…", "clientId": "…" }`; unique owner/event/browser-channel claim |

Every route except private health/session requires the bearer session. JSON is required for mutation bodies. Unknown/repeated fields, oversized bodies, malformed cursors and stale revisions are rejected. A conflict requires refreshing the record before applying another edit. Tokens must not be logged, embedded in URLs or saved to browser storage.

## Resource and notification limits

Definitions are capped at 10,000 per installation. History retains up to 100,000 events or 90 days, with minute maintenance; request idempotency lasts seven days. The database page ceiling is 512 MiB with an 8 MiB page cache and bounded WAL checkpoints. The Docker candidate has one CPU and 384 MiB memory. The engine rejects batches above 2,048 samples and flushes large trigger batches incrementally.

The API permits four ordinary in-flight requests, eight streams per owner / sixteen total, 120 mutations per minute and 16 KiB mutation bodies. SSE batches have at most 64 events and bounded backpressure. Stream heartbeats run every fifteen seconds. The SSE proxy uses its own connections, outside the order-book, heatmap and history request pools.

The frontend caches at most 10,000 definitions and 1,000 recent events. The widget renders 100 definitions per page; history pages contain 100 events. Chart guides paint at most 128 visible lines and indicate omitted lines without disabling their server monitoring. Global and per-chart visibility are display preferences.

Immediate delivery is best effort: a visible tab or granted desktop permission, fresh commit timing, master mute, browser audio activation and the shared notification rate limits apply. The frontend queue holds at most 100 events and attempts at most about two per second. Server claims prevent duplicate attempts across tabs, but a crash after a successful claim and before presentation can lose the immediate notification. Persisted trigger history remains authoritative. Desktop notifications require an open browser client; this is not Web Push and cannot wake a fully closed browser. Audio cannot bypass browser autoplay restrictions. External Web Push, Telegram and webhook integrations are not included.

## Future sources and evaluators

The versioned DOM-free contract is canonical in frontend `src/alerts/model.ts`; companion `ops/sync-alerts-contract.mjs --check` verifies the copy. A future source adapter must supply a canonical source identity, trustworthy durable ordering/checkpoints, health, coverage and recovery rules. A condition evaluator registers its kind and accepted source kinds, compiles immutable configuration, seeds runtime state and steps normalized samples. Its state must be reconstructible after restart. The optional ordered-threshold hint is valid only when the condition can change qualification by touching/crossing that threshold; arbitrary evaluators must not set it.

Indicator, drawing, order-flow and OpenScript support requires extending the versioned input/source unions, validation, source authorization and provenance contract together. A browser chart snapshot or sandbox output must never be relabelled as an authoritative execution. Derived values need a server-owned reproducible computation and durable causal sequence. Notification adapters consume the committed event identity, independently of condition evaluation. No future source gains trading authority from the alert framework.

TradingView UX references: [price alert entry points](https://www.tradingview.com/support/solutions/43000595315-how-to-set-up-alerts/) and [price alert usage](https://www.tradingview.com/support/solutions/43000763313-how-to-use-price-alerts/).
