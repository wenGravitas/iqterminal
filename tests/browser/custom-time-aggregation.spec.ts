import {test,expect} from '@playwright/test';
import {selectChartInterval} from './interval-actions';

test('custom time intervals drive chart candles, visibility, reload and calendar timing',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.candles.length>100);
 const panel=page.locator('.candle-panel').first();
 await panel.getByRole('button',{name:'Choose interval',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Candle interval',exact:true});
 await dialog.getByRole('button',{name:'Add custom interval',exact:true}).click();await dialog.getByLabel('Preset name',{exact:true}).fill('Seven minutes');await dialog.getByLabel('Period',{exact:true}).fill('7');await dialog.getByLabel('Time unit',{exact:true}).selectOption('minute');await dialog.getByRole('button',{name:'Save interval preset',exact:true}).click();await dialog.getByRole('button',{name:'Select 7m',exact:true}).click();
 await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toHaveText('7m ▾');
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0];return p.candles.length>100&&p.candles.every((c:any)=>c.aggregationEndMs-c.t===420000&&c.t%420000===0);});
 expect(await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0];p.engine.tickCandleTimer();return {carrier:p.selection.interval,spec:p.selection.aggregation,clock:p.engine.candleTimerDiagnostics().intervalSeconds};})).toEqual({carrier:'1m',spec:{version:1,kind:'time',period:7,unit:'minute'},clock:420});
 const subscriptions=await page.evaluate(()=>{const t=(window as any).__terminal,p=[...t.panels.values()][0];const before=t.feed.protocolDiagnostics().commandTypes['footprint-subscribe']??0;p.addNativeIndicator('native.footprint-totals');return before;});
 // Custom time aggregates now support Totals on the selected interval.
 await expect(panel.locator('.active-indicator[data-definition-id="native.footprint-totals"] .active-indicator-warning')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].engine.footprintTotalsDiagnostics().length)).toBe(1);
 expect(await page.evaluate(()=>(window as any).__terminal.feed.protocolDiagnostics().commandTypes['footprint-subscribe']??0)).toBe(subscriptions+1);
 await page.reload();await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.candles.length>100);
 await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toHaveText('7m ▾');
 await selectChartInterval(panel,'45m');await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0];return p.candles.length>30&&p.candles.every((c:any)=>c.aggregationEndMs-c.t===2700000);});
 expect(await page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].selection.interval)).toBe('15m');
 await selectChartInterval(panel,'1M');await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0];return p.candles.length>20&&p.candles.every((c:any)=>{const from=new Date(c.t),to=new Date(c.aggregationEndMs);return from.getUTCDate()===1&&to.getUTCDate()===1&&to.getUTCMonth()===(from.getUTCMonth()+1)%12;});});
 const month=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0],last=p.candles.at(-1);p.engine.tickCandleTimer();return {carrier:p.selection.interval,clock:p.engine.candleTimerDiagnostics().intervalSeconds,width:(last.aggregationEndMs-last.t)/1000,visible:p.selection.indicators.find((i:any)=>i.definitionId==='native.footprint-totals')?.visible};});
 expect(month.carrier).toBe('1d');expect(month.clock).toBe(month.width);expect(month.visible).toBe(true);expect(errors).toEqual([]);
});

test('built-in Volume and EMA consume the selected aggregation rather than the native source',async({page})=>{
 test.setTimeout(60000);await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.candles.length>100);
 const panel=page.locator('.candle-panel').first();await selectChartInterval(panel,'20m');await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0];return p.candles.length>100&&p.candles.every((c:any)=>c.aggregationEndMs-c.t===1200000);});
 await panel.getByRole('button',{name:'Indicators',exact:true}).click();const picker=panel.getByRole('dialog',{name:'Add an indicator',exact:true});await picker.getByRole('button',{name:'Add Volume',exact:true}).click();await picker.getByRole('button',{name:'Add EMA overlay',exact:true}).click();await picker.getByRole('button',{name:'Done',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>{
  const p=[...(window as any).__terminal.panels.values()][0],views=p.studyHost.views(),volume=views.find((s:any)=>s.scriptId==='builtin.volume-histogram')?.numericOutputs[0],ema=views.find((s:any)=>s.scriptId==='builtin.ema-overlay')?.numericOutputs[0];
  if(!volume?.available||!ema?.available||volume.values.length!==p.candles.length||ema.values.length!==p.candles.length)return {ready:false,views:views.map((v:any)=>({id:v.scriptId,status:v.status,outputs:v.numericOutputs.map((o:any)=>({available:o.available,values:o.values.length}))})),bars:p.candles.length};
  const matches=volume.values.every((value:number,i:number)=>Math.abs(value-p.candles[i].v)<1e-8&&volume.times[i]===p.candles[i].t);
  const i=ema.values.length-1,previous=ema.values[i-1],last=ema.values[i];
  return {ready:true,volumeAndTimes:matches,emaMatches:Number.isFinite(previous)&&Math.abs(last-(p.candles[i].c*2/21+previous*19/21))<1e-8,context:p.studyHost.diagnostics().context.interval,volume:[volume.values[0],p.candles[0].v],time:[volume.times[0],p.candles[0].t],ema:[previous,last,p.candles[i].c],settings:views.find((s:any)=>s.scriptId==='builtin.ema-overlay')?.settings};
 }),{timeout:15000}).toMatchObject({ready:true,volumeAndTimes:true,emaMatches:true,context:'20m'});
});
