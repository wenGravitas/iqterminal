import {aggregationKey,aggregationSpec,timeBucket,type AggregationSpec} from './spec';
export type TimeAggregation=Extract<AggregationSpec,{kind:'time'}>;
export interface AggregationSourceCapabilities {native:readonly TimeAggregation[];orderedTrades:boolean;tradeHistory:boolean}
export type AggregationSourcePlan=
 | {kind:'native';spec:TimeAggregation}
 | {kind:'candles';source:TimeAggregation;target:TimeAggregation}
 | {kind:'trades';spec:AggregationSpec;historical:boolean}
 | {kind:'unavailable';reason:string};
function fixedMs(spec:TimeAggregation){const b=timeBucket(spec,Date.UTC(2026,0,1));return spec.unit==='month'?null:b.to-b.from;}
/** Candle composition is allowed only when every target boundary is a source boundary. */
export function compatibleCandleSource(source:TimeAggregation,target:TimeAggregation){
 const a=fixedMs(source),b=fixedMs(target);
 if(source.unit==='month')return target.unit==='month'&&target.period%source.period===0;
 if(target.unit==='month')return a!==null&&a<=86400000&&86400000%a===0;
 if(a===null||b===null||a>b||b%a!==0)return false;
 const origin=timeBucket(target,Date.UTC(2026,0,7)).from;
 return timeBucket(source,origin).from===origin;
}
/** Uses observed venue capabilities, never guesses a venue's supported intervals. */
export function planAggregationSource(spec:AggregationSpec,capabilities:AggregationSourceCapabilities,options:{executionStatistics?:boolean;history?:boolean}={}):AggregationSourcePlan{
 const target=aggregationSpec(spec),history=options.history!==false;
 if(target.kind==='time'&&!options.executionStatistics){
  const native=capabilities.native.find(source=>aggregationKey(source)===aggregationKey(target));
  if(native)return {kind:'native',spec:target};
  const candidates=capabilities.native.filter(source=>compatibleCandleSource(source,target));
  candidates.sort((a,b)=>(fixedMs(b)??Number.MAX_SAFE_INTEGER)-(fixedMs(a)??Number.MAX_SAFE_INTEGER));
  if(candidates[0])return {kind:'candles',source:candidates[0],target};
 }
 if(capabilities.orderedTrades&&(!history||capabilities.tradeHistory))return {kind:'trades',spec:target,historical:capabilities.tradeHistory};
 return {kind:'unavailable',reason:options.executionStatistics?'Ordered executions with coverage are required for footprint and delta statistics':target.kind==='trend-reversal'?'Ordered execution history is required for trend reversal candles':'No compatible lower-resolution history is available; coarse candles cannot supply this interval'};
}
export interface SourceCandle {timeMs:number;open:number;high:number;low:number;close:number;volume:number;closed:boolean}
export interface ComposedTimeCandle extends SourceCandle {endMs:number;complete:boolean;sourceBars:number;missingSourceBars:number}
/** Bounded history projection. Live callers replace the changed target bucket,
 * rather than adding cumulative source volumes a second time. */
export function composeTimeCandles(input:readonly SourceCandle[],source:TimeAggregation,target:TimeAggregation,limit=5000):ComposedTimeCandle[]{
 if(!compatibleCandleSource(source,target))throw Error('Incompatible candle resolution');
 if(!Number.isSafeInteger(limit)||limit<1||limit>5000||input.length>100000)throw Error('Candle composition capacity');
 const output:ComposedTimeCandle[]=[],ends:Array<{to:number}>=[];let previous=-Infinity,expectedNext:number|null=null;
 const missing=(from:number,to:number)=>{
  if(source.unit!=='month')return Math.max(0,Math.round((to-from)/fixedMs(source)!));
  const a=new Date(from),b=new Date(to);return Math.max(0,Math.round(((b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth())/source.period));
 };
 for(const candle of input){
  if(!Number.isSafeInteger(candle.timeMs)||candle.timeMs<0||candle.timeMs<=previous||![candle.open,candle.high,candle.low,candle.close,candle.volume].every(Number.isFinite)||candle.volume<0||candle.low>Math.min(candle.open,candle.close)||candle.high<Math.max(candle.open,candle.close)||candle.low>candle.high)throw Error('Invalid ordered source candle');
  const sourceBucket=timeBucket(source,candle.timeMs);if(sourceBucket.from!==candle.timeMs)throw Error('Unaligned source candle');
  const bucket=timeBucket(target,candle.timeMs);if(sourceBucket.to>bucket.to)throw Error('Source candle crosses target boundary');
  let bar=output.at(-1);
  if(!bar||bar.timeMs!==bucket.from){
   if(output.length>=limit)throw Error('Candle composition capacity');
   bar={timeMs:bucket.from,endMs:bucket.to,open:candle.open,high:candle.high,low:candle.low,close:candle.close,volume:0,closed:true,complete:true,sourceBars:0,missingSourceBars:0};output.push(bar);ends.push({to:bucket.from});expectedNext=bucket.from;
  }
  if(expectedNext!==candle.timeMs){bar.complete=false;bar.missingSourceBars+=missing(expectedNext!,candle.timeMs);}
  bar.high=Math.max(bar.high,candle.high);bar.low=Math.min(bar.low,candle.low);bar.close=candle.close;bar.volume+=candle.volume;bar.sourceBars++;bar.closed&&=candle.closed;bar.complete&&=candle.closed;
  expectedNext=sourceBucket.to;ends[ends.length-1]!.to=sourceBucket.to;previous=candle.timeMs;
  // The last source bucket may still be forming. Never claim target completion
  // until its actual ending boundary has been covered by closed source bars.
  bar.closed&&=sourceBucket.to<=bucket.to;
 }
 for(let i=0;i<output.length;i++){
  const bar=output[i]!,coveredTo=ends[i]!.to;
  if(coveredTo<bar.endMs){bar.complete=false;bar.closed=false;bar.missingSourceBars+=missing(coveredTo,bar.endMs);}
 }
 return output;
}
