# G12 — Prepare a reproducible charting release and bounded launch

## Objective, dependencies and release scope

Produce a concrete immutable release candidate, enforce charting resource policy, prove rollback and present an evidence-based launch decision. Address F01 (contract drift), F14 (mixed runtime/recovery), F15 (missing public cost policy). Require G11 acceptance for every enabled feature/source/platform/load tier; G01 supplies the compatible source manifest, G03 admission, G06 live delivery, G09 recovery and G10 capabilities. A narrow anonymous live release may exclude owner history and unqualified sources explicitly. Trading remains gated; billing/paid checkout and new authentication architecture are excluded.

The model reading this goal is responsible for implementing it. Read current AGENTS, work on dedicated feature branches from current `dev` in FE `/home/daz/workarea/iqterminal` and BE `/home/daz/workarea/iqterminal-server`, preserve unrelated work, no development worktrees. This handoff authorizes no deployment, public exposure, production canary, restart, merge or push. Prepare the local candidate, validation and exact operational plan before requesting the final required approval. Existing session authorization takes precedence; do not repeatedly ask for actions already approved. No fixture fallback or trading/order tests.

## Entry points and release/policy contracts

FE `scripts/build-staging-release.mjs` immutable build flow, `createStagingStaticServer`/`matchStagingRoute`/`upstreamHeaders` in `scripts/staging-static-server.mjs`, `scripts/staging-proxy-routes.json`, deploy/rollback scripts (`deploy-staging-release.sh`, `staging-release-remote-deploy.sh`, `rollback-staging-release.sh`, `staging-release-remote-rollback.sh`). BE `GatewayAdmission` in `src/gateway-admission.ts`, route/proxy ownership in `src/history-gateway.ts`, `admitAggregationRequest` in `src/aggregation-admission.ts`, G03 `cost-policy`/demand registry and G05 producer registry. Inspect current operational script effects before proposing execution; do not run a deploy merely to discover what it changes.

Add a validated release-manifest schema and policy adapter, reusing current identity if available. Proposed contracts:

```ts
interface ChartingRelease {
  version:1; frontendSha:string; backendSha:string; sharedContractHash:string;
  images:{service:string;digest:string;sourceSha:string}[];
  routes:{publicPath:string;ownerService:string;capability:string}[];
  protocols:number[]; enabledProducts:string[]; sourceEpochs:Record<string,string>;
  configurationHash:string; storageFormatVersions:number[];
  acceptanceReceipt:string; previousCompatibleRelease:string;
}
interface HistoryPolicyDecision {
  permitted:boolean; reason:string;
  product:string; range:{from:number;to:number};
  limits:{encodedBytes:number;decodedBytes:number;rows:number;workMs:number;concurrent:number};
  allowBuild:boolean; expiresAtMs:number;
}
interface ChartingPrincipal {
  id:string; scope:'anonymous-live'|'owner-history'|'entitled-history';
  // Created only by the trusted server-side resolver, never browser assertions.
}
```

The policy is checked before allocation/materialization and again when an asynchronous job begins or expands range. It cannot be bypassed by reconnecting, changing a query alias or selecting an existing expensive internal route. A later paid-history implementation may supply a trusted entitlement through this boundary; client `paid`/`owner` flags are never authority.

## Exact implementation and release sequence

1. Reconcile current FE/BE source, shared contract hash, image digests, standalone materializers and proxy routes. Preserve unpushed backend work and unrelated deployed configuration. Build from committed reproducible source when authorized; if commits are not authorized, prepare the diff/build evidence but mark immutable release completion pending. No mutable staging file becomes the source of record.
2. Define enabled products and principal policy from G11's successful cells. Anonymous free live may access approved maintained products plus bounded recent bootstrap, with zero arbitrary historical builds. Owner history has explicitly admitted range/bytes/work and async build limits. Paid history remains disabled until separately authorized. Keep SQL, object keys, rebuild/restore controls, internal health and diagnostic traces private.
3. Integrate trusted principal resolution with G03 fairness and byte/product/connection limits. Keep conservative existing global serving/SQL ceilings unless measured evidence separately justifies change. Reject unsupported/expired/capacity/rate-limit requests honestly with bounded retry metadata. Cache keys include source/model/version and authorization scope where response content differs; shared immutable content must not leak a prohibited range through aliases.
4. Build the immutable candidate and full manifest. Verify assets, frontend route selection and every backend owner against it; health alone is insufficient. Include feature flags, storage/contract compatibility and required environment names without secret values. Do not bundle fixture mode, diagnostic private routes or trading activation into the public candidate.
5. Prepare an exact staging operation plan: affected services/routes, image digests, namespace changes, expected downtime, resource caps, verification requests, stop conditions and rollback commands. Complete local/static/policy tests first. With authorization, deploy only that candidate and run bounded immutable browser acceptance plus G11's affected smoke matrix.
6. Prove rollback on staging: select the prior compatible serving release, preserve source cursors and both storage namespaces, verify old-client/new-product compatibility or route isolation, and reconcile genuine current/history results. Rollback must not reinterpret a new storage format as old, roll back accepted input or delete products. Return to the candidate only if the approved procedure includes it.
7. Produce a launch decision with enabled/disabled cells, measured user/chart/platform limits, remaining risks, recovery evidence and operational owner. A production canary/public route change is a separate final approval. Define its exact client count, duration, metric caps and abort path from accepted G11 limits; do not promise 500 users if only 10 passed.
8. If launch is approved, promote exact artifacts without rebuilding, verify asset/backend pins and bounded genuine live behavior, monitor source freshness/admission/lag/resources, and record the observed outcome. Execute rollback only under the approved incident/canary procedure. Without approval, stop with a concrete review-ready candidate and an explicitly pending launch gate.

## Public behavior and operational invariants

Current charting should become useful while historical work remains visibly building/partial. Preserve exact source/model labels, gaps, session-prefix limits and unsupported settings. Render-only settings never create history work. Hidden dependencies retain required producers; close/dispose releases leases. No public request can change retention, initialize a source epoch, erase a cache or run raw SQL. Anonymous custom-preset/geometry/range churn must be refused before expensive work. Slow consumers cannot block collectors or maintained producers.

Health distinguishes process alive, source fresh, product current, partial coverage, build backlog, quarantine and degraded capacity. Monitor queue age, source/producer lag, admission/rejections, bytes/objects, decoded/native residency, SQL amplification, retries, failed publications and unexpected fetches after visual changes. No service-level RPO/RTO or retention promise beyond G09's measured recovery and explicitly accepted policy.

## Validation, migration and definition of done

Unit/policy: forged principal flags, unsupported products, range expansion, integer/byte overflow, arbitrary preset churn, identity aliases, replayed/expired decisions, denied async jobs and retry metadata. Route tests prove internal controls/SQL/object paths are unreachable publicly and public caches cannot reveal denied history. Preserve existing private routes behind their intended boundary rather than deleting operational tools.

Integration: old/new clients and contract versions, source epoch mismatch, cold stampede rejection while live advances, slow subscriber, capacity saturation, restart/restore and rollback namespace selection. Run shared-contract check, focused policy/gateway/static-server/aggregation suites, both typechecks/builds and relevant full regression/browser gates. Record existing failures independently and block affected release claims until resolved or explicitly excluded with evidence.

Browser staging: actual immutable asset revision, declared proxy owner, genuine source freshness, first-current/complete separation, preset/history navigation, source gaps, workspace reload and disabled-feature behavior. Reuse G11 performance receipts only for the identical relevant code/config/platform/source/cache scope; rerun changed paths. Release acceptance requires no unexplained financial mismatch, silent gap, stale overwrite, unbounded resource growth or unqualified public materialization.

Migration is additive and flag-gated: retain old protocols/readers and artifact namespaces through the rollback window. No automatic destructive migration or source deletion. Rollback disables new public capabilities, drains clients and selects the pinned prior release while retaining accepted data; any state incompatibility blocks promotion until a reversible procedure exists.

**Done:** compatible reproducible artifact/route manifest, enforced public cost boundary, complete applicable G11 evidence, approved staging rollback receipt and a feature/source/platform-specific launch decision. If production approval is absent, label the candidate **qualified for review; not launched**. If approved and executed, include observed canary results and exact promoted digests. Documenting a plan, passing health checks or having a visible chart is not production qualification.
