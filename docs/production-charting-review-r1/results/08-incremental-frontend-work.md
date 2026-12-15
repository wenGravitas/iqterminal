# G08 — Incremental chart work, partial qualification

The frontend can progress alongside G05. Commit 04d6c549 introduced tail updates for native Daily VWAP, reversible wick touches and explicit invalidation for managed fixed profiles. Retention changes and unsupported repairs can recompute. Event VWAP retains its separate UTC summaries. The browser test sets the displayed percentage and checks its persisted fractional value.

The follow-up on feature/g08-cvd reuses the closed event CVD prefix only on identified source deltas with stable axes, end times and settings. The binary search includes repeated equal ends and revisits developing candles. Host changes, snapshots and uncertain ranges fall back to full work. Managed profiles and map renderers share a 128 MiB cache allowance. Charges estimate 256 bytes plus 64 per profile row and reserve 16 MiB per map renderer. Refusal skips caching. These estimates exclude transient allocations, workers, browser-native paths and GPU memory.

## Local checks

With VITE_INCREMENTAL_CHARTS=1 and VITE_SHARED_DEMAND=1 and again with defaults, 89 focused Vitest files yielded 725 passes and one opt-in skip per run. Typecheck and Vite build passed with a chunk-size warning. Chromium passed 14 fixture checks covering formation, aggregation worker, both VWAP paths, profile, CVD, shared demand and maps. Three intercepted map checks initially failed because the worker requires staging data mode. All three passed on local Vite with VITE_DATA_MODE=staging and VITE_LIQUIDATION_HEATMAP_TILES=0. No production source was substituted.

## Open gates

The ledger covers two retained caches only. Large profile misses are synchronous. Structural and host-close changes can still rebuild. Broader revision propagation, allocation, foreground 1/4/8-panel navigation, request counts and presented-frame percentiles remain unqualified. Pi measurements are optional per user direction. Disable VITE_INCREMENTAL_CHARTS at build time for legacy calculation paths.

## Private deployment on 15 December 2026

[Release receipt](g08-private-release.json) records frontend 3a615e17 and backend fb2f8cec. The prior 04d6c549 web slot remains the rollback target. The immutable web bundle passed checksum checks before and after installation. HTTPS release, collector and general health probes passed. The general history health route goes to the current service (8a13e9da). The aggregation gateway on 18780 independently reported fb2f8cec. Its aggregation capabilities matched the new web slot byte for byte. Gateway and materializer identities, mounts and flags matched the G04 manifest. Both collectors and SQL admission kept their container identities and start times. No persistent producer was enabled.
