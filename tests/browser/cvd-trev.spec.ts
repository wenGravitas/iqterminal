import {expect,test} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {addIndicator} from './indicator-actions';
import {executionFixtureResponse} from '../fixtures/execution-aggregation';
test.use({storageState:{cookies:[],origins:[]}});
test('Multi-Venue CVD samples TRev candles at their real closes and follows the event axis',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 const now=Date.now(),base=Math.floor((now-120_000)/60_000)*60_000;
 const trade=(id:number,timeMs:number,price:string)=>({id:`binance:perpetual:BTCUSDT:agg:${id}`,sequence:String(id),timeMs,price,quantity:'0.1',quoteNotional:(Number(price)*.1).toFixed(1),side:id%2?'sell' as const:'buy' as const});
 // First half closes at base-1m, second half at base, so the event candles retain
 // two real close times while sharing one native open timestamp.
 const trades=[...Array.from({length:60},(_,i)=>trade(i+1,base-60_000,i%2?'106':'100')),...Array.from({length:60},(_,i)=>trade(i+61,base,i%2?'106':'100'))];
 const response=executionFixtureResponse({from:base-120_000,to:base+5_000,now,trades});
 await page.evaluate(response=>{const terminal=(window as any).__terminal,p=[...terminal.panels.values()].find((x:any)=>x.selection.venue==='binance');terminal.feed.send({type:'execution-aggregation-fixture',response});p.select({venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation});},response);
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');return p?.candles.length>30&&p.engine.candleDomainDiagnostics().kind==='event';});
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Multi-Venue CVD');
 await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');return p.cvdData.demandDiagnostics().subscribed;})).toBe(true);
 await page.evaluate(base=>{
  const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');
  const settings={...p.cvdData.settingsSnapshot(),anchor:'continuous',origin:base-300_000};
  p.cvdData.configure(settings,p.selection);p.cvdView?.configure(settings,p.selection);
 },base);
 const sources=['binance:spot','binance:perpetual'] as const;
 await page.evaluate(({base,sources})=>{
  const terminal=(window as any).__terminal,from=base-600_000,to=base+60_000;
  for(const source of sources){
   const buckets=Array.from({length:10},(_,index)=>({time:from+index*60_000,base:index+1,quote:(index+1)*100,revision:100}));
   terminal.feed.send({type:'cvd-fixture',source,payload:{version:1,source:`${source}:BTCUSDT`,stepMs:60_000,from,to,revision:100,snapshot:true,watermark:500,baseUnit:'BTC',quoteUnit:'USDT',buckets,coverage:{from,to,gaps:[]},status:'live',asOf:to}});
  }
 },{base,sources:[...sources]});
 await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal'),points=p.cvdData.model.lines.get('total')?.points??[];return points.length===p.candles.length;})).toBe(true);
 const nonNull=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal'),points=p.cvdData.model.lines.get('total')?.points??[];return {sources:[...p.cvdData.model.sources.values()].map((source:any)=>({source:source.source,points:source.points.length,status:source.status,asOf:source.asOf,latest:source.points.at(-1)})),points:points.slice(0,3),nonNull:points.filter((point:any)=>point.value!==null).length,total:points.length};});
 if(!nonNull.nonNull)throw new Error(`CVD fixture produced no samples ${JSON.stringify(nonNull)}`);
 expect(nonNull.nonNull).toBeGreaterThan(0);
 const result=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal'),cvd=p.selection.indicators.find((item:any)=>item.definitionId==='native.multi-venue-cvd'),line=p.cvdData.model.lines.get('total'),chartAxis=p.engine.series.getData().map((bar:any)=>bar.time*1000),anchor=p.cvdView.anchor.getData().map((bar:any)=>bar.time*1000);return {bars:p.candles.length,uniqueOpenTimes:new Set(p.candles.map((c:any)=>c.t)).size,uniqueCloseTimes:new Set(p.candles.map((c:any)=>c.aggregationCloseMs)).size,uniqueIds:new Set(p.candles.map((c:any)=>c.aggregationId)).size,pointCount:line.points.length,axes:line.points.map((point:any)=>point.axis),values:line.points.map((point:any)=>point.value),chartAxis,anchor,readout:p.cvdData.readoutAt(line.points.at(-1).axis).find((row:any)=>row.id==='total'),outputs:p.outputRegistry.outputsForOwner(cvd.instanceId).map((output:any)=>({available:output.available,quality:output.quality}))};});
 expect(result.uniqueOpenTimes).toBeLessThan(result.bars);expect(result.uniqueIds).toBe(result.bars);expect(result.uniqueCloseTimes).toBeGreaterThan(1);
 expect(result.pointCount).toBe(result.bars);expect(result.axes).toEqual(result.chartAxis);expect(result.anchor).toEqual(result.chartAxis);
 expect(new Set(result.values.filter((value:number|null)=>value!==null)).size).toBeGreaterThan(1);
 expect(result.readout).toMatchObject({value:result.values.at(-1),unit:'BTC'});
 expect(result.outputs.every((output:any)=>!output.available)).toBe(true);
 await expect(panel.locator('.active-indicator[data-definition-id="native.multi-venue-cvd"]')).toBeVisible();
 await page.screenshot({path:'artifacts/candle-aggregation-r1/cvd-trev-fixture-2026-12-09.png'});
 expect(errors).toEqual([]);
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
 await writeFile('artifacts/candle-aggregation-r1/cvd-trev-fixture-2026-12-09.json',JSON.stringify({evidence:'Explicit development fixture through execution worker, event candle domain and Multi-Venue CVD pane; deterministic integration only, not genuine venue acceptance or performance measurement',clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),clientWorkingTreeDirty:execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim().length>0,platform:process.arch,fixture:true,...result,browserErrors:errors},null,2)+'\n');
});
