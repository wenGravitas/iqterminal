import { describe, expect, it } from 'vitest';
import { assertSettingsSchema, changedSettings, settingsImpact, validateSettingsFields, type ChartSettingField } from '../src/settings/schema';
import { drawingSettingsAdapter } from '../src/settings/drawing-adapter';
import { dailyVwapFields } from '../src/settings/indicator-schemas';
import type { Drawing } from 'openalgo-charts/draw';
describe('shared settings contracts', () => {
  it('classifies only changed fields and fails closed for unknown keys', () => {
    expect(settingsImpact(dailyVwapFields, ['lineColor'])).toBe('render');
    expect(settingsImpact(dailyVwapFields, ['lineColor', 'source'])).toBe('compute');
    expect(settingsImpact(dailyVwapFields, ['unknown'])).toBe('lifecycle');
    expect(changedSettings({ rows: ['a'], width: 1 }, { rows: ['a'], width: 2 })).toEqual(['width']);
  });
  it('rejects unsafe schemas and validates bounds and conditional controls', () => {
    const field: ChartSettingField = { key: 'width', label: 'Width', tab: 'Style', kind: 'number', impact: 'render', min: 1, max: 4, integer: true };
    expect(() => assertSettingsSchema([field, field])).toThrow();
    expect(() => assertSettingsSchema([{ ...field, key: '__proto__.x' }])).toThrow();
    for (const width of [0, 5, NaN, 1.5]) expect(validateSettingsFields([field], { width }).size).toBe(1);
    expect(validateSettingsFields([{ ...field, visible: () => false }], {}).size).toBe(0);
    expect(validateSettingsFields([field], { width: 2 }).size).toBe(0);
  });
  it('keeps drawing identity, geometry and authored text out of a style patch', () => {
    const drawing = { id: 'd', tool: 'horizontal-line', space: 'data', points: [{ time: 123, price: 456 }], style: { color: '#123456' }, text: { value: 'my text' }, props: {} } as Drawing;
    const adapter = drawingSettingsAdapter(drawing);
    const patch = adapter.patch({ ...adapter.values, 'style.color': '#abcdef' }, ['style.color']);
    expect(patch.points).toBeUndefined(); expect(patch).not.toHaveProperty('id');
    expect(patch.text?.value).toBeUndefined(); expect(patch.style?.color).toBe('#abcdef');
    expect(drawing.points).toEqual([{ time: 123, price: 456 }]);
  });
});

it('every exposed drawing has valid effective defaults without a migration write', () => {
  for (const tool of ['horizontal-line', 'horizontal-ray', 'trend-line', 'rectangle', 'fib-retracement', 'text', 'callout', 'long-position', 'short-position', 'date-range', 'price-range', 'arrow', 'path', 'brush', 'fixed-range-volume-profile']) {
    const drawing: Drawing = { id: tool, tool, points: [{ time: 100, price: 100 }], style: {}, paneIndex: 0, zIndex: 0 };
    const adapter = drawingSettingsAdapter(drawing);
    expect([...validateSettingsFields(adapter.fields, adapter.values)], tool).toEqual([]);
  }
});
