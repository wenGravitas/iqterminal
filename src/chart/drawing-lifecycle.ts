import type {Drawing,DrawingChartHost,DrawingController,DrawingDocumentStore,DrawingsDocument,DrawingPatch} from 'openalgo-charts/draw';
import {migrateDrawings} from 'openalgo-charts/draw';
import {DrawingAnchorProjection,drawingAnchors,canonicalDrawingAnchors,DRAWING_ANCHOR_FIELD,DRAWING_ANCHOR_LIMITS,type DrawingAnchorContext} from '../aggregation/drawing-anchors';
import {CandleDomain} from '../aggregation/candle-domain';
import {timeBucket} from '../aggregation/spec';
import {timeAtOffset} from '../aggregation/time-domain';

const LEGACY_UTC='iqterminalUnprojectedUTC';
const FAILED_DOMAIN='iqterminalUnresolvedDrawingDomain';
type Notice=(message:string)=>void;
/** One adapter around the incumbent controller/store. Geometry, input, undo,
 * grouping and persistence ownership remain native. No market subscriptions. */
export class DrawingLifecycle {
 readonly store:DrawingDocumentStore;
 private projection:DrawingAnchorProjection;
 private releases:Array<()=>void>=[];
 private suspended=0;private loaded=false;private dead=false;
 private errors=new Map<string,string>();private spaces=new Map<string,Drawing['space']>();
 private nextAfter:number|null=null;private nextBefore:number|null=null;
 private notice='';private hadData=false;
 constructor(private controller:DrawingController,chart:Pick<DrawingChartHost,'on'>,store:DrawingDocumentStore,private context:()=>DrawingAnchorContext,private report:Notice=()=>{}){
  this.projection=new DrawingAnchorProjection(context());
  this.store={get:key=>store.get(key),remove:key=>store.remove(key),set:(key,document)=>store.set(key,this.canonicalDocument(document))};
  for(const event of ['draw:add','draw:update'])this.releases.push(chart.on(event,raw=>this.capture((raw as {drawing:Drawing}).drawing,(raw as {history?:boolean}).history===true)));
  this.releases.push(chart.on('draw:remove',raw=>{const id=(raw as {drawing:Drawing}).drawing.id;this.spaces.delete(id);this.errors.delete(id);this.publish();}));
  this.releases.push(chart.on('draw:clipboard-error',raw=>{const message=(raw as {message:string}).message;if(message!==this.notice){this.notice=message;this.report(message);}}));
  this.releases.push(chart.on('draw:restore',()=>{if(this.suspended)this.loaded=true;else this.refresh(true,true);}));
 }
 private failure(drawing:Drawing,error:unknown){this.errors.set(drawing.id,String(error instanceof Error?error.message:error));}
 private nativeLegacy(drawing:Drawing,projection=this.projection){return projection.aggregation.kind==='time'&&drawing.props?.[DRAWING_ANCHOR_FIELD]===undefined&&drawing.props?.[FAILED_DOMAIN]===undefined;}
 private canonical(drawing:Drawing):Drawing {
  if(drawing.props?.[FAILED_DOMAIN]!==undefined)throw Error('This drawing must remain in its original candle domain until its anchors can be saved.');
  if(this.nativeLegacy(drawing)||drawing.props?.[LEGACY_UTC]===true){const {[LEGACY_UTC]:_legacy,...rest}=drawing.props??{};return {...drawing,props:rest};}
  return this.projection.canonical(drawing);
 }
 canonicalDocument(document:DrawingsDocument=this.controller.toJSON()):DrawingsDocument {
  return {...document,drawings:document.drawings.map(drawing=>{
   if(drawing.props?.[FAILED_DOMAIN]!==undefined)throw Error('Drawing anchors cannot be serialized in this source domain.');
   const result=canonicalDrawingAnchors(drawing),{[LEGACY_UTC]:_legacy,...rest}=result.props??{};
   return result.props?.[LEGACY_UTC]===undefined?result:{...result,props:rest};
  })};
 }
 private capture(drawing:Drawing,history=false){
  if(this.dead||this.suspended)return;const previous=this.spaces.get(drawing.id);this.spaces.set(drawing.id,drawing.space);
  if(drawing.space==='viewport'){this.publish();return;}
  if(previous==='viewport'&&!history){const {[DRAWING_ANCHOR_FIELD]:_anchors,[FAILED_DOMAIN]:_failed,[LEGACY_UTC]:_legacy,...rest}=drawing.props??{};drawing.props=rest;}
  // The panel's existing enrichment bounds a newly committed freehand stroke.
  // Its nested update is captured after that native reduction, before history.
  if(drawing.tool==='brush'&&drawing.points.length>DRAWING_ANCHOR_LIMITS.points)return;
  try{
   this.projection=new DrawingAnchorProjection(this.context());
   if(this.nativeLegacy(drawing)||drawing.props?.[LEGACY_UTC]===true){this.errors.delete(drawing.id);return;}
   const captured=this.projection.captureGeometry(drawing);drawing.props=captured.props;this.errors.delete(drawing.id);
  }catch(error){
   if(this.projection.aggregation.kind==='trend-reversal'&&drawing.props?.[DRAWING_ANCHOR_FIELD]===undefined)drawing.props={...drawing.props,[FAILED_DOMAIN]:this.projection.context.key};
   this.failure(drawing,error);
  }
  this.controller.refreshDrawingCoordinates();this.publish();
 }
 private bounds(context:DrawingAnchorContext){const first=context.candles.first,last=context.candles.last;return first&&last?{from:first.t,to:last.aggregationCloseMs??last.t}:null;}
 private pending(drawing:Drawing,projection:DrawingAnchorProjection){
  const metadata=drawingAnchors(drawing);if(!metadata||metadata.projection.resolved||projection.aggregation.kind==='time')return;
  const range=this.bounds(projection.context);if(!range)return;
  for(const anchor of metadata.anchors){const time=anchor.kind==='time'?anchor.time*1000:anchor.positionTime!==undefined?anchor.positionTime*1000:anchor.openTimeMs;
   if(time>range.to&&(this.nextAfter===null||time<this.nextAfter))this.nextAfter=time;
   if(time<range.from&&(this.nextBefore===null||time>this.nextBefore))this.nextBefore=time;
  }
 }
 private project(drawing:Drawing,target:DrawingAnchorProjection):{points:Drawing['points'];props?:Drawing['props']} {
  if(drawing.space==='viewport')return {points:drawing.points,props:drawing.props};
  const failed=drawing.props?.[FAILED_DOMAIN];
  if(failed!==undefined){this.errors.set(drawing.id,'Drawing anchors could not be saved; retained in the original candle domain.');return {points:drawing.points,props:drawing.props};}
  if(this.nativeLegacy(drawing,target)){const {[LEGACY_UTC]:_legacy,...rest}=drawing.props??{};return {points:drawing.points,props:rest};}
  try{const mapped=target.project(drawing);this.pending({...drawing,...mapped},target);return mapped;}
  catch(error){this.failure(drawing,error);return {points:drawing.points,props:drawing.props?.[DRAWING_ANCHOR_FIELD]===undefined?{...drawing.props,[LEGACY_UTC]:true}:drawing.props};}
 }
 private remap(target:DrawingAnchorProjection,source?:DrawingAnchorProjection){
  this.projection=target;this.errors.clear();this.nextAfter=null;this.nextBefore=null;this.hadData=target.context.candles.size>0;
  this.controller.remapDrawingCoordinates(drawing=>{
   let input=drawing;
   if(source&&drawing.props?.[FAILED_DOMAIN]===undefined&&drawing.props?.[LEGACY_UTC]!==true){
    try{if(!this.nativeLegacy(drawing,source))input=source.captureGeometry(drawing);}
    catch(error){this.failure(drawing,error);return {points:drawing.points,props:drawing.props?.[DRAWING_ANCHOR_FIELD]===undefined?{...drawing.props,[LEGACY_UTC]:true}:drawing.props};}
   }
   return this.project(input,target);
  });
  this.spaces.clear();for(const drawing of this.controller.drawings())this.spaces.set(drawing.id,drawing.space);
 }
 /** Keep the outgoing projection installed while InstrumentDrawings performs
  * its synchronous save/load. Incoming records are canonical/legacy UTC. */
 transition(swap:()=>void){
  if(this.dead)return;
  this.controller.cancelDrag();const source=this.projection;this.loaded=false;this.suspended++;
  try{swap();this.remap(new DrawingAnchorProjection(this.context()),this.loaded?undefined:source);}
  finally{this.suspended--;this.publish();}
 }
 /** Full history pages can resolve old anchors. Incremental ticks only retry
  * when an unresolved clock point enters the newly observed source envelope. */
 refresh(force=false,loaded=false){
  if(this.dead||this.suspended)return;const context=this.context();
  const changed=(context.projectionKey??context.key)!==this.projection.projectionKey;
  if(!loaded&&!changed&&context.aggregation.kind==='time')return;
  if(!force&&!changed&&!(context.candles.size>0&&!this.hadData)){if(this.nextAfter===null&&this.nextBefore===null)return;const range=this.bounds(context);if(!range||!(this.nextAfter!==null&&range.to>=this.nextAfter||this.nextBefore!==null&&range.from<=this.nextBefore))return;}
  this.suspended++;try{this.remap(new DrawingAnchorProjection(context));}finally{this.suspended--;this.publish();}
 }
 resolved(drawing:Drawing){
  if(drawing.space==='viewport')return true;
  if(this.projection.aggregation.kind==='trend-reversal'&&!this.projection.context.candles.size)return false;
  const failed=drawing.props?.[FAILED_DOMAIN];if(failed!==undefined)return failed===this.projection.context.key;
  if(this.errors.has(drawing.id))return false;
  try{return this.projection.resolved(drawing);}catch{return false;}
 }
 restore(document:unknown){
  const target=new DrawingAnchorProjection(this.context()),source=migrateDrawings(document);
  // Validate before replacing the live native document or its history.
  const mapped={...source,drawings:source.drawings.map(drawing=>({...drawing,...(this.nativeLegacy(drawing,target)?{points:drawing.points,props:drawing.props}:target.project(drawing))}))};
  this.suspended++;try{this.projection=target;this.controller.fromJSON(mapped);this.errors.clear();}finally{this.suspended--;this.publish();}
 }
 settings(drawing:Drawing){
  const target=new DrawingAnchorProjection(this.context());
  if(drawing.space==='viewport')return {drawing,hints:{available:true,offsets:[],unknownTimes:[]}};
  try{
   const canonical=this.nativeLegacy(drawing,target)?drawing:target.canonical(drawing),metadata=drawingAnchors(canonical);
   let offsets:Array<number|null>=drawing.points.map(()=>null);
   if(target.aggregation.kind==='trend-reversal'&&target.context.candles.size){const current=target.captureGeometry(drawing,drawing.points.map((_,i)=>i)),anchors=drawingAnchors(current)!.anchors;offsets=anchors.map(anchor=>anchor.kind!=='time'?anchor.offset:null);}
   return {drawing:canonical,hints:{available:this.resolved(drawing),offsets,unknownTimes:metadata?.anchors.map(anchor=>anchor.kind!=='time'&&anchor.offset!==0&&anchor.positionTime===undefined)??drawing.points.map(()=>false)}};
  }catch{return {drawing,hints:{available:false,offsets:drawing.points.map(()=>null),unknownTimes:drawing.points.map(()=>true)}};}
 }
 /** Clock labels use observed opening times; future event positions have no
  * elapsed seconds. Geometry and candle counts retain logical coordinates. */
 clock(drawing:Readonly<Drawing>,index:number):number|null {
  const point=drawing.points[index];if(!point||!Number.isFinite(point.time))return null;
  const context=this.context();if(context.aggregation.kind==='time')return point.time;
  const exact=context.candles.at(point.time);if(exact)return exact.t/1000;
  const lower=Math.floor(point.time),before=context.candles.at(lower),after=context.candles.at(lower+1);
  if(before&&after)return (before.t+(after.t-before.t)*(point.time-lower))/1000;
  if(drawing.space==='viewport')return null;
  try{
   const metadata=drawingAnchors(drawing),anchor=metadata?.anchors[index];
   if(metadata?.projection.key!==(context.projectionKey??context.key)||metadata.projection.times[index]!==point.time||!anchor)return null;
   return anchor.kind==='time'?anchor.time:anchor.positionTime??(anchor.offset===0?anchor.openTimeMs/1000:null);
  }catch{return null;}
 }
 settingsPatch(drawing:Drawing,patch:DrawingPatch,changed:readonly string[],values:Record<string,unknown>):DrawingPatch {
  const { [DRAWING_ANCHOR_FIELD]:_anchors,...styleProps}=patch.props??{},result:DrawingPatch={...patch,...(patch.props?{props:{...drawing.props,...styleProps}}:{})};
  if(!patch.points||changed.includes('space')||drawing.space==='viewport')return result;
  if(patch.points.length!==drawing.points.length)throw Error('Drawing coordinate edit changed the anchor count.');
  const target=new DrawingAnchorProjection(this.context()),timeIndices=changed.flatMap(key=>{const match=/^point\.(\d+)\.time$/.exec(key);return match?[Number(match[1])]:[];}),offsetIndices=changed.flatMap(key=>{const match=/^point\.(\d+)\.offset$/.exec(key);return match?[Number(match[1])]:[];});
  let points=drawing.points.map((point,index)=>({...point,price:patch.points![index]!.price})),metadata=drawing.props;
  if(this.nativeLegacy(drawing,target)&&!offsetIndices.length){result.points=patch.points;return result;}
  if(timeIndices.length){
   const canonical=target.canonical(drawing),utc=new DrawingAnchorProjection({key:'utc',aggregation:{version:1,kind:'time',period:1,unit:'minute'},candles:new CandleDomain('time')}),asUtc={...canonical,...utc.project(canonical)};
   asUtc.points=asUtc.points.map((point,index)=>({...point,price:points[index]!.price,...(timeIndices.includes(index)?{time:patch.points![index]!.time}:{})}));
   const mapped=target.project(utc.captureGeometry(asUtc,timeIndices));if(!target.resolved({...drawing,...mapped}))throw Error('Load candle history for the selected UTC time before applying this edit.');points=mapped.points;metadata=mapped.props;
  }
  if(offsetIndices.length){
   if(target.aggregation.kind!=='trend-reversal')throw Error('Candle offsets require an event interval.');
   const base={...drawing,points,props:metadata},current=drawingAnchors(target.captureGeometry(base,points.map((_,index)=>index)))!;
   for(const index of offsetIndices){const anchor=current.anchors[index],value=Number(values[`point.${index}.offset`]);if(!anchor||anchor.kind==='time'||!Number.isFinite(value))throw Error('Enter a valid candle offset.');if(anchor.kind==='event-key'){const candle=target.context.candles.forIdentity(anchor.id),axis=target.context.logicalAxis;if(!candle||!axis)throw Error('Load the anchor candle before editing its offset.');points[index]={...points[index]!,time:axis.toCoordinate(axis.toLogical(target.context.candles.coordinate(candle))+value)};}else points[index]={...points[index]!,time:anchor.ordinal+1+value};}
   metadata=target.captureGeometry({...base,points},offsetIndices).props;
  }
  result.points=points;result.props={...drawing.props,...styleProps,...(metadata?.[DRAWING_ANCHOR_FIELD]===undefined?{}:{[DRAWING_ANCHOR_FIELD]:metadata[DRAWING_ANCHOR_FIELD]})};return result;
 }
 serializeClipboard(drawing:Readonly<Drawing>){const result=this.canonical(drawing);return {points:result.points,props:result.props};}
 projectClipboard(drawing:Readonly<Drawing>){
  const target=new DrawingAnchorProjection(this.context());if(this.nativeLegacy(drawing,target))return {points:drawing.points,props:drawing.props};const mapped=target.project(drawing);
  if(!target.resolved({...drawing,...mapped}))throw Error('Load compatible candle history before pasting this drawing.');
  return mapped;
 }
 offsetTime(time:number,bars:number){
  const context=this.context(),spec=context.aggregation;if(spec.kind==='trend-reversal')return context.logicalAxis?context.logicalAxis.toCoordinate(context.logicalAxis.toLogical(time)+bars):time+bars;
  const bucket=timeBucket(spec,Math.floor(time*1000)),ratio=(time*1000-bucket.from)/(bucket.to-bucket.from),from=timeAtOffset(spec,bucket.from,bars),to=timeAtOffset(spec,from,1);
  return (from+ratio*(to-from))/1000;
 }
 private publish(){
  if(this.dead||this.suspended)return;const drawings=this.controller.drawings();
  const invalid=drawings.filter(drawing=>this.errors.has(drawing.id)||drawing.props?.[FAILED_DOMAIN]!==undefined).length;
  const waiting=drawings.filter(drawing=>!this.resolved(drawing)).length;
  const message=invalid?`${invalid} drawing${invalid===1?'':'s'} unavailable · saved anchors preserved`:waiting?`${waiting} drawing${waiting===1?'':'s'} waiting for compatible candle history`:'';
  if(message!==this.notice){this.notice=message;this.report(message);}
 }
 diagnostics(){return {domain:this.projection.context.key,waiting:this.controller.drawings().filter(drawing=>!this.resolved(drawing)).length,invalid:this.errors.size,nextAfter:this.nextAfter,nextBefore:this.nextBefore};}
 dispose(){if(this.dead)return;this.dead=true;for(const release of this.releases)release();this.releases=[];this.errors.clear();this.spaces.clear();this.report('');}
}
