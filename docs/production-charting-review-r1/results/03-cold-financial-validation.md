# G03 follow-up — cold financial validation

**15 December 2026 · Local benchmark and regression checks passed.** The [G03 staging report](03-shared-demand-and-admission.md) still describes the deployed build. The staging materializer reported zero jobs and one eviction during preflight. The original catalogue was unavailable. No staging data was recreated or modified.

| Repository | Baseline | Candidate code on feature/cold-financial-validation |
|---|---|---|
| IQTerminal | f4986303 | c264d6b09367423148d8eef3910baed717a4a678 |
| IQTerminal Server | 4d49c82 | 551f519ac97cac4985ecb106d6cbd718690b98dc |

## Changes

- Server `src/aggregation-certified-store.ts` and `src/aggregation-certified-owner.ts` check financial semantics, segment indexes and execution boundaries against the same decoded bytes. The store still verifies references that staged tasks or standalone readers did not consume. `src/aggregation-segments.ts` reuses the computed SHA-256 for the index check.
- Frontend `src/aggregation/wire-validation.ts` and its synced server copy cache up to 512 canonical Decimal values per response. Field-specific minimums still apply on hits. Geometry stays separate. OHLC grouping reuses the same exact decimal calculation for repeated extremes. Session validation includes cumulative checks, so only thin responses need the separate call.
- Regression checks in server `tests/aggregation-certified-catalogue.test.ts` cover proof reads and propagated financial rejection. Frontend `tests/execution-aggregation-wire.test.ts` checks signed amounts in unsigned fields and noncanonical spellings. No changes to persisted formats, rounding, source authority or wire versions.

## Measurements

Ten pairs on the same host, Node 22.23.4, alternating which build ran first. Each invocation used a fresh process with the same files and normal OS page cache. The deterministic fixture uses 9,900 synthetic executions, one certified origin, 4,448 archived candles in 70 segments and a 64-candle footprint request. Timing starts immediately before opening the owner. It excludes process startup, fixture generation, result hashing, transport and rendering.

| Median duration | G03 server | Candidate | Reduction |
|---|---:|---:|---:|
| Catalogue open | 519.2 ms | 407.4 ms | 21.5% |
| Open through first validated page | 533.4 ms | 418.9 ms | 21.5% |

All 20 state and page hashes matched within the fixture. The catalogue incarnation varies between generated fixtures. Compare the two binaries on a single fixture. These measurements cannot establish the improvement on the earlier two-origin staging workload.

## Reproduction

Run in the server candidate checkout with dependencies installed. The baseline uses an exported source snapshot and the identical benchmark driver.

```bash
set -euo pipefail
lab=$(mktemp -d)
mkdir -p "$lab/base/ops"
git archive 4d49c82 src | tar -x -C "$lab/base"
ln -s "$PWD/node_modules" "$lab/base/node_modules"
cp ops/benchmark-certified-open.ts "$lab/base/ops/"
for source in "$lab/base" "$PWD"; do
  name=before
  if [[ "$source" == "$PWD" ]]; then name=after; fi
  node_modules/.bin/esbuild "$source/ops/benchmark-certified-open.ts" --bundle --platform=node --format=esm --outfile="$lab/$name.mjs"
done
fixture=$(node "$lab/before.mjs" create)
for i in {1..10}; do
  order=(before after)
  if (( i % 2 == 0 )); then order=(after before); fi
  for build in "${order[@]}"; do
    node "$lab/$build.mjs" "$fixture" >>"$lab/$build.jsonl"
  done
done
python3 - "$lab" <<'PY'
import json, pathlib, statistics, sys
digests = set()
for build in ['before','after']:
    rows = [json.loads(line) for line in (pathlib.Path(sys.argv[1])/(build+'.jsonl')).read_text().splitlines()]
    assert len(rows)==10
    digests.update((r['state'],r['page']) for r in rows)
    print(build, [statistics.median(r[k] for r in rows) for k in ('openMs','totalMs')])
assert len(digests)==1
PY
```

## Validation

Both builds and typechecks passed, including a separate server driver typecheck and the shared contract sync check. Frontend Vitest passed 416 tests in 50 aggregation, footprint and VWAP files. Two headless Chromium checks passed using local Vite with diagnostics and sharing enabled (execution aggregation worker and shared demand). The focused G03 server selection passed 256 tests with both sharing and private owner enabled, and 255 with one flag-specific skip at defaults. The existing frontend bundle-size warning remains. No public or private rollout was performed.

A second run using the reproduction instructions on a freshly generated fixture also passed hash equality. Median open through the first page fell from 537.9 ms to 422.1 ms.
