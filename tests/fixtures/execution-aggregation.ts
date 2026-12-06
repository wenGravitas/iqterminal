import {Decimal} from 'decimal.js';
import {CandleAggregator,type AggregationTrade} from '../../src/aggregation/engine';
import type {AggregationSpec} from '../../src/aggregation/spec';
import {executionAggregationIdentity,type AggregationAfter,type AggregationDetail,type ExecutionAggregationResponse} from '../../src/aggregation/wire';
export const EXECUTION_FIXTURE_NOW=Date.UTC(2026,11,5,12);
export const EXECUTION_FIXTURE_SPEC={version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'} as const;
export function executionFixtureTrades(now=EXECUTION_FIXTURE_NOW):AggregationTrade[]{return [100,106,106,112].map((price,i)=>({id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs:now-1000,price:String(price),quantity:'0.1',quoteNotional:new Decimal(price).mul('.1').toFixed(),side:i%2?'sell':'buy'}));}
/** Explicit deterministic protocol data, with the same reducer as the server.
 * Source observation at `now - 1` is the next excluded execution watermark.
 */
export function executionFixtureResponse(options:{from:number;to:number;now?:number;tickSize?:string;epoch?:string;spec?:AggregationSpec;rowPrice?:string;detail?:AggregationDetail;trades?:AggregationTrade[];after?:AggregationAfter;anchorFrom?:number;state?:'building'|'ready';tradeSizeBoundaries?:string[];sessionVwap?:boolean}):ExecutionAggregationResponse {
 const now=options.now??EXECUTION_FIXTURE_NOW,spec=options.spec??EXECUTION_FIXTURE_SPEC,source='binance:perpetual:BTCUSDT',tickSize=options.tickSize??'0.1',rowPrice=options.rowPrice??'0.1',epoch=options.epoch??'a'.repeat(64),anchorFrom=options.anchorFrom??options.from,through=Math.min(now-1,options.to),detail=options.detail??'candles';
 const engine=new CandleAggregator({source,spec,tickSize,rowPrice,tradeSizeBoundaries:options.tradeSizeBoundaries,...(options.sessionVwap||detail==='session-vwap'?{sessionVwap:{anchorFrom}}:{})}),input=options.trades??executionFixtureTrades(now),closed=[];
 let cursor=0,records=0;
 for(const trade of input){if(trade.timeMs<anchorFrom||trade.timeMs>=through)continue;const result=engine.push(trade);if(result.closed)closed.push(result.closed);cursor=Number(trade.sequence);records++;}
 const checkpoint=engine.checkpoint(),vwapThrough=options.state==='building'?Math.max(anchorFrom,checkpoint.time):through,forming=engine.snapshot(options.sessionVwap||detail==='session-vwap'?vwapThrough:undefined),after=options.after;
 const mode=after&&after.epoch===epoch&&after.anchorFrom===anchorFrom&&after.cursor<=cursor?'patch':'snapshot';
 const candles=[...closed,...(forming?[forming]:[])].map(bar=>({...bar,id:JSON.stringify(spec.kind==='time'?[epoch,bar.id]:[epoch,anchorFrom,bar.id]),closed:bar.closed||options.state!=='building'&&bar.bucketEndMs!==null&&bar.bucketEndMs<=through}))
  .filter(bar=>bar.openTimeMs<options.to&&bar.closeTimeMs>=options.from&&(mode==='snapshot'||forming?.ordinal===bar.ordinal||Number(bar.lastExecution.slice(bar.lastExecution.lastIndexOf(':')+1))>after!.cursor))
  .map(bar=>{if(detail==='footprint')return bar;const {cells,utcDays,tradeSizes,sessionVwap,...price}=bar;return {...price,...(detail==='trade-size'?{tradeSizes}:detail==='session-vwap'?{utcDays,sessionVwap}:{})};});
 return {version:4,mode,detail,aggregation:spec,source,epoch,anchorFrom,sourceTotals:checkpoint.sourceTotals,identity:executionAggregationIdentity({epoch,source,aggregation:spec,tickSize,anchorFrom}),geometry:{tickSize,rowPrice},...(options.sessionVwap||detail==='session-vwap'?{sessionVwap:engine.sessionVwapSnapshot(vwapThrough)}:{}),state:options.state??'ready',candles,
  coverage:{from:options.from,to:options.to,complete:false,stateAnchor:anchorFrom,observedThrough:checkpoint.time,sourceThrough:through,discardedBars:0,firstRetainedOrdinal:0},progress:{records,pages:1,cursor,watermark:Math.max(0,...input.map(t=>Number(t.sequence)))+1,ordinal:checkpoint.ordinal-1}};
}
export function executionFixtureForUrl(input:RequestInfo|URL,options:Omit<Parameters<typeof executionFixtureResponse>[0],'from'|'to'|'after'>={}):ExecutionAggregationResponse {
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,'http://fixture.invalid'),p=url.searchParams;
 const after=p.has('afterCursor')?{epoch:p.get('afterEpoch')!,anchorFrom:Number(p.get('afterAnchor')),cursor:Number(p.get('afterCursor')),ordinal:Number(p.get('afterOrdinal'))}:undefined;
 return executionFixtureResponse({...options,detail:options.detail??(p.get('detail')==='session-vwap'?'session-vwap':p.get('detail')==='trade-size'?'trade-size':p.get('detail')==='footprint'?'footprint':'candles'),tradeSizeBoundaries:options.tradeSizeBoundaries??(p.has('tradeSizeBoundaries')?p.get('tradeSizeBoundaries')!.split(','):undefined),spec:options.spec??JSON.parse(p.get('spec')!),rowPrice:options.rowPrice??p.get('rowPrice')??'0.1',from:Number(p.get('from')),to:Number(p.get('to')),after});
}
