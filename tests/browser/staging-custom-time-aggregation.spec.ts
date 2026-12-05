import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {selectChartInterval} from './interval-actions';

test('real staged native sources supply composed time candles and historical pagination',async({page})=>{
 test.skip(process.env.IQ_AGGREGATION_STAGING_ACCEPTANCE!=='1','Explicit live staging selection required');test.setTimeout(180000);
 const started=Date.now(),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/');
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal?.panels.values()??[]][0];return p?.candles.length>100&&p.status.state==='live'&&Date.now()-p.candles.at(-1).t<120000;},{},{timeout:90000});
 const nativeReadyMs=Date.now()-started,panel=page.locator('.candle-panel').first();
 await page.evaluate(()=>(window as any).__terminal.feed.send({type:'diagnostics'}));await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.fixture)).toBe(false);
 const baseline=await page.evaluate(()=>(window as any).__terminal.feed.diagnostics.series),switchAt=Date.now();await selectChartInterval(panel,'20m');
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0];return p.candles.length>100&&p.status.state==='live'&&p.candles.every((c:any)=>c.aggregationEndMs-c.t===1200000)&&Date.now()-p.candles.at(-1).t<1200000;},{},{timeout:90000});
 const switchReadyMs=Date.now()-switchAt,first=await page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].candles[0].t),historyAt=Date.now();
 await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0];p.engine.setRange({from:-36,to:0});});
 await page.waitForFunction(first=>[...(window as any).__terminal.panels.values()][0].candles[0].t<first,first,{timeout:90000});
 const historyReadyMs=Date.now()-historyAt;
 await page.evaluate(()=>(window as any).__terminal.feed.send({type:'diagnostics'}));await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.aggregation?.groups)).toBe(1);
 const result=await page.evaluate(()=>{const t=(window as any).__terminal,p=[...t.panels.values()][0],d=t.feed.diagnostics;return {fixture:d.fixture,selected:p.selection.aggregation,adapter:p.selection.interval,candles:p.candles.length,first:p.candles[0].t,last:p.candles.at(-1).t,state:p.status.state,sourceGroups:d.staging.streams.map((s:any)=>({key:s.key,connected:s.connected,native:s.native})),directSeries:d.series,aggregation:d.aggregation};});
 expect(result.fixture).toBe(false);expect(result.adapter).toBe('5m');expect(result.directSeries).toBe(baseline);expect(result.sourceGroups.some((s:any)=>s.key==='binance:perpetual:BTCUSDT:5m'&&s.connected)).toBe(true);expect(result.first).toBeLessThan(first);expect(errors).toEqual([]);
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});await writeFile('artifacts/candle-aggregation-r1/staging-time-integration.json',JSON.stringify({evidence:'Local development client with real staging API; not a deployed release or full R1 benchmark',platform:process.arch,completedAt:new Date().toISOString(),nativeReadyMs,switchReadyMs,historyReadyMs,result,errors},null,2));
});
