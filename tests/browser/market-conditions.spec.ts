import {selectChartInterval} from './interval-actions';
import { installDepthFixture } from './depth-fixture';
import { expect,test } from '@playwright/test';
import { addIndicator, chooseChartMarket, expectHeatmapLiveQuiet, setFootprint } from './indicator-actions';
import {executionFixtureResponse} from '../fixtures/execution-aggregation';
import {conditionsSettings,DEFAULT_CONDITIONS} from '../../src/market-conditions/settings';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
test('Market Conditions switches modes in one native pane and persists configuration',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1');await page.setViewportSize({width:1920,height:1080});
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Market Conditions');
 const surface=panel.locator('.market-conditions-surface'),summary=surface.locator('.market-conditions-summary');
 await expect(summary).toContainText('VOL:');await expect(summary).toContainText('TRADEABILITY:');await expect(summary).not.toContainText('WARMING');
 const pane=await surface.evaluate(el=>{const parent=el.parentElement!;parent.dataset.conditionsTest='same-pane';return parent.dataset.conditionsTest;});expect(pane).toBe('same-pane');
 await surface.getByLabel('Market Conditions display mode').selectOption('detailed');
 await expect(surface).toHaveAttribute('data-mode','detailed');await expect(page.locator('[data-conditions-test="same-pane"] .market-conditions-surface')).toHaveCount(1);
 await surface.getByRole('button',{name:'Market Conditions settings',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Market Conditions settings',exact:true});const hvEnabled=dialog.getByLabel('HV Enabled',{exact:true});await hvEnabled.scrollIntoViewIfNeeded();await hvEnabled.check();await dialog.getByRole('tab',{name:'Style',exact:true}).click();for(const label of ['Plot ATR','Plot BBW','Plot HV']){const control=dialog.getByLabel(label,{exact:true});await control.scrollIntoViewIfNeeded();await control.check();}await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].diagnostics().marketConditions.timeframes[0]?.latest?.hv?.['20'])).toBeGreaterThan(0);
 const axes=await page.evaluate(()=>{const view=([...(window as any).__terminal.panels.values()][0] as any).conditionsView;const hv=view.series.get('hv:20');return {separate:hv.priceScale()!==view.anchor.priceScale(),range:view.anchor.priceScale().priceRange(),last:hv.getData().at(-1)?.close};});
 expect(axes.separate).toBe(true);expect(axes.range).toEqual({min:0,max:100});expect(axes.last).toBeGreaterThan(0);
 await surface.getByLabel('Market Conditions display mode').selectOption('dashboard');
 await expect(surface.locator('tbody tr')).toHaveCount(6);await expect(surface.locator('tbody')).toContainText('1d');await expect(surface.locator('tbody')).not.toContainText('WARMING');
 await surface.getByRole('button',{name:'Inspect 4h Market Conditions'}).click();await expect(surface.locator('.market-conditions-detail')).toContainText('4h');
 await surface.getByRole('button',{name:'Market Conditions settings',exact:true}).click();await dialog.getByRole('tab',{name:'Inputs',exact:true}).click();for(const timeframe of ['30m','1h','4h'])await dialog.getByLabel(timeframe,{exact:true}).uncheck();await dialog.getByRole('group',{name:'Alerts'}).getByLabel('extreme',{exact:true}).check();await dialog.getByRole('tab',{name:'Style',exact:true}).click();await dialog.getByLabel('Density',{exact:true}).selectOption('detailed');await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await expect(surface.locator('tbody tr')).toHaveCount(3);await expect(surface.locator('tbody tr').first()).toHaveAttribute('data-timeframe','5m');await expect(surface.locator('tbody tr').last()).toHaveAttribute('data-timeframe','1d');
 await page.reload();await expect.poll(()=>page.evaluate(()=>(window as any).__terminal?.workspaces?.active?.name),{timeout:30000}).toBe('Main Workspace');const restored=page.locator('.market-conditions-surface');await expect(restored).toHaveAttribute('data-mode','dashboard');await expect(restored).toHaveAttribute('data-density','detailed');await expect(restored.locator('tbody tr')).toHaveCount(3);
 await restored.getByLabel('Market Conditions component').selectOption('volatility');await expect(restored.locator('.market-conditions-summary')).not.toContainText('TRADEABILITY:');
 await restored.getByLabel('Market Conditions component').selectOption('tradeability');await expect(restored.locator('.market-conditions-summary')).not.toContainText('VOL:');
 await selectChartInterval(page.locator('.candle-panel').first(),'5m');
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].diagnostics().marketConditions.timeframes[0]?.interval)).toBe('5m');
 await chooseChartMarket(page.locator('.candle-panel').first(),'Hyperliquid · BTC Perp');
 await expect(restored).toHaveAttribute('aria-label',/Hyperliquid/);await expect(restored).toHaveAttribute('data-mode','dashboard');
 await restored.getByRole('button',{name:'Market Conditions settings',exact:true}).click();await dialog.getByRole('tab',{name:'Inputs',exact:true}).click();await expect(dialog.getByRole('group',{name:'Alerts'}).getByLabel('extreme',{exact:true})).toBeChecked();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 expect(errors).toEqual([]);
});
test('two charts share same calculations and native pane removal releases consumers',async({page})=>{
 test.setTimeout(60000);await page.goto('/?fixture=1');
 const panels=page.locator('.candle-panel');await addIndicator(panels.nth(0),'Market Conditions');await addIndicator(panels.nth(1),'Market Conditions');
 // Bind the second indicator to the same explicit BTC venue without changing its host chart.
 const second=panels.nth(1).locator('.market-conditions-surface');await second.getByRole('button',{name:'Market Conditions settings',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Market Conditions settings',exact:true});await dialog.getByLabel('Source',{exact:true}).selectOption('binance:perpetual');await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].diagnostics().marketConditions.calculations.find((c:any)=>c.consumers===2)?.consumers)).toBe(2);
 const row=panels.nth(1).locator('.active-indicator[data-definition-id="native.market-conditions"]');
 await row.getByRole('button',{name:'Hide Market Conditions',exact:true}).click();await expect(second).toHaveCount(0);
 await row.getByRole('button',{name:'Market Conditions settings',exact:true}).click();await expect(dialog).toBeVisible();await expect(dialog.getByLabel('Source',{exact:true})).toHaveValue('binance:perpetual');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 await row.getByRole('button',{name:'Show Market Conditions',exact:true}).click();await expect(second).toHaveCount(1);
 await row.locator('[data-indicator-action="remove"]').click();await expect(second).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].diagnostics().marketConditions.calculations[0]?.consumers)).toBe(1);
});

test('Market Conditions coexists with Footprint, Totals and Heatmap on the shared chart',async({page})=>{
 test.setTimeout(60000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await installDepthFixture(page);await page.setViewportSize({width:1920,height:1080});
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Market Conditions');await expect(panel.locator('.market-conditions-summary')).not.toContainText('WARMING');
 await page.evaluate(()=>{
  const terminal=(window as any).__terminal,p=[...terminal.panels.values()][0] as any;
  const candles=p.candles.slice(-10);
  terminal.feed.subscribeFootprint=(_id:string,series:any,rowSize:number,callback:any)=>{
   const timer=setTimeout(()=>{const now=Date.now();callback({type:'footprint-snapshot',key:'explicit-coexistence-fixture',ids:[_id],generation:1,batchId:1,retentionStart:candles[0].t/1000,
    bars:candles.map((c:any)=>({time:c.t/1000,rowSize,revision:1,open:c.o,high:c.h,low:c.l,close:c.c,cells:[{price:Math.floor(c.c/rowSize)*rowSize,bidVol:2,askVol:3,bidNotional:2*c.c,askNotional:3*c.c}],delta:1,minDelta:0,maxDelta:1,source:'binance-usdm-aggtrade',granularity:'aggregate-trade',coverage:'partial',gapBefore:false,aggregateRecordCount:1})),
    status:{state:'live',message:'Explicit coexistence fixture',lastUpdate:now,tickSize:.1,rowSize,collectionStartedAt:now,coverage:'partial',outages:0,capacityDrops:0,unknownSideRecords:0,unknownSideVolume:0,lateRecords:0}});},30);
   return()=>clearTimeout(timer);
  };
 });
 await setFootprint(panel,true);await addIndicator(panel,'Footprint Totals');await addIndicator(panel,'Order-book Heatmap');
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].diagnostics().footprint.bars)).toBeGreaterThan(0);
 await expectHeatmapLiveQuiet(panel);await expect(panel.locator('.pane-indicator-host .active-indicator[data-definition-id="native.footprint-totals"]')).toHaveCount(1);
 await expect(panel.locator('.market-conditions-summary')).toContainText('TRADEABILITY:');await expect(panel.locator('.market-conditions-summary')).not.toContainText('WARMING');
 expect(errors).toEqual([]);
});

test('Market Conditions follows custom time candles and their exact bucket ends',async({page})=>{
 test.setTimeout(60000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.candles.length>100);
 const panel=page.locator('.candle-panel').first();await panel.getByRole('button',{name:'Choose interval',exact:true}).click();const intervalDialog=page.getByRole('dialog',{name:'Candle interval',exact:true});await intervalDialog.getByRole('button',{name:'Add custom interval',exact:true}).click();await intervalDialog.getByLabel('Preset name',{exact:true}).fill('Seven minutes');await intervalDialog.getByLabel('Period',{exact:true}).fill('7');await intervalDialog.getByLabel('Time unit',{exact:true}).selectOption('minute');await intervalDialog.getByRole('button',{name:'Save interval preset',exact:true}).click();await intervalDialog.getByRole('button',{name:'Select 7m',exact:true}).click();
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0];return p.candles.length>100&&p.candles.every((c:any)=>c.aggregationEndMs-c.t===420000);});
 const wallRange=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0],step=7*60000,base=Math.floor(Date.UTC(2026,0,1)/step)*step;return p.orderWallsRange(base+3*60000,base+18*60000);});
 const rangeBase=Math.floor(Date.UTC(2026,0,1)/(7*60000))*7*60000;expect(wallRange).toEqual({from:rangeBase-7*60000,to:rangeBase+28*60000});
 await addIndicator(panel,'Market Conditions');const surface=panel.locator('.market-conditions-surface');
 await expect(surface).toHaveAttribute('aria-label',/7m/);
 await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0],frame=p.diagnostics().marketConditions.timeframes[0],point=frame?.latest,candle=p.candles.find((value:any)=>value.t===point?.t);return {label:frame?.label,aggregation:frame?.aggregation,endMs:point?.endMs,matches:Boolean(candle&&candle.aggregationEndMs===point.endMs),step:point?.endMs-point?.t};}),{timeout:15000}).toMatchObject({label:'7m',aggregation:{version:1,kind:'time',period:7,unit:'minute'},matches:true,step:420000});
 expect(errors).toEqual([]);
});

test('Market Conditions preserves same-timestamp TRev candles on the event axis',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 const now=Date.now(),from=now-10000,trades=Array.from({length:120},(_,i)=>{const price=i%2?'106':'100';return {id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs:now-1000,price,quantity:'0.1',quoteNotional:(Number(price)*.1).toFixed(1),side:i%2?'sell' as const:'buy' as const};}),response=executionFixtureResponse({from,to:now+5000,now,trades});
 await page.evaluate((response)=>{const terminal=(window as any).__terminal,p=[...terminal.panels.values()].find((x:any)=>x.selection.venue==='binance');terminal.feed.send({type:'execution-aggregation-fixture',response});p.select({venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation});},response);
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');return p?.candles.length>30&&p.engine.candleDomainDiagnostics().kind==='event';});
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Market Conditions');const surface=panel.locator('.market-conditions-surface');
 const settings=conditionsSettings({...DEFAULT_CONDITIONS,mode:'detailed',plotEr:true,hvEnabled:true,hvPeriods:[2],atrPeriod:3,atrLookback:20,bbwPeriod:3,bbwLookback:20,erPeriod:3,chopPeriod:3,regimeConfirmation:1,expansionWindow:1,exitLookback:1});
 await page.evaluate((settings)=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');p.conditionsView.configure(settings,p.selection);},settings);
 await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');return p.diagnostics().marketConditions.timeframes[0]?.latest?.count;})).toBeGreaterThan(30);
 // The event line is published by the conditions view's scheduled draw; wait for
 // that draw before comparing its coordinate with the primary chart axis.
 await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal'),axis=p.engine.series.getData().map((bar:any)=>bar.time),er=p.conditionsView.series.get('er')?.getData()??[];return er.at(-1)?.time===axis.at(-1);})).toBe(true);
 const result=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal'),point=p.diagnostics().marketConditions.timeframes[0].latest,axis=p.engine.series.getData().map((bar:any)=>bar.time),er=p.conditionsView.series.get('er')?.getData()??[];return {bars:p.candles.length,uniqueOpenTimes:new Set(p.candles.map((c:any)=>c.t)).size,uniqueIds:new Set(p.candles.map((c:any)=>c.aggregationId)).size,latest:{identity:point.identity,order:point.order,axis:point.axis,t:point.t,endMs:point.endMs,count:point.count,ready:point.ready},chartAxisLast:axis.at(-1),eventLineLast:er.at(-1)?.time,renderer:p.engine.backend};});
 expect(result.uniqueOpenTimes).toBe(1);expect(result.uniqueIds).toBe(result.bars);expect(result.latest).toMatchObject({identity:expect.any(String),order:result.bars-1,axis:result.bars,count:result.bars,ready:true});expect(result.eventLineLast).toBe(result.chartAxisLast);
 await expect(surface).toHaveAttribute('aria-label',/TR/);expect(errors).toEqual([]);
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});await writeFile('artifacts/candle-aggregation-r1/market-conditions-trev-fixture-2026-12-09.json',JSON.stringify({evidence:'Explicit development fixture through execution worker, event candle domain and Market Conditions pane; deterministic integration only, not genuine venue acceptance or performance measurement',clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),clientWorkingTreeDirty:execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim().length>0,platform:process.arch,...result,browserErrors:errors},null,2));
});
