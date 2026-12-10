# History and storage review

## Historical product inventory

“Shared” below distinguishes browser-local sharing from server reuse. A durable table, archive declaration or successful fixture does not prove a currently enabled complete history route. The matrix covers the existing product families rather than treating every indicator as raw-trade replay.

| Family | Authoritative input and existing historical product | On demand, persistence, sharing and failure boundary |
|---|---|---|
| Native time candles | Venue native klines through native adapters/staging routes; optional qualified native-kline archive | Immediately consumable OHLCV. Browser series/cache and short server route cache share compatible requests; REST/reconnect repairs preserve revisions. Venue interval/horizon limits apply. Not interchangeable with recorded-execution candles. |
| Custom time candles | Coarsest aligned native lower interval when possible; exact executions when statistics/seconds require them | Browser `TimeComposer` incrementally updates affected buckets; max 5,000 source bars/projection. Shared within worker, not a durable universal custom-time server product. Missing lower bars remain partial. |
| TRev candles | Ordered canonical Binance BTCUSDT aggregate executions; canonical and certified derived segments | On-demand persisted jobs, bounded tail/segments/catalogues. Server sibling reuse across compatible details; eight jobs/market and one-day idle TTL can evict. Raw-prefix expiry can prevent reconstruction. |
| Native/custom time Footprint | Exact retained executions; canonical prepared footprint rows, current owner and optional archive publication | Prepared rows are consumable; misses materialize by time/row geometry. Closed rows revisioned/fenced; current and history have separate coverage. Existing row grids are reusable only when sufficient. |
| TRev Footprint / per-candle execution VP | Same event-candle execution membership; exact price cells | Currently shares geometry-coupled aggregation jobs. Coarsening exact finer bins is cheap; refinement needs retained input. Canonical/certified candle identity must match the chart. |
| Volume, delta, Footprint Totals / extrema | Candle sums and exact ordered execution path extrema; session/source totals where proven | No new raw query is mathematically required when sufficient summaries exist. Prefix CVD and UTC-day totals cannot be inferred from a suffix. Analysis-only payloads can avoid full price cells. |
| Multi-Venue CVD | Binance/Bybit canonical execution increments plus venue-specific live sources; optional recorded-minute archive | Backend in-memory minute projection periodically reaggregates seven days; browser ledger/projection caches share per source. Resets and inclusion choices are projections. Different venues and gaps preserve provenance; TRev panes use real close-time sampling. |
| Trade Size | Exact observed execution notional and granularity; time/TRev classification products | Backend standalone projection has no own persistent storage, range/boundary-specific cache. Binance retained source supported; Bybit durable route explicitly refused in reviewed code. Live session sources remain separate. New arbitrary bands may require replay, but not new candle formation. |
| Raw / native OI | Source-time or observation-time OI records; seven-day tables plus explicitly qualified archives | Consumable observations, no trade replay. Timeframe-independent raw subscriptions and chart sampling can share. Source-time and observed-time archives have distinct identities; no interpolation across unknown gaps. |
| Net Longs & Shorts estimates | Persisted positioning intervals from OI + method-specific price/flow inputs | Prepared inferred intervals; HTTP hot history capped at four hours/2,000 rows. Chart rebuckets by time/event attribution. Archive dataset declaration alone does not establish longer chart delivery. Model/method/epoch must remain explicit. |
| Actual liquidation markers/histograms | Reported Binance/Bybit liquidation events | Durable deduped events, cursor/head-pinned pages, max seven-day range and 1,000 rows/page. Histograms are projections; no reason to reread events for color changes. Reports are not all exchange liquidation activity. |
| Liquidation map incumbent model | Versioned exposure/risk model over observed inputs and mark history | Independent local model/store, current profile and prepared tiles. It is estimated state, not actual liquidations or book depth. Model/source clock and freshness govern validity. |
| Liquidation heatmap / OI model R2 | Versioned OI inventory model, native marks and delayed OI observations; isolated prepared dataset | Immutable raw/gzip/packed tiers and current overlay, separate router/cache. FE integrated; reviewed local BE `dev` does not contain the full isolated R2 branch. Existing receipt has an explicit approximately two-hour history/live gap. Do not flatten it into complete history. |
| Order-book heatmap | Canonical snapshot/delta epochs; sparse bid/ask integrals, peaks, last values and coverage spans | Continuously prepared standard tiers; bounded uncommon geometry accumulation. Five-minute tiles and manifests in SQL/archive. Time coarsening supported; arbitrary price coarsening of all simultaneous peak semantics is not assumed. Gaps/outer unknowns retained. |
| Order Walls | Canonical depth/wall event authority, prepared canonical parts and selected projections | Source-pinned immutable views, mutable request lookup, reader leases/pins, resumable preparation and bounded retention. Reuse across users via exact view identity. Missing preparation can still require substantial import/replay; visible settings may be projection-only or source-selection changes. |
| TPO / session profiles / naked levels | Independent one-minute candles and session calendar | Browser worker shares minute source and settings-specific models; IndexedDB caches closed minute pages and profiles. Repairs may rebuild affected sessions/naked levels. Not server raw-execution history. Calendar uncertainty and missing minutes are explicit. |
| Fixed-range volume profile drawing | Host candle OHLCV distributed uniformly over intersected price bins | **Candle-volume estimate**, calculated locally, four-profile cache/chart, max 100,000 rows. No durable execution profile. Range changes recalculate; pure pan should reuse but signature construction still scans inputs. |
| Daily VWAP on time candles | Candle-volume weighted selected price source (HLC3/HL2/close) and UTC day | Browser suffix computation with prefix detection; no independent historical endpoint. Partial first day/gaps remain. It must not be relabeled execution VWAP. |
| Daily VWAP on TRev | Exact UTC-clipped candle summaries and session moments, canonical or active certified origin | Canonical local BE can hydrate retained complete prefix; deployed newer certified implementation serves active origin. FE event-VWAP earlier-page demand currently ignored. Missing prior-day support remains partial/unavailable. |
| Market Conditions | Host candle metrics, selected candle count and actual event close times | Local derived model; gap resets and warmup. Render-only changes should not rerequest history. Event adapter exists; deterministic receipt is not source acceptance. |
| Effort–Result | Detector over actual timestamped flow/price windows and persisted/backend observations | Own service/store and event semantics; custom-time UI supported, TRev projection unavailable. Do not substitute host-candle count for detector time windows. |
| Trade bubbles / ticker / depth matrix | Live public executions / normalized book snapshots, bounded worker state | Primarily live/session products, not a promise of durable full history. Thresholds/layout can reuse resident inputs within bounds. Connection/granularity/coverage remain venue-specific. |
| Key/session levels and drawings | Existing TPO opening/session/naked levels, VWAP gaps and user drawings | Derived from their owning source/session or saved coordinates. No standalone merged universal UTC Key Levels dataset was found; HANDOVER explicitly says the separate experiment is unmerged. Preserve that distinction. |

### Source anchors for the matrix

- Native/custom candles: FE `src/feed/native-candle-history.ts`, `native-kline-archive.ts`, `recorded-minute-history.ts`; `aggregation/source-plan.ts:19–30`, `time-composer.ts`; BE `server.ts:262`, `storage/native-klines.ts`, `recorded-minute-history.ts:8–25`.
- Footprints/TRev/totals: BE `history-footprints.ts:13–62,63–142`, `aggregation-jobs.ts:194–240,303–319`; FE `execution-footprints.ts`, `execution-footprint-analysis.ts`, `chart/footprint-totals.ts`; BE `ops/migrations/004-history-tiles.sql:21–28`.
- CVD/Trade Size: BE `cvd-api.ts:15–61`, `trade-size/api.ts:11–24`, `trade-size/projection.ts:16,53–115`; FE `cvd-history-owner.ts:39–95`, `indicators/cvd-data.ts:245–269`.
- OI/positioning/liquidations: BE `ops/migrations/006-net-positioning.sql:4–50`, `storage/datasets.ts:16–33`, `net-positioning-api.ts:4–36`, `liquidations/store.ts:19–51`, `ops/migrations/007-liquidations.sql:1–10`.
- Modeled heatmap: BE `liquidity-map/heatmap-materializer.ts:5–28`, `heatmap-storage.ts:17–20,68–139`; FE `feed/liquidation-map-router.ts:7–30`, `liquidation-map/tile-client.ts:60–76`, `docs/liquidation-heatmap-r2.md:243–286`.
- Book/walls: BE `history-core.ts:1–27,44–98`, `history-materializer.ts:32–49,76–120`, `wall-history-chunks.ts:17–63,78–124`, `wall-preparation-jobs.ts:53–75,105–120`.
- TPO/VP/VWAP/other: FE `feed/tpo-service.ts:35–40,192–236,329–421,514–575`, `chart/fixed-range-volume-profile.ts:10–50`, `indicators/daily-vwap.ts:38–85`, `aggregation/indicator-compatibility.ts:6–24`, `market-sessions.ts`; BE `effort-result/observer.ts`, `effort-result/store.ts`.

## Per-family lifecycle and repeated-work assessment

The grouping below is intentional where products share the same owner/input. “Durable” means implemented persistence, not a newly verified restart acceptance. Payload risks are source-inspected mechanisms; their current byte/latency severity remains unmeasured unless a receipt is named.

| Family | Timeframe / viewport / settings reuse or rebuild | Server / browser restart durability | Does history block live? | Browser payload and viewport-coverage risk |
|---|---|---|---|---|
| Native time candles | New interval uses a native series; viewport pages missing ranges; style reuses data | Venue/qualified archive supplies history; browser persistent/resident caches are distinct | Live stream separate, though worker CPU and history repairs can delay handling | Bounded 1,000-page/5,000 resident patterns; avoid unrelated earlier pages; source horizon explicit |
| Custom time candles | Same aligned lower source can serve several targets; only affected buckets update; new target rebuilds projection | Projection resident, reconstructed from native history after browser restart; no universal durable target product | Native source continues; composition/repair shares worker CPU | Lower-source transfer can exceed visible target bars; incomplete buckets must stay partial |
| TRev candles | View/style reuse existing domain; thresholds change formation; viewport may trigger certified backfill | Server jobs/segments reopen but TTL/caps evict; browser reload reconnects; restart acceptance incomplete | **Yes:** same FE busy read and BE serial owner | Bounded response/tail but empty requested view while replaying old prefix; explicit origin gaps |
| Time Footprint / exact VP / Totals | Interval/row grid can request new prepared product; compatible analysis summaries reuse; style should be local | SQL prepared/archive durable; current state/checkpoints; browser cache separate | Ordinary current owner prioritized, but materializer/SQL contention remains | Full cells excessive for totals-only demand; window/price clipping and coverage essential |
| TRev Footprint / Totals | Coarser compatible row reuse; finer row may replay projection+formation today; display not a formation parameter | Same TRev cache limitations; exact cells must match candle IDs | Same coupled path as TRev | Cell budget may restrict retained bars; never label truncated cells complete |
| CVD / Multi-Venue CVD | Reset/inclusion/timeframe project resident increments; historical range expands source demand; event axes rederive lines | Hot backend projection memory; optional minute archive durable; browser ledgers rebuilt/reused by cache | Separate sources, shared SQL/worker contention; not the TRev formation stream | Repeated full retained increments or per-waiter clones; missing contributors/resets explicit |
| Trade Size | Range and band boundaries alter cache key; style reuses classes; host timeframe projection varies by source | Standalone backend cache memory only; TRev class state persists with job; session sources do not become historical | Distinct service but same source/SQL contention; TRev detail uses polling | New arbitrary bands may rescan; payload capped; source granularity and unavailable venue history explicit |
| OI | Raw subscription timeframe independent; host close-time sampling changes locally; viewport requests source range | Durable observation tables/qualified archive; browser model/cache separate | Live observations separate; archive runtime serializes other families | Sparse points small but source/observation clock mismatch is a coverage risk; no gap interpolation |
| Net Longs & Shorts | Time/event rebucketing; structural event changes re-upsert retained intervals; pure moving forming close avoids rebuild | Prepared SQL intervals durable; longer archive serving not fully established; browser reconstructs | Current observation path separate; shared data resources | Four-hour/2,000-row hot limit must not imply full older range; estimates/quality retained |
| Actual liquidations | Histogram/timeframe/filter projects events; new range pages; colors local | Durable event store/cursor; browser session/cache follows source | Current event replay separate, admission/backpressure shared | 1,000-event page and seven-day request cap; report feed completeness limitations |
| Incumbent liquidation map | Model/settings may change semantic dataset; viewport selects tiles; palette local | Local model/prepared immutable store; browser model-specific cache | Current profile independent of admitted history; CPU/network budgets still shared | LOD/coarser price tier must be disclosed; stale profile does not invalidate retained history |
| OI liquidation heatmap R2 | Separate model route/cache; time/price tier admission; cached navigation and visual changes made zero requests in receipt | Isolated follower/immutable dataset restart receipt exists; local BE dev integration differs | Current profile independently refreshed; historical catch-up gap explicitly retained | Large range acquisition and geometry expensive; 512-tile/cache admission preserves time range by coarsening price, or refuses |
| Book heatmap | Standard tiers reuse; uncommon geometry can materialize; time coarsening supported; presentation local | SQL tiles/manifests and accumulator checkpoint; archive optional | Current/depth collection separate; materializer and SQL contention can lag | Price/time clipping needed; outer unknown/partial rows and source epochs must remain visible |
| Order Walls | Exact view lookup shares; profile/range/source watermark can prepare new view; selected projection/style reuse varies | Immutable canonical/selected parts plus queue/leases; bounded restart receipt, not universal acceptance | Separate serving/preparation, but shared source/storage/SQL can contend | Canonical points can dwarf viewport; selected projections and leased chunks needed; preparation incomplete is not coverage |
| TPO / session / naked levels | Host timeframe independent minute input; session/settings may rebuild affected profiles/naked levels; viewport shares pages | Closed minute/profile IndexedDB cache; no universal server TPO product | Minute feed continues, worker recomputation may contend | Up to long session lookback independent of viewport; newest-first pages and explicit missing/calendar coverage |
| Fixed-range VP drawing | Range/step/value-area or source repair recalculates; pan should reuse but current signature scans inputs | Drawing persists; computed cache memory only | No network dependency; main-thread work can block input/live paint | Up to 100,000 estimated rows; range outside resident candles marked partial |
| Time Daily VWAP | Source/interval changes calculation; patches suffix-replay after full prefix comparison; style local | Recomputed from retained candle source; local chart state only | Main-thread computation can delay paint, no new source subscription needed | Candle approximation and partial day retained; full-array input scan avoidable |
| Event Daily VWAP | Existing UTC summaries reused; active certified origin supported by newer deployment; event viewport history ignored | Canonical hydration or deployed certified segments; active-origin scope remains | Separate detail group still TRev polling/owner coupled | 512-bar/part bounds; partial session cannot become complete by visible prefix truncation |
| Market Conditions / Effort–Result | Host-candle metrics vs timestamp detector remain distinct; style local; only applicable adapters enabled | Conditions recompute from host; Effort–Result has own store/service | Model/main-thread or shared source contention; unsupported TRev detector stays unavailable | Warmup/gaps and detector time window explicit; no blanket full-history promise |
| Bubbles / ticker / depth matrix | Filters/layout reuse bounded live input; source change reconnects | Primarily live/session caches, not durable historical claims | Own worker services may contend but no required historical reconstruction | Bounded queues/snapshot size; dropped/unknown coverage must remain explicit |
| Key/session levels / drawings | Derived-owner session changes recompute; user coordinates persist; pure viewport maps locally | Workspace/drawing persistence; derived level durability inherits TPO/VWAP owner | Main-thread mapping only unless owning source missing | No separate merged universal key-level history; event anchors cannot be mapped by fake timestamps |

## Cache identity, invalidation and repeat work

| Layer | Correct identity / present behavior | Invalidation and remaining duplication |
|---|---|---|
| Source authority | Venue, market, instrument, granularity, epoch, clock, exact sequence/horizon | Gap, source correction, tick/contract change or epoch change invalidates dependent authority. A price match is insufficient. |
| Formation | Present TRev job key mixes spec/tick/epoch with row geometry, classifications and optional session state | Some sibling reuse exists, but projection changes can multiply jobs. Target separates those keys. |
| Immutable derived objects | Hash + source/domain/version; wall view additionally pins source token/watermark | Same immutable bytes share across users; changed source produces new revision. Mutable lookup must not certify stale contents. |
| Browser history | Series/geometry/range/revision keys; per-family IndexedDB and resident caches | Same worker can coalesce exact requests. Separate services, models, tabs and slightly different ranges may duplicate bytes/decoding. Serialized byte budget does not count every decoded clone. |
| Renderer / indicator | Source revision + data range + calculation settings; presentation separate | Current profile signature/VWAP prefix scans still do repeated work. Style changes must neither restart producers nor invalidate financial products. |

Ordinary history failure generally reports unavailable/partial; native live may continue on its separate stream. TRev is an exception because live polling and historical reads share one group and backend owner. Modeled heatmap current profile updates are independent of admitted history and use conditional requests/ACK coalescing; errors retain existing history (`FE feed/liquidation-heatmap-service.ts:16–70`). That is a useful pattern to generalize.

Two users requesting identical durable prepared history can reuse objects and server jobs. That does **not** establish zero repeated request projection, decompression or validation. Two charts with overlapping but unequal ranges do not necessarily coalesce their whole requests. Target common indexed segments should share the overlapping primitive inputs while keeping per-consumer cancellation independent.

## Retention and storage choices

Raw executions are seven-day event-time TTL tables. Raw depth retains whole epochs older than a day; actual span may extend until rotation. Prepared SQL tiles/footprints expire by written time, so source and derivative clocks differ. Long history depends on explicit qualified archive exports and retained manifests, not a configuration default. Retiring source before a verified product/backup exists can make exact future projections impossible.

Current TRev cache is bounded to 8 MiB resident build state, 500 retained bars/18,000 cells, 64 MiB canonical segments and a separate 64 MiB certified catalogue budget per job. Candidate/history work has additional bounds. These are defensive limits, not a storage plan for all presets and users. Fine native-tick profile bins are reusable for admitted integer-multiple row widths, including actual executions finer than the order-entry tick; arbitrary finer bins or shifted grids need more information. Do not precompute every requested row width.

Trade Size arbitrary thresholds cannot be reconstructed exactly from a coarse fixed histogram. The target supports exact unions of retained primitive bands, or an independently budgeted replay of projection input within already known candle boundaries. If the required distribution/raw executions have expired, refuse that refinement explicitly. A histogram approximation must be a differently named product, never an unnoticed replacement.

### Alternatives for historical storage

| Strategy | Strength | Cost / failure mode | Decision |
|---|---|---|---|
| Raw replay per request | Flexible, direct oracle while source retained | CPU/SQL/latency grows with history; repeat work; unavailable after TTL | Keep only bounded audit/rare projection path |
| Continuous every product/geometry | Fast reads | Combinatorial CPU/storage and idle work | Reject universal precompute |
| Scheduled popular products | Predictable demand and warming | Can lag bursts; demand prediction | Use for closed/session summaries and selected backfill |
| On-demand durable products | Reuses expensive first build across users/restarts | First-use latency, orphan jobs, quota policy | Use for owner-approved uncommon products |
| Hybrid common formation + optional projections | Shares path-dependent work, limits multiplication | Requires clean product contracts and producer supervision | **Selected** |
| Multiresolution immutable segments | Viewport reads, compression, index reuse, safe publication | Index/object/manifest overhead; corrections need versions | **Selected** for closed products; preserve family-specific semantics |

NVMe should hold active canonical execution/journal state, recent closed formation segments, indexes and the current working set. Memory holds bounded hot tails, decoded reusable segments and active projections. Object storage holds immutable packed retained products and eligible raw archives; cold backup is recovery media, not a low-latency chart path. Retention/entitlement policies choose the permitted product/range before any archive recall or build. No new provider or database is required by this review.

## Observed storage and honest estimates

### Current metadata snapshot

The [runtime snapshot](evidence/runtime-snapshot.json) records active ClickHouse parts, without scanning market rows. It contains approximately 1.804 GB perpetual executions, 0.779 GB spot executions, 3.074 GB Bybit executions, 3.652 GB combined depth and 0.990 GB book tiles. Physical execution rows total about 126.98 million. Replacing versions, TTL lag and unverified time spans mean these are **physical occupancy**, not accepted canonical counts or measured daily ingestion. Local derived directories, archive objects, backup copies, compression workspace, logs and non-IQ applications are additional storage. Root use was 341.1 GB of 467.6 GB; available space was 102.7 GB.

### Historical daily allocation proxies

These are historical compressed allocation medians from November 17–22 (with shorter/partial windows where stated), reproduced from BE `docs/storage/evidence/capacity-inputs.json` and `docs/storage/daily-allocation.csv`. Values use decimal GB. Multiplication is a planning estimate, not a current forecast or guaranteed retention.

| Dataset / scope | GB/day proxy | 7 days | 30 days | 90 days | Evidence quality |
|---|---:|---:|---:|---:|---|
| Binance perpetual executions | 0.07293 | 0.511 | 2.188 | 6.564 | Six completed UTC-day allocation median; 1.68–3.74m physical rows/day |
| Binance spot executions | 0.04219 | 0.295 | 1.266 | 3.797 | Six days; 0.91–1.81m physical rows/day |
| Bybit executions | 0.18962 | 1.327 | 5.689 | 17.066 | Four days; 2.37–4.34m physical rows/day |
| Perpetual depth | 1.41123 | 9.879 | 42.337 | 127.011 | **Partial-day extrapolation**, about 1.021 retained days |
| Spot depth | 1.57300 | 11.011 | 47.190 | 141.570 | **Partial-day extrapolation**, about 1.010 retained days |
| Book heatmap SQL tiles | 0.13426 | 0.940 | 4.028 | 12.084 | Six-day median, incumbent six prepared grids only |
| Heatmap manifests | 0.000298 | 0.0021 | 0.0089 | 0.0268 | Six-day median |
| Prepared footprints | 0.000347 | 0.0024 | 0.0104 | 0.0313 | Existing materialization only; not every minute/geometry |
| Archived wall events + anchors | 0.05688 | 0.398 | 1.706 | 5.119 | Five/six-day medians; backfills/revisions can inflate allocation |
| Positioning OI | 0.000169 | 0.0012 | 0.0051 | 0.0152 | Six-day table median |
| Positioning intervals | 0.002232 | 0.0156 | 0.0670 | 0.2009 | Six-day table median |
| Actual liquidations | 0.000350 | 0.0024 | 0.0105 | 0.0315 | Three qualified days |

The older three-execution-table model sums to about 0.305 GB/day. Dividing current execution occupancy by the nominal seven-day TTL gives about **0.808 GB/day**, or 5.66/24.25/72.74 GB over 7/30/90 days. That second row is a deliberately weak occupancy/TTL sensitivity estimate, not a measured rate. Its approximately 2.65× difference from the older model demonstrates why fresh representative growth sampling is required before purchasing capacity or changing TTLs.

The November 27 receipt measured 7.409 GB compressed versus 55.301 GB uncompressed active IQ parts (about 7.46× aggregate compression). It does not establish a per-product future export ratio. Its later 50-sample series had two >30-minute gaps, a largest gap of 11.912 hours and only 5.591 hours of uninterrupted qualified cadence; full-day flags were false (`BE docs/storage/observed-growth-20261127.md:9–38,85–114`). Do not call it representative seven-day throughput.

### Derived TRev sizing sensitivity — explicitly assumed

Let `S` be maintained formation streams, `B` closed bars/day/stream, `H` encoded boundary/summary bytes/bar, `C` average price cells/bar and `P` encoded bytes/cell. Before compression, replicas and revisions:

`formation/day = S × B × H`; `fine profiles/day = S × B × C × P`.

Illustrative assumptions only: two markets × nine presets = 18 streams; 10,000 bars/day/stream; 320 bytes boundary/summary; 120 cells/bar at 96 bytes/cell. Formation is 0.0576 GB/day (0.403/1.728/5.184 GB for 7/30/90 days); profiles add 2.074 GB/day (14.52/62.21/186.62 GB). These numbers are **not observed TRev rates** and may vary by orders of magnitude with thresholds, volatility and bin size. They show why maintaining boundaries for all stock presets can be much cheaper than materializing fine profiles for all of them. Measure distributions per preset before enabling profile retention.

### Object and catalogue amplification

The existing storage audit models unpacked minute footprints as two new content objects plus a partition manifest/minute: 1,576,800 objects/year/source/geometry, reaching a flat 100k catalogue limit after about 69.4 days. At a hypothetical 64 kB minimum billable object size, its floor is 100.9 GB/year/source/geometry despite small payloads (`BE docs/storage/capacity.md:72–78`). The billing floor is an assumption, not a verified provider charge.

The indexed catalogue synthetic run published 10k FULL-sync manifests across 100 synthetic sources, with zero backup proofs; 31.94 MB raw manifests occupied 52.34 MB SQLite storage and process RSS sampled 124.68 MB (`catalogue-capacity.md:15–42`). A 32-frame packing model for 100 markets/year approaches 8.597 GB index allocation before proofs/other datasets/recovery (`:63–109`). This supports packing and sharding by bounded source/time domains, not declaring the current index limitless.

## Retention, recovery and cost policy to implement

1. Maintain separate budgets for canonical raw, durable formation, optional projections, hot decoded cache, immutable archive, backup and orphan/recovery reserve. Never let an anonymous projection evict an authoritative common stream.
2. Pack closed products by bounded bytes and time/execution range, with sparse time/ordinal/first-execution indexes. Cap decoded bytes as well as compressed bytes. Reuse schema/model metadata rather than one large repeated manifest per tiny product.
3. Publish content then manifest, atomically advance source cursor only after durable acceptance, and preserve old committed generation until the new one is proven. Batch safe checkpoint updates without weakening recovery.
4. Delete only after reference/lease checks and verified recoverability policy. Source TTL and paid-history retention must not be coupled implicitly. Fine projections may expire sooner than formation; retained bounds remain navigable.
5. Sample complete daily accepted bytes/rows, corrections, compressed objects, object counts, writes and deletions for at least seven representative days, including a volatile period. Report gaps and gross ingestion separately from net occupancy. G09/G11 define this qualification.

Capacity for 90 days of all depth plus every fine profile is not supported by the current evidence or free disk. The chosen hybrid lets the product decide which history is valuable before committing to that storage multiplication.
