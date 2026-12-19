import { DailyVwapPrimitive } from '../src/chart/daily-vwap';
import { describe, expect, it } from 'vitest';
import type { Bar } from 'openalgo-charts';
import { DailyVwapCalculation, DAILY_VWAP_ID, dailyVwapSettings, DEFAULT_DAILY_VWAP } from '../src/indicators/daily-vwap';
import { nativeInstance, validateInstances } from '../src/indicators/model';
const day=1761264000;
const bar=(time:number,price:number,volume:number):Bar=>({time,open:price,high:price,low:price,close:price,volume});
describe('daily UTC candle VWAP',()=>{
  it('autoscales only the visible VWAP interval and honours band visibility',()=>{
    let range={from:day+60,to:day+60};
    const overlay=new DailyVwapPrimitive({...DEFAULT_DAILY_VWAP},()=>range);
    overlay.setData([bar(day,100,1),bar(day+60,110,3),bar(day+86400,1000,1)],60);
    const extent=overlay.autoscaleInfo()!;
    expect(extent.min).toBeCloseTo(107.5-Math.sqrt(18.75));
    expect(extent.max).toBeCloseTo(107.5+Math.sqrt(18.75));
    overlay.configure({...DEFAULT_DAILY_VWAP,bands:false});
    expect(overlay.autoscaleInfo()).toEqual({min:107.5,max:107.5});
    range={from:0,to:0}; expect(overlay.autoscaleInfo()).toBeNull();
  });
  it('does not autoscale distant naked gap references into current candles',()=>{
    const overlay=new DailyVwapPrimitive({...DEFAULT_DAILY_VWAP,bands:false,nakedGaps:true},()=>({from:day+86400,to:day+86460}));
    overlay.setData([bar(day,54000,1),bar(day+43200,54000,1),bar(day+86400,43000,1),bar(day+86460,43100,1)],60);
    expect(overlay.autoscaleInfo()).toEqual({min:43000,max:43050});
  });
  it('keeps untouched completed daily VWAPs and removes inclusive later wick touches',()=>{
    const calc = new DailyVwapCalculation(), step = 43200;
    const bars = [bar(day,100,1),bar(day+step,100,1),bar(day+86400,120,1),bar(day+86400+step,120,1),bar(day+172800,140,1)];
    calc.update(bars,'close',step);
    expect(calc.nakedGaps).toEqual([
      {time:day+step,availableAt:day+86400,value:100},
      {time:day+86400+step,availableAt:day+172800,value:120},
    ]);
    const last = {...bars[4]!,low:120,volume:0};
    bars[4] = last;
    calc.update(bars,'close',step);
    expect(calc.nakedGaps.map(g=>g.value)).toEqual([100]);
    bars[4] = {...last,low:100};
    calc.update(bars,'close',step);
    expect(calc.nakedGaps).toEqual([]);
    bars[4] = {...last,low:140,volume:1};
    calc.update(bars,'close',step);
    expect(calc.nakedGaps.map(g=>g.value)).toEqual([100,120]);
    const fresh = new DailyVwapCalculation(); fresh.update(bars,'close',step);
    expect(calc.nakedGaps).toEqual(fresh.nakedGaps);
  });
  it('does not mark incomplete or zero-volume days, missing observations, or immediately touched VWAPs as naked',()=>{
    const calc = new DailyVwapCalculation(), step=43200;
    const full = [bar(day,100,1),bar(day+step,100,1),bar(day+86400,120,1)];
    calc.update(full.slice(1),'close',step); expect(calc.nakedGaps).toEqual([]);
    calc.update(full.map((b,i)=>i<2?{...b,volume:0}:b),'close',step); expect(calc.nakedGaps).toEqual([]);
    calc.update([...full,bar(day+172800,140,1)],'close',step); expect(calc.nakedGaps).toEqual([]);
    calc.update([...full.slice(0,2),{...full[2]!,low:100}],'close',step); expect(calc.nakedGaps).toEqual([]);
    calc.update(full,'close',step); expect(calc.nakedGaps).toHaveLength(1);
    calc.update([],'close',step); expect(calc.nakedGaps).toEqual([]);
  });
  it('defaults gap visibility on for older saved settings and respects a saved opt-out',()=>{
    expect(dailyVwapSettings({}).nakedGaps).toBe(true);
    expect(dailyVwapSettings({nakedGaps:false}).nakedGaps).toBe(false);
    expect(dailyVwapSettings({})).toMatchObject({readout:true,secondDeviation:false,thirdDeviation:false});
    expect(dailyVwapSettings({readout:false,secondDeviation:true,thirdDeviation:true})).toMatchObject({readout:false,secondDeviation:true,thirdDeviation:true});
    const old = nativeInstance(DAILY_VWAP_ID,{});
    expect(validateInstances([old])[0]!.settings).toMatchObject({nakedGaps:true,readout:true,secondDeviation:false,thirdDeviation:false});
  });
  it('keeps reference gap visibility independent of autoscale',()=>{
    const overlay = new DailyVwapPrimitive({...DEFAULT_DAILY_VWAP,bands:false},()=>({from:day+86400,to:day+86400}));
    overlay.setData([bar(day,100,1),bar(day+43200,100,1),bar(day+86400,120,1)],43200);
    expect(overlay.autoscaleInfo()).toEqual({min:120,max:120});
    overlay.configure({...DEFAULT_DAILY_VWAP,bands:false,nakedGaps:false});
    expect(overlay.autoscaleInfo()).toEqual({min:120,max:120});
  });
  it('autoscales to the furthest enabled deviation zone while preserving the first zone default',()=>{
    const overlay=new DailyVwapPrimitive({...DEFAULT_DAILY_VWAP,bands:false,nakedGaps:false,secondDeviation:true},()=>({from:day,to:day+60}));
    overlay.setData([bar(day,100,1),bar(day+60,120,1)],60);
    expect(overlay.autoscaleInfo()).toEqual({min:90,max:130});
    overlay.configure({...DEFAULT_DAILY_VWAP,bands:false,nakedGaps:false,secondDeviation:true,thirdDeviation:true});
    expect(overlay.autoscaleInfo()).toEqual({min:80,max:140});
    overlay.configure({...DEFAULT_DAILY_VWAP,bands:true,nakedGaps:false,secondDeviation:false,thirdDeviation:false});
    expect(overlay.autoscaleInfo()).toEqual({min:100,max:120});
  });
  it('weights prices by volume and computes population deviation with a stable recurrence',()=>{
    const calc=new DailyVwapCalculation();
    const values=calc.update([bar(day,100,1),bar(day+60,110,3)],'hlc3',60);
    expect(values[1]!.value).toBe(107.5);
    expect(values[1]!.deviation).toBeCloseTo(Math.sqrt(18.75));
    expect(values[1]!.partial).toBe(false);
  });
  it('splits observed candle time by close versus each contemporaneous developing VWAP',()=>{
    const calc=new DailyVwapCalculation();
    calc.update([bar(day,100,1),bar(day+60,110,1)],'close',60);
    const partial=calc.developingTimeSplit(day+75)!;
    expect(partial).toMatchObject({aboveSeconds:15,belowSeconds:0,neutralSeconds:60,observedSeconds:75});
    expect(partial.abovePercent).toBe(20);
    const elapsed=calc.developingTimeSplit(day+90)!;
    expect(elapsed).toMatchObject({aboveSeconds:30,neutralSeconds:60,observedSeconds:90});
    expect(elapsed.abovePercent).toBeCloseTo(100/3);
    expect(elapsed.belowPercent).toBe(0);
    // An equal close is neutral and remains in the observed-time denominator.
    const equal=new DailyVwapCalculation();
    equal.update([bar(day,100,1),bar(day+60,100,1)],'close',60);
    expect(equal.developingTimeSplit(day+90)).toMatchObject({abovePercent:0,belowPercent:0,neutralSeconds:90,observedSeconds:90});
  });
  it('excludes missing intervals, caps a forming candle at elapsed time, and resets at UTC midnight',()=>{
    const calc=new DailyVwapCalculation();
    calc.update([bar(day,100,1),bar(day+120,110,1)],'close',60);
    const split=calc.developingTimeSplit(day+150)!;
    expect(split).toMatchObject({aboveSeconds:30,neutralSeconds:60,observedSeconds:90,partial:true});
    expect(split.abovePercent).toBeCloseTo(100/3);
    expect(calc.developingTimeSplit(day+120)).toMatchObject({aboveSeconds:0,neutralSeconds:60,observedSeconds:60});
    calc.update([bar(day,100,1),bar(day+120,110,1),bar(day+86400,200,2)],'close',60);
    expect(calc.developingTimeSplit(day+86430)).toMatchObject({day:day+86400,aboveSeconds:0,belowSeconds:0,neutralSeconds:30,observedSeconds:30,abovePercent:0,belowPercent:0});
  });
  it('counts valid zero-volume elapsed time and excludes malformed price or volume bars',()=>{
    const zeroVolume=new DailyVwapCalculation();
    zeroVolume.update([bar(day,100,1),bar(day+60,110,0)],'close',60);
    expect(zeroVolume.developingTimeSplit(day+90)).toMatchObject({aboveSeconds:30,neutralSeconds:60,observedSeconds:90});
    const invalidVolume=new DailyVwapCalculation();
    invalidVolume.update([bar(day,100,1),bar(day+60,110,-1)],'close',60);
    expect(invalidVolume.developingTimeSplit(day+90)).toMatchObject({aboveSeconds:0,neutralSeconds:60,observedSeconds:60});
    const invalidPrice=new DailyVwapCalculation();
    invalidPrice.update([bar(day,100,1),{...bar(day+60,110,0),high:Number.NaN}],'hl2',60);
    expect(invalidPrice.developingTimeSplit(day+90)).toMatchObject({aboveSeconds:0,neutralSeconds:60,observedSeconds:60});
  });
  it('replaces forming volume, replays historical corrections and agrees with a fresh calculation',()=>{
    const calc=new DailyVwapCalculation(), bars=[bar(day,100,1),bar(day+60,110,3)];
    calc.update(bars,'close',60);
    bars[1]=bar(day+60,120,5);
    expect(calc.update(bars,'close',60)[1]!.value).toBeCloseTo(700/6);
    bars[0]=bar(day,90,2); bars.push(bar(day+120,115,1));
    const corrected=calc.update(bars,'close',60).map(p=>({...p}));
    expect(corrected).toEqual(new DailyVwapCalculation().update(bars,'close',60));
  });
  it('replaces forming readout classification and replays corrected completed candles',()=>{
    const calc=new DailyVwapCalculation(), bars=[bar(day,100,1),bar(day+60,110,1)];
    calc.update(bars,'close',60);
    expect(calc.developingTimeSplit(day+120)).toMatchObject({aboveSeconds:60,neutralSeconds:60,abovePercent:50});
    bars[1]=bar(day+60,90,1);
    expect(calc.update(bars,'close',60)).toEqual(new DailyVwapCalculation().update(bars,'close',60));
    expect(calc.developingTimeSplit(day+120)).toMatchObject({belowSeconds:60,neutralSeconds:60,belowPercent:50});
    bars.push(bar(day+120,80,1));
    calc.update(bars,'close',60);
    expect(calc.developingTimeSplit(day+150)).toMatchObject({aboveSeconds:0,belowSeconds:90,neutralSeconds:60,observedSeconds:150,belowPercent:60});
  });
  it('resets at midnight, breaks day/gap connections and flags incomplete sessions',()=>{
    const calc=new DailyVwapCalculation();
    const points=calc.update([bar(day+86340,100,2),bar(day+86400,200,3),bar(day+86520,210,1)],'close',60);
    expect(points[0]!.partial).toBe(true);
    expect(points[1]).toMatchObject({value:200,deviation:0,partial:false,breakBefore:true});
    expect(points[2]).toMatchObject({partial:true,breakBefore:true});
  });
  it('does not invent values without volume and carries the last observed value through zero-volume candles',()=>{
    const points=new DailyVwapCalculation().update([bar(day,100,0),bar(day+60,110,2),bar(day+120,120,0)],'close',60);
    expect(points.map(p=>p.value)).toEqual([null,110,110]);
    const invalid=new DailyVwapCalculation().update([bar(day,100,-1)],'close',60);
    expect(invalid[0]).toMatchObject({value:null,partial:true});
  });
  it('recalculates source changes, trimming and day-open backfill without retaining old contributions',()=>{
    const calc=new DailyVwapCalculation(), b={...bar(day+60,100,1),high:130,low:90};
    expect(calc.update([b],'hlc3',60)[0]!.value).toBeCloseTo(320/3);
    expect(calc.update([b],'hl2',60)[0]!.value).toBe(110);
    expect(calc.update([bar(day,80,1),b],'close',60)[1]).toMatchObject({value:90,partial:false});
    expect(calc.update([b],'close',60)[0]).toMatchObject({value:100,partial:true});
    expect(calc.update([],'close',60)).toEqual([]);
  });
  it('preserves small dispersion at large price levels and normalizes persisted settings',()=>{
    const points=new DailyVwapCalculation().update([bar(day,100000000,1),bar(day+60,100000001,1)],'close',60);
    expect(points[1]!.deviation).toBeCloseTo(.5);
    expect(dailyVwapSettings({multiplier:100,fillOpacity:-1,lineColor:'url(bad)'})).toMatchObject({multiplier:5,fillOpacity:0,lineColor:DEFAULT_DAILY_VWAP.lineColor});
    const instance=nativeInstance(DAILY_VWAP_ID,{...DEFAULT_DAILY_VWAP,multiplier:2});
    expect(validateInstances(JSON.parse(JSON.stringify([instance])))).toEqual([instance]);
  });
});
it('patches one tail without prefix scans and reverses tentative midnight touches',()=>{
 const rows=Array.from({length:4320},(_,i)=>bar(day+i*60,100+10*Math.floor(i/1440),1));
 const calc=new DailyVwapCalculation();calc.update(rows,'hlc3',60);
 const check=()=>{
  const full=new DailyVwapCalculation();full.update(rows,'hlc3',60);
  expect(calc.points).toEqual(full.points);expect(calc.nakedGaps).toEqual(full.nakedGaps);
  const now=rows.at(-1)!.time+15;
  expect(calc.developingTimeSplit(now)).toEqual(full.developingTimeSplit(now));
 };
 for(const price of [120,100,130,110,130]){
  const candle=bar(day+4320*60,price,3);
  rows[4320]=candle;
  const before={...calc.work};
  expect(calc.patchLast(candle,rows.length,'hlc3',60)).toBe(true);
  expect(calc.work.visited).toBe(before.visited);
  expect(calc.work.replayed-before.replayed).toBeLessThanOrEqual(2);
  expect(calc.work.gapBars-before.gapBars).toBeLessThanOrEqual(2);
  check();
 }
 expect(calc.patchLast(rows[0]!,rows.length,'hlc3',60)).toBe(false);
 expect(calc.patchLast(rows.at(-1)!,rows.length,'close',60)).toBe(false);
 rows[2100]=bar(rows[2100]!.time,77,2);calc.update(rows,'hlc3',60);check();
 rows.pop();calc.update(rows,'hlc3',60);check();
 rows.shift();calc.update(rows,'hlc3',60);check();
});

it('point repairs stop accumulating at UTC midnight and propagate naked wick corrections',()=>{
 const bars=Array.from({length:5000},(_,i)=>bar(day+i*60,100+i%31,1+i%3));
 const model=new DailyVwapCalculation();
 for(const source of ['hlc3','hl2','close'] as const){
  model.update(bars,source,60);
  for(const i of [1438,1439,1440,4100,0]){
   bars[i]=bar(bars[i]!.time,185,i%7);
   const before=model.work.replayed;
   expect(model.repair(bars[i]!,i,bars.length,source,60)).toBe(true);
   expect(model.work.replayed-before).toBe(Math.min(1440-i%1440,bars.length-i));
   const full=new DailyVwapCalculation();full.update(bars,source,60);
   expect(model.points).toEqual(full.points);expect(model.nakedGaps).toEqual(full.nakedGaps);
   expect(model.developingTimeSplit(day+5000*60)).toEqual(full.developingTimeSplit(day+5000*60));
  }
 }
 expect(model.repair(bars[0]!,2,5000,'close',60)).toBe(false);
});

it('restores several prior levels after a provisional wick changes without mutating earlier results', () => {
  const step = 43200;
  const rows = [100,100,120,120,140,140,160].map((price,i) => bar(day+i*step,price,1));
  const calc = new DailyVwapCalculation();
  calc.update(rows,'close',step);
  const original = calc.nakedGaps;
  for (const [low,expected] of [
    [120,[100]], [100,[]], [160,[100,120,140]], [140,[100,120]],
  ] as const) {
    const tail = {...rows.at(-1)!,low};
    expect(calc.patchLast(tail,rows.length,'close',step)).toBe(true);
    expect(calc.nakedGaps.map(level => level.value)).toEqual(expected);
    expect(original.map(level => level.value)).toEqual([100,120,140]);
  }
  const next = bar(day+7*step,180,1);
  expect(calc.patchLast(next,rows.length+1,'close',step)).toBe(true);
  expect(calc.nakedGaps.map(level => level.value)).toEqual([100,120]);
});
