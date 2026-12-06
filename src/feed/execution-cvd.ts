import {retainOrderedWindows,type OrderedRetentionWindow} from '../aggregation/execution-retention';
import type {CertifiedAggregationResponse} from '../aggregation/certified-wire';
import {Decimal} from 'decimal.js';
import type {ExecutionAggregationResponse} from '../aggregation/wire';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
type Value={base:string;quote:string};
type Slot=Value&{id:string;execution:string;closed:boolean;anchor:number;position:number;normalized?:Readonly<Value>;offset?:Value};
export const EXECUTION_CVD_LIMITS=Object.freeze({anchors:64,slots:512});
const cursor=(id:string)=>Number(id.slice(id.lastIndexOf(':')+1));
/** One explicit chart anchor. Distinct time-history prefixes are aligned only
 * through matching execution endpoints. Disconnected history stays unavailable;
 * no missing deltas are inferred from price, timestamps or native candles.
 */
export class ExecutionCvd {
 private offsets=new Map<number,Value>();private slots=new Map<string,Slot>();private start?:number;
 get anchor(){return this.start;}
 clear(){this.offsets.clear();this.slots.clear();this.start=undefined;}
 reconcile(response:ExecutionAggregationResponse|CertifiedAggregationResponse,windows:readonly OrderedRetentionWindow[]=[]){
  if(response.version===5&&response.prefix.cvd!=='available'){
   // Unknown prefix metadata belongs to these observations, not every retained
   // origin. Preserve known closed/unchanged endpoints; invalidate only a value
   // whose actual execution endpoint advanced without a proven canonical total.
   for(const bar of response.candles){const old=this.slots.get(bar.id);if(old&&cursor(bar.lastExecution)>cursor(old.execution))this.slots.delete(bar.id);}
   return;
  }
  const anchor=response.anchorFrom;let proposed=this.offsets.get(anchor);
  if(this.start===undefined)proposed={base:'0',quote:'0'};
  for(const bar of response.candles){
   if(typeof bar.cumulativeDelta!=='string'||typeof bar.cumulativeQuoteDelta!=='string')throw Error('Canonical CVD values unavailable');
   const key=response.version===5?Number(bar.firstExecution.slice(bar.firstExecution.lastIndexOf(':')+1)):response.aggregation.kind==='time'?bar.openTimeMs:bar.ordinal;if(typeof key!=='number'||!Number.isSafeInteger(key))throw Error('Invalid CVD observation position');
   const old=this.slots.get(bar.id),offset=old&&this.offsets.get(old.anchor);if(!old||!offset||old.execution!==bar.lastExecution)continue;
   const candidate={base:new Exact(old.base).add(offset.base).sub(bar.cumulativeDelta).toString(),quote:new Exact(old.quote).add(offset.quote).sub(bar.cumulativeQuoteDelta).toString()};
   if(proposed&&(candidate.base!==proposed.base||candidate.quote!==proposed.quote))throw Error('Conflicting execution CVD anchor bridge');proposed=candidate;
  }
  // Validate every overlap before changing any retained anchor or endpoint.
  if(this.start===undefined)this.start=anchor;
  if(proposed){const previous=this.offsets.get(anchor);if(previous&&previous.base===proposed.base&&previous.quote===proposed.quote)proposed=previous;this.offsets.delete(anchor);this.offsets.set(anchor,proposed);}
  for(const bar of response.candles){
   if(typeof bar.cumulativeDelta!=='string'||typeof bar.cumulativeQuoteDelta!=='string')throw Error('Canonical CVD values unavailable');
   const old=this.slots.get(bar.id);if(old&&(cursor(bar.lastExecution)<cursor(old.execution)||old.execution===bar.lastExecution&&old.closed&&!bar.closed))continue;
   if(old&&old.execution===bar.lastExecution&&old.closed===bar.closed&&old.anchor===anchor&&old.base===bar.cumulativeDelta&&old.quote===bar.cumulativeQuoteDelta)continue;
   const position=response.version===5?Number(bar.firstExecution.slice(bar.firstExecution.lastIndexOf(':')+1)):response.aggregation.kind==='time'?bar.openTimeMs:bar.ordinal;if(typeof position!=='number'||!Number.isSafeInteger(position))throw Error('Invalid CVD observation position');
   this.slots.set(bar.id,{id:bar.id,execution:bar.lastExecution,closed:bar.closed,anchor,position,base:bar.cumulativeDelta,quote:bar.cumulativeQuoteDelta});
  }
  while(this.offsets.size>EXECUTION_CVD_LIMITS.anchors){const key=[...this.offsets.keys()].find(key=>key!==this.start)!;this.offsets.delete(key);}
  if(this.slots.size>EXECUTION_CVD_LIMITS.slots){const ordered=[...this.slots.values()].sort((a,b)=>a.position-b.position),keep=new Set(retainOrderedWindows(ordered,slot=>slot.position,windows,EXECUTION_CVD_LIMITS.slots).rows.map(slot=>slot.id));for(const slot of ordered)if(!keep.has(slot.id))this.slots.delete(slot.id);}
 }
 value(id:string):Readonly<Value>|undefined {
  const slot=this.slots.get(id),offset=slot&&this.offsets.get(slot.anchor);if(!slot||!offset)return;
  if(slot.offset!==offset||!slot.normalized){slot.offset=offset;slot.normalized=Object.freeze({base:new Exact(slot.base).add(offset.base).toString(),quote:new Exact(slot.quote).add(offset.quote).toString()});}
  return slot.normalized;
 }
 remove(id:string){this.slots.delete(id);}
 diagnostics(){return {anchor:this.start??null,anchors:this.offsets.size,slots:this.slots.size,disconnected:[...this.slots.values()].filter(slot=>!this.offsets.has(slot.anchor)).length};}
}
