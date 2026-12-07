import { describe, expect, it } from 'vitest';
import { restoreValue } from '../src/layout';

describe('layout persistence', () => {
  it('preserves valid versioned aggregation while rejecting unsupported saved versions',()=>{
    const aggregation={version:1,kind:'time',period:7,unit:'minute'};
    const layout={grid:{},panels:{'chart-aggregation':{id:'chart-aggregation',contentComponent:'candle',params:{venue:'binance',interval:'1m',type:'candle',aggregation}}}};
    expect(restoreValue(JSON.stringify({version:12,layout}))).toEqual(layout);
    aggregation.version=2;expect(restoreValue(JSON.stringify({version:12,layout}))).toBeNull();
  });
  it('restores the installation Alerts widget without storing definitions or credentials in layout params', () => {
    const layout={grid:{},panels:{'global-alerts':{id:'global-alerts',contentComponent:'global-alerts',params:{}}}};
    expect(restoreValue(JSON.stringify({version:12,layout}))).toEqual(layout);
    expect(restoreValue(JSON.stringify({version:11,layout}))).toBeNull();
    expect(restoreValue(JSON.stringify({version:12,layout:{...layout,panels:{'global-alerts':{...layout.panels['global-alerts'],params:{alerts:[]}}}}}))).toBeNull();
  });
  it('restores the singleton account planner with public-empty layout params only', () => {
    const layout = { grid: {}, panels: { 'trading-accounts': { id: 'trading-accounts', contentComponent: 'trading-foundation', params: {} } } };
    expect(restoreValue(JSON.stringify({ version: 11, layout }))).toEqual(layout);
    expect(restoreValue(JSON.stringify({ version: 10, layout }))).toBeNull();
    layout.panels['trading-accounts'].params = { token: 'never-layout-data' };
    expect(restoreValue(JSON.stringify({ version: 11, layout }))).toBeNull();
  });
  const layoutFor = (params: unknown) => ({
    grid: {},
    panels: {
      'hyperliquid-trading': {
        id: 'hyperliquid-trading',
        contentComponent: 'hyperliquid-trading',
        tabComponent: 'default',
        title: 'Trading · HL BTC',
        minimumHeight: 220,
        minimumWidth: 280,
        params,
      },
    },
  });

  it('restores the Dockview wire shape when undefined params are omitted by JSON serialization', () => {
    const saved = JSON.stringify({ version: 7, layout: layoutFor(undefined) });
    const wire = JSON.parse(saved);

    expect(wire.layout.panels['hyperliquid-trading']).not.toHaveProperty('params');
    expect(restoreValue(saved)).toEqual(wire.layout);
  });

  it('accepts only omitted or empty plain trading-panel params', () => {
    expect(restoreValue(JSON.stringify({ version: 7, layout: layoutFor({}) }))).toEqual(layoutFor({}));

    for (const params of [null, [], ['value'], 'malformed', { privateKey: 'not-a-key' }, { principal: 'not-a-principal' }]) {
      expect(restoreValue(JSON.stringify({ version: 7, layout: layoutFor(params) }))).toBeNull();
    }
  });

  it('restores the bounded trading activity and balance widgets and rejects mismatched or parameterized panels', () => {
    const views = ['account','positions', 'open-orders', 'order-history', 'trade-history'] as const;
    const ids = ['hyperliquid-account','hyperliquid-positions', 'hyperliquid-open-orders', 'hyperliquid-order-history', 'hyperliquid-trade-history'] as const;
    const panels = Object.fromEntries(views.map((view, index) => [ids[index], {
      id: ids[index], contentComponent: `hyperliquid-trading-${view}`, tabComponent: 'default', title: view, params: {},
    }]));
    const layout = { grid: {}, panels };
    expect(restoreValue(JSON.stringify({ version: 8, layout }))).toEqual(layout);
    expect(restoreValue(JSON.stringify({ version: 7, layout }))).toBeNull();

    const mismatched = structuredClone(layout);
    (mismatched.panels as Record<string, any>)['hyperliquid-positions'].contentComponent = 'hyperliquid-trading-open-orders';
    expect(restoreValue(JSON.stringify({ version: 8, layout: mismatched }))).toBeNull();
    const parameterized = structuredClone(layout);
    (parameterized.panels as Record<string, any>)['hyperliquid-positions'].params = { principal: '0xnot-layout-data' };
    expect(restoreValue(JSON.stringify({ version: 8, layout: parameterized }))).toBeNull();
  });

  it('restores one global journal widget without consuming a chart context slot', () => {
    const chartParams = { venue: 'binance', market: 'perpetual', interval: '1m', type: 'candle', studies: [] };
    const panels: Record<string, any> = Object.fromEntries(Array.from({ length: 8 }, (_, index) => {
      const id = `chart-${index + 1}`;
      return [id, { id, contentComponent: 'candle', tabComponent: 'compact-chart', title: 'Candles', params: chartParams }];
    }));
    panels['global-journal'] = { id: 'global-journal', contentComponent: 'global-journal', title: 'Journal', params: {} };
    const layout = { grid: {}, panels };
    expect(restoreValue(JSON.stringify({ version: 9, layout }))).toEqual(layout);
    const invalid = structuredClone(layout);
    invalid.panels['global-journal-2'] = { ...invalid.panels['global-journal'], id: 'global-journal-2' };
    expect(restoreValue(JSON.stringify({ version: 9, layout: invalid }))).toBeNull();
    const parameterized = structuredClone(layout);
    parameterized.panels['global-journal'].params = { draft: 'not layout data' };
    expect(restoreValue(JSON.stringify({ version: 9, layout: parameterized }))).toBeNull();
  });
});

describe('Jacktar Sound Lab layout persistence', () => {
  const layout = { grid: {}, panels: { 'sound-lab': { id: 'sound-lab', contentComponent: 'sound-lab', title: 'Sound Lab', params: {} } } };
  it('restores one singleton Sound Lab from version 13', () => {
    expect(restoreValue(JSON.stringify({ version: 13, layout }))).toEqual(layout);
    expect(restoreValue(JSON.stringify({ version: 12, layout }))).toBeNull();
  });
  it('rejects parameterized, duplicate or mismatched Sound Lab panels', () => {
    expect(restoreValue(JSON.stringify({ version: 13, layout: { ...layout, panels: { 'sound-lab': { ...layout.panels['sound-lab'], params: { preset: 'not-layout-data' } } } } }))).toBeNull();
    expect(restoreValue(JSON.stringify({ version: 13, layout: { ...layout, panels: { ...layout.panels, 'sound-lab-2': { ...layout.panels['sound-lab'], id: 'sound-lab-2' } } } }))).toBeNull();
    expect(restoreValue(JSON.stringify({ version: 13, layout: { ...layout, panels: { 'sound-lab': { ...layout.panels['sound-lab'], contentComponent: 'trade-ticker' } } } }))).toBeNull();
  });
});
