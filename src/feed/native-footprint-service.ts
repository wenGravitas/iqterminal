import type {Listing} from '../market-identity';
import type {ExecutionFeed} from './bybit-service';
import {FootprintAccumulator,footprintExecutionMatches,FOOTPRINT_FLUSH_MS,FOOTPRINT_MAX_BARS,FOOTPRINT_MAX_PENDING,FOOTPRINT_MAX_RECENT_IDS} from './footprint';
import {canonicalSeries,canonicalFootprintRowPrice,footprintKeyOf,footprintTicksForPrice,validFootprintRowPrice,type Series,type Event,type FootprintBar,type FootprintStatus,type Status} from './protocol';
type Output=Extract<Event,{type:'footprint-status'|'footprint-snapshot'|'footprint-patch'}>;
interface Provider {current(saved:Listing):Listing|null;get(saved:Listing):{feed:ExecutionFeed;instrument:Listing}|undefined}
interface Group{
 key:string;series:Series&{instrument:Listing};price:number;ids:Set<string>;generation:number;binding:number;release?:()=>void;accumulator?:FootprintAccumulator;profile?:Listing;
 status:Status;started:number;first:number|null;last:number|null;eventTime:number|null;late:number;unknown:number;unknownVolume:number;retryAt:number;
 recent:Map<string,string>;pending:Map<number,FootprintBar>;snapshot:boolean;dirty:boolean;inFlight?:number;barrier?:string;
}
/** Exact native session observations over the existing worker execution owner.
 * Uses incumbent footprint events, bounded accumulator and ACK/backpressure rules.
 * No history reconstruction, transport connection, collector or persistent cache. */
export class NativeFootprintService{
 private groups=new Map<string,Group>();private clients=new Map<string,string>();private generation=0;private batch=0;private timer?:ReturnType<typeof setInterval>;private dead=false;
 constructor(private provider:Provider,private emit:(event:Output)=>void,private now=Date.now){}
 has(id:string){return this.clients.has(id);}
 hasKey(key:string){return this.groups.has(key);}
 subscribe(id:string,input:Series,price:number){
  this.unsubscribe(id);const series=canonicalSeries(input);
  if(this.dead||!id||!series?.instrument||series.venue!=='lighter'||!validFootprintRowPrice(price))return;
  price=canonicalFootprintRowPrice(price);const key=footprintKeyOf(series,price);let g=this.groups.get(key);
  if(g&&this.identity(g.series.instrument)!==this.identity(series.instrument)){this.reject(id,key,'Native footprint profile changed; close the prior profile before selecting it again.');return;}
  if(!g&&this.groups.size>=8){const idle=[...this.groups.values()].find(entry=>!entry.ids.size);if(idle){this.groups.delete(idle.key);idle.accumulator?.dispose();}}
  if(!g&&this.groups.size>=8||g&&g.ids.size>=32){this.reject(id,key,'Native footprint capacity reached; close another configuration, then Retry.');return;}
  if(!g){g={key,series:{...series,instrument:{...series.instrument}},price,ids:new Set(),generation:++this.generation,binding:0,status:{state:'loading',message:'Checking native footprint metadata',lastUpdate:0},started:this.now(),first:null,last:null,eventTime:null,late:0,unknown:0,unknownVolume:0,retryAt:-Infinity,recent:new Map(),pending:new Map(),snapshot:true,dirty:true};this.groups.set(key,g);}
  if(!g.ids.size){g.generation=++this.generation;g.inFlight=undefined;}
  g.ids.add(id);this.clients.set(id,key);g.snapshot=true;g.dirty=true;
  if(!g.release&&!g.barrier)this.bind(g);
  if(!this.timer)this.timer=setInterval(()=>this.flush(),FOOTPRINT_FLUSH_MS);this.flush();
 }
 private identity(m:Listing){return JSON.stringify([m.id,m.venue,m.product,m.native,m.base,m.quote,m.settlement,m.quantityUnit??'base',m.namespace,m.deployer]);}
 private prepare(g:Group){
  const current=this.provider.current(g.series.instrument);if(!current||current.status!=='active'||this.identity(current)!==this.identity(g.series.instrument)||!current.tickSize)throw Error('Current native market metadata is unavailable; Retry after catalogue recovery.');
  const ticks=footprintTicksForPrice(g.price,current.tickSize);if(ticks===null)throw Error(`Price level must match the ${current.tickSize} ${current.quote} tick grid.`);
  if(!g.accumulator||g.profile?.tickSize!==current.tickSize){
   const next=new FootprintAccumulator(g.series.interval,current.tickSize,ticks,{},current);
   if(g.accumulator)next.restore(g.accumulator.snapshot()); // Exact row/profile checks precede replacement.
   g.accumulator=next;g.profile=current;
  }
  return current;
 }
 private bind(g:Group){
  const binding=++g.binding,resolved=this.provider.get(g.series.instrument);
  if(!resolved){this.fail(g,'Native execution profile unavailable or at capacity.');return;}
  const release=resolved.feed.subscribeExecutions(`native-footprint:${g.key}`,(trades,status)=>{
   if(this.groups.get(g.key)!==g||g.binding!==binding)return;
   if(g.barrier)return;
   const wasLive=g.status.state==='live';g.status=status;g.dirty=true;
   if(wasLive&&status.state!=='live')g.accumulator?.markGap(this.now());
   try{this.prepare(g);}catch(error){this.fail(g,error instanceof Error?error.message:'Native metadata invalid');return;}
   // Only the execution adapter supplies new update records; subscription
   // snapshots establish readiness there and never become footprint history.
   if(trades.length>FOOTPRINT_MAX_PENDING){this.block(g,'Native execution batch exceeded its bounded capacity.');return;}
   if(trades.some(t=>!footprintExecutionMatches(g.profile,t))){this.block(g,'Native footprint execution identity mismatch.');return;}
   const ordered=[...trades].sort((a,b)=>a.timeMs-b.timeMs||a.executionId.length-b.executionId.length||(a.executionId<b.executionId?-1:a.executionId>b.executionId?1:0));
   for(const t of ordered){
    const signature=JSON.stringify([t.timeMs,t.priceText??t.price,t.quantityText??t.quantity,t.quoteNotionalText,t.side]);const prior=g.recent.get(t.executionId);
    if(prior!==undefined){if(prior!==signature){g.accumulator!.markCoverageGap(t.timeMs);this.block(g,'Conflicting native execution identity; data retained for review.');return;}continue;}
    g.recent.set(t.executionId,signature);while(g.recent.size>FOOTPRINT_MAX_RECENT_IDS)g.recent.delete(g.recent.keys().next().value!);
    const applied=g.accumulator!.ingest(t);
    if(applied==='applied'||applied==='capacity'){g.first??=t.timeMs;g.last=t.timeMs;g.eventTime=t.eventTimeMs;}
    else if(applied==='late'){g.late++;g.accumulator!.markCoverageGap(t.timeMs);}
    else if(applied==='unknown-side'){g.unknown++;g.unknownVolume+=t.quantity;}
    else {this.block(g,'Native footprint observation failed validation.');return;}
   }

  });
  if(this.groups.get(g.key)!==g||g.binding!==binding)release();else g.release=release;
 }
 private collect(g:Group){
  for(const bar of g.accumulator?.drainDirty()??[])g.pending.set(bar.time,bar);
  const floor=g.accumulator?.oldestTime;for(const t of g.pending.keys())if(floor!==null&&floor!==undefined&&t<floor)g.pending.delete(t);
  while(g.pending.size>FOOTPRINT_MAX_BARS)g.pending.delete(g.pending.keys().next().value!);
 }
 private block(g:Group,message:string){g.barrier=message;g.binding++;g.release?.();g.release=undefined;g.accumulator?.markGap(this.now());this.fail(g,message);}
 private fail(g:Group,message:string){g.status={state:'failed',message,lastUpdate:g.status.lastUpdate};g.dirty=true;}
 retry(id?:string,input?:Series,price?:number){if(id&&!this.has(id)&&input&&price!==undefined){this.subscribe(id,input,price);return;}for(const g of this.groups.values()){
  if(!g.ids.size)continue;
  if(id&&!g.ids.has(id)||this.now()-g.retryAt<1000)continue;g.retryAt=this.now();
  if(g.barrier){g.dirty=true;continue;}
  // Useful shared live work is not cancelled by one consumer's Retry.
  if(g.status.state==='live'){g.snapshot=true;g.dirty=true;continue;}
  g.binding++;g.release?.();g.release=undefined;this.bind(g);
 }this.flush();}
 catalogueUpdated(){for(const g of this.groups.values()){
  if(!g.ids.size||g.barrier)continue;
  try{this.prepare(g);}catch(error){if(g.status.state==='live')g.accumulator?.markGap(this.now());this.fail(g,error instanceof Error?error.message:'Native metadata unavailable');}
  if(g.status.state==='failed'&&this.provider.current(g.series.instrument))this.retry(g.ids.values().next().value);
 }}
 ack(key:string,generation:number,batch:number){const g=this.groups.get(key);if(g?.generation===generation&&g.inFlight===batch){g.inFlight=undefined;this.flush();}}
 private status(g?:Group,message?:string):FootprintStatus{
  const a=g?.accumulator;return {...g?.status,state:message?'failed':g?.status.state??'failed',message:message??`${g?.status.message??''} · ordinary session trades only; no backfill`,lastUpdate:g?.status.lastUpdate??0,tickSize:g?.profile?.tickSize??null,rowSize:a?a.tickSize*a.rowTicks:null,collectionStartedAt:g?.started??null,firstTradeAt:g?.first??null,lastTradeAt:g?.last??null,eventTime:g?.eventTime??null,outages:a?.outages??0,capacityDrops:a?.drops??0,lateRecords:g?.late??0,unknownSideRecords:g?.unknown??0,unknownSideVolume:g?.unknownVolume??0,retentionStart:a?.oldestTime??null,coverage:a?.drops?'capacity-limited':g?.unknown?'unclassified':(a?.outages??0)||g?.late?'gapped':g?.first?'partial':'waiting'};
 }
 private reject(id:string,key:string,message:string){this.emit({type:'footprint-status',ids:[id],key,generation:++this.generation,batchId:++this.batch,status:this.status(undefined,message)});}
 flush(){for(const g of this.groups.values()){
  if(!g.ids.size||!g.dirty)continue;this.collect(g);if(g.inFlight)continue;g.dirty=false;const batchId=++this.batch;g.inFlight=batchId;
  const common={key:g.key,ids:[...g.ids],generation:g.generation,batchId,status:this.status(g)};
  if(g.snapshot){g.snapshot=false;g.pending.clear();this.emit({...common,type:'footprint-snapshot',bars:g.accumulator?.snapshot()??[],retentionStart:g.accumulator?.oldestTime??null});}
  else if(g.pending.size){const bars=[...g.pending.values()].sort((a,b)=>a.time-b.time);g.pending.clear();this.emit({...common,type:'footprint-patch',bars,retentionStart:g.accumulator?.oldestTime??null});}
  else this.emit({...common,type:'footprint-status'});
 }}
 unsubscribe(id:string){const key=this.clients.get(id);this.clients.delete(id);const g=key&&this.groups.get(key);if(!g)return;g.ids.delete(id);if(!g.ids.size){g.binding++;g.release?.();g.release=undefined;g.inFlight=undefined;g.accumulator?.markGap(this.now());g.pending.clear();g.snapshot=true;}if(!this.clients.size){clearInterval(this.timer);this.timer=undefined;}}
 diagnostics(){return {groups:this.groups.size,consumers:this.clients.size,entries:[...this.groups.values()].map(g=>({key:g.key,bars:g.accumulator?.barCount??0,cells:g.accumulator?.cellCount??0,pending:g.pending.size,recent:g.recent.size,inFlight:!!g.inFlight}))};}
 dispose(){this.dead=true;for(const id of [...this.clients.keys()])this.unsubscribe(id);for(const g of this.groups.values())g.accumulator?.dispose();this.groups.clear();}
}
