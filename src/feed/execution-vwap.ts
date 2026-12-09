import type {Series,Status} from './protocol';
import type {ExecutionAggregationResponse} from '../aggregation/wire';
import type {CertifiedAggregationResponse,CertifiedWireCandle} from '../aggregation/certified-wire';
import type {SessionVwapSnapshot,VwapEndpoint} from '../aggregation/session-vwap';
import {executionPosition} from '../aggregation/execution-key';
import {executionCursor,executionVersionOlder} from './execution-footprints';
export interface ExecutionVwapBar {id:string;ordinal?:number;orderKey?:number;origin?:{firstExecution:string;ordinal:number};openTimeMs:number;closeTimeMs:number;lastExecution:string;closed:boolean;anchorFrom:number;points:VwapEndpoint[];revision:number}
export type SessionVwapCommand={type:'session-vwap-subscribe';id:string;series:Series}|{type:'session-vwap-unsubscribe'|'session-vwap-retry';id:string}|{type:'session-vwap-viewport';id:string;from:number;to:number;beforeOrdinal?:number;beforeFirstExecution?:string}|{type:'session-vwap-ack';id:string;generation:number;batchId:number};
export interface SessionVwapBatch {type:'session-vwap-batch';ids:string[];generation:number;batchId:number;snapshot:boolean;domain:string;bars:ExecutionVwapBar[];state:SessionVwapSnapshot|null;status:Status}
/** Delivery/state adapter inside the existing execution owner. It never reads
 * raw trades, opens a connection or infers a daily prefix from visible bars. */
export class ExecutionVwap {
 private bars=new Map<string,ExecutionVwapBar>();private signatures=new Map<string,string>();private pending=new Set<string>();
 private domain='';private state:SessionVwapSnapshot|null=null;private cursor=-1;private stateDirty=true;private snapshotPending=true;
 private inFlight?:number;private inFlightIds=new Set<string>();private generation:number;private statusValue:Status={state:'loading',message:'Loading UTC candle segments',lastUpdate:0};
 private bytes=0;private parts=0;
 constructor(private ids:()=>string[],private emit:(event:SessionVwapBatch)=>void,private nextGeneration:()=>number,private nextBatch:()=>number){this.generation=nextGeneration();}
 get size(){return this.bars.size;}
 private ordered(){return [...this.bars.values()].sort((a,b)=>(a.orderKey??a.ordinal??a.openTimeMs)-(b.orderKey??b.ordinal??b.openTimeMs));}
 private remove(id:string){const old=this.bars.get(id);if(!old)return;this.parts-=old.points.length;this.bytes-=this.signatures.get(id)?.length??0;this.bars.delete(id);this.signatures.delete(id);this.pending.delete(id);}
 apply(response:ExecutionAggregationResponse|CertifiedAggregationResponse,revision:()=>number,live:boolean){
  if(!response.sessionVwap)throw Error('Authoritative UTC session profile missing');
  const reset=this.domain!==response.identity,v5=response.version===5;
  const position=(bar:{ordinal?:number;firstExecution:string})=>v5?executionPosition(bar.firstExecution):bar.ordinal;
  if(!reset&&response.aggregation.kind==='trend-reversal'){const ordinals=new Map([...this.bars.values()].map(bar=>[bar.orderKey??bar.ordinal,bar.id]));for(const bar of response.candles){const old=this.bars.get(bar.id),key=position(bar),id=ordinals.get(key);if(id!==undefined&&id!==bar.id||old&&(old.orderKey??old.ordinal)!==key)throw Error('VWAP candle identity conflict');}}
  if(reset){if(this.domain){this.generation=this.nextGeneration();this.inFlight=undefined;this.inFlightIds.clear();}this.bars.clear();this.signatures.clear();this.pending.clear();this.parts=0;this.bytes=0;this.cursor=-1;this.state=null;this.domain=response.identity;this.snapshotPending=true;}
  if(live&&response.state==='ready'&&response.mode==='snapshot'){const incoming=new Set(response.candles.map(bar=>bar.id));for(const [id,bar]of this.bars)if(!bar.closed&&bar.openTimeMs>=response.coverage.from&&bar.closeTimeMs<=response.coverage.observedThrough&&executionCursor(bar.lastExecution)<=response.progress.cursor&&!incoming.has(id)){this.remove(id);this.snapshotPending=true;}}
  for(const bar of response.candles){
   const old=this.bars.get(bar.id);if(executionVersionOlder(bar,old?.lastExecution,old?.closed))continue;if(!bar.sessionVwap)throw Error('VWAP candle endpoints missing');
   if(old&&old.lastExecution===bar.lastExecution){
    if((bar.sessionVwap.at(-1)?.supportToMs??0)<(old.points.at(-1)?.supportToMs??0))continue;
    if(old.anchorFrom!==response.anchorFrom){const oldPartial=old.points.filter(point=>point.session.partial).length,newPartial=bar.sessionVwap.filter(point=>point.session.partial).length;if(newPartial>oldPartial||newPartial===oldPartial&&response.anchorFrom>old.anchorFrom)continue;}
   }
   const signature=JSON.stringify([bar.lastExecution,bar.closed,response.anchorFrom,bar.sessionVwap]);if(this.signatures.get(bar.id)===signature)continue;
   const origin=v5&&response.origin.firstExecution!==null?{firstExecution:response.origin.firstExecution,ordinal:(bar as CertifiedWireCandle).originOrdinal}:undefined;
   this.remove(bar.id);this.bars.set(bar.id,{id:bar.id,...(v5?{orderKey:executionPosition(bar.firstExecution),...(origin?{origin}:{}),...(bar.ordinal===undefined?{}:{ordinal:bar.ordinal})}:response.aggregation.kind==='trend-reversal'?{ordinal:bar.ordinal}:{}),openTimeMs:bar.openTimeMs,closeTimeMs:bar.closeTimeMs,lastExecution:bar.lastExecution,closed:bar.closed,anchorFrom:response.anchorFrom,points:structuredClone(bar.sessionVwap),revision:revision()});this.signatures.set(bar.id,signature);this.bytes+=signature.length;this.parts+=bar.sessionVwap.length;this.pending.add(bar.id);
  }
  if(this.bars.size>512||this.parts>18000||this.bytes>8*1024**2){const ordered=this.ordered();let i=0;while(this.bars.size>512||this.parts>18000||this.bytes>8*1024**2)this.remove(ordered[i++]!.id);this.snapshotPending=true;}
  const profile=response.sessionVwap;
  if(response.progress.cursor>this.cursor||response.progress.cursor===this.cursor&&profile.asOfMs>=(this.state?.asOfMs??0)&&profile.anchorFrom<=(this.state?.anchorFrom??Infinity)){
   if(JSON.stringify(profile)!==JSON.stringify(this.state)){this.state=structuredClone(profile);this.stateDirty=true;}this.cursor=response.progress.cursor;
  }
 }
 status(status:Status){if(JSON.stringify(status)!==JSON.stringify(this.statusValue)){this.statusValue=status;this.stateDirty=true;}this.flush();}
 subscribe(status:Status){this.snapshotPending=true;this.stateDirty=true;this.status(status);}
 acknowledge(id:string,generation:number,batchId:number){if(!this.inFlightIds.has(id)||generation!==this.generation||batchId!==this.inFlight)return false;this.inFlight=undefined;this.inFlightIds.clear();this.flush();return true;}
 suspend(){this.inFlight=undefined;this.inFlightIds.clear();this.pending.clear();this.snapshotPending=false;}
 private flush(){const ids=this.ids();if(!ids.length||this.inFlight!==undefined||!this.snapshotPending&&!this.pending.size&&!this.stateDirty)return;const snapshot=this.snapshotPending,bars=this.ordered().filter(bar=>snapshot||this.pending.has(bar.id)),batchId=this.nextBatch();this.inFlight=batchId;this.inFlightIds=new Set(ids);
  this.emit({type:'session-vwap-batch',ids,generation:this.generation,batchId,snapshot,domain:this.domain,bars,state:this.state?structuredClone(this.state):null,status:{...this.statusValue}});this.snapshotPending=false;this.pending.clear();this.stateDirty=false;
 }
}
