import { describe, expect, it, vi } from 'vitest';
import type { FootprintBarStats } from 'openalgo-charts/profile';
import { FootprintTotalsPane, footprintCandleDurationText, footprintStatText, footprintTotalsPreferredHeight, type FootprintDeltaFlipPresentation } from '../src/chart/footprint-totals';
import type { FootprintAnalysisSummary } from '../src/chart/footprint-delta-flips';
import { footprintAnalysisSourceKey } from '../src/feed/protocol';
import { blendFootprintTotalsColor, FOOTPRINT_TOTALS_ROW_LABELS, footprintTotalsCellColor, footprintTotalsRowMax, footprintTotalsHighest, footprintTotalsTextColor } from '../src/chart/footprint-totals-style';

const stats: FootprintBarStats = {
  time: 60, volume: 12.345, bidVolume: 8, askVolume: 4.345, delta: -3.655,
  minDelta: -4, maxDelta: 0, deltaPct: -29.6, cvd: -22, trades: null,
  poc: 42_500, vah: 42_600, val: 42_400,
};
const flipSummary = (time: number, delta: number, overrides: Partial<FootprintAnalysisSummary> = {}): FootprintAnalysisSummary => {
  const fromMs = time * 1000, toMs = fromMs + 60_000;
  return { time, revision: 1, revisionSource: 'direct-accumulator', sourceKey: footprintAnalysisSourceKey('perpetual', '1m'), delta,
    quoteDelta: delta * 100, coverage: 'observed', gapBefore: false, ended: true, completionSource: 'accepted-execution-time', previewEligible: false,
    coverageEvidence: { provenance: 'direct-feed', fromMs, toMs, validated: true, complete: true, confirmedFromMs: fromMs, confirmedToMs: toMs,
      gapCount: 0, nonTailGapCount: 0, unconfirmedTailFromMs: null }, ...overrides };
};
const flipPresentation = (overrides: Partial<FootprintDeltaFlipPresentation> = {}): FootprintDeltaFlipPresentation => ({
  enabled: true, target: 'delta-cell', lookback: 20, minimumStrength: .25, showLivePreview: true, ...overrides,
});

describe('Footprint Totals pane', () => {
  it('sizes the pane to its header, selected rows, and bottom rule', () => {
    expect(footprintTotalsPreferredHeight(0)).toBe(32);
    expect(footprintTotalsPreferredHeight(2)).toBe(68);
    expect(footprintTotalsPreferredHeight(4)).toBe(104);
    expect(footprintTotalsPreferredHeight(6)).toBe(140);
    expect(footprintTotalsPreferredHeight(4, 18)).toBe(104);
    expect(footprintTotalsPreferredHeight(12, 15)).toBe(182);
    expect(footprintTotalsPreferredHeight(4, 2)).toBe(64);
    expect(footprintTotalsPreferredHeight(5)).toBe(122);
  });

  it('shows actual TRev elapsed duration by default, with display-only opt-out and no time-chart row', () => {
    const pane = new FootprintTotalsPane('duration');
    const trendReversal = { version: 1, kind: 'trend-reversal', continuation: '50', reversal: '29', distanceUnit: 'ticks' } as const;
    pane.setAggregation(trendReversal);
    pane.setExecutionDays([{ time: 60, aggregationOpenMs: 1_000_000, aggregationCloseMs: 1_061_250 } as any]);
    pane.setStats([{ ...stats, time: 60 }]);
    expect(pane.diagnostics()).toMatchObject({ showCandleDuration: true, displayRows: ['volume', 'bidVolume', 'askVolume', 'delta', 'candleDuration'], durationBars: 1 });
    expect(pane.preferredHeight()).toBe(122);
    expect(pane.tooltip(60)).toContain('Candle duration  1m 1s');
    expect(footprintCandleDurationText(0)).toBe('0ms');
    expect(footprintCandleDurationText(-1)).toBeNull();

    const labels: string[] = [], values: string[] = [];
    const ctx: any = { save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, fillRect() {}, moveTo() {}, lineTo() {}, stroke() {}, strokeRect() {},
      fillText(text: string, _x: number, _y: number) { (text === 'Candle duration' ? labels : values).push(text); },
      measureText(text: string) { return { width: text.length * 5 }; },
      set fillStyle(_value: string) {}, set globalAlpha(_value: number) {}, set font(_value: string) {}, set textBaseline(_value: string) {},
      set textAlign(_value: string) {}, set strokeStyle(_value: string) {}, set lineWidth(_value: number) {}, setLineDash() {} };
    pane.draw(ctx, { dpr: 1, theme: { background: '#111111', axisText: '#eeeeee', grid: '#333333', upColor: '#55aa66', downColor: '#dd5555' },
      plotWidth: 400, plotHeight: 140, dataLayer: { timeToIndex: (time: number) => time === 60 ? 0 : undefined },
      timeScale: { barSpacing: 60, indexToX: () => 200 } } as any);
    expect(labels).toContain('Candle duration');
    expect(values).toContain('1m 1s');
    const hover = pane.hoverSummary(60, 200, 30 + 4 * 18 + 9);
    expect(hover).toMatchObject({ hoveredRow: 'candleDuration', rows: [{ key: 'volume' }, { key: 'bidVolume' }, { key: 'askVolume' }, { key: 'delta' }, { key: 'candleDuration', durationMs: 61_250 }] });

    pane.setSettings(['volume', 'delta'], 'btc', false, undefined, true, false);
    expect(pane.diagnostics()).toMatchObject({ showCandleDuration: false, displayRows: ['volume', 'delta'] });
    pane.setSettings(['volume', 'delta'], 'btc', false, undefined, true, true);
    pane.setAggregation({ ...trendReversal, continuation: '60' });
    expect(pane.diagnostics()).toMatchObject({ durationBars: 0, displayRows: ['volume', 'delta', 'candleDuration'] });
    pane.setAggregation({ version: 1, kind: 'time', period: 7, unit: 'minute' });
    expect(pane.diagnostics()).toMatchObject({ durationBars: 0, displayRows: ['volume', 'delta'] });
  });

  it('finds signed row peaks, includes zero, ignores missing values and keeps text readable in both themes', () => {
    expect(footprintTotalsHighest([{ ...stats, delta: -9 }, { ...stats, delta: -3 }, { ...stats, delta: -3 }], 'delta')).toBe(-3);
    expect(footprintTotalsHighest([{ ...stats, delta: -9 }, { ...stats, delta: 0 }], 'delta')).toBe(0);
    expect(footprintTotalsHighest([{ ...stats, trades: null }, { ...stats, trades: Number.NaN }], 'trades')).toBeNull();
    expect(footprintTotalsTextColor('#090909')).toBe('#dedede');
    expect(footprintTotalsTextColor('#f6f4ee')).toBe('#202934');
  });

  it('formats the same Footprint stats values and retains unknown row values as unavailable', () => {
    expect(footprintStatText(stats, 'volume')).toBe('12.3');
    expect(footprintStatText(stats, 'delta')).toBe('-3.7');
    expect(footprintStatText(stats, 'deltaPct')).toBe('-29.6%');
    expect(footprintStatText(stats, 'trades')).toBe('—');
    expect(footprintStatText({ ...stats, volume: 3.449 }, 'volume')).toBe('3.4');
    expect(footprintStatText({ ...stats, volume: 1234 }, 'volume')).toBe('1.2K');
    expect(footprintStatText({ ...stats, volume: 1e6 }, 'volume')).toBe('1.0M');
    expect(footprintStatText({ ...stats, delta: 0 }, 'delta')).toBe('0.0');
    expect(footprintStatText({ ...stats, trades: 1234 }, 'trades')).toBe('1,234');
  });

  it('matches the native footer row labels and per-row 10–50% color tint rules', () => {
    const colors = { background: '#111111', axisText: '#eeeeee', buy: '#55aa66', sell: '#dd5555' };
    expect(FOOTPRINT_TOTALS_ROW_LABELS).toMatchObject({
      volume: 'Total Volume', bidVolume: 'Total Bid Volume', askVolume: 'Total Ask Volume', cvd: 'Cumulative Delta',
    });
    expect(footprintTotalsCellColor('volume', 5, 10, colors)).toBe('rgb(83, 83, 83)');
    expect(footprintTotalsCellColor('bidVolume', 8, 8, colors)).toBe('rgb(119, 51, 51)');
    expect(footprintTotalsCellColor('askVolume', -4, 4, colors)).toBe('rgb(51, 94, 60)');
    expect(footprintTotalsCellColor('delta', 2, 4, colors)).toBe('rgb(37, 63, 43)');
    expect(footprintTotalsCellColor('delta', -2, 4, colors)).toBe('rgb(78, 37, 37)');
    expect(blendFootprintTotalsColor('#111111', '#eeeeee', .09)).toBe('rgb(37, 37, 37)');
    expect(footprintTotalsRowMax([stats, { ...stats, time: 120, volume: 32 }], 'volume')).toBe(32);
  });

  it('draws selected rows at the host candle time index and provides matching crosshair values', () => {
    const pane = new FootprintTotalsPane('totals');
    const requestUpdate = vi.fn(); pane.attached({ requestUpdate } as any);
    pane.setSettings(['volume', 'delta', 'trades'], 'btc'); pane.setStats([stats]);
    const labels: Array<{ text: string; x: number; y: number }> = [];
    const cells: Array<{ x: number; y: number; width: number; height: number; color: string }> = [];
    let fillStyle = '';
    const ctx: any = {
      save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, fillRect(x: number, y: number, width: number, height: number) { cells.push({ x, y, width, height, color: fillStyle }); }, moveTo() {}, lineTo() {}, stroke() {},
      fillText(text: string, x: number, y: number) { labels.push({ text, x, y }); },
      measureText(text: string) { return { width: text.length * 5 }; },
      set fillStyle(value: string) { fillStyle = value; }, set globalAlpha(_value: number) {}, set font(_value: string) {},
      set textBaseline(_value: string) {}, set textAlign(_value: string) {}, set strokeStyle(_value: string) {}, set lineWidth(_value: number) {},
    };
    pane.draw(ctx, {
      dpr: 1,
      theme: { background: '#111111', axisText: '#eeeeee', grid: '#333333', upColor: '#55aa66', downColor: '#dd5555' },
      plotWidth: 300, plotHeight: 100,
      dataLayer: { timeToIndex: (time: number) => time === stats.time ? 2 : undefined },
      timeScale: { barSpacing: 24, indexToX: (index: number) => index * 24 + 154 },
    } as any);
    expect(labels).toContainEqual({ text: '12.3', x: 202, y: 39 });
    expect(labels).toContainEqual({ text: 'Total Volume', x: 5, y: 39 });
    expect(cells).toContainEqual({ x: 190, y: 31, width: 23, height: 17, color: 'rgb(128, 128, 128)' });
    expect(pane.hoverSummary(60, 202, 39)).toMatchObject({ hoveredRow: 'volume', time: 60, units: 'btc', rows: [{ key: 'volume', value: 12.345 }, { key: 'delta', value: -3.655 }, { key: 'trades', value: null }] });
    expect(pane.hoverSummary(60, 100, 39)).toBeNull();
    expect(pane.hoverSummary(60, 202, 10)).toBeNull();
    expect(pane.hoverSummary(120, 202, 39)).toBeNull();
    expect(pane.tooltip(60)).toContain('Total Volume  12.3');
    expect(pane.tooltip(60)).toContain('Delta  -3.7');
    expect(pane.tooltip(60)).toContain('Trades  —');
    expect(pane.tooltip(61)).toBeNull();
    expect(pane.diagnostics()).toMatchObject({ mounted: true, rows: ['volume', 'delta', 'trades'], units: 'btc', statsBars: 1 });
    const outlines: number[][] = [];
    ctx.strokeRect = (...args: number[]) => outlines.push(args);
    pane.setSettings(['delta', 'trades'], 'btc', true);
    pane.setStats([{ ...stats, time: 60, delta: -3 }, { ...stats, time: 120, delta: -8 }, { ...stats, time: 180, delta: -3 }]);
    pane.draw(ctx, { dpr: 1, theme: { background: '#090909', axisText: '#858585', upColor: '#58a65c', downColor: '#ad5858' }, plotWidth: 400, plotHeight: 100,
      dataLayer: { timeToIndex: (time: number) => time / 60 }, timeScale: { barSpacing: 50, indexToX: (index: number) => 150 + index * 50 } } as any);
    expect(outlines).toEqual([[175.5, 30.5, 49, 17], [275.5, 30.5, 49, 17]]);
    expect(pane.diagnostics().highlightHighest).toBe(true);
    expect(requestUpdate).toHaveBeenCalled();
  });

  it('reassesses only candidates whose pair or reference window changed', () => {
    const pane = new FootprintTotalsPane('totals');
    pane.setSettings(['delta'], 'btc', false, flipPresentation());
    const summaries = Array.from({ length: 60 }, (_, index) => flipSummary(index * 60,
      index < 20 ? index + 1 : index === 20 ? -21 : 30));
    pane.setAnalysisSummaries(summaries);
    const initial = (pane.diagnostics() as any).deltaFlip.analysisEvaluations;
    expect((pane.diagnostics() as any).deltaFlip.highlighted).toBe(1);
    expect((pane as any).deltaFlips.get(1260)).toMatchObject({ strength: 2, strengthBand: 'strong' });
    pane.setAnalysisSummaries(summaries);
    expect((pane.diagnostics() as any).deltaFlip.analysisEvaluations).toBe(initial);
    pane.setSettings(['delta'], 'btc', true, flipPresentation());
    expect((pane.diagnostics() as any).deltaFlip.analysisEvaluations).toBe(initial);
    const baselineAfterPairs = (pane.diagnostics() as any).deltaFlip.baselineEvaluations;
    const pairRevision = summaries.map(summary => ({ ...summary }));
    pairRevision[21] = { ...pairRevision[21]!, revision: 2, delta: 31 };
    pane.setAnalysisSummaries(pairRevision);
    expect((pane.diagnostics() as any).deltaFlip.baselineEvaluations).toBe(baselineAfterPairs);
    const evaluationsAfterPairRevision = (pane.diagnostics() as any).deltaFlip.analysisEvaluations;
    const corrected = pairRevision.map(summary => ({ ...summary }));
    corrected[0] = { ...corrected[0]!, revision: 2, delta: 100 };
    pane.setAnalysisSummaries(corrected);
    const afterCorrection = (pane.diagnostics() as any).deltaFlip.analysisEvaluations;
    expect(afterCorrection).toBeGreaterThan(initial);
    expect(afterCorrection - evaluationsAfterPairRevision).toBeLessThanOrEqual(22);
    expect((pane.diagnostics() as any).deltaFlip.baselineEvaluations).toBe(baselineAfterPairs + 2);
    expect((pane as any).deltaFlips.get(1260)).toMatchObject({ strength: 21 / 11.5, strengthBand: 'medium' });
  });

  it('keeps scores stable across visible slices and exposes missing context after retention eviction', () => {
    const pane = new FootprintTotalsPane('totals');
    pane.setSettings(['delta'], 'btc', false, flipPresentation());
    const summaries = Array.from({ length: 22 }, (_, index) => flipSummary(index * 60, index < 20 ? 20 : index === 20 ? -40 : 60));
    pane.setAnalysisSummaries(summaries);
    expect((pane as any).deltaFlips.get(1260)).toMatchObject({ strength: 2, strengthBand: 'strong' });
    pane.setStats([{ ...stats, time: 1260, delta: 60 }]);
    pane.setStats([{ ...stats, time: 1260, delta: 60 }, { ...stats, time: 1320, delta: 20 }]);
    expect((pane as any).deltaFlips.get(1260)).toMatchObject({ strength: 2, strengthBand: 'strong' });
    pane.setAnalysisSummaries([...summaries, flipSummary(1320, 20), flipSummary(1380, 20)]);
    expect((pane as any).deltaFlips.get(1260)).toMatchObject({ strength: 2, strengthBand: 'strong' });
    pane.setAnalysisSummaries(summaries.slice(1));
    expect((pane as any).deltaFlips.get(1260)).toMatchObject({ strength: null, strengthBand: 'unavailable', unavailableReason: 'insufficient-history' });
  });

  it('draws graded and dashed live borders within the table and preserves highest markers', () => {
    const pane = new FootprintTotalsPane('totals');
    pane.setSettings(['volume', 'delta'], 'btc', true, flipPresentation({ target: 'whole-column' }));
    const history = Array.from({ length: 22 }, (_, index) => flipSummary(index * 60, index < 20 ? 20 : index === 20 ? -40 : 60));
    pane.setAnalysisSummaries(history);
    pane.setStats([{ ...stats, time: 1260, volume: 12, delta: 60 }]);
    const strokes: Array<{ rect: number[]; width: number; dash: number[]; color: string }> = [];
    const fills: number[][] = [], actions: Array<{ kind: string; values: number[] }> = [];
    let lineWidth = 1, strokeStyle = '', dash: number[] = [];
    const ctx: any = { save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, fillRect(...args: number[]) { fills.push(args); actions.push({ kind: 'fill', values: args }); }, moveTo() {}, lineTo() {}, stroke() {},
      strokeRect(...rect: number[]) { strokes.push({ rect, width: lineWidth, dash: [...dash], color: strokeStyle }); actions.push({ kind: 'strokeRect', values: rect }); },
      fillText() {}, measureText(text: string) { return { width: text.length * 5 }; },
      set fillStyle(_value: string) {}, set globalAlpha(_value: number) {}, set font(_value: string) {}, set textBaseline(_value: string) {}, set textAlign(_value: string) {},
      set strokeStyle(value: string) { strokeStyle = value; }, get lineWidth() { return lineWidth; }, set lineWidth(value: number) { lineWidth = value; }, setLineDash(value: number[]) { dash = value; } };
    const rc: any = { dpr: 1, theme: { background: '#111111', axisText: '#eeeeee', grid: '#333333', upColor: '#55aa66', downColor: '#dd5555' },
      plotWidth: 300, plotHeight: 100, dataLayer: { timeToIndex: (time: number) => time === 1260 ? 1 : undefined }, timeScale: { barSpacing: 24, indexToX: () => 190 } };
    pane.draw(ctx, rc);
    expect(strokes.filter(stroke => stroke.color.startsWith('rgb('))).toHaveLength(1);
    expect(strokes.find(stroke => stroke.color.startsWith('rgb('))).toMatchObject({ width: 1, dash: [], rect: [178.5, 31.5, 22, 34] });
    expect(fills.some(([x, y, width, height]) => x === 197 && y === 50 && width === 3 && height === 3)).toBe(true);
    const lastCellFill = actions.findIndex(action => action.kind === 'fill' && action.values[0] === 178 && action.values[1] === 49);
    const columnOutline = actions.findIndex(action => action.kind === 'strokeRect' && action.values[0] === 178.5);
    expect(columnOutline).toBeGreaterThan(lastCellFill);

    const live = history.map(summary => ({ ...summary }));
    live[21] = flipSummary(1260, 60, { coverage: 'partial', ended: false, completionSource: 'unknown', previewEligible: true,
      coverageEvidence: { provenance: 'direct-feed', fromMs: 1_260_000, toMs: 1_320_000, validated: true, complete: false,
        confirmedFromMs: 0, confirmedToMs: 1_290_000, gapCount: 0, nonTailGapCount: 0, unconfirmedTailFromMs: null } });
    pane.setSettings(['volume', 'delta'], 'btc', true, flipPresentation());
    pane.setAnalysisSummaries(live);
    strokes.length = 0; fills.length = 0; actions.length = 0;
    pane.draw(ctx, { ...rc, timeScale: { ...rc.timeScale, barSpacing: 2 } });
    expect(strokes.find(stroke => stroke.dash.length)?.dash).toEqual([3, 2]);
    expect(strokes.find(stroke => stroke.dash.length)?.width).toBeLessThanOrEqual(1);
    expect(fills.some(([, , width, height]) => width === height && width <= 3)).toBe(false);
  });
});


describe('delta flip pulse overlay', () => {
  it('pulses solid and dashed highlights without repainting values and stops offscreen or under reduced motion', () => {
    let time = 0, reduced = false;
    const pane = new FootprintTotalsPane('pulse', () => reduced, () => time);
    pane.setSettings(['delta'], 'btc', false, flipPresentation());
    const history = Array.from({ length: 22 }, (_, i) => flipSummary(i * 60, i < 20 ? 20 : i === 20 ? -40 : 60));
    pane.setAnalysisSummaries(history); pane.setStats([{ ...stats, time: 1260, delta: 60 }]);
    let dash: number[] = [], fills = 0, labels = 0;
    const strokes: Array<{ alpha: number; dash: number[] }> = [];
    const canvas: any = { globalAlpha: 1, save() {}, restore() {},
      measureText: () => ({ width: 10 }), setLineDash(value: number[]) { dash = [...value]; },
      fillRect() { fills++; }, fillText() { labels++; },
      strokeRect() { strokes.push({ alpha: this.globalAlpha, dash: [...dash] }); },
    };
    const ctx = new Proxy(canvas, { get: (target, key) => key in target ? target[key] : () => {} });
    const rc: any = { dpr: 1, plotWidth: 400, plotHeight: 70,
      theme: { background: '#090909', axisText: '#858585', upColor: '#58a65c', downColor: '#ad5858' },
      timeScale: { barSpacing: 40, indexToX: () => 220 }, dataLayer: { timeToIndex: () => 0 } };
    pane.draw(ctx, rc); strokes.length = 0; fills = 0; labels = 0;
    pane.highlightOverlay.draw(ctx, rc);
    const dim = strokes[0]!.alpha;
    expect(strokes[0]!.dash).toEqual([]); expect(pane.needsAnimationFrame).toBe(true);
    time = 1600; strokes.length = 0; pane.highlightOverlay.draw(ctx, rc);
    expect(strokes[0]!.alpha).toBeGreaterThan(dim);
    expect(strokes[0]!.alpha).toBeLessThan(.6);
    expect(fills).toBe(0); expect(labels).toBe(0);
    const live = history.slice();
    live[21] = flipSummary(1260, 60, { coverage: 'partial', ended: false, completionSource: 'unknown', previewEligible: true,
      coverageEvidence: { ...history[21]!.coverageEvidence, complete: false, confirmedToMs: 1290000 } });
    pane.setAnalysisSummaries(live); pane.draw(ctx, rc); strokes.length = 0;
    pane.highlightOverlay.draw(ctx, rc); expect(strokes[0]!.dash).toEqual([3, 2]);
    reduced = true; pane.highlightOverlay.draw(ctx, rc); expect(pane.needsAnimationFrame).toBe(false);
    reduced = false; pane.draw(ctx, { ...rc, timeScale: { ...rc.timeScale, indexToX: () => -1000 } });
    strokes.length = 0; pane.highlightOverlay.draw(ctx, rc);
    expect(strokes).toEqual([]); expect(pane.needsAnimationFrame).toBe(false);
    pane.draw(ctx, rc); pane.setSettings(['delta'], 'btc', false, flipPresentation({ enabled: false }));
    pane.highlightOverlay.draw(ctx, rc); expect(pane.needsAnimationFrame).toBe(false);
    pane.detached(); expect(pane.needsAnimationFrame).toBe(false);
  });
});

it('highlights Total Volume by UTC price extremes rather than volume, and can turn it off', () => {
  const pane = new FootprintTotalsPane('day-extremes');
  const day = Date.parse('2026-12-02T00:00:00Z') / 1000;
  pane.setSettings(['volume'], 'btc');
  pane.setCandles([{ time: day, high: 130, low: 100 }, { time: day + 60, high: 120, low: 80 }, { time: day + 120, high: 110, low: 90 }]);
  pane.setStats([{ ...stats, time: day, volume: 1 }, { ...stats, time: day + 60, volume: 999 }, { ...stats, time: day + 120, volume: 2 }]);
  const fills: Array<{ x: number; y: number; color: string }> = [];
  const ctx: any = { fillStyle: '', save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, moveTo() {}, lineTo() {}, stroke() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 5 }),
    fillRect(x: number, y: number) { fills.push({ x, y, color: this.fillStyle }); } };
  const rc: any = { dpr: 1, plotWidth: 350, plotHeight: 70, theme: { background: '#111111', axisText: '#eeeeee', upColor: '#55aa66', downColor: '#dd5555' },
    dataLayer: { timeToIndex: (time: number) => (time - day) / 60 }, timeScale: { barSpacing: 30, indexToX: (index: number) => 180 + index * 30 } };
  pane.draw(ctx, rc);
  expect(fills).toContainEqual({ x: 165, y: 31, color: '#55aa66' });
  expect(fills).toContainEqual({ x: 195, y: 46, color: '#dd5555' });
  expect(fills.some(cell => cell.x === 225 && ['#55aa66', '#dd5555'].includes(cell.color))).toBe(false);
  expect(pane.hoverSummary(day, 180, 39)?.dayExtreme).toMatchObject({ high: true, low: false, dayHigh: 130 });
  pane.setCandles([{ time: day, high: 130, low: 80 }]); fills.length = 0; pane.draw(ctx, rc);
  expect(fills).toContainEqual({ x: 165, y: 31, color: '#55aa66' });
  expect(fills).toContainEqual({ x: 165, y: 46, color: '#dd5555' });
  expect(pane.hoverSummary(day, 180, 39)?.dayExtreme).toMatchObject({ high: true, low: true });
  pane.setSettings(['volume'], 'btc', false, undefined, false); fills.length = 0; pane.draw(ctx, rc);
  expect(fills.some(cell => ['#55aa66', '#dd5555'].includes(cell.color))).toBe(false);
  expect(pane.hoverSummary(day, 180, 39)?.dayExtreme).toBeNull();
});

for(const [previous,current] of [[-5,8],[-30,30],[-40,60]]) for(const dpr of [1,1.25,2]) it(`aligns the flip base and pulse to the same cell at DPR ${dpr}, pair ${previous}/${current}`,()=>{
 const pane=new FootprintTotalsPane('aligned');pane.setSettings(['delta'],'btc',false,flipPresentation());
 pane.setAnalysisSummaries(Array.from({length:22},(_,i)=>flipSummary(i*60,i<20?20:i===20?previous!:current!)));
 pane.setStats([{...stats,time:1260,delta:current!}]);
 const strokes:number[][]=[];let lineWidth=1;
 const canvas:any={globalAlpha:1,save(){},restore(){},measureText:()=>({width:10}),fillRect(){},fillText(){},setLineDash(){},
  get lineWidth(){return lineWidth;},set lineWidth(value:number){lineWidth=value;},strokeRect(...rect:number[]){strokes.push([...rect,lineWidth]);}};
 const ctx=new Proxy(canvas,{get:(target,key)=>key in target?target[key]:()=>{}});
 const rc:any={dpr,plotWidth:400,plotHeight:70,theme:{background:'#090909',axisText:'#858585',upColor:'#58a65c',downColor:'#ad5858'},timeScale:{barSpacing:40.3,indexToX:()=>220.25},dataLayer:{timeToIndex:()=>0}};
 pane.draw(ctx,rc);const base=strokes.at(-1)!;strokes.length=0;pane.highlightOverlay.draw(ctx,rc);
 expect(strokes).toEqual([base]);
 expect(base[4]).toBe(Math.max(1,Math.round(dpr)));
 const [x,y,width,height,stroke]=base;
 for(const edge of [x!-stroke!/2,y!-stroke!/2,x!+width!+stroke!/2,y!+height!+stroke!/2])expect(Number.isInteger(edge)).toBe(true);
});
