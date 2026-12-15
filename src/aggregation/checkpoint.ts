import type {FormationCheckpoint} from './formation';
import {Decimal} from 'decimal.js';
import {aggregationKey,timeBucket,type AggregationSpec} from './spec';
import type {AggregationCheckpoint,AggregatedCell,CertifiedAggregationStart} from './engine';
import {validDeltaExtrema} from './delta-extrema';
import {validateSourceTotals,validateCumulativeStatistics,validateCandleSessionStatistics,observeUtcDay,validateRetainedUtcDays,type AggregationUtcDay} from './session-statistics';
import {emptyAggregationSizes,observeAggregationSize,validateAggregationSizes,validateRetainedAggregationSizes} from './size-statistics';
import {SessionVwapReducer,validateSessionVwapState,sameVwapData} from './session-vwap';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
interface Context {key:string;source:string;spec:AggregationSpec;tick:string;row:string;maxCells:number;dedupCapacity:number;tradeSizeBoundaries?:string[];sessionVwapAnchor?:number;certifiedStart?:CertifiedAggregationStart}
function fields(value:unknown,names:string):asserts value is Record<string,any>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!==names)throw Error('Invalid aggregation checkpoint fields');
}
function integer(value:unknown,min=0){if(!Number.isSafeInteger(value)||Number(value)<min)throw Error('Invalid aggregation checkpoint integer');return Number(value);}
function executionId(value:unknown):asserts value is string {if(typeof value!=='string'||!value.length||value.length>256)throw Error('Invalid checkpoint execution identity');}
function decimal(value:unknown,minimum?:number){
 if(typeof value!=='string'||value.length>100||!/^[-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(value))throw Error('Invalid checkpoint decimal');
 const number=new Exact(value);
 if(!number.isFinite()||number.toString()!==value||number.sd()>80||minimum!==undefined&&number.lt(minimum))throw Error('Invalid checkpoint decimal');
 return number;
}
/** Validate the complete reducer state before publishing any restored value.
 * This validates an untrusted decoded payload, not its storage provenance.
 * Durable readers must additionally bind its source epoch/frontier and checksum.
 */
export function validateAggregationCheckpoint(value:unknown,context:Context):AggregationCheckpoint {
 return validate(value,context,false) as AggregationCheckpoint;
}
export function validateFormationCheckpoint(value:unknown,context:Pick<Context,'key'|'source'|'spec'|'tick'|'dedupCapacity'|'certifiedStart'>):FormationCheckpoint {
 return validate(value,{...context,row:context.tick,maxCells:0},true) as FormationCheckpoint;
}
function validate(value:unknown,context:Context,thin:boolean):unknown {
 fields(value,['current','dedup','direction','key','ordinal','sequence','sourceTotals','time','version',...(context.sessionVwapAnchor===undefined?[]:['sessionVwap'])].sort().join(','));
 const c=value;
 if(c.version!==(thin?1:4)||c.key!==context.key||![-1,0,1].includes(c.direction)||context.spec.kind==='time'&&c.direction!==0||context.certifiedStart&&c.direction===0)throw Error('Incompatible aggregation checkpoint');
 validateSourceTotals(c.sourceTotals);
 integer(c.ordinal);integer(c.time,-1);
 if(!Array.isArray(c.dedup)||c.dedup.length>context.dedupCapacity)throw Error('Checkpoint duplicate capacity');
 if(c.sequence===null){
  if(c.time!==-1||c.ordinal!==0||c.direction!==(context.certifiedStart?.direction??0)||c.current!==null||c.dedup.length||c.sourceTotals.trades!==0)throw Error('Invalid empty aggregation checkpoint');
  if(context.sessionVwapAnchor!==undefined)validateSessionVwapState(c.sessionVwap,context.sessionVwapAnchor,c.sourceTotals,null,c.time);
  return structuredClone(c) as AggregationCheckpoint;
 }
 if(typeof c.sequence!=='string'||! /^(0|[1-9]\d{0,39})$/.test(c.sequence)||c.time<0||c.ordinal<1||!c.dedup.length)throw Error('Invalid checkpoint cursor');
 const tick=new Exact(context.tick),row=new Exact(context.row),ids=new Set<string>();
 if(c.sourceTotals.trades<c.ordinal||c.sourceTotals.trades<c.dedup.length)throw Error('Invalid checkpoint source execution count');
 let previous=-1n,previousTime=-1,last:any[]|undefined,retainedVolume=new Exact(0),retainedQuote=new Exact(0),retainedDelta=new Exact(0),retainedQuoteDelta=new Exact(0);
 for(const entry of c.dedup){
  if(!Array.isArray(entry)||entry.length!==2||typeof entry[1]!=='string'||entry[1].length>512)throw Error('Invalid checkpoint duplicate entry');
  executionId(entry[0]);if(ids.has(entry[0]))throw Error('Duplicate checkpoint identity');ids.add(entry[0]);
  let fingerprint:unknown;try{fingerprint=JSON.parse(entry[1]);}catch{throw Error('Invalid checkpoint fingerprint');}
  if(!Array.isArray(fingerprint)||fingerprint.length!==6||JSON.stringify(fingerprint)!==entry[1])throw Error('Invalid checkpoint fingerprint');
  const [sequence,time,price,quantity,notional,side]=fingerprint;
  if(typeof sequence!=='string'||! /^(0|[1-9]\d{0,39})$/.test(sequence)||BigInt(sequence)<=previous||integer(time)<previousTime||!['buy','sell'].includes(side))throw Error('Invalid checkpoint duplicate order');
  const q=decimal(quantity,0),n=decimal(notional,0);if(decimal(price,0).lte(0)||q.lte(0))throw Error('Invalid checkpoint execution');
  const sign=side==='buy'?1:-1;retainedVolume=retainedVolume.add(q);retainedQuote=retainedQuote.add(n);retainedDelta=retainedDelta.add(q.mul(sign));retainedQuoteDelta=retainedQuoteDelta.add(n.mul(sign));
  previous=BigInt(sequence);previousTime=time;last=fingerprint;
 }
 if(context.certifiedStart&&c.sourceTotals.trades===c.dedup.length&&(c.dedup[0][0]!==context.certifiedStart.firstExecution||JSON.parse(c.dedup[0][1])[2]!==context.certifiedStart.open))throw Error('Certified checkpoint opening mismatch');
 if(previous.toString()!==c.sequence||previousTime!==c.time)throw Error('Checkpoint duplicate cursor mismatch');
 const remainingVolume=new Exact(c.sourceTotals.volume).sub(retainedVolume),remainingQuote=new Exact(c.sourceTotals.quoteVolume).sub(retainedQuote),remainingDelta=new Exact(c.sourceTotals.delta).sub(retainedDelta),remainingQuoteDelta=new Exact(c.sourceTotals.quoteDelta).sub(retainedQuoteDelta);
 if(remainingVolume.lt(0)||remainingQuote.lt(0)||c.sourceTotals.trades>c.dedup.length&&remainingVolume.isZero()||remainingDelta.abs().gt(remainingVolume)||remainingQuoteDelta.abs().gt(remainingQuote)||c.sourceTotals.trades===c.dedup.length&&(!remainingVolume.isZero()||!remainingQuote.isZero()||!remainingDelta.isZero()||!remainingQuoteDelta.isZero()))throw Error('Checkpoint source totals and executions disagree');
 if(c.current===null){if(context.spec.kind==='time'||c.direction===0)throw Error('Missing developing candle');if(context.sessionVwapAnchor!==undefined)validateSessionVwapState(c.sessionVwap,context.sessionVwapAnchor,c.sourceTotals,null,c.time);return structuredClone(c) as AggregationCheckpoint;}
 fields(c.current,['bucketEndMs',...(thin?[]:['cells','utcDays']),'close','closeTimeMs','closed','cumulativeDelta','cumulativeQuoteDelta','delta','firstExecution','high','id','lastExecution','low','maxDelta','maxQuoteDelta','minDelta','minQuoteDelta','open','openTimeMs','ordinal','quoteDelta','quoteVolume','trades','volume',...(context.tradeSizeBoundaries?['tradeSizes']:[]),...(context.sessionVwapAnchor===undefined?[]:['sessionVwap'])].sort().join(','));
 const b=c.current;
 if(b.closed!==false||integer(b.ordinal)!==c.ordinal-1||integer(b.closeTimeMs)!==c.time||!Number.isSafeInteger(b.openTimeMs)||b.openTimeMs>b.closeTimeMs)throw Error('Invalid checkpoint candle position');
 executionId(b.firstExecution);executionId(b.lastExecution);
 if(b.lastExecution!==c.dedup.at(-1)[0]||b.close!==last![2])throw Error('Checkpoint last execution mismatch');
 const identity=context.spec.kind==='time'?String(b.openTimeMs):b.firstExecution;
 if(b.id!==JSON.stringify([context.source,aggregationKey(context.spec),identity]))throw Error('Checkpoint candle identity mismatch');
 if(context.spec.kind==='time'){
  const bucket=timeBucket(context.spec,b.closeTimeMs);
  if(bucket.from!==b.openTimeMs||bucket.to!==b.bucketEndMs)throw Error('Checkpoint calendar boundary mismatch');
 }else if(b.bucketEndMs!==null||b.openTimeMs<0)throw Error('Invalid event candle timestamp');
 const open=decimal(b.open,0),high=decimal(b.high,0),low=decimal(b.low,0),close=decimal(b.close,0);
 if([open,high,low,close].some(p=>p.lte(0))||high.lt(open)||high.lt(close)||low.gt(open)||low.gt(close)||low.gt(high))throw Error('Invalid checkpoint OHLC');
 if(context.spec.kind==='trend-reversal'){
  const multiplier=context.spec.distanceUnit==='ticks'?tick:new Exact(1),change=close.sub(open).mul(c.direction);
  if(c.direction===0&&(!high.eq(open)||!low.eq(open))||c.direction!==0&&(change.gte(new Exact(context.spec.continuation).mul(multiplier))||change.lte(new Exact(context.spec.reversal).mul(multiplier).neg())))throw Error('Checkpoint candle already crossed its threshold');
 }
 const cells=new Map<string,AggregatedCell>();
 let volume=decimal(b.volume,0),quote=decimal(b.quoteVolume,0),delta=decimal(b.delta),quoteDelta=decimal(b.quoteDelta);
 if(thin){
  integer(b.trades,1);
  if(volume.lte(0)||delta.abs().gt(volume)||quoteDelta.abs().gt(quote))throw Error('Invalid formation totals');
  validateCumulativeStatistics(b as any,c.sourceTotals);
 }else{
 if(!Array.isArray(b.cells)||!b.cells.length||b.cells.length>context.maxCells)throw Error('Invalid checkpoint cells');
 let trades=0,previousPrice=new Exact(-1);
 volume=new Exact(0);quote=new Exact(0);delta=new Exact(0);quoteDelta=new Exact(0);
 const lower=low.div(row).floor().mul(row),upper=high.div(row).floor().mul(row);
 for(const cell of b.cells){
  fields(cell,'buy,buyNotional,price,sell,sellNotional,trades');
  const price=decimal(cell.price,0),buy=decimal(cell.buy,0),sell=decimal(cell.sell,0),bn=decimal(cell.buyNotional,0),sn=decimal(cell.sellNotional,0);
  if(price.lte(previousPrice)||!price.div(row).isInteger()||price.lt(lower)||price.gt(upper)||buy.add(sell).lte(0)||buy.isZero()&&!bn.isZero()||sell.isZero()&&!sn.isZero())throw Error('Invalid checkpoint footprint row');
  previousPrice=price;trades+=integer(cell.trades,1);if(!Number.isSafeInteger(trades))throw Error('Checkpoint trade count overflow');
  cells.set(cell.price,cell as AggregatedCell);
  volume=volume.add(buy).add(sell);quote=quote.add(bn).add(sn);delta=delta.add(buy).sub(sell);quoteDelta=quoteDelta.add(bn).sub(sn);
 }
 if(integer(b.trades,1)!==trades||!volume.eq(decimal(b.volume,0))||!quote.eq(decimal(b.quoteVolume,0))||!delta.eq(decimal(b.delta))||!quoteDelta.eq(decimal(b.quoteDelta)))throw Error('Checkpoint candle and footprint totals disagree');
 validateAggregationSizes(b.tradeSizes,context.tradeSizeBoundaries,b as any);
 }
 const minDelta=decimal(b.minDelta),maxDelta=decimal(b.maxDelta),minQuoteDelta=decimal(b.minQuoteDelta),maxQuoteDelta=decimal(b.maxQuoteDelta);
 if(!validDeltaExtrema(volume,delta,minDelta,maxDelta)||!validDeltaExtrema(quote,quoteDelta,minQuoteDelta,maxQuoteDelta))throw Error('Invalid checkpoint delta extrema');
 if(!thin)validateCandleSessionStatistics(b as any,c.sourceTotals);
 if(b.cumulativeDelta!==c.sourceTotals.delta||b.cumulativeQuoteDelta!==c.sourceTotals.quoteDelta)throw Error('Checkpoint current cumulative totals disagree');
 // These fields are in the retained duplicate window even when the first
 // execution of a long-running candle has already been evicted.
 const first=c.dedup.findIndex((entry:string[])=>entry[0]===b.firstExecution);
 if(first<0&&b.trades<=c.dedup.length||first>=0&&b.trades!==c.dedup.length-first)throw Error('Checkpoint candle execution count mismatch');
 if(first>=0){const initial=JSON.parse(c.dedup[first][1]);if(initial[2]!==b.open||context.spec.kind==='trend-reversal'&&initial[1]!==b.openTimeMs)throw Error('Checkpoint opening execution mismatch');}
 const retained=new Map<string,{buy:Decimal;sell:Decimal;buyNotional:Decimal;sellNotional:Decimal;trades:number}>();
 const suffix=c.dedup.slice(Math.max(0,first));let pathDelta=new Exact(b.delta),pathQuoteDelta=new Exact(b.quoteDelta);
 for(const [,fingerprint] of suffix){const [,,,quantity,notional,side]=JSON.parse(fingerprint),sign=side==='buy'?1:-1;pathDelta=pathDelta.sub(new Exact(quantity).mul(sign));pathQuoteDelta=pathQuoteDelta.sub(new Exact(notional).mul(sign));}
 let pathMin=pathDelta,pathMax=pathDelta,pathQuoteMin=pathQuoteDelta,pathQuoteMax=pathQuoteDelta;
 if(first>=0&&(!pathDelta.isZero()||!pathQuoteDelta.isZero()))throw Error('Checkpoint opening delta mismatch');
 const observedDays=new Map<number,AggregationUtcDay>(),retainedIds=new Set<string>();
 const observedSizes=context.tradeSizeBoundaries?emptyAggregationSizes(context.tradeSizeBoundaries):undefined;
 let observedVolume=new Exact(0),observedQuote=new Exact(0),observedHigh=low,observedLow=high;
 for(const [execution,fingerprint] of suffix){
  const [,time,price,quantity,notional,side]=JSON.parse(fingerprint);
  if(observedSizes)observeAggregationSize(observedSizes,side,new Exact(notional));
  if(time<b.openTimeMs||time>b.closeTimeMs)throw Error('Checkpoint candle execution time mismatch');
  const executionPrice=new Exact(price);
  if(thin){
   observedVolume=observedVolume.add(quantity);observedQuote=observedQuote.add(notional);
   observedLow=Exact.min(observedLow,executionPrice);observedHigh=Exact.max(observedHigh,executionPrice);
  }else{
  const key=executionPrice.div(row).floor().mul(row).toString(),cell=cells.get(key);observeUtcDay(observedDays,{id:execution,timeMs:time,price:executionPrice,quantity:new Exact(quantity)});retainedIds.add(execution);
  const sums=retained.get(key)??{buy:new Exact(0),sell:new Exact(0),buyNotional:new Exact(0),sellNotional:new Exact(0),trades:0};
  if(side==='buy'){sums.buy=sums.buy.add(quantity);sums.buyNotional=sums.buyNotional.add(notional);}else{sums.sell=sums.sell.add(quantity);sums.sellNotional=sums.sellNotional.add(notional);}sums.trades++;retained.set(key,sums);
  if(!cell||sums.buy.gt(cell.buy)||sums.sell.gt(cell.sell)||sums.buyNotional.gt(cell.buyNotional)||sums.sellNotional.gt(cell.sellNotional)||sums.trades>cell.trades)throw Error('Checkpoint execution absent from footprint');
  }
  const sign=side==='buy'?1:-1;pathDelta=pathDelta.add(new Exact(quantity).mul(sign));pathQuoteDelta=pathQuoteDelta.add(new Exact(notional).mul(sign));
  pathMin=Exact.min(pathMin,pathDelta);pathMax=Exact.max(pathMax,pathDelta);pathQuoteMin=Exact.min(pathQuoteMin,pathQuoteDelta);pathQuoteMax=Exact.max(pathQuoteMax,pathQuoteDelta);
 }
 if(pathMin.lt(minDelta)||pathMax.gt(maxDelta)||pathQuoteMin.lt(minQuoteDelta)||pathQuoteMax.gt(maxQuoteDelta)||first>=0&&(!pathMin.eq(minDelta)||!pathMax.eq(maxDelta)||!pathQuoteMin.eq(minQuoteDelta)||!pathQuoteMax.eq(maxQuoteDelta)))throw Error('Checkpoint execution path and delta extrema disagree');
 if(thin){
  if(observedLow.lt(low)||observedHigh.gt(high)||observedVolume.gt(volume)||observedQuote.gt(quote)||
    first>=0&&(!observedVolume.eq(volume)||!observedQuote.eq(quote)||!observedLow.eq(low)||!observedHigh.eq(high)))throw Error('Invalid retained formation executions');
 }else validateRetainedUtcDays(b.utcDays,observedDays,retainedIds,suffix.length===b.trades);
 if(context.sessionVwapAnchor!==undefined){const vwap=new SessionVwapReducer(context.sessionVwapAnchor);vwap.restore(c.sessionVwap,c.sourceTotals,b as any,c.time);if(!sameVwapData(vwap.candleSnapshot(c.time),b.sessionVwap))throw Error('Checkpoint VWAP endpoint mismatch');}
 if(observedSizes)validateRetainedAggregationSizes(b.tradeSizes!,observedSizes,suffix.length===b.trades);
 return structuredClone(c) as unknown as AggregationCheckpoint;
}
