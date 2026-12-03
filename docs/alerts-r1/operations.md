# Operating the isolated Alerts R1 candidate

The normal integrated production staging builder remains unchanged: it still requires aligned, pushed frontend dev/main and backend main. Alerts qualification uses the separate `scripts/build-alerts-candidate.mjs` and does not promote main or replace an existing frontend. Frontend work is on shared `dev`; the companion candidate is on `feature/alerts-r1`.

## Local deterministic qualification

From the companion checkout, run `pnpm build:alerts`, `pnpm test:alerts`, `pnpm typecheck`, and `pnpm bench:alerts`. The benchmark writes `artifacts/alerts-r1/benchmark.json`. It uses synthetic alerts and executions, a real WAL/FULL SQLite store, and the running host CPU. Batch-entry-to-durable-subscriber latency excludes the network and browser; setup time is excluded. It does not claim chart FPS or certify another host.

The browser suite requires explicit development selection and isolated ports:

1. Companion: `ALERTS_BROWSER_PORT=18922 pnpm exec tsx tests/fixtures/alerts-browser.ts`.
2. Frontend, shared dev checkout: `VITE_ALERTS_API_URL=http://127.0.0.1:18922 VITE_DIAGNOSTICS=1 VITE_DATA_MODE=staging pnpm exec vite --mode staging --host 127.0.0.1 --port 4198 --strictPort`.
3. Frontend: `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4198 pnpm test:alerts:browser`.

The fixture suite uses `/?fixture=1&fixtureTime=now&alertsFixture=1`. Its separate control server on 18923 only exists in the explicitly started test fixture. Production bundles disable diagnostic fixture selection. Fixture data is never a connectivity fallback. Close only the fixture and Vite processes started for these checks; retain incumbent clients and tunnels.

## Candidate packaging

First complete validation, commit, and push both source revisions. Both worktrees must be clean. Package with:

```
node scripts/build-alerts-candidate.mjs --backend-sha <pushed-companion-feature-SHA>
```

This verifies frontend `origin/dev` and companion `github/feature/alerts-r1` remotely, builds with diagnostics off, records both exact SHAs, precompresses assets and checksums the immutable bundle. It writes below `~/.local/share/iqterminal-alerts-r1/releases/`. It does not relax or invoke the integrated production promotion guard.

## Isolated staging slots

Before deployment inspect Docker services, current collector health, free disk, listening ports and the scoped Tailscale Serve configuration. The intended candidate slots are:

| Resource | Isolated candidate |
| --- | --- |
| Evaluator | `iqterminal-alerts-r1`, loopback 18920 |
| State | Private new `alerts-r1` directory owned by UID 1000, mode 0700 |
| Frontend | `iqterminal-alerts-r1-web`, loopback 4190 |
| Private HTTPS | Tailnet Serve 8446, targeting loopback 4190 |
| Sources | Existing Binance execution collectors 18784 / 18785; no collector changes |

Refuse occupied slots or unowned state. Upload only committed files using `git archive`, or the checksummed immutable frontend bundle. Do not upload local environment files or credentials. Use a separate deployment directory; retain existing 8443/8444 services, the R2 candidate and all existing data services. The backend `Dockerfile.alerts` / `compose.alerts-r1.yaml` provide non-root, read-only, bounded deployment settings. Create the bind-mounted state directory before starting the container. Never share this SQLite directory with a second evaluator.

The frontend static server must receive the new route manifest and `IQ_UPSTREAM_ALERTS=http://127.0.0.1:18920`. Its other upstreams retain the incumbent server preset. SSE uses no shared history/current pool and a 45-second inactivity timeout, with 15-second service heartbeats. The same-origin private proxy checks the incoming browser origin before rewriting the loopback upstream origin. Keep the alert service off public listeners.

After health passes, verify the immutable release metadata and proxied alert session/stream through the HTTPS candidate. A healthy HTTP process alone does not prove monitoring. Create clearly named disposable probes on both supported products, disconnect browser clients, wait for actual authoritative executions, verify durable event identities/history, restart only the candidate authority and verify persisted definitions/events and absence of duplicate occurrences. Delete probe definitions afterward; their history remains in this isolated candidate state.

## Rollback and incident handling

Rollback affects only the owned candidate:

```
sudo tailscale serve --https=8446 off
docker stop iqterminal-alerts-r1-web iqterminal-alerts-r1
```

Inspect the recorded candidate names and Serve target before running those commands. Leave the private state and immutable source/bundle/image revisions intact for investigation or restart. This rollback does not change existing production/staging ports. To resume, start the same owned containers with the same state and verified source endpoints. Do not run another evaluator against that state.

For storage errors, disk exhaustion, source resets or stale feeds, inspect private health, bounded container logs and durable history. Do not edit runtime rows, remove the lock, invent missing samples, or silently rebaseline by deleting the database. Source gaps and recovered events are user-visible. If the state becomes unavailable, monitoring must remain visibly suspended until durable reconciliation succeeds.

Desktop delivery needs an open browser tab/client and explicit permission; sound needs browser audio activation. The durable journal is the recovery record when notification presentation is unavailable. A live integration receipt is separate from deterministic fixture tests, browser tests and synthetic benchmark results.
