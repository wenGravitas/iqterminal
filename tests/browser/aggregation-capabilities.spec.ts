import {test,expect} from '@playwright/test';
import {selectChartInterval} from './interval-actions';
test('source capabilities activate real interval controls for seconds and TRev independently of chart display',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 const panel=page.locator('.candle-panel').filter({has:page.getByRole('button',{name:'Chart market',exact:true}).filter({hasText:'Binance'})}).first();
 await panel.getByRole('button',{name:'Choose interval',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Candle interval',exact:true}),trend=dialog.getByRole('button',{name:'Select TR 50–29',exact:true});await expect(trend).toBeDisabled();
 await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance'),now=Date.now(),response=fixture.executionFixtureResponse({from:now-60000,to:now+5000,now,detail:'footprint',rowPrice:'1'});
  (window as any).__capabilityFixture={fixture,p,now};t.feed.send({type:'execution-aggregation-fixture',response});
 });
 await expect(trend).toBeEnabled();await expect(trend).toHaveAttribute('title',/continuation 5, reversal 2.9.*tick 0.1/);await trend.click();
 await page.waitForFunction(()=>{const p=(window as any).__capabilityFixture.p;return p.selection.aggregation?.kind==='trend-reversal'&&p.candles.length===2;});
 await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toHaveText('TR 50–29 ▾');
 await page.evaluate(async()=>{const p=(window as any).__capabilityFixture.p,{nativeInstance}=await import('../../src/indicators/model.ts'),footprint=nativeInstance('native.footprint',{rowPrice:1,units:'btc',view:p.selection.footprint});p.select({...p.selection,type:'footprint',rowPrice:1,indicators:[...p.selection.indicators.filter((i:any)=>i.definitionId!=='native.footprint'),footprint]});});
 await expect.poll(()=>page.evaluate(()=>{const p=(window as any).__capabilityFixture.p;return {mode:p.selection.type,bars:p.footprintBars.length,status:p.footprintStatus};}),{timeout:15000}).toMatchObject({mode:'footprint',bars:2});
 await page.evaluate(()=>{
  const s=(window as any).__capabilityFixture,now=Date.now(),from=Math.floor((now-60000)/1000)*1000,trades=s.fixture.executionFixtureTrades(now).map((trade:any,i:number)=>({...trade,timeMs:Math.floor((now-5000)/1000)*1000+i*1000}));
  const response=s.fixture.executionFixtureResponse({from,to:now+5000,now,spec:{version:1,kind:'time',period:1,unit:'second'},trades,detail:'footprint',rowPrice:'1'});(window as any).__terminal.feed.send({type:'execution-aggregation-fixture',response});
 });
 await selectChartInterval(panel,'1s');await page.waitForFunction(()=>{const p=(window as any).__capabilityFixture.p;return p.selection.type==='footprint'&&p.selection.aggregation?.unit==='second'&&p.footprintBars.length===4;});
 await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toHaveText('1s ▾');
 await panel.getByRole('button',{name:'Choose interval',exact:true}).click();await expect(dialog.getByRole('button',{name:'Select 1s',exact:true})).toHaveAttribute('aria-pressed','true');await page.keyboard.press('Escape');
 expect(errors).toEqual([]);
});
