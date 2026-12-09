import {certifiedFixtureResponse as response} from './fixtures/certified-aggregation';
import {ExecutionSizes} from '../src/feed/execution-sizes';
import {ExecutionVwap} from '../src/feed/execution-vwap';
import {ExecutionDailyVwapModel} from '../src/indicators/execution-daily-vwap';
import {CandleDomain} from '../src/aggregation/candle-domain';
import {TSizeModel} from '../src/trade-size/model';
import {tsizeTotals} from '../src/trade-size/core';
import {certifiedCandle} from '../src/feed/certified-candles';
import {executionFootprint,ExecutionFootprints} from '../src/feed/execution-footprints';
import {aggregatedFootprintStats} from '../src/chart/footprint-aggregation-projection';
import {Reconciler} from '../src/feed/reconcile';
import {validCandle} from '../src/feed/protocol';
import {certifiedPrefixRevision} from '../src/aggregation/certified-wire';
import {it,expect} from 'vitest';
import {decodeCertifiedAggregation,decodeCertifiedResult} from '../src/aggregation/certified-wire-validation';
import {executionFixtureResponse,EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec} from './fixtures/execution-aggregation';
import type {CertifiedAggregationResponse} from '../src/aggregation/certified-wire';
const expected={source:'binance:perpetual:BTCUSDT',spec,detail:'footprint' as const,rowPrice:'0.1',from:NOW-900000,to:NOW+5000};
it('validates exact suffix candles without supplying unknown canonical prefix values',()=>{
 const value=decodeCertifiedAggregation(response(),expected);expect(value.candles).toHaveLength(2);expect(value.candles[0]!.ordinal).toBeUndefined();expect(value.candles[0]!.cumulativeDelta).toBeUndefined();expect(value.origin.totals.trades).toBe(4);
});
it('requires consistent verified metadata offsets before canonical values appear',()=>{
 const value=response();value.prefix={ordinal:'available',cvd:'available',vwap:'pending',ordinalOffset:900,deltaOffset:'10',quoteDeltaOffset:'20'};
 value.prefixRevision=certifiedPrefixRevision(value.prefix);
 for(const b of value.candles){b.ordinal=b.originOrdinal+900;b.cumulativeDelta='10';b.cumulativeQuoteDelta=String(Number(b.originCumulativeQuoteDelta)+20);}
 expect(decodeCertifiedAggregation(value,expected).candles[0]!.ordinal).toBe(900);
 const bad=structuredClone(value);bad.candles[0]!.ordinal=0;expect(()=>decodeCertifiedAggregation(bad,expected)).toThrow('offset');
});
it('rejects forged availability, extra fields and corrupted exact financial totals',()=>{
 const edits:Array<(v:any)=>void>=[v=>v.prefix.cvd='available',v=>v.prefix.ordinalOffset=0,v=>v.prefix.vwap='available',v=>v.candles[0].ordinal=0,v=>v.candles[0].cumulativeDelta='0',v=>v.candles[0].volume='999',v=>v.candles[0].originCumulativeDelta='999',v=>v.candles[0].firstSequence='99',v=>v.origin.totals.trades++,v=>v.origin.from--,v=>v.extra=true,v=>v.candles[0].extra=true,v=>v.coverage.complete=true];
 for(const edit of edits){const v=response();edit(v);expect(()=>decodeCertifiedAggregation(v,expected)).toThrow();}
});
it('binds exclusive execution pages and forward continuations to the semantic domain',()=>{
 const v=response(),want={...expected,beforeFirstExecution:expected.source+':agg:5',historyDomain:v.identity};expect(decodeCertifiedAggregation(v,want).candles).toHaveLength(2);
 expect(()=>decodeCertifiedAggregation(v,{...want,historyDomain:'stale'})).toThrow();expect(()=>decodeCertifiedAggregation(v,{...want,beforeFirstExecution:expected.source+':agg:3'})).toThrow();
 const patch={...v,mode:'patch' as const};expect(()=>decodeCertifiedAggregation(patch,expected)).toThrow();expect(decodeCertifiedAggregation(patch,{...expected,after:{epoch:v.epoch,anchorFrom:v.anchorFrom,cursor:0}}).mode).toBe('patch');
});

it('projects exact certified profiles without substituting local CVD for unavailable canonical CVD',()=>{
 const value=decodeCertifiedAggregation(response(),expected),bar=value.candles[0]!,candle=certifiedCandle(bar,value,1),profile=executionFootprint(bar,value,1);
 expect(validCandle(candle)).toBe(true);expect(candle.aggregationOrdinal).toBeUndefined();expect(candle.aggregationOrderKey).toBe(1);expect(profile.aggregationOrderKey).toBe(1);expect(profile.aggregationCumulativeDelta).toBeUndefined();
 const stats=aggregatedFootprintStats([{time:profile.time,cvd:999,trades:999}] as any,[profile],'btc');expect(Number.isNaN(stats[0]!.cvd)).toBe(true);expect(stats[0]!.trades).toBe(bar.trades);
});
it('promotes canonical metadata at the same execution key without moving a candle',()=>{
 const value=response(),first=certifiedCandle(value.candles[0]!,value,1),data=new Reconciler();data.merge([first]);
 value.prefix={ordinal:'available',cvd:'available',vwap:'pending',ordinalOffset:900,deltaOffset:'10',quoteDeltaOffset:'20'};value.prefixRevision=certifiedPrefixRevision(value.prefix);
 for(const b of value.candles){b.ordinal=b.originOrdinal+900;b.cumulativeDelta='10';b.cumulativeQuoteDelta=String(Number(b.originCumulativeQuoteDelta)+20);}
 const decoded=decodeCertifiedAggregation(value,expected),next=certifiedCandle(decoded.candles[0]!,decoded,2);data.merge([next]);
 expect(data.snapshot()).toHaveLength(1);expect(data.snapshot()[0]!.aggregationOrderKey).toBe(first.aggregationOrderKey);expect(data.snapshot()[0]!.aggregationOrdinal).toBe(900);expect(executionFootprint(decoded.candles[0]!,decoded,2).aggregationCumulativeDelta).toBe(10);
});

it('retains footprint producer identity and backpressure while canonical CVD becomes available',()=>{
 const events:any[]=[];let revision=0,generation=0,batch=0;const producer=new ExecutionFootprints('certified',()=>['chart'],e=>events.push(e),()=>++generation,()=>++batch,()=>NOW),initial=decodeCertifiedAggregation(response(),expected);
 producer.apply(initial,()=>++revision,true);producer.status({state:'live',message:'certified',lastUpdate:NOW});expect(producer.snapshot().map(b=>b.aggregationOrderKey)).toEqual([1,3]);expect(producer.snapshot().every(b=>b.aggregationCumulativeDelta===undefined)).toBe(true);const first=events.at(-1)!;expect(first.retentionOrderKey).toBe(1);
 const value=response();value.prefix={ordinal:'available',cvd:'available',vwap:'pending',ordinalOffset:900,deltaOffset:'10',quoteDeltaOffset:'20'};value.prefixRevision=certifiedPrefixRevision(value.prefix);for(const b of value.candles){b.ordinal=b.originOrdinal+900;b.cumulativeDelta='10';b.cumulativeQuoteDelta=String(Number(b.originCumulativeQuoteDelta)+20);}
 producer.apply(decodeCertifiedAggregation(value,expected),()=>++revision,true);producer.status({state:'live',message:'enriched',lastUpdate:NOW});expect(events).toHaveLength(1);producer.acknowledge(first.generation,first.batchId);expect(events).toHaveLength(2);expect(events[1].generation).toBe(first.generation);expect(events[1].retentionOrderKey).toBe(1);expect(events[1].retentionOrdinal).toBe(900);expect(producer.snapshot().map(b=>b.aggregationOrderKey)).toEqual([1,3]);expect(producer.snapshot().map(b=>b.aggregationCumulativeDelta)).toEqual([10,10]);
 producer.apply(initial,()=>++revision,true);expect(producer.snapshot().map(b=>b.aggregationCumulativeDelta)).toEqual([10,10]);expect(producer.snapshot().map(b=>b.aggregationOrdinal)).toEqual([900,901]);
});

it('delivers exact Trade Size classifications at execution-key positions before ordinals exist',()=>{
 const boundaries=['10','20','30','50','100','200'],want={...expected,detail:'trade-size' as const,tradeSizeBoundaries:boundaries},value=decodeCertifiedAggregation(response('trade-size'),want),batches:any[]=[];let revision=0,generation=0,batch=0;
 const model=new TSizeModel();model.setAggregation(spec);const owner=new ExecutionSizes({venue:'binance',market:'perpetual',interval:'1m',aggregation:spec},boundaries,spec,()=>['chart'],b=>batches.push(b),()=>++generation,()=>++batch);
 owner.apply(value,()=>++revision,true);owner.status({state:'live',message:'certified sizes',lastUpdate:NOW});model.apply(batches[0]);
 expect(model.observations).toBe(2);expect(model.minutes.size).toBe(0);expect(model.barAt(1000).execution!.ordinal).toBeUndefined();expect(model.barAt(3000).execution!.orderKey).toBe(3);expect(model.barAt(1000).execution!.openTimeMs).toBe(model.barAt(3000).execution!.openTimeMs);expect(tsizeTotals(model.barAt(1000).cells)).toMatchObject({buy:'10',sell:'10.6',count:2});
 owner.acknowledge('chart',batches[0].generation,batches[0].batchId);value.prefix.ordinal='available';value.prefix.ordinalOffset=900;value.prefixRevision=certifiedPrefixRevision(value.prefix);for(const b of value.candles)b.ordinal=b.originOrdinal+900;
 owner.apply(decodeCertifiedAggregation(value,want),()=>++revision,true);owner.status({state:'live',message:'enriched sizes',lastUpdate:NOW});model.apply(batches.at(-1));expect(model.barAt(1000).execution!.ordinal).toBe(900);expect(model.observations).toBe(2);
});

it('validates pending certification without inventing origin, cursor or candles',()=>{
 const full=response(),pending={version:5,kind:'pending',state:'building',source:full.source,aggregation:full.aggregation,epoch:full.epoch,anchorFrom:full.anchorFrom,identity:full.identity,detail:full.detail,geometry:full.geometry,coverage:{from:expected.from,to:expected.to,sourceThrough:full.coverage.sourceThrough},progress:{phase:'certifying',records:2000,pages:1}};
 expect(decodeCertifiedResult(pending,expected)).toEqual(pending);
 for(const invalid of [{...pending,candles:[]},{...pending,origin:full.origin},{...pending,identity:'wrong'},{...pending,coverage:{...pending.coverage,to:expected.to+1}},{...pending,progress:{...pending.progress,cursor:4}},{...pending,geometry:{...pending.geometry,tickSize:'0'}}])expect(()=>decodeCertifiedResult(invalid,expected)).toThrow();
 expect(()=>decodeCertifiedResult(pending,{...expected,historyDomain:'another-domain'})).toThrow();
});
it('accepts canonical origin without fabricating an evicted first execution and requires exact prefix metadata',()=>{
 const original=executionFixtureResponse(expected),value=response();value.origin={kind:'canonical',firstExecution:null,from:original.anchorFrom,totals:original.sourceTotals};value.prefix={ordinal:'available',cvd:'available',vwap:'unavailable',ordinalOffset:0,deltaOffset:'0',quoteDeltaOffset:'0'};value.prefixRevision=certifiedPrefixRevision(value.prefix);value.progress={...original.progress,originOrdinal:original.progress.ordinal};delete (value.progress as any).ordinal;
 value.candles=original.candles.map(bar=>({...bar,firstSequence:bar.firstExecution.slice(bar.firstExecution.lastIndexOf(':')+1),originOrdinal:bar.ordinal,originCumulativeDelta:bar.cumulativeDelta,originCumulativeQuoteDelta:bar.cumulativeQuoteDelta}));value.coverage={from:expected.from,to:expected.to,complete:false,stateAnchor:original.anchorFrom,sourceThrough:original.coverage.sourceThrough,observedThrough:original.coverage.observedThrough,discardedOriginBars:0,firstRetainedOriginOrdinal:0};
 const result=decodeCertifiedAggregation(value,expected);expect(result.origin.firstExecution).toBeNull();expect(result.candles.map(bar=>certifiedCandle(bar,result,1).aggregationOrderKey)).toEqual([1,3]);
 for(const origin of [{...value.origin,firstExecution:original.candles[0]!.firstExecution},{...value.origin,from:original.anchorFrom+1},{...value.origin,kind:'unknown'}])expect(()=>decodeCertifiedAggregation({...value,origin},expected)).toThrow();
 const invalid={...value,prefix:{...value.prefix,ordinalOffset:1}};invalid.prefixRevision=certifiedPrefixRevision(invalid.prefix);expect(()=>decodeCertifiedAggregation(invalid,expected)).toThrow();
});

it('projects certified session VWAP at execution-key positions without canonical ordinals',()=>{
 const raw=response('session-vwap'),want={source:raw.source,spec,detail:'session-vwap' as const,rowPrice:'0.1',from:raw.coverage.from,to:raw.coverage.to},value=decodeCertifiedAggregation(raw,want);
 expect(value.sessionVwap).toBeTruthy();expect(value.candles.length).toBeGreaterThan(0);expect(value.candles.every(c=>c.sessionVwap!.length===c.utcDays!.length)).toBe(true);
 const batches:any[]=[];let serial=0;const owner=new ExecutionVwap(()=>['chart'],batch=>batches.push(batch),()=>++serial,()=>++serial);owner.apply(value,()=>++serial,true);owner.status({state:'live',message:'certified VWAP',lastUpdate:NOW});
 const batch=batches.at(-1)!,bars=batch.bars;expect(bars.length).toBe(value.candles.length);expect(bars.every((b:any)=>b.ordinal===undefined&&Number.isSafeInteger(b.orderKey)&&b.origin)).toBe(true);
 const candles=value.candles.map((bar,index)=>certifiedCandle(bar,value,index+1)),domain=new CandleDomain('event',5000,'execution');domain.setSnapshot(candles);
 const model=new ExecutionDailyVwapModel();model.apply(batch);const plot=model.project(domain,'hlc3',value.identity);
 expect(plot.points.length).toBeGreaterThan(0);expect(plot.points.every(point=>candles.some(candle=>candle.aggregationId===point.candleId))).toBe(true);
 expect(new Set(plot.points.map(point=>point.candleId))).toEqual(new Set(bars.map((b:any)=>b.id)));
});
