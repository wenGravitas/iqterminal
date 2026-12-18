import {expect,test} from 'vitest';
import {ResidentBudget,workerReadBudget} from '../src/chart/resident-budget';
import {readHistoryJson,setHistoryTransferBudget} from '../src/feed/history-json';
import {HistoryScheduler} from '../src/feed/history-scheduler';

test('evict the oldest idle entry first and protect leased hidden producers',()=>{
 const ledger=new ResidentBudget(40),dropped:string[]=[];
 const entry=(id:string)=>ledger.reserve(10,'model',id,()=>dropped.push(id))!;
 const hidden=entry('hidden'),a=entry('a'),b=entry('b');
 hidden.pin();a.touch();
 const active=ledger.reserve(20,'geometry','visible')!;
 expect(dropped).toEqual(['b']);b.release();
 expect(ledger.reserve(11,'transfer')).toBeUndefined();
 expect(dropped).toEqual(['b','a']);
 expect(ledger.snapshot()).toMatchObject({pinned:30,used:30,untrackedNativeBytes:null});
 hidden.unpin();active.release();active.release();hidden.release();a.release();
 expect(ledger.snapshot().used).toBe(0);
});

test('reject before acquiring a stream reader and release on cancellation and validation failure',async()=>{
 const budget=new ResidentBudget(32);setHistoryTransferBudget(budget);
 try{
  const c=new AbortController();
  await expect(readHistoryJson(new Response('[]'),c.signal,17,v=>v)).rejects.toMatchObject({retryable:true});
  expect(budget.snapshot().highWater).toBe(0);
  const wait=readHistoryJson(new Response(new ReadableStream()),c.signal,16,v=>v);
  expect(budget.snapshot().used).toBe(32);c.abort();await expect(wait).rejects.toThrow();
  await expect(readHistoryJson(new Response('[]'),new AbortController().signal,16,()=>{throw Error();})).rejects.toThrow();
  expect(budget.snapshot().used).toBe(0);
 }finally{setHistoryTransferBudget();}
});
test.runIf(import.meta.env.VITE_INCREMENTAL_CHARTS==='1')('charge shared reads once until transport drain',async()=>{
 const scheduler=new HistoryScheduler(2,undefined,true),a=new AbortController(),b=new AbortController();
 let finish!:()=>void;
 const before=workerReadBudget.snapshot().used;
 const read=(c:AbortController)=>scheduler.read('same','candles',c.signal,()=>new Promise<void>(r=>{finish=r;})).catch(e=>e.name);
 const one=read(a),two=read(b);
 expect(workerReadBudget.snapshot().used-before).toBe(40*1024**2);
 a.abort();b.abort();await Promise.all([one,two]);
 expect(workerReadBudget.snapshot().used-before).toBe(40*1024**2);
 finish();await new Promise(r=>setTimeout(r,0));expect(workerReadBudget.snapshot().used).toBe(before);
});
