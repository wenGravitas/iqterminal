import {selectChartInterval} from './interval-actions';
import{heatmapCoverage}from'../../src/liquidation-map/tile-coverage';
import{test,expect,foregroundSelected,navigationFrames}from'./heatmap-r1-test';import{writeFile}from'node:fs/promises';import{addIndicator}from'./indicator-actions';
/** Real data, fixed viewport. Application setup is not included in load timings.
 * Historical requests are distinguished from the independent current profile. */
test('OI real history, cached navigation and workspace reopening',async({page})=>{
 test.skip(process.env.IQ_HEATMAP_FIXED!=='1','Requires explicit real-data fixed-range acceptance');
 const days=Number(process.env.IQ_HEATMAP_DAYS??1);if(![.5,1,7,30].includes(days))throw Error('Unsupported acceptance duration');
 const interval='5m',minimumBars=144;
 const name=process.env.IQ_HEATMAP_ARTIFACT??'fixed-24h';if(!/^[a-z0-9-]+$/.test(name))throw Error('Invalid artifact name');
 await page.addInitScript(()=>localStorage.setItem('basis.theme.v1','dark'));
 await page.goto('/');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
 let panel=page.locator('.candle-panel').first();await selectChartInterval(panel,interval);
 await page.waitForFunction(({interval,minimumBars})=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.diagnostics().series.interval===interval&&p.diagnostics().bars>=minimumBars;},{interval,minimumBars},{timeout:60000});
 await addIndicator(panel,'Liquidation Map');await panel.getByRole('button',{name:'Hide Liquidation Map',exact:true}).click();await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();
 const dialog=panel.getByRole('dialog',{name:'Liquidation Map settings'});
 await dialog.getByLabel('Model type',{exact:true}).selectOption('estimated-oi');
 await dialog.getByLabel('Price grouping (native quote)',{exact:true}).fill('25');
 await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await expect(dialog).toBeHidden();
 await page.evaluate(()=>(window as any).__terminal.workspaces.saveCurrent(true));
 const cdp=await page.context().newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});await page.reload();
 await page.waitForFunction(minimumBars=>{const p=[...(window as any).__terminal?.panels.values()??[]][0] as any;return p?.diagnostics().bars>=minimumBars&&p.selection.indicators.some((item:any)=>item.definitionId==='native.liquidation-map'&&!item.visible&&item.settings.resolution===300000&&item.settings.model==='estimated-oi');},minimumBars,{timeout:60000});
 panel=page.locator('.candle-panel').first();await expect(panel.getByRole('button',{name:'Show Liquidation Map',exact:true})).toBeVisible();
 const requests:any[]=[],responses:any[]=[];page.on('request',r=>{if(r.url().includes('/v2/liquidation-map/')&&!r.url().includes('/profile'))requests.push({url:r.url(),at:Date.now()});});page.on('response',async r=>{if(r.url().includes('/liquidation-map/')){const sizes=await r.request().sizes().catch(()=>undefined);responses.push({url:r.url(),status:r.status(),sizes,timing:r.request().timing(),server:r.headers()['server-timing']});}});
 const healthResponse=await page.request.get('/market-data/v2/liquidation-map/oi/health');expect(healthResponse.ok(),`OI health HTTP ${healthResponse.status()}`).toBe(true);const health=await healthResponse.json();
 const fixedTo=process.env.IQ_HEATMAP_TO_MS===undefined?Math.floor((health.through-300000)/300000)*300000:Number(process.env.IQ_HEATMAP_TO_MS);
 if(!Number.isSafeInteger(fixedTo)||fixedTo<=0||fixedTo%300000||fixedTo>health.through)throw Error('Requested fixed range is beyond committed history');
 // Load genuine price history before fixing chart indices. Otherwise a later
 // candle prepend shifts those indices and navigation measures a different day.
 const priceWindow={to:fixedTo,from:fixedTo-days*86400000};
 await page.evaluate(({from,to})=>{const p=[...(window as any).__terminal.panels.values()][0] as any;
  // Use the same retained time-range demand as workspace restoration. A manual
  // worker request alone is cancelled by the chart's narrower automatic demand.
  p.pendingHistoryView={from,to};p.engine.restoreHistoryTimeRange({from,to});p.requestNativeCandleViewport();
 },priceWindow);
 try{await page.waitForFunction(({from,to})=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.candles.some((b:any)=>b.t<=from)&&p.candles.some((b:any)=>b.t>=to);},priceWindow,{timeout:60000});}
 catch(error){const native=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return{first:p.candles[0]?.t,last:p.candles.at(-1)?.t,count:p.candles.length,status:p.status,view:p.engine.visibleTimeRange()};});await writeFile(`artifacts/liquidation-heatmap-r2/${name}-setup-failure.json`,JSON.stringify({priceWindow,native},null,2));throw error;}
 const fixed=await page.evaluate(({to,days})=>{
  const p=[...(window as any).__terminal.panels.values()][0] as any,c=p.engine.chart,from=to-days*86400000;
  const bars=p.candles.filter((b:any)=>b.t>=from&&b.t<=to),prices=bars.length?{min:Math.min(...bars.map((b:any)=>b.l)),max:Math.max(...bars.map((b:any)=>b.h))}:c.panes()[0].priceScale.priceRange(),pad=(prices.max-prices.min)*.1;
  c.setAutoScale(false);c.panes()[c.primaryPaneIndex()].priceScale.setPriceRange({min:prices.min-pad,max:prices.max+pad});const range={from:c.dataLayer.timeToIndexFloat(from/1000),to:c.dataLayer.timeToIndexFloat(to/1000)};p.engine.setRange(range);
  return{from,to,range,prices:c.panes()[c.primaryPaneIndex()].priceScale.priceRange(),bars:bars.length};
 },{to:fixedTo,days});
 const bareFrames=foregroundSelected()?await navigationFrames(page,fixed.range):undefined;if(bareFrames)await page.evaluate(r=>([...(window as any).__terminal.panels.values()][0] as any).engine.setRange(r),fixed.range);
 await page.waitForTimeout(250);expect(requests).toHaveLength(0);
 const start=Date.now();await panel.getByRole('button',{name:'Show Liquidation Map',exact:true}).click();let cold:any,error:string|undefined;
 const capture=()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView,d=v.tileView;return{diagnostics:v.diagnostics(),status:v.status.textContent,requested:d?.requested,manifest:d?{dataset:d.manifest.dataset,generation:d.manifest.generation,resolution:d.manifest.resolution,priceWidth:d.manifest.priceWidth,through:d.manifest.through,coverage:d.manifest.coverage,qualityStates:d.manifest.qualityStates}:undefined,memory:(performance as any).memory?.usedJSHeapSize};});
 try{await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView;return v.tileView?.complete&&v.diagnostics().cells>0;},{},{timeout:60000});cold={elapsedMs:Date.now()-start,...await capture()};}catch(e){error=String(e);cold={elapsedMs:Date.now()-start,...await capture()};}
 const initialRequests=requests.length;
 let navigation:any,visual:any,warm:any;
 if(!error){
  if(process.env.IQ_HEATMAP_SCALING==='1'){
   const baseline=await capture(),startCount=requests.length;
   for(const mode of ['fixed','rolling','adaptive']){
    await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();
    const settings=panel.getByRole('dialog',{name:'Liquidation Map settings'});
    await settings.getByRole('tab',{name:'Style',exact:true}).click();
    await settings.getByLabel('Heatmap scaling',{exact:true}).selectOption(mode);
    await settings.getByRole('button',{name:'OK',exact:true}).click();
    await page.waitForTimeout(200);
    const current=await capture();
    expect(current.manifest).toEqual(baseline.manifest);
    expect(current.requested).toEqual(baseline.requested);
    expect(current.diagnostics.cells).toBeGreaterThan(0);
    if(mode==='adaptive')expect(current.diagnostics.cells).toBe(baseline.diagnostics.cells);
    expect(requests.length).toBe(startCount);
    console.log('Scale',mode,current.diagnostics.cells,'cells, zero additional history requests');
   }
  }
  const before=await capture(),count=requests.length;
  const frameIntervals=await navigationFrames(page,fixed.range);await page.waitForTimeout(200);navigation={requests:requests.length-count,frameIntervals,before,after:await capture()};
  await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();const settings=panel.getByRole('dialog',{name:'Liquidation Map settings'});await settings.getByRole('tab',{name:'Style',exact:true}).click();const visualStart=Date.now(),visualRequests=requests.length;await settings.getByLabel('Opacity',{exact:true}).fill('35');await settings.getByRole('button',{name:'OK',exact:true}).click();await page.waitForTimeout(200);visual={elapsedMs:Date.now()-visualStart,requests:requests.length-visualRequests};
  await panel.getByRole('button',{name:'Hide Liquidation Map',exact:true}).click();
  const original=await page.evaluate(()=>{const w=(window as any).__terminal.workspaces;w.saveCurrent(true);const id=w.active.id;w.create('Heatmap acceptance alternate',false);return id;});await page.waitForTimeout(100);
  const workspaceStart=Date.now();await page.evaluate(id=>(window as any).__terminal.workspaces.switchTo(id),original);
  await page.waitForFunction(minimumBars=>[...(window as any).__terminal.panels.values()][0]?.diagnostics().bars>=minimumBars,minimumBars,{timeout:30000});
  await page.evaluate(fixed=>{const p=[...(window as any).__terminal.panels.values()][0] as any,c=p.engine.chart;c.setAutoScale(false);c.panes()[c.primaryPaneIndex()].priceScale.setPriceRange(fixed.prices);p.engine.setRange({from:c.dataLayer.timeToIndexFloat(fixed.from/1000),to:c.dataLayer.timeToIndexFloat(fixed.to/1000)});},fixed);
  const workspaceReadyMs=Date.now()-workspaceStart,warmStart=Date.now(),warmRequests=requests.length;await panel.getByRole('button',{name:'Show Liquidation Map',exact:true}).click();
  try{await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p?.liquidationMapView?.tileView?.complete&&p.liquidationMapView.diagnostics().cells>0;},{},{timeout:30000});}catch(e){error=String(e);}
  warm={elapsedMs:Date.now()-warmStart,workspaceReadyMs,workspaceElapsedMs:Date.now()-workspaceStart,requests:requests.length-warmRequests,...await capture()};

 }
 const result={kind:'real-Pi-fixed-viewport-production-build',browser:foregroundSelected()?'sandboxed foreground Chromium on Pi':'sandboxed headless Chromium',httpCache:'disabled',data:'genuine staging; no fixtures; unrecorded intervals remain missing',days,interval,fixed,bareFrames,cold,initialRequests,navigation,visual,warm,error,requests,responses};await writeFile(`artifacts/liquidation-heatmap-r2/${name}.json`,JSON.stringify(result,null,2));await page.screenshot({path:`artifacts/liquidation-heatmap-r2/${name}.png`});console.log(JSON.stringify({fixed,cold:cold&&{elapsedMs:cold.elapsedMs,diagnostics:cold.diagnostics},initialRequests,navigation:navigation&&{requests:navigation.requests},visual,warm:warm&&{elapsedMs:warm.elapsedMs,requests:warm.requests,diagnostics:warm.diagnostics},error}));
 expect(error).toBeUndefined();expect(heatmapCoverage(cold.manifest,fixed.from,fixed.to).complete).toBe(true);expect(cold.manifest.resolution).toBeGreaterThanOrEqual(300000);expect(Math.abs(cold.requested.from-fixed.from)).toBeLessThan(1000);expect(Math.abs(cold.requested.to-fixed.to)).toBeLessThan(1000);expect(navigation.requests).toBe(0);expect(visual.requests).toBe(0);expect(warm.requests).toBe(0);expect(Math.abs(warm.requested.from-fixed.from)).toBeLessThan(1000);
});
