import {expect,test} from 'vitest';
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
 const refusal=new Response(null,{status:503,headers:{'retry-after':'1'}});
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
