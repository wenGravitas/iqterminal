import { describe, expect, it } from 'vitest';
import { TSIZE_DEFAULT_BOUNDARIES, tsizeAccumulate, tsizeAdd, tsizeBoundaries, tsizeBucket, tsizeEmptyMinute, tsizeNotional, tsizeTotals } from '../src/trade-size/core';
describe('Trade Size exact classification and aggregation', () => {
  it('uses inclusive lower boundaries, exclusive upper boundaries and an open final group', () => {
    const b = tsizeBoundaries();
    expect(tsizeBucket('0.00000001', b)).toBe(0);
    for (const [index, value] of TSIZE_DEFAULT_BOUNDARIES.entries()) {
      expect(tsizeBucket(tsizeAdd(value, '0.00000001', true), b)).toBe(index);
      expect(tsizeBucket(value, b)).toBe(index + 1);
    }
    expect(tsizeBucket('1000000000000', b)).toBe(6);
  });
  it('preserves exact decimal notional and explicit base/linear/inverse contract multipliers', () => {
    const trade = { executionId: 'one', timeMs: 1, side: 'buy' as const, priceText: '9999.99999999', quantityText: '1' };
    expect(tsizeNotional(trade, { kind: 'base' })).toBe('9999.99999999');
    expect(tsizeNotional({ ...trade, priceText: '50000', quantityText: '20' }, { kind: 'linear-contracts', basePerContract: '0.001' })).toBe('1000');
    expect(tsizeNotional({ ...trade, quantityText: '20' }, { kind: 'inverse-contracts', quotePerContract: '100' })).toBe('2000');
    expect(() => tsizeNotional({ ...trade, quoteNotionalText: '10000' }, { kind: 'base' })).toThrow(/conflicts/);
    expect(() => tsizeNotional(trade, { kind: 'base', multiplier: '0' })).toThrow();
    expect(() => tsizeNotional({ ...trade, priceText: undefined }, { kind: 'base' })).toThrow();
  });
  it('preserves all buy/sell volume, delta and published-event counts before presentation filters', () => {
    const minute = tsizeEmptyMinute(60_000), b = tsizeBoundaries();
    tsizeAccumulate(minute, 'buy', '9999.99999999', b); tsizeAccumulate(minute, 'sell', '10000', b);
    tsizeAccumulate(minute, 'buy', '300000.00000001', b);
    expect(tsizeTotals(minute.cells)).toEqual({ buy: '310000', sell: '10000', buyCount: 2, sellCount: 1, volume: '320000', delta: '300000', count: 3 });
    expect(tsizeAdd('10000.01', '0.01', true)).toBe('10000');
    expect(tsizeAdd('0', '10000.01', true)).toBe('-10000.01');
  });
  it('accepts exact custom boundaries and rejects unordered, invalid or unbounded configurations', () => {
    const b = ['0.01', '0.02', '1', '100', '1000', '10000'];
    expect(tsizeBoundaries(b)).toEqual(b); expect(tsizeBucket('0.02', b)).toBe(2);
    for (const invalid of [[], [1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], [1, 2, 2, 4, 5, 6], [6, 5, 4, 3, 2, 1], ['1e2', 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, Infinity], [1, 2, 3, 4, 5, 1e13]]) expect(() => tsizeBoundaries(invalid)).toThrow();
  });
});
