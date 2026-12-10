# Typography R1 — configurable terminal fonts

## User surface

Application menu → **Appearance** → **Typography**. The compact dialog controls:

- Interface font and size (10–18px).
- Market-data font and size (10–18px).
- **Use interface font settings for market data**.
- Per-section reset and **Reset all typography**.
- A live preview with symbol/venue, signed values, decimals, sizes, timestamps,
  mixed case, financial symbols and digits.

Changes apply immediately and are stored in
`localStorage['basis.typography.v1']`. They are independent of the colour theme
and of saved workspace layout. Existing users with no saved typography keep the
system monospace stack and the previous 11px design baseline.

## Bundled fonts

All files are locally hosted WOFF2 subsets under `public/fonts`. No Google
Fonts, CDN, runtime font request or preload is used. Browsers fetch a face only
when selected text actually uses it; the default experience downloads none.

| Setting | Family | Source | Licence | Weights |
| --- | --- | --- | --- | --- |
| Current default | System monospace | OS | — | 400/600 |
| Iosevka | `Iosevka Web` | be5invis/Iosevka v34.9.2 | SIL OFL 1.1 | 400/600 |
| IBM Plex Mono | `Basis Duo Mono Web` | IBM/plex v6.4.0 | SIL OFL 1.1 | 400/600 |
| Terminus | `Basis Term Mono Web` | Terminus 4.46.0 (Debian `fonts-terminus`) | SIL OFL 1.1 | 400 |
| JetBrains Mono | `Basis Code Mono Web` | JetBrainsMono v2.304 | SIL OFL 1.1 | 400/600 |
| IBM VGA / PxPlus | `PxPlus IBM VGA8 Web` | PxPlus IBM VGA8 (int10h.org distribution, GitHub mirror) | CC BY-SA 4.0 | 400 |
| Share Tech Mono | `Basis Tech Mono Web` | google/fonts `ofl/sharetechmono` | SIL OFL 1.1 | 400 |

All bundled files are glyph subsets, which makes them modified versions. Iosevka
and PxPlus do not declare a Reserved Font Name. IBM Plex Mono (RFN `Plex`),
JetBrains Mono (RFN `JetBrains Mono`), Share Tech Mono (RFN `Share`) and Terminus
(RFN `Terminus Font`) are therefore redistributed under renamed internal families
(`Basis Duo Mono Web`, `Basis Code Mono Web`, `Basis Tech Mono Web`,
`Basis Term Mono Web`) and renamed font name tables; the settings labels still
identify the upstream typeface. The PxPlus WOFF2 is a modified glyph subset of
the upstream TTF and remains under CC BY-SA 4.0, with attribution retained. Full
notices are in `public/licenses/*-OFL.txt`,
`public/licenses/pxplus-CC-BY-SA-4.0.txt` and the in-app
`/licenses/` page.

## Architecture

- `src/typography.ts` owns validation, defaults, persistence, font metadata,
  loading and CSS-token application.
- `src/typography.css` declares the local `@font-face` rules.
- `src/typography-settings.ts` is the live editor. It writes one preference
  object and dispatches only typography invalidation.
- `src/chart/canvas-typography.ts` is the renderer seam. OpenAlgo Charts 2.6.0
  exposes `axisFontSize` but no chart font-family option, so the canvas
  `font` assignment is normalised to the selected market family. Monospace
  sizes scale around their 11px design baseline; axis family is replaced while
  its size stays controlled by the theme. Custom drawing families are left
  untouched.
- `withTypography`/`chartTheme` in `theme.ts` add the market-size delta to each
  theme's existing axis size, so Dark/11px and Terminal/Light/10px defaults are
  preserved.
- Canvas primitives consume the seam automatically. Indicator-owned sizes are
  explicit: Trade Size, Footprint Totals and drawing text call
  `setExplicitCanvasFont` and keep their saved sizes/families.
- DOM chrome uses `--font-interface` and `--font-size-interface`; market-data
  containers use `--font-market-data` and the market-size delta.

Typography changes do not touch feeds, workers, studies, history requests,
chart data or view state. They set CSS variables, dispatch
`basis-typography-change`, and invalidate chart rendering. Fonts are awaited
with `document.fonts.load` before the final redraw so canvas measurements do not
use an unloaded fallback.

## Renderer notes and limits

- Axis font family is applied through the documented canvas seam rather than an
  upstream API; a future OpenAlgo Charts release should replace this seam.
- The iOS theme keeps its native sans-serif interface until a bundled font is
  selected; market data still uses the market font.
- Per-indicator font overrides take precedence over the global market size:
  Trade Size, Footprint Totals and drawing text.
- DOM surfaces that do not use the shared semantic containers may retain their
  component font. All canvas chart text uses the selected market family.

## Validation

```bash
pnpm exec vitest run tests/typography.test.ts
pnpm exec playwright test tests/browser/typography.spec.ts
pnpm typecheck
pnpm build
```

The browser suite verifies live application, independent interface/market
settings, font loading only for selected families, axis size and canvas family,
no subscription/history/view changes, theme independence, reload persistence and
Reset All. It writes comparison captures for every bundled font at 1366×768 and
1920×1080 under `artifacts/typography-r1/`.
