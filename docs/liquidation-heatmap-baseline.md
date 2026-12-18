# Liquidation heatmap baseline · 18 December 2026

The user explicitly requires preservation of the existing calculation and display. The root AGENTS.md authorization rule applies across both repositories. This record identifies the implementation. The tagged source governs details beyond this summary.

## Reference versions

Both repositories use annotated tag `liq-heatmap-baseline-2026-12-18`. Each tag points to the source revision in the private staging release, before these instructions were added.

| Repository | Commit |
| --- | --- |
| IQTerminal | `74e3ebc63df50d556e624ed10a4b1ca802b2e6d5` |
| IQTerminal Server | `a64d0d541b6e0dd463d02117acc0cfa4c0b58815` |

The Binance BTCUSDT perpetual derived manifest reports model identity `estimated-oi-v1:42eb0b4bdd58a787ddf7bf685ad75bdb0e1ac1f44bb79210a5ee6e0dae4ad1a3`. The separately deployed private staging OI bundles had these SHA-256 digests at capture.

```text
151186eabe407f5cabbff755dffb8461b444bd0ca0fdc2312f014bc35915b91b  ops/follow-oi-model.mjs
20d2e0a10a7c1ccbac222d0b9dde551907e10254c24a1e4c9d0fab9172295ebd  ops/materialize-oi-model.mjs
49a329073c7123be850d430203ec7b6d2de6bb55545565ff331d6232ee57de80  src/liquidation-heatmap-server.mjs
```

## Protected behaviour

- Server (`src/liquidity-map/`). Preserve source selection, units, timing, missing-data handling, retirement, live reconciliation, model arithmetic and tile aggregation. The estimated OI model uses five-minute OI changes, close-price entry, bar-based direction (65%, 35% or 50% long), leverage layers 5/10/25/50/75/100× weighted 30/25/20/12/8/5%, 0.5% maintenance, minute mark crossings and proportional reductions. Bootstrap and unlocated inventory stay unassigned. Preserve the distinction between reconstructed and receipt-time observations.
- Frontend (`src/liquidation-map/` and chart integration). Preserve presets, saved settings, aggregation, zoom-dependent detail, scale, palette, intensity, cell geometry, timeline, profile, POC, labels and hover behaviour. The estimated OI preset uses 50 native quote units, five minutes, native-quote amounts, heat palette, 0.85 opacity and current inventory projection off. Preserve existing user controls and other modes.
- Research may read existing inputs and calculate independent statistics offline. Keep outputs separate from chart feeds, stored history, live model state and UI. Adding probabilities, thresholds, filters, colours or tooltip content to the map requires explicit approval.

## Verification and future changes

Compare against the tag in each affected repository with `git diff liq-heatmap-baseline-2026-12-18 -- <paths>`. Include shared dependencies. For work that could indirectly affect the map, compare identical inputs, model outputs, time coverage and rendered views at the same settings, viewport and zoom. Check the relevant OI, heatmap and Liquidation Map tests. Ask before proceeding if behaviour would change or cannot be verified.

For an explicitly approved change, record the scope of approval, revisions, checks and differences. Preserve this historical reference and give any successor baseline a new tag.
