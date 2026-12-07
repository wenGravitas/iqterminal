import {selectChartInterval} from './interval-actions';
import {test,expect} from '@playwright/test';
import {installHealthyStagingWorker} from './staging-worker-fixture';
import {oiHistoryWire} from '../helpers/oi-history-wire';
import type {OiHistoryRange} from '../../src/feed/raw-open-interest-history';
const HOUR=3600000,STEP=60000,id='chart-oi-history';
test.use({storageState:{cookies:[],origins:[]}});
test('explicit staging transport loads OI history through the real worker and reuses it across navigation',async({page,context})=>{
 test.skip(process.env.IQ_TEST_OI_HISTORY!=='1','Requires the explicit VITE_OI_HISTORY=1 staging diagnostics build');test.setTimeout(60000);
 await installHealthyStagingWorker(context);const now=Math.floor(Date.now()/STEP)*STEP,start=now-16*HOUR,shard=Math.floor((now-12*HOUR)/(4*HOUR))*4*HOUR,target={from:shard+HOUR,to:shard+2*HOUR};
 await context.addInitScript(id=>{
  const layout={grid:{root:{type:'branch',data:[{type:'leaf',data:{views:[id],activeView:id,id:'1'},size:1600}],size:1000},width:1600,height:1000,orientation:'HORIZONTAL'},panels:{[id]:{id,contentComponent:'candle',tabComponent:'compact-chart',title:'Candles',params:{venue:'binance',market:'perpetual',interval:'1m',type:'candle',studies:[],indicators:[{instanceId:'oi-history',definitionId:'native.raw-open-interest',settingsVersion:1,visible:true,source:{kind:'chart'},placement:'pane',settings:{venues:['binance','hyperliquid','bybit'],hidden:[],paneWeight:.28}}]},minimumHeight:140,minimumWidth:220}},activeGroup:'1'};
  localStorage.setItem('basis.layout.v1',JSON.stringify({version:5,layout}));
 },id);
 const calls:OiHistoryRange[]=[];let offline=false;
 const observations=(r:OiHistoryRange)=>r.venues.flatMap((venue,vi)=>Array.from({length:Math.min(480,Math.floor((r.to-r.from)/30000))},(_,i)=>({venue,market:'perpetual',nativeSymbol:venue==='hyperliquid'?'BTC':'BTCUSDT',sourceTimeMs:r.from+i*30000+1000,observedAtMs:Date.now()-1,epoch:0,value:(vi+1)*100,valueDecimal:((vi+1)*100).toFixed(8),units:'BTC',source:'explicit-staging-history-fixture',sourceTimeQuality:'exchange-event',quality:'valid',gapBefore:i===0})));
 await context.route('**/market-data/**',async route=>{
  const url=new URL(route.request().url()),json=(value:unknown,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
  if(url.pathname.endsWith('/native-candles')){const step=url.searchParams.get('interval')==='5m'?5*STEP:STEP,base=Math.floor(start/step)*step;return json({source:'binance-native-kline',market:'perpetual',instrument:'binance:perpetual:BTCUSDT',candles:Array.from({length:Math.floor(16*HOUR/step)},(_,i)=>({t:base+i*step,o:80000,h:80050,l:79950,c:80010,v:1,quoteVolume:80010,revision:1,closed:true}))});}
  if(url.pathname.endsWith('/raw-open-interest')){
   const r:OiHistoryRange={from:Number(url.searchParams.get('from')),to:Number(url.searchParams.get('to')),venues:url.searchParams.get('venues')!.split(',') as any};
   if(url.pathname.includes('/v2/')){calls.push(r);if(offline)return json({error:'Explicit test origin outage'},503);return json({...oiHistoryWire(r,Date.now()),observations:observations(r)});}
   return json({version:1,market:'perpetual',nativeSymbol:'BTC',semantics:'observed-open-interest-level',units:'BTC',...r,asOfMs:Date.now(),observations:observations(r),truncated:false,invalidRows:0,expectedIntervalMs:30000,retentionDays:7,feeds:{},unitVerification:Object.fromEntries(r.venues.map(v=>[v,{status:'verified',units:'BTC',evidence:'Explicit browser fixture contract'}])),history:'Explicit deterministic staging transport.'});
  }
  return json({version:1,cursor:0,watches:[],events:[]});
 });
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/',{waitUntil:'domcontentloaded'});
 // Source-mode Vite startup is separate from the unchanged history assertions.
 await page.waitForFunction(()=>Boolean((window as any).__terminal),undefined,{timeout:30000}).catch(error=>{console.error('OI startup page errors',errors);throw error;});
 await expect.poll(()=>page.evaluate(id=>(window as any).__terminal?.panels.get(id)?.openInterestData?.diagnostics().subscribed,id)).toBe(true);
 await expect.poll(()=>page.evaluate(id=>(window as any).__terminal.panels.get(id).candles.length,id)).toBeGreaterThan(900);
 const navigate=async(from:number,to:number)=>page.evaluate(({id,from,to})=>{const p=(window as any).__terminal.panels.get(id),a=p.candles.findIndex((c:any)=>c.t>=from),b=p.candles.findIndex((c:any)=>c.t>=to);p.engine.setRange({from:a,to:b});p.updateOpenInterestHistoryViewport();},{id,from,to});
 await navigate(target.from,target.to);
 await expect.poll(()=>page.evaluate(({id,target})=>{const p=(window as any).__terminal.panels.get(id);return p.openInterestData.history.observations(['binance'],target.from,target.to).length;},{id,target})).toBeGreaterThan(0);
 await expect.poll(()=>page.evaluate(id=>(window as any).__terminal.panels.get(id).openInterestData.diagnostics().historyCoverage.length,id)).toBeGreaterThan(0);
 await expect.poll(()=>page.evaluate(({id,target})=>(window as any).__terminal.panels.get(id).openInterestData.viewFrame().lines.get('binance').points.some((p:any)=>p.time>=target.from&&p.time<target.to&&p.value!==null),{id,target})).toBe(true);
 await page.evaluate(()=>(window as any).__terminal.feed.send({type:'diagnostics'}));
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.rawOpenInterestHistory?.active)).toBe(false);
 const workerRequests=await page.evaluate(()=>(window as any).__terminal.feed.diagnostics.rawOpenInterestHistory.requests);
 const targetCalls=()=>calls.filter(r=>r.from===shard);expect(targetCalls()).toHaveLength(1);
 const before=await page.evaluate(({id,target})=>{const p=(window as any).__terminal.panels.get(id);return p.openInterestData.history.observations(['binance'],target.from,target.to).map((r:any)=>[r.sourceTimeMs,r.valueDecimal,r.epoch]);},{id,target});
 offline=true;await navigate(now-HOUR,now);await navigate(target.from,target.to);
 await expect.poll(()=>page.evaluate(({id,target})=>{const p=(window as any).__terminal.panels.get(id);return p.openInterestData.history.observations(['binance'],target.from,target.to).length;},{id,target})).toBe(before.length);
 expect(targetCalls()).toHaveLength(1);
 await page.evaluate(()=>(window as any).__terminal.feed.send({type:'diagnostics'}));
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.rawOpenInterestHistory.requests)).toBe(workerRequests);
 expect(await page.evaluate(({id,target})=>{const p=(window as any).__terminal.panels.get(id);return p.openInterestData.history.observations(['binance'],target.from,target.to).map((r:any)=>[r.sourceTimeMs,r.valueDecimal,r.epoch]);},{id,target})).toEqual(before);
 await selectChartInterval(page.locator('.candle-panel').first(),'5m');
 await expect.poll(()=>page.evaluate(id=>{const p=(window as any).__terminal.panels.get(id);return p.openInterestData.series.interval==='5m'&&p.candles.length>100&&p.candles[1].t-p.candles[0].t===5*60000;},id)).toBe(true);
 await navigate(target.from,target.to);
 await expect.poll(()=>page.evaluate(({id,target})=>(window as any).__terminal.panels.get(id).openInterestData.viewFrame().lines.get('binance').points.some((p:any)=>p.time>=target.from&&p.time<target.to&&p.value!==null),{id,target})).toBe(true);
 expect(targetCalls()).toHaveLength(1);
 expect(await page.evaluate(({id,target})=>(window as any).__terminal.panels.get(id).openInterestData.history.observations(['binance'],target.from,target.to).map((r:any)=>[r.sourceTimeMs,r.valueDecimal,r.epoch]),{id,target})).toEqual(before);
 // Seed an exhausted-budget status at the UI seam; the retry below travels
 // through the real FeedClient/worker and the deterministic HTTP route.
 await page.evaluate(({id,target})=>{const p=(window as any).__terminal.panels.get(id);p.openInterestData.receive({type:'raw-open-interest-history-status',ids:[],range:{...target,venues:['binance','hyperliquid','bybit']},state:'unavailable',reason:'retry-budget'});},{id,target});
 await page.locator('#connection-status-trigger').click();
 const retry=page.locator('#connection-status-popover').getByRole('button',{name:'Retry OI history',exact:true});await expect(retry).toBeVisible();
 await page.screenshot({path:'artifacts/history-integration-oi-retry.png'});
 const retryCalls=calls.length;offline=false;await retry.click();await expect.poll(()=>calls.length).toBeGreaterThan(retryCalls);
 await expect.poll(()=>page.evaluate(id=>(window as any).__terminal.panels.get(id).openInterestData.historyRecovery()?.loading??false,id)).toBe(false);
 await selectChartInterval(page.locator('.candle-panel').first(),'20m');
 await expect.poll(()=>page.evaluate(id=>{const p=(window as any).__terminal.panels.get(id);return {carrier:p.openInterestData.series.interval,aggregation:p.openInterestData.series.aggregation,hasTwentyMinuteBuckets:p.candles.some((c:any)=>Number.isSafeInteger(c.aggregationEndMs)&&c.aggregationEndMs-c.t===20*60000)};},id)).toMatchObject({carrier:'5m',aggregation:{version:1,kind:'time',period:20,unit:'minute'},hasTwentyMinuteBuckets:true});
 await navigate(target.from,target.to);
 const targetCallsBeforeCustomTime=targetCalls().length;
 const customTimeSample=await page.evaluate(({id,target})=>{
  const p=(window as any).__terminal.panels.get(id),c=p.candles.find((bar:any)=>bar.t>=target.from&&bar.t<target.to),end=Math.min(Date.now(),c?.aggregationEndMs??0),rows=c?p.openInterestData.history.observations(['binance'],c.t,c.aggregationEndMs).filter((row:any)=>row.sourceTimeMs<end):[],expected=rows.at(-1),point=c?p.openInterestData.viewFrame().lines.get('binance')?.points.find((sample:any)=>sample.time===c.t):undefined;
  return {carrier:p.openInterestData.series.interval,aggregation:p.openInterestData.series.aggregation,bucketEnd:c?.aggregationEndMs,expectedSourceTimeMs:expected?.sourceTimeMs,expectedValue:expected?.value,pointSourceTimeMs:point?.sourceTimeMs,pointValue:point?.value,quality:point?.quality};
 },{id,target});
 expect(customTimeSample).toMatchObject({carrier:'5m',aggregation:{version:1,kind:'time',period:20,unit:'minute'}});
 expect(customTimeSample.bucketEnd).toBeGreaterThan(target.from);
 expect(customTimeSample.expectedSourceTimeMs).toEqual(expect.any(Number));
 expect(customTimeSample.pointSourceTimeMs).toBe(customTimeSample.expectedSourceTimeMs);
 expect(customTimeSample.pointValue).toBe(customTimeSample.expectedValue);
 expect(targetCalls()).toHaveLength(targetCallsBeforeCustomTime);
 expect(errors).toEqual([]);
});
