import {test,expect} from '@playwright/test';

test('native drawing coordinate transforms preserve move history and rendered points on an event axis',async({page})=>{
 test.setTimeout(60000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance'),now=Date.now(),response=fixture.executionFixtureResponse({from:now-900000,to:now+5000,now});(window as any).__drawingExecution={p};t.feed.send({type:'execution-aggregation-fixture',response});p.select({...p.selection,venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation,type:'candle',indicators:[]});
 });
 await page.waitForFunction(()=>(window as any).__drawingExecution.p.candles.length===2);
 const state=await page.evaluate(()=>{
  const p=(window as any).__drawingExecution.p,draw=p.engine.drawings;draw.clear();p.engine.chart.setVisibleLogicalRange({from:-1,to:5});
  draw.add({id:'history-line',tool:'trend-line',points:[{time:1,price:100},{time:2,price:106}],style:{color:'#55aa66'}});draw.update('history-line',{points:[{time:1.25,price:100},{time:2.25,price:106}]});draw.update('history-line',{points:[{time:1.5,price:100},{time:2.5,price:106}]});draw.update('history-line',{style:{color:'#abcdef'}});draw.select('history-line');
  const steps=draw.historySteps();draw.remapDrawingCoordinates((d:any)=>({points:d.points.map((p:any)=>({...p,time:p.time+1})),props:{...d.props,testProjection:'shift'}}));
  return {steps,after:draw.historySteps(),selection:draw.selection(),points:draw.get('history-line').points,screen:draw.screenPoints('history-line'),expected:draw.get('history-line').points.map((point:any)=>({x:p.engine.chart.timeToCoordinate(point.time),y:p.engine.chart.priceToCoordinate(point.price,0)}))};
 });
 expect(state.after).toEqual(state.steps);expect(state.selection).toEqual(['history-line']);expect(state.points.map((p:any)=>p.time)).toEqual([2.5,3.5]);for(let i=0;i<2;i++){expect(state.screen[i].x).toBeCloseTo(state.expected[i].x,6);expect(state.screen[i].y).toBeCloseTo(state.expected[i].y,6);}
 const undo=page.getByRole('button',{name:'Undo',exact:true}).first();await undo.click();
 expect(await page.evaluate(()=>(window as any).__drawingExecution.p.engine.drawings.get('history-line').style.color)).toBe('#55aa66');await undo.click();
 expect(await page.evaluate(()=>(window as any).__drawingExecution.p.engine.drawings.get('history-line').points.map((p:any)=>p.time))).toEqual([2.25,3.25]);
 await page.evaluate(()=>{const draw=(window as any).__drawingExecution.p.engine.drawings;draw.remapDrawingCoordinates((d:any)=>({points:d.points.map((p:any)=>({...p,time:p.time-1})),props:d.props}));});
 await page.getByRole('button',{name:'Redo',exact:true}).first().click();
 expect(await page.evaluate(()=>(window as any).__drawingExecution.p.engine.drawings.get('history-line').points.map((p:any)=>p.time))).toEqual([1.5,2.5]);expect(errors).toEqual([]);
});
