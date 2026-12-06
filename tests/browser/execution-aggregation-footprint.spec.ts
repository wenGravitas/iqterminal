import {test,expect} from '@playwright/test';
import {selectTheme} from './footer-actions';

test('execution footprints retain same-timestamp columns, real tooltip time and exact profile totals through the actual worker and panel',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 await selectTheme(page,'dark');for(const button of await page.locator('.chart-objects-panel').getByRole('button',{name:'Close Object Tree',exact:true}).all())if(await button.isVisible())await button.click();
 const initial=await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),{nativeInstance}=await import('../../src/indicators/model.ts'),t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance'),now=Date.now(),from=now-900000;
  const response=fixture.executionFixtureResponse({from,to:now+5000,now,detail:'footprint',rowPrice:'1',trades:fixture.executionFixtureTrades(now)});
  (window as any).__profileFixture={fixture,p,now,from,response};t.feed.send({type:'execution-aggregation-fixture',response});
  const footprint=p.selection.indicators.find((i:any)=>i.definitionId==='native.footprint')??nativeInstance('native.footprint',{rowPrice:1,units:'btc',view:p.selection.footprint});
  p.select({...p.selection,venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation,type:'footprint',rowPrice:1,indicators:[...p.selection.indicators.filter((i:any)=>i.definitionId!=='native.footprint'),{...footprint,visible:true,settings:{...footprint.settings,rowPrice:1}}]});
  return {ids:response.candles.map(b=>b.id),time:response.candles[0]!.openTimeMs};
 });
 await expect.poll(()=>page.evaluate(()=>{const p=(window as any).__profileFixture.p;return {bars:p.footprintBars.length,mode:p.engine.displayMode,stats:p.engine.footprint?.stats().length,rowPrice:p.selection.rowPrice,status:p.footprintStatus};}),{timeout:30000}).toMatchObject({bars:2,mode:'footprint',stats:2,rowPrice:1});
 const first=await page.evaluate(()=>{const p=(window as any).__profileFixture.p;(window as any).__terminal.feed.send({type:'diagnostics'});return {bars:p.footprintBars.map((b:any)=>({time:b.time,id:b.aggregationId,ordinal:b.aggregationOrdinal,min:b.minDelta,max:b.maxDelta,quoteMin:b.minQuoteDelta})),axis:p.engine.footprintTimes,stats:p.engine.footprint.stats(),timer:p.engine.candleTimerDiagnostics(),time:p.engine.barAtAxisCoordinate(1)?.time,lookup:p.barAt(2)?.aggregationId};});
 expect(first.bars.map((b:any)=>b.id)).toEqual(initial.ids);expect(first.bars.map((b:any)=>b.ordinal)).toEqual([0,1]);expect(first.bars.every((b:any)=>b.time===initial.time/1000)).toBe(true);expect(first.axis).toEqual([1,2]);expect(first.time).toBe(initial.time/1000);expect(first.lookup).toBe(initial.ids[1]);expect(first.timer.intervalSeconds).toBe(0);expect(first.stats.map((s:any)=>s.time)).toEqual([1,2]);expect(first.bars[0]).toMatchObject({min:0,max:.1,quoteMin:-.6});
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.executionAggregation)).toMatchObject({footprintGroups:1,footprintCells:4});
 const pointer=await page.evaluate(async()=>{
  const p=(window as any).__profileFixture.p,{formatDateTime,getDisplayTimezone}=await import('../../src/timezone.ts'),rect=p.element.querySelector('.chart-stage').getBoundingClientRect();
  const x=p.engine.chart.timeToCoordinate(1)+p.engine.chart.timeScale.barSpacing*.2,y=p.engine.chart.priceToCoordinate(100.5,p.engine.chart.primaryPaneIndex()),hit=p.engine.footprintAt(x,y);
  return {id:p.params.api.id,x:rect.left+x,y:rect.top+y,hitTime:hit?.time,hitPrice:hit?.price,stamp:formatDateTime(p.footprintBars[0].aggregationOpenMs,getDisplayTimezone())};
 });
 expect(pointer.hitTime).toBe(1);expect(pointer.hitPrice).toBe(100);await page.mouse.move(pointer.x,pointer.y);
 const tooltip=page.locator(`.candle-panel[data-panel-id="${pointer.id}"] .net-positioning-tooltip[data-tooltip-kind="footprint-cell"]`);
 await expect(tooltip).toBeVisible();await expect(tooltip).toContainText('TR 50–29');await expect(tooltip).toContainText(pointer.stamp);await page.mouse.move(1,1);
 await page.evaluate(()=>{const t=(window as any).__terminal,p=(window as any).__profileFixture.p,instance=p.selection.indicators.find((i:any)=>i.definitionId==='native.footprint');t.feed.resetProtocolDiagnostics();p.changeIndicator(instance.instanceId,{settings:{...instance.settings,view:{...instance.settings.view,cellStyle:'profile',displayMode:'delta',opacity:.65}}},'render');});
 await expect.poll(()=>page.evaluate(()=>(window as any).__profileFixture.p.engine.footprint.options().cellStyle)).toBe('profile');
 const commands=await page.evaluate(()=>(window as any).__terminal.feed.protocolDiagnostics().commandTypes);for(const type of ['subscribe','unsubscribe','footprint-subscribe','footprint-unsubscribe'])expect(commands[type]??0,type).toBe(0);
 await page.screenshot({path:'artifacts/candle-aggregation-r1/execution-footprint-fixture.png'});
 await page.evaluate(()=>{const s=(window as any).__profileFixture,trades=s.fixture.executionFixtureTrades(s.now);trades.push({...trades[0],id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',price:'112',quoteNotional:'11.2'});s.response=s.fixture.executionFixtureResponse({from:s.from,to:s.now+5000,now:s.now,detail:'footprint',rowPrice:'1',trades});(window as any).__terminal.feed.send({type:'execution-aggregation-fixture',response:s.response});});
 await expect.poll(()=>page.evaluate(()=>(window as any).__profileFixture.p.footprintBars.length)).toBe(3);
 expect(await page.evaluate(()=>(window as any).__profileFixture.p.footprintBars.reduce((sum:number,b:any)=>sum+b.cells.reduce((n:number,c:any)=>n+c.bidVol+c.askVol,0),0))).toBeCloseTo(.5,12);
 await page.evaluate(()=>{const s=(window as any).__profileFixture;s.response=s.fixture.executionFixtureResponse({from:s.from,to:s.now+5000,now:s.now,epoch:'b'.repeat(64),detail:'footprint',rowPrice:'1',trades:s.fixture.executionFixtureTrades(s.now)});(window as any).__terminal.feed.send({type:'execution-aggregation-fixture',response:s.response});});
 await expect.poll(()=>page.evaluate(()=>(window as any).__profileFixture.p.footprintBars.length)).toBe(2);
 expect(await page.evaluate(()=>(window as any).__profileFixture.p.footprintBars[0].aggregationId)).not.toBe(initial.ids[0]);expect(errors).toEqual([]);
 await page.evaluate(()=>{const p=(window as any).__profileFixture.p;p.select({...p.selection,aggregation:undefined,type:'candle',indicators:p.selection.indicators.map((i:any)=>i.definitionId==='native.footprint'?{...i,visible:false}:i)});});
 await page.waitForFunction(()=>{const p=(window as any).__profileFixture.p;return p.engine.candleDomainDiagnostics().kind==='time'&&p.candles.length>100&&p.engine.displayMode==='candle';});expect(errors).toEqual([]);
});
