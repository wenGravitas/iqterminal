import {test,expect} from '@playwright/test';

test('server-shaped execution candles cross the dedicated worker and real panel without timestamp collapse or native fallback',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await page.emulateMedia({colorScheme:'dark'});
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 const initial=await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance'),now=Date.now(),from=now-900000;
  const response=fixture.executionFixtureResponse({from,to:now+5000,now,trades:fixture.executionFixtureTrades(now)});(window as any).__executionWorkerFixture={fixture,response,now,from,p};
  t.feed.send({type:'execution-aggregation-fixture',response});(window as any).__executionRows=new Map();(window as any).__executionPatches=[];
  const callback=(e:any)=>{if(e.type==='snapshot')(window as any).__executionRows.clear();if(e.type==='snapshot'||e.type==='patch')for(const c of e.candles)(window as any).__executionRows.set(c.aggregationId,c);if(e.type==='patch')(window as any).__executionPatches.push(e);};
  const series={venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation};
  (window as any).__releaseExecutionA=t.feed.subscribe('execution-worker-a',series,callback);(window as any).__releaseExecutionB=t.feed.subscribe('execution-worker-b',{...series,interval:'5m'},callback);
  p.select(series);return {now,ids:response.candles.map(c=>c.id)};
 });
 await expect.poll(()=>page.evaluate(()=>(window as any).__executionRows.size)).toBe(2);
 await page.waitForFunction(()=>{const p=(window as any).__executionWorkerFixture.p;return p.candles.length===2&&p.engine.candleDomainDiagnostics().kind==='event';});
 const first=await page.evaluate(()=>{const s=(window as any).__executionWorkerFixture,p=s.p;(window as any).__terminal.feed.send({type:'diagnostics'});return {ids:p.candles.map((c:any)=>c.aggregationId),times:p.candles.map((c:any)=>c.t),axis:p.engine.series.getData().map((b:any)=>b.time),timer:p.engine.candleTimerDiagnostics()};});
 expect(first.ids).toEqual(initial.ids);expect(new Set(first.times).size).toBe(1);expect(first.axis).toEqual([1,2]);expect(first.timer.intervalSeconds).toBe(0);
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.executionAggregation)).toMatchObject({groups:1,clients:3,bars:2});expect(await page.evaluate(()=>(window as any).__terminal.feed.diagnostics.networkSockets)).toBe(0);
 await page.evaluate(()=>{
  const s=(window as any).__executionWorkerFixture,trades=s.fixture.executionFixtureTrades(s.now);trades.push({...trades[0],id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',timeMs:s.now-1,price:'112',quoteNotional:'11.2'},{...trades[1],id:'binance:perpetual:BTCUSDT:agg:6',sequence:'6',timeMs:s.now+100,price:'118',quoteNotional:'11.8'});
  s.response=s.fixture.executionFixtureResponse({from:s.from,to:s.now+5000,now:s.now+102,trades});(window as any).__terminal.feed.send({type:'execution-aggregation-fixture',response:s.response});
 });
 await expect.poll(()=>page.evaluate(()=>(window as any).__executionWorkerFixture.p.candles.length)).toBe(3);expect(await page.evaluate(()=>(window as any).__executionPatches.at(-1).candles.length)).toBe(1);
 expect(await page.evaluate(()=>(window as any).__executionWorkerFixture.p.candles.reduce((sum:number,c:any)=>sum+c.v,0))).toBeCloseTo(.6,12);
 await page.evaluate(()=>{const s=(window as any).__executionWorkerFixture;s.response=s.fixture.executionFixtureResponse({from:s.from,to:s.now+5000,now:s.now,epoch:'b'.repeat(64),trades:s.fixture.executionFixtureTrades(s.now)});(window as any).__terminal.feed.send({type:'execution-aggregation-fixture',response:s.response});});
 await expect.poll(()=>page.evaluate(()=>(window as any).__executionWorkerFixture.p.candles.length)).toBe(2);
 const last=await page.evaluate(()=>{const s=(window as any).__executionWorkerFixture,ids=s.p.candles.map((c:any)=>c.aggregationId);(window as any).__releaseExecutionA();(window as any).__releaseExecutionB();s.p.select({...s.p.selection,aggregation:undefined});return ids;});
 expect(last[0]).not.toBe(initial.ids[0]);expect(errors).toEqual([]);
});
