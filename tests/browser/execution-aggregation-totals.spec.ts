import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {selectTheme} from './footer-actions';

test('execution Totals keep ordinal delta flips, source CVD, real UTC days and actual tooltip dates in the worker and chart',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));await selectTheme(page,'dark');
 for(const button of await page.locator('.chart-objects-panel').getByRole('button',{name:'Close Object Tree',exact:true}).all())if(await button.isVisible())await button.click();
 const expected=await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),{nativeInstance}=await import('../../src/indicators/model.ts'),t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance'),now=Date.now(),from=now-900000;
  // 22 closed candles plus a developing opposite-sign candle. The first two
  // candles share a timestamp; later crossings carry real elapsed time.
  const base=now-60000;
  const trades=Array.from({length:45},(_,i)=>{const candle=Math.floor(i/2),price=100+Math.floor((i+1)/2)*6,quantity=candle===21?'0.2':'0.1',timeMs=base+(candle<2?0:(candle-1)*1000)+(candle>=2&&i%2?300:0);return {id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs,price:String(price),quantity,quoteNotional:String(price*Number(quantity)),side:candle===21?'sell' as const:'buy' as const};});
  const response=fixture.executionFixtureResponse({from,to:now+5000,now,detail:'footprint',rowPrice:'1',trades});
  const totals=nativeInstance('native.footprint-totals',{rows:['volume','delta','cvd','trades'],highlightDeltaFlips:true,deltaFlipLookback:20,deltaFlipMinimumStrength:.25,showDeltaFlipLivePreview:true,highlightUtcDayExtremes:true});
  const footprint=nativeInstance('native.footprint',{rowPrice:1,units:'btc',view:p.selection.footprint});
  (window as any).__totalsExecution={fixture,p,now,from,response,totals,trades};t.feed.send({type:'execution-aggregation-fixture',response});
  p.select({...p.selection,venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation,type:'footprint',rowPrice:1,indicators:[footprint,totals]});
  return {cvd:Number(response.candles.at(-1)!.cumulativeDelta),stamp:new Date(base).toISOString().slice(0,10),day:Math.floor(base/86400000)*86400};
 });
 await page.waitForFunction(()=>(window as any).__totalsExecution.p.footprintBars.length===23);await page.evaluate(()=>(window as any).__totalsExecution.p.engine.chart.setVisibleLogicalRange({from:-1,to:24}));
 await expect.poll(()=>page.evaluate(()=>{const s=(window as any).__totalsExecution;return {bars:s.p.footprintBars.length,mode:s.p.engine.displayMode,diagnostics:s.p.engine.footprintTotalsDiagnostics()};}),{timeout:30000}).toMatchObject({bars:23,mode:'footprint',diagnostics:[{statsBars:23,showCandleDuration:true,displayRows:['volume','delta','cvd','trades','candleDuration'],durationBars:23,deltaFlip:{summaries:23,candidates:2,highlighted:2}}]});
 const data=await page.evaluate(()=>{const s=(window as any).__totalsExecution,view=s.p.engine.footprintTotalsPanes.get(s.totals.instanceId);return {stats:view.primitive.stats,flips:[...view.primitive.deltaFlips.values()],extremes:view.primitive.diagnostics().utcDayExtremes,axis:s.p.engine.footprintTimes};});
 expect(data.axis).toEqual(Array.from({length:23},(_,i)=>i+1));expect(data.stats.at(-1)).toMatchObject({cvd:expected.cvd,trades:1});
 expect(data.flips).toEqual(expect.arrayContaining([expect.objectContaining({time:22,previousTime:21,lifecycle:'closed'}),expect.objectContaining({time:23,previousTime:22,lifecycle:'live'})]));expect(data.extremes.length).toBeGreaterThan(0);expect(data.extremes.every((mark:any)=>mark.day===expected.day&&mark.source==='executions')).toBe(true);
 const hover=async()=>{
  await page.waitForFunction(()=>{const s=(window as any).__totalsExecution,view=s.p.engine.footprintTotalsPanes.get(s.totals.instanceId);return view.primitive.hoverGeometry?.columns.has(23)===true;});
  const pointer=await page.evaluate(()=>{const s=(window as any).__totalsExecution,p=s.p,chart=p.engine.chart,view=p.engine.footprintTotalsPanes.get(s.totals.instanceId),plot=chart.plotRect(view.paneIndex),stage=p.element.querySelector('.chart-stage').getBoundingClientRect(),geometry=view.primitive.hoverGeometry,x=geometry.columns.get(23)!,y=30+geometry.rowHeight*2+geometry.rowHeight/2,hit=p.engine.footprintTotalsHover(s.totals.instanceId,23,x,y);return {x:stage.left+plot.left+x,y:stage.top+plot.top+y,hit};});
  expect(pointer.hit).not.toBeNull();expect(pointer.hit.time).toBeGreaterThan(1700000000);await page.mouse.move(pointer.x-2,pointer.y-2);await page.mouse.move(pointer.x,pointer.y);
  const tooltip=page.locator('.net-positioning-tooltip[data-tooltip-kind="footprint-totals"]').filter({visible:true});await expect(tooltip).toBeVisible();await expect(tooltip).toContainText('TR 50–29');await expect(tooltip).toContainText('Candle duration');await expect(tooltip).toContainText('Cumulative delta from');await expect(tooltip).not.toContainText('1970');return tooltip;
 };
 await hover();await page.mouse.move(1,1);
 await page.evaluate(()=>{const s=(window as any).__totalsExecution;s.p.engine.chart.setVisibleLogicalRange({from:18,to:24});});
 await expect.poll(()=>page.evaluate(()=>{const s=(window as any).__totalsExecution;return s.p.engine.footprintTotalsPanes.get(s.totals.instanceId).primitive.stats.at(-1)?.cvd;})).toBe(expected.cvd);
 await hover();await page.mouse.move(1,1);
 // Render-only settings retain both price and footprint subscriptions.
 const panel=page.locator('.candle-panel').first();await panel.getByRole('button',{name:'Footprint Totals settings',exact:true}).click();
 const durationSettings=panel.getByRole('dialog',{name:'Footprint Totals settings',exact:true});await durationSettings.getByRole('tab',{name:'Style',exact:true}).click();
 const durationToggle=durationSettings.getByLabel('Show TRev candle duration',{exact:true});await expect(durationToggle).toBeChecked();await page.evaluate(()=>{const s=(window as any).__totalsExecution,feed=(window as any).__terminal.feed,id=s.p.params.api.id;s.settingFeedCalls=[];feed.resetProtocolDiagnostics();for(const method of ['subscribe','subscribeFootprint','requestCandleViewport','requestFootprintViewport']){const original=feed[method];feed[method]=function(requestId:string,...args:any[]){if(requestId===id)s.settingFeedCalls.push({method,args});return original.call(this,requestId,...args);};}});await durationToggle.uncheck();await durationSettings.getByRole('button',{name:'OK',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__totalsExecution.p.engine.footprintTotalsDiagnostics()[0])).toMatchObject({showCandleDuration:false,displayRows:['volume','delta','cvd','trades']});
 const commandTypes=await page.evaluate(()=>(window as any).__terminal.feed.protocolDiagnostics().commandTypes),settingFeedCalls=await page.evaluate(()=>(window as any).__totalsExecution.settingFeedCalls),noHistoryOrSubscriptionCommands=Object.fromEntries(['subscribe','unsubscribe','footprint-subscribe','footprint-unsubscribe','candle-viewport','footprint-viewport'].map(type=>[type,commandTypes[type]??0]));expect(Object.values(noHistoryOrSubscriptionCommands)).toEqual([0,0,0,0,0,0]);expect(settingFeedCalls).toEqual([]);
 await panel.getByRole('button',{name:'Footprint Totals settings',exact:true}).click();
 const durationSettingsAgain=panel.getByRole('dialog',{name:'Footprint Totals settings',exact:true});await durationSettingsAgain.getByRole('tab',{name:'Style',exact:true}).click();
 const durationToggleAgain=durationSettingsAgain.getByLabel('Show TRev candle duration',{exact:true});await expect(durationToggleAgain).not.toBeChecked();await page.evaluate(()=>(window as any).__terminal.feed.resetProtocolDiagnostics());await durationToggleAgain.check();await durationSettingsAgain.getByRole('button',{name:'OK',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__totalsExecution.p.engine.footprintTotalsDiagnostics()[0].showCandleDuration)).toBe(true);
 await page.screenshot({path:'artifacts/candle-aggregation-r1/execution-totals-fixture.png'});
 const durationEvidence=await page.evaluate(()=>{const s=(window as any).__totalsExecution,view=s.p.engine.footprintTotalsPanes.get(s.totals.instanceId),diagnostics=view.primitive.diagnostics();return {aggregation:s.response.aggregation,displayRows:diagnostics.displayRows,showCandleDuration:diagnostics.showCandleDuration,durationSamples:[...view.primitive.candleDurations].slice(0,5).map(([coordinate,durationMs]:[number,number])=>({coordinate,durationMs}))};});
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});await writeFile('artifacts/candle-aggregation-r1/totals-duration-fixture-2026-12-08.json',JSON.stringify({evidence:'Explicit deterministic execution-aggregation fixture through the worker, panel, shared settings and chart; not genuine venue or staging acceptance',settingImpact:'render',settingFeedCalls,noHistoryOrSubscriptionCommands,errors,durationEvidence,screenshot:'execution-totals-fixture.png'},null,2));
 await page.evaluate(()=>{const s=(window as any).__totalsExecution,i=s.p.selection.indicators.find((i:any)=>i.definitionId==='native.footprint');s.p.changeIndicator(i.instanceId,{visible:false},'render');});
 await expect.poll(()=>page.evaluate(()=>(window as any).__totalsExecution.p.engine.displayMode)).toBe('candle');await expect.poll(()=>page.evaluate(()=>(window as any).__totalsExecution.p.engine.footprintTotalsDiagnostics()[0].statsBars)).toBeGreaterThan(0);
 expect(errors).toEqual([]);
});
