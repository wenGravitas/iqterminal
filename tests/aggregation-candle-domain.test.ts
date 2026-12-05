import {describe,it,expect} from 'vitest';
import {CandleDomain} from '../src/aggregation/candle-domain';
import {Reconciler,PatchQueue,MAX_BARS} from '../src/feed/reconcile';
import {candleIdentity,candlePosition,validCandle,type Candle} from '../src/feed/protocol';
const event=(ordinal:number,t=1000):Candle=>({t,o:100,h:110,l:90,c:101,v:1,revision:1,closed:true,aggregationId:`event:${ordinal}`,aggregationOrdinal:ordinal,aggregationCloseMs:t});
const native=(t=1000):Candle=>{const {aggregationId,aggregationOrdinal,aggregationCloseMs,...c}=event(0,t);return c;};
describe('stable candle identity and updates',()=>{
 it('retains same-timestamp candles in logical order through revision replacement and patch coalescing',()=>{
  const r=new Reconciler(),q=new PatchQueue();r.merge([event(3),event(1),event(2)]);r.merge([{...event(2),v:5,revision:2},{...event(2),v:2,revision:1}]);
  expect(r.snapshot().map(c=>[c.aggregationOrdinal,c.v])).toEqual([[1,1],[2,5],[3,1]]);
  for(const c of r.snapshot())q.add(c);q.add({...event(2),v:9,revision:3});expect(q.drain().map(c=>[c.aggregationOrdinal,c.v])).toEqual([[1,1],[2,9],[3,1]]);
 });
 it('preserves native timestamp identities even with optional composed-candle IDs',()=>{
  const r=new Reconciler();r.merge([native(),{...native(),aggregationId:'bucket:1000',revision:2,v:2}]);expect(r.snapshot()).toHaveLength(1);expect(r.bars.get(1000)?.v).toBe(2);expect(candleIdentity(r.snapshot()[0]!)).toBe(1000);
 });
 it('refuses ordinal collisions, moved identities and mixed domains atomically',()=>{
  const r=new Reconciler();r.merge([event(1)]);const original=r.snapshot();
  for(const input of [[event(2),{...event(1),aggregationId:'different'}],[{...event(2),aggregationId:'event:1'}],[native(2000)]]){expect(()=>r.merge(input)).toThrow();expect(r.snapshot()).toEqual(original);}
  r.clear();r.merge([native()]);expect(r.snapshot()).toEqual([native()]);
  const q=new PatchQueue();q.add(event(1));expect(()=>q.add({...event(1),aggregationId:'other'})).toThrow();expect(q.drain()).toEqual([event(1)]);
 });
 it('bounds identity/ordinal caches and patch overflow across same-timestamp bursts',()=>{
  const r=new Reconciler(),q=new PatchQueue();r.merge(Array.from({length:MAX_BARS+100},(_,i)=>event(i)));expect(r.snapshot()).toHaveLength(MAX_BARS);expect(r.snapshot()[0]!.aggregationOrdinal).toBe(100);
  for(let i=0;i<1000;i++)q.add(event(i));expect(q.overflow).toBe(true);expect(q.size).toBeLessThanOrEqual(512);expect(q.drain().map(c=>c.aggregationOrdinal)).toEqual(Array.from({length:488},(_,i)=>512+i));
 });
 it('requires valid independent identity, ordinal and actual closing-time metadata',()=>{
  for(const c of [{...event(1),aggregationId:''},{...event(1),aggregationOrdinal:-1},{...event(1),aggregationOrdinal:1.5},{...event(1),aggregationOrdinal:Number.MAX_SAFE_INTEGER},{...event(1),aggregationCloseMs:999},{...event(1),aggregationCloseMs:undefined}])expect(validCandle(c)).toBe(false);
  expect(candlePosition(event(12))).toBe(12);expect(candlePosition(native(12000))).toBe(12000);
 });
});
describe('renderer candle domain',()=>{
 it('maps distinct same-timestamp observations to consecutive logical coordinates and real-time readouts',()=>{
  const d=new CandleDomain('event');d.setSnapshot([event(10),event(11),event(12,2000)]);expect(d.snapshot().map(c=>d.coordinate(c))).toEqual([11,12,13]);
  expect(d.realTime(11)).toBe(1000);expect(d.realTime(12)).toBe(1000);expect(d.realTime(13)).toBe(2000);expect(d.realTime(100)).toBeNull();expect(d.atTime(1000,'first')).toBe(11);expect(d.atTime(1000,'last')).toBe(12);
  expect(d.observedRange(-100,100)).toEqual({from:1000,to:2001});expect(d.forIdentity('event:11')?.aggregationOrdinal).toBe(11);
 });
 it('keeps positions stable when history is prepended and the developing candle is updated',()=>{
  const d=new CandleDomain('event');d.setSnapshot([event(10,2000),{...event(11,3000),closed:false}]);d.patch([event(9),{...event(11,3000),aggregationCloseMs:3500,v:3,revision:2}]);
  expect(d.forIdentity('event:10')&&d.coordinate(d.forIdentity('event:10')!)).toBe(11);expect(d.at(12)?.v).toBe(3);expect(d.realTime(12,'close')).toBe(3500);
 });
 it('validates complete snapshot/patch batches before mutation and bounds retained observations',()=>{
  const d=new CandleDomain('event',2);d.setSnapshot([event(0),event(1)]);const original=d.snapshot();
  for(const input of [[event(2),{...event(0),aggregationId:'other'}],[{...event(2),aggregationId:'event:1'}],[event(2,999)]]){expect(()=>d.patch(input)).toThrow();expect(d.snapshot()).toEqual(original);}
  expect(()=>d.setSnapshot([event(1),event(0)])).toThrow();expect(d.snapshot()).toEqual(original);
  d.patch([event(2)]);expect(d.snapshot().map(c=>c.aggregationOrdinal)).toEqual([1,2]);expect(d.forIdentity('event:0')).toBeNull();
 });
 it('does not reinterpret elapsed time, empty gaps or outside positions as event durations',()=>{
  const d=new CandleDomain('event');d.setSnapshot([{...event(0,1000),aggregationCloseMs:1500},event(1,5000)]);
  expect(d.atTime(1250)).toBe(1);expect(d.atTime(2000)).toBeNull();expect(d.atTime(999)).toBeNull();expect(d.observedRange(1,1)).toEqual({from:1000,to:1501});
  expect(()=>d.patch([{...event(0,1000),aggregationCloseMs:6000}])).toThrow('order');
 });
 it('leaves native/calendar timestamp coordinates exact and returns detached observation records',()=>{
  const d=new CandleDomain('time'),c=native(1796083200000);d.setSnapshot([c]);expect(d.coordinate(c)).toBe(c.t/1000);expect(d.realTime(c.t/1000)).toBe(c.t);expect(d.atTime(c.t+500)).toBe((c.t+500)/1000);
  d.at(c.t/1000)!.v=999;expect(d.at(c.t/1000)!.v).toBe(1);expect(()=>d.patch([event(1)])).toThrow();
 });
});
