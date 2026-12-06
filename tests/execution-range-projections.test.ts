import {expect,it} from 'vitest';
import {ExecutionFootprints} from '../src/feed/execution-footprints';
import {ExecutionSizes} from '../src/feed/execution-sizes';
import type {ExecutionRangeContext} from '../src/feed/execution-ranges';
import type {Event,Series} from '../src/feed/protocol';
import type {TSizeBatch} from '../src/trade-size/protocol';
import {rangeFixtureFrame} from './fixtures/execution-ranges';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec} from './fixtures/execution-aggregation';
const source='binance:perpetual:BTCUSDT',first='a'.repeat(64),second='b'.repeat(64),url=new URL(`http://local/?from=${NOW-900000}&to=${NOW+5000}`);
function context(originId=second,suspended:string[]=[]):ExecutionRangeContext{return {originId,catalogue:{incarnation:'c'.repeat(64),revision:1,activeOrigin:second,historyBefore:'pending',origins:[{id:first,firstExecution:source+':agg:1',retainedFirstExecution:source+':agg:1',throughExecution:source+':agg:4'},{id:second,firstExecution:source+':agg:101',retainedFirstExecution:source+':agg:101',throughExecution:source+':agg:104'}],gaps:[{left:first,right:second,state:'pending'}],joins:[],suspendedFormingIds:suspended}};}
it('footprint range snapshots preserve unrelated forming data and never tombstone a later verified close',()=>{
 const events:Event[]=[];let revision=0,generation=0,batch=0;const buffer=new ExecutionFootprints('profile',()=>['p'],e=>events.push(e),()=>++generation,()=>++batch,()=>NOW),old=rangeFixtureFrame(url,0,3,'footprint'),fresh=rangeFixtureFrame(url,100,4,'footprint'),forming=old.candles[1]!.id;
 buffer.apply(old,()=>++revision,true);buffer.apply(fresh,()=>++revision,true,context());expect(buffer.size).toBe(4);expect(buffer.snapshot().filter(b=>b.gapBefore).map(b=>b.aggregationOrderKey)).toEqual([1,101]);buffer.status({state:'live',message:'Live',lastUpdate:NOW});expect(events.at(-1)).toMatchObject({status:{coverage:'gapped'}});
 buffer.apply({...fresh,mode:'patch',candles:[]},()=>++revision,true,context(second,[forming]));expect(buffer.size).toBe(3);expect(buffer.snapshot().some(b=>b.aggregationId===forming)).toBe(false);
 buffer.apply(old,()=>++revision,false,{...context(first,[forming]),originId:null});expect(buffer.size).toBe(3);expect(buffer.snapshot().some(b=>b.aggregationId===forming)).toBe(false);
 buffer.apply(rangeFixtureFrame(url,0,4,'footprint'),()=>++revision,false,context(first,[forming]));expect(buffer.size).toBe(4);expect(buffer.snapshot().find(b=>b.aggregationId===forming)?.aggregationClosed).toBe(true);
 buffer.apply({...fresh,mode:'patch',candles:[]},()=>++revision,true,context(second,[forming]));expect(buffer.size).toBe(4);
});
it('trade-size range snapshots obey the same forming suspension and closed-candle retention rules',()=>{
 const events:TSizeBatch[]=[];let revision=0,generation=0,batch=0;const series:Series={venue:'binance',market:'perpetual',interval:'1m',aggregation:spec},sizes=new ExecutionSizes(series,['10','20','30','50','100','200'],spec,()=>['s'],e=>events.push(e),()=>++generation,()=>++batch),old=rangeFixtureFrame(url,0,3,'trade-size'),fresh=rangeFixtureFrame(url,100,4,'trade-size'),forming=old.candles[1]!.id;
 sizes.apply(old,()=>++revision,true);sizes.apply(fresh,()=>++revision,true,context());expect(sizes.size).toBe(4);sizes.apply({...fresh,mode:'patch',candles:[]},()=>++revision,true,context(second,[forming]));expect(sizes.size).toBe(3);sizes.status({state:'live',message:'Live',lastUpdate:NOW});expect(events.at(-1)!.sizeCandles).toHaveLength(3);
 sizes.apply(old,()=>++revision,false,{...context(first,[forming]),originId:null});expect(sizes.size).toBe(3);
 sizes.apply(rangeFixtureFrame(url,0,4,'trade-size'),()=>++revision,false,context(first,[forming]));expect(sizes.size).toBe(4);sizes.apply({...fresh,mode:'patch',candles:[]},()=>++revision,true,context(second,[forming]));expect(sizes.size).toBe(4);
});
