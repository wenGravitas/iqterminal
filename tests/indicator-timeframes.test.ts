import { describe, expect, it } from 'vitest';
import { effectiveIndicator, indicatorTimeframeAllowed, nativeInstance, nativeDefinition, validateInstances, IndicatorLifecycle } from '../src/indicators/model';
import { timeframeShortcut } from '../src/settings/timeframe-visibility';
import { representativeIndicatorSchema } from '../src/settings/indicator-schemas';
import { assertSettingsSchema, validateSettingsFields } from '../src/settings/schema';

describe('indicator timeframe state', () => {
  it('keeps manual visibility and identity while switching effective visibility', () => {
    const source = { ...nativeInstance('native.daily-vwap', { ...nativeDefinition('native.daily-vwap')!.defaults }), timeframes: timeframeShortcut('current', '5m') };
    expect(effectiveIndicator(source, '1h')).toMatchObject({ instanceId: source.instanceId, visible: false });
    expect(effectiveIndicator(source, '5m')).toBe(source);
    expect(source.visible).toBe(true);
    expect(effectiveIndicator({ ...source, visible: false }, '5m').visible).toBe(false);
    expect(validateInstances([source])[0]?.timeframes).toEqual(source.timeframes);
  });
  it('preserves legacy visibility and fails closed on malformed restrictions', () => {
    const source = nativeInstance('native.daily-vwap', { ...nativeDefinition('native.daily-vwap')!.defaults });
    expect(indicatorTimeframeAllowed(source, '1h')).toBe(true);
    const invalid = validateInstances([{ ...source, timeframes: { version: 99 } }])[0]!;
    expect(invalid.instanceId).toBe(source.instanceId);
    expect(invalid.visible).toBe(true);
    expect(indicatorTimeframeAllowed(invalid, '1m')).toBe(false);
    expect(indicatorTimeframeAllowed(invalid, '4h')).toBe(false);
    expect(indicatorTimeframeAllowed(invalid,{version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'})).toBe(false);
  });
  it('uses the incumbent lifecycle handle without destroying persisted instances', () => {
    const source = { ...nativeInstance('native.daily-vwap', { ...nativeDefinition('native.daily-vwap')!.defaults }), timeframes: timeframeShortcut('current', '5m') };
    const events: string[] = [];
    const lifecycle = new IndicatorLifecycle(() => { events.push('create'); return { updateSettings: () => {}, setVisible: visible => { events.push(String(visible)); }, dispose: () => { events.push('dispose'); } }; }, () => {});
    for (const interval of ['5m', '1h', '5m', '4h', '5m']) lifecycle.reconcile([effectiveIndicator(source, interval)]);
    expect(events).toEqual(['create', 'false', 'true', 'false', 'true']);
  });
});

it('migrated indicator schemas validate factory and normalized settings', () => {
  for (const id of ['native.daily-vwap', 'native.footprint-totals', 'native.tpo', 'native.order-walls', 'native.net-longs-shorts-estimated', 'native.orderbook-heatmap', 'native.liquidation-map', 'native.effort-result']) {
    const adapter = representativeIndicatorSchema(id)!;
    assertSettingsSchema(adapter.fields);
    expect([...validateSettingsFields(adapter.fields, adapter.defaults)], id).toEqual([]);
    expect([...validateSettingsFields(adapter.fields, adapter.normalize(adapter.defaults))], id).toEqual([]);
  }
});

it('advanced schemas retain supported settings and validate their defaults', async () => {
  const { advancedIndicatorSchema } = await import('../src/settings/advanced-indicator-schemas');
  for (const id of ['native.multi-venue-cvd', 'native.market-conditions', 'native.liquidations', 'native.trade-bubbles', 'native.chart-journal']) {
    const definition = nativeDefinition(id)!;
    const adapter = advancedIndicatorSchema(id, definition.defaults)!;
    expect(adapter, id).toBeDefined(); assertSettingsSchema(adapter.fields);
    expect([...validateSettingsFields(adapter.fields, adapter.defaults)], id).toEqual([]);
    expect([...validateSettingsFields(adapter.fields, adapter.normalize(adapter.defaults))], id).toEqual([]);
  }
});

it('CVD inherited colours stay inherited and explicit overrides survive unrelated edits', async () => {
  const { advancedIndicatorSchema } = await import('../src/settings/advanced-indicator-schemas');
  const adapter = advancedIndicatorSchema('native.multi-venue-cvd', {})!;
  const values = adapter.normalize({ colors: { total: '#123456' } });
  expect(adapter.normalize({ ...values, totalWidth: 3 }).colors).toEqual({ total: '#123456' });
  expect(adapter.normalize({ ...values, 'color:total': '' }).colors).toEqual({});
});

it('ordinary registrations use declared presentation without a custom dialog', async () => {
  const { registeredIndicatorSchema } = await import('../src/settings/registered-indicator-schema');
  const original = nativeDefinition('native.daily-vwap')!;
  const adapter = registeredIndicatorSchema({ ...original, defaults: { plot: { color: '#123456' }, length: 5 }, settingsSchema: [
    { key: 'plot.color', label: 'Plot colour', kind: 'color', defaultValue: '#123456', presentation: { kind: 'color', tab: 'Style', impact: 'render' } },
    { key: 'length', label: 'Length', kind: 'number', defaultValue: 5, presentation: { kind: 'number', tab: 'Inputs', impact: 'compute', min: 1, max: 100 } },
  ] })!;
  expect(adapter.normalize({ 'plot.color': '#654321', length: 10 }).plot).toEqual({ color: '#654321' });
  expect([...validateSettingsFields(adapter.fields, adapter.defaults)]).toEqual([]);
});
