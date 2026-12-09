# Candle Aggregation R1 Handover

Updated through 2026-12-09. This file orients the next agent; the linked status
documents and receipts remain the detailed source of truth.

## Objective and current status

The requested objective is to complete the remaining IQTerminal Candle
Aggregation R1 work on the shared `dev` branch, preserve unrelated work, and
record only acceptance supported by evidence. **R1 is still incomplete.** The
most current summary is at the top of
[`docs/candle-aggregation-r1.md`](docs/candle-aggregation-r1.md); its dated
sections below are an evidence log, not a replacement checklist. Older status
statements are often historical and are superseded by newer dated entries.

The sequenced implementation and acceptance checklist is
[`docs/candle-aggregation-r1a.md`](docs/candle-aggregation-r1a.md). R1A is part
of R1; a staging handoff or a passing fixture does not complete either scope.
The companion backend design and evidence are in
`../iqterminal-server/docs/candle-aggregation-r1.md`.

## Checkout state at handover

- Frontend `/home/daz/workarea/iqterminal`: before this file was created,
  branch `dev` was clean and synced with `origin/dev` at `9d06e7a` (`Support
  Market Conditions on TRev candles`). This handover is the only intended new
  change in the frontend checkout.
- Adjacent backend `/home/daz/workarea/iqterminal-server`: local `dev` is at
  `03364cf` (`Hydrate TRev VWAP from retained candle summaries`). Its refs are
  not aligned: configured upstream `github/dev` is at `8056d99`, while
  `origin/dev` and `github/main` point at `03364cf`; local `main` is at
  `8056d99`. Recheck all remotes and branches before any backend push, pull or
  merge. Do not normalize this state as part of unrelated frontend work.
- The supplied frontend `AGENTS.md` requires all frontend development on the
  shared `dev` branch, preserving unrelated edits, committing and pushing to
  `dev`, and merging/pushing `main` only after an explicit user request. No
  separate feature branch or worktree.

## What is implemented

The parent status document describes the complete architecture and contracts.
At a high level, the frontend and adjacent backend now contain:

- Versioned time/TRev specifications, presets and validation; native-compatible
  custom-time composition; execution-based TRev reduction and versioned wire
  contracts.
- Bounded execution queries, derived aggregation jobs/checkpoints, progressive
  candle/footprint responses, ordinal range pagination, event-candle identity,
  renderer mapping, and drawing/workspace persistence support.
- Time/custom-time adapters for multiple indicators and explicit availability
  classification. TRev support is narrower: Footprint, Footprint Totals,
  Trade Size, Daily VWAP semantics, and now Market Conditions have event paths;
  data/source acceptance is not implied by having an adapter.
- The latest frontend increment, `9d06e7a`, adapts Market Conditions to stable
  TRev identity/ordinals, source-gap and incomplete-coverage resets,
  close-time volatility, and the event chart axis. Its validation is explicitly
  a deterministic fixture result in
  [`artifacts/candle-aggregation-r1/market-conditions-trev-fixture-2026-12-09.json`](artifacts/candle-aggregation-r1/market-conditions-trev-fixture-2026-12-09.json).

The parent document's compatibility table is the authoritative per-indicator
matrix. The public TRev selector remains gated while remaining adapters and
broader integration are unfinished.

## Work that remains

### Implementation and source capability

- Complete or explicitly retain as unavailable the other TRev indicator paths
  in the compatibility matrix: Multi-Venue CVD, Open Interest, Net Longs &
  Shorts, Liquidations, Liquidation Map, Effort–Result, and Order-book Heatmap
  and Order Walls. Preserve saved instances/settings when a combination is
  unavailable. Do not enable timestamp-based indicators on an ordinal axis
  without defining their event/candle membership semantics.
- ~~Resolve Daily VWAP's genuine-source refusal.~~ **Resolved 2026-12-09** for the
  active certified origin: v5/v6 transport now supports `detail=session-vwap`
  derived from the certified candles/segments, backend `25ed532` is deployed to
  both staging footprint workers, and the ARM64 browser gate
  `tests/browser/staging-certified-vwap.spec.ts` passed with 500 execution VWAP
  bars/points on genuine Binance perpetual `TR 12–8` data. See
  [`docs/candle-aggregation-r1.md`](docs/candle-aggregation-r1.md) and
  [`artifacts/candle-aggregation-r1/staging-certified-vwap.json`](artifacts/candle-aggregation-r1/staging-certified-vwap.json).
  VWAP history outside the active retained origin, live catch-up acceptance,
  independent moment reconciliation and performance remain open.
- Verify venue-specific execution capabilities. Existing Binance Spot and
  USD-M Perpetual evidence does not establish ordered-execution history for
  Hyperliquid or Lighter; record unsupported paths explicitly instead of
  treating their live time-candle feeds as TRev support.

### Genuine-source and lifecycle acceptance

- Qualify cold first use for large `TR 250–150` and `TR 400–250` presets only
  after read-only preflight proves both the market/spec descriptor and exact
  geometry absent. The recorded Spot `400–250` row-price `0.02` attempt was
  correctly refused because the same market/spec already had another geometry
  descriptor; it is not a cold result.
- Finish earlier-page navigation, viewport switching, workspace reload and
  replay comparison for matching candle/Footprint identities. Independently
  reconcile bounded pages to contiguous venue execution IDs.
- Verify historical/live handoff through reconnect and aggregation-worker
  restart, including cache/checkpoint reopen. Existing client reconnect checks
  are bounded; they do not prove server-restart durability or complete history.
- Repeat source checks for each genuinely supported venue and keep source gaps,
  retention boundaries and partial coverage explicit.

### Release and measured performance

- The immutable frontend release recorded as `b626a48` did not expose the
  aggregation capabilities route (404). A dev-client route check is not an
  immutable-release browser pass. The documented release builder requires a
  clean commit shared by frontend `dev` and `main`; the supplied instructions
  require an explicit request before changing `main`.
- Run the immutable staging browser check with genuine TRev data and verify the
  duration setting renders and persists. Existing local fixture and deployment
  health checks do not satisfy this gate.
- Complete the pinned cold/warm first-visible, earlier-page, preset-switch and
  reload measurements, bytes, retained memory, CPU and foreground
  responsiveness on the Pi and available staging sources. Do not turn one
  headless sample, request time or fixture run into FPS or cross-host
  performance acceptance.

## Evidence and key locations

- [`docs/candle-aggregation-r1.md`](docs/candle-aggregation-r1.md): architecture,
  contract, indicator matrix, remaining work, current validation boundary and
  chronological staging/source receipts. Start at the top; use the newest
  relevant dated section for current evidence.
- [`docs/candle-aggregation-r1a.md`](docs/candle-aggregation-r1a.md): actionable
  R1A implementation, genuine-source/lifecycle, and release/performance gates.
- `../iqterminal-server/docs/candle-aggregation-r1.md`: backend ownership,
  bounds, source/cursor behavior, deployment state, and backend-specific
  acceptance limits.
- [`src/aggregation/`](src/aggregation/): frontend spec, reducer, wire,
  checkpoint, domain, source planning and indicator compatibility. Relevant
  focused suites are `tests/candle-aggregation.test.ts`,
  `tests/aggregation-*.test.ts`, and `tests/execution-aggregation-*.test.ts`.
- [`tests/browser/staging-custom-time-aggregation.spec.ts`](tests/browser/staging-custom-time-aggregation.spec.ts),
  [`tests/browser/staging-aggregation-matrix.spec.ts`](tests/browser/staging-aggregation-matrix.spec.ts),
  [`tests/browser/staging-certified-aggregation.spec.ts`](tests/browser/staging-certified-aggregation.spec.ts),
  and the feature-specific execution aggregation browser specs distinguish
  staging paths from explicit fixtures.
- [`artifacts/candle-aggregation-r1/`](artifacts/candle-aggregation-r1/):
  receipts, preflights, browser results and captures. Read each receipt's
  evidence type and bounds; a health check is not chart acceptance.
- Backend contract files are synchronized from this checkout by
  `../iqterminal-server/ops/sync-aggregation-contract.mjs`. Run
  `node ops/sync-aggregation-contract.mjs --check` from the server checkout
  before committing changes to either side of that shared contract.

## Safe continuation sequence

1. Recheck both checkout statuses, branch tips, remotes, current staging health,
   and which client/runtime is actually serving the dev checkout. Preserve all
   existing work; the server branch/ref state above is particularly easy to
   misread.
2. Read the parent status, R1A checklist, compatibility table and the latest
   receipt for the gate being worked. Confirm whether the next gap is code,
   source retention/capability, deployment, or measurement before changing it.
3. For code changes, keep fixtures explicitly selected and separate from real
   venue checks. Run focused frontend tests, typecheck/build, relevant browser
   checks, and the server aggregation suite/typecheck/build plus contract sync
   when the shared backend contract changes.
4. Before starting/reusing local staging clients, verify the checkout and
   current process. For real-source acceptance, perform the read-only cache and
   source preflight first and stop on a failed guard; do not substitute a warm
   cache result for cold acceptance.
5. Append evidence to the R1 docs only after the result is observed. State the
   exact venue, preset/geometry, source, client/server revisions, whether data
   is fixture or genuine, and what the result does not prove.
6. Keep work on frontend `dev`, commit and push there per the supplied
   instructions. Do not merge or push frontend `main` without an explicit user
   request.
