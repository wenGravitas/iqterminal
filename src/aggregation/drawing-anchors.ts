import type {Drawing, DrawingPoint} from 'openalgo-charts/draw';
import {aggregationKey, aggregationSpec, type AggregationSpec} from './spec';
import {CandleDomain} from './candle-domain';
import {EventDrawingGeometry,type ExecutionDrawingAnchor,type LogicalAxisTransform} from './event-drawing-geometry';

export const DRAWING_ANCHOR_FIELD = 'iqterminalCandleAnchors';
export const DRAWING_ANCHOR_LIMITS = Object.freeze({points:512, contexts:64, chunks:64, chunkLength:4096, bytes:256*1024, offset:1_000_000});
interface AnchorContext {key:string; aggregation:AggregationSpec}
interface TimeAnchor {kind:'time'; time:number}
interface EventAnchor {kind:'event'; context:number; id:string; execution?:string; openTimeMs:number; ordinal:number; offset:number; positionTime?:number}
interface KeyAnchor extends ExecutionDrawingAnchor {kind:'event-key';context:number;positionTime?:number}
type Anchor = TimeAnchor | EventAnchor | KeyAnchor;
export interface DrawingAnchorDocument {
 version:1|2;
 contexts:AnchorContext[];
 anchors:Anchor[];
 /** Null denotes canonical serialization, rather than a renderer domain. */
 projection:{key:string|null; times:number[]; resolved:boolean};
}
export interface DrawingAnchorContext {key:string;projectionKey?:string; aggregation:AggregationSpec; candles:CandleDomain;logicalAxis?:LogicalAxisTransform}
const object=(value:unknown):Record<string,unknown>=>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid drawing anchor object');
 return value as Record<string,unknown>;
};
function fields(value:Record<string,unknown>,allowed:readonly string[]){
 if(Object.keys(value).some(key=>!allowed.includes(key)))throw Error('Unsupported drawing anchor fields');
}
function text(value:unknown,max=4096):string {if(typeof value!=='string'||!value.length||value.length>max)throw Error('Invalid drawing anchor identity');return value;}
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const utc=(value:unknown):value is number=>finite(value)&&Math.abs(value)<=8.64e12;
function validate(value:unknown,count:number):DrawingAnchorDocument {
 const root=object(value);fields(root,['version','contexts','anchors','projection']);
 if(![1,2].includes(root.version as number)||!Array.isArray(root.contexts)||root.contexts.length>DRAWING_ANCHOR_LIMITS.contexts||!Array.isArray(root.anchors)||root.anchors.length!==count||count>DRAWING_ANCHOR_LIMITS.points)throw Error('Unsupported drawing anchor document');
 const keys=new Set<string>();
 const contexts=root.contexts.map(raw=>{const context=object(raw);fields(context,['key','aggregation']);const key=text(context.key),aggregation=aggregationSpec(context.aggregation);if(keys.has(key)||aggregation.kind!=='trend-reversal')throw Error('Invalid drawing anchor context');keys.add(key);return {key,aggregation};});
 const anchors:Anchor[]=root.anchors.map(raw=>{
  const anchor=object(raw);
  if(anchor.kind==='time'){fields(anchor,['kind','time']);if(!utc(anchor.time))throw Error('Invalid UTC drawing anchor');return {kind:'time',time:anchor.time};}
  if(anchor.kind==='event-key'){
   fields(anchor,['kind','context','id','execution','openTimeMs','offset','positionTime']);
   if(root.version!==2||!Number.isSafeInteger(anchor.context)||(anchor.context as number)<0||(anchor.context as number)>=contexts.length||!Number.isSafeInteger(anchor.openTimeMs)||(anchor.openTimeMs as number)<0||(anchor.openTimeMs as number)>8.64e15||!finite(anchor.offset)||Math.abs(anchor.offset)>DRAWING_ANCHOR_LIMITS.offset||anchor.positionTime!==undefined&&!utc(anchor.positionTime))throw Error('Invalid execution drawing anchor');
   return {kind:'event-key',context:anchor.context as number,id:text(anchor.id,2048),execution:text(anchor.execution,2048),openTimeMs:anchor.openTimeMs as number,offset:anchor.offset,...(anchor.positionTime===undefined?{}:{positionTime:anchor.positionTime})};
  }
  fields(anchor,['kind','context','id','execution','openTimeMs','ordinal','offset','positionTime']);
  if(anchor.kind!=='event'||!Number.isSafeInteger(anchor.context)||(anchor.context as number)<0||(anchor.context as number)>=contexts.length||!Number.isSafeInteger(anchor.openTimeMs)||(anchor.openTimeMs as number)<0||(anchor.openTimeMs as number)>8.64e15||!Number.isSafeInteger(anchor.ordinal)||(anchor.ordinal as number)<0||(anchor.ordinal as number)>=Number.MAX_SAFE_INTEGER||!finite(anchor.offset)||Math.abs(anchor.offset)>DRAWING_ANCHOR_LIMITS.offset)throw Error('Invalid event drawing anchor');
  if(anchor.positionTime!==undefined&&!utc(anchor.positionTime))throw Error('Invalid drawing position time');
  return {kind:'event',...(anchor.positionTime===undefined?{}:{positionTime:anchor.positionTime}),context:anchor.context as number,id:text(anchor.id,2048),...(anchor.execution===undefined?{}:{execution:text(anchor.execution,2048)}),openTimeMs:anchor.openTimeMs as number,ordinal:anchor.ordinal as number,offset:anchor.offset};
 });
 const projection=object(root.projection);fields(projection,['key','times','resolved']);
 if(!Array.isArray(projection.times)||projection.times.length!==count||!projection.times.every(finite)||typeof projection.resolved!=='boolean')throw Error('Invalid drawing anchor projection');
 return {version:root.version as 1|2,contexts,anchors,projection:{key:projection.key===null?null:text(projection.key),times:projection.times as number[],resolved:projection.resolved}};
}
/** Native clipboard sanitization accepts at most 64 strings of 4096 characters.
 * Chunking preserves a bounded brush without weakening the native sanitizer. */
export function drawingAnchors(drawing:Pick<Drawing,'points'|'props'>):DrawingAnchorDocument|null {
 const chunks=drawing.props?.[DRAWING_ANCHOR_FIELD];if(chunks===undefined)return null;
 if(!Array.isArray(chunks)||!chunks.length||chunks.length>DRAWING_ANCHOR_LIMITS.chunks||chunks.some(chunk=>typeof chunk!=='string'||chunk.length>DRAWING_ANCHOR_LIMITS.chunkLength))throw Error('Invalid encoded drawing anchors');
 const json=chunks.join('');if(new TextEncoder().encode(json).byteLength>DRAWING_ANCHOR_LIMITS.bytes)throw Error('Drawing anchor capacity exceeded');
 return validate(JSON.parse(json),drawing.points.length);
}
function props(drawing:Drawing,document:DrawingAnchorDocument):Record<string,unknown> {
 const json=JSON.stringify(validate(document,drawing.points.length));
 if(new TextEncoder().encode(json).byteLength>DRAWING_ANCHOR_LIMITS.bytes||json.length>DRAWING_ANCHOR_LIMITS.chunks*DRAWING_ANCHOR_LIMITS.chunkLength)throw Error('Drawing anchor capacity exceeded');
 const chunks:string[]=[];for(let at=0;at<json.length;at+=DRAWING_ANCHOR_LIMITS.chunkLength)chunks.push(json.slice(at,at+DRAWING_ANCHOR_LIMITS.chunkLength));
 return {...drawing.props,[DRAWING_ANCHOR_FIELD]:chunks};
}
const anchorTime=(anchor:Anchor)=>anchor.kind==='time'?anchor.time:anchor.positionTime??anchor.openTimeMs/1000;
function legacy(drawing:Drawing):DrawingAnchorDocument {
 if(drawing.points.length>DRAWING_ANCHOR_LIMITS.points)throw Error('Drawing anchor capacity exceeded');
 return {version:1,contexts:[],anchors:drawing.points.map(point=>({kind:'time',time:point.time})),projection:{key:null,times:drawing.points.map(point=>point.time),resolved:true}};
}
/** Serialize already captured references without consulting the active chart.
 * InstrumentDrawings may retry held writes for an off-screen instrument. */
export function canonicalDrawingAnchors(drawing:Drawing):Drawing {
 if(drawing.space==='viewport')return drawing;
 const document=drawingAnchors(drawing);if(!document)return drawing;
 document.projection={key:null,times:document.anchors.map(anchorTime),resolved:true};
 return {...drawing,points:drawing.points.map((point,index)=>({...point,time:document.projection.times[index]!})),props:props(drawing,document)};
}
function compact(document:DrawingAnchorDocument){
 const used=new Map<number,number>();for(const anchor of document.anchors)if(anchor.kind!=='time'&&!used.has(anchor.context))used.set(anchor.context,used.size);
 const contexts=[...used.keys()].map(index=>document.contexts[index]!);for(const anchor of document.anchors)if(anchor.kind!=='time')anchor.context=used.get(anchor.context)!;document.contexts=contexts;
}
/** An immutable view per capture/remapping transaction. It owns no subscriptions,
 * chart resources, storage or market data. Exact source references survive edits
 * to style, reordering and projections into other aggregation domains. */
export class DrawingAnchorProjection {
 private rows:ReturnType<CandleDomain['snapshot']>;
 private executions=new Map<string,ReturnType<CandleDomain['snapshot']>[number]>();
 private geometry?:EventDrawingGeometry;
 private eligibility=new WeakMap<object,{count:number;resolved:boolean}>();
 readonly aggregation:AggregationSpec;
 get projectionKey(){return this.context.projectionKey??this.context.key;}
 constructor(readonly context:DrawingAnchorContext){
  this.aggregation=aggregationSpec(context.aggregation);text(context.key);
  if((this.aggregation.kind==='trend-reversal')!==(context.candles.kind==='event'))throw Error('Drawing candle domain mismatch');
  if(context.candles.eventPosition==='execution'){if(!context.logicalAxis)throw Error('Execution drawing transforms required');this.geometry=new EventDrawingGeometry(context.candles,context.logicalAxis);}
  this.rows=context.candles.snapshot();for(const candle of this.rows)if(candle.aggregationFirstExecution)this.executions.set(candle.aggregationFirstExecution,candle);
 }
 /** A drawing may lie between known candle centers. Interpolation maps its
  * geometry only; it creates no candle, execution or timestamp observation. */
 private positionTime(coordinate:number):number|undefined {
  const logical=this.geometry?this.context.logicalAxis!.toLogical(coordinate):coordinate;
  const at=(index:number)=>this.geometry?this.context.logicalAxis!.toCoordinate(index):index;
  const before=this.context.candles.at(at(Math.floor(logical))),after=this.context.candles.at(at(Math.ceil(logical)));
  if(!before||!after)return;
  return (before.t+(after.t-before.t)*(logical-Math.floor(logical)))/1000;
 }
 private timeCoordinate(time:number):number|null {
  const exact=this.context.candles.atTime(time*1000,'last');if(exact!==null)return exact;
  let lo=0,hi=this.rows.length;while(lo<hi){const mid=(lo+hi)>>>1;if(this.rows[mid]!.t<=time*1000)lo=mid+1;else hi=mid;}
  const before=this.rows[lo-1],after=this.rows[lo];if(!before||!after||after.t<=before.t)return null;
  const a=this.context.candles.coordinate(before),b=this.context.candles.coordinate(after);
  return a+(b-a)*(time*1000-before.t)/(after.t-before.t);
 }
 private capture(time:number,document:DrawingAnchorDocument):Anchor {
  if(!finite(time))throw Error('Invalid drawing coordinate');
  if(this.aggregation.kind==='time'){if(!utc(time))throw Error('Invalid UTC drawing anchor');return {kind:'time',time};}
  if(!this.rows.length)throw Error('Wait for observed candles before drawing');
  let lo=0,hi=this.rows.length;while(lo<hi){const mid=(lo+hi)>>>1;if(this.context.candles.coordinate(this.rows[mid]!)<=time)lo=mid+1;else hi=mid;}
  const candle=this.rows[Math.max(0,lo-1)]!,offset=time-this.context.candles.coordinate(candle);
  if(!this.geometry&&Math.abs(offset)>DRAWING_ANCHOR_LIMITS.offset)throw Error('Drawing offset exceeds the supported candle range');
  let index=document.contexts.findIndex(context=>context.key===this.context.key);
  if(index<0){index=document.contexts.length;document.contexts.push({key:this.context.key,aggregation:this.aggregation});}
  else if(aggregationKey(document.contexts[index]!.aggregation)!==aggregationKey(this.aggregation))throw Error('Conflicting drawing anchor context');
  if(this.geometry){document.version=2;const anchor=this.geometry.capture(time),positionTime=anchor.offset===0?undefined:this.positionTime(time);return {kind:'event-key',context:index,...anchor,...(positionTime===undefined?{}:{positionTime})};}
  const positionTime=offset===0?undefined:this.positionTime(time);
  return {kind:'event',...(positionTime===undefined?{}:{positionTime}),context:index,id:candle.aggregationId!,...(candle.aggregationFirstExecution?{execution:candle.aggregationFirstExecution}:{}),openTimeMs:candle.t,ordinal:candle.aggregationOrdinal!,offset};
 }
 /** Call for newly authored/live geometry, before the native history after-state
  * is captured. An unannotated loaded document must instead use project(). */
 captureGeometry(drawing:Drawing,forceIndices:readonly number[]=[]):Drawing {
  if(drawing.space==='viewport')return drawing;
  const force=new Set(forceIndices);
  const before=drawingAnchors(drawing),document=before??{version:1 as const,contexts:[],anchors:[],projection:{key:this.projectionKey,times:[],resolved:true}};
  document.anchors=drawing.points.map((point,index)=>{
   if(before&&!force.has(index)&&before.projection.times[index]===point.time)return before.anchors[index]!;
   if(before&&before.projection.key!==this.projectionKey)throw Error('Drawing coordinates are not in the active domain');
   return this.capture(point.time,document);
  });
  compact(document);document.projection={key:this.projectionKey,times:drawing.points.map(point=>point.time),resolved:document.anchors.every((anchor,index)=>this.resolve(anchor,document)===drawing.points[index]!.time)};
  return {...drawing,props:props(drawing,document)};
 }
 private resolve(anchor:Anchor,document:DrawingAnchorDocument):number|null {
  if(this.aggregation.kind==='time')return anchor.kind==='time'?anchor.time:anchor.positionTime??(anchor.offset===0?anchor.openTimeMs/1000:null);
  if(anchor.kind==='time')return this.timeCoordinate(anchor.time);
  const source=document.contexts[anchor.context]!;
  if(anchor.kind==='event-key'){
   if(!this.geometry||source.key!==this.context.key||aggregationKey(source.aggregation)!==aggregationKey(this.aggregation))return null;
   return this.geometry.resolve(anchor);
  }
  if(this.geometry){
   if(source.key!==this.context.key||aggregationKey(source.aggregation)!==aggregationKey(this.aggregation)||!anchor.execution)return null;
   return this.geometry.resolveLegacy({...anchor,execution:anchor.execution},anchor.ordinal);
  }
  if(source.key===this.context.key){
   if(aggregationKey(source.aggregation)!==aggregationKey(this.aggregation))return null;
   const candle=this.context.candles.forIdentity(anchor.id);
   if(candle&&(candle.t!==anchor.openTimeMs||candle.aggregationOrdinal!==anchor.ordinal))return null;
   // Ordinals remain meaningful outside the retained slice of this exact domain.
   const coordinate=anchor.ordinal+1+anchor.offset,positionTime=this.positionTime(coordinate);
   if(anchor.offset!==0&&anchor.positionTime===undefined&&positionTime!==undefined)anchor.positionTime=positionTime;
   return coordinate;
  }
  if(aggregationKey(source.aggregation)===aggregationKey(this.aggregation)){
   const candle=anchor.execution?this.executions.get(anchor.execution):undefined;
   return candle&&candle.t===anchor.openTimeMs?this.context.candles.coordinate(candle)+anchor.offset:null;
  }
  // A different aggregation only has a time-only interpretation for an observed
  // source anchor. Future/fractional offsets do not invent a wall-clock duration.
  return anchor.positionTime!==undefined?this.timeCoordinate(anchor.positionTime):anchor.offset===0?this.timeCoordinate(anchor.openTimeMs/1000):null;
 }
 /** Project a loaded/canonical document. Missing metadata is legacy UTC time,
  * independent of the chart type selected while that document is read. */
 project(drawing:Drawing):{points:DrawingPoint[];props?:Record<string,unknown>} {
  if(drawing.space==='viewport')return {points:drawing.points,props:drawing.props};
  const document=drawingAnchors(drawing)??legacy(drawing),times=document.anchors.map(anchor=>this.resolve(anchor,document));
  document.projection={key:this.projectionKey,times:times.map((time,index)=>time??anchorTime(document.anchors[index]!)),resolved:times.every(time=>time!==null)};
  return {points:drawing.points.map((point,index)=>({...point,time:document.projection.times[index]!})),props:props(drawing,document)};
 }
 canonical(drawing:Drawing):Drawing {
  if(drawing.space==='viewport')return drawing;
  return canonicalDrawingAnchors(this.captureGeometry(drawing));
 }
 resolved(drawing:Drawing):boolean {
  if(drawing.space==='viewport')return true;
  const chunks=drawing.props?.[DRAWING_ANCHOR_FIELD],cached=Array.isArray(chunks)?this.eligibility.get(chunks):undefined;
  if(cached?.count===drawing.points.length)return cached.resolved;
  const document=drawingAnchors(drawing),resolved=document?document.projection.key===this.projectionKey&&document.projection.resolved:this.aggregation.kind==='time';
  // Host-owned chunks are replaced on every metadata edit, including replay.
  // Do not decode a bounded brush again for each paint/hit-test frame.
  if(Array.isArray(chunks))this.eligibility.set(chunks,{count:drawing.points.length,resolved});return resolved;
 }
}
