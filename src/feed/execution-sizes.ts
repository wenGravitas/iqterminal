import {retainExecutionWindows,retainOrderedWindows,type OrderedRetentionWindow} from '../aggregation/execution-retention';
import {executionKeyInRange,executionRangeResponse,type ExecutionRangeContext} from './execution-ranges';
import type {CertifiedAggregationResponse} from '../aggregation/certified-wire';
import {executionPosition} from '../aggregation/execution-key';
import type {ExecutionAggregationResponse} from '../aggregation/wire';
import type {AggregationSpec} from '../aggregation/spec';
import type {Series,Status} from './protocol';
import type {TSizeBatch,TSizeCandle,TSizeInfo} from '../trade-size/protocol';
import {tsizeListing,tsizeSource} from '../trade-size/source';
import {executionCursor,executionVersionOlder,executionCanonicalOrdinal} from './execution-footprints';
/** Bounded delivery adapter for the incumbent execution aggregation owner.
 * No fetch, raw reduction, socket, timer or independent history cache. */
export class ExecutionSizes {
 private removed=new Set<string>();
 private retentionLimited=false;
 get capacityLimited(){return this.retentionLimited;}
 clearCapacityLimit(){this.retentionLimited=false;}
 private bars=new Map<string,TSizeCandle>();private signatures=new Map<string,string>();private dirty=new Set<string>();
 private coordinateFormat?:4|5;private domain='';private snapshotPending=true;private inFlight?:number;private generation:number;private info:TSizeInfo;
 private inFlightIds=new Set<string>();
 private ranges:Array<{from:number;to:number}>=[];
 private infoDirty=true;private spec:AggregationSpec;
 constructor(series:Series,boundaries:string[],spec:AggregationSpec,private ids:()=>string[],private emit:(event:TSizeBatch)=>void,private nextGeneration:()=>number,private nextBatch:()=>number){
  this.spec=spec;this.generation=nextGeneration();const instrument=tsizeListing(series),source=tsizeSource(instrument);
  this.info={instrument,boundaries:[...boundaries],state:'loading',message:'Loading execution trade sizes',semantics:source.semantics,coverage:{from:0,to:0,gaps:[],kind:'recorded'},loadingPages:1,loadedPages:0};
 }
 get size(){return this.bars.size;}
 apply(response:ExecutionAggregationResponse|CertifiedAggregationResponse,revision:()=>number,live:boolean,range?:ExecutionRangeContext,windows:readonly OrderedRetentionWindow[]=[]){
  response=executionRangeResponse(response,range);
  const reset=this.domain!==response.identity;if(!reset&&this.coordinateFormat!==undefined&&this.coordinateFormat!==response.version)throw Error('Trade Size coordinate contract requires transition');this.coordinateFormat=response.version;
  if(!reset&&response.aggregation.kind==='trend-reversal'){
   const ordinals=new Map([...this.bars.values()].map(bar=>[bar.orderKey??bar.ordinal,bar.id]));
   for(const bar of response.candles){const position=response.version===5?executionPosition(bar.firstExecution):bar.ordinal,known=ordinals.get(position),old=this.bars.get(bar.id);executionCanonicalOrdinal(bar.ordinal,old?.ordinal);if(known!==undefined&&known!==bar.id||old&&(old.orderKey??old.ordinal)!==position)throw Error('Trade Size candle identity conflict');}
  }
  if(reset){this.retentionLimited=false;if(this.domain){this.generation=this.nextGeneration();this.inFlight=undefined;this.inFlightIds.clear();}this.bars.clear();this.removed.clear();this.signatures.clear();this.dirty.clear();this.ranges=[];this.domain=response.identity;this.snapshotPending=true;}
  if(range){const suspended=new Set(range.catalogue.suspendedFormingIds);for(const [id,old]of this.bars)if(!old.closed&&suspended.has(id)){this.bars.delete(id);this.signatures.delete(id);this.dirty.delete(id);this.snapshotPending=true;}}
  if(live&&response.state==='ready'&&response.mode==='snapshot'){
   const incoming=new Set(response.candles.map(bar=>bar.id));
   for(const [id,old]of this.bars)if(!old.closed&&executionKeyInRange(range,old.orderKey!)&&old.openTimeMs>=response.coverage.from&&old.closeTimeMs<=response.coverage.observedThrough&&executionCursor(old.lastExecution)<=response.progress.cursor&&!incoming.has(id)){this.bars.delete(id);this.signatures.delete(id);this.dirty.delete(id);this.snapshotPending=true;}
  }
  for(const bar of response.candles){
   const old=this.bars.get(bar.id);if(executionVersionOlder(bar,old?.lastExecution,old?.closed))continue;
   if(!bar.tradeSizes)throw Error('Trade Size classification missing');
   const signature=JSON.stringify([bar.lastExecution,bar.closed,bar.tradeSizes,bar.ordinal,response.version===5?response.origin.firstExecution:null,'originOrdinal' in bar?bar.originOrdinal:null]);if(this.signatures.get(bar.id)===signature)continue;
   this.bars.set(bar.id,{id:bar.id,openTimeMs:bar.openTimeMs,closeTimeMs:bar.closeTimeMs,...(response.version===5?{orderKey:executionPosition(bar.firstExecution),...(response.origin.firstExecution===null?(old?.origin?{origin:old.origin}:{}):{origin:{firstExecution:response.origin.firstExecution,ordinal:'originOrdinal' in bar?bar.originOrdinal:bar.ordinal}}),...(executionCanonicalOrdinal(bar.ordinal,old?.ordinal)===undefined?{}:{ordinal:executionCanonicalOrdinal(bar.ordinal,old?.ordinal)})}:response.aggregation.kind==='trend-reversal'?{ordinal:bar.ordinal}:bar.bucketEndMs!==null?{endTimeMs:bar.bucketEndMs}:{}),closed:bar.closed,lastExecution:bar.lastExecution,cells:bar.tradeSizes.cells.map(cell=>({...cell})),revision:revision()});this.signatures.set(bar.id,signature);this.dirty.add(bar.id);
  }
  const ordered=this.snapshot(),retained=response.version===5?retainExecutionWindows(ordered,b=>b.orderKey!,windows,512):response.aggregation.kind==='time'?retainOrderedWindows(ordered,b=>b.openTimeMs,windows,512):{rows:ordered.slice(-512),capacityLimited:false};this.retentionLimited ||=retained.capacityLimited;if(retained.rows.length<ordered.length){const keep=new Set(retained.rows.map(b=>b.id));for(const bar of ordered)if(!keep.has(bar.id)){this.bars.delete(bar.id);this.signatures.delete(bar.id);this.dirty.delete(bar.id);if(!this.snapshotPending){this.removed.add(bar.id);if(this.removed.size>512){this.snapshotPending=true;this.removed.clear();}}}}
  const origin=response.version===5?response.origin.from:response.anchorFrom;
  const through=response.state==='ready'&&!range?response.coverage.sourceThrough:response.coverage.observedThrough;
  if(through>origin){const ranges=[...this.ranges,{from:origin,to:through}].sort((a,b)=>a.from-b.from),merged:Array<{from:number;to:number}>=[];for(const range of ranges){const prior=merged.at(-1);if(prior&&prior.to>=range.from)prior.to=Math.max(prior.to,range.to);else merged.push({...range});}this.ranges=merged.slice(-64);}
  const from=Math.max(this.ranges[0]?.from??response.anchorFrom,this.snapshot()[0]?.openTimeMs??response.anchorFrom),to=this.ranges.at(-1)?.to??from;
  const gaps=this.ranges.slice(1).flatMap((range,index)=>{const start=Math.max(from,this.ranges[index]!.to);return start<range.from?[{from:start,to:range.from,reason:'Execution size history not loaded between requested windows.'}]:[];});
  const info={...this.info,coverage:{from,to,gaps,kind:'recorded' as const},loadingPages:response.state==='building'?1:0,loadedPages:Math.max(reset?0:this.info.loadedPages,response.progress.pages)};
  if(JSON.stringify(info)!==JSON.stringify(this.info)){this.info=info;this.infoDirty=true;}
 }
 private snapshot(){return [...this.bars.values()].sort((a,b)=>(a.orderKey??a.ordinal??a.openTimeMs)-(b.orderKey??b.ordinal??b.openTimeMs));}
 status(status:Status){const info={...this.info,state:status.state==='failed'?'unavailable' as const:status.state==='reconnecting'?'stale' as const:status.state,message:status.message};if(JSON.stringify(info)!==JSON.stringify(this.info)){this.info=info;this.infoDirty=true;}this.flush();}
 subscribe(status:Status){this.snapshotPending=true;this.infoDirty=true;this.status(status);}
 acknowledge(id:string,generation:number,batchId:number){if(!this.inFlightIds.has(id)||generation!==this.generation||batchId!==this.inFlight)return false;this.inFlight=undefined;this.inFlightIds.clear();this.flush();return true;}
 suspend(){this.inFlight=undefined;this.inFlightIds.clear();this.snapshotPending=false;this.removed.clear();this.dirty.clear();}
 private flush(){
  const ids=this.ids();if(!ids.length||this.inFlight!==undefined||!this.snapshotPending&&!this.dirty.size&&!this.removed.size&&!this.infoDirty)return;
  const snapshot=this.snapshotPending,candles=this.snapshot().filter(bar=>snapshot||this.dirty.has(bar.id)),batchId=this.nextBatch();this.inFlight=batchId;this.inFlightIds=new Set(ids);
  this.emit({type:'trade-size-batch',ids,generation:this.generation,batchId,snapshot,minutes:[],removeBefore:0,removeRanges:[],info:structuredClone(this.info),aggregation:this.spec,domain:this.domain,...(!snapshot&&this.removed.size?{removedIds:[...this.removed]}:{}),sizeCandles:candles});
  this.snapshotPending=false;this.removed.clear();this.dirty.clear();this.infoDirty=false;
 }
}
