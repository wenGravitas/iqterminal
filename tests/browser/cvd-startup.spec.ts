import {test,expect} from '@playwright/test';
import {nativeInstance} from '../../src/indicators/model';
import {CVD_ID} from '../../src/feed/cvd';
import {installHealthyStagingWorker} from './staging-worker-fixture';

test.use({storageState:{cookies:[],origins:[]}});
test('restored CVD hands a pending spot read to the panel without delaying candles or duplicating snapshots',async({page,context})=>{
 await installHealthyStagingWorker(context,false);
 const id='chart-cvd-startup',step=60_000,now=Math.floor(Date.now()/step)*step;
 const cvd=nativeInstance(CVD_ID,{sources:['binance:spot','binance:perpetual'],anchor:'continuous',origin:now-5*step});
 await context.addInitScript(({id,cvd})=>{
  const layout={grid:{root:{type:'branch',data:[{type:'leaf',data:{views:[id],activeView:id,id:'1'},size:1600}],size:1000},width:1600,height:1000,orientation:'HORIZONTAL'},
   panels:{[id]:{id,contentComponent:'candle',tabComponent:'compact-chart',title:'Candles',params:{venue:'binance',market:'perpetual',interval:'1m',type:'candle',studies:[],indicators:[cvd]},minimumHeight:140,minimumWidth:220}},activeGroup:'1'};
  localStorage.setItem('basis.layout.v1',JSON.stringify({version:5,layout}));
  const commands:string[]=(window as any).__startupCommands=[],post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(message:any,transfer?:any){
   if(message.type?.startsWith('cvd-'))commands.push(message.type);
   return post.call(this,message,transfer);
  };
 },{id,cvd});
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>release=resolve),reads:string[]=[];
 await context.route('**/market-data/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.endsWith('/native-candles')){
   const candles=Array.from({length:1000},(_,i)=>({t:now-(999-i)*step,o:80000,h:80050,l:79990,c:80020,v:2,revision:1,closed:i<999}));
   return route.fulfill({json:{source:'binance-native-kline',candles}});
  }
  if(!url.pathname.endsWith('/cvd'))return route.fulfill({json:{version:1,watches:[],events:[],cursor:0}});
  const market=url.searchParams.get('market'),since=url.searchParams.get('since');
  reads.push(market+':'+since);
  if(market==='spot')await gate;
  const from=now-3*step,revision=1,snapshot=since==='0';
  const buckets=snapshot?[10,-4,2].map((base,i)=>({time:from+i*step,base,quote:base*80000,revision})):[];
  return route.fulfill({json:{version:1,source:'binance:'+market+':BTCUSDT',stepMs:step,from,to:now,revision,snapshot,watermark:7,baseUnit:'BTC',quoteUnit:'USDT',buckets,coverage:{from,to:now,gaps:[]},status:'live',asOf:now}});
 });
 const latest=(source:string)=>page.evaluate(({id,source})=>{
  const panel=(window as any).__terminal?.panels.get(id);
  const point=panel?.cvdView?.model.sources.get(source)?.points.at(-1);
  return {ready:panel?.candles.length>50,base:point?.base,quote:point?.quote};
 },{id,source});
 const header=page.locator(`.pane-indicator-host .active-indicator[data-definition-id="${CVD_ID}"]`);
 const controls=page.locator('.pane-indicator-host .cvd-controls');
 try{
  await page.goto('/');
  // The restored pane must finish layout independently of the gated source.
  await expect(header).toBeVisible();
  await expect(controls).toBeVisible();
  await expect.poll(()=>latest('binance:perpetual')).toEqual({ready:true,base:8,quote:640000});
  expect(await page.evaluate(()=>(window as any).__startupCommands.filter((c:string)=>['cvd-prime-spot','cvd-subscribe'].includes(c)))).toEqual(['cvd-prime-spot','cvd-subscribe']);
 }finally{release();}
 await expect.poll(()=>latest('binance:spot')).toEqual({ready:true,base:8,quote:640000});
 await expect(header).toHaveCount(1);
 await expect(controls).toBeVisible();
 await expect.poll(()=>reads.includes('spot:1')).toBe(true);
 expect(reads.filter(r=>r.endsWith(':0')).sort()).toEqual(['perpetual:0','spot:0']);
});
