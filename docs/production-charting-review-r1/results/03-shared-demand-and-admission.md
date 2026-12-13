# G03 shared demand and admission

**Open, 13 December 2026.** [Goal](../goals/03-shared-demand-and-admission.md) · [G02 evidence](02-trace-and-budget-ledger.md). Local feature builds and deterministic checks passed. The user authorized promotion, private staging deployment and bounded profiling. G03 is deployed. Acceptance stopped after one client because a background producer failed. See the [deployed manifest](g03-deployed-release-manifest.json).

## Private staging deployment and first acceptance run

On 13 December 2026 both dev and main were fast-forwarded and verified on origin at frontend `fe591944565740a686e9f5335ddddcfa751653d6` (includes the initial report) and server `e37bc1a88d5cdc1e1967486c48b979b40d099d38`. The release used the clean main build, immutable bundle checks and existing staging deployment script. Offline syntax and hash checks caught an unreadable bundle permission before activation. Both image builds were corrected to install their Node entry point mode 0644 and checked under their runtime user.

- Private tailnet HTTPS 8443 now serves the G03 release on loopback 4185. The previous web release is retained on 4181. The gateway and both materializers use the new bundles with shared demand enabled. The isolated materializers use private owner policy. Existing storage mounts and resource limits were retained. No SQL proxy or collector restart occurred. Their image IDs, container IDs and start times match preflight. Existing map selection remains unchanged.
- The one-client run used the web proxy and a v6 candles-only historical page from an existing perpetual 15/11-tick certified origin. The test selected its first committed segment and the next segment's first execution as the exclusive boundary. The source covered that segment, there were no reported gaps, and all inventoried object sizes matched. The response returned HTTP 200, revision 43, 32 ready candles and 27,500 bytes in 1,922.6 ms. The frontend range decoder accepted the response. One operation was submitted and completed. Active, queued and reserved bytes returned to zero. This single observation cannot establish sharing or a latency distribution.
- The next guard sample found a failed canonical producer. Its persisted unread position was 1796559576464 ms and the observed source retention floor was 1796572525413 ms. This violates the existing continuity check in AggregationJobs.tick. The source no longer covers that earlier unread interval. The certified page remained available. The retained product advanced from one certified origin to two through ordinary background refresh. The selected segment remained referenced, with zero evictions, zero range failures and zero history failures. No new preset, manual repair, data purge, replay reset or validation override was attempted.
- **Stopped before ten clients.** Both collectors remained live. The guard used 5 s collector lag, queue above 1,000, 50 GiB free disk, 320 MiB materializer RSS, or a pause, error or failed job as stop conditions. After idle drain, trace collection was disabled on all three roles using the same G03 images. The final clean process counters reflect restart and do not establish recovery of the expired prefix. The pre-restart failure is preserved in the manifest. HTTPS release and health probes passed. Rollback containers and the prior web slot remain available.

Before resuming, establish an eligible retained replay cursor or isolate historical-only reads from expired canonical work while preserving source validation. Repeat one client under the guards before ten. Staging cancellation, cross-client sharing, sustained fairness, byte plateaus and end-to-end live latency remain unaccepted.

## Source and release candidates

Both dev and main were fast-forwarded and verified on origin before creating feature/g03-shared-demand in each development checkout. The two candidate commits below are separate from the merged G02 tips.

| Repository | dev and main | Local candidate pushed to feature branch |
|---|---|---|
| IQTerminal | afe85c693f32e15b3fe8112bf72cae2ea5e9c36e | 264dc5f29a753a5f3fc9098000eec587ae33d5c2 |
| IQTerminal Server | d94284873b2ea8e4c142b91b8258fe43e1db6288 | e37bc1a88d5cdc1e1967486c48b979b40d099d38 |

Use Node 22.23.4. The two copies of `src/history/demand-owner.ts` matched byte for byte with SHA-256 `5e0e010892ab1e85a2ceffc569285dbe75450dd46fff377dfe0094afdcd6d91f`. Compare again before release. The table describes the pre-promotion source pair. The deployed manifest above pins the running images and flags.

## Implementation and changed files

- Both copies of `src/history/demand-owner.ts` define the demand, lease, decision and snapshot contracts. The owner joins matching in-flight work, releases individual leases, rejects superseded completions and retains active reservations through transport drain. Historical rotation uses four visible, two prefetch and one build turn per cycle with least recently served principal then product within each class. Live work has reserved capacity. Existing family envelopes and financial validators remain authoritative.
- FE `src/history/budget.ts`, `src/feed/{history-scheduler,client,execution-aggregation-service,cvd-history-owner,prepared-history}.ts` route worker reads through a shared owner when selected. The budget admits three operations with up to two historical, 64 queued, 32 products and 256 leases including live headroom. The scheduler accounts for 8 MiB encoded and 32 MiB decoded per generic request. These are reservations. The G02 byte ledger and family body limits remain necessary for measuring actual memory. Opaque keys use a neutral window and retain the complete transport key. Generation tokens, worker disposal, execution revisions and source-specific CVD state remain in their adapters.
- FE `src/feed/{liquidation-map-router,liquidation-map-service}.ts` and `src/liquidation-map/{tile-client,tile-cache}.ts` separate OI and incumbent models, bound legacy page reads and retain newest-first selection. Prepared batches reserve members by source, geometry and revision. Numerical tile identities include dataset, content hash and source head. Each surviving consumer admits its own validated result. Each numerical cache retains its 32 MiB cap with a combined 64 MiB ceiling.
- BE `src/history/{cost-policy,demand-registry}.ts`, `src/{aggregation-admission,aggregation-jobs,footprint-materializer}.ts` parse before joining and classify producer cost inside serialized ownership after checking reusable jobs. Anonymous aggregation access requires an approved existing product and recent bootstrap within one hour. No anonymous historical build is permitted. Native defaults remain maintained. A private owner has two visible slots and one new build permit per materializer. The deployment resolver never reads browser identity headers. This policy assumes a single trusted owner per isolated process. Do not select private owner mode on a shared public endpoint.
- BE `src/{gateway-admission,history-gateway,query-admission,sql-admission}.ts` retain the current-data reserves and expose rejection details. SQL remains at two slots with one historical. `src/storage/oi-history-runtime.ts` shares equivalent reads on a selected checkpoint while keeping initialization, refresh and mutable minute tokens exclusive. The aggregation producer retains its existing 15-second idle grace and persisted checkpoint. Configured maintained products remain eligible. HTTP abort never establishes a remote database outcome.
- FE tests changed in `tests/{demand-owner,liquidation-map-service}.test.ts` and `tests/browser/{shared-demand,liquidation-map}.spec.ts`. The cancellation test now checks the original grid and explicit abort in shared mode. The browser test checks the existing empty-data message after the loading state. BE `tests/demand-registry.test.ts` exercises real job admission in a temporary directory and two independent HTTP clients against a loopback test server.

## Local validation

Run from the respective checkout in Bash. FE typecheck and diagnostic build passed with the existing large-chunk warning. Both Vitest selections passed 269 tests each. One opt-in live staging map test was skipped in each. BE typecheck, build and 254 focused tests passed. The flag-on subset passed 27 tests. Counts overlap.

```bash
# FE
pnpm typecheck
VITE_SHARED_DEMAND=1 VITE_DIAGNOSTICS=1 pnpm build
for flag in 0 1; do
  VITE_SHARED_DEMAND=$flag pnpm exec vitest run tests/{demand-owner,history-scheduler,history-budget-trace,history-trace,history-json,prepared-footprint*,native-candle-history*,heatmap*,liquidation-map*,cvd-history*,execution-aggregation*,prepared-history*,feed-client*}.test.ts --maxWorkers=2
done

# BE
npm run typecheck
npm run build
NODE_ENV=test node_modules/.bin/tsx --test --test-concurrency=2 tests/{footprint-jobs,footprint-current-recovery,footprint-materializer-recovery,demand-registry,aggregation*,gateway-admission,native-gateway-admission,query-admission,sql-admission,sql-proxy*,storage-oi-history-runtime,storage-recorded-minute-lease,recorded-minute-leases-http}.test.ts
IQ_SHARED_DEMAND=1 NODE_ENV=test node_modules/.bin/tsx --test tests/{demand-registry,storage-oi-history-runtime,sql-admission,gateway-admission}.test.ts
```

Local headless Chromium used the verified feature checkout with Vite on loopback, diagnostic fixtures, VITE_SHARED_DEMAND=1 in Vite and Playwright, and PLAYWRIGHT_BASE_URL pointing to that server. 21 checks passed across shared-demand, composition-cvd, composition-market-switch, execution-aggregation-worker, liquidation-map and workspaces. Three additional intercepted liquidation-map tests passed with VITE_DATA_MODE=staging on local Vite. These require the legacy map transport selection. The execution worker fixture requires a Vite source server. Neither set constitutes staging load evidence.

The browser harness used two panel identities with the actual tile client and a synthetic gzip batch. One consumer cancelled, one batch was fetched, a live operation finished during two blocked reads and resident navigation caused no second fetch. The two-client loopback admission test used a gated test producer. The final run took 43 ms with one invocation in shared mode and 17 ms with two invocations in incumbent mode. These single observations include test synchronization and provide no latency comparison or end-to-end target claim. SQL proxy drain, archive exclusivity, aggregation replay, prepared history validation, CVD and composition suites passed.

## Acceptance procedure and rollback

1. Private staging approval was granted. Verify deployed pins, collector health, source coverage, disk and memory headroom before changing services. Capture the incumbent manifest and G02 counters. Enable VITE_SHARED_DEMAND=1 in the candidate build and IQ_SHARED_DEMAND=1 in participating backend services. Select IQ_PRIVATE_DEMAND_OWNER=1 only on isolated private materializers. IQ_MAINTAINED_PRODUCTS is a comma-separated allowlist of reviewed product hashes.
2. Start with one client. Verify financial rows, cuts, coverage and current delivery against incumbent evidence. Check rapid market, timeframe, model and workspace switches and hidden producers against real data. Only then run ten clients. Stop on collector lag, resource guard breach, stale publication, incorrect output or retry amplification. Record queue age by class, cancellations, rejections, actual byte plateaus, shared reads and decodes per revision, cold and resident latency distributions and disjoint product progress. No higher tier.
3. Prove behavior across both market processes and the gateway. Sharing is process-local. Independent materializers do not share an owner counter. The serial financial producer still owns each mutation. End-to-end live latency under a slow remote read and sustained fairness remain unmeasured. Staging performance acceptance remains outstanding.
4. Roll back by restoring the prior frontend build and backend flags after draining compatible leases. Preserve committed products, source epochs and historical data. No cleanup or source reset is required.
