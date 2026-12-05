import {test,expect} from '@playwright/test';
import {selectChartInterval} from './interval-actions';

test('chart header interval selection retains the native feed and saved interval',async({page})=>{
 test.setTimeout(60000);
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?fixture=1');await page.waitForFunction(()=>!!(window as any).__terminal?.panels.size);
 const panel=page.locator('.candle-panel').first();
 await selectChartInterval(panel,'5m');
 await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toHaveText('5m ▾');
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].selection.interval)).toBe('5m');
 await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0];return p.candles.length>100&&p.candles[1].t-p.candles[0].t===300000;})).toBe(true);
 const subscriptions=await page.evaluate(()=>(window as any).__terminal.feed.protocolDiagnostics().commandTypes.subscribe??0);
 await panel.getByRole('button',{name:'Choose interval',exact:true}).click();
 await page.getByRole('dialog',{name:'Candle interval',exact:true}).getByRole('button',{name:'Remove 15m from favourites',exact:true}).click();await page.keyboard.press('Escape');
 expect(await page.evaluate(()=>(window as any).__terminal.feed.protocolDiagnostics().commandTypes.subscribe??0)).toBe(subscriptions);
 await page.reload();await page.waitForFunction(()=>!!(window as any).__terminal?.panels.size);
 await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toHaveText('5m ▾');
 await selectChartInterval(panel,'1h');await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toHaveText('1h ▾');
 await page.evaluate(()=>{const t=(window as any).__terminal,first=[...t.panels.keys()][0];for(const p of [...t.dock.panels])if(p.id!==first)t.dock.removePanel(p);});
 await expect(page.locator('.interval-dialog')).toHaveCount(1);expect(errors).toEqual([]);
});
