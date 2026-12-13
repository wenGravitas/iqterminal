# G03 shared demand and admission

**Accepted for bounded private staging, 13 December 2026.** [Goal](../goals/03-shared-demand-and-admission.md) · [G02 evidence](02-trace-and-budget-ledger.md) · [Accepted release, queries, samples and counters](g03-accepted-release-manifest.json) · [Original stopped run](g03-deployed-release-manifest.json).

## Accepted release and corrections

The private HTTPS staging release on 8443 uses loopback 4181 and the verified main builds of IQTerminal `58cf20130326bdbfeda4904363cc0ffc3783b2da` and IQTerminal Server `4d49c82df84cf81e88ca26afe9c5dcb5c865878d`. Both code revisions were pushed to dev and main. The intermediate comparison used the same frontend and server `372c14f25a83df4116d1a740fefdf68550dc63d5` on 4180. Deployment and profiling were authorized for private staging only. Pi acceptance was waived.

- Server `src/aggregation-jobs.ts` separates retention timestamps from process-local live demand and explicit prefix misses. A retained read cannot renew the canonical producer, restart an expired replay or clear a producer error. Reopened producers require renewed demand in shared mode. The original source interval remains unavailable. No continuity check was relaxed and no history was reset.
- Server `src/aggregation-certified-owner.ts` reuses the active task verified during open. The final change also retains one verified archived checkpoint per materializer, limited to 2 MiB serialized, keyed by job, incarnation, revision, origin and checkpoint hash. Each hit checks the stored packet again and gives projection a private copy. Segments retain their financial validation. Tests in `tests/aggregation-{jobs,range-jobs,certified-owner}.test.ts` cover renewal, restart, scope and corruption.
- Frontend `scripts/build-staging-release.mjs` records the flag. In `scripts/staging-static-server.mjs` matching v6 historical GETs join before the two-socket pool using the URL and forwarded headers except request and view IDs. Limits are 16 groups, 64 leases and 8 MiB per body. Only the last disconnect cancels upstream. Completed pages are discarded.
- Node 22.23.4 typecheck and build passed in both repositories. The focused frontend run passed 269 with one opt-in skip, plus 13 static server checks via `node --test scripts/staging-static-server.test.mjs`. Browser code was unchanged since the 24 checks below. The full focused server selection below passed 256 with both IQ_SHARED_DEMAND and IQ_PRIVATE_DEMAND_OWNER set to 1, and 255 with one flag-specific skip at defaults. Both shared owner files still match.

## Repeated staging measurements

Each release started with a fresh process, one eligible existing page, then an idle check, ten simultaneous independent HTTP clients for that page, and two mixed bursts of ten. Timings cover loopback web proxy through body receipt. Both comparisons used perpetual BTCUSDT revision 50 with two certified origins. The earlier failed run at revision 43 is excluded from timing comparisons.

| Observation | Before archived checkpoint reuse | Accepted |
|---|---:|---:|
| Cold page, one sample | 3,926.3 ms | 3,102.2 ms |
| Ten simultaneous reads, median | 343.85 ms | 81.5 ms |
| Ten reads, range | 342.1–345.3 ms | 80.3–84.5 ms |
| Mixed historical completions | 376.0–936.6 ms | 28.0–152.9 ms |
| Concurrent current health probes | 4.4 / 3.6 ms | 4.1 / 3.6 ms |

Each ten-client burst had one leader, nine joins and one upstream operation. In each mixed burst nine clients requested two adjacent windows. One disconnected after 12 ms, alternating the cancelled window. Four survivors per window completed. A tenth client checked current collector health after 15 ms. The web tier absorbed the joins and disconnects, so materializer coalescing and cancellation counters remained zero. Both windows progressed. Cross-product and principal rotation are covered by deterministic tests. Only one eligible staging product was exercised. The spot role was health checked.

The production v6 decoder accepted all 27 completed pages per release. The 32-candle hash matched the original stopped run. The adjacent page had 13 candles including the identical edge candle closing at the requested start. Both page hashes matched across releases. The initial comparison was corrected to allow metadata moving from committed file to resident and to include that exact boundary candle. After 16 seconds idle, product inventories matched, including catalogue references. All six upstream submissions completed without failures, retries or rejections. Peak active was two. Queues and byte reservations drained after each burst. The final checkpoint recorded six hits at 1,270,885 encoded bytes. One previously pending job remained dormant with no new replay pages, failures or product evictions.

The largest financial validation span was 2,916 ms. The bounded trace ring evicted 363 records, so the manifest includes aggregate histograms. Cold verification remains the largest measured delay. These small samples establish bounded sharing and cancellation. They do not measure browser paint, sustained multi-product load, a long-run memory plateau or general sub-100 ms performance. No higher tier was run.

Collectors and SQL admission retained their container identities, images and start times. No SQL capacity changes, product deletions or source repairs occurred. Profiling was disabled after drain on all three updated backend roles. The previous backend containers were profiling builds. On rollback restore the matching images with tracing disabled. For full feature rollback select the incumbent flags and matching frontend after drain.

## Original stopped run (superseded)

On 13 December 2026 both dev and main were fast-forwarded and verified on origin at frontend `fe591944565740a686e9f5335ddddcfa751653d6` (includes the initial report) and server `e37bc1a88d5cdc1e1967486c48b979b40d099d38`. The release used the clean main build, immutable bundle checks and existing staging deployment script. Offline syntax and hash checks caught an unreadable bundle permission before activation. Both image builds were corrected to install their Node entry point mode 0644 and checked under their runtime user.

- Private tailnet HTTPS 8443 served the G03 release on loopback 4185. The preceding web release was retained on 4181. The gateway and both materializers use the new bundles with shared demand enabled. The isolated materializers use private owner policy. Existing storage mounts and resource limits were retained. No SQL proxy or collector restart occurred. Their image IDs, container IDs and start times match preflight. Existing map selection remains unchanged.
- The one-client run used the web proxy and a v6 candles-only historical page from an existing perpetual 15/11-tick certified origin. The test selected its first committed segment and the next segment's first execution as the exclusive boundary. The source covered that segment, there were no reported gaps, and all inventoried object sizes matched. The response returned HTTP 200, revision 43, 32 ready candles and 27,500 bytes in 1,922.6 ms. The frontend range decoder accepted the response. One operation was submitted and completed. Active, queued and reserved bytes returned to zero. This single observation cannot establish sharing or a latency distribution.
- The next guard sample found a failed canonical producer. Its persisted unread position was 1796559576464 ms and the observed source retention floor was 1796572525413 ms. This violates the existing continuity check in AggregationJobs.tick. The source no longer covers that earlier unread interval. The certified page remained available. The retained product advanced from one certified origin to two through ordinary background refresh. The selected segment remained referenced, with zero evictions, zero range failures and zero history failures. No new preset, manual repair, data purge, replay reset or validation override was attempted.
- **Stopped before ten clients.** Both collectors remained live. The guard used 5 s collector lag, queue above 1,000, 50 GiB free disk, 320 MiB materializer RSS, or a pause, error or failed job as stop conditions. After idle drain, trace collection was disabled on all three roles using the same G03 images. The final clean process counters reflect restart and do not establish recovery of the expired prefix. The pre-restart failure is preserved in the manifest. HTTPS release and health probes passed. Rollback containers and the prior web slot remain available.

## Source and release candidates

Both dev and main were fast-forwarded and verified on origin before creating feature/g03-shared-demand in each development checkout. The two candidate commits below are separate from the merged G02 tips.

| Repository | dev and main | Local candidate pushed to feature branch |
|---|---|---|
| IQTerminal | afe85c693f32e15b3fe8112bf72cae2ea5e9c36e | 264dc5f29a753a5f3fc9098000eec587ae33d5c2 |
| IQTerminal Server | d94284873b2ea8e4c142b91b8258fe43e1db6288 | e37bc1a88d5cdc1e1967486c48b979b40d099d38 |

Use Node 22.23.4. The two copies of `src/history/demand-owner.ts` matched byte for byte with SHA-256 `5e0e010892ab1e85a2ceffc569285dbe75450dd46fff377dfe0094afdcd6d91f`. Rechecked on the accepted pair. The table describes the pre-promotion source pair. The accepted manifest pins the running images and flags.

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
3. Prove behavior across both market processes and the gateway. Sharing is process-local. Independent materializers do not share an owner counter. The serial financial producer still owns each mutation. End-to-end live latency under a slow remote read and sustained fairness remain unmeasured. For the bounded G03 scope see the measurements above.
4. Roll back by restoring the prior frontend build and backend flags after draining compatible leases. Preserve committed products, source epochs and historical data. No cleanup or source reset is required.
