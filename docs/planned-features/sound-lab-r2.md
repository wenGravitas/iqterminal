# Jacktar Sound Lab R2 · Musical market sonification

**Backlog · 18 December 2026 · no implementation started.** Resume [G08h workspace and history tuning](../production-charting-review-r1/results/08-incremental-frontend-work.md) next. Keep an audio-disabled and an R1 control for that work. When R2 is scheduled, qualify Classic Flow before expanding the editor. Add audio-on scenarios to [G11 platform testing](../production-charting-review-r1/goals/11-platform-and-load-acceptance.md).

The first outcome is a selectable **Classic Flow Reference** pack that a regular aggr.trade user recognises during quiet trading, a burst and a liquidation cascade. The second is a compact editor for making personal variations. The listener should be able to identify direction, size, pace and liquidation intensity without looking at the chart. Venue and spot/perpetual distinctions are optional customisations.

## Working agreement

The implementing model owns the work. Read [AGENTS.md](../../AGENTS.md), [HANDOVER.md](../../HANDOVER.md) and [Sound Lab R1](../sound-lab-r1.md). Follow current branch rules, as the R1 document describes an older workflow. Verify working trees and remote alignment, preserve unrelated work and start `feature/sound-lab-r2` from then-current dev. Carry this plan into the branch if it has not landed on dev. Commit each independently tested stage, keep a short evidence log and push the feature branch only. No merge or deployment without explicit authorization.

Protect the [original Liquidation Map](../liquidation-heatmap-baseline.md) and [all its scaling modes](../liquidation-heatmap-scaling.md). Preserve chart scheduling, anonymous local settings, history and trading access controls. No new subscriptions, exchange connections, market detection algorithms, trading actions, external audio APIs, server generation, executable preset scripts, marketplace, TTS, Voice Lab, full music workstation or unrelated chart refactor.

## R2.0 · audit and capture the control

Planning base is frontend `2dbedc76fb175d47964e6aa6e264c5429e574a20`. Verify these entry points and limits before changing them.

| Area | Existing behaviour and audit |
| --- | --- |
| `src/audio/sound-lab.ts`, `engine.ts`, `src/notifications.ts` | One lazily unlocked AudioContext, cached buffers, voice gain, pan, category and master gains, compressor and output headroom. Inspect suspension, recovery, priorities, cancellation and mute. Current caps are 24 voices and 32 queued sounds. Suspended playback currently filters at 1,500 ms. |
| `src/audio/preset.ts`, `store.ts`, `src/vendor/zzfx.ts` | Version 1 JSON, MIT ZzFX generator, factory library, browser persistence and import/export. Check current 512 KiB import and 64-preset limits, sample rate, duration and cache eviction. |
| `src/audio/rules.ts`, `src/ticker/`, `src/liquidations/` | Trace an execution and liquidation through eligibility, aggregation, multipliers, tiering, cooldowns, deduplication and playback. R1 maps trades to three bands and liquidation sounds by direction or burst. Identify available magnitude fields before extending the internal audio event. |
| `src/sound-lab/panel.ts`, `sound-lab.css`, `src/layout.ts`, `src/widgets/registry.ts` | Reuse the singleton widget, waveform, preset editor, rules, mixer, previews and synthetic tests. Check saved layouts, narrow docking, both themes and keyboard access. |

Record clean R1 fixture timings, mixer defaults and representative audio. Distinguish an event that never qualified from one dropped by the scheduler. Compare identical accepted events first, then compare how each application selects events from identical raw inputs. A note match alone cannot establish rhythm parity.

### Reference evidence

The planning inspection compared the [deployed site](https://aggr.trade/) bundle `index.5c4cb14.js` (SHA-256 `426aadad64e898a9d67f5b24922fc050eb4cc3d7978f9652ec569644113fd905`) with [default thresholds](https://github.com/Tucsky/aggr/blob/master/src/store/defaultThresholds.json). All 16 directional definitions across eight tiers matched. This records factory definitions only. No audio was captured or judged during planning.

At implementation time pin the inspected upstream revision, deployed bundle hash and capture date. Recheck [settings](https://github.com/Tucsky/aggr/blob/master/src/store/defaultSettings.json), [audio service](https://github.com/Tucsky/aggr/blob/master/src/services/audioService.ts), [trade routing](https://github.com/Tucsky/aggr/blob/master/src/components/trades/tradesFeed.ts), [Binance adapter](https://github.com/Tucsky/aggr/blob/master/src/worker/exchanges/binance_futures.ts) and [Tuna](https://github.com/Theodeus/tuna). Record any drift. Independently implement observed behaviour. Do not copy GPL source, ship upstream scripts or execute imported expressions. Verify dependency licences and notices before adoption.

| Factory threshold in USD | Buy | Sell |
| --- | --- | --- |
| Trade 100,000 | E5 | B4 |
| Trade 250,000 | E5 → G♯5 | B4 → G4 |
| Trade 1,000,000 | E5 → G♯5 → B5 → E6 | B4 → F♯4 → D4 → B3 |
| Trade 10,000,000 | Same rising notes, different decay | Same falling notes, different decay |
| Liquidation 50,000 / 100,000 / 200,000 / 1,000,000 | E4 twice, short position liquidated | A4 twice, long position liquidated |

- Trade oscillators are triangles. Reference frequencies in Hz are E5 659.26, G♯5 830.6, B5 987.76, E6 1318.52, B4 493.88, G4 392, F♯4 369.99, D4 293.66 and B3 246.94. Liquidations use sines at E4 329.63 and A4 440. Successive notes start 80 ms apart. Separate liquidation tiers change level and decay. Verify forced execution versus liquidated position for every supported adapter.
- Check threshold equality, minimum audio gate, quote units, venue multipliers, aggregation and the ratio of event size to the significant tier (factory 250,000 trades and 100,000 liquidations). Measure square-root gain, side-specific scaling, per-note decay, attack and tail against isolated events just below, at and above each tier. Preserve four reference tiers through audio selection even where R1 collapses them to three bands. Use existing classified event information and document unavailable inputs.
- Reference effects run through ping-pong then high-pass. Start with wet level 0.5, feedback 0.01, left 175 ms, right 100 ms, high-pass 700 Hz and Q 10. Check actual dry routing, impulse response, channel order and resonant gain. Optional compressor, plain delay, low-pass and chorus start off. Keep Jacktar output protection active.
- If provided, inspect a sanitised personal settings export or screenshots for enabled venues, thresholds, aggregation, pitch, volume, filters and multipliers. Keep these out of version control. Save differences as a personal copy. Do not block factory work on an export.

## R2.1 · synthesis and compatibility

Extend the versioned data model with bounded layers, note sequences and oscillator parameters. Retain all ZzFX controls, factory IDs, R1 imports and assignments. Make migrations repeatable, validate before writing, preserve the original on failure and test round trips. Reject unknown executable content, invalid numbers, excessively nested or oversized inputs and excessive duration, feedback or simultaneous notes.

Support sine, triangle, square and sawtooth, note/octave or Hz, detune in cents, time offset, duration, attack, decay, sustain, release, linear/exponential ramps, gain, stereo pan and optional pitch sweep. Use positive ramp endpoints and short de-click fades. Support simultaneous chords, staggered notes and mixed ZzFX/oscillator layers with individual timing and gain. Reuse buffers where economical. Avoid a new buffer for each event magnitude.

Use the existing context and mixer. Schedule notes relative to a single event start on the audio clock. Count actual sounding and scheduled voices across all layers. Bound notes, layers, duration, tails, nodes and memory before allocating. Define and test graceful degradation under pressure, retaining directional cues. Release sources, listeners and graph references on completion, cancellation, pack replacement and disposal.

## R2.2 · Classic Flow Reference and shared effects

First produce a development-only reference comparison using isolated synthetic events. Render the candidate through the real Jacktar audio path. Capture reference output separately where available. Label an independent reconstruction honestly if direct capture is unavailable.

Implement the factory reference as a versioned, duplicable preset pack. Preserve the verified intervals, double liquidation strikes, tier envelopes and timing. Disable R1 random pitch and pan variation for this pack. Keep personal edits, invented whale motifs and alternative filter tuning in copies or Classic Flow Enhanced. Never silently retune the reference. Record any safety-driven deviation.

Prefer native Web Audio. Evaluate Tuna against measured complexity, browser compatibility, licence and cost. Reuse shared buses with bypass, global controls and category or pack routing where practical. Implement stereo ping-pong with wet level, feedback and separate delays, high/low-pass with cutoff and Q, and optional compression with threshold, ratio, attack and release. Keep alerts clear of market effects by default. Allow chorus (rate, depth, mix) and reverb (decay, mix) to be deferred with reasons. Test resonant peaks, low liquidation audibility, effect tails, bypass clicks and mute during feedback.

## R2.3 · event modulation and scheduling

- Offer fixed, linear, square-root and logarithmic curves with bounded input and output ranges. Reuse existing notional, tier-relative size, standard deviation bands and liquidation intensity where available. No duplicate statistics. Map to gain, pitch, duration, decay, sweep, note count and efficient effect sends. Preserve intervals when transposing. Keep size modulation bounded and reference-specific.
- Offer immediate, fixed and adaptive timing. Reference spacings are 80 ms normally, 40 ms above 10, 20 ms above 20 and 10 ms above 100 scheduled or playing sounds. These are not pending event counts. Compare audible acceleration using bounded recent activity. Calibrate for Jacktar's 24-voice ceiling without raising caps to reach the original thresholds.
- Configure minimum and maximum spacing, queue capacity, maximum age, aggregation and priority. Target at most 150 ms from local acceptance to ordinary first-note onset, including queued and already scheduled delay. Preserve deliberate later notes such as the fourth strike at 240 ms. Keep separate timestamps for source age, receipt, admission and scheduled onset.
- Drop or combine stale ordinary events before scheduling. Let significant liquidations and important alerts bypass or pre-empt lower priorities. Preserve deduplication, historical suppression and reconnect safeguards. Test suspension, background recovery and mute so stale cues never replay. Avoid precise note timing via main-thread timers. Record any divergence from reference rhythm.

## R2.4 · listening and calibration

Use a seeded client-side event list with a simulation-only entry point into the actual audio pipeline. Keep simulation isolated from live subscriptions, production event buses, chart data, alerts, trading, live cooldowns and dedupe. Respect volume, mute and resource limits. Stop cancels pending notes and tails. Replay the same events for A/B tests.

Cover alternating sides, size ramps, aggressive buying and selling, isolated whales, mixed bursts, long and short cascades, trades followed by liquidations, spot buys against perpetual sells, mixed venues and quiet-to-busy transitions. Control speed, frequency, size range, directional bias, liquidation rate, pack, effects and scheduling. Offer dry/wet comparisons and export labelled stereo WAV examples for review.

Initial engineering targets for isolated comparisons are fundamental within 0.1%, relative onsets and echoes within 2 ms, envelope duration within 5% and relative level within 1 dB. Record sample rate, browser, device, capture method, alignment, level calibration, spectrum, channel energy, decay, clipping and burst rhythm. Retain raw level differences when producing loudness-matched listening pairs. Separate scheduling delay from measured device output latency.

Ask the listener to identify direction, tier and liquidation side without seeing labels, compare quiet and busy passages, then assess stereo position, timing, comfort and fatigue on their usual equipment. Record preferences and mismatches. Human recognition remains an open gate until heard. Continue independent work while feedback is pending.

## R2.5–R2.6 · editor and packs

Extend Sound Lab with basic factory selection and advanced Synth, Sequence, Layers, Effects, Modulation and Sound Packs controls. Keep the compact CRT/TUI styling and existing fonts and themes. Show a waveform and narrow-friendly pitch-by-time piano roll. Add, remove, duplicate, move, edit and audition notes and layers. Preview whole sequences, dry/wet signals and simulated flow. Keep market events out of UI render loops.

Packs may carry presets, assignments, modulation, effects, category gains and scheduler settings. Show a change summary before applying. Preserve thresholds and filters by default, offer explicit reference thresholds, and never enable audio, override master mute or lose custom work. Support anonymous local persistence, duplication, reset, save, validated import/export and rollback. Reuse the same infrastructure for Classic Flow Enhanced, Deep Flow, Sonar, Cyberdeck, Liquidation Hunter and Minimalist. Keep original R1 packs available.

## R2.7 · qualification and handoff

Extend [preset tests](../../tests/audio-presets.test.ts), [Sound Lab Chromium tests](../../tests/browser/sound-lab.spec.ts) and [ticker integration](../../tests/browser/ticker-audio.spec.ts). Cover tuning, envelope endpoints, note timing, simultaneous layers, direct and bypassed effects, migration, import limits, modulation extremes, all scheduling modes, overflow, priority, disposal, mute, duplicate/replay suppression, reconnection, liquidation direction and simulation isolation. Verify anonymous save/reload and existing access gates. Run focused suites, full regression checks, typecheck and production build.

Benchmark the same seeded load and chart actions with audio disabled, R1, dry oscillators, Classic Flow with effects, adaptive Classic Flow and extreme throughput. Record host, browser, output device, sample rate, cache state, CPU, memory, frame intervals, presented input latency, long tasks, queue age, event-to-onset delay, voices, nodes, drops, aggregation and cache use. Compare against G08 controls. Use at least 100 independent observations for p95. Measure Pi 5 and Intel laptop directly where available. Investigate regressions and report missing evidence.

Deliver a concise report with architecture, reference differences, definitions, licences, changed files, screenshots, test and benchmark receipts, acoustic findings, listening checklist, limitations, commits and branch status. Keep compatibility, listening and performance gates separate. Do not claim completion with core functionality or validation outstanding.
