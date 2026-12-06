import {DrawingAnchorProjection} from '../src/aggregation/drawing-anchors';
import {CandleDomain} from '../src/aggregation/candle-domain';
import {describe,expect,it} from 'vitest';
import {DrawingController,registerBuiltinDrawingTools,type DrawingChartHost,type Drawing} from 'openalgo-charts/draw';
registerBuiltinDrawingTools();
function fixture(){
 const handlers=new Map<string,Set<(event:any)=>void>>(),events:Array<{name:string;value:any}>=[];let state:unknown;
 const host={on(name:string,handler:(event:any)=>void){const group=handlers.get(name)??new Set();group.add(handler);handlers.set(name,group);return()=>group.delete(handler);},emit(name:string,value:any){events.push({name,value});for(const handler of handlers.get(name)??[])handler(value);},addPrimitive(){},removePrimitive(){},dataLayer:{length:2,indexToTime:(i:number)=>i*60,timeToIndexFloat:(t:number)=>t/60},getVisibleLogicalRange:()=>({from:0,to:1}),drawingState:()=>state,setDrawingState:(value:unknown)=>{state=value;},getDataContext:()=>({interval:'1m'}),primaryPaneIndex:()=>0};
 const draw=new DrawingController(host as unknown as DrawingChartHost,{clipboard:null,inputAnchors:false});return {draw,events,host,published:()=>state};
}
const add=(draw:DrawingController,id='line',time=10)=>draw.add({id,paneIndex:0,tool:'trend-line',points:[{time,price:100},{time:time+1,price:110}],style:{color:'#112233'},props:{label:'retained'}});
const shift=(drawing:Readonly<Drawing>)=>({points:drawing.points.map(point=>({...point,time:point.time+1000})),props:{...drawing.props,domain:'projected'}});
const times=(draw:DrawingController,id='line')=>draw.get(id)!.points.map(point=>point.time);

describe('native drawing coordinate remapping',()=>{
 it('maps live, undo and redo geometry separately without inserting a step or losing earlier moves',()=>{
  const {draw,events}=fixture();add(draw);draw.update('line',{points:[{time:20,price:100},{time:21,price:110}]});draw.update('line',{points:[{time:30,price:100},{time:31,price:110}]});draw.update('line',{style:{color:'#abcdef'}});draw.undo();
  const before=(draw as any)._history,ids=[...before._undo,...before._redo].map((s:any)=>s.step);draw.select('line');events.length=0;draw.remapDrawingCoordinates(shift);
  expect(times(draw)).toEqual([1030,1031]);expect(draw.selection()).toEqual(['line']);expect([...before._undo,...before._redo].map((s:any)=>s.step)).toEqual(ids);expect(events.filter(e=>e.name==='drawing:change')).toEqual([{name:'drawing:change',value:{ids:['line'],kind:'update',remapped:true}}]);
  expect(draw.redo()).toBe(true);expect(draw.get('line')!.style.color).toBe('#abcdef');expect(times(draw)).toEqual([1030,1031]);draw.undo();draw.undo();expect(times(draw)).toEqual([1020,1021]);draw.undo();expect(times(draw)).toEqual([1010,1011]);draw.redo();expect(times(draw)).toEqual([1020,1021]);expect(draw.get('line')!.props).toMatchObject({label:'retained',domain:'projected'});
 });
 it('keeps deleted drawings in history, brush pressures, viewport geometry, groups and policies intact',()=>{
  const {draw}=fixture();add(draw);const brush=draw.add({id:'brush',paneIndex:0,tool:'brush',points:[{time:40,price:90,pressure:.2},{time:41,price:91,pressure:.8}],style:{},policy:{editable:false}});const pin=draw.add({id:'pin',paneIndex:0,tool:'rectangle',space:'viewport',points:[],viewportPoints:[{x:.1,y:.2},{x:.3,y:.4}],style:{}});draw.createGroup('group',['line','brush']);draw.remove('line');const groups=draw.groups();
  draw.remapDrawingCoordinates(shift);expect(draw.get('line')).toBeUndefined();expect(draw.groups()).toEqual(groups);expect(draw.get(brush.id)!.points).toEqual([{time:1040,price:90,pressure:.2},{time:1041,price:91,pressure:.8}]);expect(draw.get(brush.id)!.policy).toEqual({editable:false});expect(draw.get(pin.id)).toEqual(pin);
  draw.undo();expect(times(draw)).toEqual([1010,1011]);draw.redo();expect(draw.get('line')).toBeUndefined();
 });
 it('stages every history snapshot before commit and rejects invalid historical geometry atomically',()=>{
  const {draw,events}=fixture();add(draw);draw.update('line',{points:[{time:20,price:100},{time:21,price:110}]});const history=(draw as any)._history,document=draw.toJSON(),snapshots=JSON.stringify({undo:history._undo,redo:history._redo});events.length=0;
  expect(()=>draw.remapDrawingCoordinates(d=>({points:d.points.map(p=>({...p,time:p.time===10?NaN:p.time+1000}))}))).toThrow('preserve price and pressure');expect(draw.toJSON()).toEqual(document);expect(JSON.stringify({undo:history._undo,redo:history._redo})).toBe(snapshots);expect(events.filter(e=>e.name==='drawing:change')).toEqual([]);
  expect(()=>draw.remapDrawingCoordinates(d=>({points:d.points.map(p=>({...p,price:p.price+1}))}))).toThrow();expect(draw.toJSON()).toEqual(document);
  expect(()=>draw.remapDrawingCoordinates(()=>({points:[]}))).toThrow('preserve anchors');expect(draw.toJSON()).toEqual(document);
 });
 it('preserves distinct history steps when mapped destination positions coincide and bypasses editing constraints',()=>{
  const {draw}=fixture();add(draw);draw.update('line',{points:[{time:20,price:100},{time:21,price:110}]});const count=(draw as any)._history._undo.length;
  draw.remapDrawingCoordinates(d=>({points:d.points.map(p=>({...p,time:1}))}));expect((draw as any)._history._undo).toHaveLength(count);expect(draw.undo()).toBe(true);expect(times(draw)).toEqual([1,1]);
  draw.add({id:'range',paneIndex:0,tool:'price-range',points:[{time:10,price:90},{time:10,price:110}],style:{}});draw.remapDrawingCoordinates(d=>({points:d.points.map((p,i)=>({...p,time:100+i}))}));expect(times(draw,'range')).toEqual([100,101]);
 });
 it('materializes queued native host patches before projecting historical documents',()=>{
  const {draw}=fixture();add(draw);draw.update('line',{points:[{time:20,price:100},{time:21,price:110}]});draw.update('line',{policy:{editable:false}},{force:true});draw.update('line',{props:{queued:'kept'},points:[{time:25,price:100},{time:26,price:110}]},{force:true});const history=(draw as any)._history;
  expect(history._hostPatches.size).toBeGreaterThan(0);draw.remapDrawingCoordinates(shift);expect(history._hostPatches.size).toBe(0);expect(times(draw)).toEqual([1025,1026]);const documents=history._undo.flatMap((step:any)=>[JSON.parse(step.before),JSON.parse(step.after)]);expect(documents.flatMap((d:any)=>d.drawings).every((d:any)=>d.props.queued==='kept'&&d.points[0].time===1025)).toBe(true);
 });
 it('keeps cancelled drawing state published when a mapper mutates its input then rejects',()=>{
  const {draw,published}=fixture();add(draw);const before=draw.toJSON(),controller=draw as any;
  draw.setLinkedPreview('line',{...draw.get('line')!,points:[{time:999,price:100},{time:1000,price:110}]});
  controller._gestures._ring(0,{x:10,y:20},5);expect(controller._gestures._ringPane).toBe(0);
  // Use the real native drag cancellation path with a retained source snapshot.
  const source=draw.get('line')!,start={id:'line',paneIndex:0,points:source.points.map(p=>({...p}))};
  controller._drag._dragStart={items:[start],undo:[...controller._history._undo],redo:[],from:{time:10,price:100},copy:undefined};source.points=[{time:777,price:100},{time:778,price:110}];controller._sync();
  expect(()=>draw.remapDrawingCoordinates(d=>{d.points[0]!.time=456;(d.props as any).label='mutated';throw Error('Rejected');})).toThrow('Rejected');
  expect(draw.toJSON()).toEqual(before);expect(published()).toEqual(before);expect(controller._linkedPreviews.size).toBe(0);expect(controller._gestures._ringPane).toBeNull();const painted=controller._layerSet._allLayers().flatMap((layer:any)=>layer._drawings??[]).filter((d:any)=>d.id==='line');expect(painted.length).toBeGreaterThan(0);expect(painted.every((d:any)=>d.points[0].time===10)).toBe(true);
 });
 it('maps pending and untracked baselines, preserving external callback identities and step IDs',()=>{
  const {draw}=fixture();add(draw);const history=(draw as any)._history,step=history._undo[0],external={undo:()=>true,redo:()=>true};step.external=external;history._pendingHistory=step;history._hostEdit=step.after;
  draw.remapDrawingCoordinates(shift);expect(history._pendingHistory).toBe(step);expect(step.external).toBe(external);expect(JSON.parse(history._hostEdit).drawings[0].points[0].time).toBe(1010);expect(JSON.parse(step.after).drawings[0].points[0].time).toBe(1010);
 });

 it('round-trips actual clock anchors and every authored move across event and native coordinate domains',()=>{
  const {draw,host}=fixture(),at=Date.UTC(2026,11,6,9),domain=new CandleDomain('event');domain.setSnapshot([0,1,2].map(i=>({t:at+(i===2?1000:0),o:100,h:110,l:90,c:105,v:1,closed:true,revision:1,aggregationId:`bar:${i}`,aggregationOrdinal:i,aggregationCloseMs:at+(i===2?1000:0)})));
  const event=new DrawingAnchorProjection({key:'event-domain',aggregation:{version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'},candles:domain}),utc=new DrawingAnchorProjection({key:'utc',aggregation:{version:1,kind:'time',period:1,unit:'minute'},candles:new CandleDomain('time')});let active=event;
  const capture=({drawing}:any)=>{drawing.props=active.captureGeometry(drawing).props;};host.on('draw:add',capture);host.on('draw:update',capture);
  add(draw,'line',1);draw.update('line',{points:[{time:2,price:100},{time:3,price:110}]});draw.update('line',{points:[{time:1.25,price:100},{time:2.5,price:110}]});draw.update('line',{style:{color:'#abcdef'}});
  const remap=(target:DrawingAnchorProjection)=>{const source=active;active=target;draw.remapDrawingCoordinates(d=>target.project(source.captureGeometry(d)));};remap(utc);expect(utc.resolved(draw.get('line')!)).toBe(true);expect(times(draw)).toEqual([at/1000,(at+500)/1000]);draw.undo();draw.undo();expect(times(draw)).toEqual([at/1000,(at+1000)/1000]);
  remap(event);expect(times(draw)).toEqual([2,3]);draw.undo();expect(times(draw)).toEqual([1,2]);draw.redo();draw.redo();expect(times(draw)).toEqual([1.25,2.5]);
  const saved=event.canonical(draw.get('line')!);expect(saved.points.map(p=>p.time)).toEqual([at/1000,(at+500)/1000]);draw.remove('line');remap(utc);draw.undo();expect(utc.resolved(draw.get('line')!)).toBe(true);remap(event);expect(times(draw)).toEqual([1.25,2.5]);
 });

});
