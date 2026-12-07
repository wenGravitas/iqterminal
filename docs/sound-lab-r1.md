# Jacktar Sound Lab R1

Public name: **Jacktar**. Internal module prefix: `src/audio`, `src/sound-lab`.

Branch: `dev`. The repository `AGENTS.md` requires shared-`dev` development and forbids separate feature branches, so the requested `feature/sound-lab-r1` branch was not created; unrelated working-tree changes were preserved.

## Architecture decisions

- **One shared engine per application instance.** `src/audio/sound-lab.ts` exports a single `AudioEngine`, `SoundRules` and `SoundPresetStore`. Widgets and Notifications never create their own market-audio graphs.
- **ZzFX v1.4.0, MIT.** Only the deterministic sample generator is vendored in `src/vendor/zzfx.ts`, with the original MIT notice. No AudioContext is created at import time.
- **Buffers, not live oscillators.** Presets are rendered to cached mono `AudioBuffer`s at the context sample rate. Playback is low-latency `BufferSource` -> voice gain -> stereo panner -> category gain -> master gain -> compressor -> output headroom -> destination.
- **Browser-safe lifecycle.** Context creation is lazy and user-gesture driven. Suspension is surfaced to Notifications and Sound Lab. Visibility and the next pointer/key gesture attempt recovery. Event queues and all caches are bounded.
- **Presets are data.** `SoundPreset` is versioned JSON (`version`, `schemaVersion`, `synth`, friendly control object, gain, factory flag). No raw ZzFX arrays are exposed to users and no imported code is executed. Import size, preset count, duration and every parameter are bounded.
- **Notifications share the engine.** `Notifications` accepts an optional engine. In the application all legacy bell/chime/alarm sounds are mapped to factory Jacktar presets and use the shared mixer. Constructing `Notifications` without an engine keeps the deterministic legacy offline path used by existing tests.
- **Rules, not per-widget subscriptions.** Ticker tiers and liquidation tiers opt into Sound Lab rules with the new `jacktar` sound value. One rules engine deduplicates the same execution/event across multiple widgets.
- **Layout version 13.** Sound Lab is a singleton dock widget persisted with workspace layouts. No presets, credentials, or trading data are stored in layout params.

## Modules and integration points

| Area | Module |
| --- | --- |
| ZzFX generator (MIT) | `src/vendor/zzfx.ts` |
| Preset schema, factory library, import/export, render | `src/audio/preset.ts` |
| Persistent preset registry | `src/audio/store.ts` |
| Event rule schema and defaults | `src/audio/rules.ts` |
| Shared mixer/engine, polyphony, cooldowns, stereo, queues | `src/audio/engine.ts` |
| Application singletons and public event API | `src/audio/sound-lab.ts` |
| Dockable widget and UI | `src/sound-lab/panel.ts`, `src/sound-lab/sound-lab.css` |
| Widget registry + persistence | `src/widgets/registry.ts`, `src/layout.ts`, `src/main.ts` |
| Ticker integration | `src/ticker/panel.ts`, `src/ticker/settings.ts`, `src/ticker/model.ts` |
| Liquidation integration | `src/liquidations/panel.ts`, `src/liquidations/presentation.ts`, `src/liquidations/controls.ts` |
| Notification bridge and settings entry point | `src/notifications.ts` |

## Completed stages

- **R1.1** Repository audit; ZzFX licence retained; shared engine, preset registry, validation, buffers, cooldowns, polyphony, prioritisation, stereo panning, compressor/headroom protection, bounded queues and cleanup.
- **R1.2** Sound Lab dock widget with factory library, waveform preview, preview/randomise/create/save/duplicate/rename/delete/reset, advanced ZzFX controls, JSON preset/pack import/export and factory restore.
- **R1.3** Event rule engine; `jacktar` tier sound for Trade Ticker and Liquidations; shared dedupe across widgets; entry points from Notification, Ticker and Liquidation settings.
- **R1.4** Master/category mixer, polyphony limit, gains, pan, size-based gain modulation, subtle pitch/pan variation, suspension recovery, Notifications shared-engine bridge, background resume attempts, and `publishAudioEvent` for future producers.
- **R1.5** Unit coverage, layout coverage, typecheck/build and documentation.

## Test results

- `pnpm typecheck` — pass.
- `pnpm build` — pass.
- `pnpm exec vitest run tests/audio-presets.test.ts tests/layout.test.ts` — 16 passed.
- Focused ticker/liquidation unit suites — 41 passed.
- Full `pnpm test -- --maxWorkers=2` — 2581 passed, 10 failures in pre-existing unrelated chart/wall tests (`chart-present-view`, `footprint-view-anchor`, `native-footprint-chart`, `native-open-interest-service`, `wall-workspace-viewport`). None touch audio. They reproduce in isolation.
- Playwright `tests/browser/sound-lab.spec.ts` — passed on the local dev server with diagnostics explicitly enabled and `?fixture=1`; verified waveform bounds, custom preset save/export/import, audio preview, and event-rule persistence after reload.
- Playwright `tests/browser/ticker-audio.spec.ts` — 4 passed in the same explicit fixture environment; verified measured output, live ticker audio, blocked-audio handling, mix headroom, and filter behavior. The audio probe now remains active for the full journey instead of expiring after 1.5 seconds.

## Known limitations

- Browsers still require a user gesture before audio can start; Jacktar cannot bypass autoplay policy.
- Background tab playback is best-effort. Some browsers suspend AudioContext and only recover on a later gesture.
- ZzFX randomness is disabled for preview determinism; live rules add bounded pitch variation instead.
- Sound Lab stores presets and mixer settings in browser local storage only. There is no account/server sync.
- The widget is a singleton, matching the shared engine model.

## Next steps

`publishAudioEvent` remains the supported integration API for future producers; widgets should continue using the shared engine.

Future follow-ups outside R1:

- Add rule assignment shortcuts inside Alerts delivery settings if product scope expands beyond ticker/liquidation events.
- Consider optional metering based on the existing shared `AnalyserNode` probe pattern.
- Replace the `jacktar` tier sentinel with a dedicated preset reference during a future schema migration while preserving old tier data.
