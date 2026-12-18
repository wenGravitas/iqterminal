# IQTerminal production-built staging release

This runbook deploys a production Vite bundle as an immutable static release. A small Node server serves files and proxies the existing staging market-data services. It does not replace the Vite workflow used for development.

## Personal Release 1

The reviewed frontend `6c2083f1ac47480649fad367da8fee0891b4bb24` and backend
`ecaf3ad484587f353ebe077af695f746fadf9372` were integrated by fast-forward.
Frontend `dev` started at `1cbf77b`; frontend/backend `main` started at
`0b2122b` / `7e09296`. The candidates were respectively 49 / 158 commits ahead
of main, with none behind. No unrelated branch was merged: all local frontend
branches were already ancestors; three backend archive/proof branches remain
unmerged. The older draft raw-OI PR remains untouched; its endpoint is already
present in the integrated implementation. The unrelated local
`artifacts/net-positioning-range-browser-results.json` edit was restored unchanged.

Deployed frontend code: **`9c2086322f367cc89892b35b40bdbffed90a1f7c`**.
Built backend code: **`8a13e9da93b895f8f6dc94cb8cd44d09485d2b73`**.
Later handoff/evidence commits do not change these deployed artifacts.
The private URL is <https://sd-fn-01.tailc14e8b.ts.net:8443/>.
The release is production-minified, precompressed and diagnostics-off, built
with Node **22.22.0**, pnpm **10.18.1**, npm **10.9.4** on the Pi.

Two release blockers were fixed: the backend Docker context omitted required
operational build entry points (the original image build failed at
`ops/storage-wall-sql-lab.ts`), and the production market proxy needed the
collector-free gateway. The corrected x64 Docker image builds every normal
bundle and resolves production `ws` **8.21.3**. No emulator enters production.
The final route preset uses the reviewed history gateway on **18911**, public
markets on **18910**, and the existing prepared walls service on **18892**.
G08b routes only v2 prepared footprint history (single and batch) to the
v3-compatible checkpoint reader on **18780** using the history pool. Current
footprint and legacy v1 requests retain their original routes. Verify both
checkpoint compatibility and unresolved correction evidence before changing
this upstream (`IQ_FOOTPRINT_HISTORY_PORT`).
The Pi development preset is unchanged. New gateways are loopback-only,
read-only containers with no added collectors: public markets has 192 MiB /
0.5 CPU and no state mount; history has 512 MiB / 1 CPU and the incumbent
read-only state mount. Both retain bounded logs, process limits and restart
policies. No new infrastructure was purchased.

The existing Spot collector, perpetual collector and incumbent history API were
then upgraded sequentially to the same backend image after 56 focused recovery
checks. Both collectors recovered advancing durable cursors; their retained execution
gap lists were unchanged, depth was live with its existing explicit outer-region
limitations, and disk admission was not paused. All three Docker
health checks passed with `ws` 8.21.3. The operation retained their exact mounts,
CPU/memory caps and environment selections, changing only the image and source
SHA. Checkpoints were copied after graceful stop, not overwritten. The original
image and per-service rollback overrides remain under
`~/.local/share/iq-personal-release1` on staging. The first upgrade preflight
refused a Spot health request without `market=spot` before any service mutation;
the corrected route was used thereafter. Shared Compose files were not edited.
Materializers, prepared-wall services, ClickHouse, Squawkdeck and other workloads
were not restarted. No automatic rollback was needed.

To retain the backend rollout in a future Compose reconciliation, include the
three retained `spot-collector-image.yaml`, `collector-image.yaml` and
`app-image.yaml` overrides after the incumbent Compose files. Roll back one
service using its corresponding `*-rollback.yaml` with `up -d --no-deps --no-build`
and verify advancing watermarks. Never restore a checkpoint over newer history.

### Release evidence

[Evidence and screenshots](../artifacts/personal-release1/) distinguish genuine
service observations from the earlier [deterministic integration checks](storage/history-integration-candidate.md).

- Frontend focused rerun: **63 pass**; production static-proxy tests: **7 pass**.
- Backend protocol/lifecycle/public-market rerun: **32 pass**; collector
  persistence/reconciliation/journal/depth/checkpoint checks: **56 pass**.
- Backend typecheck, corrected production Docker build on x64, frontend normal
  production release build/typecheck on ARM64: **pass**. The existing large
  frontend chunk advisory remains. The prior candidate's selected-feature
  build and 198 frontend / 61 backend regressions remain the reviewed baseline,
  not newly rerun results.
- Actual Hetzner reads with the new backend image: 720 native minute candles;
  2,879 OI observations exactly equal to retained SQL; cached reads, reopen,
  uncached-error refusal and witness-error refusal/recovery all pass. Faults
  were injected around real transports, not actual provider outages. Initial
  simultaneous view opening correctly refused an existing owner. The isolated
  candidate API was stopped for the check and restored afterward; it remains
  on its separately recorded `87260c5` source. No ownership check was bypassed.
- Existing candidate HTTP reads: full-day native counts 1,440 / 288 / 96 / 24 /
  6; 1,440 recorded CVD and candle bars with three independent raw-minute
  comparisons; 2,879 OI observations. Recorded history still reports partial
  source coverage. This does not confer financial acceptance or retirement.
- Storage Box: the existing generated 1 MiB canary was restored again and its
  length/SHA256 matched. No new backup, prune, forget or source deletion.
- Deployed diagnostics-off UI: 1,000 BTC candles; Binance ETHUSDT perpetual and
  Coinbase ETH-USD spot history followed by visible live updates; keyboard
  selection, favourites, reload and a 390px viewport. BTC Order Walls rendered
  through successful discovery/preparation/projection/source responses and
  remained visible after navigation. No page JavaScript errors were observed.
  The first browser probe used an incorrect accessible-label selector; the
  corrected probe reads OpenAlgo's existing live region. An intermediate
  keyboard probe selected ETH-USDT on Coinbase; the final probe asserts the
  exact ETH-USD header.

Browser evidence is isolated headless Chromium on the Pi with software
rendering, not foreground FPS acceptance. `/proc/self/timens_offsets` was
present with zero offsets. No host clock or proof identity was changed.
Resident-navigation regression evidence proves reduced reconciliation work;
it is not a new frame-rate measurement.

The release-specific commands were:

```sh
# PATH begins with the verified Node 22.22.0 ARM64 bin directory.
pnpm exec vitest run tests/archived-wall-ranges.test.ts tests/native-candle-history.test.ts tests/history-recovery-controls.test.ts --maxWorkers=2 --testTimeout=30000
pnpm test:staging:static-server
pnpm build:staging:production -- --backend-sha 8a13e9da93b895f8f6dc94cb8cd44d09485d2b73
pnpm deploy:staging:release -- <immutable-release-directory>
# Backend, Node 22.22.0:
npm run typecheck
NODE_ENV=test node --import tsx --test --test-concurrency=2 tests/storage-runtime-shutdown.test.ts tests/storage-runtime-lifecycle.test.ts tests/stream.test.ts tests/watch-stream.test.ts tests/public-markets.test.ts
NODE_ENV=test node --import tsx --test --test-concurrency=2 tests/execution-persistence.test.ts tests/execution-reconciliation.test.ts tests/execution-commit-journal.test.ts tests/spot-depth.test.ts tests/depth.test.ts tests/native-checkpoint-channel.test.ts
# x64 staging, isolated build context from the tested commit:
docker build -t iqterminal-personal:release1 .
```

The existing `dist/verify-history-candidate.mjs` performed bounded `cache` and
`http` phases using private reader configuration, fresh `cache-check-release1-drained`
and new verification reports; its source guards and limits were unchanged. The
new cache check ran in the corrected image with one CPU, 512 MiB, read-only root,
64 processes, and a 180-second outer deadline. The retained browser scripts use
an isolated context and public deployed routes; no fixture interception.

### Operating boundaries

History tiles and normal live data are enabled. Optional archive wall ranges,
native archive reads, tiered CVD and archived OI remain default-off in the daily
client. The provisioned one-day archive remains independently usable and was
qualified above; this release does not promise continuous archiving or complete
multi-market historical coverage. Authority prototypes, source retirement,
retention/TTL and disk guards are unchanged. Trading signing remains testnet-only;
no order was submitted by release validation.

Frontend rollback remains `pnpm rollback:staging:release`; it switches to the
retained prior frontend without rebuilding or changing backend state. The
previous route is recorded in `/opt/iqterminal-frontend/previous`. Keep the
loopback gateways running while a retained frontend references them.

## Current staging topology

The staging host is `sd-fn-01`; the Raspberry Pi is the build, browser, and performance-measurement host. Verify these facts before a deployment because hostnames, ports, and images can change.

- Caddy already owns public ports 80 and 443 for other applications. This release does not modify its configuration.
- The IQTerminal frontend is private to the existing Tailscale network. Tailscale Serve maps HTTPS port 8443 to a loopback-only static-server container. Tailnet ACL policy controls which peers can reach it. Funnel and public DNS are not used.
- The frontend container uses host networking but binds `127.0.0.1` only; it has no published Docker port. Tailscale Serve is the HTTPS entry point.
- The runtime base is selected from the running staging history API image only after its image tag is confirmed to identify that exact container image. If the collector uses a different image, both immutable running image IDs must provide the same `node --version`; the static server imports Node built-ins only. Current and historical REST traffic, prepared wall delivery, and WebSocket lanes remain distinct.
- ClickHouse and internal service ports remain private. The staging API and ClickHouse containers are not restarted by a frontend deployment.
- The Pi's existing development setup remains available: Vite on `127.0.0.1:5173`, with the existing SSH tunnels on 18780/18781/18882/18883. Production-on-Pi tests can use this path without stopping the current Vite client.

## Route contract

`scripts/staging-proxy-routes.json` is the shared route manifest for Vite and the production server. Vite retains its configured API target overrides. The production server uses separate keep-alive pools for current, history, and native-history requests, and does not place long history responses in the live WebSocket lane.

| Route | Production staging target | Transport behavior |
|---|---|---|
| `/market-data/v1/stream`, level-watch stream, liquidation stream | Current gateway, watch service, or liquidation stream target | WebSocket upgrade; separate connection, no HTTP request pool |
| `/market-data/v1/health`, depth matrix, effort/result, current order-wall archive, `/v2/history/current`, footprint-current, level watches | Current gateway or watch service | Short current-data pool |
| `/market-data/v2/history/walls/reader` and `/preparation` | Prepared wall gateway | Discovery/control lane |
| `/market-data/v2/history/walls` | Prepared wall gateway | 60-second history lane; response body is streamed through |
| `/market-data/v1/footprints`, liquidations, and generic `/market-data/*` | History gateway | 60-second history pool; `/market-data` prefix is stripped as in the Vite proxy |
| `/market-data/v1/native-candles` | Native-history target | Separate native-history pool |

WebSocket routes preserve the upgrade handshake and stream frames in both directions. REST responses retain upstream status and retry headers. Proxy failures use retryable 502 responses or 504 on inactivity timeout. Requests have an 8 KiB URI limit and 16 MiB body limit. The static server logs route, elapsed time, status, byte count, and completion without logging queries or bodies.

The private frontend proxy checks that any browser `Origin` matches its incoming `Host` before forwarding REST or WebSocket requests. It then supplies the loopback upstream origin required by collectors and level watches. Cross-site and opaque origins receive 403 before reaching a collector; clients without an Origin header retain the backend's existing non-browser policy. Validate received WebSocket frames as well as status 101: the collector can upgrade and subsequently close an unacceptable origin with code 1008.

The manifest intentionally keeps current-book requests and historical walls on different gateways. Do not route wall history through the live pool. The raw open interest handler is included in the integrated backend. Archived OI remains an explicitly selected capability; the open historical draft PR is not evidence of a deployed archive flag.

## Build

Run on the Pi from `/home/daz/workarea/iqterminal`, on the clean shared `dev` checkout after `dev` and `main` point at the same pushed commit:

```sh
pnpm build:staging:production -- --backend-sha <40-hex-backend-main-sha> --diagnostics
pnpm build:staging:production -- --backend-sha <40-hex-backend-main-sha>
```

The first build is for benchmarking. The second is the normal diagnostics-off staging build. Both use Vite production mode and the staging configuration (`VITE_DATA_MODE=staging`, history tiles enabled, newest-first wall history); `VITE_DIAGNOSTICS` is opt-in. `VITE_BUILD_COMMIT` is the frontend commit SHA. The build checks frontend `dev`, frontend `main`, backend local `main`, and backend GitHub `main`, typechecks, minifies/tree-shakes Vite output, precompresses text assets, and records source SHAs, route-manifest hash, asset hashes, flags, toolchain, and build time in `release.json`.

The immutable release directory name is `<frontend-sha>-<backend-sha>` with `-diag` for the benchmark build. It contains the actual production `dist/`, runtime server, route manifest, container recipe, `release.json`, and `bundle.sha256`. Build output defaults to `~/.local/share/iqterminal-staging/releases`; `IQ_RELEASE_OUTPUT` can select another directory. The client bundle contains no service credentials or signing material.

The wall API serializes numeric aggregation settings as numbers (for example `50`) while its canonical profile ID uses the unit suffix (`agg-50usdt`). The frontend normalizes that wire value before validating current and historical profile identity; keep the shared projection source and its generated compatibility hash synchronized with the backend copy. A health response alone does not validate this profile contract.

## Deploy and verify

The deployment script uses the staging account's existing non-interactive sudo access for the root-owned `/opt/iqterminal-frontend` release directory and service switch. It stages each upload in that same filesystem, validates checksums, makes the release read-only, and renames it into place atomically. It refuses to overwrite an existing release with different contents, validates Compose configuration, builds the small static-server image from the already-installed Node runtime, starts a spare loopback port, checks the container and proxied market-data health, then switches Tailscale Serve. The previous known-good release and its image remain available for rollback. Deployment records and logs are stored under `/opt/iqterminal-frontend`.

```sh
pnpm deploy:staging:release -- <absolute-release-directory>
```

Environment overrides are `IQ_STAGING_SSH_HOST`, `IQ_STAGING_DEPLOY_ROOT`, and `IQ_STAGING_HTTPS_PORT`; defaults are `staging`, `/opt/iqterminal-frontend`, and `8443`. Do not change the HTTPS port during an upgrade. The deploy script verifies that the existing Serve target matches the recorded active release before switching it.

After deployment, confirm the printed Tailscale HTTPS URL from the Pi and from an allowed tailnet peer:

```sh
curl -fsS https://<tailnet-host>:8443/__staging/health
curl -fsS https://<tailnet-host>:8443/__staging/release.json
curl -fsS https://<tailnet-host>:8443/market-data/v1/health
curl -fsS https://<tailnet-host>:8443/market-data/v2/history/health
```

The release manifest must identify the expected frontend and backend SHAs, the intended `diagnostics` flag, Vite production mode, and history tiles. Open the same HTTPS URL in Chromium. Confirm the startup screen clears, the worker connects, current prices update, and representative Spot and USD-M perpetual Order Walls load and remain visible during viewport operations. A health response alone is not proof that walls were rendered.

## Services, health, and logs

- Frontend container: `iqterminal-web-<release-prefix>-<port>`; one active and one previous release are recorded in `/opt/iqterminal-frontend/active` and `/opt/iqterminal-frontend/previous`.
- Deployment records: `/opt/iqterminal-frontend/deployments/<release-id>.json`.
- Deployment and proxy logs: `/opt/iqterminal-frontend/logs/` and `docker logs <container>`.
- Local container health: `http://127.0.0.1:<active-port>/__staging/health`.
- Tailnet HTTPS health: `https://<tailnet-host>:8443/__staging/health`.
- Backend health and collector freshness: inspect the current gateway `/v1/health` and prepared wall gateway `/v2/history/health`; verify collector watermarks advance, history materializers are caught up, and ClickHouse remains healthy. Compare `docker stats` before and after a measurement.

The frontend deploy must not restart collectors, materializers, ClickHouse, or API services. A backend rollout is out of scope unless the release requires backend code not already active. Preserve ClickHouse volumes, recorder checkpoints, wall archives, and materialization state.

## Rollback

Rollback switches Tailscale Serve to the retained previous container without rebuilding:

```sh
pnpm rollback:staging:release
```

The previous container is health-checked before the route changes. The script verifies the release manifest over HTTPS and swaps active/previous records only after the check succeeds. A rollback does not revert backend state or database schema. This release does not apply a database migration.

## Repeatable Order Walls benchmark

Use the same Pi, Chromium version, release build, BTCUSDT instrument, market-specific timeframe, pinned history range, viewport, browser cache policy, and sample count for each route. The active references use the same two-hour window for Spot 5m and USD-M 15m; the optional Spot 30-hour stress reference is selected with `IQ_WARM_CASE=walls-30h-spot-5m`. The retired November 3 references lacked a current retained carry-in anchor. Record Pi load, memory, CPU frequency, temperature, throttling flags, container CPU/memory, ClickHouse load, API health counters, and the exact release manifest. Keep Vite development and production artifacts separate.

Run the three paths independently:

1. **A — development on Pi:** existing Vite client at `http://127.0.0.1:5173` over the existing SSH tunnel setup. `pnpm dev:staging` enables history tiles, diagnostics, wall ordering, and stamps the current source SHA so the comparison exercises the same staging data path.
2. **B — production build on Pi:** run the production static server locally with `IQ_TARGET_PRESET=pi`, using the existing SSH tunnels. Use a free loopback port and do not stop Vite. For example, with `release_dir` set to the diagnostics release:

   ```sh
   IQ_STATIC_ROOT="$release_dir/dist" \
   IQ_RELEASE_FILE="$release_dir/release.json" \
   IQ_TARGET_PRESET=pi IQ_BIND_HOST=127.0.0.1 IQ_PORT=4181 \
     node scripts/staging-static-server.mjs
   ```

3. **C — production build from staging:** use the private Tailscale HTTPS URL. This adds the Pi-to-staging path while keeping the production bundle fixed.

For route-level cold and worker-cache reuse, run `scripts/pi-warm-wall-route.mjs` with `IQ_WARM_WALL_ROUTE=1`, `IQ_WARM_LABEL`, the release commit as `IQ_WARM_BUILD`, `IQ_WARM_MARKET=spot` or `perpetual`, and `IQ_WARM_OUTPUT_DIR` outside the checkout. For example:

```sh
IQ_WARM_WALL_ROUTE=1 IQ_WARM_URL=http://127.0.0.1:4181 \
IQ_WARM_LABEL=b-spot IQ_WARM_BUILD=<frontend-sha> IQ_WARM_MARKET=spot \
IQ_WARM_SAMPLES=1 IQ_WARM_OUTPUT_DIR=/tmp/iqterminal-benchmark/b-spot \
  node scripts/pi-warm-wall-route.mjs
```

Repeat with distinct labels for A/B/C and both markets; change `IQ_WARM_URL` to `http://127.0.0.1:5173` for A or the private HTTPS URL for C, and use `IQ_WARM_MARKET=perpetual` for USD-M. Use one observation per fresh label. The optional `IQ_WARM_CASE=walls-30h-spot-5m` selects the deeper Spot history stress. The script records cold useful wall paint, exact completion, complete counts and source coverage, cache admission, reopen timing, network response traces, long tasks, frame intervals, Chromium identity, Pi resources, screenshots, and errors. It checks representative dataset fingerprints, so an incomplete or changed dataset cannot be presented as a cache hit.

Run `scripts/order-walls-bench.mjs` with `--mode=staging --case=candles-order-walls --samples=1 --url=<URL> --artifact-dir=/tmp/iqterminal-benchmark/<route> --output=/tmp/iqterminal-benchmark/<route>/order-walls.json` for the broader pan/zoom/revisit/live-update flow. It also opens a second chart with the same instrument, timeframe, and history selection, measures the complete wall load and cache hits, switches back and forth between tabs, then closes it while checking that the original chart retains its history. The harness keeps its screenshots beside the JSON. Record cold and warm navigations separately. For direct measurement, capture navigation/content, worker start, history discovery and preparation, API headers/body transfer, decode/import, cache lookup, first useful paint, fully validated paint, viewport revisit, chart switching/reopening, and live-update delay. Preserve provisional versus complete-render states.

Compare network transfer timings, server-reported `Server-Timing`, browser request traces, worker/render diagnostics, and total elapsed time separately. Run under comparable Pi/server load and repeat after a quiet-Pi interval when practical. Headless results are useful for repeatable route diagnostics but are not foreground interaction acceptance and do not establish 60 fps. Do not call a release faster unless matched measurements support it. Report missing coverage, request failures, WebSocket drops, changed fingerprints, or uncompleted paint as failures rather than omitting them.

The benchmark build has diagnostics enabled and may add measurement overhead. Deploy the diagnostics-off build for the normal staging session after performance capture, while retaining the diagnostics build as the previous release for rollback.
