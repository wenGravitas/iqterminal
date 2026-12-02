import { describe, expect, it } from 'vitest';
import { allTimeframes, legacyTimeframes, parseTimeframeVisibility, timeframeAllowed, timeframeShortcut } from '../src/settings/timeframe-visibility';
import { intervals } from '../src/feed/protocol';
import { drawingSettingsAdapter } from '../src/settings/drawing-adapter';
import { captureIQDrawingTemplateSettings, IQDrawingTemplateRepository, createMemoryDrawingTemplateStorage } from '../src/chart/drawing-templates';
import type { Drawing } from 'openalgo-charts/draw';
describe('independent timeframe groups', () => {
  it('preserves unrestricted legacy objects and inclusive bounds', () => {
    for (const i of intervals) expect(timeframeAllowed(undefined, i)).toBe(true);
    const migrated = legacyTimeframes({ from: '5m', to: '1h' });
    expect(intervals.filter(i => timeframeAllowed(migrated, i))).toEqual(['5m', '15m', '1h']);
    const independent = allTimeframes(); independent.groups.minutes.max = 15; independent.groups.hours.min = 4;
    expect(intervals.filter(i => timeframeAllowed(independent, i))).toEqual(['1m', '5m', '15m', '4h']);
    expect(timeframeAllowed(independent, '1w')).toBe(false);
  });
  it('validates groups and shortcut semantics without string ordering', () => {
    const model = allTimeframes(); model.groups.minutes.min = 15; model.groups.minutes.max = 1;
    expect(() => parseTimeframeVisibility(model)).toThrow('range');
    expect(() => parseTimeframeVisibility({ version: 2 })).toThrow();
    expect(intervals.filter(i => timeframeAllowed(timeframeShortcut('lower', '1h'), i))).toEqual(['1m', '5m', '15m', '1h']);
    expect(intervals.filter(i => timeframeAllowed(timeframeShortcut('current', '4h'), i))).toEqual(['4h']);
    expect(timeframeAllowed(timeframeShortcut('intraday', '1m'), '1d')).toBe(false);
    expect(intervals.some(i => timeframeAllowed(legacyTimeframes({ from: '2w' }), i))).toBe(false);
  });
  it('keeps manual hiding independent and round trips template groups', () => {
    const drawing = { id: 'd', paneIndex: 0, zIndex: 0, tool: 'horizontal-line', points: [{ time: 123, price: 456 }], style: {}, visible: false, props: { iqterminalTimeframes: timeframeShortcut('current', '4h') } } as Drawing;
    const adapter = drawingSettingsAdapter(drawing), patch = adapter.patch({ ...adapter.values, timeframes: allTimeframes() }, ['timeframes']);
    expect(patch).not.toHaveProperty('visible'); expect(patch.points).toBeUndefined(); expect(patch.intervals).toBeNull();
    const storage = createMemoryDrawingTemplateStorage(), repository = new IQDrawingTemplateRepository(storage);
    repository.saveTemplate('Restricted', drawing.tool, captureIQDrawingTemplateSettings(drawing));
    const saved = new IQDrawingTemplateRepository(storage).load().templates[0]!;
    expect(saved.visibility.visible).toBe(false); expect(saved.visibility.timeframes).toEqual(drawing.props!.iqterminalTimeframes);
  });
});
