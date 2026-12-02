# Liquidation Heatmap R2 frontend groundwork

Status: research candidate on `feature/liquidation-heatmap-r2`, **not a release**.
The requested live Estimated OI mode and reference-style interface are not yet
available. Default model selection and ordinary serving routes remain unchanged.

The frontend now distinguishes `estimated-oi-v1:<configuration hash>` inventory
from conservative full-inventory scenarios. OI leverage layers are disjoint and
sum; conservative scenarios continue to average. Filtering 75x is supported
without changing old saved leverage defaults. Heatmap values, current profile
rows and hover totals use the same accounting. Hover shows per-leverage BTC and
USDT at the liquidation threshold, and explicitly labels historical reconstruction.

The [backend research report](https://github.com/wenGravitas/iqterminal-server/blob/feature/liquidation-heatmap-r2/docs/liquidation-heatmap-r2.md)
contains causes, source audits, algorithms, warm-up sensitivity, event diagnostics,
storage measurements and every unmet release gate. In particular, 28 verified
input days do not provide 30 displayed days plus warm-up, and the preliminary
event diagnostic underperforms its uniform baseline. There is no predictive-edge
or production-acceptance claim.

Validation on the Pi: 66 focused frontend/R1 tests, typecheck, production build,
and three targeted browser tests pass. The browser tests are explicit fixtures,
using a separate compiled diagnostic build and owned preview on port 4199. They
verify old lifecycle/hover behaviour and new OI totals/labels; the preview exits
with the test runner. No existing local client is restarted.

```sh
pnpm exec vitest run tests/oi-inventory.test.ts tests/heatmap-*.test.ts tests/liquidation-map.test.ts tests/liquidation-heatmap-service.test.ts --maxWorkers=1
VITE_DIAGNOSTICS=1 pnpm build --outDir /tmp/iq-oi-r2-ui
pnpm exec playwright test --config playwright.oi-model.config.ts --grep 'persists settings|explicit fixture map hover|explicit OI fixture'
```

![Explicit fixture tooltip; not real-history visual acceptance](../artifacts/liquidation-heatmap-r2/fixture-tooltip.png)

Still pending: model selection and service routing, Follow chart isolation,
bounded configuration presets, full settings, stacked profile/cumulative curves
and POC, projected current heatmap, continuous real updates, genuine comparative
screenshots and actual Pi performance qualification. The reference browser
connection was unavailable; local fixture automation is separate evidence.

No development/main merge or production deployment is performed. Rollback is to
continue using incumbent development; no R2 serving route has been activated.
