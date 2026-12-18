# G08 workspace diagnostics

These scripts open the private live staging application. They create temporary profiles, run one case per process and print JSON lines. No fixture fallback. Reserve operational profiling time before use. Run from the IQTerminal frontend root with installed Playwright and /usr/bin/chromium.

```bash
node --test scripts/g08/workspace.test.mjs
node scripts/g08/run.mjs light full
node scripts/g08/run.mjs heavy quick
```

Select light, typical, heavy, four or eight. Quick stops after pan and zoom. Full adds earlier history, return, 1h and 5m switches, reload and ten seconds of observation. Light also switches Binance perpetual to spot and back and toggles the reported liquidation study twice. Heavy draws a fixed range volume profile after initial map load. The profile drawing is excluded from opening time. Multiple panels share a feed worker. The four- and eight-panel runs manipulate the first panel only.

Default runs are headless. G08_LOCAL=1 uses a separately prepared local staging build on loopback port 15883. Verify checkout, flags, release metadata and upstream routes first. For an explicitly authorized Pi foreground session only, run with DISPLAY=:0 and IQ_G02_PI_LOCAL=1 on the Pi. This requires an unused i3 workspace 9, takes focus and restores the original workspace on normal exit if still focused. The G02 window check requires the single owned window. No existing browser profile or debugging port is used.

A separate headless browser builds the study selections first. This can warm server caches. A new measured browser receives the layout and, where needed, the built-in volume revision. Reload reuses that browser and restores the seeded layout. No cache purge or fixed venue snapshot occurs.

## Interpreting output

- Open and reload use document-relative time. Other actions start before dispatch. Ready requires current-epoch native viewport readiness across visible panels, or initial footprint view, all visible closed BTCUSDT bar starts (at least one) and complete map tiles with cells. The stricter heavy check supersedes the earlier one-bar threshold. Check footprintError separately for unresolved revision coverage. This checks data and chart state. It cannot certify presentation, history completeness or full indicator readiness. Treat timeout or missing indicators as unresolved.
- The first field samples each panel (additional panels use chart IDs as prefixes) at 100 ms intervals for up to 16 seconds. Segments, painted bars and study attachment are different signals. Detail samples every panel after settling.
- Settle and live durations and long tasks are cumulative from navigation. Backfill, return, resident and add/remove durations include deliberate waits. Use them for request counts and stalls only. Resident names the gesture and can encounter unloaded footprint cells. Request counts include concurrent background work. HTTP errors are attributed at response time.
- RAF gaps measure animation callbacks. Event Timing entries have a 16 ms reporting floor and do not cover every gesture. Heap is Chromium's approximate JS estimate. None of these are presented-frame percentiles or total resident memory.
- Keep raw logs private. Compare matching releases, browser versions, device, timing mode and market window. Use at least 100 independent observations before a p95 qualification claim.

Use `G08_TRACE=1` for v1 native candle, positioning, CVD, liquidation and raw OI request timing. Each read records its dispatch phase, path and relative milliseconds from listener setup. A failed transfer can be a cancelled body following a refusal. Compare the header status and subsequent requests. Response errors remain attributed to the phase in which headers arrived.

For a controlled recovery check, serve the staging diagnostics build with the usual private upstreams at `http://127.0.0.1:15883` and run `node scripts/g08/recover.mjs`. Its separate headless browser injects HTTP 503 with Retry-After 1 twice for positioning and OI and once for CVD, then passes requests through. It checks same-URL replay and visible data in the next five seconds. This is a fault test with live data. It does not measure normal staging latency.

For reloads, `cachedPreview` is the first 100 ms sample with a connected, visible cached candle inset. It is isolated from chart data, can be missed on fast requests and does not satisfy readiness. Native read traces set `page` for historical requests containing a from parameter.

For a rapid history drag, run `G08_PAN=1 G08_TRACE=1 node scripts/g08/run.mjs light full` or substitute `eight`. On non-heavy full runs this moves the first 5m panel eight times by ten bars, 35 ms apart. The first passing browser sample reports `panReadyMs` from the start of the sequence, including gesture time. It requires the earliest candle and requested start to move back exactly 80 bars and all 110 slots to be ready. A 12 s timeout fails this check. Phase totals also include settling waits.

Trace mode samples worker diagnostics after backfill, return and live. Compare page decoding and coverage with response headers, numeric Server-Timing durations and browser failure events. Chromium can report an aborted transfer after a successful worker decode. Worker pages are recent shared samples, without a one-to-one browser request correlation. Tracing adds overhead.

## Fixed chart fixtures

Build with VITE_INCREMENTAL_CHARTS=1, VITE_SHARED_DEMAND=1 and VITE_DIAGNOSTICS=1. Serve dist with Vite preview on 127.0.0.1 port 4173. Run `node scripts/g08/interaction.mjs` and `node scripts/g08/retained.mjs` separately. They explicitly select fixture mode. Set IQ_G02_PI_LOCAL=1 only on the authorized Pi with DISPLAY=:0 and an empty i3 workspace 9. The runner checks its own window and restores the previous workspace if 9 remains focused. Other runs are headless diagnostics.

Interaction runs 300 distinct presses with short alternating drags on eight visible charts. Use the presented field only for a verified foreground browser with at least 100 complete, display-linked Chromium EventLatency press pairs. EventTiming durations include the browser response to each pointerdown, including presses without a display trace. EventDispatch times measure handler work. RAF intervals describe callback spacing. Neither is presentation latency. Trace overhead is included. Retained measures five returns to all visible panels with 5,000 fixture bars and Daily VWAP, then collects garbage for heap/backing samples. Times end at data readiness and exclude the foreground verification command. A workspace return is a fresh panel construction. This test does not time network revalidation or verify physical scanout.

Use `G08_SOAK=1 node scripts/g08/retained.mjs` for 60 consecutive eight-chart returns. The additional mountMs timer measures the synchronous workspace switch inside the total time to 5,000 bars on every visible chart.

For matched workspace comparisons, use the same retained.mjs probe for both builds. Save its JSON lines separately. The probe observes fixture methods only after initial load and motion. Each sample records milliseconds from switch start to synchronous mount, first and last snapshot listener callbacks on the main thread (including packet counts and transferred payload bytes), full-size installation and first visible draw calls. The draw field lastFirstDraw ends when the last distinct chart has returned from its first draw with data. This does not measure compositor presentation. The delivery timestamp includes earlier handlers for that message, including installation when the feed listener runs first. Controls, domain and Daily VWAP work can nest inside other stages. Never sum those totals or treat elapsed minus mount as network time. Compare raw samples and medians for the short run, without assigning a tail percentile.

For the G08i worker breakdown build two disposable diagnostics copies with the same flags above. Run `node scripts/g08/stamp-worker.mjs /absolute/path/to/copy/dist/assets` once per copy before serving it on loopback. This adds fixture-only timestamps to the generated feed worker and changes its content hash. Never publish or reuse an instrumented copy for a release. Run the same retained.mjs on both copies. The worker array records the most recent subscribe command receipt, snapshot post and main-thread handler entry per fixture response in milliseconds relative to switch start, using performance.timeOrigin across contexts. This pairing assumes synchronous fixture generation. Do not extrapolate it to asynchronous network requests. The handler removes these fields before feed dispatch. The older delivery field still includes feed processing. EmptyDraw calls count scheduler entries while empty, and paints counts completed rendering callbacks inside them. Use draw.lastFirstDraw to check that data readiness gains also reach submission.
