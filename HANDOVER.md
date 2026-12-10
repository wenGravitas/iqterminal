# Candle Aggregation R1 Handover

Updated through 2026-12-09. This file orients the next agent; the linked status
documents and receipts remain the detailed source of truth.

## Objective and current status

The requested objective is to complete the remaining IQTerminal Candle
Aggregation R1 work on a dedicated `feature/<name>` branch cut from `dev`,
preserve unrelated work, and record only acceptance supported by evidence.
**R1 is still incomplete.** The most current summary is at the top of
[`docs/candle-aggregation-r1.md`](docs/candle-aggregation-r1.md); its dated
sections below are an evidence log, not a replacement checklist. Older status
statements are often historical and are superseded by newer dated entries.

The sequenced implementation and acceptance checklist is
[`docs/candle-aggregation-r1a.md`](docs/candle-aggregation-r1a.md). R1A is part
of R1; a staging handoff or a passing fixture does not complete either scope.
The companion backend design and evidence are in
`../iqterminal-server/docs/candle-aggregation-r1.md`.

## Checkout state at handover

- Raspberry Pi frontend `/home/daz/workarea/iqterminal`: `dev` is at
  `8b75c2e4` and tracking `origin/dev`; it contains the R1 TRev increments plus
  the chart settings UX R6 and liquidation heatmap R2 integrations. The
  `feature/candle-aggregation-r1-complete` branch remains at `aec91a41`.
  `luna-dev` was deliberately not merged (isolated Luna runner / UTC Key Levels
  experiment) pending a separate decision.
- Staging frontend `/home/daz/workarea/iqterminal` (staging host): pulled to the
  same feature branch. Attach the pre-created tmux session `iqterminal-dev`,
  then run `~/.opencode/bin/opencode`.
- Branch workflow: `AGENTS.md` (commit `807a77b`) now requires a dedicated
  `feature/<name>` branch created from the current `dev`; develop there and push
  the feature branch. Merge to `dev`/`main` only on explicit request. This
  supersedes the older "develop directly on `dev`" rule.
- Pi adjacent backend `/home/daz/workarea/iqterminal-server`: local `dev` at
  `03364cf` (`Hydrate TRev VWAP from retained candle summaries`). Its refs were
  previously misaligned (`github/dev` `8056d99`, `origin/dev` and `github/main`
  `03364cf`, local `main` `8056d99`); recheck all remotes and branches before
  any backend push, pull or merge. Do not normalize that state as part of
  unrelated frontend work.
- Staging backend deployment repo `/opt/iqterminal/staging` (git
  `iqterminal-server`, branch `codex/order-walls-r2-release` at `491e7f2`) is
  the deploy/state root, not the Pi's adjacent backend checkout. It does not
  currently contain `ops/sync-aggregation-contract.mjs`; fetch the matching
  backend branch before treating it as the contract source.

## Dev integration and local staging build — 2026-12-10

- `dev` fast-forwarded to the R1 branch, then integrated
  `feature/chart-settings-ux-r6` and `feature/liquidation-heatmap-r2` through a
  temporary integration branch. The R6 merge keeps the shared semantic settings
  controls while retaining the event-chart visibility fields and drawing
  coordinate hints. The R2 merge keeps the shared settings dialog (the legacy
  map controls stay deleted) and adds the OI model, router, projected/stacked
  profile and palette-aware rendering.
- The merged `dev` tip is `8b75c2e4`. `luna-dev` is not merged.
- Local staging diagnostics build:
  `VITE_LIQUIDATION_HEATMAP_TILES=1 pnpm build:staging:diagnostics`, served by
  Vite preview on `http://127.0.0.1:4185/`. This host's current candle/stream
  service is on 18784, not the proxy default 18781 (which is the watch server),
  so the preview is started with
  `VITE_CURRENT_API_URL=http://127.0.0.1:18784` and
  `VITE_WATCH_API_URL=http://127.0.0.1:18781`.
- Live smoke on 2026-12-10: 1,000 native candles, `state: live`, no page errors
  (one favicon 404). This is a local staging build check, not venue or
  performance acceptance.
- Known baseline after integration: the two full-suite failures (`indicators`
  Footprint Totals reload, `recorded-minute-history` HTTP cancellation); three
  liquidation-map legacy fixture status/history cases fail identically on the
  R2 source branch; `drawing-tools` object-tree and the unified-settings
  order-wall viewport case fail on pre-merge `dev` too.

## Staging environment after the 2026-12-09 migration

The staging host was reorganised on 2026-12-09 into
`/opt/iqterminal/staging`, mirroring `/opt/squawkdeck/staging`. Older absolute
paths quoted in dated evidence below describe the original increment and may
no longer resolve.

- Deployment root `/opt/iqterminal/staging` (git `iqterminal-server`):
  `compose.yaml` + `compose.staging-order-book.yaml` (project
  `iqterminal-server`), `state/`, `data/clickhouse`, `data/oi-r2/*`,
  `features/*` (alerts, liquidation-map, liquidation-heatmap, perf-history,
  trade-size, wall), `compose/*`, `releases/*`, `frontend/`,
  `liquidation-map-frontend/`. Cold evidence, retired worktrees and old
  receipts are under `/opt/iqterminal/archive`.
- `/opt/iqterminal/{state,data,ops,secrets,compose*.yaml,.env}` are compatibility
  symlinks into `staging/`; the core `iqterminal-server` stack still mounts the
  old paths. Do not delete them until that stack is recreated against
  `staging/`.
- The four materializers and `sql-admission` were recreated as standalone
  containers (same image/env/mounts/healthchecks) to avoid the shared
  `iqterminal-server` compose project. Fold them back into one canonical compose
  file on the next planned deploy.
- Frontend dev checkout `/home/daz/workarea/iqterminal` uses
  `pnpm@10.18.1` and Node `>=22.19` (nvm has v22.22.1 and v22.23.4).
- Staging bootstrap verified 2026-12-09 on `c78b689`: `pnpm install
  --frozen-lockfile` succeeded, `pnpm typecheck` was clean, and the 21 focused
  aggregation suites passed (163 tests). This is deterministic test evidence,
  not venue or browser acceptance.
- Health probes: `18784/v1/health` collector, `18780/v1/health` history API,
  `18782/health`, `18894/v1/liquidation-map/health`, `18895/v2/liquidation-map/health`,
  `18920/v1/alerts/health`, `4190/` alerts web, `18911/v1/health` history
  release1, `18910` public markets.
- Immutable frontend releases live under
  `/opt/iqterminal/staging/frontend/releases`; recheck which static server
  actually serves the dev checkout before any browser gate.
- Rollback snapshot:
  `/opt/iqterminal/staging/backups/pre-migration-20261209T132354Z/`.

### Staging quick start

```bash
ssh -t staging 'tmux attach -t iqterminal-dev'
export PATH="$HOME/.nvm/versions/node/v22.23.4/bin:$PATH"   # node + pnpm shim
cd ~/workarea/iqterminal                          # ~/.bashrc starts in /opt/squawkdeck
git status -sb                                    # expect the feature branch
for u in 18784/v1/health 18780/v1/health 18894/v1/liquidation-map/health \
         18895/v2/liquidation-map/health 18920/v1/alerts/health 4190/; do
  printf '%s ' "$u"; curl -s -m5 -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:$u"
done
pnpm install --frozen-lockfile
pnpm typecheck
pnpm exec vitest run tests/candle-aggregation.test.ts tests/aggregation-*.test.ts tests/execution-aggregation-*.test.ts
```

Contract sync (`node ops/sync-aggregation-contract.mjs --check`) must run from a
backend checkout that actually contains the script (the Pi's
`~/workarea/iqterminal-server` on the matching branch), not the staging
deployment repo while it remains on `codex/order-walls-r2-release`.

### Local browser test setup (this x64 checkout)

- `sudo pnpm exec playwright install-deps chromium` installed the Debian
  runtime libraries and fonts; `ldd` on the bundled browser now resolves.
- `/usr/bin/chromium` is symlinked to the Playwright cached Chrome for Testing
  (`~/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome`) so the pinned
  `executablePath` default resolves. Use `CHROMIUM_PATH` instead where a real
  system Chromium exists.
- `?fixture=1` is only honoured when `import.meta.env.DEV` or
  `VITE_DIAGNOSTICS=1`. Build the preview target with
  `VITE_DIAGNOSTICS=1 pnpm build` before `pnpm exec playwright test ...`, or run
  the Vite dev server and set `PLAYWRIGHT_BASE_URL`.
- `tests/browser/open-interest-trev.spec.ts`, `tests/browser/cvd-trev.spec.ts`,
  `tests/browser/net-positioning-trev.spec.ts`, `open-interest-sma.spec.ts`,
  `order-flow-pane.spec.ts`, the Market Conditions TRev case and
  `composition-cvd.spec.ts` pass here when repeated. The shared settings dialog
  confirms with `OK`; the moving-average editor uses `Add SMA` when creating and
  `Apply` when editing (stable accessible name `Add moving average`), and
  revalidates its output on Apply even without field edits.
- Recorder-only Net Positioning browser specs (`net-positioning-display`,
  `net-positioning-viewport`, `net-positioning-combined`) need staging recorder
  data and remain unsatisfied on this host; `net-positioning-axis` passes.
- Remaining host baseline: `tests/browser/cvd.spec.ts` still has two failures
  (global-currency help text, `Invalid candle domain input`) that reproduce on
  parent `3fb1e3e2`; several other composition specs that the dialog fix now
  lets progress further still expose pre-existing availability/timing
  expectations. Treat these as baseline until separately investigated.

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
  Trade Size, Daily VWAP semantics, Market Conditions, Open Interest,
  Multi-Venue CVD and Net Longs & Shorts have event paths; data/source
  acceptance is not implied by having an adapter.
- Open Interest and Multi-Venue CVD sample TRev event candles at their real
  close times; Net Longs & Shorts attributes each observed interval to the event
  candle that owns its real attribution time. All three render on the event
  ordinal axis. OI/CVD `chart-candles-v1` outputs (and script composition from
  them) are explicitly unavailable on event candles because that contract
  requires unique native candle-open times. Validation is recorded in
  [`artifacts/candle-aggregation-r1/open-interest-trev-deterministic-2026-12-09.json`](artifacts/candle-aggregation-r1/open-interest-trev-deterministic-2026-12-09.json),
  [`artifacts/candle-aggregation-r1/cvd-trev-deterministic-2026-12-09.json`](artifacts/candle-aggregation-r1/cvd-trev-deterministic-2026-12-09.json)
  and
  [`artifacts/candle-aggregation-r1/net-positioning-trev-deterministic-2026-12-09.json`](artifacts/candle-aggregation-r1/net-positioning-trev-deterministic-2026-12-09.json).
- The latest frontend increment, `9d06e7a`, adapts Market Conditions to stable
  TRev identity/ordinals, source-gap and incomplete-coverage resets,
  close-time volatility, and the event chart axis. Its validation is explicitly
  a deterministic fixture result in
  [`artifacts/candle-aggregation-r1/market-conditions-trev-fixture-2026-12-09.json`](artifacts/candle-aggregation-r1/market-conditions-trev-fixture-2026-12-09.json).

Progress recorded since the previous handover: `cc74563` serves Daily VWAP from
certified TRev ranges, `99a8229` refreshes the certified VWAP staging receipt,
and the latest increments adapt Open Interest and Multi-Venue CVD to TRev
close-time sampling and Net Longs & Shorts to event attribution, then repair the
stale dialog and browser timing expectations that blocked fixture verification.
Daily VWAP is the only TRev path marked resolved, and only for the active
certified origin. `807a77b` moves the required workflow to feature branches. No
other R1 implementation or acceptance gate is newly satisfied; the remaining
list below is current.

The parent document's compatibility table is the authoritative per-indicator
matrix. The public TRev selector remains gated while remaining adapters and
broader integration are unfinished.

## Work that remains

### Implementation and source capability

- Complete or explicitly retain as unavailable the other TRev indicator paths
  in the compatibility matrix: Liquidations, Liquidation Map, Effort–Result, and
  Order-book Heatmap and Order Walls. Open Interest, Multi-Venue CVD and Net
  Longs & Shorts pane paths are done; OI/CVD event-domain numeric outputs and
  script composition remain unavailable. Preserve saved instances/settings when
  a combination is unavailable. Do not enable timestamp-based indicators on an
  ordinal axis without defining their event/candle membership semantics.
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
- Pi `../iqterminal-server/docs/candle-aggregation-r1.md`: backend ownership,
  bounds, source/cursor behavior, deployment state, and backend-specific
  acceptance limits. On staging, `/opt/iqterminal/staging` is the deployment
  repo; verify the matching backend branch/doc is present before relying on it.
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
- Backend contract files are synchronized from this checkout by the Pi's
  `../iqterminal-server/ops/sync-aggregation-contract.mjs`. Run
  `node ops/sync-aggregation-contract.mjs --check` from that backend checkout
  before committing changes to either side of the shared contract. The staging
  deployment repo `/opt/iqterminal/staging` does not contain the script on its
  current branch, so do not substitute it.

## Safe continuation sequence

1. On staging, recheck the frontend feature-branch tip, the
   `/opt/iqterminal/staging` deployment-repo refs, current container health, and
   which static server actually serves the dev checkout. Preserve all existing
   work; the server branch/ref state above is particularly easy to misread.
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
6. Keep work on the frontend `feature/<name>` branch, commit and push it per the
   supplied instructions. Merge to `dev` only on explicit request, and never
   merge or push `main` without one.
