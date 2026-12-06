import {test,expect} from '@playwright/test';
import {selectTheme} from './footer-actions';

test('execution Trade Size aligns tied candles, live replacements and real UTC tooltips independently of display mode',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 await selectTheme(page,'dark');for(const button of await page.locator('.chart-objects-panel').getByRole('button',{name:'Close Object Tree',exact:true}).all())if(await button.isVisible())await button.click();
 const expected=await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),{nativeInstance}=await import('../../src/indicators/model.ts'),terminal=(window as any).__terminal,p=[...terminal.panels.values()].find((p:any)=>p.selection.venue==='binance') as any,now=Date.now(),boundaries=['10','20','30','50','100','200'];
  const response=fixture.executionFixtureResponse({from:now-900000,to:now+5000,now,detail:'footprint',rowPrice:'1',tradeSizeBoundaries:boundaries});
  const indicator=nativeInstance('native.trade-size',{classification:'custom',boundaries,minimum:0,minimumCount:0,mode:'count',groups:[false,true,false,false,false,false,false]});
  (window as any).__executionSizes={fixture,p,now,response,boundaries,indicator};terminal.feed.send({type:'execution-aggregation-fixture',response});p.select({...p.selection,aggregation:response.aggregation,interval:'1m',type:'candle',indicators:[indicator]});
  return {time:now-1000,date:new Date(now-1000).toISOString().slice(0,10)};
 });
 await page.waitForFunction(()=>{const p=(window as any).__executionSizes.p;return p.candles.length===2&&p.tradeSizeView?.model.observations===2;});
 await page.evaluate(()=>(window as any).__executionSizes.p.engine.chart.setVisibleLogicalRange({from:-1,to:4}));
 await expect.poll(()=>page.evaluate(()=>(window as any).__executionSizes.p.tradeSizeView.diagnostics().render.columns)).toBe(2);
 const state=await page.evaluate(()=>{const p=(window as any).__executionSizes.p,view=p.tradeSizeView;return {axis:p.engine.chart.dataLayer.length,first:view.model.barAt(1000),second:view.model.barAt(2000),times:view.diagnostics().hostTimes};});
 expect(state.axis).toBe(2);expect(state.times).toEqual([1000,2000]);expect(state.first.execution.openTimeMs).toBe(expected.time);expect(state.second.execution.openTimeMs).toBe(expected.time);expect(state.first.execution.id).not.toBe(state.second.execution.id);expect(state.first.cells[1]).toEqual({buy:'10',sell:'10.6',buyCount:1,sellCount:1});
 const hover=async()=>{
  const tooltip=page.locator('.tsize-tooltip').filter({visible:true});
  // Pane weights and the shared header settle on the renderer's RAF. Read
  // current geometry on each attempt instead of retaining a stale screen hit.
  await expect.poll(async()=>{const point=await page.evaluate(()=>{const p=(window as any).__executionSizes.p,view=p.tradeSizeView,plot=p.engine.chart.plotRect(view.paneIndex()),geometry=view.diagnostics().geometry,stage=p.element.querySelector('.chart-stage').getBoundingClientRect(),column=geometry.columns.find((c:any)=>c.x>=2&&c.x<plot.width-2);return column?{x:stage.left+plot.left+column.x,y:stage.top+plot.top+24+geometry.rowHeight/2}:null;});if(!point)return false;await page.mouse.move(point.x,point.y);return tooltip.isVisible();},{timeout:8000,intervals:[100,250,500]}).toBe(true);
  await expect(tooltip).toContainText('TR 50–29');await expect(tooltip).not.toContainText('1970');await expect(tooltip).toHaveAttribute('data-time',String(expected.time));return tooltip;
 };
 await hover();await page.mouse.move(1,1);
 await page.evaluate(()=>{const s=(window as any).__executionSizes;(window as any).__terminal.feed.resetProtocolDiagnostics();const i=s.p.selection.indicators.find((value:any)=>value.instanceId===s.indicator.instanceId);s.p.changeIndicator(i.instanceId,{settings:{...i.settings,fontSize:10,normalization:'visible'}},'render');});
 await expect.poll(()=>page.evaluate(()=>(window as any).__executionSizes.p.tradeSizeView.diagnostics().settings.fontSize)).toBe(10);
 const commands=await page.evaluate(()=>(window as any).__terminal.feed.protocolDiagnostics().commandTypes);for(const name of ['trade-size-subscribe','trade-size-unsubscribe','subscribe','unsubscribe'])expect(commands[name]??0,name).toBe(0);
 await page.evaluate(()=>{
  const s=(window as any).__executionSizes,trades=[...s.fixture.executionFixtureTrades(s.now),{...s.fixture.executionFixtureTrades(s.now)[0],id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',timeMs:s.now-500,price:'112',quoteNotional:'11.2'}];
  s.response=s.fixture.executionFixtureResponse({from:s.now-900000,to:s.now+5000,now:s.now,detail:'footprint',rowPrice:'1',tradeSizeBoundaries:s.boundaries,trades});(window as any).__terminal.feed.send({type:'execution-aggregation-fixture',response:s.response});
 });
 await page.waitForFunction(()=>{const p=(window as any).__executionSizes.p;return p.candles.length===3&&p.tradeSizeView.model.observations===3;});
 expect(await page.evaluate(()=>(window as any).__executionSizes.p.tradeSizeView.model.barAt(3000).cells[1].buyCount)).toBe(1);
 await page.screenshot({path:'artifacts/candle-aggregation-r1/execution-trade-size-fixture.png'});
 await page.evaluate(async()=>{const s=(window as any).__executionSizes,{nativeInstance}=await import('../../src/indicators/model.ts');s.p.select({...s.p.selection,type:'footprint',rowPrice:1,indicators:[...s.p.selection.indicators,nativeInstance('native.footprint',{rowPrice:1,units:'btc',view:s.p.selection.footprint})]});});
 await page.waitForFunction(()=>{const p=(window as any).__executionSizes.p;return p.engine.displayMode==='footprint'&&p.footprintBars.length===3&&p.tradeSizeView.model.observations===3;});
 expect(await page.evaluate(()=>(window as any).__executionSizes.p.tradeSizeView.model.barAt(1000).cells[1].sell)).toBe('10.6');
 const timeCount=await page.evaluate(()=>{
  const s=(window as any).__executionSizes,spec={version:1,kind:'time',period:2,unit:'second'},response=s.fixture.executionFixtureResponse({from:Math.floor((s.now-900000)/2000)*2000,to:s.now+5000,now:s.now,spec,detail:'footprint',rowPrice:'1',tradeSizeBoundaries:s.boundaries});
  (window as any).__terminal.feed.send({type:'execution-aggregation-fixture',response});s.p.select({...s.p.selection,aggregation:spec,type:'candle',indicators:s.p.selection.indicators.filter((i:any)=>i.definitionId!=='native.footprint')});return response.candles.length;
 });
 await page.waitForFunction(count=>{const p=(window as any).__executionSizes.p;return p.candles.length===count&&p.tradeSizeView.model.observations===count&&p.tradeSizeView.model.executionSpec?.kind==='time';},timeCount);
 const clock=await page.evaluate(()=>{const p=(window as any).__executionSizes.p,first=p.candles[0],model=p.tradeSizeView.model;return {time:first.t,bar:model.barAt(first.t),width:model.endAt(first.t)-first.t};});expect(clock.time).toBeGreaterThan(1700000000000);expect(clock.bar.execution.openTimeMs).toBe(clock.time);expect(clock.width).toBe(2000);
 await page.evaluate(()=>{const p=(window as any).__executionSizes.p;p.select({...p.selection,aggregation:undefined,type:'candle',interval:'1m',indicators:p.selection.indicators.filter((i:any)=>i.definitionId!=='native.footprint')});});
 await page.waitForFunction(()=>{const p=(window as any).__executionSizes.p;return p.candles.length>100&&!p.tradeSizeView.model.executionSpec;});
 expect(errors).toEqual([]);
});
