# Executive summary

**Keep the native-DOM terminal and current chart renderer. Change the data-serving architecture incrementally. Do not launch the full current charting surface as production-ready.** The strongest existing foundations are exact execution accounting, explicit coverage and gap handling, immutable publication checks, bounded worker ownership and a dirty-visible-chart scheduler. The recurring weakness is that a request for a usable chart can still initiate or wait behind expensive historical reconstruction, while several “live” paths depend on the same owner and admission limits.

The intended sequence is anonymous free live charts, owner historical access, then paid historical access. This review does not cover order execution, exchange signing, payment implementation or account architecture. Trading remains gated.

## Why charts can take minutes

There is no single universal slow operation. Some paths serve already prepared products; others replay exact raw executions or order-book state, validate and publish a derivative, then transport and project it. A cold uncommon configuration is therefore a compute job, not a normal cache miss. TRev couples formation to footprint geometry and optional statistics; serial pages repeatedly restore/check, process exact decimals, serialize/checksum and synchronously persist state. Current source also runs ordinary footprint work before the aggregation tick in the same materializer loop. Separate historical families have their own admission, caches and coverage contracts. Those choices bound resource use but can stack wait time.

This is supported by source, not a claim that every stage has been timed. BE `aggregation-build.ts:33–57`, `aggregation-jobs.ts:161–169,337–375`, `footprint-materializer.ts:56–60` establish the page/persistence path. FE `execution-aggregation-service.ts:165–227` serializes live and historical reads within a group and schedules the next read 500 ms after completion. Consequently, the proposed 100 ms execution-to-visible target is structurally unattainable for this TRev path even before network or storage delay. The collector also has a 250 ms loop cadence (BE `server.ts:174–190`); merely replacing polling with a socket does not remove that delay.

Historical evidence demonstrates different causes. October prepared footprint/book-heatmap trials had small payloads yet large private-route header/transfer waits; an absent derivative required about 272 seconds for complete history. The newer liquidation-heatmap R2 Pi receipts record 8.388 s for 24 hours and 14.114 s for seven days cold, while cached display was 394/619 ms. They do not prove a universal backend, renderer or network bottleneck. See [the measurement review](06-performance-and-acceptance.md).

## Is TRev sound?

**Its explicit candle semantics and refusal rules are sound foundations. Its current serving architecture is not a finished production design.** A crossing execution belongs wholly to the candle it closes; prices retain overshoot; no synthetic bars receive volume; same-time trades use execution ordering; exact decimals preserve financial totals. Checkpoints, certified origins and range joins protect against invented prefix totals and false continuity. No exact Exocharts equivalence has been established.

The current code is not simply “v6 replacing v4.” Reducer version 4 still forms the candles; v4 is canonical-prefix transport, v5 exposes independently certified suffixes without fabricating global ordinals/CVD, and v6 scopes multiple retained origins, joins and gaps around v5 financial frames. These mechanisms solve a real path-dependent initialization problem. They also carry complexity caused by short raw retention and demand-driven reconstruction. The next design should preserve their correctness contracts while making formation independent of row size, Trade Size classification and optional indicators, and keeping common formation streams current continuously.

The old `TR 400–250` 120-second failure is real historical evidence: 165,681 processed trades still lay about 3h28m before the requested view. Later code and receipts improved live suffix delivery and paging; it would be wrong to claim that the exact old failure still reproduces today. Large-preset first-ever cold initialization, durable restart, broad venue support and full performance acceptance remain unqualified.

## Most important findings

| Priority | Finding | Consequence |
|---|---|---|
| P0 | **F01: source/release contract drift.** Latest FE requests certified VWAP; local BE `dev` rejects that combination, while staging runs a different implementation. | A build from the reviewed branches does not reproduce the deployed feature set. Establish one compatible release manifest before optimization or release. |
| P0 | **F02/F03: live aggregation remains coupled to polling, history and durable page work.** | Fast live updates and responsive history cannot be qualified by tuning the renderer. |
| P1 | **F04/F05: formation and presentation products share job identity and a small disposable cache.** | Fine geometry/classification changes may cause replay; nine stock TRev presets already exceed the eight-job per-market cache if all require distinct jobs. |
| P1 | **F06/F07: independent schedulers and global admission lack a unified demand/cost budget.** | Multiple panels, models and users can contend or trigger repeated work despite local coalescing. |
| P1 | **F08/F09: history is heterogeneous and retention does not guarantee reconstructability.** | A “history available” label needs dataset/model/clock/coverage semantics, not a generic date range. |
| P1 | **F10/F11: bounded but repeated main-thread work remains.** | VWAP prefix scans, profile signatures and event projections can cause input/GC cost on constrained clients; measure and remove unnecessary work before considering a renderer change. |
| P0 launch gate | **F12–F16: venue, operational, entitlement and acceptance gaps.** | Keep unsupported combinations unavailable and anonymous historical compute closed until bounded qualification succeeds. |

Detailed findings distinguish confirmed behavior from estimated impact and hypotheses in [02](02-findings-and-bottlenecks.md).

## Selected direction

Adopt a hybrid architecture: one source-pinned canonical execution stream; independently versioned formation streams; immutable closed-candle segments and compact checkpoints; reusable exact projection products; continuously maintained popular profiles; bounded on-demand uncommon projections; and a separate low-latency live delivery lane. Use common demand, coverage, revision, cancellation and cost interfaces across the existing family-specific engines. Retain specialized book, liquidation and OI models because their authority and clocks are different.

Serve history viewport-first from durable products. Subscribe live immediately. A historical page may extend the view but must never overwrite a newer forming candle, fabricate prefix sums or delay live delivery. A deliberately selected session-only TRev stream has a different anchor and identity; it cannot be silently stitched into canonical history. Prefer pre-provisioned canonical common presets for the public default. Arbitrary new historical presets should be owner-only asynchronous jobs initially.

Expected benefits are fewer raw replays, fewer duplicate projections, predictable first-visible work, stable reopening and clearer failure isolation. These are expected benefits, not measured speedups. Costs are a controlled protocol migration, durable derived-storage growth, producer supervision and more explicit quota policy. The roadmap starts with contract alignment and observability so later gains can be attributed correctly.

## Readiness and limits

The bounded staging observation found running services and substantial host resources, but also mixed immutable revisions, a dirty deployment checkout, one failed perpetual aggregation job and multiple independent release paths. The host has 20 logical CPUs and about 67.2 GB RAM, but each footprint/aggregation materializer is capped at 0.5 CPU and 384 MiB. Host capacity cannot be assigned to a single process by assumption. The shared host also runs other applications.

No new benchmark, browser test, restart, restore, cache eviction or source reconciliation was run. Existing deterministic, genuine-source, Pi and server-local receipts were assessed with their original bounds. X280 and modern desktop targets have no new qualification. The report provides exact measurement procedures and standalone implementation goals instead of fabricated latency, FPS, capacity or storage promises.
