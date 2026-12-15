# G04 — Formation and projections

**Private candidate deployed, bounded source comparison passed.** Both feature/g04-formation branches start from the G03 dev tips and include the [financial validation follow-up](03-cold-financial-validation.md). Frontend cf2dcba6 and server de27153. The release also includes the subsequent G05 disabled storage code and the first G08 chart changes.

| Owner | Fields and sufficient inputs |
|---|---|
| Formation identity | Composite venue, market and instrument, epoch, granularity, order and units versions, clock, tick, canonicalized spec, origin kind and anchor. Certified keys bind first execution, direction and price. |
| Formation checkpoint v1 | Local ordinal, direction, current OHLC, bucket, execution endpoints, count, base and quote volumes, delta paths and extrema, cursor, bounded fingerprints and source totals. Certified counters remain local until the existing proof and join path establishes a prefix. |
| Profile | Native-compatible price rows, buy and sell quantities, notionals and counts. Keep exact grouped cells. Coarsen integer multiples through the existing server adapter. Missing finer inputs require replay. |
| Size | Six ordered boundaries and seven exact signed/count groups. Only unions of whole bands are derivable. New cuts require original notionals. |
| UTC and VWAP | Ordered daily parts and endpoint identities, clipped session state, naked levels and continuation. A missing session prefix cannot be inferred from candle totals. |
| Compatibility | Projection checkpoint v1 pins formation key, revision and cursor and embeds a validated v4 payload. Existing v4/v5/v6 transport IDs and financial validators remain authoritative. |

The opt-in server adapter uses IQ_SPLIT_FORMATION=1 on canonical and certified build pages. Disable it for incumbent execution. Pages fail as a unit. The thin kernel skips profile maps, classification and VWAP. A new profile can attach at a closed TRev boundary. Mid-candle attachment and missing VWAP history require replay. The existing jobs still use a single combined projection per legacy request. The multi-view API is exercised locally. It does not yet consolidate separate live producer jobs.

## Evidence

- Shared contract comparison, typechecks and builds passed. Frontend passed 422 focused tests, including all split points on time, canonical TRev and certified TRev, with simultaneous projection inputs. Headless Chromium passed formation, execution worker and shared demand fixtures. These fixtures do not establish foreground or staging latency.
- The focused G03 server selection passed 256 with split formation and shared/private demand enabled, and 255 with one opt-in skip at defaults.
- Server ops/check-formation.ts reads a bounded committed window from standard input. A synthetic 2,000-execution run over the nine TRev presets and one minute interval agreed with the incumbent on membership, closed output and checkpoint, with independent decimal source totals. Summed elapsed times were 888 ms incumbent, 232 ms thin and 890 ms with all projections. One local sample per configuration. No projected production speedup.

## Private shadow and rollout on 15 December 2026

[Verified release and per-spec samples](g04-private-release.json). With explicit authorization the operator harness read one contiguous 2,000-execution window per Binance BTCUSDT market from the private admitted SQL reader, pinned to the existing collector checkpoint. The collector metadata supplied 0.1 perpetual and 0.01 spot ticks. The source checkpoint was read again after each query to verify the retained horizon, watermark and absence of gaps. Subsequent comparisons reused those captures. Fresh-window ordinals and cumulative totals are local to the test and confer no earlier prefix.

All 20 comparisons passed. An independent Python Decimal pass over the same captures agreed on assignment, equality and overshoot, opening and closing times, OHLC, volume, quote volume, base and quote delta and extrema. The TypeScript reference also agreed on projected cells, bands, VWAP and checkpoints. Some slow presets produced no completed candle in the perpetual window. Synthetic tests cover transitions outside the sampled paths.

| Summed elapsed ms over ten configurations | Incumbent | Formation only | Formation with projections |
|---|---:|---:|---:|
| Perpetual | 552 | 300 | 544 |
| Spot | 825 | 302 | 800 |

These are single offline runs with the staging source. They do not measure transport or paint. No claim is made for end-to-end cold reopen time. The flag selects the compatible projected page adapter. Independent cross-job projection sharing, exact mid-candle replay and the complete settings/subscription matrix remain open.

The user authorized merging passing changes into dev and main and deploying privately. The gateway and materializers retained their configuration and mounts. The collectors and SQL proxy retained container IDs, image IDs and start times. Trace collection stayed disabled. HTTPS release and health probes passed. Rollback uses the prior web slot and the paired stopped backend containers recorded in the manifest, after draining reads. Do not mix the trace or aggregation fingerprints of different builds.
