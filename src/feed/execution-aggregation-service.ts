import {streamCoverage,coversAdvance,pageManifest} from '../aggregation/stream-coverage';
import {ProductStreams} from './product-stream';
import type {TraceSpan} from '../history/trace-contract';
import type {RangeAggregationResponse} from '../aggregation/range-wire';
import type {CertifiedAggregationPending} from '../aggregation/certified-wire';
import {sharedDemand} from '../history/budget';
import {retryDelay} from '../history/demand-owner';
const retryWait=(failures:number)=>sharedDemand?retryDelay(failures-1):Math.min(15000,500*2**Math.min(failures,5));
import {historyTrace,newTraceContext,traceSync,traceProductId,traceRequestHeaders,withTraceContext} from '../history/trace';
import {CANONICAL_HISTORY_ORIGIN} from '../aggregation/range-wire';
import {executionPosition} from '../aggregation/execution-key';
import {retainExecutionWindows,retainOrderedWindows,validExecutionRetentionWindow,type OrderedRetentionWindow} from '../aggregation/execution-retention';
import {ExecutionRanges,extendsPastPage,executionInRange,executionRangeResponse,type ExecutionRangeContext} from './execution-ranges';
import {aggregationCapabilitySource} from './aggregation-capability';
import {decodeRangeAggregation} from '../aggregation/range-wire-validation';
import type {AggregationRangeCatalogue,RangeAggregationAfter} from '../aggregation/range-wire';
import {decodeCertifiedResult} from '../aggregation/certified-wire-validation';
import type {CertifiedAggregationResponse,CertifiedAggregationAfter,CertifiedWireCandle} from '../aggregation/certified-wire';
import {certifiedCandle} from './certified-candles';
import {ExecutionVwap} from './execution-vwap';
import {ExecutionSizes} from './execution-sizes';
import {aggregationSizeBoundaries} from '../aggregation/size-statistics';
import {TSIZE_DEFAULT_BOUNDARIES} from '../trade-size/core';
import {aggregationKey,legacyAggregation,timeBucket,type AggregationSpec} from '../aggregation/spec';
import {fixedTimeDuration} from '../aggregation/time-domain';
import {planAggregationSource,type TimeAggregation} from '../aggregation/source-plan';
import {EXECUTION_AGGREGATION_LIMITS,type AggregationAfter,type AggregationDetail,type ExecutionAggregationCandle,type ExecutionAggregationResponse} from '../aggregation/wire';
import {decodeExecutionAggregation} from '../aggregation/wire-validation';
import {HistoryResponseFailure,readBoundedHistoryJson} from './history-json';
import {historyScheduler,type HistoryScheduler} from './history-scheduler';
import {supportedIntervals} from './adapters';
import {canonicalSeries,keyOf,instrumentKey,instrumentOf,marketOf,seriesAggregation,candleIdentity,footprintKeyOf,validFootprintRowPrice,canonicalFootprintRowPrice,footprintTicksForPrice,type Candle,type Command,type Event,type Series,type Status} from './protocol';
import {Reconciler} from './reconcile';
import {ExecutionFootprints,executionVersionOlder,executionCursor,executionCanonicalOrdinal} from './execution-footprints';
interface Window {retry?:boolean;failures?:number;retryAt?:number;originId?:string;from:number;to:number;beforeOrdinal?:number;beforeFirstExecution?:string;historyDomain?:string;epoch?:string;after?:AggregationAfter|CertifiedAggregationAfter|RangeAggregationAfter;revision:number;done?:boolean}
function isRangeAfter(value:Window['after']):value is RangeAggregationAfter{return value!==undefined&&'scope' in value;}
function historyOrigin(catalogue:AggregationRangeCatalogue|null|undefined,beforeFirstExecution:string){
 if(!catalogue)return CANONICAL_HISTORY_ORIGIN;
 const boundary=executionCursor(beforeFirstExecution),previous=[...catalogue.origins].reverse().find(origin=>executionCursor(origin.retainedFirstExecution)<boundary);
 if(previous)return previous.id;
 return catalogue.historyBefore==='pending'?catalogue.origins[0]?.id??CANONICAL_HISTORY_ORIGIN:CANONICAL_HISTORY_ORIGIN;
}
interface Group {stream?:()=>void;streamRetry?:number;traceContext?:import('../history/trace-contract').TraceContext;presentation:Map<string,OrderedRetentionWindow>;pages:Map<string,OrderedRetentionWindow>;capacityLimited:boolean;ranges?:ExecutionRanges;wireVersion:4|5|6;key:string;series:Series;spec:AggregationSpec;source:string;detail:AggregationDetail;rowPrice:string;tickSize:string;ids:Set<string>;data:Reconciler;footprints?:ExecutionFootprints;sizes?:ExecutionSizes;vwap?:ExecutionVwap;sizeBoundaries?:string[];signatures:Map<number|string,string>;revision:number;identity?:string;earliestOrdinal?:number;earliestExecution?:string;live:Window;views:Map<string,Window>;historyDemands:Map<string,Extract<Command,{type:'candle-viewport'|'footprint-viewport'|'trade-size-viewport'|'session-vwap-viewport'}>>;active?:Window;abort?:AbortController;timer?:ReturnType<typeof setTimeout>;busy:boolean;failures:number;hard:boolean;vwapUnsupported?:boolean;retry:boolean;status:Status;idleAt?:number;turn:number}
type Subscription=Extract<Command,{type:'subscribe'|'footprint-subscribe'|'trade-size-subscribe'|'session-vwap-subscribe'}>;
export interface ExecutionAggregationPort {emit:(event:Event)=>void;enabled:(series:Series)=>boolean;rangesEnabled?:(series:Series)=>boolean;certifiedEnabled?:(series:Series)=>boolean;sessionVwapEnabled?:(series:Series)=>boolean;tickSize?:(series:Series)=>string|undefined;request?:typeof fetch;scheduler?:HistoryScheduler;now?:()=>number}
/** One worker-owned subscription per canonical aggregation. Uses the incumbent
 * history scheduler and aggregate API; owns no exchange or raw trade pipeline.
 */
export class ExecutionAggregationService {
 private streams=new ProductStreams();
 private groups=new Map<string,Group>();private clients=new Map<string,Group>();private failed=new Map<string,Subscription>();private dead=false;private online=true;private generation=0;private batch=0;
 private scheduler:HistoryScheduler;private now:()=>number;private request:typeof fetch;
 readonly metrics={requests:0,bytes:0,snapshots:0,patches:0,candleUpdates:0,refused:0,cancelled:0,validationMs:0,maxValidationMs:0,applyMs:0,maxApplyMs:0};
 constructor(private port:ExecutionAggregationPort){this.scheduler=port.scheduler??historyScheduler;this.now=port.now??Date.now;this.request=port.request??fetch;}
 command(command:Command):boolean {
  if(this.dead)return false;
  if(command.type==='online'){
   this.online=command.online;for(const group of this.groups.values()){this.detach(group);if(historyTrace.enabled)historyTrace.release(traceProductId(group.key));group.abort?.abort();if(group.timer)clearTimeout(group.timer);group.timer=undefined;
    if(this.online)this.schedule(group,0);else this.status(group,{...group.status,state:'stale',message:'Execution candles offline; reconnect will reconcile the source cursor'});}
   return false;
  }
  if(command.type==='execution-history-retry'){
   const group=this.clients.get(command.id);if(!group)return false;
   const prior=group.views.get(command.id);if(!group.identity||group.spec.kind!=='trend-reversal'||group.identity!==command.domain||!prior||prior.beforeFirstExecution!==command.beforeFirstExecution||prior.historyDomain!==command.domain)return true;
   const next={...prior,revision:prior.revision+1,done:false,after:undefined,failures:0,retryAt:undefined,retry:true};group.views.set(command.id,next);
   if(group.active===prior&&![...group.views.values()].includes(prior))group.abort?.abort();this.schedule(group,0);return true;
  }
  if(command.type==='execution-presentation'){
   const group=this.clients.get(command.id);if(!group)return false;
   if(group.spec.kind!=='trend-reversal'||group.wireVersion===4||group.identity!==command.domain||command.window!==null&&!validExecutionRetentionWindow(command.window))return true;
   if(JSON.stringify(group.presentation.get(command.id)??null)!==JSON.stringify(command.window)){group.capacityLimited=false;group.footprints?.clearCapacityLimit();group.sizes?.clearCapacityLimit();}
   if(command.window===null){group.presentation.delete(command.id);group.pages.delete(command.id);group.historyDemands.delete(command.id);const view=group.views.get(command.id);group.views.delete(command.id);if(view&&group.active===view&&![...group.views.values()].includes(view))group.abort?.abort();}else group.presentation.set(command.id,{...command.window});
   return true;
  }
  if(command.type==='footprint-ack'){const group=this.groups.get(command.key);if(!group?.footprints)return false;group.footprints.acknowledge(command.generation,command.batchId);return true;}
  if(command.type==='session-vwap-ack'){for(const group of this.groups.values())if(group.vwap?.acknowledge(command.id,command.generation,command.batchId))return true;return false;}
  if(command.type==='trade-size-ack'){for(const group of this.groups.values())if(group.sizes?.acknowledge(command.id,command.generation,command.batchId))return true;return false;}
  if(command.type==='subscribe'||command.type==='footprint-subscribe'||command.type==='trade-size-subscribe'||command.type==='session-vwap-subscribe'){
   this.unsubscribe(command.id);const series=canonicalSeries(command.type==='trade-size-subscribe'?command.request.series:command.series);if(!series||!series.aggregation)return false;
   const spec=seriesAggregation(series),plan=planAggregationSource(spec,{native:supportedIntervals(series).map(v=>legacyAggregation(v) as TimeAggregation),orderedTrades:false,tradeHistory:false});
   const detail:AggregationDetail=command.type==='session-vwap-subscribe'?'session-vwap':command.type==='trade-size-subscribe'?'trade-size':command.type==='footprint-subscribe'?'footprint':'candles';
   let sizeBoundaries:string[]|undefined;if(command.type==='trade-size-subscribe'){try{sizeBoundaries=aggregationSizeBoundaries(command.request.boundaries);}catch{this.refuse(command,series,'Choose six increasing trade-size boundaries');return true;}}
   if(detail==='candles'?plan.kind!=='unavailable':aggregationKey(spec)===aggregationKey(legacyAggregation(series.interval)))return false;
   const info=instrumentOf(series),market=marketOf(series),sourceTick=this.port.tickSize?.(series)??info.tickSize,rowPrice=command.type==='footprint-subscribe'?command.rowPrice:sourceTick!==undefined?Number(sourceTick):market==='spot'?0.01:0.1;
   if(detail==='footprint'&&(!validFootprintRowPrice(rowPrice)||footprintTicksForPrice(rowPrice,sourceTick!==undefined?Number(sourceTick):(market==='spot'?0.01:0.1))===null)){this.refuse(command,series,'Choose a valid price level that is a multiple of the instrument tick size');return true;}
   const key=detail==='session-vwap'?JSON.stringify(['session-vwap',keyOf(series)]):detail==='trade-size'?JSON.stringify(['trade-size',keyOf(series),sizeBoundaries]):detail==='footprint'?footprintKeyOf(series,rowPrice):keyOf(series);
   const supported=series.venue==='binance'&&instrumentKey(series)===`binance:${market}`&&info.native==='BTCUSDT'&&info.base==='BTC'&&info.quote==='USDT'&&(!series.instrument||series.instrument.status==='active'&&series.instrument.quantityUnit!=='contracts')&&this.port.enabled(series);
   if(!supported){this.refuse(command,series,'Ordered execution history is not available for this source');return true;}
   if(detail==='session-vwap'&&spec.kind==='trend-reversal'&&this.port.certifiedEnabled?.(series)===true&&this.port.sessionVwapEnabled?.(series)!==true){this.refuse(command,series,'Session VWAP requires a server with certified session-VWAP support');return true;}
   let group=this.groups.get(key);
   if(!group){this.evictIdle();if(this.groups.size>=8){this.refuse(command,series,'Execution chart capacity reached; close an unused chart and retry');return true;}
    const now=this.now(),width=fixedTimeDuration(spec),span=Math.min(width===null?900000:width*400,6*86400000),from=spec.kind==='time'?Math.max(1,timeBucket(spec,Math.max(1,detail==='session-vwap'?Math.floor(now/86400000)*86400000-86400000:now-span)).from):Math.max(1,Math.floor(now-span));
    group={presentation:new Map(),pages:new Map(),capacityLimited:false,wireVersion:spec.kind==='trend-reversal'&&this.port.certifiedEnabled?.(series)===true?(this.port.rangesEnabled?.(series)===true?6:5):4,key,series,spec,tickSize:String(sourceTick??(market==='spot'?0.01:0.1)),detail,sizeBoundaries,source:`binance:${market}:BTCUSDT`,rowPrice:String(canonicalFootprintRowPrice(rowPrice)),ids:new Set(),data:new Reconciler(),signatures:new Map(),revision:0,live:{from,to:Math.floor(now+5000),revision:0},views:new Map(),historyDemands:new Map(),busy:false,failures:0,hard:false,retry:false,status:{state:'loading',message:'Loading execution candles',lastUpdate:0},turn:0};
    if(group.wireVersion===6)group.ranges=new ExecutionRanges();
    if(detail==='footprint'){const owner=group;group.footprints=new ExecutionFootprints(key,()=>[...owner.ids],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch,()=>this.now());}if(detail==='trade-size'){const owner=group;group.sizes=new ExecutionSizes(series,sizeBoundaries!,spec,()=>[...owner.ids],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch);}if(detail==='session-vwap'){const owner=group;group.vwap=new ExecutionVwap(()=>[...owner.ids],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch);}this.groups.set(key,group);
   }
   if(group.ids.size>=32){this.refuse(command,series,'Execution chart subscriber capacity reached');return true;}
   group.idleAt=undefined;group.ids.add(command.id);this.clients.set(command.id,group);
   if(group.ranges&&group.identity)this.port.emit({type:'aggregation-ranges',key:group.key,ids:[command.id],aggregationDomain:group.identity,catalogue:group.ranges.catalogue});
   if(group.vwap)group.vwap.subscribe(group.status);else if(group.sizes)group.sizes.subscribe(group.status);else if(group.footprints)group.footprints.subscribe(group.status);else{const cached=group.data.snapshot();if(cached.length){const span=historyTrace.begin('worker-merge',group.traceContext??newTraceContext());withTraceContext(span?.context,()=>this.port.emit({type:'snapshot',key,ids:[command.id],candles:cached,aggregationDomain:group.identity,aggregationPosition:group.wireVersion!==4?'execution':'ordinal'}));historyTrace.end(span,'ok',{rows:cached.length,cacheTier:'resident'});}this.port.emit({type:'status',key,ids:[command.id],status:group.status});}
   this.schedule(group,0);return true;
  }
  if(command.type==='unsubscribe'||command.type==='footprint-unsubscribe'||command.type==='trade-size-unsubscribe'||command.type==='session-vwap-unsubscribe')return this.unsubscribe(command.id);
  if(command.type==='retry'||command.type==='footprint-retry'||command.type==='trade-size-retry'||command.type==='session-vwap-retry'){
   if(!command.id)return false;
   const failed=this.failed.get(command.id);if(failed)return this.command(failed);
   const group=this.clients.get(command.id);if(!group)return false;if(group.vwapUnsupported){this.status(group,{state:'failed',message:'Session VWAP requires a server with certified session-VWAP support',lastUpdate:0});return true;}this.detach(group);group.retry=true;group.hard=false;group.failures=0;group.live.after=undefined;for(const view of group.views.values()){view.done=false;view.after=undefined;view.failures=0;view.retryAt=undefined;}this.schedule(group,0);return true;
  }
  if(command.type==='candle-viewport'||command.type==='footprint-viewport'||command.type==='trade-size-viewport'||command.type==='session-vwap-viewport'){
   const group=this.clients.get(command.id);if(!group)return false;if(group.spec.kind!=='time'){
    if(group.detail==='session-vwap')return true;
    if(command.beforeFirstExecution!==undefined){
     const prefix=group.source+':agg:',requested=command.beforeFirstExecution;
     if(command.beforeOrdinal!==undefined||!requested.startsWith(prefix)||! /^[1-9]\d{0,15}$/.test(requested.slice(prefix.length))||!Number.isSafeInteger(executionCursor(requested)))return true;
     group.historyDemands.set(command.id,command);const anchor=group.live.after?.anchorFrom;if(anchor===undefined||!group.identity)return true;
     const before=requested,old=group.views.get(command.id),catalogue=group.ranges?.catalogue;
     const originId=group.wireVersion===6?historyOrigin(catalogue,before):undefined;
     if(old?.beforeFirstExecution===before&&old.from===anchor&&old.historyDomain===group.identity&&old.originId===originId)return true;
     const shared=[...group.views.values()].find(view=>view.beforeFirstExecution===before&&view.from===anchor&&view.historyDomain===group.identity&&view.originId===originId);
     group.views.set(command.id,shared??{originId,from:anchor,to:group.live.to,beforeFirstExecution:before,historyDomain:group.identity,epoch:group.live.after?.epoch,revision:(old?.revision??0)+1});
     if(old&&group.active===old&&![...group.views.values()].includes(old))group.abort?.abort();this.schedule(group,0);return true;
    }
    // Certified positions are execution keys; canonical ordinals are metadata only.
    if(group.wireVersion!==4)return true;
    const requested=command.beforeOrdinal,anchor=group.live.after?.anchorFrom;if(requested===undefined||!Number.isSafeInteger(requested)||requested<0)return true;group.historyDemands.set(command.id,command);if(anchor===undefined)return true;
    const before=Math.max(requested,group.earliestOrdinal??0);if(before<=0)return true;
    const old=group.views.get(command.id);if(old?.beforeOrdinal===before&&old.from===anchor&&old.epoch===group.live.after?.epoch)return true;
    const shared=[...group.views.values()].find(view=>view.beforeOrdinal===before&&view.from===anchor&&view.epoch===group.live.after?.epoch);group.views.set(command.id,shared??{from:anchor,to:group.live.to,beforeOrdinal:before,epoch:group.live.after?.epoch,revision:(old?.revision??0)+1});
    if(old&&group.active===old&&![...group.views.values()].includes(old))group.abort?.abort();this.schedule(group,0);return true;
   }
   if(!Number.isFinite(command.from)||!Number.isFinite(command.to)||command.from<0||command.to<=command.from)return true;
   const from=Math.max(1,timeBucket(group.spec,Math.floor(group.detail==='session-vwap'?Math.floor(command.from/86400000)*86400000:command.from)).from),to=Math.min(timeBucket(group.spec,Math.ceil(command.to)-1).to,this.now()+5000),old=group.views.get(command.id);
   if(from>=to)return true;
   const window={from,to,focus:Math.floor(from+(to-from)/2)};if(JSON.stringify(group.presentation.get(command.id))!==JSON.stringify(window)){group.capacityLimited=false;group.footprints?.clearCapacityLimit();group.sizes?.clearCapacityLimit();}group.presentation.set(command.id,window);
   if(from>=group.live.from){group.pages.delete(command.id);group.historyDemands.delete(command.id);group.views.delete(command.id);if(old&&group.active===old&&![...group.views.values()].includes(old))group.abort?.abort();return true;}
   if(from===old?.from&&to===old.to)return true;
   const shared=[...group.views.values()].find(view=>view.from===from&&view.to===to);group.views.set(command.id,shared??{from,to,revision:(old?.revision??0)+1});
   if(old&&group.active===old&&![...group.views.values()].includes(old))group.abort?.abort();this.schedule(group,0);return true;
  }
  return false;
 }
 /** Re-evaluate restored TRev subscriptions once the source capability request
  * resolves. A chart can subscribe before its capability metadata is ready;
  * otherwise it can get pinned to the legacy transport for that whole session.
  */
 capabilitiesChanged(source:string,state:'loading'|'ready'|'unavailable'){
  if(this.dead||state!=='ready')return;
  for(const group of this.groups.values()){
   if(group.source!==source||group.spec.kind!=='trend-reversal')continue;
   const next=this.port.certifiedEnabled?.(group.series)===true?(this.port.rangesEnabled?.(group.series)===true?6:5):4;
   if(group.detail==='session-vwap'){
    const vwapSupported=next===4||this.port.sessionVwapEnabled?.(group.series)===true;
    if(!vwapSupported){group.abort?.abort();if(group.timer)clearTimeout(group.timer);group.timer=undefined;group.hard=true;group.vwapUnsupported=true;group.failures=0;group.retry=false;this.status(group,{state:'failed',message:'Session VWAP requires a server with certified session-VWAP support',lastUpdate:0});continue;}
    if(group.vwapUnsupported){group.vwapUnsupported=false;group.hard=false;group.failures=0;group.retry=false;this.status(group,{state:'loading',message:'Loading execution candles',lastUpdate:0});this.schedule(group,0);}
    if(next===group.wireVersion)continue;
   }else if(next===group.wireVersion||this.hasData(group))continue;
   group.abort?.abort();if(group.timer)clearTimeout(group.timer);group.timer=undefined;
   this.detach(group);group.wireVersion=next;group.ranges=next===6?new ExecutionRanges():undefined;
   group.data.clear();group.signatures.clear();group.identity=undefined;group.earliestOrdinal=undefined;group.earliestExecution=undefined;
   group.pages.clear();group.views.clear();group.historyDemands.clear();group.active=undefined;
   group.live.after=undefined;group.live.done=false;group.live.retryAt=undefined;group.live.revision++;
   group.failures=0;group.hard=false;group.vwapUnsupported=false;group.retry=false;
   group.status={state:'loading',message:'Loading execution candles',lastUpdate:0};
   if(group.footprints)group.footprints=this.createFootprints(group);
   if(group.sizes)group.sizes=this.createSizes(group);
   if(group.vwap)group.vwap=new ExecutionVwap(()=>[...group.ids],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch);
   this.status(group,group.status);this.schedule(group,0);
  }
  // Re-admit refused session-VWAP subscriptions only when their own source
  // advertises the detail; never re-admit an unrelated source's refusal.
  for(const [id,command] of [...this.failed])if(command.type==='session-vwap-subscribe'&&aggregationCapabilitySource(command.series)===source&&this.port.sessionVwapEnabled?.(command.series)===true){this.failed.delete(id);this.command(command);}
 }
 private refuse(command:Subscription,series:Series,message:string){const id=command.id;this.failed.delete(id);this.failed.set(id,command.type==='trade-size-subscribe'?{...command,request:{...command.request,series}}:{...command,series});while(this.failed.size>32)this.failed.delete(this.failed.keys().next().value!);this.metrics.refused++;const status:Status={state:'failed',message,lastUpdate:0};if(command.type==='session-vwap-subscribe'){new ExecutionVwap(()=>[id],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch).status(status);}else if(command.type==='trade-size-subscribe'){let boundaries:string[];try{boundaries=aggregationSizeBoundaries(command.request.boundaries);}catch{boundaries=[...TSIZE_DEFAULT_BOUNDARIES];}new ExecutionSizes(series,boundaries,seriesAggregation(series),()=>[id],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch).status(status);}else if(command.type==='footprint-subscribe'){new ExecutionFootprints(footprintKeyOf(series,Number.isFinite(command.rowPrice)?command.rowPrice:0),()=>[id],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch).status(status);}else this.port.emit({type:'status',key:keyOf(series),ids:[id],status});}
 private schedule(group:Group,delay:number){if(this.dead||!this.online||!group.ids.size||group.hard||group.busy)return;if(group.timer)clearTimeout(group.timer);group.timer=setTimeout(()=>{group.timer=undefined;void this.read(group);},delay);}
 private evictIdle(){const now=this.now(),idle=[...this.groups.values()].filter(g=>!g.ids.size).sort((a,b)=>(a.idleAt??0)-(b.idleAt??0));let remaining=idle.length;for(const group of idle){if(now-(group.idleAt??0)<10000&&remaining<=4&&this.groups.size<8)continue;group.abort?.abort();if(group.timer)clearTimeout(group.timer);this.groups.delete(group.key);if(historyTrace.enabled)historyTrace.release(traceProductId(group.key));remaining--;}}
 private unsubscribe(id:string){const failed=this.failed.delete(id),group=this.clients.get(id);if(!group)return failed;this.clients.delete(id);group.ids.delete(id);group.presentation.delete(id);group.pages.delete(id);group.historyDemands.delete(id);const view=group.views.get(id);group.views.delete(id);if(view&&group.active===view&&![...group.views.values()].includes(view))group.abort?.abort();if(!group.ids.size){this.detach(group);group.footprints?.suspend();group.sizes?.suspend();group.vwap?.suspend();group.idleAt=this.now();group.abort?.abort();if(group.timer)clearTimeout(group.timer);group.timer=setTimeout(()=>{group.timer=undefined;this.evictIdle();},10001);}return true;}
 private status(group:Group,status:Status){status={...status,executionHistory:{capacityLimited:group.footprints?.capacityLimited??group.sizes?.capacityLimited??group.capacityLimited,retainedBars:group.footprints?.size??group.sizes?.size??group.data.bars.size}};group.status=status;if(group.vwap)group.vwap.status(status);else if(group.sizes)group.sizes.status(status);else if(group.footprints)group.footprints.status(status);else if(group.ids.size)this.port.emit({type:'status',key:group.key,ids:[...group.ids],status});}
 private historyStatus(group:Group,view:Window,state:import('./execution-ranges').ExecutionHistoryEvent['state'],loadedCandles=0,retryable=false){
  if(view===group.live||!view.beforeFirstExecution||!group.identity||group.detail!=='candles')return;
  const ids=[...group.views].filter(([,window])=>window===view).map(([id])=>id);if(ids.length)this.port.emit({type:'aggregation-history',key:group.key,ids,aggregationDomain:group.identity,beforeFirstExecution:view.beforeFirstExecution,state,loadedCandles,retryable});
 }
 private hasData(group:Group){return group.vwap?group.vwap.size>0:group.sizes?group.sizes.size>0:group.footprints?group.footprints.size>0:group.data.bars.size>0;}
 private createFootprints(group:Group){const owner=group;return new ExecutionFootprints(group.key,()=>[...owner.ids],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch,()=>this.now());}
 private createSizes(group:Group){const owner=group;return new ExecutionSizes(group.series,group.sizeBoundaries!,group.spec,()=>[...owner.ids],e=>this.port.emit(e),()=>++this.generation,()=>++this.batch);}
 private async read(group:Group){
  if(this.dead||!this.online||!group.ids.size||group.busy||group.hard)return;group.busy=true;
  const updatedTick=this.port.tickSize?.(group.series);if(updatedTick!==undefined&&updatedTick!==group.tickSize){group.tickSize=updatedTick;group.live.after=undefined;group.live.revision++;for(const prior of group.views.values()){prior.after=undefined;prior.done=false;prior.revision++;}}
  if(updatedTick!==undefined&&group.stream&&group.live.after===undefined)this.detach(group);
  const pending=[...group.views.values()].filter(v=>!v.done&&(v.retryAt??0)<=this.now()),view=(group.stream||group.turn++%2)&&pending.length?pending[0]!:group.live;
  if(group.stream&&view===group.live){
   group.busy=false;
   const retry=Math.min(...[...group.views.values()].filter(v=>!v.done&&v.retryAt).map(v=>v.retryAt!));
   if(Number.isFinite(retry))this.schedule(group,Math.max(1,retry-this.now()));
   return;
  }
  if(view===group.live)view.to=Math.floor(this.now()+5000);
  this.historyStatus(group,view,'loading');
  const from=view.from,to=view.to,revision=view.revision,after=view.beforeOrdinal===undefined&&view.beforeFirstExecution===undefined?view.after:undefined,controller=new AbortController();group.abort=controller;group.active=view;
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]);
  const context=newTraceContext();if(context){context.viewId=context.requestId;context.productId=traceProductId(group.key);context.consumerGeneration=revision;context.protocol=group.wireVersion;}const readSpan=historyTrace.begin('request',context);if(readSpan){readSpan.counts.requestedFromMs=from;readSpan.counts.requestedToMs=to;}
  try{
   if(view.beforeOrdinal===undefined&&view.beforeFirstExecution===undefined&&to-from>7*86400000)throw new HistoryResponseFailure('disabled',false);
   const requestedTick=group.tickSize,rowPrice=group.detail==='footprint'?group.rowPrice:requestedTick??group.rowPrice;
   const params=new URLSearchParams({market:marketOf(group.series),spec:JSON.stringify(group.spec),rowPrice,detail:group.detail,from:String(from),to:String(to)});
   if(view.beforeOrdinal!==undefined)params.set('beforeOrdinal',String(view.beforeOrdinal));
   if(view.beforeFirstExecution!==undefined){params.set('beforeFirstExecution',view.beforeFirstExecution);params.set('historyDomain',view.historyDomain!);}
   if(group.wireVersion!==4)params.set('wireVersion',String(group.wireVersion));if(view.originId)params.set('originId',view.originId);
   if(group.sizeBoundaries)params.set('tradeSizeBoundaries',group.sizeBoundaries.join(','));
   if(after){params.set('afterEpoch',after.epoch);params.set('afterAnchor',String(after.anchorFrom));params.set('afterCursor',String(after.cursor));if('ordinal' in after)params.set('afterOrdinal',String(after.ordinal));else if(after.prefixRevision!==undefined)params.set('afterPrefixRevision',after.prefixRevision);}
   if(isRangeAfter(after)){params.set('afterScope',after.scope.kind);if(after.scope.kind==='origin'){params.set('afterOrigin',after.scope.originId);params.set('afterIncarnation',after.scope.incarnation);params.set('afterRevision',String(after.scope.revision));}}
   // Legacy v5 servers may reset the live task on a historical retry flag.
   if(view.retry&&group.wireVersion===6||group.retry&&view===group.live)params.set('retry','1');const url='/market-data/v2/history/aggregation?'+params;
   const result=await this.scheduler.read(url,group.detail==='session-vwap'?'session-vwap':group.detail==='trade-size'?'trade-size':group.detail==='footprint'?'footprint':'candles',signal,async shared=>{this.metrics.requests++;const response=await this.request(url,{signal:shared,headers:traceRequestHeaders(context)});const serverId=response.headers.get('x-iq-request-id');if(readSpan&&serverId&&/^[a-zA-Z0-9_:.-]{1,120}$/.test(serverId))readSpan.context.requestId=serverId;const grant=response.headers.get("x-iq-derived-v1");const decoded=await readBoundedHistoryJson(response,shared,EXECUTION_AGGREGATION_LIMITS.responseBytes,value=>{
    const started=performance.now();try{const expected={source:group.source,spec:group.spec,detail:group.detail,rowPrice:group.rowPrice,tradeSizeBoundaries:group.sizeBoundaries,tickSize:requestedTick,from,to,beforeFirstExecution:view.beforeFirstExecution,historyDomain:view.historyDomain};return group.wireVersion===6?decodeRangeAggregation(value,{...expected,originId:view.originId,after:isRangeAfter(after)?after:undefined}):group.wireVersion===5?decodeCertifiedResult(value,{...expected,after}):decodeExecutionAggregation(value,{...expected,after:after&&'ordinal' in after?after:undefined,beforeOrdinal:view.beforeOrdinal});}finally{const elapsed=performance.now()-started;this.metrics.validationMs+=elapsed;this.metrics.maxValidationMs=Math.max(this.metrics.maxValidationMs,elapsed);}
   },readSpan);
    const header=response.headers.get('x-iq-page-v1');
    if(header&&view.beforeFirstExecution&&decoded.payload.version===6){
     const page=pageManifest(decoded.payload,view.beforeFirstExecution);
     const bytes=new TextEncoder().encode(JSON.stringify([page,decoded.payload.catalogue]));
     const digest=await crypto.subtle.digest('SHA-256',bytes);
     const manifestHash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
     if(header!==JSON.stringify({...page,manifestHash}))throw new HistoryResponseFailure('invalid',false);
    }
    return {grant,verifiedPage:!!header&&!!view.beforeFirstExecution&&decoded.payload.version===6,...decoded};
   },view===group.live?-1:0,context,group.key);
   if(this.dead||controller.signal.aborted||this.groups.get(group.key)!==group||view.revision!==revision||view!==group.live&&![...group.views.values()].includes(view)){historyTrace.end(readSpan,'cancelled',undefined,'superseded');return;}
   if(readSpan){readSpan.counts.decodedBytes=result.bytes;}
   this.metrics.bytes+=result.bytes;
   const accepted=this.accept(group,view,result,readSpan);
   if(accepted&&view===group.live&&result.grant&&result.payload.version===6&&!group.stream&&
      (group.streamRetry??0)<=this.now()&&typeof WebSocket!=='undefined'){
    const failed=()=>{
     group.stream=undefined;group.streamRetry=this.now()+5000;
     group.live.after=undefined;group.turn=0;
     if(group.active&&group.active!==group.live)group.abort?.abort();
     this.status(group,{...group.status,state:'stale',message:'Live stream interrupted; reconciling over HTTP'});
     this.schedule(group,0);
    };
    try{
     group.stream=this.streams.subscribe(marketOf(group.series),result.grant,(value,end,delta,cursor,coverage)=>{
      const prior=group.live.after;
      if(!group.stream||!this.online||!group.ids.size||!isRangeAfter(prior)||cursor<prior.cursor)throw Error('Stale stream');
      const context=newTraceContext();
      if(context){
       context.productId=traceProductId(group.key);
       context.sourceRevision=String(cursor);
       context.consumerGeneration=group.live.revision;
       context.protocol=6;
      }
      const payload=withTraceContext(context,()=>traceSync('worker-validation',()=>{
       const decoded=decodeRangeAggregation(value,{source:group.source,spec:group.spec,detail:group.detail,
        rowPrice:group.rowPrice,tradeSizeBoundaries:group.sizeBoundaries,tickSize:requestedTick,
        from,to:end,after:delta?prior:undefined});
       if(JSON.stringify(coverage)!==JSON.stringify(streamCoverage(decoded))||delta&&!coversAdvance(decoded,prior.cursor))throw Error('Live coverage mismatch');
       if('kind' in decoded.frame||decoded.frame.identity!==group.identity||decoded.frame.epoch!==prior.epoch||
          decoded.frame.anchorFrom!==prior.anchorFrom)throw Error('Live binding mismatch');
       return decoded;
      }));
      if(!withTraceContext(context,()=>this.accept(group,group.live,{payload})))throw Error('Live revision rejected');
      group.live.to=end;
     },failed);
    }catch{failed();}
   }
  }catch(error){
   historyTrace.end(readSpan,controller.signal.aborted?'cancelled':'failed',undefined,controller.signal.aborted?'aborted':'validation');
   if(controller.signal.aborted||this.dead){this.metrics.cancelled++;return;}
   const hard=error instanceof HistoryResponseFailure&&!error.retryable,upstreamMessage=error instanceof HistoryResponseFailure?error.upstreamMessage:undefined;if(view===group.live){group.failures++;group.hard=hard;this.status(group,{state:this.hasData(group)?'stale':'failed',message:upstreamMessage??(hard?'Execution candle history is unavailable or invalid; use Retry after checking the source':'Execution candle connection interrupted; reconciling the source cursor'),lastUpdate:group.status.lastUpdate});}else{view.failures=(view.failures??0)+1;view.retryAt=this.now()+retryWait(view.failures);if(hard)view.done=true;this.historyStatus(group,view,'unavailable',0,!hard);}
  }finally{
   historyTrace.end(readSpan);
   if(group.abort===controller)group.abort=undefined;if(group.active===view)group.active=undefined;group.busy=false;
   this.schedule(group,group.failures?retryWait(group.failures):500);
  }
 }
 private detach(group:Group){group.stream?.();group.stream=undefined;}
 private accept(group:Group,view:Window,result:{verifiedPage?:boolean;payload:ExecutionAggregationResponse|CertifiedAggregationResponse|CertifiedAggregationPending|RangeAggregationResponse},readSpan?:TraceSpan){
   const payload=result.payload.version===6?result.payload.frame:result.payload;if(readSpan&&'candles' in payload){readSpan.context.sourceEpoch=payload.epoch;readSpan.counts.admittedFromMs=payload.coverage.from;readSpan.counts.admittedToMs=payload.coverage.observedThrough;readSpan.counts.sourceCut=payload.progress.cursor;group.traceContext={...readSpan.context};}let range:ExecutionRangeContext|undefined;
   let redirectHistory=false;
   if(result.payload.version===6){
    const liveAfter=group.live.after;
    const page=result.verifiedPage&&view.beforeFirstExecution&&isRangeAfter(liveAfter)&&liveAfter.prefixRevision
      ?{before:view.beforeFirstExecution,prefixRevision:liveAfter.prefixRevision}:undefined;
    const previous=group.ranges!.catalogue,transition=group.ranges!.accept(result.payload,view===group.live,page);
    if(!transition)return;
    range=group.ranges!.context(result.payload.scope);
    if(transition.changed){
     const current=group.ranges!.catalogue;
     for(const historical of group.views.values())if(historical.beforeFirstExecution&&historical.historyDomain===payload.identity){
      const nextOrigin=historyOrigin(current,historical.beforeFirstExecution);
      if(historical.originId!==nextOrigin){historical.originId=nextOrigin;historical.after=undefined;historical.done=false;historical.retryAt=undefined;historical.revision++;if(historical===view)redirectHistory=true;continue;}
      if(historical!==view&&historical.originId&&historical.originId!==CANONICAL_HISTORY_ORIGIN){
       const before=previous?.origins.find(o=>o.id===historical.originId),now=current?.origins.find(o=>o.id===historical.originId);
       if(!now)historical.done=true;else if(before?.throughExecution!==now.throughExecution){
        if(group.detail==='candles'&&previous&&current&&extendsPastPage(previous,current,historical.originId,historical.beforeFirstExecution))continue;
        historical.done=false;historical.revision++;
       }
      }
     }
    }
    if(transition.changed)this.port.emit({type:'aggregation-ranges',key:group.key,ids:[...group.ids],aggregationDomain:payload.identity,catalogue:group.ranges!.catalogue});
    if(redirectHistory)return;
   }

   if('kind' in payload){
    const unavailable=payload.state==='unavailable';if(view===group.live){group.failures=0;group.retry=false;}view.retry=false;
    if(view===group.live){group.hard=unavailable;this.status(group,{...group.status,state:this.hasData(group)?'stale':unavailable?'failed':'loading',message:unavailable?'Execution aggregation unavailable; use Retry':'Building execution candle history'});}else{if(unavailable)view.done=true;this.historyStatus(group,view,unavailable?'unavailable':'loading');}
    return;
   }
   const earliestCertifiedOrigin=result.payload.version===6?result.payload.catalogue?.origins[0]:undefined;
   const awaitingCertifiedPrefix=result.payload.version===6&&result.payload.scope?.kind==='origin'&&result.payload.catalogue?.historyBefore==='pending'&&!!earliestCertifiedOrigin&&result.payload.scope.originId===earliestCertifiedOrigin.id&&executionCursor(view.beforeFirstExecution??'')<=executionCursor(earliestCertifiedOrigin.firstExecution);
   const pageState=payload.state==='building'?'loading':payload.state==='unavailable'?'unavailable':payload.candles.length?'ready':awaitingCertifiedPrefix?'loading':payload.version===5&&payload.origin.kind==='canonical'&&payload.coverage.firstRetainedOriginOrdinal===0?'exhausted':'unavailable';
   this.historyStatus(group,view,pageState,payload.candles.length);const applyStarted=performance.now();traceSync('worker-merge',()=>this.apply(group,payload,view===group.live,range),readSpan);if(readSpan){readSpan.counts.rows=payload.candles.length;readSpan.counts.cells=payload.candles.reduce((n,c)=>n+(c.cells?.length??0),0);historyTrace.budget(readSpan.context.productId!,'decoded-rows',null);historyTrace.budget(readSpan.context.productId!,'untracked-native',null);}const applyMs=performance.now()-applyStarted;this.metrics.applyMs+=applyMs;this.metrics.maxApplyMs=Math.max(this.metrics.maxApplyMs,applyMs);if(view===group.live)group.failures=0;view.failures=0;view.retryAt=undefined;view.retry=false;if(view===group.live)group.retry=false;if(payload.state==='unavailable'){if(view!==group.live)view.done=true;return;}view.after=payload.version===5?{epoch:payload.epoch,anchorFrom:payload.anchorFrom,cursor:payload.progress.cursor,prefixRevision:payload.prefixRevision,...(result.payload.version===6&&result.payload.scope?{scope:result.payload.scope}:{})}:{epoch:payload.epoch,anchorFrom:payload.anchorFrom,cursor:payload.progress.cursor,ordinal:payload.progress.ordinal};
   if(view!==group.live&&payload.state==='ready'&&pageState!=='loading')view.done=true;
   for(const demand of group.historyDemands.values())this.command(demand);
   return true;
 }
 private apply(group:Group,response:ExecutionAggregationResponse|CertifiedAggregationResponse,live:boolean,range?:ExecutionRangeContext){
  response=executionRangeResponse(response,range);
  if(response.state==='unavailable'){if(!live)return;group.hard=true;this.status(group,{...group.status,state:this.hasData(group)?'stale':'failed',message:'Execution aggregation unavailable; use Retry'});return;}
  const reset=group.identity!==undefined&&group.identity!==response.identity;
  if(reset){group.presentation.clear();group.pages.clear();group.capacityLimited=false;group.earliestExecution=undefined;group.earliestOrdinal=undefined;group.data.clear();group.signatures.clear();group.status={...group.status,lastUpdate:0};group.live.after=undefined;for(const view of group.views.values()){view.after=undefined;view.done=false;view.revision++;}}
  group.identity=response.identity;
  for(const candle of response.candles){if(candle.ordinal!==undefined)group.earliestOrdinal=Math.min(group.earliestOrdinal??candle.ordinal,candle.ordinal);if(!group.earliestExecution||executionCursor(candle.firstExecution)<executionCursor(group.earliestExecution))group.earliestExecution=candle.firstExecution;}
  if(!live&&response.version===5&&response.candles.length){const keys=response.candles.map(c=>executionPosition(c.firstExecution)),window={from:Math.min(...keys),to:Math.max(...keys),focus:Math.max(...keys)};for(const [id,view]of group.views)if(view===group.active)group.pages.set(id,window);}
  if(!live&&response.aggregation.kind==='time'&&response.candles.length){const keys=response.candles.map(c=>c.openTimeMs),from=Math.min(...keys),to=Math.max(...keys);for(const [id,view]of group.views)if(view===group.active)group.pages.set(id,{from,to,focus:Math.floor(from+(to-from)/2)});}
  const windows=[...group.presentation.values(),...group.pages.values()];
  if(group.vwap){try{group.vwap.apply(response,()=>++group.revision,live);}catch{throw new HistoryResponseFailure('invalid',false);}}else if(group.sizes){try{group.sizes.apply(response,()=>++group.revision,live,range,windows);}catch{throw new HistoryResponseFailure('invalid',false);}}else if(group.footprints){try{group.footprints.apply(response,()=>++group.revision,live,range,windows);}catch{throw new HistoryResponseFailure('invalid',false);}}else{
  const rows:Candle[]=[];let removed=false;if(!reset)for(const bar of response.candles)executionCanonicalOrdinal(bar.ordinal,group.data.bars.get(group.spec.kind==='time'?bar.openTimeMs:bar.id)?.aggregationOrdinal);
  if(range){const suspended=new Set(range.catalogue.suspendedFormingIds);for(const old of group.data.bars.values())if(!old.closed&&suspended.has(old.aggregationId!)){group.data.remove(candleIdentity(old));group.signatures.delete(candleIdentity(old));removed=true;}}

  if(live&&response.state==='ready'&&response.mode==='snapshot'&&!reset){const incoming=new Set(response.candles.map(bar=>group.spec.kind==='time'?bar.openTimeMs:bar.id));for(const old of group.data.bars.values())if(!old.closed&&executionInRange(range,old.aggregationFirstExecution!)&&old.t>=response.coverage.from&&(old.aggregationCloseMs??old.t)<=response.coverage.observedThrough&&executionCursor(old.aggregationLastExecution!)<=response.progress.cursor&&!incoming.has(candleIdentity(old))){group.data.remove(candleIdentity(old));group.signatures.delete(candleIdentity(old));}}
  for(const bar of response.candles){
   const id=group.spec.kind==='time'?bar.openTimeMs:bar.id,signature=JSON.stringify([bar.lastExecution,bar.closeTimeMs,bar.open,bar.high,bar.low,bar.close,bar.volume,bar.closed,bar.ordinal,bar.cumulativeDelta,bar.cumulativeQuoteDelta,response.version===5?response.origin.firstExecution:null,'originOrdinal' in bar?bar.originOrdinal:null]);
   const old=group.data.bars.get(id);if(executionVersionOlder(bar,old?.aggregationLastExecution,old?.closed))continue;
   if(group.signatures.get(id)===signature)continue;
   group.signatures.set(id,signature);const candle=this.candle(group,bar,response);if(response.aggregation.kind==='trend-reversal'){candle.aggregationOrdinal=executionCanonicalOrdinal(bar.ordinal,old?.aggregationOrdinal);candle.aggregationOrigin??=old?.aggregationOrigin;}rows.push(candle);
  }
  const changed=group.data.merge(rows,response.version===5?all=>{const retained=retainExecutionWindows(all,c=>c.aggregationOrderKey!,windows,5000);group.capacityLimited ||=retained.capacityLimited;return retained.rows;}:response.aggregation.kind==='time'?all=>{const retained=retainOrderedWindows(all,c=>c.t,windows,5000);group.capacityLimited ||=retained.capacityLimited;return retained.rows;}:undefined);for(const id of group.signatures.keys())if(!group.data.bars.has(id))group.signatures.delete(id);
  this.metrics.candleUpdates+=changed.length;
  if(reset||removed||response.mode==='snapshot'){this.metrics.snapshots++;this.port.emit({type:'snapshot',key:group.key,ids:[...group.ids],candles:group.data.snapshot(),aggregationDomain:response.identity,aggregationPosition:response.version===5?'execution':'ordinal'});}
  else if(changed.length||group.data.evictedIds.length){this.metrics.patches++;this.port.emit({type:'patch',key:group.key,ids:[...group.ids],candles:changed,...(group.data.evictedIds.length?{removedIds:group.data.evictedIds}:{}),aggregationDomain:response.identity,aggregationPosition:response.version===5?'execution':'ordinal'});}
  }
  if(!live){this.status(group,group.status);return;}
  const building=response.state==='building',lastUpdate=Math.max(group.status.lastUpdate,building?Math.max(0,response.coverage.observedThrough):response.coverage.sourceThrough),stale=this.now()-lastUpdate>30000;
  this.status(group,{state:building&&!this.hasData(group)?'loading':stale?'stale':'live',lastUpdate,message:building?`Preparing execution candles · ${response.progress.records.toLocaleString()} trades processed`:stale?'Execution candles · source timestamp is stale':`Execution candles${(response.version===5?response.coverage.discardedOriginBars:response.coverage.discardedBars)?' · earlier history exceeds the retained source cache':''}`});
 }
 private candle(group:Group,bar:ExecutionAggregationCandle|CertifiedWireCandle,response:ExecutionAggregationResponse|CertifiedAggregationResponse):Candle {
  if(response.version===5)return certifiedCandle(bar as CertifiedWireCandle,response,++group.revision);
  return {t:bar.openTimeMs,o:Number(bar.open),h:Number(bar.high),l:Number(bar.low),c:Number(bar.close),v:Number(bar.volume),closed:bar.closed,revision:++group.revision,aggregationId:bar.id,aggregationCloseMs:bar.closeTimeMs,aggregationFirstExecution:bar.firstExecution,aggregationLastExecution:bar.lastExecution,...(group.spec.kind==='trend-reversal'?{aggregationOrdinal:bar.ordinal}:bar.bucketEndMs!==null?{aggregationEndMs:bar.bucketEndMs}:{}),executionCoverage:{complete:bar.closed,anchorFrom:response.anchorFrom,observedThrough:response.coverage.sourceThrough,cursor:response.progress.cursor}};
 }
 diagnostics(){return {groups:this.groups.size,clients:this.clients.size,failedSubscriptions:this.failed.size,inactive:[...this.groups.values()].filter(g=>!g.ids.size).length,bars:[...this.groups.values()].reduce((n,g)=>n+(g.vwap?.size??g.sizes?.size??g.footprints?.size??g.data.bars.size),0),vwapGroups:[...this.groups.values()].filter(g=>g.vwap).length,sizeGroups:[...this.groups.values()].filter(g=>g.sizes).length,footprintGroups:[...this.groups.values()].filter(g=>g.footprints).length,footprintCells:[...this.groups.values()].reduce((n,g)=>n+(g.footprints?.cellCount??0),0),...this.metrics};}
 dispose(){this.dead=true;for(const group of this.groups.values()){this.detach(group);group.abort?.abort();if(group.timer)clearTimeout(group.timer);}this.groups.clear();this.clients.clear();this.failed.clear();}
}
