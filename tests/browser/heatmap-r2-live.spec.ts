import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {addIndicator} from './indicator-actions';

test('genuine OI current profile advances while history uses prepared tiles',async({page})=>{
 test.skip(process.env.IQ_HEATMAP_LIVE!=='1','Requires explicitly selected genuine OI follower');
 const name=process.env.IQ_HEATMAP_ARTIFACT??'real-live-profile';if(!/^[a-z0-9-]+$/.test(name))throw Error('Invalid artifact name');
 const requireDelayed=process.env.IQ_HEATMAP_REQUIRE_DELAYED==='1';if(requireDelayed)test.setTimeout(480000);
 await page.addInitScript(()=>localStorage.setItem('basis.theme.v1','dark'));
 await page.goto('/');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
 const panel=page.locator('.candle-panel').first(),selects=panel.locator('select');
 for(let i=0;i<await selects.count();i++)if(await selects.nth(i).locator('option[value="5m"]').count()){await selects.nth(i).selectOption('5m');break;}
 await addIndicator(panel,'Liquidation Map');await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();
 const dialog=panel.getByRole('dialog',{name:'Liquidation Map settings'});await dialog.getByLabel('Model type',{exact:true}).selectOption('estimated-oi');await dialog.getByLabel('Price grouping (native quote)',{exact:true}).fill('25');await dialog.getByRole('button',{name:'Apply',exact:true}).click();
 await page.waitForFunction(requireDelayed=>{const p=[...(window as any).__terminal.panels.values()][0] as any,c=p.liquidationMapView?.primitive.profile;return c?.cells.length&&Date.now()-c.at<90000&&p.liquidationMapView.tileView?.complete&&(!requireDelayed||c.quality.includes('oi-update-delayed'));},requireDelayed,{timeout:requireDelayed?300000:90000});
 const capture=()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView,c=v.primitive.profile;return{at:c.at,availableAt:c.availableAt,revision:c.revision,quality:c.quality,rows:c.cells.length,quantity:c.cells.reduce((n:number,r:any)=>n+r.quantity,0),leverage:[...new Set(c.cells.map((r:any)=>r.leverage))],settings:v.settings,diagnostics:v.diagnostics(),historyDataset:v.tileView.manifest.dataset};});
 const before=await capture();
 await page.waitForFunction(({revision,at})=>{const p=[...(window as any).__terminal.panels.values()][0] as any,c=p.liquidationMapView?.primitive.profile;return c?.revision>revision&&c.at>at&&Date.now()-c.at<90000;},{revision:before.revision,at:before.at},{timeout:90000});
 const after=await capture();expect(after.at).toBeGreaterThanOrEqual(before.at);expect(after.availableAt).toBeGreaterThan(before.availableAt);expect(after.historyDataset).toBe(before.historyDataset);expect(after.settings.projected).toBe(false);expect(after.leverage.sort((a:any,b:any)=>a-b)).toEqual([5,10,25,50,75,100]);
 await writeFile(`artifacts/liquidation-heatmap-r2/${name}.json`,JSON.stringify({kind:'genuine public Binance REST follower; headless Pi; not foreground performance',before,after},null,2));
 await page.screenshot({path:`artifacts/liquidation-heatmap-r2/${name}.png`});
});
