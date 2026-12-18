import { test, expect } from '@playwright/test';
import { addIndicator } from './indicator-actions';
import { selectChartInterval } from './interval-actions';
test('Liquidation Map persists settings, hides the primitive, and disposes its view', async ({ page }) => {
    page.on('pageerror', e => console.log('MAP PAGE ERROR', e.message));
    await page.goto('/?fixture=1');
    await page.waitForFunction(() => (window as any).__terminal?.panels.size > 0);
    const panel = page.locator('.candle-panel').first();
    await addIndicator(panel, 'Liquidation Map');
    await panel.getByRole('button', { name: 'Liquidation Map settings', exact: true }).click();
    const dialog = panel.getByRole('dialog', { name: 'Liquidation Map settings' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Price grouping (native quote)', { exact: true }).fill('250');
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await expect(dialog).toBeHidden();
    const settings = await page.evaluate(() => [...(window as any).__terminal.panels.values()][0].diagnostics().series.indicators.find((i: any) => i.definitionId === 'native.liquidation-map').settings);
    expect(settings.priceWidth).toBe(250);
    await panel.getByRole('button', { name: 'Hide Liquidation Map', exact: true }).click();
    expect(await page.evaluate(() => Boolean([...(window as any).__terminal.panels.values()][0].liquidationMapView))).toBe(false);
    await panel.getByRole('button', { name: 'Show Liquidation Map', exact: true }).click();
    await panel.getByRole('button', { name: 'Remove Liquidation Map', exact: true }).click();
    await expect(panel.locator('[data-definition-id="native.liquidation-map"]')).toHaveCount(0);
    expect(await page.evaluate(() => Boolean([...(window as any).__terminal.panels.values()][0].liquidationMapView))).toBe(false);
});
test('compact hover distinguishes historical stock from the latest profile', async({page})=>{
 await page.goto('/?fixture=1');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
 const panel=page.locator('.candle-panel').first();
 const tree=panel.locator('.chart-objects-panel').getByRole('button',{name:'Close Object Tree',exact:true});
 if(await tree.isVisible())await tree.click();
 await addIndicator(panel,'Footprint Totals');await addIndicator(panel,'Liquidation Map');
 const target=await page.evaluate(()=>{
  const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView,c=p.engine.chart;
  clearTimeout(v.timer);v.subscription?.dispose();v.subscription=undefined;
  const plot=c.plotRect(c.primaryPaneIndex()),scale=c.panes()[c.primaryPaneIndex()].priceScale,range=scale.priceRange(),price=range.min+(range.max-range.min)*.04;
  const old=Math.floor(c.dataLayer.indexToTimeFloat(c.timeScale.xToIndex(plot.width*.5))*1000)-1000,latest=old+60000;
  const cell={freshUntil:Date.now()+120000,low:Math.floor(price/100)*100,high:Math.floor(price/100)*100+100,quantity:2,side:'long',venue:'hyperliquid',kind:'observed',scenario:'fixture',leverage:null,quote:'USD',nativePrice:price,modelVersion:'fixture-only',riskVersion:'fixture-only'};
  v.settings={...v.settings,minimum:0,profile:true,profileCrosshair:false};v.primitive.settings=v.settings;
  v.primitive.columns=[{at:old,availableAt:old,revision:1,cells:[cell],quality:['fixture-only']},{at:latest,availableAt:latest,revision:2,cells:[{...cell,quantity:3,leverage:25},{...cell,quantity:1,leverage:10}],quality:['fixture-only']}];v.primitive.update();
  // Leave the floating add-alert control at the right edge clear.
  return{profileX:plot.left+plot.width-30,mapX:plot.left+plot.width*.5,y:plot.top+scale.priceToY(price)};
 });
 const box=(await panel.locator('.chart-stage').boundingBox())!;
 await page.mouse.move(box.x+target.profileX,box.y+target.y);
 const profile=panel.locator('.liquidation-map-tooltip');
 await page.waitForTimeout(200);
 expect(await profile.isVisible()).toBe(false);
 await expect(profile).toBeVisible();
 await expect(profile.locator('div > *')).toHaveText(['Hyperliquid','4 BTC','10×','1','25×','3']);
 await expect(profile).toHaveClass(/net-positioning-tooltip/);
 await expect(profile).toHaveCSS('pointer-events','none');
 const bounds=await profile.boundingBox();const plot=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.engine.chart.plotRect(p.engine.chart.primaryPaneIndex());});
 expect(bounds!.y).toBeGreaterThanOrEqual(box.y+plot.top);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(box.y+plot.top+plot.height);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(box.x+plot.left+plot.width);
 await page.screenshot({path:'/tmp/iq-liquidation-map-tooltip.png'});
 await page.mouse.move(box.x+target.mapX,box.y+target.y);
 await expect(profile).toBeHidden();
 await expect(profile).toBeVisible();
 await expect(profile).toHaveText('Hyperliquid2 BTC');
 const settings=panel.getByRole('button',{name:'Liquidation Map settings',exact:true});
 await settings.hover();
 await expect(profile).toBeHidden();
 await page.waitForTimeout(550);
 expect(await profile.isVisible()).toBe(false);
 // A pending hover must also be cancelled when entering another indicator.
 await page.mouse.move(box.x+target.profileX,box.y+target.y);
 const totals=panel.getByRole('button',{name:'Footprint Totals settings',exact:true});
 await totals.hover();
 await page.waitForTimeout(550);
 expect(await profile.isVisible()).toBe(false);
 await totals.click();
 await expect(panel.getByRole('dialog',{name:'Footprint Totals settings'})).toBeVisible();
 await page.keyboard.press('Escape');
 await settings.click();
 await expect(panel.getByRole('dialog',{name:'Liquidation Map settings'})).toBeVisible();
});

test('Liquidation Map exposure snapshots project onto custom-time candles',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
 const panel=page.locator('.candle-panel').first();await selectChartInterval(panel,'20m');await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toHaveText('20m ▾');await addIndicator(panel,'Liquidation Map');
 const target=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView,c=p.engine.chart;if(!v)throw Error('Custom-time chart did not mount Liquidation Map');clearTimeout(v.timer);v.subscription?.dispose();v.subscription=undefined;const plot=c.plotRect(c.primaryPaneIndex()),scale=c.panes()[c.primaryPaneIndex()].priceScale,range=scale.priceRange(),price=range.min+(range.max-range.min)*.04,at=Math.floor(c.dataLayer.indexToTimeFloat(c.timeScale.xToIndex(plot.width*.5))*1000),cell={freshUntil:Date.now()+120000,low:Math.floor(price/100)*100,high:Math.floor(price/100)*100+100,quantity:2,side:'long',venue:'hyperliquid',kind:'observed',scenario:'fixture',leverage:null,quote:'USD',nativePrice:price,modelVersion:'fixture-only',riskVersion:'fixture-only'};v.settings={...v.settings,minimum:0,profile:false,profileCrosshair:false,includeUnknownLeverage:true};v.primitive.settings=v.settings;v.primitive.columns=[{at,availableAt:at,validUntil:at+120000,resolution:60000,revision:1,cells:[cell],quality:['fixture-only']}];v.primitive.profile=undefined;v.primitive.update();return{mapX:plot.left+plot.width*.5,y:plot.top+scale.priceToY(price),columns:v.diagnostics().columns,aggregation:p.selection.aggregation};});
 expect(target.aggregation).toMatchObject({kind:'time',period:20,unit:'minute'});expect(target.columns).toBe(1);const box=(await panel.locator('.chart-stage').boundingBox())!;await page.mouse.move(box.x+target.mapX,box.y+target.y);await expect(panel.locator('.liquidation-map-tooltip')).toHaveText('Hyperliquid2 BTC');expect(errors).toEqual([]);
});

test('explicit fixture shows a loading message until the first shared-worker response arrives',async({page})=>{
 let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/market-data/v1/liquidation-map/tiles?**',async route=>{
  await gate;const u=new URL(route.request().url());
  await route.fulfill({json:{version:1,semantics:'conditional-exposure',columns:[],sources:[],head:1,next:null,from:Number(u.searchParams.get('from')),to:Number(u.searchParams.get('to')),resolution:Number(u.searchParams.get('resolution')),priceWidth:100,asOf:Date.now()}});
 });
 try{
  await page.goto('/?fixture=1');await page.waitForFunction(()=>(window as any).__terminal?.panels.size>0);
  // Exercise the v1 model on Hyperliquid. Binance defaults to the OI route on staging.
 const panel=page.locator('.candle-panel').nth(1);await addIndicator(panel,'Liquidation Map');
  const status=panel.locator('.liquidation-map-status');await expect(status).toContainText('Loading Liquidation Map');await expect(status).toBeVisible();await page.screenshot({path:'/tmp/iq-map-loading-message.png'});
  release();await expect(status).toHaveText('No Liquidation Map data available in this view');await expect(status).toBeVisible();
 }finally{release();}
});

test('journal-generated fixture ends at native crossing and stays ended after rebound and browser reload',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('basis.theme.v1','terminal'));
 const {readFile}=await import('node:fs/promises');const replay=JSON.parse(await readFile(new URL('../fixtures/liquidation-map-retirement.json',import.meta.url),'utf8'));
 expect(replay.fixtureOnly).toBe(true);expect(replay.reloadedCohorts).toBe(0);expect(replay.retiredLong).toBe(1);
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const install=async(stage:'before'|'rebound')=>{
  await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
  const panel=page.locator('.candle-panel').first();if(!await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).count())await addIndicator(panel,'Liquidation Map');
  return page.evaluate(({replay,stage})=>{
   const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView,c=p.engine.chart;clearTimeout(v.timer);v.subscription?.dispose();v.subscription=undefined;
   c.timeScale.setBarSpacing(60);c.timeScale.setRightOffset(0);const last=c.dataLayer.indexToTimeFloat(c.dataLayer.length-3)*1000;
   const scale=c.panes()[c.primaryPaneIndex()].priceScale,range=JSON.parse(sessionStorage.getItem('iq-map-replay-range')??JSON.stringify(scale.priceRange()));sessionStorage.setItem('iq-map-replay-range',JSON.stringify(range));scale.setAutoScale(false);scale.setFixedRange(range);const low=Math.floor((range.min+(range.max-range.min)*.25)/5)*5;
   const columns=(stage==='before'?replay.columns.slice(0,1):replay.columns).map((col:any)=>({...col,at:last+col.at-replay.base,availableAt:last+col.availableAt-replay.base,validUntil:stage==='before'?undefined:col.validUntil===undefined?undefined:last+col.validUntil-replay.base,cells:col.cells.map((cell:any)=>({...cell,low,high:low+5,nativePrice:low,freshUntil:Date.now()+120000,markSourceTime:Date.now()}))}));
   v.settings={...v.settings,minimum:0,leverage:[10],profile:false,opacity:1,resolution:240000,priceWidth:5,fixedMaximum:1};v.primitive.settings=v.settings;v.primitive.columns=columns;v.primitive.profile={...columns.at(-1),cells:[]};v.primitive.geometry=undefined;v.primitive.update();
   v.status.textContent='EXPLICIT JOURNAL REPLAY FIXTURE · native mark 100 → 89 at +50s → 101 at +150s · conserved unknown inventory';
   return{last,until:columns[0].validUntil,cells:columns.map((c:any)=>c.cells.length)};
  },{replay,stage});
 };
 await page.goto('/?fixture=1');const before=await install('before');expect(before.cells).toEqual([1]);
 await page.waitForTimeout(100);await page.screenshot({path:'/tmp/iq-map-retirement-before.png'});
 const after=await install('rebound');expect(after.until).toBe(after.last+50000);expect(after.cells).toEqual([1,0,0]);
 await page.waitForTimeout(100);await page.screenshot({path:'/tmp/iq-map-retirement-rebound.png'});
 await page.reload();const restored=await install('rebound');expect(restored.until).toBe(restored.last+50000);expect(restored.cells).toEqual([1,0,0]);
 await page.waitForTimeout(100);await page.screenshot({path:'/tmp/iq-map-retirement-reload.png'});expect(errors).toEqual([]);
});

test('map waits for candle times and recovers after a future-only viewport',async({page})=>{
 await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>(window as any).__terminal?.stats().panels[0]?.bars>0);
 await page.evaluate(()=>{
  const terminal=(window as any).__terminal,p=[...terminal.panels.values()][0] as any;
  p.release?.();p.release=undefined;
  (window as any).__mapHostCandles=p.candles;
  p.candles=[];p.engine.setSnapshot([],false);
  const stats=(window as any).__mapRequests={subscribed:0,updated:0,disposed:0};
  terminal.feed.subscribeLiquidationMap=()=>{stats.subscribed++;return {update:()=>stats.updated++,dispose:()=>stats.disposed++};};
 });
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Liquidation Map');
 const status=panel.locator('.liquidation-map-status');
 await expect(status).toHaveText('Waiting for chart candles before loading Liquidation Map…');
 expect(await page.evaluate(()=>(window as any).__mapRequests.subscribed)).toBe(0);
 await page.evaluate(()=>{
  const p=[...(window as any).__terminal.panels.values()][0] as any;
  p.candles=(window as any).__mapHostCandles;p.engine.setSnapshot(p.candles,false);p.engine.resetView();
 });
 await expect.poll(()=>page.evaluate(()=>(window as any).__mapRequests.subscribed)).toBe(1);
 await page.evaluate(()=>{
  const p=[...(window as any).__terminal.panels.values()][0] as any,now=Date.now();
  p.engine.restoreHistoryTimeRange({from:now+3*3600000,to:now+4*3600000});
 });
 await expect(status).toHaveText('No recorded Liquidation Map history in this viewport');
 expect(await page.evaluate(()=>(window as any).__mapRequests.disposed)).toBe(1);
 await page.evaluate(()=>([...(window as any).__terminal.panels.values()][0] as any).engine.resetView());
 await expect.poll(()=>page.evaluate(()=>(window as any).__mapRequests.subscribed)).toBe(2);
 await expect(status).not.toContainText('Missing');
});

test('validated map history appears before a stalled later page completes',async({page})=>{
 let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/market-data/v1/liquidation-map/tiles?**',async route=>{
  const u=new URL(route.request().url()),after=Number(u.searchParams.get('after'));
  if(after)await gate;
  const from=Number(u.searchParams.get('from')),to=Number(u.searchParams.get('to'));
  await route.fulfill({json:{version:1,historyVersion:2,semantics:'conditional-exposure',from,to,resolution:Number(u.searchParams.get('resolution')),priceWidth:100,asOf:Date.now(),head:10,next:after?null:5,sources:[],columns:[{at:from,availableAt:from,revision:1,validUntil:to,quality:['fixture-only'],cells:[{low:60000,high:60100,quantity:2,side:'long',venue:'hyperliquid',kind:'observed',scenario:'fixture',leverage:null,quote:'USD',nativePrice:60050,modelVersion:'fixture-only',riskVersion:'fixture-only'}]}]}});
 });
 try{
  await page.goto('/?fixture=1');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.diagnostics().bars>20));
  // Exercise the v1 model on Hyperliquid. Binance defaults to the OI route on staging.
 const panel=page.locator('.candle-panel').nth(1);await addIndicator(panel,'Liquidation Map');
  await expect(panel.locator('.liquidation-map-status')).toHaveText('Loading remaining history…');
  expect(await page.evaluate(()=>[...(window as any).__terminal.panels.values()][1].liquidationMapView.diagnostics().columns)).toBeGreaterThan(0);
  release();await expect(panel.locator('.liquidation-map-status')).toBeHidden();
 }finally{release();}
});

test('limited history is labelled as partial rather than complete or still loading',async({page})=>{
 await page.route('**/market-data/v1/liquidation-map/tiles?**',async route=>{
  const u=new URL(route.request().url()),from=Number(u.searchParams.get('from')),to=Number(u.searchParams.get('to'));
  await route.fulfill({json:{version:1,historyLimited:true,semantics:'conditional-exposure',from,to,resolution:Number(u.searchParams.get('resolution')),priceWidth:100,asOf:Date.now(),head:10,next:null,sources:[],columns:[{at:from,availableAt:from,revision:1,quality:['fixture-only'],cells:[]}]}});
 });
 await page.goto('/?fixture=1');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.diagnostics().bars>20));
 // Exercise the v1 model on Hyperliquid. Binance defaults to the OI route on staging.
 const panel=page.locator('.candle-panel').nth(1);await addIndicator(panel,'Liquidation Map');
 await expect(panel.locator('.liquidation-map-status')).toContainText('Partial history');
 await expect(panel.locator('.liquidation-map-status')).toContainText('history capacity');
 await expect(panel.locator('.liquidation-map-status')).toBeVisible();
});

test('timeframe changes hold stream-only candles until history settles and preserve live revisions',async({page})=>{
 await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
 const panel=page.locator('.candle-panel').first();
 await addIndicator(panel,'Liquidation Map');
 await page.evaluate(()=>{
  const w=window as any,p=[...w.__terminal.panels.values()][0];
  const subscribe=p.feed.subscribe.bind(p.feed);
  p.feed.subscribe=(id:string,series:any,receive:any,...args:any[])=>{
   if(id!==p.params.api.id)return subscribe(id,series,receive,...args);
   const step=series.interval==='1h'?3600000:900000,now=Math.floor(Date.now()/step)*step;
   const candle={t:now,o:100,h:105,l:95,c:101,v:2,revision:1,closed:false};
   const status=(state:string)=>receive({type:'status',status:{state:'live',message:'fixture',lastUpdate:Date.now(),nativeHistory:{state,loadedBars:p.candles.length}}});
   status('loading');
   receive({type:'snapshot',merge:true,candles:[candle],nativeVersion:{stream:1}});
   receive({type:'patch',candles:[{...candle,c:104,revision:2}],nativeVersion:{stream:2}});
   status('loading');
   w.finishMapHistory=(success:boolean)=>{
    if(success)receive({type:'snapshot',merge:true,candles:[{...candle,t:now-step,closed:true},candle],nativeVersion:{stream:0,request:1}});
    status(success?'ready':'failed');
   };
   return ()=>{};
  };
 });
 const loader=panel.locator('.pane-data-state[data-instance-id="@price"]');
 const closes=()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].engine.series.getData().map((b:any)=>b.close));
 for(const interval of ['1h','15m']){
  await selectChartInterval(panel,interval);
  await expect(loader).toBeVisible();
  await expect(loader).toHaveAttribute('aria-busy','true');
  expect(await page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].liquidationMapView.series.interval)).toBe(interval);
  expect(await closes()).toEqual([]);
  await page.evaluate(ok=>(window as any).finishMapHistory(ok),interval==='1h');
  await expect(loader).toBeHidden();
  expect(await closes()).toEqual(interval==='1h'?[101,104]:[104]);
 }
});

test('estimated OI scaling preserves original overrides and persists fixed and rolling separately',async({page})=>{
 await page.goto('/?fixture=1');
 const panel=page.locator('.candle-panel').first();
 await addIndicator(panel,'Liquidation Map');
 const open=()=>panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Liquidation Map settings'});
 const style=()=>dialog.getByRole('tab',{name:'Style',exact:true}).click();
 const scaling=dialog.getByLabel('Heatmap scaling',{exact:true});
 const ok=()=>dialog.getByRole('button',{name:'OK',exact:true}).click();
 await open();
 await dialog.getByLabel('Model type',{exact:true}).selectOption('estimated-oi');
 await style();
 await expect(scaling).toHaveValue('adaptive');
 await scaling.selectOption('fixed');
 await expect(dialog.getByRole("textbox",{name:/^Colour maximum \(/})).toBeVisible();
 await ok();
 await open();await style();
 await expect(scaling).toHaveValue('fixed');
 await scaling.selectOption('rolling');await ok();
 await open();await style();
 await expect(scaling).toHaveValue('rolling');
 await scaling.selectOption('adaptive');
 await expect(dialog.getByLabel('Fixed colour maximum (0 = automatic)',{exact:true})).toBeVisible();
 await ok();
});
