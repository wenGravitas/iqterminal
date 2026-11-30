import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {addIndicator} from './indicator-actions';
test.use({storageState:{cookies:[],origins:[]}});
test('native Lighter ETH OI reports live USD notional and survives workspace reload',async({page})=>{
 test.skip(process.env.IQ_NATIVE_OI_PUBLIC!=='1','Explicit public-mainnet market-data check');test.setTimeout(120000);
 const suffix=process.env.IQ_NATIVE_OI_STAGING==='1'?'-staging':'';
 const id='lighter:perpetual:0:USDC',errors:string[]=[];let legacyRequests=0;
 page.on('pageerror',error=>errors.push(error.message));page.on('request',r=>{if(/\/market-data\/v\d+\/(?:history\/)?raw-open-interest(?:\?|\/|$)/.test(r.url()))legacyRequests++;});
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).__terminal));
 const panel=page.locator('.candle-panel').first();await panel.getByRole('button',{name:'Chart market',exact:true}).click();const picker=page.getByRole('dialog',{name:'Chart market',exact:true});
 await picker.getByRole('combobox',{name:'Venue',exact:true}).selectOption('lighter');await picker.getByRole('combobox',{name:'Product',exact:true}).selectOption('perpetual');await picker.getByRole('combobox',{name:'Search chart markets',exact:true}).fill('ETH');await picker.locator(`[data-market-id="${id}"] .chart-market-pick`).click();
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].diagnostics().bars),{timeout:30000}).toBeGreaterThanOrEqual(500);
 await addIndicator(panel,'Open Interest');
 const state=()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,d=p.openInterestData;return {settings:d.settingsSnapshot(),diagnostics:d.diagnostics(),lines:[...d.viewFrame().lines.values()],outputs:p.outputRegistry.outputsForOwner(d.instanceId).map((o:any)=>({title:o.title,unit:o.unit,available:o.available})),bars:p.candles.length};});
 try{await expect.poll(async()=>(await state()).diagnostics.retainedObservations,{timeout:40000}).toBeGreaterThan(0);}catch(error){await writeFile(`/tmp/iq-native-oi-failure${suffix}.json`,JSON.stringify({state:await state(),feeds:await page.evaluate(()=>(window as any).__terminal.feed.feedStatusSnapshot())},null,2));throw error;}
 const first=await state();await expect.poll(async()=>(await state()).diagnostics.retainedObservations,{timeout:40000}).toBeGreaterThan(first.diagnostics.retainedObservations);
 const observed=await state();expect(observed.settings.instrument.id).toBe(id);expect(observed.lines.find((l:any)=>l.id==='lighter').points.at(-1).unit).toBe('USD');expect(observed.outputs.every((o:any)=>o.unit==='USD')).toBe(true);expect(observed.diagnostics.native.status.state).toBe('live');
 await panel.getByRole('button',{name:'Open Interest settings',exact:true}).click();const settings=page.getByRole('dialog',{name:'Open Interest settings',exact:true});await expect(settings).toContainText('USDC');await settings.getByRole('button',{name:'Close Open Interest settings',exact:true}).click();
 await page.screenshot({path:`artifacts/lighter-native-oi-public${suffix}.png`});await page.setViewportSize({width:720,height:860});await page.screenshot({path:`artifacts/lighter-native-oi-public${suffix}-narrow.png`});
 await page.waitForTimeout(400);await page.reload();await page.waitForFunction(()=>Boolean((window as any).__terminal));await expect.poll(async()=>(await state()).settings.instrument?.id).toBe(id);await expect.poll(async()=>(await state()).diagnostics.retainedObservations,{timeout:40000}).toBeGreaterThan(0);
 expect(legacyRequests).toBe(0);expect(errors).toEqual([]);await writeFile(`artifacts/lighter-native-oi-public${suffix}.json`,JSON.stringify({checkedAt:new Date().toISOString(),origin:new URL(page.url()).origin,fixture:false,publicOnly:true,legacyRequests,errors,first,observed,reloaded:await state()},null,2)+'\n');
});
