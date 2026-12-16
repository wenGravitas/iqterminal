import {test,expect} from '@playwright/test';

test('scoped worker keeps mixed CVD on v1 alongside an exact perpetual subscription',async({page,context})=>{
 test.skip(process.env.IQ_TEST_CVD_SELECT!=='1','Isolated source selection build only');
 const calls=new Set<string>(),minute=60000;
 await context.route('**/__cvd-select',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await context.route('**/market-data/**',route=>{
  const u=new URL(route.request().url()),p=u.searchParams;
  if(!u.pathname.endsWith('/cvd'))return route.fulfill({status:404});
  const exact=u.pathname.endsWith('/v2/cvd'),source=(p.get('venue')??'binance')+':'+p.get('market');
  calls.add((exact?'v2/':'v1/')+source);
  const asOf=Date.now(),to=exact?Number(p.get('to')):Math.ceil(asOf/minute)*minute;
  const from=exact?Number(p.get('from')):to-2*minute;
  const shared={source:source+':BTCUSDT',stepMs:minute,baseUnit:'BTC',quoteUnit:'USDT',asOf,
   status:'live',from,to,snapshot:true,revision:1,coverage:{from,to:Math.min(to,asOf),gaps:[]}};
  const payload=exact?{...shared,version:2,watermark:'42',watermarkKind:'aggregate-execution-id',
   semantics:'native-recorded-execution-minute-observations',incarnation:'12345678-1234-4abc-8abc-123456789abc',
   revisionScope:'incarnation',replacement:'requested-range',fullProjectionAt:asOf,retainedFrom:Math.floor(asOf/86400000)*86400000-86400000,
   sparse:true,cumulative:false,financialAccepted:false,currentReconciled:false,retirementAuthorized:false,
   buckets:[]}:{...shared,version:1,watermark:42,buckets:[{time:from,base:2,quote:3,revision:1}]};
  return route.fulfill({json:payload});
 });
 await page.goto('/__cvd-select');
 const worker=await page.evaluateHandle(()=>{
  const worker=new Worker('/src/feed/worker.ts',{type:'module'});
  const received=new Set<string>();
  worker.onmessage=({data})=>{
   if(data.type!=='cvd-batch')return;
   const id=data.ids[0];
   for(const series of data.series)if(series.points.length)received.add(id+'/'+series.source);
   worker.postMessage({type:'cvd-ack',id,generation:data.generation,batchId:data.batchId});
  };
  const to=Math.ceil(Date.now()/60000)*60000,from=to-2*60000;
  for(const [id,sources] of [['only',['binance:perpetual']],['mixed',['binance:spot','binance:perpetual','bybit:perpetual']]]){
   worker.postMessage({type:'cvd-subscribe',id,request:{sources,anchor:'custom',origin:from,custom:from}});
   worker.postMessage({type:'cvd-viewport',id,from,to,stepMs:60000});
  }
  return {worker,received};
 });
 try{
  await expect.poll(()=>worker.evaluate(x=>[...x.received].sort()),{timeout:10000}).toEqual([
   'mixed/binance:perpetual','mixed/binance:spot','mixed/bybit:perpetual','only/binance:perpetual']);
  expect([...calls].sort()).toEqual(['v1/binance:perpetual','v1/binance:spot','v1/bybit:perpetual','v2/binance:perpetual']);
 }finally{await worker.evaluate(x=>x.worker.terminate());}
});
