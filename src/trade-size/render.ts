import { setExplicitCanvasFont } from '../chart/canvas-typography';
import { marketCanvasFont } from '../typography';
import type { IPrimitive, PrimitiveHost, PrimitiveRenderContext } from 'openalgo-charts';
import type { TSizeCell } from './core';
import {tsizeDisplayAdd,tsizeDisplayAmount} from './amount';
import type { TSizeModel, TSizeBar } from './model';
import type { TSizeSettings } from './settings';
export const TSIZE_HEADER_HEIGHT = 24;
const plainValue = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const smallValue = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 });
export function tsizeCompact(value: number, compact = true, signed = false): string {
  if (!Number.isFinite(value)) return '—';
  const absolute = Math.abs(value), sign = value < 0 ? '-' : signed && value > 0 ? '+' : '';
  if (compact) for (const [scale, suffix] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) if (absolute >= scale) return `${sign}${(absolute / scale).toFixed(1).replace(/\.0$/, '')}${suffix}`;
  return sign + (absolute < 1 ? smallValue : plainValue).format(absolute);
}
export function tsizeExact(value: string): string { const [whole, fraction] = tsizeDisplayAmount(value).split('.'); return whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : ''); }
function boundaryText(value: string) { const n = Number(value); for (const [scale, suffix] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) if (n >= scale && n % scale === 0) return `${n / scale}${suffix}`; return tsizeExact(value); }
export function tsizeRange(group: number, bounds: readonly string[], compact = true): string {
  const f = compact ? boundaryText : tsizeExact;
  return group === 0 ? `< ${f(bounds[0]!)}` : group === 6 ? `≥ ${f(bounds[5]!)}` : `${f(bounds[group - 1]!)}–<${f(bounds[group]!)}`;
}
/** Pixel inset at each side of a candle column; keeps dense bars legible without widening sparse gaps. */
export function tsizeColumnInset(slot: number): number {
  if (slot >= 6) return Math.min(10, Math.max(2.5, slot * .1 + 1));
  if (slot >= 3) return Math.min(1.25, slot * .18);
  return 0;
}
export function tsizeCellValues(cell: TSizeCell, mode: TSizeSettings['mode']) {
  const buy = Number(cell.buy), sell = Number(cell.sell);
  if (mode === 'delta') { const delta = Number(tsizeDisplayAdd(cell.buy, cell.sell, true)); return { left: Math.max(0, -delta), right: Math.max(0, delta), value: delta }; }
  if (mode === 'bid-ask') return { left: sell, right: buy, value: Math.max(buy, sell) };
  const value = mode === 'count' ? cell.buyCount + cell.sellCount : Number(tsizeDisplayAdd(cell.buy, cell.sell)); return { left: 0, right: value, value };
}
export function tsizeNormalization(bars: readonly TSizeBar[], settings: TSizeSettings, valuesOf: (bar: TSizeBar) => ReturnType<typeof tsizeCellValues>[] = bar => bar.cells.map(cell => tsizeCellValues(cell, settings.mode))) {
  const rows = Array<number>(7).fill(1), columns = new Map<number, number>(); let maximum = 1;
  for (const bar of bars) { let column = 1; for (let group = 0; group < 7; group++) if (settings.groups[group]) {
    const value = valuesOf(bar)[group]!, amount = Math.max(value.left, value.right);
    rows[group] = Math.max(rows[group]!, amount); column = Math.max(column, amount); maximum = Math.max(maximum, amount);
  } columns.set(bar.time, column); }
  return (bar: TSizeBar, group: number) => settings.normalization === 'fixed' ? settings.fixedMaximum : settings.normalization === 'row-visible' ? rows[group]! : settings.normalization === 'visible' ? maximum : columns.get(bar.time) ?? 1;
}
function rgb(color: string): number[] | undefined {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color)?.[1];
  if (hex) { const full = hex.length === 3 ? [...hex].map(c => c + c).join('') : hex; return [0, 2, 4].map(offset => parseInt(full.slice(offset, offset + 2), 16)); }
  const functional = /^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)/i.exec(color); return functional ? functional.slice(1, 4).map(Number) : undefined;
}
export function tsizeContrast(fill: string, background: string, alpha: number) {
  const fg = rgb(fill), bg = rgb(background); if (!fg || !bg) return '#dedede';
  const linear = fg.map((c, i) => (c * alpha + bg[i]! * (1 - alpha)) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  const luminance = linear[0]! * .2126 + linear[1]! * .7152 + linear[2]! * .0722;
  return (luminance + .05) / .05 >= 1.05 / (luminance + .05) ? '#080808' : '#ffffff';
}
export interface TSizeGeometry { width: number; height: number; rowHeight: number; groups: number[]; columns: Array<{ time: number; x: number; width: number }>; axisWidth: number; axisOffset: number }
/** Native 2D primitive; consumes the host time/data-layer transforms directly. */
export class TSizePrimitive implements IPrimitive {
  private host?: PrimitiveHost;
  private values = new WeakMap<TSizeBar, { revision: number; mode: TSizeSettings['mode']; values: ReturnType<typeof tsizeCellValues>[] }>();
  private textWidths = new Map<string, number>();
  geometry?: TSizeGeometry;
  readonly metrics = { draws: 0, lastMs: 0, maxMs: 0, paintedCells: 0, labels: 0, suppressedLabels: 0, columns: 0 };
  readonly samples: number[] = [];
  constructor(private model: TSizeModel, private settings: () => TSizeSettings, private times: () => readonly number[]) {}
  zOrder() { return 'normal' as const; }
  attached(host: PrimitiveHost) { this.host = host; }
  detached() { this.host = undefined; this.geometry = undefined; this.textWidths.clear(); }
  autoscaleInfo() { return { min: 0, max: 7 }; }
  update() { this.host?.requestUpdate(); }
  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    const started = performance.now(), s = this.settings(), groups = [6, 5, 4, 3, 2, 1, 0].filter(group => s.groups[group]);
    const range = rc.timeScale.visibleRange(), from = rc.dataLayer.indexToTimeFloat(range.from - 1) * 1000, to = rc.dataLayer.indexToTimeFloat(range.to + 1) * 1000;
    const times = this.times(), visible: number[] = [];
    let lo = 0, hi = times.length; while (lo < hi) { const mid = (lo + hi) >>> 1; if (times[mid]! < from) lo = mid + 1; else hi = mid; }
    for (let index = Math.max(0, lo - 1); index < times.length && times[index]! <= to; index++) visible.push(times[index]!);
    const valuesOf = (bar: TSizeBar) => { let cached = this.values.get(bar); if (!cached || cached.revision !== bar.revision || cached.mode !== s.mode) { cached = { revision: bar.revision, mode: s.mode, values: bar.cells.map(cell => tsizeCellValues(cell, s.mode)) }; this.values.set(bar, cached); } return cached.values; };
    const bars = visible.map(time => this.model.barAt(time)), maximum = tsizeNormalization(bars, s, valuesOf);
    const rowHeight = Math.max(0, (rc.plotHeight - TSIZE_HEADER_HEIGHT - 2) / Math.max(1, groups.length)), columns: TSizeGeometry['columns'] = [];
    const background = s.backgroundColor || rc.theme.background, border = s.borderColor || rc.theme.grid;
    ctx.save(); ctx.setTransform(rc.dpr, 0, 0, rc.dpr, 0, 0); ctx.beginPath(); ctx.rect(0, TSIZE_HEADER_HEIGHT, rc.plotWidth, Math.max(0, rc.plotHeight - TSIZE_HEADER_HEIGHT)); ctx.clip();
    ctx.globalAlpha = 1; ctx.fillStyle = background; ctx.fillRect(0, TSIZE_HEADER_HEIGHT, rc.plotWidth, Math.max(0, rc.plotHeight - TSIZE_HEADER_HEIGHT));
    setExplicitCanvasFont(ctx, marketCanvasFont(s.fontSize)); ctx.textBaseline = 'middle';
    this.metrics.paintedCells = 0; this.metrics.labels = 0; this.metrics.suppressedLabels = 0;
    for (const bar of bars) {
      const x = rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(bar.time / 1000)), nextX = rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(this.model.endAt(bar.time) / 1000));
      const slot = Math.max(.05, Math.min(Math.abs(nextX - x), rc.timeScale.barSpacing)), left = x - slot / 2, right = x + slot / 2;
      if (!Number.isFinite(x) || right < 0 || left > rc.plotWidth) continue;
      // A little more inset separates adjacent candles when narrow columns start to merge.
      const inset = tsizeColumnInset(slot);
      columns.push({ time: bar.time, x, width: slot });
      if (slot >= 6) { ctx.globalAlpha = .45; ctx.strokeStyle = border; ctx.lineWidth = 1 / rc.dpr; ctx.beginPath(); ctx.moveTo(x, TSIZE_HEADER_HEIGHT); ctx.lineTo(x, rc.plotHeight); ctx.stroke(); }
      if (slot >= 12) { ctx.globalAlpha = .65; ctx.strokeStyle = border; ctx.beginPath(); ctx.moveTo(left, TSIZE_HEADER_HEIGHT); ctx.lineTo(left, rc.plotHeight); ctx.stroke(); }
      const quality = this.model.quality(bar.time); if (quality === 'unknown' && !bar.observedMinutes) continue;
      if (quality === 'partial' && slot >= 6) { ctx.globalAlpha = .45; ctx.fillStyle = '#bd995a'; ctx.fillRect(left + inset, TSIZE_HEADER_HEIGHT, Math.max(.5, slot - inset * 2), 1); }
      for (let row = 0; row < groups.length; row++) {
        const group = groups[row]!, values = valuesOf(bar)[group]!, top = TSIZE_HEADER_HEIGHT + row * rowHeight;
        const limit = maximum(bar, group), half = Math.max(0, slot / 2 - inset);
        const minimum = s.mode === 'count' ? s.minimumCount : s.minimum;
        const neutral = s.mode === 'count' || s.mode === 'volume';
        const paint = (amount: number, side: 'left' | 'right') => {
          if (!(amount > 0 && amount >= minimum) || half <= 0 || rowHeight <= 1) return;
          const ratio = Math.min(1, amount / Math.max(1, limit)), alpha = s.opacity * (s.shading ? .2 + .8 * Math.pow(ratio, 1 / s.sensitivity) : 1);
          const color = neutral ? rc.theme.axisText : side === 'left' ? s.sellColor || rc.theme.downColor : s.buyColor || rc.theme.upColor;
          const width = Math.max(Math.min(half, .5), half * ratio), barLeft = side === 'left' ? x - width : x;
          ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.fillRect(barLeft, top + Math.min(2, rowHeight / 5), width, Math.max(.5, rowHeight - Math.min(4, rowHeight / 2))); this.metrics.paintedCells++;
          const across = s.mode !== 'bid-ask', room = across ? half * 2 - 4 : half - 3;
          // Reserve a stable reading width even for short values, so zoomed-out
          // columns show bars rather than a patchwork of tightly packed numbers.
          if (!s.showValues || (across ? slot - 4 : room) < s.fontSize * 8 || rowHeight < s.fontSize + 4) { if (s.showValues) this.metrics.suppressedLabels++; return; }
          const signed = s.mode === 'delta', label = tsizeCompact(side === 'left' && signed ? -amount : amount, s.compact, signed);
          const widthKey = `${s.fontSize}:${label}`;
          let textWidth = this.textWidths.get(widthKey);
          if (textWidth === undefined) { textWidth = ctx.measureText(label).width; if (this.textWidths.size >= 2048) this.textWidths.clear(); this.textWidths.set(widthKey, textWidth); }
          const available = room;
          if (s.showValues && textWidth + s.fontSize * 2 <= available && rowHeight >= s.fontSize + 4) {
            const textX = across ? x : side === 'left' ? x - 2 : x + 2, textY = top + rowHeight / 2;
            ctx.globalAlpha = 1; ctx.textAlign = across ? 'center' : side === 'left' ? 'right' : 'left';
            const onFill = !across && width >= textWidth + 3;
            // A small opaque backing keeps text legible across the zero axis without
            // expensive per-glyph stroke paths on software-rendered Pi Chromium.
            if (s.autoContrast && !onFill) { ctx.fillStyle = background; ctx.fillRect(textX - (across ? textWidth / 2 : side === 'left' ? textWidth : 0) - 1, textY - s.fontSize / 2 - 1, textWidth + 2, s.fontSize + 2); }
            ctx.fillStyle = s.autoContrast ? tsizeContrast(onFill ? color : background, background, onFill ? alpha : 0) : s.textColor || rc.theme.axisText;
            ctx.fillText(label, textX, textY); this.metrics.labels++;
          } else if (s.showValues) this.metrics.suppressedLabels++;
        };
        paint(values.left, 'left'); paint(values.right, 'right');
      }
    }
    ctx.globalAlpha = .65; ctx.strokeStyle = border; ctx.lineWidth = 1 / rc.dpr; ctx.beginPath();
    for (let row = 1; row < groups.length; row++) { const y = TSIZE_HEADER_HEIGHT + row * rowHeight; ctx.moveTo(0, y); ctx.lineTo(rc.plotWidth, y); }
    ctx.stroke();
    if (!groups.length) { ctx.globalAlpha = 1; ctx.fillStyle = rc.theme.axisText; ctx.textAlign = 'center'; ctx.fillText('All trade size groups hidden', rc.plotWidth / 2, rc.plotHeight / 2); }
    ctx.restore();
    this.geometry = { width: rc.plotWidth, height: rc.plotHeight, rowHeight, groups, columns, axisWidth: rc.priceAxisWidth, axisOffset: rc.priceAxisOffset ?? rc.plotWidth };
    this.metrics.columns = columns.length; this.metrics.draws++; this.metrics.lastMs = performance.now() - started; this.metrics.maxMs = Math.max(this.metrics.maxMs, this.metrics.lastMs);
    this.samples.push(this.metrics.lastMs); if (this.samples.length > 240) this.samples.shift();
  }
}
