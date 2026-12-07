import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {selectChartInterval} from './interval-actions';
import {setFootprint} from './indicator-actions';
import {addWidget} from './footer-actions';
import {stagingClientEvidence} from './staging-evidence';

async function selectMarket(panel:import('@playwright/test').Locator,venue:string,product:string,query:string,id:string){
 await panel.getByRole('button',{name:'Chart market',exact:true}).click();
 const picker=panel.page().getByRole('dialog',{name:'Chart market',exact:true});
 await picker.getByRole('combobox',{name:'Venue',exact:true}).selectOption(venue);
 await picker.getByRole('combobox',{name:'Product',exact:true}).selectOption(product);
 await picker.getByRole('combobox',{name:'Search chart markets',exact:true}).fill(query);
 const row=picker.locator(`[data-market-id="${id}"] .chart-market-pick`);
 await expect(row).toBeVisible({timeout:90000});
 await row.click();
}

test('staging interval matrix measures Binance, Hyperliquid and Lighter',async({page})=>{
 test.skip(process.env.IQ_AGGREGATION_STAGING_ACCEPTANCE!=='1','Explicit genuine staging selection required');
 test.setTimeout(300000);
 const started=Date.now(),errors:string[]=[],transfers:Array<{path:string;status:number;requestBytes:number;responseBytes:number;contentLength:number;contentEncoding:string|null}>=[],transferTasks:Promise<void>[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('response',response=>{
  if(!response.url().includes('/market-data/'))return;
  transferTasks.push(response.request().sizes().then(size=>{transfers.push({path:new URL(response.url()).pathname,status:response.status(),requestBytes:size.requestHeadersSize+size.requestBodySize,responseBytes:size.responseHeadersSize+size.responseBodySize,contentLength:Number(response.headers()['content-length']??0),contentEncoding:response.headers()['content-encoding']??null});}).catch(()=>{}));
 });
 const cdp=await page.context().newCDPSession(page);await cdp.send('Performance.enable');
 const memory=async()=>{const result=await cdp.send('Performance.getMetrics');return Object.fromEntries(result.metrics.filter((m:any)=>['JSHeapUsedSize','JSHeapTotalSize','Nodes','LayoutCount','TaskDuration'].includes(m.name)).map((m:any)=>[m.name,m.value]));};
 await page.goto('/');
 await page.waitForFunction(()=>Boolean((window as any).__terminal));
 if(await page.locator('.candle-panel').count()===0)await addWidget(page,'Chart');
 let hyperliquidPanel=page.locator('.candle-panel').filter({has:page.getByRole('button',{name:'Chart market',exact:true}).filter({hasText:'Hyperliquid'})}).first();
 if(await hyperliquidPanel.count()===0){
  await addWidget(page,'Chart');
  hyperliquidPanel=page.locator('.candle-panel').last();
  await selectMarket(hyperliquidPanel,'hyperliquid','perpetual','BTC','hyperliquid:perpetual:BTC:USDC');
 }
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].filter((p:any)=>['binance','hyperliquid'].includes(p.selection.venue)).length===2&&[...(window as any).__terminal.panels.values()].filter((p:any)=>['binance','hyperliquid'].includes(p.selection.venue)).every((p:any)=>p.candles.length>100&&p.status.state==='live'),{},{timeout:90000});
 const nativeReadyMs=Date.now()-started,readiness=await page.evaluate(()=>[...(window as any).__terminal.panels.values()].filter((p:any)=>['binance','hyperliquid'].includes(p.selection.venue)).map((p:any)=>({venue:p.selection.venue,market:p.selection.market,nativeInterval:p.selection.interval,candles:p.candles.length,status:p.status.state}))),initialMemory=await memory();
 const cases:Array<Record<string,unknown>>=[];
 for(const venue of ['binance','hyperliquid'] as const){
  const panel=page.locator('.candle-panel').filter({has:page.getByRole('button',{name:'Chart market',exact:true}).filter({hasText:venue==='binance'?'Binance':'Hyperliquid'})}).first();
  const before=Date.now();await selectChartInterval(panel,'20m');
  await page.waitForFunction(venue=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue===venue);return p?.selection.aggregation?.kind==='time'&&p.selection.aggregation.period===20&&p.selection.aggregation.unit==='minute'&&p.candles.length>100&&p.candles.every((c:any)=>c.aggregationEndMs-c.t===1200000)&&p.status.state==='live';},venue,{timeout:90000});
  const switchReadyMs=Date.now()-before,first=await page.evaluate(venue=>[...(window as any).__terminal.panels.values()].find((p:any)=>p.selection.venue===venue).candles[0].t,venue);
  const historyAt=Date.now();await page.evaluate(venue=>[...(window as any).__terminal.panels.values()].find((p:any)=>p.selection.venue===venue).engine.setRange({from:-36,to:0}),venue);
  await page.waitForFunction(({venue,first})=>[...(window as any).__terminal.panels.values()].find((p:any)=>p.selection.venue===venue).candles[0].t<first,{venue,first},{timeout:60000});
  const historyReadyMs=Date.now()-historyAt;
  const current=await page.evaluate(venue=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue===venue),c=p.candles.at(-1);return {time:c.t,close:c.c,revision:c.revision};},venue);
  await page.waitForFunction(({venue,current})=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue===venue),c=p.candles.at(-1);return c.t!==current.time||c.close!==current.close||c.revision!==current.revision;},{venue,current},{timeout:60000});
  const liveUpdateMs=Date.now()-historyAt-historyReadyMs,loaded=await page.evaluate(venue=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue===venue);return {first:p.candles[0].t,last:p.candles.at(-1).t,candles:p.candles.length,interval:p.selection.aggregation,status:p.status.state,renderer:p.engine.displayMode,source:p.selection.venue};},venue);
  cases.push({venue,kind:'native-candle-composition',switchReadyMs,historyReadyMs,liveUpdateMs,loaded});
 }
 // Use the live chart-market picker so this also works against a built static bundle.
 const lighterListingId='lighter:perpetual:1:USDC';await selectMarket(hyperliquidPanel,'lighter','perpetual','BTC',lighterListingId);
 await page.waitForFunction(()=>[...(window as any).__terminal.panels.values()].some((p:any)=>p.selection.venue==='lighter'&&p.selection.market==='perpetual'&&p.candles.length>100&&p.status.state==='live'),{},{timeout:90000});
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue==='lighter');return p?.candles.length>100&&p.status.state==='live';},{},{timeout:90000});
 const lighterPanel=page.locator('.candle-panel').filter({has:page.getByRole('button',{name:'Chart market',exact:true}).filter({hasText:'Lighter'})}).first(),lighterSwitch=Date.now();
 await selectChartInterval(lighterPanel,'20m');
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue==='lighter');return p?.selection.aggregation?.kind==='time'&&p.selection.aggregation.period===20&&p.selection.aggregation.unit==='minute'&&p.candles.length>100&&p.candles.every((c:any)=>c.aggregationEndMs-c.t===1200000)&&p.status.state==='live';},{},{timeout:90000});
 const lighterSwitchReadyMs=Date.now()-lighterSwitch,lighterFirst=await page.evaluate(()=>[...(window as any).__terminal.panels.values()].find((p:any)=>p.selection.venue==='lighter').candles[0].t),lighterHistory=Date.now();
 await page.evaluate(()=>[...(window as any).__terminal.panels.values()].find((p:any)=>p.selection.venue==='lighter').engine.setRange({from:-36,to:0}));
 await page.waitForFunction(first=>[...(window as any).__terminal.panels.values()].find((p:any)=>p.selection.venue==='lighter').candles[0].t<first,lighterFirst,{timeout:60000});
 const lighterHistoryReadyMs=Date.now()-lighterHistory,lighterCurrent=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue==='lighter'),c=p.candles.at(-1);return {time:c.t,close:c.c,revision:c.revision};});
 const lighterLiveStarted=Date.now();await page.waitForFunction(current=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue==='lighter'),c=p.candles.at(-1);return c.t!==current.time||c.close!==current.close||c.revision!==current.revision;},lighterCurrent,{timeout:60000});const lighterLiveUpdateMs=Date.now()-lighterLiveStarted;
 const lighterLoaded=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue==='lighter');return {first:p.candles[0].t,last:p.candles.at(-1).t,candles:p.candles.length,interval:p.selection.aggregation,status:p.status.state,statusMessage:p.status.message,renderer:p.engine.displayMode,source:p.selection.venue};});
 // Footprints have real adapters for Binance BTC and listed Lighter markets. Hyperliquid is explicit unavailable.
 await selectChartInterval(lighterPanel,'5m');
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue==='lighter'),last=p?.candles.at(-1),active=Math.floor(Date.now()/300000)*300000;return p?.selection.interval==='5m'&&p.selection.aggregation?.kind==='time'&&p.selection.aggregation.period===5&&p.selection.aggregation.unit==='minute'&&p.candles.length>=400&&p.candles.every((c:any)=>c.t%300000===0)&&last?.t>=active-300000&&last.t<=active;},{},{timeout:60000});
 await setFootprint(lighterPanel,true);
 await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue==='lighter');p.select({...p.selection,type:'footprint'});});
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()].find((v:any)=>v.selection.venue==='lighter');return p?.selection.type==='footprint'&&p.footprintBars.length>0&&p.footprintStatus.state==='live';},{},{timeout:60000});
 const finalMemory=await memory();await page.evaluate(()=> (window as any).__terminal.feed.send({type:'diagnostics'}));
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.fixture),{timeout:10000}).toBe(false);
 const result=await page.evaluate(()=>{const t=(window as any).__terminal;return {fixture:t.feed.diagnostics.fixture,aggregation:t.feed.diagnostics.aggregation,executionAggregation:t.feed.diagnostics.executionAggregation,nativeFootprint:t.feed.diagnostics.nativeFootprint,panels:[...t.panels.values()].map((p:any)=>({venue:p.selection.venue,market:p.selection.market,interval:p.selection.interval,aggregation:p.selection.aggregation,type:p.selection.type,candles:p.candles.length,footprintBars:p.footprintBars.length,footprintStatus:p.footprintStatus,status:p.status.state,statusMessage:p.status.message,statusLastUpdate:p.status.lastUpdate}))};});
 await Promise.allSettled(transferTasks);
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
 await writeFile('artifacts/candle-aggregation-r1/staging-aggregation-matrix.json',JSON.stringify({evidence:stagingClientEvidence('Real staging API and public venue data; not an immutable frontend release, cold server-cache trial, cross-venue TRev or full financial benchmark'),clientServerUrl:process.env.IQ_STAGING_BROWSER_URL??null,clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),platform:process.arch,renderer:'canvas2d',nativeReadyMs,readiness,cases:[...cases,{venue:'lighter',kind:'native-candle-composition',switchReadyMs:lighterSwitchReadyMs,historyReadyMs:lighterHistoryReadyMs,liveUpdateMs:lighterLiveUpdateMs,loaded:lighterLoaded}],lighterDiscovery:{listingId:lighterListingId},network:{transfers,totalRequestBytes:transfers.reduce((sum,item)=>sum+item.requestBytes,0),totalResponseBytes:transfers.reduce((sum,item)=>sum+item.responseBytes,0)},memory:{initial:initialMemory,final:finalMemory},result,errors},null,2));
 const lighterFootprint=result.panels.find((p:any)=>p.venue==='lighter'&&p.type==='footprint');
 expect(result.fixture).toBe(false);expect(lighterFootprint?.footprintBars).toBeGreaterThan(0);expect(lighterFootprint?.footprintStatus?.state).toBe('live');expect(lighterFootprint?.footprintStatus?.message).toMatch(/no backfill/i);expect(errors).toEqual([]);
});
