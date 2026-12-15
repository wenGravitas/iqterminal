import {kernelTiming,kernelStart,kernelEnd} from './trace-kernel';
import {Decimal} from 'decimal.js';
import {aggregationKey,aggregationSpec,timeBucket,type AggregationSpec} from './spec';
import {validateFormationCheckpoint} from './checkpoint';
import {emptySourceTotals} from './session-statistics';
import type {AggregatedCandle,AggregationCheckpoint,AggregationOptions,AggregationTrade,CertifiedAggregationStart} from './engine';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
export type FormationCandle=Omit<AggregatedCandle,'cells'|'utcDays'|'tradeSizes'|'sessionVwap'>;
export type FormationCheckpoint=Omit<AggregationCheckpoint,'version'|'current'|'sessionVwap'>&{version:1;current:FormationCandle|null};
export type FormationOptions=Pick<AggregationOptions,'source'|'spec'|'tickSize'|'certifiedStart'|'dedupCapacity'>&{
 epoch:string;anchorFrom:number;origin:'canonical'|'certified'|'session';orderVersion:number;unitsVersion:number;
 granularity:'aggregate-trade'|'trade';clock:'event'|'observed';
};
export type Assignment={duplicate:true;closed:null}|{duplicate:false;closed:FormationCandle|null;member:Readonly<FormationCandle>;price:Decimal;qty:Decimal;quote:Decimal};
function positive(value:string,zero=false) {
 if(typeof value!=='string'||value.length>64||!/^\d+(?:\.\d+)?$/.test(value))throw Error('Invalid trade decimal');
 const d=new Exact(value);if(zero?d.lt(0):d.lte(0))throw Error('Invalid trade decimal');return d;
}
/** Ordered execution reducer. One actual trade updates exactly one candle. */
export class FormationKernel {
 readonly spec:AggregationSpec;
 readonly key:string;
 private readonly source:string;
 private tick:Decimal;private continuation:Decimal|null=null;private reversal:Decimal|null=null;
 private current:FormationCandle|null=null;
 private sourceTotals=emptySourceTotals();
 private direction=0;private ordinal=0;private sequence:bigint|null=null;private time=-1;
 private dedup=new Map<string,string>();private dedupCapacity:number;
 private readonly anchor:number;
 private readonly certifiedStart?:CertifiedAggregationStart;
 constructor(options:FormationOptions){
  if(Object.keys(options).some(k=>!['source','epoch','anchorFrom','origin','orderVersion','unitsVersion','granularity','clock','spec','tickSize','dedupCapacity','certifiedStart'].includes(k))||
   options.certifiedStart&&Object.keys(options.certifiedStart).sort().join(',')!=='direction,firstExecution,open'||
   Object.keys(options.spec).sort().join(',')!==(options.spec.kind==='time'?'kind,period,unit,version':'continuation,distanceUnit,kind,reversal,version'))throw Error('Invalid formation fields');
  const {source,epoch,anchorFrom,origin,orderVersion,unitsVersion,granularity,clock}=options;
  if(typeof source!=='string'||typeof epoch!=='string'||!/^([^:\s]+:){2}[^:\s]+$/.test(source)||!/^[a-f0-9]{64}$/.test(epoch)||
    !Number.isSafeInteger(anchorFrom)||anchorFrom<0||!['canonical','certified','session'].includes(origin)||
    (origin==='certified')!==(options.certifiedStart!==undefined)||![orderVersion,unitsVersion].every(n=>Number.isSafeInteger(n)&&n>0)||
    !['trade','aggregate-trade'].includes(granularity)||!['event','observed'].includes(clock))throw Error('Invalid formation domain');
  this.anchor=anchorFrom;
  this.source=source;
  this.spec=Object.freeze(aggregationSpec(options.spec));this.tick=positive(options.tickSize);
  if(!options.source||options.source.length>256)throw Error('Invalid instrument or price grouping');
  this.dedupCapacity=options.dedupCapacity??2048;
  if(!Number.isSafeInteger(this.dedupCapacity)||this.dedupCapacity<1||this.dedupCapacity>8192)throw Error('Invalid aggregation bounds');
  if(options.certifiedStart!==undefined){const s=options.certifiedStart;if(!s||this.spec.kind!=='trend-reversal'||typeof s.firstExecution!=='string'||!s.firstExecution.length||s.firstExecution.length>256||![-1,1].includes(s.direction)||typeof s.open!=='string'||s.open.length>100||! /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(s.open))throw Error('Invalid certified aggregation start');const open=new Exact(s.open);if(!open.isFinite()||!Number.isFinite(open.toNumber())||open.toNumber()<=0||!open.gt(0)||open.sd()>80)throw Error('Invalid certified opening price');this.certifiedStart={firstExecution:s.firstExecution,open:open.toString(),direction:s.direction};this.direction=s.direction;}
  this.key=JSON.stringify(['formation:1',source,epoch,granularity,clock,orderVersion,unitsVersion,
   this.tick.toString(),aggregationKey(this.spec),origin,anchorFrom,this.certifiedStart??null]);
  if(this.spec.kind==='trend-reversal'){
   const multiplier=this.spec.distanceUnit==='ticks'?this.tick:new Exact(1);
   this.continuation=new Exact(this.spec.continuation).mul(multiplier);this.reversal=new Exact(this.spec.reversal).mul(multiplier);
   // Quote-distance thresholds may lie between native ticks. Actual execution
   // prices can be finer than the order-entry tick and retain their overshoot.
  }
 }
 push(trade:AggregationTrade):Assignment{
  if(!trade||typeof trade.id!=='string'||!trade.id.length||trade.id.length>256||typeof trade.sequence!=='string'||!/^\d{1,40}$/.test(trade.sequence)||!Number.isSafeInteger(trade.timeMs)||trade.timeMs<this.anchor||!['buy','sell'].includes(trade.side))throw Error('Invalid execution');
  const normalizationStarted=kernelTiming?kernelStart():undefined;
  const price=positive(trade.price),qty=positive(trade.quantity),quote=positive(trade.quoteNotional,true),sequence=BigInt(trade.sequence);
  if(kernelTiming)kernelEnd(normalizationStarted);
  const fingerprint=JSON.stringify([sequence.toString(),trade.timeMs,price.toString(),qty.toString(),quote.toString(),trade.side]);
  if(this.sequence===null&&this.certifiedStart&&(trade.id!==this.certifiedStart.firstExecution||!price.eq(this.certifiedStart.open)))throw Error('Execution does not match certified boundary');
  const seen=this.dedup.get(trade.id);
  if(seen!==undefined){if(seen!==fingerprint)throw Error('Conflicting duplicate execution');return {closed:null,duplicate:true};}
  if(this.sequence!==null&&sequence<=this.sequence||trade.timeMs<this.time)throw Error('Out-of-order execution: reconcile from an authoritative checkpoint');
  const bucket=this.spec.kind==='time'?timeBucket(this.spec,trade.timeMs):null;
  const newTimeBucket=!!this.current&&!!bucket&&bucket.from!==this.current.openTimeMs;
  if(this.sourceTotals.trades>=Number.MAX_SAFE_INTEGER)throw Error('Aggregation execution count exhausted');
  let closed:FormationCandle|null=null;
  if(newTimeBucket){closed={...this.current!,closed:true};this.current=null;}
  if(!this.current){
   const id=this.spec.kind==='time'?String(bucket!.from):trade.id;
   this.current={id:JSON.stringify([this.source,aggregationKey(this.spec),id]),ordinal:this.ordinal++,openTimeMs:bucket?.from??trade.timeMs,closeTimeMs:trade.timeMs,bucketEndMs:bucket?.to??null,
    open:price.toString(),high:price.toString(),low:price.toString(),close:price.toString(),volume:'0',quoteVolume:'0',delta:'0',quoteDelta:'0',minDelta:'0',maxDelta:'0',minQuoteDelta:'0',maxQuoteDelta:'0',cumulativeDelta:this.sourceTotals.delta,cumulativeQuoteDelta:this.sourceTotals.quoteDelta,trades:0,firstExecution:trade.id,lastExecution:trade.id,closed:false};
  }
  const b=this.current,sign=trade.side==='buy'?1:-1;
  const totals=this.sourceTotals;this.sourceTotals={volume:new Exact(totals.volume).add(qty).toString(),quoteVolume:new Exact(totals.quoteVolume).add(quote).toString(),delta:new Exact(totals.delta).add(qty.mul(sign)).toString(),quoteDelta:new Exact(totals.quoteDelta).add(quote.mul(sign)).toString(),trades:totals.trades+1};
  b.cumulativeDelta=this.sourceTotals.delta;b.cumulativeQuoteDelta=this.sourceTotals.quoteDelta;
  b.high=Exact.max(b.high,price).toString();b.low=Exact.min(b.low,price).toString();b.close=price.toString();b.closeTimeMs=trade.timeMs;b.lastExecution=trade.id;
  b.volume=new Exact(b.volume).add(qty).toString();b.quoteVolume=new Exact(b.quoteVolume).add(quote).toString();b.delta=new Exact(b.delta).add(qty.mul(sign)).toString();b.quoteDelta=new Exact(b.quoteDelta).add(quote.mul(sign)).toString();b.trades++;
  b.minDelta=Exact.min(b.minDelta,b.delta).toString();b.maxDelta=Exact.max(b.maxDelta,b.delta).toString();
  b.minQuoteDelta=Exact.min(b.minQuoteDelta,b.quoteDelta).toString();b.maxQuoteDelta=Exact.max(b.maxQuoteDelta,b.quoteDelta).toString();
  if(this.spec.kind==='trend-reversal'){
   const change=price.sub(b.open);if(this.direction===0&&!change.isZero())this.direction=change.gt(0)?1:-1;
   const directional=change.mul(this.direction);
   if(this.direction!==0&&(directional.gte(this.continuation!)||directional.lte(this.reversal!.neg()))){
    if(directional.lt(0))this.direction=-this.direction;
    b.closed=true;closed=b;this.current=null;
   }
  }
  this.sequence=sequence;this.time=trade.timeMs;this.dedup.set(trade.id,fingerprint);
  while(this.dedup.size>this.dedupCapacity)this.dedup.delete(this.dedup.keys().next().value!);
  return {closed,duplicate:false,member:{...b},price,qty,quote};
 }
 checkpoint():FormationCheckpoint{
  return {version:1,key:this.key,current:this.current?{...this.current}:null,direction:this.direction,ordinal:this.ordinal,
   sequence:this.sequence?.toString()??null,time:this.time,dedup:[...this.dedup],sourceTotals:{...this.sourceTotals}};
 }
 restore(value:unknown){
  const c=validateFormationCheckpoint(value,{key:this.key,source:this.source,spec:this.spec,tick:this.tick.toString(),
   dedupCapacity:this.dedupCapacity,certifiedStart:this.certifiedStart});
  if(c.sequence!==null&&(c.time<this.anchor||c.dedup.some(([,fp])=>JSON.parse(fp)[1]<this.anchor)))throw Error('Execution before formation anchor');
  this.current=c.current;this.direction=c.direction;this.ordinal=c.ordinal;this.sequence=c.sequence===null?null:BigInt(c.sequence);
  this.time=c.time;this.dedup=new Map(c.dedup);this.sourceTotals=c.sourceTotals;
 }
}
