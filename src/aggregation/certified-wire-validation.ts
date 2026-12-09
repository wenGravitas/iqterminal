import {Decimal} from 'decimal.js';
import {aggregationKey,aggregationSpec} from './spec';
import {decodeExecutionAggregation,type ExecutionAggregationExpected} from './wire-validation';
import {executionAggregationIdentity} from './wire';
import {certifiedPrefixRevision,type CertifiedAggregationResponse,type CertifiedAggregationAfter,type CertifiedAggregationPending} from './certified-wire';
const D=Decimal.clone({precision:80});
export type CertifiedAggregationExpected=Omit<ExecutionAggregationExpected,'after'|'beforeOrdinal'>&{after?:CertifiedAggregationAfter};
function shape(v:any,required:string,optional:string[]=[]){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).filter(k=>!optional.includes(k)).sort().join(',')!==required)throw Error('Invalid certified response fields');}
function integer(v:any,min=0){if(!Number.isSafeInteger(v)||v<min)throw Error('Invalid certified integer');return v as number;}
function decimal(v:any){if(typeof v!=='string'||v.length>100||! /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(v))throw Error('Invalid certified decimal');const d=new D(v);if(!d.isFinite()||!Number.isFinite(d.toNumber())||d.toNumber()===0&&!d.isZero()||d.sd()>80||d.toString()!==v)throw Error('Invalid certified decimal');return d;}
/** Suffix-local counters enter only a private financial validation frame. The
 * returned response retains explicit availability and never invents canonical
 * metadata. Domain identity remains independent of the origin's first candle. */
export function decodeCertifiedAggregation(value:unknown,expected:CertifiedAggregationExpected):CertifiedAggregationResponse {
 const v=value as CertifiedAggregationResponse;shape(v,'aggregation,anchorFrom,candles,coverage,detail,epoch,geometry,identity,mode,origin,prefix,prefixRevision,progress,source,state,version',['error','sessionVwap']);
 const spec=aggregationSpec(v.aggregation);const vwap=expected.detail==='session-vwap'||expected.sessionVwap===true;
 if(vwap&&expected.detail!=='session-vwap')throw Error('Session VWAP requires the VWAP detail');
 if(v.version!==5||spec.kind!=='trend-reversal'||aggregationKey(spec)!==aggregationKey(expected.spec)||!['candles','footprint','trade-size','session-vwap'].includes(v.detail)||!['snapshot','patch'].includes(v.mode)||vwap!==(v.sessionVwap!==undefined))throw Error('Invalid certified aggregation');
 shape(v.geometry,'rowPrice,tickSize');integer(v.anchorFrom,1);shape(v.origin,'firstExecution,from,totals',['kind']);if(v.origin.kind!==undefined&&v.origin.kind!=='certified'&&v.origin.kind!=='canonical')throw Error('Invalid certified origin kind');integer(v.origin.from,1);if(v.origin.from<v.anchorFrom)throw Error('Invalid certified origin');
 if(v.identity!==executionAggregationIdentity({epoch:v.epoch,source:v.source,aggregation:spec,tickSize:v.geometry.tickSize,anchorFrom:v.anchorFrom}))throw Error('Certified domain mismatch');
 shape(v.prefix,'cvd,ordinal,vwap',['ordinalOffset','deltaOffset','quoteDeltaOffset']);const p=v.prefix;
 if(!['pending','unavailable','available'].includes(p.ordinal)||!['pending','unavailable','available'].includes(p.cvd)||!['pending','unavailable'].includes(p.vwap)||(p.ordinal==='available')!==(p.ordinalOffset!==undefined)||(p.cvd==='available')!==(p.deltaOffset!==undefined&&p.quoteDeltaOffset!==undefined)||p.cvd!=='available'&&(p.deltaOffset!==undefined||p.quoteDeltaOffset!==undefined))throw Error('Invalid certified prefix availability');
 if(v.prefixRevision!==certifiedPrefixRevision(p))throw Error('Certified prefix revision mismatch');
 if(p.ordinalOffset!==undefined)integer(p.ordinalOffset);if(p.cvd==='available'){decimal(p.deltaOffset);decimal(p.quoteDeltaOffset);}
 shape(v.coverage,'complete,discardedOriginBars,firstRetainedOriginOrdinal,from,observedThrough,sourceThrough,stateAnchor,to');shape(v.progress,'cursor,originOrdinal,pages,records,watermark');
 if(v.coverage.complete!==false||v.coverage.stateAnchor!==v.anchorFrom)throw Error('Invalid certified coverage');
 if(v.mode==='patch'&&(!expected.after||expected.after.epoch!==v.epoch||expected.after.anchorFrom!==v.anchorFrom||expected.after.cursor>v.progress.cursor))throw Error('Certified continuation mismatch');
 if(expected.beforeFirstExecution!==undefined&&(v.mode!=='snapshot'||expected.after||expected.historyDomain!==v.identity))throw Error('Certified execution page mismatch');
 const sequence=(id:string)=>{const prefix=v.source+':agg:';if(typeof id!=='string'||!id.startsWith(prefix)||! /^[1-9]\d{0,15}$/.test(id.slice(prefix.length)))throw Error('Invalid certified execution');return integer(Number(id.slice(prefix.length)),1);};
 const canonical=v.origin.kind==='canonical';
 if(canonical&&(v.origin.firstExecution!==null||v.origin.from!==v.anchorFrom||p.ordinal!=='available'||p.cvd!=='available'||p.ordinalOffset!==0||p.deltaOffset!=='0'||p.quoteDeltaOffset!=='0'))throw Error('Invalid canonical origin');
 const first=canonical?0:sequence(v.origin.firstExecution!),boundary=expected.beforeFirstExecution===undefined?undefined:sequence(expected.beforeFirstExecution);if(first>v.progress.watermark||v.progress.records>0&&first>v.progress.cursor)throw Error('Invalid certified source frontier');
 if(!Array.isArray(v.candles)||v.candles.length>501)throw Error('Certified candle capacity');
 const candles=v.candles.map(b=>{
  shape(b,['id','originOrdinal','openTimeMs','closeTimeMs','bucketEndMs','open','high','low','close','volume','quoteVolume','delta','quoteDelta','trades','minDelta','maxDelta','minQuoteDelta','maxQuoteDelta','originCumulativeDelta','originCumulativeQuoteDelta','firstExecution','lastExecution','closed','firstSequence'].sort().join(','),['cells','utcDays','tradeSizes','ordinal','cumulativeDelta','cumulativeQuoteDelta','sessionVwap']);
  const local=integer(b.originOrdinal),firstSequence=sequence(b.firstExecution);if(b.firstSequence!==String(firstSequence)||firstSequence<first||!canonical&&local===0&&(b.firstExecution!==v.origin.firstExecution||b.openTimeMs!==v.origin.from)||boundary!==undefined&&firstSequence>=boundary)throw Error('Certified candle boundary mismatch');
  if(p.ordinal==='available'){if(b.ordinal!==local+p.ordinalOffset!||!Number.isSafeInteger(b.ordinal))throw Error('Certified ordinal offset mismatch');}else if(b.ordinal!==undefined)throw Error('Unknown canonical ordinal supplied');
  if(p.cvd==='available'){if(!decimal(b.cumulativeDelta).eq(decimal(b.originCumulativeDelta).add(p.deltaOffset!))||!decimal(b.cumulativeQuoteDelta).eq(decimal(b.originCumulativeQuoteDelta).add(p.quoteDeltaOffset!)))throw Error('Certified CVD offset mismatch');}else if(b.cumulativeDelta!==undefined||b.cumulativeQuoteDelta!==undefined)throw Error('Unknown canonical CVD supplied');
  const original=JSON.stringify([v.source,aggregationKey(spec),b.firstExecution]);if(b.id!==JSON.stringify([v.epoch,v.anchorFrom,original]))throw Error('Certified candle identity mismatch');
  if(vwap?(!Array.isArray(b.utcDays)||!Array.isArray(b.sessionVwap)||b.sessionVwap.length!==b.utcDays.length||b.cells!==undefined):('sessionVwap' in b))throw Error('Certified VWAP candle shape mismatch');
  const {firstSequence:_key,originOrdinal,originCumulativeDelta,originCumulativeQuoteDelta,...bar}=b;
  return {...bar,id:JSON.stringify([v.epoch,v.origin.from,original]),ordinal:originOrdinal,cumulativeDelta:originCumulativeDelta,cumulativeQuoteDelta:originCumulativeQuoteDelta};
 });
 const {origin,prefix,prefixRevision,progress,coverage,...header}=v;
 decodeExecutionAggregation({...header,version:4,mode:'snapshot',anchorFrom:origin.from,identity:executionAggregationIdentity({epoch:v.epoch,source:v.source,aggregation:spec,tickSize:v.geometry.tickSize,anchorFrom:origin.from}),sourceTotals:origin.totals,candles,progress:{...progress,ordinal:progress.originOrdinal},coverage:{from:coverage.from,to:coverage.to,complete:false,stateAnchor:origin.from,observedThrough:coverage.observedThrough,sourceThrough:coverage.sourceThrough,discardedBars:coverage.discardedOriginBars,firstRetainedOrdinal:coverage.firstRetainedOriginOrdinal}}, {...expected,after:undefined,beforeFirstExecution:undefined,historyDomain:undefined});
 return {...v,aggregation:spec};
}

export function decodeCertifiedResult(value:unknown,expected:CertifiedAggregationExpected):CertifiedAggregationResponse|CertifiedAggregationPending {
 if(!value||typeof value!=='object'||!('kind' in value))return decodeCertifiedAggregation(value,expected);
 const v=value as CertifiedAggregationPending;
 shape(v,'aggregation,anchorFrom,coverage,detail,epoch,geometry,identity,kind,progress,source,state,version');
 const spec=aggregationSpec(v.aggregation);
 if(v.version!==5||v.kind!=='pending'||!['building','unavailable'].includes(v.state)||spec.kind!=='trend-reversal'||aggregationKey(spec)!==aggregationKey(expected.spec)||v.source!==expected.source||v.detail!==expected.detail||!['candles','footprint','trade-size','session-vwap'].includes(v.detail)||typeof v.epoch!=='string'||! /^[a-f0-9]{64}$/.test(v.epoch))throw Error('Invalid certified pending response');
 integer(v.anchorFrom,1);shape(v.geometry,'rowPrice,tickSize');
 if(decimal(v.geometry.tickSize).lte(0)||decimal(v.geometry.rowPrice).lte(0)||expected.tickSize!==undefined&&v.geometry.tickSize!==expected.tickSize||v.geometry.rowPrice!==expected.rowPrice)throw Error('Invalid certified pending geometry');
 if(v.identity!==executionAggregationIdentity({epoch:v.epoch,source:v.source,aggregation:spec,tickSize:v.geometry.tickSize,anchorFrom:v.anchorFrom})||expected.historyDomain!==undefined&&v.identity!==expected.historyDomain)throw Error('Certified pending domain mismatch');
 shape(v.coverage,'from,sourceThrough,to');integer(v.coverage.from,1);integer(v.coverage.to,1);integer(v.coverage.sourceThrough,1);
 if(v.coverage.from!==expected.from||v.coverage.to!==expected.to||v.coverage.to<=v.coverage.from||v.coverage.sourceThrough<v.anchorFrom)throw Error('Invalid certified pending coverage');
 shape(v.progress,'pages,phase,records');integer(v.progress.pages);integer(v.progress.records);
 if(!['certifying','canonical-replay'].includes(v.progress.phase))throw Error('Invalid certified pending phase');
 return v;
}
