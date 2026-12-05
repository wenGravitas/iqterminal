import {IncrementalTimeComposer} from '../aggregation/time-composer';
import {planAggregationSource,type TimeAggregation} from '../aggregation/source-plan';
import {aggregationKey,legacyAggregation,timeBucket} from '../aggregation/spec';
import {timeBucketCount} from '../aggregation/time-domain';
import type {NativeCandleViewProgress} from './native-candle-history';
import {supportedIntervals,history} from './adapters';
import {canonicalSeries,instrumentKey,instrumentOf,keyOf,seriesAggregation,type Candle,type Command,type Event,type Series,type Status} from './protocol';
import {newer} from './reconcile';
import {NativeCandleVersions,type NativeCandleVersion} from './native-candle-state';
import type {AggregationSourcePage} from './aggregation-native-reader';
interface View {from:number;to:number;key:string;abort:AbortController;state:'loading'|'ready'|'failed';error?:string}
interface Group {key:string;sourceId:string;source:Series;target:TimeAggregation;ids:Set<string>;composer:IncrementalTimeComposer;native:Map<number,Candle>;sourceVersions:NativeCandleVersions;versions:Map<number,number>;revision:number;status:Status;views:Map<string,View>}
export interface AggregationMarketPort {command:(command:Command)=>void;emit:(event:Event)=>void;history?:(series:Series,signal:AbortSignal,from:number,to:number)=>Promise<Candle[]|AggregationSourcePage>;historyTimeoutMs?:(series:Series)=>number;now?:()=>number}
/** Reuses MarketService's shared native source entries; owns no exchange socket. */
export class AggregationMarketService{
 private groups=new Map<string,Group>();private sources=new Map<string,Group>();private clients=new Map<string,Group>();private sequence=0;private dead=false;
 constructor(private port:AggregationMarketPort){}
 command(command:Command):boolean{
  if(command.type==='subscribe'){
   this.unsubscribe(command.id);
   if(!command.series.aggregation)return false;const series=canonicalSeries(command.series);if(!series)return true;
   const spec=seriesAggregation(series),key=keyOf(series);
   if(aggregationKey(spec)===aggregationKey(legacyAggregation(series.interval)))return false;
   const plan=planAggregationSource(spec,{native:supportedIntervals(series).map(value=>legacyAggregation(value) as TimeAggregation),orderedTrades:false,tradeHistory:false});
   if(plan.kind!=='candles'&&plan.kind!=='native'){
    this.port.emit({type:'status',key,ids:[command.id],status:{state:'failed',message:plan.kind==='unavailable'?plan.reason:'This aggregation requires its ordered execution source',lastUpdate:0}});return true;
   }
   let group=this.groups.get(key);
   if((!group&&this.groups.size>=32)||(group&&group.ids.size>=32)){
    this.port.emit({type:'status',key,ids:[command.id],status:{state:'failed',message:'Candle aggregation capacity reached; close an unused chart and retry',lastUpdate:0}});return true;
   }
   if(!group){
    const sourceSpec=plan.kind==='native'?plan.spec:plan.source,target=plan.kind==='native'?plan.spec:plan.target;
    const source={...series,aggregation:undefined,interval:this.nativeInterval(sourceSpec,series)};
    group={key,sourceId:`aggregate-source:${++this.sequence}`,source,target,ids:new Set(),composer:new IncrementalTimeComposer(sourceSpec,target),native:new Map(),sourceVersions:new NativeCandleVersions(),versions:new Map(),revision:0,status:{state:'loading',message:'Loading compatible lower-level candles',lastUpdate:0},views:new Map()};
    this.groups.set(key,group);this.sources.set(group.sourceId,group);
   }
   group.ids.add(command.id);this.clients.set(command.id,group);
   if(group.composer.sourceCount())this.publish(group,true);
   this.port.emit({type:'status',key,ids:[command.id],status:this.statusFor(group,command.id)});
   if(group.ids.size===1)this.port.command({type:'subscribe',id:group.sourceId,series:group.source});return true;
  }
  if(command.type==='unsubscribe')return this.unsubscribe(command.id);
  if(command.type==='retry'){const group=this.clients.get(command.id);if(!group)return false;this.port.command({type:'retry',id:group.sourceId});const view=group.views.get(command.id);if(view){view.abort.abort();group.views.delete(command.id);void this.viewport(group,command.id,view.from,view.to);}return true;}
  if(command.type==='candle-viewport'){const group=this.clients.get(command.id);if(!group)return false;void this.viewport(group,command.id,command.from,command.to);return true;}
  return false;
 }
 private nativeInterval(spec:TimeAggregation,series:Series){const value=supportedIntervals(series).find(value=>aggregationKey(legacyAggregation(value))===aggregationKey(spec));if(!value)throw Error('Unsupported native candle source');return value as Series['interval'];}
 /** Returns public recipients; internal source recipients never escape the worker. */
 consume(event:Event):Event|null{
  if(event.type!=='snapshot'&&event.type!=='patch'&&event.type!=='status')return event;
  for(const id of event.ids){const group=this.sources.get(id);if(!group)continue;
   if(event.type==='status'){
    group.status={...event.status,message:`Aggregated candles · ${event.status.message}`};
    for(const id of group.ids)this.port.emit({...event,key:group.key,ids:[id],status:this.statusFor(group,id)});
   }else if(event.nativeVersion?.request!==0)this.merge(group,event.candles,event.type==='snapshot',event.nativeVersion);
  }
  const ids=event.ids.filter(id=>!this.sources.has(id));return ids.length?{...event,ids}:null;
 }
 private merge(group:Group,candles:readonly Candle[],snapshot:boolean,versions?:NativeCandleVersion|Map<number,NativeCandleVersion>){
  const accepted:Candle[]=[];
  const versionFor=(at:number)=>versions instanceof Map?versions.get(at):versions;
  for(const candle of candles){const old=group.native.get(candle.t),version=versionFor(candle.t);if(version?group.sourceVersions.canAccept(candle,version,old):!old||newer(candle,old))accepted.push(candle);}
  if(!accepted.length)return;
  try{
   const result=group.composer.apply(accepted.map(c=>({timeMs:c.t,open:c.o,high:c.h,low:c.l,close:c.c,volume:c.v,closed:c.closed})));
   // Publish reconciliation hints only after the entire source batch validates.
   // Otherwise a rejected correction could prevent a later valid replay.
   for(const candle of accepted){const version=versionFor(candle.t);if(version)group.sourceVersions.accept(candle,version,group.native.get(candle.t));group.native.set(candle.t,{...candle});}
   for(const at of result.evictedSources)group.native.delete(at);
   if(result.evictedSources.length)group.sourceVersions.retain([...group.native.values()]);
   if(!result.changed.length&&!result.removed.length)return;
   const revision=++group.revision;for(const bar of result.changed)group.versions.set(bar.timeMs,revision);for(const at of result.removed)group.versions.delete(at);
   // The source budget belongs to the composer; revision hints never retain
   // another unbounded copy of the native history behind it.
   this.publish(group,snapshot||result.removed.length>0,result.changed);
   if(snapshot||result.removed.length||result.changed.some(bar=>bar.closed))for(const id of group.ids)this.port.emit({type:'status',key:group.key,ids:[id],status:this.statusFor(group,id)});
  }catch(error){group.status={state:'failed',message:error instanceof Error?error.message:'Candle aggregation failed',lastUpdate:group.status.lastUpdate};this.port.emit({type:'status',key:group.key,ids:[...group.ids],status:group.status});}
 }
 private publish(group:Group,snapshot:boolean,changes=group.composer.snapshot()){
  const rows=snapshot?group.composer.snapshot():changes;
  const candles:Candle[]=rows.map(bar=>({t:bar.timeMs,o:bar.open,h:bar.high,l:bar.low,c:bar.close,v:bar.volume,closed:bar.closed,revision:group.versions.get(bar.timeMs)??0,
   aggregationId:JSON.stringify([instrumentKey(group.source),instrumentOf(group.source).native,aggregationKey(group.target),bar.timeMs]),aggregationEndMs:bar.endMs,aggregationCoverage:{complete:bar.complete,sourceBars:bar.sourceBars,missingSourceBars:bar.missingSourceBars}}));
  this.port.emit({type:snapshot?'snapshot':'patch',key:group.key,ids:[...group.ids],candles});
 }
 private statusFor(group:Group,id:string):Status{
  const view=group.views.get(id),base=group.status;
  const rows=group.composer.snapshot(),now=(this.port.now??Date.now)(),incomplete=rows.filter(bar=>bar.endMs<=now&&!bar.complete).length;
  const message=base.message+(incomplete?` · ${incomplete} incomplete candle${incomplete===1?'':'s'}`:'');
  const viewport=view?this.viewProgress(group,view,rows):undefined;
  return {...base,state:view?.state==='failed'?'stale':base.state,message:view?.state==='failed'?`Aggregation history unavailable · ${view.error}`:message,
   ...((view||base.nativeHistory)?{nativeHistory:{...base.nativeHistory,state:view?.state==='failed'?'failed':base.nativeHistory?.state==='failed'?'failed':view?.state==='loading'?'loading':'ready',loadedBars:rows.length,...(view?.error?{error:view.error}:{}),...(viewport?{viewport}:{})}}:{})};
 }
 private viewProgress(group:Group,view:View,rows:ReturnType<IncrementalTimeComposer['snapshot']>):NativeCandleViewProgress|undefined{
  const from=Math.max(0,timeBucket(group.target,view.from).from),to=Math.min(timeBucket(group.target,view.to-1).to,timeBucket(group.target,(this.port.now??Date.now)()).from);
  if(from>=to)return;
  const source=seriesAggregation(group.source) as TimeAggregation,now=(this.port.now??Date.now)(),bucket=timeBucket(source,to-1),sourceStep=bucket.to-bucket.from;
  const readTo=Math.min(timeBucket(group.target,view.to-1).to,timeBucket(source,now).to),loadFrom=Math.max(from,readTo-5000*sourceStep),loadBucket=Math.max(from,timeBucket(group.target,loadFrom).from);
  const complete=new Set(rows.filter(bar=>bar.closed&&bar.complete&&bar.timeMs>=from&&bar.timeMs<to).map(bar=>bar.timeMs));
  const unloaded:NativeCandleViewProgress['unloaded']=[];
  let cursor=from;
  for(const row of rows){if(!complete.has(row.timeMs)||row.timeMs>=loadBucket)continue;if(row.timeMs>cursor)unloaded.push({from:cursor,to:row.timeMs,reason:'capacity'});cursor=row.endMs;}
  if(cursor<loadBucket)unloaded.push({from:cursor,to:loadBucket,reason:'capacity'});
  const capacityLimited=unloaded.length>0||loadFrom>from&&loadBucket===from;
  let missing=0;
  for(let at=loadBucket,count=0;at<to&&count<5001;count++){
   const end=timeBucket(group.target,at).to;
   if(!complete.has(at)){missing++;const previous=unloaded.at(-1);if(previous?.reason==='not-returned'&&previous.to===at)previous.to=end;else unloaded.push({from:at,to:end,reason:'not-returned'});}
   at=end;
  }
  return {from,to,requestedSlots:timeBucketCount(group.target,from,to),loadedSlots:complete.size,state:view.state==='failed'?'failed':view.state==='loading'?'loading':capacityLimited?'capacity-limited':missing?'partial':'ready',capacityLimited,retryable:view.state==='failed'||view.state!=='loading'&&missing>0,...(view.error?{error:view.error}:{}),unloaded:unloaded.slice(0,64),unloadedTruncated:unloaded.length>64};
 }
 private async viewport(group:Group,id:string,from:number,to:number){
  if(this.dead||!Number.isFinite(from)||!Number.isFinite(to)||from<0||from>=to||to>8.64e15)return;
  from=Math.floor(from);to=Math.ceil(to);
  const source=seriesAggregation(group.source) as TimeAggregation;
  let start:number,end:number;
  try{start=Math.max(0,timeBucket(group.target,from).from);end=Math.min(timeBucket(group.target,to-1).to,timeBucket(source,(this.port.now??Date.now)()).to);}
  catch{this.port.emit({type:'status',key:group.key,ids:[id],status:{state:'failed',message:'Aggregation viewport is outside the supported date range',lastUpdate:group.status.lastUpdate}});return;}
  if(start>=end)return;
  const key=`${start}:${end}`,previous=group.views.get(id);
  if(previous?.key===key)return; // Same ready, pending or failed demand never starts another read.
  previous?.abort.abort();
  const view:View={from,to,key,abort:new AbortController(),state:'loading'};group.views.set(id,view);
  group.composer.setVisibleRanges([...group.views.values()].map(v=>({from:v.from,to:v.to})));
  const sourceStep=timeBucket(source,start).to-timeBucket(source,start).from;
  const boundedFrom=Math.max(0,start,end-5000*sourceStep),page=group.source.venue==='coinbase'?300:group.source.venue==='lighter'?500:1000;
  try{
   for(let hi=end;hi>boundedFrom;){
    const lo=Math.max(boundedFrom,hi-page*sourceStep);
    let covered=true;for(let at=lo;at<hi;at+=sourceStep)if(!group.native.has(at)){covered=false;break;}
    if(covered){hi=lo;continue;}
    const rows=await (this.port.history??history)(group.source,AbortSignal.any([view.abort.signal,AbortSignal.timeout(this.port.historyTimeoutMs?.(group.source)??15000)]),lo,hi);
    if(this.dead||view.abort.signal.aborted||group.views.get(id)!==view||this.groups.get(group.key)!==group)return;
    if(Array.isArray(rows))this.merge(group,rows,true);else this.merge(group,rows.candles,true,rows.versions);hi=lo;
   }
   view.state='ready';
  }catch(error){if(view.abort.signal.aborted||this.dead)return;view.state='failed';view.error=error instanceof Error?error.message:String(error);}
  finally{if(group.views.get(id)===view&&!view.abort.signal.aborted)this.port.emit({type:'status',key:group.key,ids:[id],status:this.statusFor(group,id)});}
 }
 private unsubscribe(id:string){const group=this.clients.get(id);if(!group)return false;this.clients.delete(id);group.ids.delete(id);group.views.get(id)?.abort.abort();group.views.delete(id);group.composer.setVisibleRanges([...group.views.values()].map(v=>({from:v.from,to:v.to})));if(!group.ids.size){this.groups.delete(group.key);this.sources.delete(group.sourceId);this.port.command({type:'unsubscribe',id:group.sourceId});}return true;}

 diagnostics(){return {groups:this.groups.size,clients:this.clients.size,sources:[...this.groups.values()].map(g=>({key:g.key,sourceBars:g.composer.sourceCount(),targetBars:g.versions.size,...g.composer.metrics}))};}
 dispose(){this.dead=true;for(const id of [...this.clients.keys()])this.unsubscribe(id);}
}
