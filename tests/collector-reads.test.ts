import {expect,test,vi} from 'vitest';
import {collectorReads} from '../src/feed/collector-reads';

const root='/market-data/v1/',native=root+'native-candles?interval=',oi=root+'raw-open-interest?from=1',
 net=root+'net-positioning?from=2',cvd=root+'cvd?since=3',liq=root+'liquidations?cursor=4';

function harness(){
 const calls:{url:string;init?:RequestInit;finish:(response:Response)=>void;fail:(reason:Error)=>void}[]=[];
 const read=collectorReads((input,init)=>new Promise<Response>((finish,fail)=>calls.push({url:String(input),init,finish,fail})));
 const candles=[read(native+'1h'),read(native+'5m')];
 const paths=()=>calls.map(c=>c.url);
 const finish=(i:number)=>calls[i].finish(new Response());
 async function close(){
  finish(0);finish(1);await Promise.all(candles);
  for(const call of calls.slice(2))call.finish(new Response());
 }
 return {read,calls,paths,finish,close};
}

test('two native reads leave one FIFO study lane until a candle socket frees',async()=>{
 const h=harness(),init={signal:new AbortController().signal};
 const a=h.read(liq),b=h.read(net,init),c=h.read(oi),d=h.read(cvd);
 expect(h.paths().slice(2)).toEqual([liq]);
 const refusal=new Response(null,{status:503});
 h.calls[2].finish(refusal);
 expect(await a).toBe(refusal);
 expect(h.paths().slice(2)).toEqual([liq,net]);
 expect(h.calls[3].init).toBe(init);
 h.finish(0);
 await Promise.resolve();await Promise.resolve();
 expect(h.paths().slice(2)).toEqual([liq,net,oi,cvd]);
 await h.close();await Promise.all([b,c,d]);
});
test('an aborted wait never dispatches and failed reads release the next consumer',async()=>{
 const h=harness(),controller=new AbortController();
 const a=h.read(oi),b=h.read(net,{signal:controller.signal}),c=h.read(cvd);
 controller.abort();
 await expect(b).rejects.toBe(controller.signal.reason);
 h.calls[2].fail(Error('offline'));
 await expect(a).rejects.toThrow('offline');
 expect(h.paths().slice(2)).toEqual([oi,cvd]);
 await h.close();await c;
});
test('abort during promotion releases the reserved slot before dispatch',async()=>{
 const h=harness(),controller=new AbortController();
 const a=h.read(oi),b=h.read(net,{signal:controller.signal}),c=h.read(liq);
 h.finish(2);await Promise.resolve();controller.abort();
 await expect(b).rejects.toBe(controller.signal.reason);
 expect(h.paths().slice(2)).toEqual([oi,liq]);
 await h.close();await Promise.all([a,c]);
});
test('native pages, maps, different versions and writes bypass study admission',async()=>{
 const h=harness(),a=h.read(net),b=h.read(oi);
 const paths=[native+'1m&from=1',root+'liquidation-map?from=1',root+'heatmap?from=2','/market-data/v2/history/cvd?from=2'];
 const other=paths.map(url=>h.read(url));
 other.push(h.read(cvd,{method:'POST'}));
 expect(h.paths().slice(2)).toEqual([net,...paths,cvd]);
 h.finish(2);await a;
 expect(h.paths().at(-1)).toBe(oi);
 await h.close();await Promise.all([b,...other]);
});
test('local waiting is bounded and returns to normal proxy admission on overflow',async()=>{
 const h=harness(),reads=Array.from({length:18},(_,i)=>h.read(net+'&id='+i));
 expect(h.paths().slice(2)).toEqual([net+'&id=0',net+'&id=17']);
 await h.close();await Promise.all(reads);
 expect(h.calls).toHaveLength(20);
});

test('capacity prevents a cascade across queued and new studies, then admits one recovery read',async()=>{
 vi.useFakeTimers();
 try{
  const h=harness(),a=h.read(oi),b=h.read(net);
  const refusal=new Response(null,{status:503,headers:{'Retry-After':'1'}});
  h.calls[2].finish(refusal);
  expect(await a).toBe(refusal);
  const c=h.read(cvd),d=h.read(native+'15m');
  h.finish(0);h.finish(1);h.finish(3);await d;
  await vi.advanceTimersByTimeAsync(999);
  expect(h.paths().slice(2)).toEqual([oi,native+'15m']);
  await vi.advanceTimersByTimeAsync(1);
  expect(h.paths().slice(4)).toEqual([net]);
  h.finish(4);await b;
  expect(h.paths().slice(4)).toEqual([net,cvd]);
  h.finish(5);await c;
  expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});

test('abort removes the cooldown timer and a later refusal extends the shared deadline',async()=>{
 vi.useFakeTimers();
 try{
  const refuse=()=>new Response(null,{status:503,headers:{'Retry-After':'1'}});
  const h=harness(),a=h.read(oi);
  h.calls[2].finish(refuse());await a;
  const controller=new AbortController(),b=h.read(net,{signal:controller.signal});
  controller.abort();await expect(b).rejects.toBe(controller.signal.reason);
  expect(vi.getTimerCount()).toBe(0);
  const c=h.read(cvd),d=h.read(liq);
  await vi.advanceTimersByTimeAsync(1000);
  h.calls[3].finish(refuse());await c;
  await vi.advanceTimersByTimeAsync(999);
  expect(h.paths().slice(2)).toEqual([oi,cvd]);
  await vi.advanceTimersByTimeAsync(1);
  h.finish(4);await d;await h.close();
  expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});

test('spot and perpetual may overlap under native pressure with a single shared capacity probe',async()=>{
 vi.useFakeTimers();
 try{
  const h=harness(),spot=root+'cvd?market=spot&since=0';
  const a=h.read(spot),b=h.read(net),c=h.read(spot);
  expect(h.paths().slice(2)).toEqual([spot,net]);
  h.calls[2].finish(new Response(null,{status:503,headers:{'Retry-After':'1'}}));
  await a;h.finish(3);await b;
  const d=h.read(oi);
  await vi.advanceTimersByTimeAsync(999);expect(h.calls).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(1);expect(h.paths().slice(2)).toEqual([spot,net,spot]);
  h.finish(4);await c;await vi.advanceTimersByTimeAsync(1);
  expect(h.paths().at(-1)).toBe(oi);
  await h.close();await d;
 }finally{vi.useRealTimers();}
});
