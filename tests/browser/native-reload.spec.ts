import {test,expect} from '@playwright/test';
import {installHealthyStagingWorker} from './staging-worker-fixture';

test('closed candle reload preview stays outside live data and yields to corrected native history',async({page,context})=>{
 await installHealthyStagingWorker(context);
 const id='chart-reload',step=3600000;
 await restoreChart(context,id);
 let release!:()=>void,hold=false,pages=0;
 const gate=new Promise<void>(r=>release=r);
 await context.route('**/market-data/**',async route=>{
  const u=new URL(route.request().url());
  if(!u.pathname.endsWith('/native-candles'))return route.fulfill({json:{version:1,watches:[],events:[],cursor:0}});
  if(u.searchParams.has('from'))pages++;
  if(hold)await gate;
  const now=Math.floor(Date.now()/step)*step;
  const candles=Array.from({length:1000},(_,i)=>({t:now-(999-i)*step,o:80000,h:80050,l:79990,c:hold?80025:80020,v:2,revision:hold?2:1,closed:i<999}));
  await route.fulfill({json:{source:'binance-native-kline',candles}});
 });
 const state=()=>page.evaluate(id=>{
  const p=(window as any).__terminal?.panels.get(id);
  return p&&{ready:!!p.closedReloadPreview(),length:p.candles.length,close:p.candles.at(-3)?.c,state:p.status.nativeHistory?.state};
 },id);
 await page.goto('/');
 await expect.poll(state).toMatchObject({ready:true,close:80020});
 await expect(page.locator('.native-reload')).toHaveCount(0);
 hold=true;pages=0;
 try{
  await page.reload();
  await expect(page.locator('.native-reload')).toContainText('Last close 80020');
  await expect.poll(state).toMatchObject({ready:false,state:'loading'});
  expect((await state()).length).toBeLessThan(3);
  expect(pages).toBe(0);
  await page.workers()[0].evaluate(step=>{
   for(const socket of (globalThis as any).__stagingNativeFixture.sockets){
    if(socket.readyState!==1||socket.command?.interval!=='1h')continue;
    const candle={t:Math.floor(Date.now()/step)*step-step,o:80000,h:80050,l:79990,c:80030,v:2,revision:Date.now(),closed:true};
    socket.onmessage({data:JSON.stringify({type:'native-candle',source:'binance-native-kline',interval:'1h',candle})});
   }
  },step);
  await expect(page.locator('.native-reload')).toHaveCount(0);
  expect((await state()).state).toBe('loading');
 }finally{release();}
 await expect.poll(state).toMatchObject({ready:true,state:'ready',close:80025});
 await expect(page.locator('.native-reload')).toHaveCount(0);
});

async function restoreChart(context:import('@playwright/test').BrowserContext,id:string){
 await context.addInitScript(id=>{
  const layout={grid:{root:{type:'branch',data:[{type:'leaf',data:{views:[id],activeView:id,id:'1'},size:1600}],size:1000},width:1600,height:1000,orientation:'HORIZONTAL'},
   panels:{[id]:{id,contentComponent:'candle',tabComponent:'compact-chart',title:'Candles',params:{venue:'binance',market:'perpetual',interval:'1h',type:'candle',studies:[],indicators:[]},minimumHeight:140,minimumWidth:220}},activeGroup:'1'};
  localStorage.setItem('basis.layout.v1',JSON.stringify({version:5,layout}));
 },id);
}

test('native capacity refusal retries the same bootstrap and restores the chart',async({page,context})=>{
 await installHealthyStagingWorker(context,false);
 const id='chart-retry',step=3600000;
 await restoreChart(context,id);
 const reads:{url:string;at:number}[]=[];
 await context.route('**/market-data/**',async route=>{
  const url=new URL(route.request().url());
  if(!url.pathname.endsWith('/native-candles'))return route.fulfill({json:{version:1,watches:[],events:[],cursor:0}});
  if(!url.searchParams.has('from')){
   reads.push({url:url.href,at:performance.now()});
   if(reads.length===1)return route.fulfill({status:503,headers:{'retry-after':'1'},json:{error:'Query capacity; retry'}});
  }
  const now=Math.floor(Date.now()/step)*step;
  const candles=Array.from({length:1000},(_,i)=>({t:now-(999-i)*step,o:80000,h:80050,l:79990,c:80020,v:2,revision:1,closed:i<999}));
  await route.fulfill({json:{source:'binance-native-kline',candles}});
 });
 await page.goto('/');
 await expect.poll(()=>page.evaluate(id=>{
  const p=(window as any).__terminal?.panels.get(id);
  return [p?.status.nativeHistory?.state,p?.candles.length,p?.candles.at(-3)?.c];
 },id)).toEqual(['ready',1000,80020]);
 expect(reads).toHaveLength(2);
 expect(reads[1]!.url).toBe(reads[0]!.url);
 const delay=reads[1]!.at-reads[0]!.at;
 expect(delay).toBeGreaterThanOrEqual(990);
 console.log('Native capacity retry ms',Math.round(delay));
});
