import { describe, expect, it } from 'vitest';
import { FootprintDayExtremes } from '../src/chart/footprint-day-extremes';
import { footprintTotalsSettings, DEFAULT_FOOTPRINT_TOTALS_SETTINGS } from '../src/indicators/model';
const day = Date.parse('2026-12-02T00:00:00Z') / 1000;
const bar = (time: number, high: number, low: number) => ({ time, high, low });
describe('Footprint Total Volume UTC day price extremes', () => {
  it('defaults on for new and saved settings and preserves an explicit off choice', () => {
    expect(DEFAULT_FOOTPRINT_TOTALS_SETTINGS.highlightUtcDayExtremes).toBe(true);
    expect(footprintTotalsSettings({ rows: ['volume'] }).highlightUtcDayExtremes).toBe(true);
    expect(footprintTotalsSettings(JSON.parse(JSON.stringify({ highlightUtcDayExtremes: false }))).highlightUtcDayExtremes).toBe(false);
  });
  it('uses UTC days and all loaded prices, with first-touch ties independent of input order', () => {
    const model = new FootprintDayExtremes();
    model.set([bar(day + 120, 120, 80), bar(day, 120, 100), bar(day - 60, 999, 1), bar(day + 60, 110, 80)]);
    expect(model.at(day)).toMatchObject({ high: true, low: false, day, dayHigh: 120, dayLow: 80 });
    expect(model.at(day + 60)).toMatchObject({ high: false, low: true });
    expect(model.at(day + 120)).toBeUndefined();
    expect(model.at(day - 60)).toMatchObject({ day: day - 86400, high: true, low: true });
    // A later visible bar is not promoted merely because the true first touch is offscreen.
    expect(model.at(day + 120)).toBeUndefined();
  });
  it('moves live extremes, retracts corrected highs/lows, and removes expired candles', () => {
    const model = new FootprintDayExtremes();
    model.set([bar(day, 120, 90), bar(day + 60, 110, 80)]);
    model.patch([bar(day + 60, 130, 70)], day);
    expect(model.at(day)).toBeUndefined();
    expect(model.at(day + 60)).toMatchObject({ high: true, low: true });
    model.patch([bar(day + 60, 115, 95)], day);
    expect(model.at(day)).toMatchObject({ high: true, low: true });
    model.patch([], day + 60);
    expect(model.at(day)).toBeUndefined();
    expect(model.at(day + 60)).toMatchObject({ high: true, low: true });
  });
  it('handles historical prepend followed by retention and invalidated prices without stale marks', () => {
    const model = new FootprintDayExtremes();
    model.set([bar(day + 60, 110, 90)]);
    model.patch([], day + 60);
    model.patch([bar(day, 120, 80)], day);
    expect(model.at(day)).toMatchObject({ high: true, low: true });
    model.patch([], day + 60);
    expect(model.at(day)).toBeUndefined();
    model.patch([bar(day + 60, NaN, 80)], day + 60);
    expect(model.at(day + 60)).toBeUndefined();
  });
});
it('assigns straddling event candles to each observed UTC day, retaining first logical touch for timestamp ties',()=>{
 const model=new FootprintDayExtremes();
 model.set([{time:1,utcDay:day,high:120,low:90},{time:1,utcDay:day+86400,high:110,low:80},{time:2,utcDay:day+86400,high:130,low:80}]);
 expect(model.at(1)).toMatchObject({source:'executions',high:true,low:true,days:[{day,high:true,low:true},{day:day+86400,high:false,low:true}]});
 expect(model.at(2)).toMatchObject({source:'executions',high:true,low:false});
 model.set([{time:1,utcDay:day+86400,high:110,low:80}]);expect(model.at(1)?.days).toHaveLength(1);
});
