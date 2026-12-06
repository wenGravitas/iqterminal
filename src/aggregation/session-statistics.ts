import {Decimal} from 'decimal.js';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
export const AGGREGATION_SESSION_LIMITS=Object.freeze({dayMs:86400000,daysPerCandle:18000,retainedDays:18000});
/** Observations since this reducer's explicit anchor, not all-time market totals. */
export interface AggregationSourceTotals {volume:string;quoteVolume:string;delta:string;quoteDelta:string;trades:number}
/** Only observed UTC days. Times and first-touch identities refer to executions,
 * never candle opening buckets or synthetic threshold prices. */
export interface AggregationUtcDay {
 /** UTC midnight in milliseconds. Unobserved days are never inserted. */
 day:number;firstTimeMs:number;lastTimeMs:number;firstExecution:string;lastExecution:string;trades:number;
 open:string;close:string;volume:string;high:string;low:string;highTimeMs:number;lowTimeMs:number;highExecution:string;lowExecution:string;
}
export const emptySourceTotals=():AggregationSourceTotals=>({volume:'0',quoteVolume:'0',delta:'0',quoteDelta:'0',trades:0});
export function observeUtcDay(parts:Map<number,AggregationUtcDay>,trade:{id:string;timeMs:number;price:Decimal;quantity:Decimal}){
 const day=Math.floor(trade.timeMs/AGGREGATION_SESSION_LIMITS.dayMs)*AGGREGATION_SESSION_LIMITS.dayMs;
 const part=parts.get(day)??{day,firstTimeMs:trade.timeMs,lastTimeMs:trade.timeMs,firstExecution:trade.id,lastExecution:trade.id,trades:0,open:trade.price.toString(),close:trade.price.toString(),volume:'0',high:trade.price.toString(),low:trade.price.toString(),highTimeMs:trade.timeMs,lowTimeMs:trade.timeMs,highExecution:trade.id,lowExecution:trade.id};
 if(trade.price.gt(part.high)){part.high=trade.price.toString();part.highTimeMs=trade.timeMs;part.highExecution=trade.id;}
 if(trade.price.lt(part.low)){part.low=trade.price.toString();part.lowTimeMs=trade.timeMs;part.lowExecution=trade.id;}
 part.lastTimeMs=trade.timeMs;part.lastExecution=trade.id;part.close=trade.price.toString();part.volume=new Exact(part.volume).add(trade.quantity).toString();part.trades++;parts.set(day,part);
}
export function validateRetainedUtcDays(parts:readonly AggregationUtcDay[],observed:ReadonlyMap<number,AggregationUtcDay>,retainedIds:ReadonlySet<string>,complete:boolean){
 for(const part of parts){
  const seen=observed.get(part.day);if(!seen){if(complete)throw Error('Checkpoint UTC day absent from executions');continue;}
  const firstKnown=retainedIds.has(part.firstExecution);
  if(seen.trades>part.trades||firstKnown!==(seen.trades===part.trades)||seen.lastExecution!==part.lastExecution||seen.lastTimeMs!==part.lastTimeMs||seen.close!==part.close||new Exact(seen.volume).gt(part.volume)||new Exact(seen.high).gt(part.high)||new Exact(seen.low).lt(part.low))throw Error('Checkpoint UTC day and execution suffix disagree');
  if(firstKnown&&Object.keys(part).some(key=>part[key as keyof AggregationUtcDay]!==seen[key as keyof AggregationUtcDay]))throw Error('Checkpoint UTC day first-touch mismatch');
  for(const side of ['high','low'] as const){const execution=side==='high'?'highExecution':'lowExecution',time=side==='high'?'highTimeMs':'lowTimeMs';if(retainedIds.has(part[execution])&&(part[side]!==seen[side]||part[execution]!==seen[execution]||part[time]!==seen[time]))throw Error('Checkpoint UTC day retained first-touch mismatch');}
 }
}
function fields(value:unknown,names:string):asserts value is Record<string,any>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!==names)throw Error('Invalid aggregation session fields');}
function integer(value:unknown,min=0){if(!Number.isSafeInteger(value)||Number(value)<min)throw Error('Invalid aggregation session integer');return Number(value);}
function id(value:unknown):asserts value is string {if(typeof value!=='string'||!value.length||value.length>256)throw Error('Invalid aggregation session execution');}
export function sessionDecimal(value:unknown,minimum?:number){
 if(typeof value!=='string'||value.length>100||! /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(value))throw Error('Invalid aggregation session decimal');
 const number=new Exact(value),display=number.toNumber();
 if(!number.isFinite()||number.toString()!==value||number.sd()>80||!Number.isFinite(display)||display===0&&!number.isZero()||minimum!==undefined&&number.lt(minimum))throw Error('Invalid aggregation session decimal');return number;
}
export function validateSourceTotals(value:unknown):asserts value is AggregationSourceTotals {
 fields(value,'delta,quoteDelta,quoteVolume,trades,volume');const volume=sessionDecimal(value.volume,0),quote=sessionDecimal(value.quoteVolume,0),delta=sessionDecimal(value.delta),signedQuote=sessionDecimal(value.quoteDelta);integer(value.trades);
 if(delta.abs().gt(volume)||signedQuote.abs().gt(quote)||value.trades===0&&(!volume.isZero()||!quote.isZero()||!delta.isZero()||!signedQuote.isZero())||value.trades>0&&volume.lte(0)||value.trades===1&&(!delta.abs().eq(volume)||!signedQuote.abs().eq(quote)))throw Error('Invalid aggregation source totals');
}
interface CandleStatistics {
 openTimeMs:number;closeTimeMs:number;bucketEndMs:number|null;open:string;high:string;low:string;close:string;
 firstExecution:string;lastExecution:string;trades:number;volume:string;quoteVolume:string;delta:string;quoteDelta:string;
 cumulativeDelta:string;cumulativeQuoteDelta:string;utcDays:AggregationUtcDay[];
}
/** Financial/path validation shared by decoded checkpoints and profile wire
 * payloads. Source epochs/provenance remain the durable owner's responsibility.
 */
export function validateCumulativeStatistics(b:Pick<CandleStatistics,'cumulativeDelta'|'cumulativeQuoteDelta'|'volume'|'quoteVolume'|'delta'|'quoteDelta'|'trades'>,source?:AggregationSourceTotals){
 const cvd=sessionDecimal(b.cumulativeDelta),quoteCvd=sessionDecimal(b.cumulativeQuoteDelta);
 if(b.trades===1&&(!new Exact(b.delta).abs().eq(b.volume)||!new Exact(b.quoteDelta).abs().eq(b.quoteVolume)))throw Error('Invalid single-execution candle totals');
 if(source){
  const beforeVolume=new Exact(source.volume).sub(b.volume),beforeQuote=new Exact(source.quoteVolume).sub(b.quoteVolume),beforeDelta=cvd.sub(b.delta),beforeQuoteDelta=quoteCvd.sub(b.quoteDelta);
  if(b.trades>source.trades||beforeVolume.lt(0)||beforeQuote.lt(0)||b.trades<source.trades&&beforeVolume.isZero()||cvd.abs().gt(source.volume)||quoteCvd.abs().gt(source.quoteVolume)||beforeDelta.abs().gt(beforeVolume)||beforeQuoteDelta.abs().gt(beforeQuote)||b.trades===source.trades&&(!beforeVolume.isZero()||!beforeQuote.isZero()||!beforeDelta.isZero()||!beforeQuoteDelta.isZero()))throw Error('Invalid aggregation cumulative totals');
 }
}
export function validateCandleSessionStatistics(b:CandleStatistics,source?:AggregationSourceTotals,sequence?:(id:unknown)=>number){
 validateCumulativeStatistics(b,source);
 if(!Array.isArray(b.utcDays)||!b.utcDays.length||b.utcDays.length>AGGREGATION_SESSION_LIMITS.daysPerCandle)throw Error('Aggregation UTC day capacity');
 let previous=-1,count=0,volume=new Exact(0),high=new Exact(b.low),low=new Exact(b.high),lastSequence=-1;
 for(const part of b.utcDays){
  fields(part,'close,day,firstExecution,firstTimeMs,high,highExecution,highTimeMs,lastExecution,lastTimeMs,low,lowExecution,lowTimeMs,open,trades,volume');
  integer(part.day);integer(part.firstTimeMs);integer(part.lastTimeMs);integer(part.highTimeMs);integer(part.lowTimeMs);integer(part.trades,1);
  for(const field of ['firstExecution','lastExecution','highExecution','lowExecution'] as const)id(part[field]);
  const maximum=sessionDecimal(part.high,0),minimum=sessionDecimal(part.low,0),open=sessionDecimal(part.open,0),close=sessionDecimal(part.close,0),weight=sessionDecimal(part.volume,0);
  if(weight.lte(0)||open.lt(minimum)||open.gt(maximum)||close.lt(minimum)||close.gt(maximum))throw Error('Invalid aggregation UTC day OHLC/volume');
  if(part.day%AGGREGATION_SESSION_LIMITS.dayMs||part.day<=previous||part.firstTimeMs<part.day||part.lastTimeMs>=part.day+AGGREGATION_SESSION_LIMITS.dayMs||part.firstTimeMs>part.lastTimeMs||part.firstTimeMs<b.openTimeMs||part.lastTimeMs>b.closeTimeMs||part.highTimeMs<part.firstTimeMs||part.highTimeMs>part.lastTimeMs||part.lowTimeMs<part.firstTimeMs||part.lowTimeMs>part.lastTimeMs||minimum.lte(0)||maximum.lt(minimum)||maximum.gt(b.high)||minimum.lt(b.low))throw Error('Invalid aggregation UTC day extrema');
  if(part.trades===1&&(part.firstExecution!==part.lastExecution||part.highExecution!==part.firstExecution||part.lowExecution!==part.firstExecution||part.firstTimeMs!==part.lastTimeMs||part.highTimeMs!==part.firstTimeMs||part.lowTimeMs!==part.firstTimeMs||!maximum.eq(minimum)))throw Error('Invalid single-execution UTC day');
  if(sequence){const first=sequence(part.firstExecution),last=sequence(part.lastExecution),hi=sequence(part.highExecution),lo=sequence(part.lowExecution);if(first<=lastSequence||last<first||first<sequence(b.firstExecution)||last>sequence(b.lastExecution)||hi<first||hi>last||lo<first||lo>last||part.trades>last-first+1)throw Error('Invalid UTC day execution order');lastSequence=last;}
  previous=part.day;count+=part.trades;volume=volume.add(weight);high=Exact.max(high,maximum);low=Exact.min(low,minimum);
 }
 const first=b.utcDays[0]!,last=b.utcDays.at(-1)!;
 if(!Number.isSafeInteger(count)||count!==b.trades||!volume.eq(b.volume)||!high.eq(b.high)||!low.eq(b.low)||first.firstExecution!==b.firstExecution||last.lastExecution!==b.lastExecution||last.lastTimeMs!==b.closeTimeMs||b.bucketEndMs===null&&first.firstTimeMs!==b.openTimeMs||first.open!==b.open||last.close!==b.close)throw Error('UTC day and candle statistics disagree');
}
