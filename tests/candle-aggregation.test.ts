import {describe,it,expect} from 'vitest';
import {CandleAggregator,type AggregationTrade} from '../src/aggregation/engine';
import {aggregationSpec,aggregationKey,legacyAggregation,timeBucket,TIME_PRESETS,TREV_PRESETS} from '../src/aggregation/spec';
const spec={version:1,kind:'trend-reversal',continuation:'12',reversal:'8',distanceUnit:'ticks'} as const;
const options={source:'binance:perpetual:BTCUSDT',spec,tickSize:'1',rowPrice:'1'};
const trade=(i:number,price:number,timeMs=1000):AggregationTrade=>({id:`trade:${i}`,sequence:String(i),timeMs,price:String(price),quantity:'0.1',quoteNotional:String(price/10),side:i%2?'buy':'sell'});
describe('aggregation specification',()=>{
 it('canonicalizes equivalent durations without flattening calendar months',()=>{expect(aggregationKey(legacyAggregation('60m'))).toBe(aggregationKey(legacyAggregation('1h')));expect(aggregationKey(legacyAggregation('1M'))).not.toBe(aggregationKey(legacyAggregation('30d')));});
 it('contains all requested defaults and asymmetric editable TRev pairs',()=>{expect(TIME_PRESETS).toHaveLength(24);expect(TREV_PRESETS).toHaveLength(9);expect(TREV_PRESETS[3]).toMatchObject({continuation:'50',reversal:'29',distanceUnit:'ticks'});});
 it('normalizes decimal distances and rejects unsupported versions and units',()=>{
  expect(aggregationSpec({...spec,distanceUnit:'price',continuation:'0012.500'})).toMatchObject({continuation:'12.5'});
  for(const bad of [{...spec,version:2},{...spec,reversal:'0'},{...spec,reversal:'1.2'},{version:1,kind:'time',period:1.5,unit:'minute'},{version:1,kind:'renko'}])expect(()=>aggregationSpec(bad)).toThrow();
 });
 it('aligns weekly periods to Monday UTC and calendar months to real boundaries',()=>{
  const week=legacyAggregation('1w') as any,month=legacyAggregation('1M') as any;
  expect(new Date(timeBucket(week,Date.UTC(2026,11,5)).from).toISOString()).toBe('2026-11-30T00:00:00.000Z');
  const leap=timeBucket(month,Date.UTC(2024,1,29,23));expect(leap).toEqual({from:Date.UTC(2024,1,1),to:Date.UTC(2024,2,1)});
  expect(timeBucket(legacyAggregation('15s') as any,31000)).toEqual({from:30000,to:45000});
 });
});
describe('ordered trade aggregation',()=>{
 it('closes on exact continuation equality and assigns the crossing trade once',()=>{
  const a=new CandleAggregator(options);a.push(trade(1,100));expect(a.push(trade(2,111)).closed).toBeNull();
  const b=a.push(trade(3,112)).closed!;expect(b).toMatchObject({open:'100',close:'112',volume:'0.3',trades:3,closed:true,firstExecution:'trade:1',lastExecution:'trade:3'});expect(a.snapshot()).toBeNull();
  a.push(trade(4,112));expect(a.snapshot()).toMatchObject({ordinal:1,open:'112',volume:'0.1',trades:1});
 });
 it('reverses from the developing candle opening anchor at exact equality',()=>{
  const a=new CandleAggregator(options);a.push(trade(1,100));a.push(trade(2,112));a.push(trade(3,112));
  const b=a.push(trade(4,104)).closed!;expect(b.close).toBe('104');expect(a.checkpoint().direction).toBe(-1);
  a.push(trade(5,104));expect(a.push(trade(6,92)).closed?.close).toBe('92');
 });
 it('does not invent candles, trades or volume across large overshoots',()=>{
  const a=new CandleAggregator(options);a.push(trade(1,100));const b=a.push(trade(2,500)).closed!;
  expect(b).toMatchObject({high:'500',close:'500',volume:'0.2',trades:2});expect(b.cells.map(c=>c.price)).toEqual(['100','500']);expect(a.snapshot()).toBeNull();expect(a.checkpoint().ordinal).toBe(1);
 });
 it('retains distinct candle identities when all trades share one timestamp',()=>{
  const a=new CandleAggregator(options);const bars=[];for(const [i,p] of [100,112,112,124].entries()){const b=a.push(trade(i+1,p)).closed;if(b)bars.push(b);}
  expect(bars).toHaveLength(2);expect(bars[0]!.openTimeMs).toBe(bars[1]!.openTimeMs);expect(bars[0]!.id).not.toBe(bars[1]!.id);
 });
 it('ignores retained exact duplicates and rejects conflicts or stale ordering atomically',()=>{
  const a=new CandleAggregator(options),t=trade(1,100);a.push(t);const before=a.checkpoint();expect(a.push(t).duplicate).toBe(true);
  for(const bad of [{...t,quantity:'2'},trade(0,101),trade(2,101,999)]){expect(()=>a.push(bad)).toThrow();expect(a.checkpoint()).toEqual(before);}
 });
 it('reconciles OHLC, exact quantity, notional and footprint totals',()=>{
  const a=new CandleAggregator({...options,spec:{...spec,continuation:'1000'}});a.push(trade(1,100));a.push(trade(2,99));a.push(trade(3,102));
  const b=a.snapshot()!;expect(b).toMatchObject({open:'100',high:'102',low:'99',close:'102',volume:'0.3',delta:'0.1',quoteVolume:'30.1',quoteDelta:'10.3'});
  expect(b.cells.reduce((n,c)=>n+c.trades,0)).toBe(b.trades);expect(b.cells).toHaveLength(3);
 });
 it('produces identical output after a warm checkpoint and uninterrupted replay',()=>{
  const input=[100,103,112,112,108,104,104,92,92,100].map((p,i)=>trade(i+1,p));
  const full=new CandleAggregator(options),split=new CandleAggregator(options);const expected=input.map(t=>full.push(t).closed).filter(Boolean);
  const actual=input.slice(0,5).map(t=>split.push(t).closed).filter(Boolean);const restored=new CandleAggregator(options);restored.restore(split.checkpoint());
  actual.push(...input.slice(5).map(t=>restored.push(t).closed).filter(Boolean));expect(actual).toEqual(expected);expect(restored.checkpoint()).toEqual(full.checkpoint());
  expect(()=>new CandleAggregator({...options,rowPrice:'2'}).restore(split.checkpoint())).toThrow();
 });
 it('bounds footprint and duplicate state without partially accepting an over-cap trade',()=>{
  const a=new CandleAggregator({...options,maxCells:1,dedupCapacity:1});a.push(trade(1,100));const before=a.checkpoint();expect(()=>a.push(trade(2,101))).toThrow('budget');expect(a.checkpoint()).toEqual(before);
  a.push(trade(2,100));expect(a.checkpoint().dedup).toHaveLength(1);expect(()=>a.push(trade(1,100))).toThrow('Out-of-order');
 });
 it('time aggregation creates no empty bars and retains true trade close timestamps',()=>{
  const a=new CandleAggregator({...options,spec:{version:1,kind:'time',period:15,unit:'second'}});a.push(trade(1,100,1000));const b=a.push(trade(2,101,45000)).closed!;
  expect(b).toMatchObject({openTimeMs:0,closeTimeMs:1000,bucketEndMs:15000,trades:1});expect(a.snapshot()).toMatchObject({ordinal:1,openTimeMs:45000,trades:1});
 });
 it('validates instrument ticks and footprint grouping while allowing absolute price thresholds between ticks',()=>{
  expect(()=>new CandleAggregator({...options,tickSize:'0.5',rowPrice:'0.7'})).toThrow();
  const price=new CandleAggregator({...options,tickSize:'0.5',spec:{...spec,distanceUnit:'price',continuation:'0.7',reversal:'0.3'}});
  price.push(trade(1,100));expect(price.push(trade(2,100.5)).closed).toBeNull();const continued=price.push(trade(3,101)).closed!;
  expect(continued).toMatchObject({close:'101',trades:3,volume:'0.3'});expect(continued.cells.some(c=>c.price==='100.7')).toBe(false);
  price.push(trade(4,101));expect(price.push(trade(5,100.5)).closed).toMatchObject({close:'100.5',trades:2,volume:'0.2'});
  const a=new CandleAggregator({...options,tickSize:'0.5',rowPrice:'1'});a.push(trade(1,100));expect(a.push(trade(2,106)).closed).not.toBeNull();
 });
 it('preserves executions finer than the order-entry tick while scaling tick thresholds by the native order tick',()=>{
  const config={...options,tickSize:'0.1',rowPrice:'25'},a=new CandleAggregator(config);
  a.push({...trade(1,57086.83),quoteNotional:'5708.683'});
  const state=a.checkpoint(),restored=new CandleAggregator(config);restored.restore(JSON.parse(JSON.stringify(state)));
  const result=restored.push({...trade(2,57088.04),quoteNotional:'5708.804'}).closed!;
  expect(result).toMatchObject({open:'57086.83',close:'57088.04',trades:2,volume:'0.2'});expect(result.cells.map(c=>c.price)).toEqual(['57075']);
 });
});
