import {expect,test} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {addIndicator} from './indicator-actions';
import {executionFixtureResponse} from '../fixtures/execution-aggregation';
test.use({storageState:{cookies:[],origins:[]}});
test('Net Longs & Shorts attributes TRev candles by close time and keeps the event axis',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 const now=Date.now(),base=Math.floor((now-120_000)/60_000)*60_000;
 const trade=(id:number,timeMs:number,price:string)=>({id:`binance:perpetual:BTCUSDT:agg:${id}`,sequence:String(id),timeMs,price,quantity:'0.1',quoteNotional:(Number(price)*.1).toFixed(1),side:id%2?'sell' as const:'buy' as const});
 const trades=[...Array.from({length:60},(_,i)=>trade(i+1,base-60_000,i%2?'106':'100')),...Array.from({length:60},(_,i)=>trade(i+61,base,i%2?'106':'100'))];
 const response=executionFixtureResponse({from:base-120_000,to:base+5_000,now,trades});
 await page.evaluate(response=>{const terminal=(window as any).__terminal,p=[...terminal.panels.values()].find((x:any)=>x.selection.venue==='binance');terminal.feed.send({type:'execution-aggregation-fixture',response});p.select({venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation});},response);
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');return p?.candles.length>30&&p.engine.candleDomainDiagnostics().kind==='event';});
 // The recorder-only source has no fixture transport; inject an explicit
 // development snapshot through the panel's own subscription seam instead.
 await page.evaluate(base=>{
  const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');
  const observation=(endTimeMs:number,index:number)=>({version:1,method:'price-oi',status:'available',venue:'binance',market:'perpetual',nativeSymbol:'BTCUSDT',units:'BTC',
    startTimeMs:endTimeMs-30_000,endTimeMs,attributionTimeMs:endTimeMs,resolutionMs:30_000,direction:index%2?1:-1,
    oiDeltaBtcDecimal:'0.3',netLongsBtcDecimal:String(0.1*(index+1)),netShortsBtcDecimal:String(0.2*(index+1)),unclassifiedBtcDecimal:'0',qualityFlags:[],
    provenance:{openInterestStart:{openInterestBtcDecimal:'10'},openInterestEnd:{openInterestBtcDecimal:'10.3'},priceEnd:{price:100,priceDecimal:'100'}}});
  const payload={version:1,method:'price-oi',market:'perpetual',nativeSymbol:'BTC',units:'BTC',unitVerification:{binance:{status:'verified',units:'BTC'}},from:base-4*60*60_000,to:base+60_000,venues:['binance'],
    intervals:[observation(base-60_000,0),observation(base,1)],truncated:false,feeds:{binance:{state:'live',source:'explicit development fixture',lastObservedAt:base,expectedIntervalMs:30_000,stale:false}},pendingIntervals:0,
    history:'Explicit development snapshot; no recorder or exchange fallback.',semantics:'estimated-side-activity-from-observed-open-interest'};
  const listeners=new Set();
  p.feed.subscribeNetPositioning=(id:string,_request:unknown,callback:(event:any)=>void)=>{listeners.add({id,callback} as any);setTimeout(()=>callback({type:'net-positioning-snapshot',ids:[id],payload}),0);return()=>listeners.clear();};
  p.feed.updateNetPositioningViewport=()=>{};
 },base);
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Net Longs & Shorts');
 await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');return p.netPositioningHistories.get('price-oi')?.snapshot().length??0;})).toBe(2);
 const result=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal'),history=p.netPositioningHistories.get('price-oi'),candles=history.snapshot(),chartAxis=p.engine.series.getData().map((bar:any)=>bar.time*1000),diagnostics=p.engine.netPositioningDiagnostics()[0];return {bars:p.candles.length,uniqueOpenTimes:new Set(p.candles.map((c:any)=>c.t)).size,uniqueCloseTimes:new Set(p.candles.map((c:any)=>c.aggregationCloseMs)).size,candles:candles.map((candle:any)=>({timeMs:candle.timeMs,actualTimeMs:candle.actualTimeMs,actualEndMs:candle.actualEndMs,longs:candle.venues.binance?.netLongsBtc,intervals:candle.venues.binance?.availableIntervals})),chartAxis,diagnostics,requestedOptions:p.selection.indicators.find((item:any)=>item.definitionId==='native.net-longs-shorts-estimated')?.settings};});
 expect(result.uniqueOpenTimes).toBeLessThan(result.bars);expect(result.uniqueCloseTimes).toBeGreaterThan(1);
 const candles=result.candles as {timeMs:number;actualTimeMs:number;actualEndMs:number;intervals:number}[];
 expect(candles).toHaveLength(2);
 for(const candle of candles){expect(result.chartAxis,JSON.stringify(candles)).toContain(candle.timeMs);expect(candle.actualEndMs,JSON.stringify(candles)).toBeGreaterThanOrEqual(candle.actualTimeMs);expect(candle.intervals,JSON.stringify(candles)).toBe(1);}
 expect(candles.map(candle=>candle.actualTimeMs).sort()).toEqual([base-60_000,base].sort());
 expect(result.diagnostics).toMatchObject({candleCount:2});
 await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()].find((x:any)=>x.selection.aggregation?.kind==='trend-reversal');return p.engine.netPositioningDiagnostics()[0]?.visibleBarsDrawn;})).toBeGreaterThan(0);
 await expect(panel.locator('.active-indicator[data-definition-id="native.net-longs-shorts-estimated"]')).toBeVisible();
 await page.screenshot({path:'artifacts/candle-aggregation-r1/net-positioning-trev-fixture-2026-12-09.png'});
 expect(errors).toEqual([]);
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
 await writeFile('artifacts/candle-aggregation-r1/net-positioning-trev-fixture-2026-12-09.json',JSON.stringify({evidence:'Explicit development snapshot through the panel subscription seam on the event candle domain; deterministic integration only, not genuine recorder, venue acceptance or performance measurement',clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),clientWorkingTreeDirty:execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim().length>0,platform:process.arch,fixture:true,...result,browserErrors:errors},null,2)+'\n');
});
