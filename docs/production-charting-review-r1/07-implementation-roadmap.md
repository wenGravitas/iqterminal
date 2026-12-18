# Implementation roadmap

The architecture decision is fixed in [05](05-target-architecture.md): retain terminal/renderers and financial kernels, separate formation/projection ownership, maintain common products, isolate live delivery and unify demand/coverage/cost contracts. The goals below are bounded engineering goals for the model reading them. They are plans, not authorization to implement or operate services during this review.

## Current execution order · 18 December 2026

The user approved prioritising interactive performance while G07 remains open. Use the existing acceptance criteria with the following order. See [G08 measurements](results/08-incremental-frontend-work.md) and [recorder instructions](../../scripts/g08/README.md).

1. **G08a, workspace baseline.** Collect cold opening, restore, indicator readiness, navigation and foreground stalls for light, typical, heavy, four and eight panels. Keep separate measurements by platform and cache state.
2. **G08b, historical navigation.** Address superseded reads, unnecessary reacquisition and history gaps. Verify late corrections, cancellation, legacy fallback and shared consumers. Prioritise the unresolved hourly footprint restore and capacity rejections. Instrument startup delivery and decode before changing bundle boundaries.
3. **G08c, switching.** Compare first selection and return with and without a peer retaining the same source. Track time to usable price history and each indicator separately. Preserve correction and freshness semantics.
4. **G08d, incremental work.** Trace main-thread long tasks, changed versus visited rows, profile misses, redraws and total memory during sustained foreground use. Compare against full recomputation.
5. **G07 closure, then G09–G12.** Continue independent financial and coverage validation as evidence becomes available. Recheck CVD archive overlap and production reliability before promotion. Preserve storage recovery, venue, load and launch gates.

Working desktop targets are under 500 ms to visible candles, 1.5 s to typical and 3 s to heavy chart population, 150/750 ms to cached/uncached timeframe changes, 200 ms to reopen a loaded indicator, and 50 ms for cached navigation and loaded input p95. Target 60 fps where supported and zero redundant history reads. Use at least 100 independent observations for p95 qualification. Pi evidence remains optional. Never change the [protected liquidation map](../liquidation-heatmap-baseline.md) without specific authorization.

## Sequence, dependencies and gates

| Goal | Deliverable / findings | Depends on | Parallel opportunity | Staging required to complete? | Separate operational approval needed |
|---|---|---|---|---|---|
| [G01](goals/01-align-contracts-and-baseline.md) | Compatible source/release manifest and baseline; F01/F13/F14 | None | None until contract pins are fixed | Yes, read-only metadata and bounded compatibility browser gate | Deployment/import/merge/push only if separately requested; preserve unpushed backend work |
| [G02](goals/02-trace-and-budget-ledger.md) | Stage timings and resource accounting; F03/F09/F13/F16 | G01 | Preparation of isolated fixtures | Yes for real timing baseline | Instrumented deployment and bounded profiling run |
| [G03](goals/03-shared-demand-and-admission.md) | Shared demand, leases, fairness and cost admission; F02/F06/F15/F16 | G02 | G04 and G08 after shared envelope fixed | Yes, contention/cancellation | Deployment, load generation and any public route change |
| [G04](goals/04-separate-formation-and-projections.md) | Projection-independent exact formation kernel/identity; F04/F08/F12 | G01/G02 | G03/G08 | Yes, bounded independent source comparison | Shadow deployment and source replay scope |
| [G05](goals/05-durable-segments-and-common-presets.md) | Durable segmented products and common producer registry; F03/F05/F09 | G03/G04 | Adapter work can prepare behind flags | Yes, producer/reopen/fault tests | New producer enablement, storage namespace and restart/fault injection |
| [G06](goals/06-live-stream-and-history-handoff.md) | ACKed derived stream and isolated history; F02/F03 | G03/G05 | G07, separate adapter ownership | Yes, live/reconnect/source parity | Deployment, intake cadence experiment, network fault/restart tests |
| [G07](goals/07-common-history-adapters.md) | Common history envelopes and persisted incremental CVD; F07/F08 | G03/G05 | G06/G08 | Yes, genuine family comparisons | Service deployment/materialization; no automatic TTL change |
| [G08](goals/08-incremental-frontend-work.md) | Revision-driven models/cache hits and aggregate budget; F10/F11/F16 | G02; use G03 envelope when available | G03–G07 | Foreground Pi/X280/desktop checks; backend can be existing approved staging | Browser profiling only; deployment if needed, no service restart implied |
| [G09](goals/09-storage-lifecycle-and-recovery.md) | Packing, lifecycle/quarantine, restore proof and capacity; F05/F09/F14/F16 | G05/G07 | G10 | Yes, isolated recovery and growth observation | Retention changes, archive writes/retirement, disk faults, restart/restore |
| [G10](goals/10-venue-and-event-capability-gates.md) | Truthful per-venue/event capabilities and bounded enablement; F08/F12 | G04/G06/G07 | G09 | Yes for every newly enabled source | New collectors/source retention, deployment and real-venue qualification |
| [G11](goals/11-platform-and-load-acceptance.md) | Full evidence matrix and measured limits; F13/all budgets | G06–G10 | Platform runs only with shared load controls | Yes | Bounded staged load, cache-state setup and lifecycle faults |
| [G12](goals/12-charting-launch-qualification.md) | Reproducible release, public charting policy, rollback/canary; F01/F14/F15 | G11 | Documentation preparation earlier | Yes, immutable candidate | Public exposure, release promotion, production canary and rollback execution |

Read-only staging metadata is distinct from chart requests that can create derivatives. “Staging required” does not permit an endpoint call before checking its behavior and scope. Every goal must finish local reviewable work before requesting the final operational approval it needs.

## Migration phases

**Phase 0 — establish a trustworthy baseline (G01–G02).** Reconcile the certified VWAP contract mismatch and identify isolated R2/backend feature sources. Capture exact source/runtime pins and existing test failures. Add stage measurements without changing data authority. Exit: one reproducible compatible candidate and trustworthy trace schema.

**Phase 1 — decouple ownership (G03–G05, G08 in parallel).** Common demand/coverage/revision contracts, projection-independent formation and immutable read snapshots are introduced behind capability flags. Keep existing reducers and v4/v5/v6 serving as differential references. Common producers start disabled until measured in a separate namespace. Exit: exact local parity, bounded state and no accidental public materialization.

**Phase 2 — deliver live and history independently (G06–G07).** Derived live stream consumes the existing committed source boundary; viewport history uses immutable segments and explicit coverage. Migrate one Binance source/preset, then add projections and adapters. Exit: no loss/duplication/stale overwrite under overlap, reconnect and slow history; measured current-data latency.

**Phase 3 — qualify retention and capability (G09–G10).** Recovery, corruption/quota handling, packed storage and exact venue semantics. An unsupported venue or expired prefix stays unavailable. Exit: demonstrated restore/reopen and independently reconciled supported products; no false all-venue claim.

**Phase 4 — acceptance and launch (G11–G12).** Foreground hardware matrix and controlled load precede an immutable staging candidate. Free live exposure includes only qualified maintained products and bounded recent bootstrap. Owner history remains separately admitted. Paid-history policy hooks are present, but billing is outside this project. Exit: explicit go/no-go by feature/source/platform and a tested rollback.

## Common implementation constraints

Each goal repeats its necessary constraints so it can be executed alone. In all cases: inspect current AGENTS and checkout first; create a dedicated `feature/<name>` branch from current `dev`; preserve unrelated changes; do not create development worktrees; implement the goal in the model/session reading it, without a required handoff to another model or named execution tool; keep trading/signing gated; never use fixtures as a live fallback. Commits/pushes/merges follow explicit authorization and repository policy. No task can mark itself complete solely because another report or health endpoint says it is.

Changes must preserve exact financial authority, source granularity, explicit gaps, immutable candle IDs, event/UTC separation, manual/timeframe visibility, hidden producers, shared settings/templates and native-DOM controls. Preserve Float64 CPU coordinates and relative GPU geometry. Do not exceed the eight-context ceiling or replace the custom Dockview theme. Disposal/cancellation are acceptance criteria, not optional cleanup.

## When to revise the design

The executor may tune bounded constants from measured evidence, but must not independently change source authority, candle assignment, canonical anchors, financial precision, projection semantics, public entitlement scope or persistence deletion policy. A consequential discovery should produce a short decision note with source evidence, alternatives and migration impact, then obtain the relevant approval before implementation. This prevents each goal from rediscovering the architecture or silently drifting its contracts.

The roadmap does not promise every target is achievable on every source. If the durable commit path cannot safely meet 100 ms, or a venue cannot provide ordered retained execution coverage, retain the explicit limitation and gate that capability. Correctness and truthful availability take precedence over a favorable latency label.
