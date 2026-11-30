import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {addIndicator} from './indicator-actions';
import {selectTheme} from './footer-actions';
test.use({storageState:{cookies:[],origins:[]}});
test('diagnostics-off production chart receives native Lighter CVD and reported OI',async({page})=>{
 test.skip(process.env.IQ_LIGHTER_PRODUCTION_PUBLIC!=='1','Explicit immutable production/public-data acceptance');test.setTimeout(120000);
 const response=await page.request.get('/__staging/release.json');expect(response.ok()).toBe(true);const {release}=await response.json();expect(release.configuration.diagnostics).toBe(false);
 const errors:string[]=[],policyErrors:string[]=[];page.on('console',m=>{if(m.type()==='error'&&/Content Security Policy|Refused to (?:load|execute|connect)/i.test(m.text()))policyErrors.push(m.text());});if(process.env.IQ_LOCAL_ACCOUNT_CSP==='1'){const shell=await page.request.get('/');expect(shell.headers()['content-security-policy']).toContain("script-src 'self'");}let btcRequests=0;page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/\/market-data\/v\d+\/(?:history\/)?(?:cvd|raw-open-interest)(?:\?|\/|$)/.test(r.url()))btcRequests++;});
 await page.goto('/');await expect(page.getByRole('button',{name:'Add Widget',exact:true})).toBeVisible({timeout:30000});expect(await page.evaluate(()=>typeof (window as any).__terminal)).toBe('undefined');await selectTheme(page,'dark');
 const worker=page.workers()[0];await worker.evaluate(()=>{
  const s=self as any,p=s.__nativeStudiesProbe={cvd:[] as any[],oi:[] as any[]},post=s.postMessage.bind(s);
  s.postMessage=(m:any,...args:any[])=>{
   if(m.type==='cvd-batch')for(const row of m.series)if(row.source==='lighter:perpetual:0:USDC'&&row.points.length){p.cvd.push({source:row.source,status:row.status,instrument:row.instrument,last:row.points.at(-1)});if(p.cvd.length>20)p.cvd.shift();}
   if(m.type==='raw-open-interest-native'&&m.instrument.id==='lighter:perpetual:0:USDC'&&m.observations.length){p.oi.push({instrument:m.instrument,status:m.status,count:m.observations.length,last:m.observations.at(-1)});if(p.oi.length>20)p.oi.shift();}
   return post(m,...args);
  };
 });
 const panel=page.locator('.candle-panel').first();await panel.getByRole('button',{name:'Chart market',exact:true}).click();const picker=page.getByRole('dialog',{name:'Chart market',exact:true});await picker.getByRole('combobox',{name:'Venue',exact:true}).selectOption('lighter');await picker.getByRole('combobox',{name:'Product',exact:true}).selectOption('perpetual');await picker.getByRole('combobox',{name:'Search chart markets'}).fill('ETH');await picker.locator('[data-market-id="lighter:perpetual:0:USDC"] .chart-market-pick').click();
 await addIndicator(panel,'Multi-Venue CVD');await addIndicator(panel,'Open Interest');
 const read=()=>worker.evaluate(()=>(self as any).__nativeStudiesProbe);
 await expect.poll(async()=>(await read()).cvd.length,{timeout:40000}).toBeGreaterThan(0);await expect.poll(async()=>(await read()).oi.length,{timeout:40000}).toBeGreaterThan(1);
 const observed=await read();expect(observed.cvd.at(-1).status).toBe('live');expect(observed.cvd.at(-1).instrument.base).toBe('ETH');expect(observed.oi.at(-1).last).toMatchObject({units:'USD',measurement:'reported-usd-notional',nativeSymbol:'0'});
 await expect(panel.locator('.cvd-end-labels')).toContainText('ETH');await expect(panel.locator('[data-open-interest=true]')).toContainText('USD');expect(errors).toEqual([]);expect(policyErrors).toEqual([]);expect(btcRequests).toBe(0);
 await page.screenshot({path:'artifacts/lighter-native-studies-production.png'});await writeFile('artifacts/lighter-native-studies-production.json',JSON.stringify({checkedAt:new Date().toISOString(),origin:new URL(page.url()).origin,frontend:release.frontend,backend:release.backend,diagnostics:false,fixture:false,errors,policyErrors,btcRequests,observed},null,2)+'\n');
});
