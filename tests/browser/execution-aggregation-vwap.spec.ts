import {test,expect} from '@playwright/test';
import {selectTheme} from './footer-actions';

test('execution Daily VWAP clips UTC sessions inside event candles and preserves sources without resubscribing',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{const native=CanvasRenderingContext2D.prototype.stroke;(window as any).__executionVwapPaint=[];CanvasRenderingContext2D.prototype.stroke=function(...args:any[]){if(this.strokeStyle==='#2962ff'||this.strokeStyle==='#4b9b38')(window as any).__executionVwapPaint.push(String(this.strokeStyle));return Reflect.apply(native,this,args);};});
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));await selectTheme(page,'dark');
 for(const button of await page.locator('.chart-objects-panel').getByRole('button',{name:'Close Object Tree',exact:true}).all())if(await button.isVisible())await button.click();
 const expected=await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),{nativeInstance}=await import('../../src/indicators/model.ts'),t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance') as any,now=Date.now(),day=Math.floor(now/86400000)*86400000;
  const prices=[100,101,106,106,112,112,118,118,124,124,130],trades=prices.map((price,i)=>({id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs:i?now-12000+i*500:day-1000,price:String(price),quantity:'1',quoteNotional:String(price),side:i%2?'sell' as const:'buy' as const}));
  const response=fixture.executionFixtureResponse({from:day-86400000,to:now+5000,now,detail:'footprint',sessionVwap:true,trades,rowPrice:'1'}),indicator=nativeInstance('native.daily-vwap',{});
  (window as any).__executionVwap={p,fixture,response,now,day,trades,indicator};t.feed.send({type:'execution-aggregation-fixture',response});p.select({...p.selection,aggregation:response.aggregation,interval:'1m',type:'candle',indicators:[indicator]});
  const latest=response.candles.at(-1)!.sessionVwap!.at(-1)!;return {count:response.candles.length,hlc3:Number(latest.session.moments.hlc3.mean),close:Number(latest.session.moments.close.mean),time:latest.segment.part.lastTimeMs/1000,day:day/1000};
 });
 await page.waitForFunction(count=>{const p=(window as any).__executionVwap.p,d=p.engine.dailyVwapDiagnostics();return p.candles.length===count&&d.execution?.bars===count&&d.points===count+1;},expected.count);
 await page.evaluate(()=>{const p=(window as any).__executionVwap.p;p.engine.chart.setVisibleLogicalRange({from:-1,to:p.candles.length+1});});
 const diagnostic=()=>page.evaluate(()=>(window as any).__executionVwap.p.engine.dailyVwapDiagnostics());
 await expect.poll(async()=>(await diagnostic()).latest?.value).toBeCloseTo(expected.hlc3,8);expect((await diagnostic()).latest).toMatchObject({day:expected.day,time:expected.time,partial:false});
 await expect.poll(async()=>(await diagnostic()).segments).toBeGreaterThan(0);await expect.poll(()=>page.evaluate(()=>(window as any).__executionVwapPaint.includes('#2962ff')&&(window as any).__executionVwapPaint.includes('#4b9b38'))).toBe(true);
 expect((await diagnostic()).nakedGaps).toHaveLength(1);expect((await diagnostic()).readout.observedSeconds).toBeGreaterThan(0);expect((await diagnostic()).readout.time).toBe(expected.time);
 const panel=page.locator('.candle-panel').filter({has:page.getByRole('button',{name:'Chart market',exact:true}).filter({hasText:'Binance'})}).first();
 await panel.getByRole('button',{name:'Daily VWAP settings',exact:true}).click();const dialog=panel.getByRole('dialog',{name:'Daily VWAP settings',exact:true});await expect(dialog).toBeVisible();
 await page.evaluate(()=>(window as any).__terminal.feed.resetProtocolDiagnostics());await dialog.getByLabel('Price source',{exact:true}).selectOption('close');await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await expect.poll(async()=>(await diagnostic()).latest?.value).toBeCloseTo(expected.close,8);
 const commands=await page.evaluate(()=>(window as any).__terminal.feed.protocolDiagnostics().commandTypes);for(const name of ['session-vwap-subscribe','session-vwap-unsubscribe','subscribe','unsubscribe'])expect(commands[name]??0,name).toBe(0);
 await page.screenshot({path:'artifacts/candle-aggregation-r1/execution-vwap-fixture.png'});
 const stable=await diagnostic();await page.evaluate(()=>{const p=(window as any).__executionVwap.p;p.engine.chart.setVisibleLogicalRange({from:2,to:p.candles.length+1});});expect((await diagnostic()).latest.value).toBe(stable.latest.value);
 // Rebuild rather than relabeling IDs: the source epoch owns candle identity.
 await page.evaluate(()=>{const s=(window as any).__executionVwap;s.response=s.fixture.executionFixtureResponse({from:s.day-86400000,to:s.now+5000,now:s.now,detail:'footprint',sessionVwap:true,trades:s.trades,rowPrice:'1',epoch:'b'.repeat(64)});(window as any).__terminal.feed.send({type:'execution-aggregation-fixture',response:s.response});});
 await expect.poll(async()=>(await diagnostic()).execution?.domain).not.toBe(stable.execution.domain);await expect.poll(async()=>(await diagnostic()).latest?.value).toBeCloseTo(expected.close,8);
 await page.evaluate(()=>{const p=(window as any).__executionVwap.p;p.select({...p.selection,aggregation:undefined,interval:'1m'});});await page.waitForFunction(()=>{const p=(window as any).__executionVwap.p,d=p.engine.dailyVwapDiagnostics();return p.candles.length>100&&!d.execution&&d.points>100;});
 expect(errors).toEqual([]);
});
