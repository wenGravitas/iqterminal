import {chromium} from '@playwright/test';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const base=process.env.IQ_MARKET_UI_URL??'http://127.0.0.1:5173';
const label=process.env.IQ_MARKET_UI_LABEL??(base.endsWith('5174')?'staging':'direct');
if(!/^[a-z0-9-]+$/.test(label))throw Error('Invalid evidence label');
const browser=await chromium.launch({executablePath:'/usr/lib/chromium/chromium',headless:true,args:['--ozone-platform=headless','--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1366,height:900},colorScheme:'dark',...(process.env.IQ_MARKET_UI_STORAGE?{storageState:process.env.IQ_MARKET_UI_STORAGE}:{})});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message)});
const result={base,sourceCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),observedAt:new Date().toISOString(),browser:browser.version(),platform:'Raspberry Pi aarch64; headless Chromium software rendering',catalogue:null,markets:[],errors};
const snapshot=()=>page.evaluate(()=>{const p=[...window.__terminal.panels.values()][0];return {series:p.selection,bars:p.candles.length,first:p.candles[0],last:p.candles.at(-1),status:p.status};});
try{
 await page.goto(base);await page.locator('.chart-toolbar').first().waitFor({timeout:60000});await page.locator('.chart-toolbar button').first().click();
 await page.getByRole('dialog',{name:'Chart market'}).waitFor();console.log('PICKER OPEN');
 for(let attempt=0;attempt<120;attempt++){const ready=await page.evaluate(async()=>{const states=JSON.parse(localStorage.getItem('iq.market-catalogue.v1')??'[]');return states.flatMap(s=>s.rows).length>1000&&!states.some(s=>s.state==='loading');});if(ready)break;await page.waitForTimeout(1000);}
 result.catalogue=await page.evaluate(async()=>{const states=JSON.parse(localStorage.getItem('iq.market-catalogue.v1')??'[]'),rows=states.flatMap(s=>s.rows);return {count:rows.length,currentPickerStatus:document.querySelector('.chart-market-picker[open] .dialog-status')?.textContent,states:states.map(({source,rows,...rest})=>({source,count:rows.length,...rest})),examples:rows.filter(r=>r.base==='ETH'||r.native==='xyz:GOLD').map(r=>({id:r.id,name:r.name,status:r.status}))};});console.log('CATALOGUE',JSON.stringify(result.catalogue));
 await page.getByRole('combobox',{name:'Search chart markets'}).fill('ETH');await page.screenshot({path:`${root}artifacts/market-selector-${label}-search.png`});
 const cases=process.env.IQ_MARKET_UI_CASES?JSON.parse(process.env.IQ_MARKET_UI_CASES):[['binance','spot','ETHUSDT'],['binance','perpetual','ETHUSDT'],['bybit','spot','ETHUSDT'],['bybit','perpetual','ETHUSDT'],['bybit','perpetual','ETHUSD'],['hyperliquid','perpetual','ETH'],['hyperliquid','spot','@107'],['hyperliquid','perpetual','xyz:GOLD'],['lighter','perpetual','0'],['lighter','spot','2048'],['coinbase','spot','ETH-USD']];
 for(const [venue,product,native]of cases){
  if(!await page.getByRole('dialog',{name:'Chart market'}).isVisible())await page.locator('.chart-toolbar button').first().click();
  const dialog=page.getByRole('dialog',{name:'Chart market'});await dialog.getByRole('combobox',{name:'Venue',exact:true}).selectOption(venue);await dialog.getByRole('combobox',{name:'Product',exact:true}).selectOption(product);await dialog.getByRole('combobox',{name:'Search chart markets'}).fill(native);
  const row=page.locator('.chart-market-row').filter({has:page.locator('button.chart-market-pick')});
  const id=await page.evaluate(async({venue,product,native})=>{return [...document.querySelectorAll('.chart-market-row')].map(row=>row.getAttribute('data-market-id')).find(id=>{const parts=id?.split(':');return parts?.[0]===venue&&parts[1]===product&&decodeURIComponent(parts[2])===native;});},{venue,product,native});
  if(!id){result.markets.push({venue,product,native,error:'Not discovered'});console.log('MISSING',venue,product,native);continue;}
  const chosen=page.locator('.chart-market-row').filter({has:page.locator('button.chart-market-pick')}).locator(`xpath=self::*[@data-market-id=${JSON.stringify(id)}]`);
  const marketRow=page.locator(`[data-market-id=${JSON.stringify(id)}]`);
  try{
   if(await marketRow.locator('.chart-market-star').getAttribute('aria-pressed')!=='true')await marketRow.locator('.chart-market-star').click();await marketRow.locator('.chart-market-pick').click();
   await page.waitForFunction(native=>{const p=[...window.__terminal.panels.values()][0];return p.selection.instrument?.native===native&&p.candles.length>5&&p.status.nativeHistory?.state==='ready'&&p.status.nativeHistory.loadedBars>5;},native,{timeout:80000});
   const before=await snapshot();await page.waitForFunction(({bar,updated})=>{const p=[...window.__terminal.panels.values()][0],last=p.candles.at(-1);return last&&(last.t>bar.t||['o','h','l','c','v'].some(key=>last[key]!==bar[key]))&&p.status.state==='live'&&p.status.lastUpdate>updated;},{bar:before.last,updated:before.status.lastUpdate},{timeout:65000});
   const after=await snapshot();result.markets.push({venue,product,native,id,liveChangedFields:['t','o','h','l','c','v'].filter(key=>before.last[key]!==after.last[key]),historyCount:before.bars,historyFirst:before.first,historyLast:before.last,liveLast:after.last,status:after.status});console.log('VERIFIED',venue,product,native,before.bars,after.last.revision);
  }catch(e){result.markets.push({venue,product,native,id,error:e.message,snapshot:await snapshot()});console.log('FAILED',venue,product,native,e.message.split('\n')[0]);if(await dialog.isVisible())await page.keyboard.press('Escape');}
 }
 await page.locator('.chart-toolbar button').first().click();const dialog=page.getByRole('dialog',{name:'Chart market'});await dialog.getByRole('combobox',{name:'Venue',exact:true}).selectOption('');await dialog.getByRole('combobox',{name:'Product',exact:true}).selectOption('');await dialog.getByRole('combobox',{name:'Search chart markets'}).fill('');await dialog.getByRole('button',{name:'Favourites',exact:true}).click();await page.screenshot({path:`${root}artifacts/market-selector-${label}-favourites.png`});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:`${root}artifacts/market-selector-${label}-narrow.png`});
}catch(e){result.error=e.message;console.log('ERROR',e.message);await page.screenshot({path:`${root}artifacts/market-selector-error.png`}).catch(()=>{});}
finally{await writeFile(`${root}artifacts/market-selector-${label}-live.json`,JSON.stringify(result,null,2));await page.context().storageState({path:`/tmp/iq-market-${label}-storage.json`}).catch(()=>{});await browser.close();}
