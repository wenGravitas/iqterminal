import {Decimal} from 'decimal.js';
import {aggregationSpec,aggregationKey,timeBucket,type AggregationSpec} from './spec';
import {EXECUTION_AGGREGATION_LIMITS,executionAggregationIdentity,type AggregationAfter,type AggregationDetail,type ExecutionAggregationResponse} from './wire';
import {validDeltaExtrema} from './delta-extrema';
import {validateSourceTotals,validateCumulativeStatistics,validateCandleSessionStatistics} from './session-statistics';
import {aggregationSizeBoundaries,validateAggregationSizes} from './size-statistics';
import {validateVwapEndpoint,validateVwapContinuation,validateSessionVwapSnapshot,sameVwapData,type VwapEndpoint} from './session-vwap';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
export interface ExecutionAggregationExpected {source:string;spec:AggregationSpec;detail:AggregationDetail;rowPrice:string;tickSize?:string;from:number;to:number;beforeOrdinal?:number;beforeFirstExecution?:string;historyDomain?:string;after?:AggregationAfter;tradeSizeBoundaries?:string[];sessionVwap?:boolean}
function object(value:any):asserts value is Record<string,any>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid aggregation response object');}
function integer(value:any,min=0){if(!Number.isSafeInteger(value)||value<min)throw Error('Invalid aggregation response integer');return value as number;}
function text(value:any,max=256){if(typeof value!=='string'||!value.length||value.length>max)throw Error('Invalid aggregation response text');return value as string;}
function parseDecimal(value:any,minimum?:number,canonical=true){
 if(typeof value!=='string'||value.length>100||! /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(value))throw Error('Invalid aggregation response decimal');
 const d=new Exact(value),number=d.toNumber();
 if(!d.isFinite()||!Number.isFinite(number)||number===0&&!d.isZero()||d.sd()>80||canonical&&d.toString()!==value||minimum!==undefined&&d.lt(minimum))throw Error('Invalid aggregation response decimal');return d;
}
/** Worker/server shared boundary. Exact profile totals are checked in the
 * worker; historical execution reduction never runs on the browser main thread.
 */
export function decodeExecutionAggregation(value:unknown,expected:ExecutionAggregationExpected):ExecutionAggregationResponse {
 object(value);const v=value as any,spec=aggregationSpec(v.aggregation);
 if(expected.beforeOrdinal!==undefined){integer(expected.beforeOrdinal);if(expected.after||v.mode!=='snapshot')throw Error('Invalid aggregation ordinal page response');}
 if(expected.beforeFirstExecution!==undefined){if(expected.beforeOrdinal!==undefined||expected.after||v.mode!=='snapshot'||expected.historyDomain!==v.identity)throw Error('Invalid aggregation execution page response');}else if(expected.historyDomain!==undefined)throw Error('Unexpected aggregation history domain');
 const sizeBoundaries=expected.tradeSizeBoundaries===undefined?undefined:aggregationSizeBoundaries(expected.tradeSizeBoundaries);
 const vwap=expected.detail==='session-vwap'||expected.sessionVwap===true;
 if(vwap&&expected.detail!=='footprint'&&expected.detail!=='session-vwap')throw Error('Session VWAP requires UTC day parts');
 if(expected.detail==='trade-size'&&!sizeBoundaries)throw Error('Trade-size aggregation classification required');
 if(Object.keys(v).filter(k=>k!=='error'&&k!=='sessionVwap').sort().join(',')!=='aggregation,anchorFrom,candles,coverage,detail,epoch,geometry,identity,mode,progress,source,sourceTotals,state,version'||v.version!==4||!['snapshot','patch'].includes(v.mode)||v.detail!==expected.detail||!['building','ready','unavailable'].includes(v.state)||v.source!==expected.source||aggregationKey(spec)!==aggregationKey(expected.spec)||! /^[a-f0-9]{64}$/.test(v.epoch)||v.error!==undefined&&(typeof v.error!=='string'||v.error.length>1024)||v.state==='unavailable'&&!v.error||vwap!==(v.sessionVwap!==undefined))throw Error('Aggregation response identity/state mismatch');
 integer(v.anchorFrom,1);object(v.geometry);const tick=parseDecimal(v.geometry.tickSize,0,false),row=parseDecimal(v.geometry.rowPrice,0,false);
 if(tick.lte(0)||row.lt(tick)||!row.div(tick).isInteger()||expected.tickSize!==undefined&&!tick.eq(expected.tickSize)||v.detail==='footprint'&&!row.eq(expected.rowPrice))throw Error('Aggregation response price grouping mismatch');
 if(v.identity!==executionAggregationIdentity({epoch:v.epoch,source:v.source,aggregation:spec,tickSize:v.geometry.tickSize,anchorFrom:v.anchorFrom}))throw Error('Aggregation response domain mismatch');
 object(v.progress);for(const key of ['records','pages','cursor','watermark'])integer(v.progress[key]);integer(v.progress.ordinal,-1);
 if(v.progress.cursor>v.progress.watermark||v.progress.records>v.progress.cursor||v.progress.ordinal>=v.progress.records)throw Error('Aggregation response cursor mismatch');
 validateSourceTotals(v.sourceTotals);if(v.sourceTotals.trades!==v.progress.records)throw Error('Aggregation source execution count mismatch');
 if(v.mode==='patch'&&(!expected.after||expected.after.epoch!==v.epoch||expected.after.anchorFrom!==v.anchorFrom||expected.after.cursor>v.progress.cursor))throw Error('Aggregation response continuation mismatch');
 const coverage=v.coverage;object(coverage);
 for(const key of ['from','to','stateAnchor','sourceThrough'])integer(coverage[key],1);integer(coverage.observedThrough,-1);integer(coverage.discardedBars);integer(coverage.firstRetainedOrdinal);
 if(typeof coverage.complete!=='boolean'||coverage.from!==expected.from||coverage.to!==expected.to||coverage.to<=coverage.from||coverage.stateAnchor!==v.anchorFrom||coverage.sourceThrough<=v.anchorFrom||coverage.observedThrough>=coverage.sourceThrough||coverage.firstRetainedOrdinal!==coverage.discardedBars||coverage.discardedBars>v.progress.ordinal+1||coverage.complete&&(v.state!=='ready'||coverage.from<v.anchorFrom||coverage.to>coverage.sourceThrough||coverage.discardedBars>0))throw Error('Aggregation response coverage mismatch');
 if(!Array.isArray(v.candles)||v.candles.length>EXECUTION_AGGREGATION_LIMITS.candles)throw Error('Aggregation response candle capacity');
 // Canonical amounts and prices repeat within a page. Never cache geometry
 // (which permits other spellings) or skip the field-specific sign check.
 const amounts=new Map<string,Decimal>();
 function decimal(value:unknown,minimum?:number){
  const cached=typeof value==='string'?amounts.get(value):undefined;
  if(cached){
   if(minimum!==undefined&&cached.lt(minimum))throw Error('Invalid aggregation response decimal');
   return cached;
  }
  const parsed=parseDecimal(value,minimum);
  if(amounts.size<512)amounts.set(value as string,parsed);
  return parsed;
 }
 const hasSessionParts=v.detail==='footprint'||v.detail==='session-vwap';
 let ordinal=-1,closedThrough=-1,cells=0,utcDays=0;const ids=new Set<string>();let previous:any;
 const sequence=(id:unknown)=>{const textId=text(id),prefix=v.source+':agg:';if(!textId.startsWith(prefix)||! /^[1-9]\d{0,15}$/.test(textId.slice(prefix.length)))throw Error('Invalid aggregation execution identity');return integer(Number(textId.slice(prefix.length)),1);};
 const executionBoundary=expected.beforeFirstExecution===undefined?undefined:sequence(expected.beforeFirstExecution);
 for(const b of v.candles){
  object(b);integer(b.ordinal);integer(b.openTimeMs);integer(b.closeTimeMs);
  if(expected.beforeOrdinal!==undefined&&b.ordinal>=expected.beforeOrdinal)throw Error('Aggregation candle outside ordinal page');
  if(b.ordinal<=ordinal||b.ordinal<coverage.firstRetainedOrdinal||b.ordinal>v.progress.ordinal||b.closeTimeMs<b.openTimeMs||b.openTimeMs<closedThrough||b.openTimeMs<v.anchorFrom||b.openTimeMs>=coverage.to||b.closeTimeMs<coverage.from||b.closeTimeMs>coverage.observedThrough||typeof b.closed!=='boolean')throw Error('Invalid aggregation candle order/coverage');
  ordinal=b.ordinal;closedThrough=b.closeTimeMs;
  const first=sequence(b.firstExecution),last=sequence(b.lastExecution);integer(b.trades,1);
  if(executionBoundary!==undefined&&first>=executionBoundary)throw Error('Aggregation candle outside execution page');
  if(first>last||last>v.progress.cursor||b.trades>v.progress.records||b.trades===1&&first!==last||b.trades>1&&first===last)throw Error('Invalid aggregation candle execution horizon');
  const original=JSON.stringify([v.source,aggregationKey(spec),spec.kind==='time'?String(b.openTimeMs):b.firstExecution]),id=JSON.stringify(spec.kind==='time'?[v.epoch,original]:[v.epoch,v.anchorFrom,original]);
  if(b.id!==id||ids.has(b.id))throw Error('Invalid aggregation candle identity');ids.add(b.id);
  if(spec.kind==='time'){const bucket=timeBucket(spec,b.openTimeMs);if(bucket.from!==b.openTimeMs||bucket.to!==b.bucketEndMs||b.closeTimeMs>=bucket.to||b.closed&&bucket.to>coverage.sourceThrough)throw Error('Invalid aggregation candle time bucket');}
  else if(b.bucketEndMs!==null)throw Error('Event candle has a fabricated time interval');
  const open=decimal(b.open,0),high=decimal(b.high,0),low=decimal(b.low,0),close=decimal(b.close,0),volume=decimal(b.volume,0),quote=decimal(b.quoteVolume,0),delta=decimal(b.delta),quoteDelta=decimal(b.quoteDelta);
  if([open,high,low,close,volume].some(d=>d.lte(0))||low.gt(open)||low.gt(close)||high.lt(open)||high.lt(close)||high.lt(low)||delta.abs().gt(volume)||quoteDelta.abs().gt(quote))throw Error('Invalid aggregation candle financial totals');
  if(!validDeltaExtrema(volume,delta,decimal(b.minDelta),decimal(b.maxDelta))||!validDeltaExtrema(quote,quoteDelta,decimal(b.minQuoteDelta),decimal(b.maxQuoteDelta)))throw Error('Invalid aggregation candle delta extrema');
  // Full session validation below already checks cumulative statistics.
  if(!hasSessionParts)validateCumulativeStatistics(b as any,v.sourceTotals);
  validateAggregationSizes(b.tradeSizes,sizeBoundaries,b as any);
  if(previous&&b.ordinal===previous.ordinal+1&&(!new Exact(previous.cumulativeDelta).add(b.delta).eq(b.cumulativeDelta)||!new Exact(previous.cumulativeQuoteDelta).add(b.quoteDelta).eq(b.cumulativeQuoteDelta)))throw Error('Aggregation cumulative sequence mismatch');
  if(b.ordinal===v.progress.ordinal&&(b.cumulativeDelta!==v.sourceTotals.delta||b.cumulativeQuoteDelta!==v.sourceTotals.quoteDelta))throw Error('Aggregation cumulative endpoint mismatch');
  if(!vwap&&b.sessionVwap!==undefined)throw Error('Unexpected session VWAP data');
  if(!hasSessionParts){if(b.cells!==undefined||b.utcDays!==undefined)throw Error('Unexpected footprint data on thin aggregation response');previous=b;continue;}
  validateCandleSessionStatistics(b as any,v.sourceTotals,sequence);utcDays+=b.utcDays.length;if(utcDays>EXECUTION_AGGREGATION_LIMITS.utcDays)throw Error('Aggregation response UTC day capacity');
  if(vwap){
   if(!Array.isArray(b.sessionVwap)||b.sessionVwap.length!==b.utcDays.length)throw Error('VWAP candle day partition mismatch');
   for(let i=0;i<b.sessionVwap.length;i++){
    const point=b.sessionVwap[i] as VwapEndpoint;validateVwapEndpoint(point,v.anchorFrom,v.sourceTotals);
    if(point.segment.candleId!==original||point.segment.openTimeMs!==b.openTimeMs||point.segment.bucketEndMs!==b.bucketEndMs||!sameVwapData(point.segment.part,b.utcDays[i])||point.supportToMs>coverage.sourceThrough||point.session.trades<point.segment.part.trades||sequence(point.session.firstExecution)>sequence(point.segment.part.firstExecution)||sequence(point.session.lastExecution)!==sequence(point.segment.part.lastExecution)||point.session.firstTimeMs>point.segment.part.firstTimeMs||new Exact(point.session.high).lt(point.segment.part.high)||new Exact(point.session.low).gt(point.segment.part.low))throw Error('VWAP endpoint candle/coverage mismatch');
    const prior=i>0?undefined:previous&&b.ordinal===previous.ordinal+1?previous.sessionVwap?.at(-1)?.session:undefined;
    if(i>0||prior||point.session.trades===point.segment.part.trades)validateVwapContinuation(point,prior);
   }
  }
  previous=b;
  if(v.detail==='session-vwap'){if(b.cells!==undefined)throw Error('Unexpected footprint rows on VWAP response');continue;}
  if(!Array.isArray(b.cells)||!b.cells.length||(cells+=b.cells.length)>EXECUTION_AGGREGATION_LIMITS.cells)throw Error('Aggregation response footprint capacity');
  let prior=new Exact(-1),quantity=new Exact(0),notional=new Exact(0),signed=new Exact(0),signedQuote=new Exact(0),trades=0;const prices=new Set<string>();
  const lower=low.div(row).floor().mul(row),upper=low===high?lower:high.div(row).floor().mul(row);
  const bucket=(price:Decimal)=>price===low?lower:price===high?upper:price.div(row).floor().mul(row);
  for(const cell of b.cells){
   object(cell);const price=decimal(cell.price,0),buy=decimal(cell.buy,0),sell=decimal(cell.sell,0),bn=decimal(cell.buyNotional,0),sn=decimal(cell.sellNotional,0);integer(cell.trades,1);
   if(price.lte(prior)||!price.div(row).isInteger()||price.lt(lower)||price.gt(upper)||buy.add(sell).lte(0)||buy.isZero()&&!bn.isZero()||sell.isZero()&&!sn.isZero())throw Error('Invalid aggregation footprint row');
   prior=price;prices.add(cell.price);quantity=quantity.add(buy).add(sell);notional=notional.add(bn).add(sn);signed=signed.add(buy).sub(sell);signedQuote=signedQuote.add(bn).sub(sn);trades+=cell.trades;
  }
  if(!quantity.eq(volume)||!notional.eq(quote)||!signed.eq(delta)||!signedQuote.eq(quoteDelta)||trades!==b.trades||[open,high,low,close].some(d=>!prices.has(bucket(d).toString())))throw Error('Aggregation footprint and candle totals disagree');
 }
 if(vwap){const through=v.state==='ready'?coverage.sourceThrough:Math.max(v.anchorFrom,coverage.observedThrough);validateSessionVwapSnapshot(v.sessionVwap,v.anchorFrom,through,v.sourceTotals,coverage.observedThrough);if(v.sessionVwap.session&&sequence(v.sessionVwap.session.lastExecution)!==v.progress.cursor)throw Error('VWAP snapshot source execution mismatch');}
 return {...v,aggregation:spec} as ExecutionAggregationResponse;
}
