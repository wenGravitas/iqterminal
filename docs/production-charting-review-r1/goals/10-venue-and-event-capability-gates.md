# G10 — Qualify venue sources and event-domain capabilities

## Objective, fixed decision and dependencies

Expose only source/indicator combinations whose ordering, retained coverage, units and event semantics are independently qualified. Address F08's heterogeneous history semantics and F12's narrow execution-history coverage. Require G04 exact formation, G06 live/history handoff and G07 envelopes/adapters. Preserve the existing Binance BTCUSDT spot/USD-M perpetual TRev restriction until a new source passes every gate; a public trade socket alone is not durable ordered history.

The model reading this goal is responsible for implementing it. Read current AGENTS, create dedicated feature branches from current `dev` in FE `/home/daz/workarea/iqterminal` and BE `/home/daz/workarea/iqterminal-server`, preserve unrelated changes and use no development worktrees. New collectors, source retention, real-venue recording/replay or deployment require explicit approval after a concrete bounded plan is ready. No order placement, signing, mainnet trading, billing or fixture connectivity fallback.

## Exact entry points and capability schema

FE `aggregationCapabilitySource`/`decodeAggregationCapability` in `src/feed/aggregation-capability.ts`, `ExecutionAggregationService` subscription admission in `src/feed/execution-aggregation-service.ts`, `parseHyperliquidTrades` in `src/feed/hyperliquid-trades.ts`, `LighterExecutionPool` in `src/feed/lighter-execution-pool.ts`, `INDICATOR_AGGREGATION_AUDIT`/`indicatorAggregationUnavailable` in `src/aggregation/indicator-compatibility.ts`. Preserve event support already present in `CvdDataController`, `OpenInterestDataController`, `NetPositioningHistory.setEventCandles` and exact event VWAP adapters. BE `ExecutionStore.persist`, `server.commit`, `parseCertifiedAggregationRequest`/`parseRangeAggregationRequest`/`admitAggregationRequest` in `src/aggregation-admission.ts` and G04 source/formation validators.

Proposed shared `source-capability.ts`, FE `src/feed/source-capability-owner.ts`, BE `src/products/source-registry.ts`. Use a versioned capability; the current strict v1 decoder cannot safely accept arbitrary new fields.

```ts
interface SourceCapability {
  version:2; source:{venue:string;market:string;instrument:string;epoch:string};
  granularity:'aggregate-trade'|'individual-trade'|'native-candle'|'observation';
  order:{version:number;idScope:string;tieBreak:string;replayable:boolean};
  units:{base:string;quote:string;quantityKind:'base'|'contracts'|'quote';version:string};
  tickDefinition:string; retained:{from:number;through:number;gaps:{from:number;to:number;reason:string}[]};
  products:{kind:string;algorithmVersion:number;details:string[];
    state:'enabled'|'unavailable';reason?:string;maxWindowMs:number;maxRows:number}[];
  qualification:{sourceRevision:string;receiptId:string};
}
interface IndicatorDomainCapability {
  definitionId:string;host:'utc-time'|'event';
  display:boolean;numericComposition:boolean;reason?:string;
  sourceClock:'event'|'observed';assurance:'exact'|'recorded-sparse'|'inferred'|'modeled';
}
```

The backend decides availability from trusted configuration and current retained coverage. Browser instrument labels or a receipt ID cannot authorize a source. A qualification receipt records proof scope; it does not promise all future coverage. Changed units/order/tick/epoch invalidate dependent products and require explicit new identities.

## Source and event algorithms

1. Build a capability matrix for Binance spot/perpetual, Bybit, Hyperliquid and Lighter: native candle support, live executions, durable execution replay, TRev, Footprint/Totals/size, CVD, OI, positioning and historical horizon. Mark current unsupported entries unavailable. Preserve venue-specific granularity rather than describing aggregate records as individual trades.
2. For each proposed new execution source, document authoritative ID scope, stable total order/tie-breaker, duplicate/conflicting-ID behavior, replay pagination, disconnection recovery, retention limit, event/receipt clocks and quantity/notional conversion. Verify against current official venue documentation and bounded independent samples. If the venue cannot prove replay completeness/order, retain native/live-only support or an explicitly named session domain; do not grant canonical TRev.
3. Normalize exact prices/quantities/quote notionals before G04 formation. Contract-denominated sources require a versioned authoritative multiplier and its effective interval. Reject unknown multipliers, ambiguous side, malformed decimals and source order conflicts. Preserve executions finer than order-entry tick when source authority requires it.
4. Add disabled source adapters behind the existing durable commit boundary and registry. No second uncoordinated socket/collector owned by a chart. Backfill and live handoff use one source cut, bounded dedup and explicit gap repair. Enable one source/instrument and one formation spec first, then projections after independent reconciliation.
5. Separate event-axis placement from UTC observation attribution. Candle indicators count actual selected event candles. Timestamp/session indicators use actual UTC intervals and map visually to event coordinates only when an explicit ownership rule exists. Preserve whole-execution TRev assignment, immutable IDs and unknown canonical prefixes.
6. Keep current support truthful: CVD and OI event panes render, but their chart-candle numeric composition outputs remain unavailable; positioning supports event attribution; Footprint/Totals/Trade Size and exact event VWAP use their existing qualified paths. Liquidation maps, actual liquidation event projections, TPO, book heatmap, walls, bubbles and Effort–Result must not become event-supported by removing a guard. Any newly supported projection needs a separately specified UTC-to-event ownership contract and tests before enabling that cell.
7. Settings/manual visibility and templates retain saved intent through unavailable states. Show a concise reason and source scope; do not substitute another venue, native candles, fixture data or a fresh canonical anchor. Re-evaluate capability on epoch/coverage change without repeated subscription churn.

## Migration and exclusions

Negotiate v2 while retaining v1 compatibility for existing Binance clients. New fields never silently reinterpret old protocol values. Persist source/domain IDs in products and preserve old workspace settings; unsupported saved combinations remain recoverable. No universal aggregation engine expansion to volume/delta/range bars, no new indicator formula, no claim of all venues from one successful Binance check, and no automatic new-source retention policy.

## Validation, benchmark and rollback

Unit/property: duplicate/conflicting IDs, same timestamps, source reset/reorder, pagination boundary overlap, gap detection, quantity conversion, unknown multiplier, decimal overflow and epoch change. Compare every execution-to-candle assignment, OHLC, totals/extrema, cells and size bands to an independent bounded source ledger. Native candle parity cannot replace execution reconciliation.

Integration: live/history overlap and reconnect at each page boundary, bounded replay after missed frames, old/new capability negotiation, disabled source refusal before allocation, and unavailable event indicators preserving settings. Tests must verify event display support separately from numeric composition. Run focused FE capability/aggregation/indicator tests, BE source/commit/aggregation suites, shared contract check, both typechecks/builds.

Browser: each enabled venue/product on native and event hosts; real source freshness, unsupported history, reconnect, instrument switch, timeframe/row/style changes, workspace reload and manual/timeframe visibility. Confirm render-only changes make no history requests. Genuine staging acceptance requires approved source capture/deployment and independent source IDs/totals on a pinned bounded interval; use fixtures for adversarial sequences but label them separately.

Measure live lag, gap-repair duration, records/bytes per source, normalized units, dedup size, producer CPU and encoded/decoded history. Apply the maintained-product <1 s subscription and <100 ms local normalized receipt-to-visible targets where qualified, reporting network/clock uncertainty and source limits. No performance transfer between venues.

Rollback disables the new source/product capability and drains its producers while retaining recorded evidence/products; existing sources stay active. Never erase a source epoch or fall back silently to a different domain. **Done:** a versioned truthful matrix, independent qualification receipt for every newly enabled cell, exact event/UTC semantics and passing lifecycle/resource gates. Leaving unsupported sources disabled with an explicit reason is a valid result; claiming them supported without evidence is not. G11 consumes this matrix as its test scope.
