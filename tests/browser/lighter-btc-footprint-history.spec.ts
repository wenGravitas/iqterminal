import {selectChartInterval} from './interval-actions';
import {test,expect} from '@playwright/test';
import {setFootprint} from './indicator-actions';
test.use({storageState:{cookies:[],origins:[]}});
test('Lighter BTC 5m footprint retains visible native OHLC history',async({page})=>{
 test.skip(process.env.IQ_NATIVE_FOOTPRINT_PUBLIC!=='1','Explicit public venue verification');test.setTimeout(120000);
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).__terminal));const panel=page.locator('.candle-panel').first();await panel.getByRole('button',{name:'Chart market',exact:true}).click();const picker=page.getByRole('dialog',{name:'Chart market',exact:true});await picker.getByRole('combobox',{name:'Venue',exact:true}).selectOption('lighter');await picker.getByRole('combobox',{name:'Search chart markets'}).fill('BTC');await picker.locator('[data-market-id="lighter:perpetual:1:USDC"] .chart-market-pick').click();await selectChartInterval(panel,'5m');
 const read=()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return {bars:p.candles.length,mode:p.engine.mode,native:p.engine.nativeFootprintCandles,cellCandles:p.engine.footprint?.options().showCandle,series:p.engine.__priceVisibility,last:p.candles.at(-1)};});
 await expect.poll(async()=>(await read()).bars,{timeout:40000}).toBeGreaterThanOrEqual(499);await page.evaluate(()=>{const e=([...(window as any).__terminal.panels.values()][0] as any).engine,apply=e.series.applyOptions.bind(e.series);e.series.applyOptions=(options:any)=>{e.__priceVisibility=options;return apply(options);};});await setFootprint(panel,true);
 await expect.poll(async()=>(await read()).mode).toBe('footprint');await expect.poll(async()=>(await read()).series.visible).toBe(true);expect((await read()).cellCandles).toBe(false);await page.screenshot({path:'/tmp/iq-lighter-btc-5m-footprint-history.png'});
 await page.reload();await page.waitForFunction(()=>Boolean((window as any).__terminal));await expect.poll(async()=>(await read()).bars,{timeout:40000}).toBeGreaterThanOrEqual(499);expect((await read()).native).toBe(true);expect((await read()).cellCandles).toBe(false);
});
