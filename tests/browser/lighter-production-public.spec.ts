import {selectChartInterval} from './interval-actions';
import {test,expect,type Page} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {selectTheme} from './footer-actions';

async function add(page:Page,name:string){
 await page.getByRole('button',{name:'Add Widget',exact:true}).click();
 await page.getByRole('dialog',{name:'Add Widget',exact:true}).getByRole('button',{name:`Add ${name}`,exact:true}).click();
}
async function pick(page:Page,title:string){
 const picker=page.getByRole('dialog',{name:title,exact:true});
 await picker.getByRole('combobox',{name:'Venue',exact:true}).selectOption('lighter');
 await picker.getByRole('combobox',{name:'Product',exact:true}).selectOption('perpetual');
 await picker.getByRole('combobox',{name:'Search chart markets'}).fill('ETH');
 await picker.locator('[data-market-id="lighter:perpetual:0:USDC"] .chart-market-pick').click();
}

test('immutable production UI receives genuine Lighter books, prints and native candles',async({page})=>{
 test.skip(process.env.IQ_LIGHTER_PRODUCTION_PUBLIC!=='1','Explicit immutable production/public-data acceptance only');
 test.setTimeout(150000);
 const response=await page.request.get('/__staging/release.json');expect(response.ok()).toBe(true);
 const envelope=await response.json();expect(envelope.ok).toBe(true);const release=envelope.release;expect(release.configuration.diagnostics).toBe(false);expect(release.configuration.dataMode).toBe('staging');
 await page.goto('/');await expect(page.getByRole('button',{name:'Add Widget',exact:true})).toBeVisible({timeout:30000});
 expect(await page.evaluate(()=>typeof (window as any).__terminal)).toBe('undefined');
 await selectTheme(page,'dark');
 // Observation only: retain real transport and normal worker delivery. Public
 // messages are summarized in a bounded buffer; no fixture payload is injected.
 const worker=page.workers()[0];
 await worker.evaluate(()=>{
  const scope=self as any,p=scope.__productionPublicProbe={opened:0,closed:0,books:[] as any[],candles:[] as any[]};
  const Native=self.WebSocket;self.WebSocket=new Proxy(Native,{construct(target,args){const socket=Reflect.construct(target,args);if(String(args[0])==='wss://mainnet.zklighter.elliot.ai/stream'){p.opened++;socket.addEventListener('close',()=>p.closed++);}return socket;}});
  const post=scope.postMessage.bind(scope);
  scope.postMessage=(message:any,...args:any[])=>{
   if(message.type==='depth-matrix-batch'&&message.settings.instrument?.id==='lighter:perpetual:0:USDC'){
    p.books.push({instrument:message.settings.instrument,columns:message.columns.map((c:any)=>({source:c.source,state:c.state,cursor:c.cursor,rows:c.rows.length,quantityUnit:c.quantityUnit,notionalUnit:c.notionalUnit,bestBid:c.bestBid,bestAsk:c.bestAsk}))});if(p.books.length>100)p.books.shift();
   }
   if(['snapshot','patch'].includes(message.type)&&message.key==='lighter:perpetual:0:USDC:0:1m'){
    p.candles.push({type:message.type,key:message.key,count:message.candles.length,first:message.candles[0],last:message.candles.at(-1)});if(p.candles.length>100)p.candles.shift();
   }
   return post(message,...args);
  };
 });
 await add(page,'Trade Ticker');const ticker=page.locator('.trade-ticker');
 await ticker.getByRole('button',{name:'Select Lighter ticker market',exact:true}).click();await pick(page,'Ticker market');
 await expect(ticker.locator('.ticker-row').first()).toContainText('ETH',{timeout:30000});
 const first=await ticker.locator('.ticker-row').first().getAttribute('data-execution-id');
 await expect.poll(()=>ticker.locator('.ticker-row').first().getAttribute('data-execution-id'),{timeout:30000}).not.toBe(first);
 await add(page,'Order Book');const book=page.locator('.order-book-panel');
 await book.getByRole('button',{name:'Order Book settings',exact:true}).click();await book.getByRole('button',{name:'Select Lighter market',exact:true}).click();await pick(page,'Order Book market');
 await expect.poll(()=>worker.evaluate(()=>{const p=(self as any).__productionPublicProbe;return p.books.some((b:any)=>b.columns.some((c:any)=>c.state==='live'&&c.rows>0));}),{timeout:30000}).toBe(true);
 const before=await worker.evaluate(()=>(self as any).__productionPublicProbe.books.at(-1));
 await expect.poll(()=>worker.evaluate(()=>(self as any).__productionPublicProbe.books.at(-1).columns[0].cursor),{timeout:30000}).toBeGreaterThan(before.columns[0].cursor);
 const after=await worker.evaluate(()=>(self as any).__productionPublicProbe.books.at(-1));expect(after.columns[0].quantityUnit).toBe('ETH');expect(after.columns[0].notionalUnit).toBe('USD');
 expect(await worker.evaluate(()=>(self as any).__productionPublicProbe.opened)).toBe(1);
 await page.screenshot({path:'artifacts/lighter-production-public.png'});
 const print=await ticker.locator('.ticker-row').first().getAttribute('data-execution-id');await page.getByRole('button',{name:'Close Order Book',exact:true}).click();
 await expect.poll(()=>ticker.locator('.ticker-row').first().getAttribute('data-execution-id'),{timeout:30000}).not.toBe(print);
 const rows=await ticker.locator('.ticker-row').allTextContents();await page.getByRole('button',{name:'Close Trade Ticker · ETH',exact:true}).click();
 await expect.poll(()=>worker.evaluate(()=>(self as any).__productionPublicProbe.closed)).toBe(1);
 const socketPhase=await worker.evaluate(()=>({opened:(self as any).__productionPublicProbe.opened,closed:(self as any).__productionPublicProbe.closed}));
 const chart=page.locator('.candle-panel').first();await selectChartInterval(chart,'1m');
 await chart.getByRole('button',{name:'Chart market',exact:true}).click();await pick(page,'Chart market');
 await expect.poll(()=>worker.evaluate(()=>(self as any).__productionPublicProbe.candles.some((c:any)=>c.type==='snapshot'&&c.count>5)),{timeout:40000}).toBe(true);
 const history=await worker.evaluate(()=>(self as any).__productionPublicProbe.candles.find((c:any)=>c.type==='snapshot'&&c.count>5));
 await expect.poll(()=>worker.evaluate((last:any)=>(self as any).__productionPublicProbe.candles.some((c:any)=>c.type==='patch'&&c.last&&['t','o','h','l','c','v'].some(k=>c.last[k]!==last[k])),history.last),{timeout:40000}).toBe(true);
 const live=await worker.evaluate(()=>(self as any).__productionPublicProbe.candles.filter((c:any)=>c.type==='patch').at(-1));
 await writeFile('artifacts/lighter-production-public.json',JSON.stringify({checkedAt:new Date().toISOString(),origin:new URL(page.url()).origin,releaseId:release.releaseId,frontend:release.frontend,backend:release.backend,diagnostics:false,fixture:false,bookBefore:before,bookAfter:after,sockets:socketPhase,prints:rows.slice(0,5),history,live},null,2)+'\n');
});
