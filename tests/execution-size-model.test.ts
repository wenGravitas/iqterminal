import {it,expect} from 'vitest';
import {TSizeModel} from '../src/trade-size/model';
import {ExecutionSizes} from '../src/feed/execution-sizes';
import {tsizeTotals} from '../src/trade-size/core';
import type {TSizeBatch} from '../src/trade-size/protocol';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec,executionFixtureResponse,executionFixtureTrades} from './fixtures/execution-aggregation';
const boundaries=['10','20','30','50','100','200'];
function fixture(){const batches:TSizeBatch[]=[],model=new TSizeModel();model.setAggregation(spec);let sequence=0,batch=0;
 const owner=new ExecutionSizes({venue:'binance',market:'perpetual',interval:'1m',aggregation:spec},boundaries,spec,()=>['a'],value=>batches.push(value),()=>++sequence,()=>++batch);
 const response=executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'trade-size',tradeSizeBoundaries:boundaries});
 owner.apply(response,()=>++sequence,true);owner.status({state:'live',message:'Observed executions',lastUpdate:NOW});model.apply(batches.at(-1)!);
 return {model,owner,response,batches,revision:()=>++sequence};
}
it('retains equal-time candle identities at separate logical positions with actual UTC readouts',()=>{
 const f=fixture(),first=f.model.barAt(1000),second=f.model.barAt(2000);expect(first.execution!.openTimeMs).toBe(NOW-1000);expect(second.execution!.openTimeMs).toBe(first.execution!.openTimeMs);expect(second.execution!.id).not.toBe(first.execution!.id);
 expect(tsizeTotals(first.cells)).toMatchObject({buy:'10',sell:'10.6',count:2,delta:'-0.6'});expect(f.model.positionAt(2400)).toBe(2000);expect(f.model.endAt(2000)).toBe(3000);expect(f.model.quality(1000)).toBe('complete');expect(f.model.quality(3000)).toBe('unknown');expect(f.model.minutes.size).toBe(0);
 expect(first.observedMinutes).toBe(0);
 const before=f.model.diagnostics();f.model.barAt(1000);expect(f.model.diagnostics()).toEqual(before);
});
it('rejects a whole conflicting batch atomically and resets statistics across a source epoch',()=>{
 const f=fixture(),before=f.model.barAt(1000),batch=f.batches.at(-1)!;
 const bad={...batch,snapshot:false,sizeCandles:[{...batch.sizeCandles![0]!,revision:99},{...batch.sizeCandles![1]!,ordinal:0}]};expect(()=>f.model.apply(bad)).toThrow('identity');expect(f.model.barAt(1000)).toBe(before);
 const next=executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'trade-size',tradeSizeBoundaries:boundaries,epoch:'b'.repeat(64)});f.owner.apply(next,f.revision,true);f.owner.status({state:'live',message:'New source',lastUpdate:NOW});f.model.apply(f.batches.at(-1)!);expect(f.model.barAt(1000).execution!.id).not.toBe(before.execution!.id);expect(f.model.observations).toBe(2);
});
it('arbitrates historical/live observations by source cursor and never rolls a newer forming candle back',()=>{
 const f=fixture();f.owner.acknowledge('a',f.batches[0]!.generation,f.batches[0]!.batchId);
 const trades=[...executionFixtureTrades(),{...executionFixtureTrades()[0]!,id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',timeMs:NOW-2,price:'112',quoteNotional:'11.2'}];
 const next=executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'trade-size',tradeSizeBoundaries:boundaries,trades});f.owner.apply(next,f.revision,true);f.owner.status({state:'live',message:'Live tail',lastUpdate:NOW});const latest=f.batches.at(-1)!;f.model.apply(latest);expect(f.model.quality(3000)).toBe('partial');expect(tsizeTotals(f.model.barAt(3000).cells).count).toBe(1);
 f.owner.apply(f.response,f.revision,true);f.owner.acknowledge('a',latest.generation,latest.batchId);if(f.batches.at(-1)!==latest)f.model.apply(f.batches.at(-1)!);expect(tsizeTotals(f.model.barAt(3000).cells).count).toBe(1);
});
it('uses UTC calendar geometry for custom time candles and keeps native minutes independent',()=>{
 const f=fixture(),month={version:1,kind:'time',period:1,unit:'month'} as const;f.model.setAggregation(month);expect(f.model.observations).toBe(0);expect(f.model.positionAt(Date.UTC(2024,1,20))).toBe(Date.UTC(2024,1,1));expect(f.model.endAt(Date.UTC(2024,1,1))).toBe(Date.UTC(2024,2,1));f.model.setAggregation(undefined);expect(f.model.positionAt(NOW+1234)).toBe(NOW);
});
it('keeps disjoint time-history coverage explicit without regressing the live frontier',()=>{
 const timeSpec={version:1,kind:'time',period:1,unit:'second'} as const,batches:TSizeBatch[]=[];let sequence=0;
 const owner=new ExecutionSizes({venue:'binance',market:'perpetual',interval:'1m',aggregation:timeSpec},boundaries,timeSpec,()=>['a'],batch=>batches.push(batch),()=>++sequence,()=>++sequence);
 const liveTrades=executionFixtureTrades().map((trade,index)=>({...trade,id:`binance:perpetual:BTCUSDT:agg:${index+5}`,sequence:String(index+5)}));
 const live=executionFixtureResponse({from:NOW-900000,to:NOW+5000,spec:timeSpec,detail:'trade-size',tradeSizeBoundaries:boundaries,trades:liveTrades});owner.apply(live,()=>++sequence,true);owner.status({state:'live',message:'Live',lastUpdate:NOW});owner.acknowledge('a',batches[0]!.generation,batches[0]!.batchId);
 const history=executionFixtureResponse({from:NOW-3600000,to:NOW-3500000,spec:timeSpec,detail:'trade-size',tradeSizeBoundaries:boundaries,trades:executionFixtureTrades(NOW-3550000)});owner.apply(history,()=>++sequence,false);owner.status({state:'live',message:'History merged',lastUpdate:NOW});
 expect(batches.at(-1)!.info.coverage).toMatchObject({to:NOW-1,gaps:[{from:NOW-3500000,to:NOW-900000}]});
});
