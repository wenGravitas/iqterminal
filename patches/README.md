# Local dependency patches

## openalgo-charts 2.6.0

Price-axis drags must measure movement in the pane where the drag began.
The upstream `_onPointerMove` price branch subtracts `_axisStartCoord` from
`t.localY`, which is relative to the pane currently under the pointer. Crossing
into an indicator pane therefore jumps the price range.

The patch uses `t.y - (this._host._paneLayout()[this._downPane]?.top ?? 0)`
instead of `t.localY` in that branch. The original pointer capture, selected
scale, release/cancel handling and invalidation remain owned by the engine.
Only the ESM entry used by this application is patched; the standalone bundle
is not used. The distributed entry is minified on one line, so the generated
patch includes that whole line despite changing one expression.

Regression: `tests/browser/price-scale-drag.spec.ts` checks continuous scaling
across the pane boundary, outside the chart, and stopping on release.

The drawing ESM tier also exposes `DrawingController.remapDrawingCoordinates`
for the candle aggregation adapter. It stages a detached copy of each live and
undo/redo drawing, maps only time coordinates and host metadata, and installs
all documents only after validation. IDs, prices, pressure, viewport geometry,
groups, policies, history step objects and external callbacks remain owned by
the native controller. Tool editing constraints are not reapplied during a
coordinate-domain change. Native pending host patches are materialized into
historical snapshots before projection; no forced-update rebase replaces old
movement geometry with the current points.

Active drawing/study-anchor drags and temporary placement, measure, eraser and
linked-preview overlays are cancelled before this document transaction. A
rejected mapping restores the cancelled model to native layers and published
chart drawing state. One successful `drawing:change` notification carries
`remapped: true`; it creates no undo step. External study-anchor callbacks are
opaque and cannot be transformed by this API.

Regression: `tests/drawing-coordinate-history.test.ts` exercises the actual
native controller with a chart-host harness, including history-only deleted
drawings, readonly host patches, staging refusal, price/pressure preservation,
collapsed destination coordinates and cancelled-preview cleanup. The browser
case `tests/browser/execution-aggregation-drawing-history.spec.ts` separately
checks native rendered coordinate conversion and toolbar undo/redo on an
explicit event-candle fixture. This API is the dependency boundary; the host's
canonical identity/time serialization is integrated separately.

The drawing tier also accepts an optional `coordinateClipboard` adapter. Copy
and cut serialize canonical points before the incumbent clipboard sanitizer
and memory fallback; paste projects before native offsets, insertion and
history. Rejected projection emits `draw:clipboard-error` and leaves the
document unchanged. Offset-time projection supports calendar intervals.
Awaited paste checks the original chart data context, and cut checks the
original drawing objects and content before removing them. Disposed charts
cannot receive a delayed paste or cut mutation. `refreshDrawingCoordinates`
republishes host-captured metadata without creating or rebasing history.
These hooks remain optional, preserving native consumers without an adapter.

`setDrawingTimeProjection(dataLayer, resolver)` supplies observed UTC seconds
for forecast dates and measure/forecast elapsed-time labels. It is scoped to
the chart's data layer and returns a cleanup function. A null clock displays a
dash. It changes neither point geometry, volume selection nor candle counts;
the existing native formatting applies when no resolver is registered.

### Outlined price-scale levels

The application ESM patch uses `iqLevelTag` for guide labels (including naked
daily VWAP and alerts) and secondary series values. The pane supplies the
active theme to secondary labels after the existing collision check. Keep the
last market price, countdown and crosshair on their native drawing paths.
The drawing and range primitives in `src/chart/drawing-labels.ts` use the
same geometry and theme colours. The engine entry is minified on one line.
See `tests/interaction-labels.test.ts` and
`tests/browser/drawing-axis-price-labels.spec.ts` for coverage.
