import {kernelTiming,kernelStart,kernelEnd} from './trace-kernel';
import {Decimal} from 'decimal.js';
import {aggregationKey,aggregationSpec,timeBucket,type AggregationSpec} from './spec';
import {validateAggregationCheckpoint} from './checkpoint';
import {AGGREGATION_SESSION_LIMITS,emptySourceTotals,observeUtcDay,type AggregationSourceTotals,type AggregationUtcDay} from './session-statistics';
import {aggregationSizeBoundaries,emptyAggregationSizes,observeAggregationSize,type AggregationSizeProfile} from './size-statistics';
import {SessionVwapReducer,type SessionVwapState,type VwapEndpoint} from './session-vwap';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
/** Disposable reducer/cache generation; independent of saved user specifications. */
export const AGGREGATION_REDUCER_VERSION=4;
export interface AggregationTrade {id:string;sequence:string;timeMs:number;price:string;quantity:string;quoteNotional:string;side:'buy'|'sell'}
export interface AggregatedCell {price:string;buy:string;sell:string;buyNotional:string;sellNotional:string;trades:number}
export interface AggregatedCandle {
 id:string;ordinal:number;openTimeMs:number;closeTimeMs:number;bucketEndMs:number|null;
 open:string;high:string;low:string;close:string;volume:string;quoteVolume:string;delta:string;quoteDelta:string;trades:number;
 /** Exact extrema along the ordered execution path, including its initial zero. */
 minDelta:string;maxDelta:string;minQuoteDelta:string;maxQuoteDelta:string;
 cumulativeDelta:string;cumulativeQuoteDelta:string;utcDays:AggregationUtcDay[];
 tradeSizes?:AggregationSizeProfile;
 sessionVwap?:VwapEndpoint[];
 firstExecution:string;lastExecution:string;closed:boolean;cells:AggregatedCell[];
}
export interface CertifiedAggregationStart {firstExecution:string;open:string;direction:1|-1}
export interface AggregationOptions {certifiedStart?:CertifiedAggregationStart;source:string;spec:AggregationSpec;tickSize:string;rowPrice:string;maxCells?:number;dedupCapacity?:number;tradeSizeBoundaries?:string[];sessionVwap?:{anchorFrom:number}}
export interface AggregationCheckpoint {version:4;key:string;current:AggregatedCandle|null;direction:number;ordinal:number;sequence:string|null;time:number;dedup:[string,string][];sourceTotals:AggregationSourceTotals;sessionVwap?:SessionVwapState}
function positive(value:string,zero=false) {
 if(typeof value!=='string'||value.length>64||!/^\d+(?:\.\d+)?$/.test(value))throw Error('Invalid trade decimal');
 const d=new Exact(value);if(zero?d.lt(0):d.lte(0))throw Error('Invalid trade decimal');return d;
}
/** Ordered execution reducer. One actual trade updates exactly one candle. */
export class CandleAggregator {
 readonly spec:AggregationSpec;
 readonly key:string;
 private readonly source:string;
 private tick:Decimal;private row:Decimal;private continuation:Decimal|null=null;private reversal:Decimal|null=null;
 private current:AggregatedCandle|null=null;private cells=new Map<string,AggregatedCell>();
 private days=new Map<number,AggregationUtcDay>();private sourceTotals=emptySourceTotals();
 private direction=0;private ordinal=0;private sequence:bigint|null=null;private time=-1;
 private dedup=new Map<string,string>();private maxCells:number;private dedupCapacity:number;
 private readonly sizeBoundaries?:string[];
 private readonly vwap?:SessionVwapReducer;private readonly certifiedStart?:CertifiedAggregationStart;
 constructor(options:AggregationOptions){
  this.source=options.source;
  this.spec=Object.freeze(aggregationSpec(options.spec));this.tick=positive(options.tickSize);this.row=positive(options.rowPrice);
  if(!options.source||options.source.length>256||!this.row.div(this.tick).isInteger())throw Error('Invalid instrument or price grouping');
  this.maxCells=options.maxCells??18000;this.dedupCapacity=options.dedupCapacity??2048;
  if(!Number.isSafeInteger(this.maxCells)||this.maxCells<1||this.maxCells>18000||!Number.isSafeInteger(this.dedupCapacity)||this.dedupCapacity<1||this.dedupCapacity>8192)throw Error('Invalid aggregation bounds');
  this.sizeBoundaries=options.tradeSizeBoundaries===undefined?undefined:aggregationSizeBoundaries(options.tradeSizeBoundaries);
  if(options.certifiedStart!==undefined){const s=options.certifiedStart;if(!s||this.spec.kind!=='trend-reversal'||typeof s.firstExecution!=='string'||!s.firstExecution.length||s.firstExecution.length>256||![-1,1].includes(s.direction)||typeof s.open!=='string'||s.open.length>100||! /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(s.open))throw Error('Invalid certified aggregation start');const open=new Exact(s.open);if(!open.isFinite()||!Number.isFinite(open.toNumber())||open.toNumber()<=0||!open.gt(0)||open.sd()>80)throw Error('Invalid certified opening price');this.certifiedStart={firstExecution:s.firstExecution,open:open.toString(),direction:s.direction};this.direction=s.direction;}
  if(options.sessionVwap)this.vwap=new SessionVwapReducer(options.sessionVwap.anchorFrom);
  this.key=JSON.stringify([AGGREGATION_REDUCER_VERSION,options.source,aggregationKey(this.spec),this.tick.toString(),this.row.toString(),...(this.sizeBoundaries?[this.sizeBoundaries]:[]),...(this.vwap?[['session-vwap:1',this.vwap.anchorFrom]]:[]),...(this.certifiedStart?[['certified-start:1',this.certifiedStart]]:[])]);
  if(this.spec.kind==='trend-reversal'){
   const multiplier=this.spec.distanceUnit==='ticks'?this.tick:new Exact(1);
   this.continuation=new Exact(this.spec.continuation).mul(multiplier);this.reversal=new Exact(this.spec.reversal).mul(multiplier);
   // Quote-distance thresholds may lie between native ticks. Actual execution
   // prices can be finer than the order-entry tick and retain their overshoot.
  }
 }
 push(trade:AggregationTrade):{closed:AggregatedCandle|null;duplicate:boolean}{
  if(!trade||typeof trade.id!=='string'||!trade.id.length||trade.id.length>256||!/^\d{1,40}$/.test(trade.sequence)||!Number.isSafeInteger(trade.timeMs)||trade.timeMs<0||!['buy','sell'].includes(trade.side))throw Error('Invalid execution');
  const normalizationStarted=kernelTiming?kernelStart():undefined;
  const price=positive(trade.price),qty=positive(trade.quantity),quote=positive(trade.quoteNotional,true),sequence=BigInt(trade.sequence);
  if(kernelTiming)kernelEnd(normalizationStarted);
  const fingerprint=JSON.stringify([sequence.toString(),trade.timeMs,price.toString(),qty.toString(),quote.toString(),trade.side]);
  if(this.sequence===null&&this.certifiedStart&&(trade.id!==this.certifiedStart.firstExecution||!price.eq(this.certifiedStart.open)))throw Error('Execution does not match certified boundary');
  const seen=this.dedup.get(trade.id);
  if(seen!==undefined){if(seen!==fingerprint)throw Error('Conflicting duplicate execution');return {closed:null,duplicate:true};}
  if(this.sequence!==null&&sequence<=this.sequence||trade.timeMs<this.time)throw Error('Out-of-order execution: reconcile from an authoritative checkpoint');
  if(this.vwap&&trade.timeMs<this.vwap.anchorFrom)throw Error('Execution predates session VWAP coverage');
  const bucket=this.spec.kind==='time'?timeBucket(this.spec,trade.timeMs):null;
  const cellPrice=price.div(this.row).floor().mul(this.row).toString();
  const newTimeBucket=!!this.current&&!!bucket&&bucket.from!==this.current.openTimeMs;
  const day=Math.floor(trade.timeMs/AGGREGATION_SESSION_LIMITS.dayMs)*AGGREGATION_SESSION_LIMITS.dayMs;
  if(this.sourceTotals.trades>=Number.MAX_SAFE_INTEGER)throw Error('Aggregation execution count exhausted');
  if(this.current&&!newTimeBucket&&!this.days.has(day)&&this.days.size>=AGGREGATION_SESSION_LIMITS.daysPerCandle)throw Error('Aggregation UTC day budget exceeded');
  if(this.current&&!newTimeBucket&&!this.cells.has(cellPrice)&&this.cells.size>=this.maxCells)throw Error('Footprint cell budget exceeded');
  let closed:AggregatedCandle|null=null;
  if(newTimeBucket){this.current!.closed=true;const through=this.current!.bucketEndMs!;closed=this.snapshot(through);this.vwap?.closeCandle(through);this.current=null;this.cells.clear();this.days.clear();}
  if(!this.current){
   const id=this.spec.kind==='time'?String(bucket!.from):trade.id;
   this.current={id:JSON.stringify([this.source,aggregationKey(this.spec),id]),ordinal:this.ordinal++,openTimeMs:bucket?.from??trade.timeMs,closeTimeMs:trade.timeMs,bucketEndMs:bucket?.to??null,
    open:price.toString(),high:price.toString(),low:price.toString(),close:price.toString(),volume:'0',quoteVolume:'0',delta:'0',quoteDelta:'0',minDelta:'0',maxDelta:'0',minQuoteDelta:'0',maxQuoteDelta:'0',cumulativeDelta:this.sourceTotals.delta,cumulativeQuoteDelta:this.sourceTotals.quoteDelta,utcDays:[],trades:0,firstExecution:trade.id,lastExecution:trade.id,closed:false,cells:[]};
   if(this.sizeBoundaries)this.current.tradeSizes=emptyAggregationSizes(this.sizeBoundaries);
  }
  const b=this.current,sign=trade.side==='buy'?1:-1;
  const totals=this.sourceTotals;this.sourceTotals={volume:new Exact(totals.volume).add(qty).toString(),quoteVolume:new Exact(totals.quoteVolume).add(quote).toString(),delta:new Exact(totals.delta).add(qty.mul(sign)).toString(),quoteDelta:new Exact(totals.quoteDelta).add(quote.mul(sign)).toString(),trades:totals.trades+1};
  b.cumulativeDelta=this.sourceTotals.delta;b.cumulativeQuoteDelta=this.sourceTotals.quoteDelta;
  observeUtcDay(this.days,{id:trade.id,timeMs:trade.timeMs,price,quantity:qty});
  this.vwap?.observe(this.days.get(day)!,b);
  b.high=Exact.max(b.high,price).toString();b.low=Exact.min(b.low,price).toString();b.close=price.toString();b.closeTimeMs=trade.timeMs;b.lastExecution=trade.id;
  b.volume=new Exact(b.volume).add(qty).toString();b.quoteVolume=new Exact(b.quoteVolume).add(quote).toString();b.delta=new Exact(b.delta).add(qty.mul(sign)).toString();b.quoteDelta=new Exact(b.quoteDelta).add(quote.mul(sign)).toString();b.trades++;
  if(b.tradeSizes)observeAggregationSize(b.tradeSizes,trade.side,quote);
  b.minDelta=Exact.min(b.minDelta,b.delta).toString();b.maxDelta=Exact.max(b.maxDelta,b.delta).toString();
  b.minQuoteDelta=Exact.min(b.minQuoteDelta,b.quoteDelta).toString();b.maxQuoteDelta=Exact.max(b.maxQuoteDelta,b.quoteDelta).toString();
  const cell=this.cells.get(cellPrice)??{price:cellPrice,buy:'0',sell:'0',buyNotional:'0',sellNotional:'0',trades:0};
  if(sign===1){cell.buy=new Exact(cell.buy).add(qty).toString();cell.buyNotional=new Exact(cell.buyNotional).add(quote).toString();}else{cell.sell=new Exact(cell.sell).add(qty).toString();cell.sellNotional=new Exact(cell.sellNotional).add(quote).toString();}
  cell.trades++;this.cells.set(cellPrice,cell);
  if(this.spec.kind==='trend-reversal'){
   const change=price.sub(b.open);if(this.direction===0&&!change.isZero())this.direction=change.gt(0)?1:-1;
   const directional=change.mul(this.direction);
   if(this.direction!==0&&(directional.gte(this.continuation!)||directional.lte(this.reversal!.neg()))){
    if(directional.lt(0))this.direction=-this.direction;
    b.closed=true;closed=this.snapshot();this.vwap?.closeCandle(trade.timeMs);this.current=null;this.cells.clear();this.days.clear();
   }
  }
  this.sequence=sequence;this.time=trade.timeMs;this.dedup.set(trade.id,fingerprint);
  while(this.dedup.size>this.dedupCapacity)this.dedup.delete(this.dedup.keys().next().value!);
  return {closed,duplicate:false};
 }
 snapshot(throughMs=this.current?.closeTimeMs??this.time):AggregatedCandle|null{return this.current?{...this.current,...(this.current.tradeSizes?{tradeSizes:structuredClone(this.current.tradeSizes)}:{}),...(this.vwap?{sessionVwap:this.vwap.candleSnapshot(throughMs)}:{}),cells:[...this.cells.values()].map(c=>({...c})).sort((a,b)=>new Exact(a.price).cmp(b.price)),utcDays:[...this.days.values()].map(part=>({...part}))}:null;}
 sessionVwapSnapshot(throughMs:number){return this.vwap?.snapshot(throughMs);}
 checkpoint():AggregationCheckpoint{return {version:AGGREGATION_REDUCER_VERSION,key:this.key,current:this.snapshot(),direction:this.direction,ordinal:this.ordinal,sequence:this.sequence?.toString()??null,time:this.time,dedup:[...this.dedup],sourceTotals:{...this.sourceTotals},...(this.vwap?{sessionVwap:this.vwap.checkpoint()}:{})};}
 restore(checkpoint:unknown){
  const copy=validateAggregationCheckpoint(checkpoint,{key:this.key,source:this.source,spec:this.spec,tick:this.tick.toString(),row:this.row.toString(),maxCells:this.maxCells,dedupCapacity:this.dedupCapacity,tradeSizeBoundaries:this.sizeBoundaries,sessionVwapAnchor:this.vwap?.anchorFrom,certifiedStart:this.certifiedStart});
  this.vwap?.restore(copy.sessionVwap,copy.sourceTotals,copy.current,copy.time);
  this.current=copy.current;this.direction=copy.direction;this.ordinal=copy.ordinal;this.sequence=copy.sequence===null?null:BigInt(copy.sequence);this.time=copy.time;this.dedup=new Map(copy.dedup);this.cells=new Map(copy.current?.cells.map(c=>[c.price,c])??[]);
  this.days=new Map(copy.current?.utcDays.map(part=>[part.day,part])??[]);this.sourceTotals=copy.sourceTotals;
 }
}
