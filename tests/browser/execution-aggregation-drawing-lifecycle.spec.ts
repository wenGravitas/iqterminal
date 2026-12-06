import {test,expect} from '@playwright/test';

test('event drawings retain identities, history and canonical persistence across interval changes',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{const native=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(text:string,...args:any[]){const watched=(window as any).__drawingClockLabels;if(watched)watched.push(String(text));return Reflect.apply(native,this,[text,...args]);};});
 await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),terminal=(window as any).__terminal;
  const p=[...terminal.panels.values()].find((p:any)=>p.selection.venue==='binance') as any,now=Date.now();
  const trades=fixture.executionFixtureTrades(now);trades.push({...trades[3],id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',timeMs:now-500});
  const response=fixture.executionFixtureResponse({from:now-900000,to:now+5000,now,trades});
  (window as any).__drawingLifecycle={p,response,engine:p.engine};terminal.feed.send({type:'execution-aggregation-fixture',response});
  p.select({...p.selection,venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation,type:'candle',indicators:[]});
 });
 await page.waitForFunction(()=>(window as any).__drawingLifecycle.p.candles.length===3);
 const initial=await page.evaluate(async()=>{
  const state=(window as any).__drawingLifecycle,p=state.p,draw=p.engine.drawings;state.engine=p.engine;
  draw.clear();draw.add({id:'identity-line',tool:'trend-line',points:[{time:1,price:100},{time:2,price:106}],style:{color:'#55aa66'}});
  draw.update('identity-line',{points:[{time:2,price:100},{time:3,price:106}]});draw.update('identity-line',{points:[{time:1.25,price:100},{time:2.5,price:106}]});
  state.history=draw.historySteps();const document=p.engine.drawingDocument();
  const {freezeSnapshot}=await import('../../src/journal/snapshot.ts');const snapshot=freezeSnapshot(p.journalSnapshotInput(),Date.now());
  return {document,snapshot,runtime:draw.get('identity-line').points.map((point:any)=>point.time),diagnostics:p.engine.drawingDomainDiagnostics()};
 });
 expect(initial.runtime).toEqual([1.25,2.5]);expect(initial.diagnostics.waiting).toBe(0);
 expect(initial.document.drawings[0].points.every((point:any)=>point.time>1_700_000_000)).toBe(true);
 expect(initial.snapshot.drawings).toEqual(initial.document);expect(initial.snapshot.nativeState.drawings).toEqual(initial.document);
 const date=await page.evaluate(()=>{
  const p=(window as any).__drawingLifecycle.p;p.engine.chart.setVisibleLogicalRange({from:-1,to:5});(window as any).__drawingClockLabels=[];
  p.engine.drawings.setLinkedPreview('identity-line',{...p.engine.drawings.get('identity-line'),tool:'forecast',points:[{time:1,price:100},{time:3,price:112}],style:{showLabels:true,color:'#55aa66'}});
  return new Date(p.candles[0].t).toISOString().slice(0,10);
 });
 await page.waitForFunction(date=>(window as any).__drawingClockLabels.includes(date),date);
 expect(await page.evaluate(()=>(window as any).__drawingClockLabels.some((text:string)=>text.includes('1970-01-01')))).toBe(false);
 await page.evaluate(()=>{const state=(window as any).__drawingLifecycle;state.p.engine.drawings.setLinkedPreview('identity-line',null);(window as any).__drawingClockLabels=null;});
 await page.evaluate(()=>{const p=(window as any).__drawingLifecycle.p;p.select({...p.selection,aggregation:undefined,interval:'1m'});});
 await page.waitForFunction(()=>{const p=(window as any).__drawingLifecycle.p;return p.candles.length>100&&p.engine.candleDomainDiagnostics().kind==='time';});
 const native=await page.evaluate(()=>{const state=(window as any).__drawingLifecycle,draw=state.p.engine.drawings;const history=draw.historySteps();draw.undo();return {same:state.engine===state.p.engine,history,expected:state.history,times:draw.get('identity-line').points.map((point:any)=>point.time)};});
 expect(native.same).toBe(true);expect(native.history).toEqual(native.expected);expect(native.times.every((time:number)=>time>1_700_000_000)).toBe(true);
 await page.evaluate(()=>{const {p,response}=(window as any).__drawingLifecycle;p.select({...p.selection,aggregation:response.aggregation});});
 await page.waitForFunction(()=>(window as any).__drawingLifecycle.p.candles.length===3);
 const restored=await page.evaluate(async()=>{
  const p=(window as any).__drawingLifecycle.p,draw=p.engine.drawings,before=draw.get('identity-line').points.map((point:any)=>point.time);draw.redo();
  const after=draw.get('identity-line').points.map((point:any)=>point.time);draw.select('identity-line');const copied=await draw.copy();const pasted=await draw.paste();
  return {before,after,copied,pasted:pasted.map((drawing:any)=>drawing.points.map((point:any)=>point.time)),diagnostics:p.engine.drawingDomainDiagnostics()};
 });
 expect(restored.before).toEqual([2,3]);expect(restored.after).toEqual([1.25,2.5]);expect(restored.copied).toBe(true);expect(restored.pasted).toEqual([[3.25,4.5]]);expect(restored.diagnostics.waiting).toBe(0);expect(errors).toEqual([]);
});
