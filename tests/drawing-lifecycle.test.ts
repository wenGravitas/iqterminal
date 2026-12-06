import {drawingSettingsAdapter} from '../src/settings/drawing-adapter';
import {expect,it} from 'vitest';
import {DrawingController,InstrumentDrawings,registerBuiltinDrawingTools,type Drawing,type DrawingChartHost,type ClipboardPort} from 'openalgo-charts/draw';
import {DrawingLifecycle} from '../src/chart/drawing-lifecycle';
import {CandleDomain} from '../src/aggregation/candle-domain';
import {drawingAnchors,DRAWING_ANCHOR_FIELD,type DrawingAnchorContext} from '../src/aggregation/drawing-anchors';
registerBuiltinDrawingTools();
const NOW=Date.UTC(2026,11,6,10),spec={version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'} as const;
function event(key='epoch-a',n=3):DrawingAnchorContext {const domain=new CandleDomain('event');domain.setSnapshot(Array.from({length:n},(_,i)=>({t:NOW+(i<2?0:i*1000),o:100,h:110,l:90,c:105,v:1,revision:1,closed:true,aggregationId:`${key}:${i}`,aggregationOrdinal:i,aggregationCloseMs:NOW+(i<2?0:i*1000),aggregationFirstExecution:`source:agg:${i+1}`})));return {key,aggregation:spec,candles:domain};}
function utc():DrawingAnchorContext{return {key:'utc',aggregation:{version:1,kind:'time',period:1,unit:'minute'},candles:new CandleDomain('time')};}
function fixture(context=utc(),clipboard:ClipboardPort|null=null,fallback=true){
 const handlers=new Map<string,Set<(value:any)=>void>>(),bytes=new Map<string,string>(),notices:string[]=[],failures:unknown[]=[];let current=context,state:unknown,data={exchange:'market',symbol:'BTC',interval:'1m'},failWrite=false;
 const host={on(name:string,handler:(value:any)=>void){const set=handlers.get(name)??new Set();set.add(handler);handlers.set(name,set);return()=>set.delete(handler);},emit(name:string,value:any){for(const handler of handlers.get(name)??[])handler(value);},addPrimitive(){},removePrimitive(){},dataLayer:{length:2,baseIndex:1,indexToTime:(index:number)=>index+1,timeToIndexFloat:(time:number)=>time-1},getVisibleLogicalRange:()=>({from:0,to:1}),drawingState:()=>state,setDrawingState:(value:unknown)=>{state=value;},getDataContext:()=>data,primaryPaneIndex:()=>0};
 let lifecycle:DrawingLifecycle;
 const draw=new DrawingController(host as unknown as DrawingChartHost,{inputAnchors:false,clipboard,clipboardFallbackToMemory:fallback,coordinateClipboard:{serialize:d=>lifecycle.serializeClipboard(d),project:d=>lifecycle.projectClipboard(d),offsetTime:(time,bars)=>lifecycle.offsetTime(time,bars)}});
 lifecycle=new DrawingLifecycle(draw,host,{get:key=>bytes.has(key)?JSON.parse(bytes.get(key)!):null,set:(key,document)=>{if(failWrite)throw Error('Write refused');bytes.set(key,JSON.stringify(document));},remove:key=>{bytes.delete(key);}},()=>current,message=>notices.push(message));
 const scoped=new InstrumentDrawings(host as any,draw,{store:lifecycle.store,key:instrument=>instrument.symbol??null,onError:error=>failures.push(error)});
 return {draw,lifecycle,scoped,bytes,notices,failures,host,ctx:()=>current,published:()=>state,fail:(value:boolean)=>{failWrite=value;},switch:(next:DrawingAnchorContext,symbol='BTC')=>lifecycle.transition(()=>{current=next;data={exchange:'market',symbol,interval:next.aggregation.kind==='time'?'1m':'TR 50–29'};host.emit('data:context',data);}),dispose:()=>{scoped.destroy();lifecycle.dispose();draw.destroy();},listeners:()=>[...handlers.values()].reduce((n,set)=>n+set.size,0)};
}
function add(draw:DrawingController,id='line',times=[1,2]){return draw.add({id,tool:'trend-line',paneIndex:0,points:times.map((time,index)=>({time,price:100+index*10})),style:{color:'#112233'},props:{label:'retained'}});}
const times=(draw:DrawingController,id='line')=>draw.get(id)!.points.map(point=>point.time);

it('saves canonical event documents and preserves same-time identity and every move across actual native context switches',()=>{
 const f=fixture();f.switch(event());add(f.draw);f.draw.update('line',{points:[{time:2,price:100},{time:3,price:110}]});f.draw.update('line',{points:[{time:1.25,price:100},{time:2.5,price:110}]});const history=f.draw.historySteps();
 const saved=JSON.parse(f.bytes.get('BTC')!);expect(saved.drawings[0].points.map((p:any)=>p.time)).toEqual([NOW/1000,(NOW+1000)/1000]);expect(drawingAnchors(saved.drawings[0])!.anchors[0]).toMatchObject({kind:'event',id:'epoch-a:0'});expect(f.published()).toEqual(f.draw.toJSON());
 f.switch(utc());expect(f.draw.historySteps()).toEqual(history);expect(times(f.draw)).toEqual([NOW/1000,(NOW+1000)/1000]);f.draw.undo();expect(times(f.draw)).toEqual([NOW/1000,(NOW+2000)/1000]);f.switch(event());expect(times(f.draw)).toEqual([2,3]);f.draw.undo();expect(times(f.draw)).toEqual([1,2]);f.draw.redo();f.draw.redo();expect(times(f.draw)).toEqual([1.25,2.5]);f.dispose();
});
it('saves the outgoing instrument with its outgoing domain and projects incoming canonical records after the native swap',()=>{
 const f=fixture();f.switch(event());add(f.draw);const savedBTC=f.bytes.get('BTC');f.switch(utc(),'ETH');expect(f.draw.drawings()).toHaveLength(0);add(f.draw,'eth',[NOW/1000,(NOW+60000)/1000]);
 f.switch(event(),'BTC');expect(times(f.draw)).toEqual([1,2]);expect(f.draw.get('eth')).toBeUndefined();expect(JSON.parse(f.bytes.get('BTC')!)).toEqual(JSON.parse(savedBTC!));expect(JSON.parse(f.bytes.get('ETH')!).drawings[0].points[0].time).toBe(NOW/1000);f.dispose();
});
it('keeps delayed data unresolved, resolves once observed and avoids remapping ordinary incremental updates',()=>{
 const f=fixture();add(f.draw,'line',[NOW/1000,(NOW+2000)/1000]);f.switch(event('epoch-a',0));expect(f.lifecycle.resolved(f.draw.get('line')!)).toBe(false);expect(f.notices.at(-1)).toContain('waiting');
 const ctx=f.ctx();ctx.candles.setSnapshot(event().candles.snapshot());f.lifecycle.refresh();expect(times(f.draw)).toEqual([2,3]);expect(f.lifecycle.resolved(f.draw.get('line')!)).toBe(true);expect(f.notices.at(-1)).toBe('');
 let remaps=0;const remap=f.draw.remapDrawingCoordinates.bind(f.draw);f.draw.remapDrawingCoordinates=mapper=>{remaps++;remap(mapper);};for(let i=0;i<100;i++)f.lifecycle.refresh();expect(remaps).toBe(0);f.dispose();
});
it('preserves file bytes and session drawings across storage refusal and malformed future anchor metadata',()=>{
 const f=fixture();f.switch(event());add(f.draw);const before=f.bytes.get('BTC');f.fail(true);f.draw.update('line',{style:{color:'#abcdef'}});expect(f.bytes.get('BTC')).toBe(before);expect(f.failures.length).toBeGreaterThan(0);f.switch(utc(),'ETH');f.switch(event(),'BTC');expect(f.draw.get('line')!.style.color).toBe('#abcdef');f.fail(false);f.scoped.save();expect(JSON.parse(f.bytes.get('BTC')!).drawings[0].style.color).toBe('#abcdef');
 const bad={version:2,drawings:[{...f.draw.get('line'),points:[{time:NOW/1000,price:100},{time:NOW/1000,price:110}],props:{[DRAWING_ANCHOR_FIELD]:[JSON.stringify({version:99})]}}]};f.switch(utc(),'ETH');f.bytes.set('BAD',JSON.stringify(bad));const raw=f.bytes.get('BAD');f.switch(event(),'BAD');expect(f.lifecycle.resolved(f.draw.get('line')!)).toBe(false);expect(f.bytes.get('BAD')).toBe(raw);expect(f.notices.at(-1)).toContain('saved anchors preserved');f.dispose();
});
it('retains large legacy native drawings and hides them safely where event projection exceeds its bound',()=>{
 const f=fixture(),points=Array.from({length:600},(_,i)=>({time:NOW/1000+i,price:100+i}));f.draw.add({id:'large',tool:'path',paneIndex:0,points,style:{}});f.switch(event());expect(f.lifecycle.resolved(f.draw.get('large')!)).toBe(false);expect(JSON.parse(f.bytes.get('BTC')!).drawings[0].points).toEqual(points);f.switch(utc());expect(f.lifecycle.resolved(f.draw.get('large')!)).toBe(true);expect(f.draw.get('large')!.points).toEqual(points);f.dispose();
});
it('serializes before native clipboard fallback, projects before paste offset and retains cut originals on write/context failure',async()=>{
 let payload='';const port={writeText:async(text:string)=>{payload=text;},readText:async()=>payload};const f=fixture(utc(),port);f.switch(event());add(f.draw);f.draw.select('line');expect(await f.draw.copy()).toBe(true);expect(payload).toContain(String(NOW/1000));
 const pasted=await f.draw.paste();expect(pasted).toHaveLength(1);expect(pasted[0]!.points.map(point=>point.time)).toEqual([3,4]);expect(drawingAnchors(pasted[0]!)!.projection.key).toBe('epoch-a');f.dispose();
 let resolveWrite!:()=>void;const pending={writeText:()=>new Promise<void>(resolve=>{resolveWrite=resolve;}),readText:async()=>payload};const g=fixture(utc(),pending);g.switch(event());add(g.draw);g.draw.select('line');const cut=g.draw.cut();g.switch(utc(),'ETH');add(g.draw,'line',[NOW/1000,(NOW+60000)/1000]);resolveWrite();expect(await cut).toBe(false);expect(g.draw.get('line')).toBeDefined();g.dispose();
});
it('uses calendar bucket boundaries for paste offsets and releases lifecycle handlers on disposal',()=>{
 const f=fixture({key:'utc',aggregation:{version:1,kind:'time',period:1,unit:'month'},candles:new CandleDomain('time')});expect(f.lifecycle.offsetTime(Date.UTC(2024,0,1)/1000,2)).toBe(Date.UTC(2024,2,1)/1000);const before=f.listeners();f.dispose();expect(f.listeners()).toBeLessThan(before);expect(f.listeners()).toBe(0);
});
it('retries held off-screen writes using captured references instead of the currently selected instrument',()=>{
 const f=fixture();f.switch(event());add(f.draw);f.fail(true);f.draw.update('line',{style:{color:'#ffffff'}});f.switch(utc(),'ETH');add(f.draw,'eth',[NOW/1000,(NOW+60000)/1000]);f.switch(event(),'BTC');f.fail(false);f.scoped.save();
 expect(JSON.parse(f.bytes.get('ETH')!).drawings[0].points.map((point:any)=>point.time)).toEqual([NOW/1000,(NOW+60000)/1000]);expect(JSON.parse(f.bytes.get('BTC')!).drawings[0].points.map((point:any)=>point.time)).toEqual([NOW/1000,NOW/1000]);f.dispose();
});
it('keeps canonical settings values, exact equal-time identities and explicit future offsets through shared settings edits',()=>{
 const f=fixture();f.switch(event());add(f.draw);
 const edit=(fields:Record<string,unknown>)=>{const live=f.draw.get('line')!,info=f.lifecycle.settings(live),adapter=drawingSettingsAdapter(info.drawing,undefined,spec,info.hints),values={...adapter.values,...fields},changed=Object.keys(fields);f.draw.update('line',f.lifecycle.settingsPatch(live,adapter.patch(values,changed),changed,values));};
 let info=f.lifecycle.settings(f.draw.get('line')!);expect(info.drawing.points.map(point=>point.time)).toEqual([NOW/1000,NOW/1000]);expect(info.hints.offsets).toEqual([0,0]);
 edit({'point.0.price':101});expect(times(f.draw)).toEqual([1,2]);expect(drawingAnchors(f.draw.get('line')!)!.anchors[0]).toMatchObject({kind:'event',id:'epoch-a:0'});
 edit({'props.iqterminalLabel':'my level'});expect(f.draw.get('line')!.props!.iqterminalLabel).toBe('my level');expect(times(f.draw)).toEqual([1,2]);
 edit({'point.1.time':(NOW+2000)/1000});expect(times(f.draw)).toEqual([1,3]);edit({'point.0.offset':.5});expect(times(f.draw)).toEqual([1.5,3]);edit({'point.1.offset':4});expect(times(f.draw)).toEqual([1.5,7]);
 info=f.lifecycle.settings(f.draw.get('line')!);const adapter=drawingSettingsAdapter(info.drawing,undefined,spec,info.hints),timeField=adapter.fields.find(field=>field.key==='point.1.time')!;expect(timeField.label).toBe('Observed UTC anchor (seconds) 2');expect(timeField.enabled!(adapter.values)).toBe(false);expect(adapter.values['point.1.offset']).toBe(4);
 const before=f.draw.toJSON();expect(()=>edit({'point.1.time':(NOW+86400000)/1000})).toThrow('Load candle history');expect(f.draw.toJSON()).toEqual(before);f.dispose();
});
it('does not reinterpret stale data anchors on viewport drawings and preserves space-conversion history',()=>{
 const f=fixture();f.switch(event());add(f.draw);const props=f.draw.get('line')!.props;
 f.draw.add({id:'pin',tool:'rectangle',paneIndex:0,space:'viewport',points:[],viewportPoints:[{x:.1,y:.2},{x:.4,y:.6}],style:{},props});expect(f.lifecycle.settings(f.draw.get('pin')!).hints.available).toBe(true);
 f.draw.update('pin',{space:'data',points:[{time:1,price:100},{time:2,price:110}]});expect(drawingAnchors(f.draw.get('pin')!)!.anchors).toHaveLength(2);expect(f.lifecycle.resolved(f.draw.get('pin')!)).toBe(true);f.draw.undo();expect(f.draw.get('pin')!.space).toBe('viewport');expect(f.lifecycle.resolved(f.draw.get('pin')!)).toBe(true);f.draw.redo();expect(f.draw.get('pin')!.space).not.toBe('viewport');expect(times(f.draw,'pin')).toEqual([1,2]);f.dispose();
});
it('keeps memory-fallback clipboard data canonical and cancels failed cuts or asynchronous stale pastes',async()=>{
 const f=fixture();f.switch(event());add(f.draw);f.draw.select('line');expect(await f.draw.copy()).toBe(true);f.dispose();const g=fixture();const pasted=await g.draw.paste();expect(pasted).toHaveLength(1);expect(pasted[0]!.points.map(point=>point.time)).toEqual([NOW/1000+120,NOW/1000+120]);g.dispose();
 const failed=fixture(utc(),{writeText:async()=>{throw Error('No access');},readText:async()=>''},false);add(failed.draw,'line',[NOW/1000,NOW/1000+60]);failed.draw.select('line');expect(await failed.draw.cut()).toBe(false);expect(failed.draw.get('line')).toBeDefined();failed.dispose();
 let resolveRead!:(text:string)=>void,payload='';const source=fixture(utc(),{writeText:async text=>{payload=text;},readText:()=>new Promise(resolve=>{resolveRead=resolve;})});add(source.draw,'line',[NOW/1000,NOW/1000+60]);source.draw.select('line');await source.draw.copy();const pending=source.draw.paste();source.switch(utc(),'ETH');resolveRead(payload);expect(await pending).toEqual([]);expect(source.draw.drawings()).toHaveLength(0);expect(source.notices.at(-1)).toContain('paste cancelled');source.dispose();
});
it('retains edited cut originals and cancels clipboard mutation after disposal',async()=>{
 let complete!:()=>void;
 const f=fixture(utc(),{writeText:()=>new Promise<void>(resolve=>{complete=resolve;}),readText:async()=>''});
 add(f.draw,'line',[NOW/1000,NOW/1000+60]);f.draw.select('line');const cut=f.draw.cut();
 f.draw.update('line',{style:{color:'#abcdef'}});complete();expect(await cut).toBe(false);expect(f.draw.get('line')!.style.color).toBe('#abcdef');f.dispose();
 let resolveRead!:(text:string)=>void,payload='';
 const g=fixture(utc(),{writeText:async text=>{payload=text;},readText:()=>new Promise(resolve=>{resolveRead=resolve;})});
 add(g.draw,'line',[NOW/1000,NOW/1000+60]);g.draw.select('line');await g.draw.copy();const paste=g.draw.paste();g.dispose();resolveRead(payload);expect(await paste).toEqual([]);
});
it('formats observed event clocks without inventing future durations and retains off-screen clock anchors',()=>{
 const f=fixture();f.switch(event());add(f.draw);const clock=(index:number)=>f.lifecycle.clock(f.draw.get('line')!,index);
 expect(clock(0)).toBe(NOW/1000);expect(clock(1)).toBe(NOW/1000);
 f.draw.update('line',{points:[{time:2.5,price:100},{time:6,price:110}]});expect(clock(0)).toBe((NOW+1000)/1000);expect(clock(1)).toBeNull();
 f.ctx().candles.setSnapshot([]);expect(clock(0)).toBe((NOW+1000)/1000);expect(clock(1)).toBeNull();
 f.switch(utc());expect(clock(0)).toBe((NOW+1000)/1000);f.dispose();
});
