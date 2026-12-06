import {retainExecutionWindows,retainOrderedWindows,type OrderedRetentionWindow} from '../aggregation/execution-retention';
import {executionInRange,executionRangeResponse,executionRangeBoundaries,type ExecutionRangeContext} from './execution-ranges';
import type {CertifiedWireCandle,CertifiedAggregationResponse} from '../aggregation/certified-wire';
import {executionPosition} from '../aggregation/execution-key';
import type {ExecutionAggregationCandle,ExecutionAggregationResponse} from '../aggregation/wire';
import {footprintIdentity,footprintPosition,isEventFootprint,type FootprintBar,type FootprintStatus,type FootprintAnalysisSummary,type Event,type Status} from './protocol';
import {ExecutionCvd} from './execution-cvd';
import {executionFootprintSummary} from './execution-footprint-analysis';

type Batch=Extract<Event,{type:'footprint-snapshot'|'footprint-patch'|'footprint-status'}>;
export const EXECUTION_FOOTPRINT_LIMITS=Object.freeze({bars:300,cells:18000,utcDays:18000,signatureBytes:8*1024**2});
export function executionCursor(id:string){return Number(id.slice(id.lastIndexOf(':')+1));}
/** Source cursors, not request receipt order, arbitrate overlapping windows.
 * Callers have already validated the venue-scoped aggregate execution IDs.
 */
export function executionVersionOlder(incoming:Pick<ExecutionAggregationCandle,'lastExecution'|'closed'>,lastExecution?:string,closed=false){
 if(lastExecution===undefined)return false;
 const next=executionCursor(incoming.lastExecution),previous=executionCursor(lastExecution);
 return next<previous||next===previous&&closed&&!incoming.closed;
}
/** A proved canonical count belongs to a stable candle identity, even if a
 * later frame cannot currently re-prove the prefix. */
export function executionCanonicalOrdinal(incoming:number|undefined,known:number|undefined){if(incoming!==undefined&&known!==undefined&&incoming!==known)throw Error('Canonical candle ordinal conflict');return incoming??known;}
/** Projection of an already decoded exact aggregate. UTC timestamps remain
 * source timestamps; the renderer alone assigns logical event coordinates.
 */
export function executionFootprint(bar:ExecutionAggregationCandle|CertifiedWireCandle,response:ExecutionAggregationResponse|CertifiedAggregationResponse,revision:number):FootprintBar {
 if(!bar.cells||!bar.utcDays||response.detail!=='footprint'||!['binance:perpetual:BTCUSDT','binance:spot:BTCUSDT'].includes(response.source))throw Error('Unsupported execution footprint source/detail');
 return {time:bar.openTimeMs/1000,revision,aggregationId:bar.id,aggregationOpenMs:bar.openTimeMs,aggregationCloseMs:bar.closeTimeMs,aggregationClosed:bar.closed,aggregationFirstExecution:bar.firstExecution,aggregationLastExecution:bar.lastExecution,
  ...(response.version===5?{aggregationOrderKey:executionPosition(bar.firstExecution),...(response.origin.firstExecution===null?{}:{aggregationOrigin:{firstExecution:response.origin.firstExecution,ordinal:(bar as CertifiedWireCandle).originOrdinal}}),...(bar.ordinal===undefined?{}:{aggregationOrdinal:bar.ordinal})}:response.aggregation.kind==='trend-reversal'?{aggregationOrdinal:bar.ordinal}:bar.bucketEndMs!==null?{aggregationEndMs:bar.bucketEndMs}:{}),
  ...(bar.cumulativeDelta===undefined||bar.cumulativeQuoteDelta===undefined?{}:{aggregationCumulativeDelta:Number(bar.cumulativeDelta),aggregationCumulativeQuoteDelta:Number(bar.cumulativeQuoteDelta),aggregationCvdAnchorMs:response.anchorFrom}),aggregationUtcDays:bar.utcDays.map(part=>({...part,high:Number(part.high),low:Number(part.low)})),
  cells:bar.cells.map(cell=>({price:Number(cell.price),bidVol:Number(cell.sell),askVol:Number(cell.buy),bidNotional:Number(cell.sellNotional),askNotional:Number(cell.buyNotional)})),
  open:Number(bar.open),high:Number(bar.high),low:Number(bar.low),close:Number(bar.close),delta:Number(bar.delta),minDelta:Number(bar.minDelta),maxDelta:Number(bar.maxDelta),
  quoteDelta:Number(bar.quoteDelta),minQuoteDelta:Number(bar.minQuoteDelta),maxQuoteDelta:Number(bar.maxQuoteDelta),aggregateRecordCount:bar.trades,rowSize:Number(response.geometry.rowPrice),
  source:response.source==='binance:spot:BTCUSDT'?'binance-spot-aggtrade':'binance-usdm-aggtrade',granularity:'aggregate-trade',coverage:'observed',gapBefore:false};
}

/** Bounded latest profile state plus the incumbent one-batch acknowledgement
 * contract. Slow consumers coalesce changes, not source execution quantities.
 * It owns no requests, timers, execution reduction or exchange connections.
 */
export class ExecutionFootprints {
 private removed=new Set<number|string>();
 private retentionLimited=false;
 get capacityLimited(){return this.retentionLimited;}
 clearCapacityLimit(){this.retentionLimited=false;}
 private bars=new Map<number|string,FootprintBar>();private signatures=new Map<number|string,string>();private pending=new Set<number|string>();
 private ordinals=new Map<number,string>();
 private revision:()=>number=()=>0;private cvd=new ExecutionCvd();private summaries=new Map<number|string,FootprintAnalysisSummary>();private summaryDirty=false;
 private snapshotPending=false;private inFlight?:number;private pendingStatus?:FootprintStatus;private currentStatus?:FootprintStatus;
 private domain?:string;private coordinateFormat?:4|5;private metadata:Partial<FootprintStatus>={};private cells=0;private utcDays=0;private signatureBytes=0;private trimmed=0;private generation:number;
 constructor(private key:string,private ids:()=>string[],private emit:(event:Batch)=>void,private nextGeneration:()=>number,private nextBatch:()=>number,private now:()=>number=Date.now){this.generation=nextGeneration();}
 get size(){return this.bars.size;}
 get cellCount(){return this.cells;}
 snapshot(){return [...this.bars.values()].sort((a,b)=>footprintPosition(a)-footprintPosition(b));}
 private remove(id:number|string){const old=this.bars.get(id);if(!old)return;if(isEventFootprint(old))this.ordinals.delete(footprintPosition(old));this.cells-=old.cells.length;this.utcDays-=old.aggregationUtcDays?.length??0;this.signatureBytes-=this.signatures.get(id)?.length??0;this.bars.delete(id);this.signatures.delete(id);this.pending.delete(id);}
 private evict(id:number|string){this.remove(id);if(!this.snapshotPending){this.removed.add(id);if(this.removed.size>EXECUTION_FOOTPRINT_LIMITS.bars){this.snapshotPending=true;this.removed.clear();}}}
 apply(response:ExecutionAggregationResponse|CertifiedAggregationResponse,revision:()=>number,live:boolean,range?:ExecutionRangeContext,windows:readonly OrderedRetentionWindow[]=[]){
  response=executionRangeResponse(response,range);
  if(this.domain===response.identity&&this.coordinateFormat!==undefined&&this.coordinateFormat!==response.version)throw Error('Execution footprint coordinate contract requires transition');
  this.revision=revision;
  if(this.domain===response.identity&&response.aggregation.kind==='trend-reversal'){
   const ordinals=new Map([...this.summaries.values()].map(summary=>[summary.aggregation!.orderKey??summary.aggregation!.ordinal,summary.aggregation!.id]));
   for(const bar of response.candles){const position=response.version===5?executionPosition(bar.firstExecution):bar.ordinal;if(typeof position!=='number'||!Number.isSafeInteger(position))throw Error('Invalid footprint position');const known=ordinals.get(position)??this.ordinals.get(position),old=this.summaries.get(bar.id);executionCanonicalOrdinal(bar.ordinal,old?.aggregation?.ordinal??this.bars.get(bar.id)?.aggregationOrdinal);if(known!==undefined&&known!==bar.id||old&&(old.aggregation?.orderKey??old.aggregation?.ordinal)!==position)throw Error('Execution footprint identity/ordinal conflict');}
  }
  if(this.domain!==response.identity){const replacing=this.domain!==undefined;this.bars.clear();this.removed.clear();this.ordinals.clear();this.signatures.clear();this.pending.clear();this.summaries.clear();this.cvd.clear();this.summaryDirty=true;this.cells=0;this.utcDays=0;this.signatureBytes=0;this.trimmed=0;this.retentionLimited=false;if(replacing){this.generation=this.nextGeneration();this.inFlight=undefined;}this.snapshotPending=true;}
  this.domain=response.identity;this.coordinateFormat=response.version;
  this.cvd.reconcile(response,windows);
  if(range){const suspended=new Set(range.catalogue.suspendedFormingIds);for(const [id,b]of this.bars)if(!b.aggregationClosed&&suspended.has(b.aggregationId!)){this.remove(id);this.summaries.delete(id);this.cvd.remove(b.aggregationId!);this.summaryDirty=true;this.snapshotPending=true;}}

  if(live&&response.state==='ready'&&response.mode==='snapshot'){
   const incoming=new Set(response.candles.map(b=>response.aggregation.kind==='time'?b.openTimeMs/1000:b.id));
   for(const [id,b] of this.bars)if(!b.aggregationClosed&&executionInRange(range,b.aggregationFirstExecution!)&&b.time*1000>=response.coverage.from&&b.aggregationCloseMs!<=response.coverage.observedThrough&&executionCursor(b.aggregationLastExecution!)<=response.progress.cursor&&!incoming.has(id)){this.remove(id);this.summaries.delete(id);this.cvd.remove(b.aggregationId!);this.summaryDirty=true;this.snapshotPending=true;}
  }
  for(const input of response.candles){
   const id=response.aggregation.kind==='time'?input.openTimeMs/1000:input.id,signature=JSON.stringify(input);
   const old=this.bars.get(id);if(executionVersionOlder(input,old?.aggregationLastExecution,old?.aggregationClosed))continue;
   const previous=this.summaries.get(id);if(executionVersionOlder(input,previous?.aggregation?.lastExecution,previous?.ended))continue;
   const summary={...executionFootprintSummary(input,response,previous?.revision??0,this.now()),gapBefore:previous?.gapBefore??false};if(summary.aggregation&&response.aggregation.kind==='trend-reversal'){summary.aggregation.ordinal=executionCanonicalOrdinal(input.ordinal,previous?.aggregation?.ordinal);summary.aggregation.origin??=previous?.aggregation?.origin;}
   if(!previous||JSON.stringify(previous)!==JSON.stringify(summary)){summary.revision=revision();this.summaries.set(id,summary);this.summaryDirty=true;}
   if(this.signatures.get(id)===signature)continue;
   const bar=executionFootprint(input,response,revision());bar.gapBefore=old?.gapBefore??false;if(response.aggregation.kind==='trend-reversal'){bar.aggregationOrdinal=executionCanonicalOrdinal(input.ordinal,old?.aggregationOrdinal);bar.aggregationOrigin??=old?.aggregationOrigin;}this.remove(id);this.bars.set(id,bar);if(isEventFootprint(bar))this.ordinals.set(footprintPosition(bar),bar.aggregationId!);this.signatures.set(id,signature);this.signatureBytes+=signature.length;this.cells+=bar.cells.length;this.utcDays+=bar.aggregationUtcDays!.length;this.pending.add(id);
  }
  const ordered=this.snapshot();let index=0;
  if(response.version===5||response.aggregation.kind==='time'){
   const retained=(response.version===5?retainExecutionWindows:retainOrderedWindows)(ordered,b=>response.version===5?b.aggregationOrderKey!:b.time*1000,windows,EXECUTION_FOOTPRINT_LIMITS.bars,{limits:[EXECUTION_FOOTPRINT_LIMITS.cells,EXECUTION_FOOTPRINT_LIMITS.utcDays,EXECUTION_FOOTPRINT_LIMITS.signatureBytes],cost:b=>[b.cells.length,b.aggregationUtcDays?.length??0,this.signatures.get(footprintIdentity(b))?.length??0]});
   this.retentionLimited ||=retained.capacityLimited;const keep=new Set(retained.rows.map(footprintIdentity));for(const bar of ordered)if(!keep.has(footprintIdentity(bar))){this.evict(footprintIdentity(bar));this.trimmed++;}
  }else while(this.bars.size>EXECUTION_FOOTPRINT_LIMITS.bars||this.cells>EXECUTION_FOOTPRINT_LIMITS.cells||this.utcDays>EXECUTION_FOOTPRINT_LIMITS.utcDays||this.signatureBytes>EXECUTION_FOOTPRINT_LIMITS.signatureBytes){this.evict(footprintIdentity(ordered[index++]!));this.trimmed++;}
  if(this.summaries.size>512){const ordered=[...this.summaries.values()].sort((a,b)=>(a.aggregation?.orderKey??a.aggregation?.ordinal??a.time)-(b.aggregation?.orderKey??b.aggregation?.ordinal??b.time)),keep=new Set((response.version===5?retainExecutionWindows(ordered,s=>s.aggregation!.orderKey!,windows,512).rows:response.aggregation.kind==='time'?retainOrderedWindows(ordered,s=>s.time*1000,windows,512).rows:ordered.slice(-512)).map(s=>s.aggregation?.id??s.time));for(const id of this.summaries.keys())if(!keep.has(id))this.summaries.delete(id);this.summaryDirty=true;}
  if(range){const bars=executionRangeBoundaries(range.catalogue,[...this.bars.values()].map(b=>b.aggregationOrderKey!)),summaries=executionRangeBoundaries(range.catalogue,[...this.summaries.values()].map(s=>s.aggregation!.orderKey!));for(const [id,bar]of this.bars){const gapBefore=bars.has(bar.aggregationOrderKey!);if(bar.gapBefore!==gapBefore){this.bars.set(id,{...bar,gapBefore,revision:revision()});this.pending.add(id);}}for(const [id,summary]of this.summaries){const gapBefore=summaries.has(summary.aggregation!.orderKey!);if(summary.gapBefore!==gapBefore){this.summaries.set(id,{...summary,gapBefore,revision:revision()});this.summaryDirty=true;}}}
  for(const [id,bar]of this.bars){const value=this.cvd.value(bar.aggregationId!),base=value&&Number.isFinite(Number(value.base))?Number(value.base):undefined,quote=value&&Number.isFinite(Number(value.quote))?Number(value.quote):undefined;
   if(bar.aggregationCumulativeDelta!==base||bar.aggregationCumulativeQuoteDelta!==quote||bar.aggregationCvdAnchorMs!==(value?this.cvd.anchor:undefined)){this.bars.set(id,{...bar,revision:revision(),aggregationCumulativeDelta:base,aggregationCumulativeQuoteDelta:quote,aggregationCvdAnchorMs:value?this.cvd.anchor:undefined});this.pending.add(id);}
  }
  this.metadata={tickSize:Number(response.geometry.tickSize),rowSize:Number(response.geometry.rowPrice),collectionStartedAt:response.anchorFrom,
   firstTradeAt:this.snapshot()[0]?.aggregationUtcDays?.[0]?.firstTimeMs??null,lastTradeAt:response.coverage.observedThrough>=0?response.coverage.observedThrough:null,
   coverage:this.bars.size?(range?.catalogue.gaps.length?'gapped':response.version===5&&response.prefix.cvd!=='available'?'partial':'continuous'):'waiting',retentionStart:this.snapshot()[0]?.time??null,
   history:{ready:response.state==='ready',validated:true,views:1,capacityLimited:this.trimmed>0||(response.version===5?response.coverage.discardedOriginBars:response.coverage.discardedBars)>0}};
  if(response.mode==='snapshot'&&this.pending.size)this.snapshotPending=true;
 }
 status(status:Status){
  const next:FootprintStatus={tickSize:null,rowSize:null,collectionStartedAt:null,firstTradeAt:null,lastTradeAt:null,eventTime:null,outages:0,capacityDrops:0,unknownSideRecords:0,unknownSideVolume:0,lateRecords:0,retentionStart:null,coverage:'waiting',...this.metadata,...status};
  for(const [id,summary]of this.summaries)if(summary.previewEligible&&(status.state!=='live'||this.now()-status.lastUpdate>15000)){this.summaries.set(id,{...summary,revision:this.revision(),previewEligible:false});this.summaryDirty=true;}
  if(status.state==='failed'||status.state==='stale')next.coverage=this.bars.size?(this.metadata.coverage==='gapped'?'gapped':'partial'):'waiting';
  if(JSON.stringify(this.currentStatus)!==JSON.stringify(next))this.pendingStatus=next;
  this.currentStatus=next;this.flush();
 }
 subscribe(status:Status){if(this.bars.size)this.snapshotPending=true;this.summaryDirty=true;this.pendingStatus=undefined;this.currentStatus=undefined;this.status(status);}
 acknowledge(generation:number,batchId:number){if(generation!==this.generation||batchId!==this.inFlight)return;this.inFlight=undefined;this.flush();}
 suspend(){this.inFlight=undefined;this.removed.clear();this.pending.clear();this.snapshotPending=false;this.pendingStatus=undefined;}
 private flush(){
  const ids=this.ids();if(this.inFlight!==undefined||!ids.length||!this.currentStatus)return;
  if(!this.snapshotPending&&!this.pending.size&&!this.removed.size&&!this.pendingStatus&&!this.summaryDirty)return;
  const batchId=this.nextBatch(),generation=this.generation,status=this.pendingStatus??this.currentStatus;let event:Batch;
  if(this.snapshotPending||this.pending.size||this.removed.size){
   const all=this.snapshot(),bars=this.snapshotPending?all:all.filter(bar=>this.pending.has(footprintIdentity(bar))),first=all[0];
   event={type:this.snapshotPending?'footprint-snapshot':'footprint-patch',key:this.key,ids,generation,batchId,status,bars,...(!this.snapshotPending&&this.removed.size?{removedIds:[...this.removed]}:{}),retentionStart:first?.time??null,
    ...(first?.aggregationOrderKey!==undefined?{retentionOrderKey:first.aggregationOrderKey}:{}),...(first?.aggregationOrdinal!==undefined?{retentionOrdinal:first.aggregationOrdinal}:{}),...(this.domain?{aggregationDomain:this.domain,aggregationPosition:this.coordinateFormat===5?'execution' as const:'ordinal' as const}:{})};
  }else event={type:'footprint-status',key:this.key,ids,generation,batchId,status};
  if(this.summaryDirty){event.analysisSummaries=[...this.summaries.values()].sort((a,b)=>(a.aggregation?.orderKey??a.aggregation?.ordinal??a.time)-(b.aggregation?.orderKey??b.aggregation?.ordinal??b.time));this.summaryDirty=false;}
  this.snapshotPending=false;this.removed.clear();this.pending.clear();this.pendingStatus=undefined;this.inFlight=batchId;this.emit(event);
 }
 diagnostics(){return {bars:this.bars.size,cells:this.cells,utcDays:this.utcDays,summaries:this.summaries.size,cvd:this.cvd.diagnostics(),signatureBytes:this.signatureBytes,trimmedBars:this.trimmed,pendingRemovals:this.removed.size,pending:this.pending.size,inFlight:this.inFlight!==undefined};}
}
