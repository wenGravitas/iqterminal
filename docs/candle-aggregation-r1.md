# Candle aggregation R1: implementation status and contracts

Status: aggregation foundation, preset persistence, the chart-header selector and worker-side lower-candle composition are implemented; the requested end-to-end R1 is **not complete**. The selector currently enables intervals supported by the incumbent chart integration. Custom time and TRev presets can be managed, but are not yet selectable as chart data sources. Do not describe this as deployed aggregation support.

## Repository investigation

Frontend:

- `src/feed/protocol.ts`: fixed `Interval` union, separate chart preset list, and a fixed millisecond duration table. `Series` combines interval and instrument; `Candle.t` is the identity throughout native reconciliation.
- `src/panel.ts`: native chart-header selector, persisted chart selection, indicator lifecycle, history demand and footprint consumers. Aggregation must remain separate from display type and footprint row price.
- `src/feed/native-candle-history.ts`: viewport requests, missing-slot traversal and cache seeding use fixed duration arithmetic and timestamp keys. Calendar months and execution-driven candles cannot enter this path unchanged.
- `src/feed/native-candle-state.ts`: stream/REST reconciliation uses timestamp-keyed version ledgers. Replacing `t` with an artificial timestamp would corrupt actual-time semantics.
- `src/chart/openalgo.ts`: renderer/index series, native candle/footprint handoff, countdown and viewport callbacks. The native timestamp domain must be bridged explicitly to stable execution-candle IDs before multiple same-timestamp candles are enabled.
- `src/feed/prepared-footprints.ts`: fixed-time prepared tiles, independent full-cell and analysis-summary caches, bounded history scheduler and revision validation. These policies must survive the extension.
- `src/indicators/templates.ts`, `src/workspaces/model.ts`, `src/workspaces/panel-storage.ts`: existing persistence boundaries; indicator collection templates intentionally exclude chart layout and execution state.

Backend inspected in the adjacent `iqterminal-server` checkout:

- `src/execution-rows.ts` defines bounded exact canonical execution batches with monotonic execution IDs, decimal prices/quantities/notional, instrument identity and event/received timestamps.
- `src/execution-checkpoint.ts` projects durable execution horizon, retention and explicit gaps.
- Existing execution store, checkpoint/journal, history reader, footprint materializer/publication and storage canonical partitions are the intended reuse points. No second collector, database schema, server endpoint, deployment or persistence migration has been introduced.

## New contract

`src/aggregation/spec.ts` defines validated, versioned time and asymmetric trend-reversal specs, canonical identities, labels, all 24 requested time defaults and all nine tick-based TRev presets. Equivalent fixed durations share keys. Calendar months remain calendar periods. Unit aliases preserve the distinction between minutes (`m`) and months (`M`).

UTC fixed periods align to epoch boundaries; weeks align to Monday. Calendar months use calendar boundaries, not a 30-day duration. Missing buckets produce no fabricated candles. Display mode and footprint row width are not aggregation parameters. Materialized footprint identities additionally include normalized row price and native tick size.

## Explicit TRev reducer semantics

Reference: [Exocharts Range-Based Charts](https://help.exocharts.com/hc/en-us/articles/4406163805969-Range-Based-Charts). The reference describes separate trend and reversal distances, a larger trend distance in its example, and menu ordering as trend then reversal. It does not fully specify execution assignment across gaps. No ratio constraint is imposed here; neither the presets nor either independently editable parameter establishes exact Exocharts parity.

The isolated reducer in `src/aggregation/engine.ts` currently implements these explicit rules:

1. Every candle opens at its first actual execution. Initial direction is unknown until the first distinct execution price. Later candles inherit the last established direction.
2. Thresholds are measured from the developing candle's opening price. In the established direction use continuation distance; in the opposite direction use reversal distance. Reversal switches direction. Equality crosses the threshold.
3. The crossing execution belongs entirely to, and closes, the current candle. The next execution opens the next candle. No trade is split or assigned twice.
4. Overshoots retain the real execution price. A gap can close at most one candle per execution; no synthetic intermediate candles or prices receive volume.
5. Same timestamps are ordered by canonical execution sequence. Event candles have stable source/spec/first-execution identities and independent logical ordinals, opening and closing timestamps.
6. Retained exact duplicates are ignored. Conflicting duplicates, decreasing sequences and backwards execution times throw before changing state. Older duplicates outside the bounded ledger require authoritative reconciliation. Reordering is a caller-owned source concern, not an undocumented reducer sort.
7. Price, quantity, quote notional, directional totals and per-price cells use exact decimal arithmetic. Footprint grouping uses the instrument tick grid. Quote delta uses supplied execution notional.
8. Cell and duplicate state are bounded. Capacity refusal is atomic; it never silently discards executions or presents truncated cells as complete.
9. Typed in-process checkpoints retain current candle/cells, direction, ordinal and execution horizon. Source, aggregation and grouping identities must match on restore. These are not yet untrusted persisted server envelopes; storage validation, schema migration, canonical coverage and historical anchor policies remain required.

## Validation performed

Fourteen deterministic tests exercise spec validation, defaults, UTC weekly/monthly/leap-year boundaries, equivalent duration keys, equality, continuation and reversal, overshoots, same-timestamp identities, duplicate conflicts, out-of-order refusal, atomic cell bounds, exact OHLC/quantity/notional/cell reconciliation and checkpoint replay equivalence.

This is deterministic reducer evidence only. No Exocharts reference-stream comparison, genuine-venue aggregation acceptance, load benchmark, staging deployment or foreground Pi measurement has been performed.

## Remaining R1 work

- Integrate shared spec and stable candle identity across frontend/backend wire contracts, native history, chart persistence and all subscription/cache identities.
- Implement bounded canonical execution queries, deterministic historical anchors, validated durable checkpoints, on-demand derived caches, progressive pages and historical/live reconciliation using existing storage infrastructure.
- Add native/lower-level source planning for arbitrary fixed and calendar intervals without upsampling coarse candles. Distinguish venue-specific historical availability.
- Complete selector capability integration with new time/TRev worker paths and selected-aggregation workspace migrations, preserving old selected intervals. The native-DOM selector and preset management are implemented.
- Bridge execution IDs and logical ordinals into the renderer while retaining real opening/closing times for crosshair, drawings, synchronization and session semantics. Disable time countdown for TRev.
- Audit every indicator and publish the verified compatibility matrix; block unsupported combinations explicitly.
- Perform realistic replay integration tests, browser tests, cold/warm/pagination/switching/latency/transfer/memory benchmarks across available Binance, Hyperliquid and Lighter sources, staging deployment and resource-constrained-client acceptance.

No incomplete combination is silently enabled. There are no benchmark or production-readiness claims for the requested R1 at this stage.

## Preset persistence and source planning progress

`src/aggregation/presets.ts` implements a bounded global preference repository with optional instrument overrides. It seeds all 33 requested presets and familiar time favourites. Add/edit/duplicate/delete/reorder/favourite operations preserve instance identity, validate before publication, and retain the previous session state if storage refuses a write. Invalid saved data is reported without overwriting it. The chart-header selector consumes this repository, including storage-event refresh across charts.

`src/aggregation/source-plan.ts` selects native candles or the coarsest aligned lower-level candles from supplied venue capabilities. It refuses upsampling and requires ordered executions for TRev and execution-derived statistics. Historical and live-only availability are distinct. Its bounded linear lower-candle projection keeps leading, interior and trailing missing source coverage explicit and never manufactures empty candles. The dedicated worker consumes this plan through `AggregationMarketService` for compatible native-candle compositions.

Additional deterministic tests cover preference CRUD/reload/isolation/capacity/storage refusal and source planning/composition/missing coverage. No new user-visible aggregation is enabled by these modules alone.

## Selector and header integration progress

`src/aggregation/selector.ts` and its token-based stylesheet provide grouped time/TRev choices, compact toolbar favourites, custom period/unit and tick/price editors, effective tick-distance previews, preset editing/duplication/deletion/reordering, global/instrument scopes, native modal keyboard focus, arrow-key navigation and Escape dismissal. The chart header uses this selector for currently supported native intervals; a damaged preference document leaves the incumbent native control available and preserves saved bytes. Availability reasons keep unfinished data combinations disabled rather than sending invalid requests.

The component caches its toolbar presentation to avoid recreating controls on unchanged chart metadata updates, responds to narrow chart widths with a disposed ResizeObserver, and disposes window listeners and its modal when the chart closes. Browser helpers now operate the visible selector instead of the replaced native dropdown. Existing selected native intervals continue to persist in the incumbent workspace schema. This is not yet selected-TRev persistence or a new aggregation data pipeline.

The isolated UI browser fixture exercises time and TRev preset CRUD, favourites, tick-distance descriptions, keyboard navigation, narrow layout and disposal. Separate native-chart checks exercise actual interval changes, source candle spacing, reload persistence and dialog disposal. These are deterministic fixture checks, not live venue or staging aggregation acceptance.

The header integration currently passes 48 focused aggregation/preset/source/layout/indicator tests and build/typecheck. UI browser checks pass preset CRUD and keyboard/narrow-layout behaviour, header-to-native-feed fixture interval switching with verified candle spacing and reload persistence, no subscription changes from favourite edits, chart-tab keyboard ownership/reordering/reload, and selector cleanup. These counts describe this increment only; they do not satisfy the remaining execution aggregation, cross-venue historical handoff, staging or performance requirements.

## Worker composition integration

`Series.aggregation` carries the validated versioned spec independently from the legacy native adapter interval. Semantic candle identities use the aggregation spec rather than that adapter interval; equivalent legacy durations retain existing keys. Derived candles include a stable instrument/spec/bucket identity, actual bucket ending time and explicit lower-source coverage counts. These counts describe native OHLCV coverage, not execution or footprint coverage.

`src/feed/aggregation-service.ts` subscribes internally through the incumbent `MarketService`; it creates no exchange connections. Equivalent derived requests share one projection, and ordinary charts can share its native source. Worker-internal subscriber identities never escape to the client. Historical pages use the existing native history adapter and shared history scheduler with consumer-specific cancellation. A changed view cancels only that consumer; stale responses cannot mutate its replacement. Repeated ready, pending or failed demands do not initiate repeated reads; failures require an explicit retry.

`src/aggregation/time-composer.ts` applies cumulative native replacements, recomputing only affected target buckets. It validates a batch before mutation and retains at most 5,000 source candles per projection, preferring whole live buckets and then visible historical ranges. Evicted source revision hints and empty target buckets are released. Partial target coverage remains explicit. The service bounds projections and consumers to 32 each; unsupported execution-derived paths report unavailability instead of using the legacy adapter interval.

Deterministic tests cover shared sources, canonical identities, revisions and corrections, atomic refusal of malformed batches, bounded source/consumer state, independent cancellation, stale responses, repeated demands and explicit retry. The dedicated-worker browser fixture verifies two equivalent 7-minute requests share the existing source, source and derived live volumes reconcile, internal identities do not leak and unsupported TRev/footprint requests fail explicitly. This is fixture evidence. Selected custom aggregation persistence, full chart integration, durable derived caches/checkpoints, live venue acceptance and performance benchmarks remain outstanding.

## Configuration and template aggregation identity

The chart configuration, layout validator and indicator collection template parser retain a valid versioned aggregation spec independently from display mode and footprint grouping. Invalid versions are rejected at strict layout/template boundaries; chart configuration repair drops an invalid aggregation while retaining a valid legacy market and interval. Existing fixed timeframe templates continue to select that timeframe, clearing a previous custom aggregation. Market-only templates preserve the target chart's selected aggregation. Explicit aggregation templates retain the actual spec through storage, reload and instance remapping, and the template manager displays its compact interval label.

Equivalent native intervals now share footprint cache identities even when represented by a different legacy adapter interval. This increment does not enable custom aggregation on a chart: renderer, indicator eligibility and history-demand integration still need to use the actual spec before selector capability gates can be removed.
