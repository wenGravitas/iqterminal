# Dependencies and notices

Trading Foundation's optional local testnet service installs the official Apache-2.0-licensed `elliottech/lighter-python` SDK/native signer at commit `71dc79cd3cd499825f88b01adede2fe8aa183955` (SDK 1.1.9), outside the browser bundle. `scripts/trading/lighter-requirements.lock.txt` pins its Python dependency set. Upstream source and license: https://github.com/elliottech/lighter-python/tree/71dc79cd3cd499825f88b01adede2fe8aa183955. No native signer binary or Python dependency is vendored into the web distribution; the installed distributions retain their notices.

Runtime: `openalgo-charts` 2.6.0 (Apache-2.0), `openalgo-script` 0.8.1 (Apache-2.0), `dockview-core` 8.4.1 (MIT), `@nktkas/hyperliquid` 0.33.3 (MIT), `viem` 2.57.13 (MIT), `@noble/hashes` 2.4.0 (MIT) and `decimal.js` 10.6.0 (MIT). The four new MIT license texts are shipped as `public/licenses/hyperliquid-sdk-MIT.txt`, `public/licenses/viem-MIT.txt`, `public/licenses/noble-hashes-MIT.txt` and `public/licenses/decimal-js-MIT.txt`, and are linked from the app's Licences page. OpenAlgo full licenses and upstream `NOTICE` files remain under `public/licenses/openalgo-charts/` and `public/licenses/openalgo-script/`; the Dockview notice remains `public/licenses/dockview-core-MIT.txt`. The OpenScript adapter patch is in `patches/openalgo-script@0.8.1.patch` and only extends the validated host bar model with four namespaced optional numeric series. Matching Dockview CSS is copied unchanged from the official 8.4.1 npm distribution under the same MIT notice. The runtime has no React or enterprise dependency.

Development: TypeScript 7.0.2 (Apache-2.0), Vite 8.3.4 (MIT), Vitest 5.0.3 (MIT), Playwright/@playwright/test 1.64.0 (Apache-2.0), fake-indexeddb 6.2.7 (Apache-2.0, transaction-faithful IndexedDB test double only), and @types/node 26.6.4 (MIT). Their distributed notices remain in installed packages; pnpm-lock.yaml records exact transitive versions/integrity. The complete inspected tree is artifacts/dependency-tree.txt. The in-app Licences page links all three production dependencies' full licenses and upstream notices.

The in-app Licences page links the runtime license texts and upstream notices. The user's supplied screenshot is a visual reference, retained under docs/reference. Its original marks are not copied into the application.

Ivory palette values are adapted from OpenAlgo Charts' Apache-2.0 market-profile demo `themes.js`; Dark retains the original terminal palette over the installed 2.6.0 defaults. Modified mappings and preference handling are repo-owned in `src/theme.ts`, with a modification comment and `/licenses/theme-palettes-NOTICE.txt` linked from the app. No demo shell or market-profile implementation is copied.

The UTC time-axis tick selection in `src/chart/axis-grid.ts` is adapted from the installed OpenAlgo Charts 2.6.0 renderer, with changes marked in source and `/licenses/axis-grid-NOTICE.txt`. It is used through a repo-owned public primitive; no dependency files are modified.

## liquiditymapperfast Compact Order Book helpers (MIT)

Source: https://github.com/liquiditymapperfast/liquiditymapperfast.github.io
Pinned reference: `6126de1cf249df9ed19a598d19939f39dd4301ba`.
IQ's `src/order-book/pieces.ts` adapts small pure segment partitioning, adaptive
label selection and bounded ranking helpers from `src/app/panes/ladder-pieces.ts`
and `ladder-curves.ts`. `ladder-pane.ts` and `levels-data.ts` inform composition
and cumulative behavior; the reference application is not included. IQ uses
exact decimal membership, Float64 amounts and displayed live liquidity ranking,
not the reference's traded-volume ranking.

Copyright (c) 2026 Karl. MIT license; the full license is distributed in
`public/licenses/liquiditymapperfast-MIT.txt`.

The existing `patches/openalgo-charts@2.6.0.patch` also adds an optional, pure drawing visibility callback to `DrawingControllerOptions` and its normalized runtime options. IQ uses it to supplement native interval checks for independent timeframe groups in rendering and hit testing. The pinned version, upstream license and NOTICE are retained.
