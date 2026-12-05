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
    expect(intervals.filter(i => timeframeAllowed(migrated, i))).toEqual(['5m', '15m', '30m', '1h']);
    const independent = allTimeframes(); independent.groups.minutes.max = 15; independent.groups.hours.min = 4;
    independent.groups.days.enabled=false;independent.groups.weeks.enabled=false;independent.groups.months.enabled=false;
    expect(intervals.filter(i => timeframeAllowed(independent, i))).toEqual(['1m', '5m', '15m', '4h']);
    expect(timeframeAllowed(independent, '1w')).toBe(false);
  });
  it('validates groups and shortcut semantics without string ordering', () => {
    const model = allTimeframes(); model.groups.minutes.min = 15; model.groups.minutes.max = 1;
    expect(() => parseTimeframeVisibility(model)).toThrow('range');
    expect(() => parseTimeframeVisibility({ version: 2 })).toThrow();
    expect(intervals.filter(i => timeframeAllowed(timeframeShortcut('lower', '1h'), i))).toEqual(['1m', '5m', '15m', '30m', '1h']);
    expect(intervals.filter(i => timeframeAllowed(timeframeShortcut('current', '4h'), i))).toEqual(['4h']);
    expect(timeframeAllowed(timeframeShortcut('intraday', '1m'), '1d')).toBe(false);
    expect(intervals.some(i => timeframeAllowed(legacyTimeframes({ from: '2w' }), i))).toBe(false);
  });
  it('supports arbitrary periods, calendar units and independent trend reversal eligibility',()=>{
    const all=allTimeframes();for(const interval of ['7s','7m','20m','45m','12h','2d','3w','2M'])expect(timeframeAllowed(all,interval)).toBe(true);
    const reversal={version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'} as const;
    expect(timeframeAllowed(all,reversal)).toBe(true);all.trendReversal=false;expect(timeframeAllowed(all,reversal)).toBe(false);
    const only=timeframeShortcut('current','7m');expect(timeframeAllowed(only,'7m')).toBe(true);expect(timeframeAllowed(only,'5m')).toBe(false);expect(timeframeAllowed(only,'1M')).toBe(false);
    expect(timeframeAllowed(timeframeShortcut('current',reversal),reversal)).toBe(true);expect(timeframeAllowed(timeframeShortcut('current',reversal),'1m')).toBe(false);
    expect(timeframeAllowed(timeframeShortcut('lower','1h'),'60m')).toBe(true);expect(timeframeAllowed(timeframeShortcut('lower','1h'),'61m')).toBe(false);
    expect(timeframeAllowed(timeframeShortcut('higher','1h'),'59m')).toBe(false);expect(timeframeAllowed(timeframeShortcut('higher','1h'),'60m')).toBe(true);
    expect(timeframeAllowed(timeframeShortcut('lower','2M'),'1M')).toBe(true);expect(timeframeAllowed(timeframeShortcut('lower','2M'),'30d')).toBe(false);
    expect(parseTimeframeVisibility(JSON.parse(JSON.stringify(only)))).toEqual(only);
    expect(timeframeAllowed(all,'0m')).toBe(false);expect(timeframeAllowed(all,'1000001m')).toBe(false);
  });
  it('migrates full legacy defaults and preserves explicit legacy restrictions without mutation',()=>{
    const legacy={version:1,groups:{minutes:{enabled:true,min:1,max:15},hours:{enabled:true,min:1,max:4}}};
    expect(parseTimeframeVisibility(legacy)).toEqual(allTimeframes());
    legacy.groups.hours.enabled=false;legacy.groups.minutes.min=5;
    const before=structuredClone(legacy),restricted=parseTimeframeVisibility(legacy);
    expect(timeframeAllowed(restricted,'7m')).toBe(true);expect(timeframeAllowed(restricted,'20m')).toBe(false);expect(timeframeAllowed(restricted,'1d')).toBe(false);expect(restricted.trendReversal).toBe(false);expect(legacy).toEqual(before);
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
