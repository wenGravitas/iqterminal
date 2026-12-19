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

test('native final corrects a later REST receipt on the previous candle without reloading history',async({page,context})=>{
 await installHealthyStagingWorker(context,false);
 const id='chart-final',step=3600000,end=Math.floor(Date.now()/step)*step;
 await restoreChart(context,id);
 const final={t:end-step,o:46979.1,h:46995,l:46960,c:46960,v:63.045,quoteVolume:2961652.0266,closed:true,revision:end+102};
 const stale={...final,l:46962.3,c:46962.3,v:55.028,quoteVolume:2585159.371,revision:end+3769};
 let reads=0;
 await context.route('**/market-data/**',route=>{
  if(!new URL(route.request().url()).pathname.endsWith('/native-candles'))
   return route.fulfill({json:{version:1,watches:[],events:[],cursor:0}});
  reads++;
  const candles=Array.from({length:1000},(_,i)=>({...stale,t:end-(999-i)*step,closed:i<999}));
  return route.fulfill({json:{source:'binance-native-kline',candles}});
 });
 const previous=()=>page.evaluate(({id,t})=>(window as any).__terminal?.panels.get(id)?.candles.find((c:any)=>c.t===t),{id,t:final.t});
 await page.goto('/');
 await expect.poll(previous).toMatchObject(stale);
 const before=reads;
 await page.workers()[0].evaluate(candle=>{
  const socket=(globalThis as any).__stagingNativeFixture.sockets.find((s:any)=>s.readyState===1&&s.command?.interval==='1h');
  socket.onmessage({data:JSON.stringify({type:'native-candle',source:'binance-native-kline',interval:'1h',candle})});
 },final);
 await expect.poll(previous).toMatchObject(final);
 expect(reads).toBe(before);
});

test('focused chart restores before a stalled sibling with one native read per timeframe',async({page,context})=>{
 await installHealthyStagingWorker(context,false);
 await context.addInitScript(()=>{
  const panels=Object.fromEntries(['5m','1m'].map(interval=>['chart-'+interval,{
   id:'chart-'+interval,contentComponent:'candle',tabComponent:'compact-chart',title:interval,
   params:{venue:'binance',market:'perpetual',interval,type:'candle',studies:[],indicators:[]}
  }]));
  const data=Object.keys(panels).map((id,i)=>({type:'leaf',size:800,data:{views:[id],activeView:id,id:String(i+1)}}));
  const layout={grid:{root:{type:'branch',data,size:1000},width:1600,height:1000,orientation:'HORIZONTAL'},panels,activeGroup:'2'};
  localStorage.setItem('basis.layout.v1',JSON.stringify({version:5,layout}));
 });
 const reads:string[]=[];
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>release=resolve);
 await context.route('**/market-data/**',async route=>{
  const u=new URL(route.request().url());
  if(!u.pathname.endsWith('/native-candles'))return route.fulfill({json:{version:1,watches:[],events:[],cursor:0}});
  const interval=u.searchParams.get('interval')!;
  reads.push(interval);
  if(interval==='5m')await gate;
  const step=interval==='5m'?300000:60000,end=Math.floor(Date.now()/step)*step;
  const candles=Array.from({length:1000},(_,i)=>({t:end-(999-i)*step,o:80000,h:80050,l:79990,c:80020,v:2,revision:1,closed:i<999}));
  await route.fulfill({json:{source:'binance-native-kline',candles}});
 });
 const state=()=>page.evaluate(()=>{
  const t=(window as any).__terminal;
  return [t?.dock.activePanel?.id,...['1m','5m'].map(id=>t?.panels.get('chart-'+id)?.status.nativeHistory?.state)];
 });
 try{
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await expect.poll(state).toEqual(['chart-1m','ready','loading']);
  await expect.poll(()=>page.workers()[0].evaluate(()=>
   (globalThis as any).__stagingNativeFixture.sockets.map((s:any)=>s.command?.interval).filter(Boolean)
  )).toEqual(['1m','5m']);
 }finally{release();}
 await expect.poll(state).toEqual(['chart-1m','ready','ready']);
 expect(reads.sort()).toEqual(['1m','5m']);
});
