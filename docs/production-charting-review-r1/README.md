# Jacktar / IQTerminal production charting review R1

This is an independent source and architecture review for a charting-only launch: anonymous free live charts first, owner history next, paid history later. Trading remains gated. It is a design and implementation handoff, not a release approval or a benchmark result.

## Reviewed state

| Scope | Pinned revision / observation |
|---|---|
| Frontend shared `dev` | `4e8974ebe5238ad190df8d408f4889beb9d8f6bb`, matching `origin/dev` after the user-authorized pull |
| Backend local shared `dev` | `03364cf5695e422c537bd876dbf4a05627d9cf96` |
| Backend GitHub `dev` | `8056d9972ba38de111ebcb50d7dbf0e2280c84cf`; local is one commit ahead, preserving the unpushed retained-candle VWAP hydration change |
| Staging deployment checkout | `/opt/iqterminal/staging`, `491e7f24025ef56e4f909b593d3e9ec06321a7be`, dirty deployment configuration; not equivalent to either reviewed branch |
| Staging aggregation workers | Both report `25ed532f0401a7f5c889e71e95decb246122563f`; history API is `144971d2567a49ca6aa04d6f5d3eedf29438da80` |
| Observed immutable web container | Port 4181 image names frontend `b626a48eb98493aa07094a3da8dd74d1a5744e75`; other releases coexist. No browser was opened to determine which release a user currently selects. |

Initial investigation used frontend `7ba1cdf`; all material changed paths were revisited after the authorized pull. Source references marked **FE** are relative to `/home/daz/workarea/iqterminal` at the final pinned frontend revision; **BE** refers to `/home/daz/workarea/iqterminal-server` at the local backend revision above. A line range describes that pinned source, even if subsequent implementation moves it. Historical receipts are explicitly dated and are not new measurements.

Only this report directory was created by the review. No application source, data, cache, service, deployment, dependency, or configuration was changed. The parent performed the user-authorized checkout/pull operation. There were no materializing chart requests, benchmark runs, restarts, commits or pushes. The current source and runtime are not identical: that is a substantive finding, not a footnote.

## Read in this order

1. [00 Executive summary](00-executive-summary.md): decision and main reasons.
2. [01 Current architecture](01-current-architecture.md): actual ownership, data paths and runtime topology.
3. [02 Findings and bottlenecks](02-findings-and-bottlenecks.md): actionable findings, evidence and confidence.
4. [03 TRev implementation review](03-trev-implementation-review.md): semantics, v4/v5/v6, reuse and incident reconstruction.
5. [04 History and storage review](04-history-and-storage-review.md): all historical families, retention, amplification and sizing.
6. [05 Target architecture](05-target-architecture.md): selected design, alternatives and exact contracts.
7. [06 Performance and acceptance](06-performance-and-acceptance.md): proposed budgets, measurement procedure and matrix.
8. [07 Implementation roadmap](07-implementation-roadmap.md): dependency order, gates and goal index.
9. [08 Production readiness](08-production-readiness.md): staged launch decision and remaining evidence.

[Runtime evidence](evidence/runtime-snapshot.json) contains the sanitized bounded read-only observation, including storage metadata. It deliberately excludes credentials, raw configuration and unrelated application details.

## Implementation order

Start with [G01: align contracts and establish the baseline](goals/01-align-contracts-and-baseline.md). Do not start a renderer replacement or raise concurrency limits first.

```mermaid
flowchart LR
  G01[01 Contracts and baseline] --> G02[02 Trace and budget ledger]
  G02 --> G03[03 Shared demand and admission]
  G02 --> G04[04 Formation and projection split]
  G03 --> G05
  G04 --> G05[05 Durable segments and preset producers]
  G03 --> G06[06 Live stream and handoff]
  G05 --> G06
  G03 --> G07[07 Common history adapters]
  G05 --> G07
  G02 --> G08[08 Incremental frontend work]
  G07 --> G09[09 Storage lifecycle and recovery]
  G05 --> G09
  G04 --> G10
  G06 --> G10[10 Venue and event capability gates]
  G07 --> G10
  G06 --> G11
  G07 --> G11
  G08 --> G11[11 Platform and load acceptance]
  G09 --> G11
  G10 --> G11
  G11 --> G12[12 Charting launch qualification]
```

G03 and G04 may proceed in parallel after their shared contracts are fixed. G08 is independent after G02. G07 and G06 can use separate adapters after G05; coordinate shared protocol edits. The model reading each goal is responsible for implementing it. Every goal is self-contained and includes its scope, source anchors, fixed decisions, invariants, validation, rollback and definition of done.

The [per-goal staging and operational approval matrix](07-implementation-roadmap.md#sequence-dependencies-and-gates) is authoritative for dependencies, safe parallel work and the specific later deployment/materialization/load/recovery gates. Each goal repeats its own required boundary. A local implementation result can be review-ready while an unapproved or unmeasured staging gate remains open.

Local source work requires a new dedicated feature branch under the current AGENTS instructions; this review does not authorize implementation. Staging deployment, producer enablement, retention changes, fault injection, cache eviction, restart tests, public exposure and production promotion are explicit gates in the goals. Read-only checks and deterministic tests do not imply approval for those operations. Merges to `dev` or `main` and pushes follow the user's then-current authorization.

## Evidence language

- **Confirmed source behavior:** directly visible in the pinned code, including limits and coupling. It is not automatically a measured bottleneck.
- **Observed runtime:** a bounded metadata/health observation during this review. Health does not establish chart correctness.
- **Historical measured receipt:** an existing run with its own revisions, cache state, hardware and timer boundaries.
- **Estimate / proposed budget:** arithmetic or a target; never an achieved result.
- **Unknown:** a consequential item without adequate evidence, paired with a precise later check.

The review found no evidence justifying a whole renderer, database or terminal rewrite. It does find reasons to change the ownership and durability of common chart products, isolate live delivery from historical reconstruction, and reconcile the release contracts before a public launch.
