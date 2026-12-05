import {it,expect} from 'vitest';
import {IncrementalTimeComposer} from '../src/aggregation/time-composer';
import {legacyAggregation} from '../src/aggregation/spec';
import {composeTimeCandles,type TimeAggregation} from '../src/aggregation/source-plan';
const t=(value:string)=>legacyAggregation(value) as TimeAggregation;
const candle=(i:number,volume=2)=>({timeMs:i*60000,open:100+i,high:102+i,low:99+i,close:101+i,volume,closed:true});
it('incremental replacements reconcile against a full replay without adding cumulative volume twice',()=>{
 const composer=new IncrementalTimeComposer(t('1m'),t('7m'));
 const input=Array.from({length:140},(_,i)=>candle(i));composer.apply(input);
 expect(composer.snapshot()).toEqual(composeTimeCandles(input,t('1m'),t('7m')));
 const before={...composer.metrics};expect(composer.apply(input).changed).toEqual([]);expect(composer.metrics).toEqual(before);
 input[101]=candle(101,7);const result=composer.apply([input[101]!]);expect(result.changed).toHaveLength(1);
 expect(composer.snapshot()).toEqual(composeTimeCandles(input,t('1m'),t('7m')));expect(composer.metrics.targetRecomputations-before.targetRecomputations).toBe(1);
});
it('validates a whole source batch before changing retained state',()=>{
 const composer=new IncrementalTimeComposer(t('1m'),t('5m'));composer.apply([candle(0)]);const before=composer.snapshot();
 expect(()=>composer.apply([candle(1),{...candle(2),high:0}])).toThrow();expect(composer.snapshot()).toEqual(before);
 expect(()=>composer.apply([candle(1),candle(1)])).toThrow();expect(composer.snapshot()).toEqual(before);
});
it('retains complete live buckets and visible historical context within a source budget',()=>{
 const composer=new IncrementalTimeComposer(t('1m'),t('5m'),20);composer.apply(Array.from({length:20},(_,i)=>candle(i)));
 composer.setVisibleRange(0,5*60000);const result=composer.apply(Array.from({length:10},(_,i)=>candle(i+20)));
 expect(composer.sourceCount()).toBe(20);expect(result.evictedSources).toHaveLength(10);
 const rows=composer.snapshot();expect(rows.find(c=>c.timeMs===0)).toMatchObject({complete:true,volume:10});
 expect(rows.find(c=>c.timeMs===20*60000)).toMatchObject({complete:true,volume:10});expect(rows.find(c=>c.timeMs===25*60000)).toMatchObject({complete:true,volume:10});
});
it('keeps holes explicit after eviction and bounds retained target state',()=>{
 const composer=new IncrementalTimeComposer(t('1m'),t('7m'),8);composer.apply(Array.from({length:8},(_,i)=>candle(i)));
 composer.apply(Array.from({length:8},(_,i)=>candle(i+8)));expect(composer.sourceCount()).toBe(8);expect(composer.targetCount()).toBeLessThanOrEqual(8);
 expect(composer.snapshot().some(c=>!c.complete)).toBe(true);composer.clear();expect(composer.snapshot()).toEqual([]);
});
