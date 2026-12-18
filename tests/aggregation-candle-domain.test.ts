import {describe,it,expect} from 'vitest';
import {CandleDomain,executionPosition,EVENT_POSITION_MAX} from '../src/aggregation/candle-domain';
import {Reconciler,PatchQueue,MAX_BARS} from '../src/feed/reconcile';
import {candleIdentity,candlePosition,validCandle,footprintIdentity,footprintPosition,footprintAxisPosition,type FootprintBar,type Candle} from '../src/feed/protocol';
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

describe('execution-key renderer domain foundation',()=>{
 const keyed=(ordinal:number,sequence:string,t=1000):Candle=>({...event(ordinal,t),aggregationId:`stable:${sequence}`,aggregationFirstExecution:`source:agg:${sequence}`});
 it('keeps exact private keys when canonical ordinal metadata arrives or changes',()=>{
  const d=new CandleDomain('event',5000,'execution');d.setSnapshot([keyed(0,'100'),keyed(1,'10000')]);
  expect(d.snapshot().map(c=>d.coordinate(c))).toEqual([100,10000]);expect(d.realTime(10000)).toBe(1000);
  d.patch([{...keyed(900,'100'),revision:2},{...keyed(901,'10000'),revision:2}]);
  expect(d.forIdentity('stable:100')?.aggregationOrdinal).toBe(900);expect(d.coordinate(d.forIdentity('stable:100')!)).toBe(100);
  d.patch([keyed(899,'99')]);expect(d.snapshot().map(c=>d.coordinate(c))).toEqual([99,100,10000]);
 });
 it('refuses key collisions, moved identities, unsafe integers and malformed source sequences atomically',()=>{
  const d=new CandleDomain('event',5000,'execution');d.setSnapshot([keyed(0,'100')]);const before=d.snapshot();
  for(const rows of [[{...keyed(1,'100'),aggregationId:'other'}],[{...keyed(1,'101'),aggregationId:'stable:100'}],[keyed(1,'9007199254740993')],[keyed(1,'1.5')]]){expect(()=>d.patch(rows)).toThrow();expect(d.snapshot()).toEqual(before);}
  for(const sequence of ['source:agg:0','source:agg:01','source:agg:9007199254740991','source:agg:1e4','source:agg:-1',undefined])expect(()=>executionPosition(sequence)).toThrow();
  expect(()=>new CandleDomain('time',5000,'execution')).toThrow();
 });
 it('retains fractional geometry headroom at the supported ordering-key limit',()=>{
  const key=executionPosition(`source:agg:${EVENT_POSITION_MAX}`);
  for(const offset of [1/256,0.5,-1/256,-0.5])expect(key+offset-key).toBe(offset);
  expect(()=>executionPosition(`source:agg:${EVENT_POSITION_MAX+1}`)).toThrow('Unsafe');
 });
 it('preserves tied real times and actual observation envelopes across sparse ordering keys',()=>{
  const d=new CandleDomain('event',5000,'execution');d.setSnapshot([keyed(0,'2'),keyed(1,'1000'),keyed(2,'5000',2000)]);
  expect(d.atTime(1000,'first')).toBe(2);expect(d.atTime(1000,'last')).toBe(1000);expect(d.observedRange(2,1000)).toEqual({from:1000,to:1001});expect(d.realTime(999)).toBeNull();
 });
});

describe('optional canonical ordinal metadata',()=>{
 const suffix=(key:number):Candle=>({...event(0),aggregationOrdinal:undefined,aggregationOrderKey:key,aggregationId:`exact:${key}`,aggregationFirstExecution:`source:agg:${key}`});
 it('reconciles and renders exact same-time candles before ordinal metadata exists',()=>{
  const a=suffix(100),b=suffix(10000),r=new Reconciler(),q=new PatchQueue(),d=new CandleDomain('event',5000,'execution');
  expect(validCandle(a)).toBe(true);r.merge([b,a]);q.add(b);q.add(a);expect(q.drain().map(c=>c.aggregationOrderKey)).toEqual([100,10000]);
  d.setSnapshot(r.snapshot());expect(d.snapshot().map(c=>d.coordinate(c))).toEqual([100,10000]);
  const enriched={...a,aggregationOrdinal:900,revision:2};r.merge([enriched]);d.patch([enriched]);expect(r.snapshot()[0]!.aggregationOrdinal).toBe(900);expect(d.coordinate(d.forIdentity('exact:100')!)).toBe(100);
  expect(()=>new CandleDomain('event').setSnapshot([a])).toThrow();
 });
 it('refuses mismatched or imprecise keys and mixed event coordinate contracts',()=>{
  const a=suffix(100);expect(validCandle({...a,aggregationFirstExecution:'source:agg:101'})).toBe(false);expect(validCandle({...a,aggregationOrderKey:EVENT_POSITION_MAX+1})).toBe(false);
  const r=new Reconciler();r.merge([a]);const before=r.snapshot();expect(()=>r.merge([event(2)])).toThrow('Mixed');expect(r.snapshot()).toEqual(before);
  const q=new PatchQueue();q.add(a);expect(()=>q.add(event(2))).toThrow('Mixed');expect(q.drain()).toEqual([a]);
 });
});

it('keeps footprint ordering keys separate from actual observation times and unknown ordinals',()=>{
 const bar={time:1700000000,aggregationId:'exact:100',aggregationOrderKey:100} as FootprintBar;
 expect(footprintIdentity(bar)).toBe('exact:100');expect(footprintPosition(bar)).toBe(100);expect(footprintAxisPosition(bar)).toBe(100);
 expect(footprintAxisPosition({...bar,aggregationOrdinal:999})).toBe(100);
 expect(footprintIdentity({time:1700000000} as FootprintBar)).toBe(1700000000);
});

it('keeps a newer price endpoint when an older profile observation arrives, while enriching proved ordinals',()=>{
 const domain=new CandleDomain('event',5000,'execution'),base={...event(0),aggregationId:'stable-source-candle',aggregationOrderKey:3,aggregationFirstExecution:'source:agg:3',aggregationLastExecution:'source:agg:8',aggregationOrdinal:undefined,c:108,closed:true};domain.setSnapshot([base]);domain.patch([{...base,aggregationLastExecution:'source:agg:6',c:100,closed:false,revision:99,aggregationOrdinal:900}]);expect(domain.snapshot()).toEqual([{...base,aggregationOrdinal:900}]);domain.patch([{...base,closed:false,revision:100}]);expect(domain.snapshot()[0]!.closed).toBe(true);expect(domain.snapshot()[0]!.aggregationOrdinal).toBe(900);
});

it('looks up time identities exactly across correction, retention and invalid batches',()=>{
 const domain=new CandleDomain('time',2),a=native(1001),b=native(2003),c=native(3007);
 domain.setSnapshot([a,b]);
 a.c=107;
 expect(domain.forIdentity(1001)?.c).toBe(101);
 expect(domain.forIdentity('1001')).toBeNull();
 domain.patch([{...b,revision:2,c:105},c]);
 expect(domain.forIdentity(1001)).toBeNull();
 expect(domain.forIdentity(b.t)?.c).toBe(105);
 expect(()=>domain.setSnapshot([c,c])).toThrow();
 expect(domain.forIdentity(c.t)).toEqual(c);
 domain.setSnapshot([a,b,c]);
 expect(domain.snapshot()).toEqual([b,c]);
 domain.clear();
 expect(domain.forIdentity(c.t)).toBeNull();
});
