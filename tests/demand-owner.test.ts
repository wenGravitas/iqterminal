import {expect,it} from 'vitest';
import {DemandOwner,segmentKey,retryDelay,CapacityError,type Demand} from '../src/history/demand-owner';
const budget={slots:2,family:1,queue:16,products:8,leases:32,encoded:128,decoded:512};
const demand:Demand={product:'A',principal:'one',consumer:'panel',generation:1,priority:'visible',window:{from:1,to:2},limits:{encodedBytes:8,decodedBytes:32,rows:100,deadlineMs:5000}};
const signal=new AbortController().signal;
it('shares overlapping segments per cut and releases interest independently',async()=>{
 const owner=new DemandOwner(budget);
 let calls=0;
 const read=(hash:string,revision=1)=>owner.acquire(demand,segmentKey('A',hash,revision),'map',signal,async()=>++calls);
 const a=read('x'),b=read('x'),c=read('y'),d=read('x',2);
 a.lease.release();
 await expect(a.result).rejects.toMatchObject({name:'AbortError'});
 expect(await Promise.all([b.result,c.result,d.result])).toEqual([1,2,3]);
 expect(owner.diagnostics()).toMatchObject({coalesced:1,encodedBytes:0,active:0});
});
it('last lease aborts, retains draining bytes, and rejects stale generations',async()=>{
 const owner=new DemandOwner(budget);
 let release!:()=>void,shared!:AbortSignal;
 const t=owner.acquire(demand,'a','map',signal,s=>{shared=s;return new Promise<void>(r=>release=r);});
 await Promise.resolve();t.lease.release();await expect(t.result).rejects.toThrow();
 expect(shared.aborted).toBe(true);expect(owner.diagnostics().encodedBytes).toBe(8);
 release();
 await expect(owner.acquire(demand,'a','map',signal,async()=>1,()=>2).result).rejects.toMatchObject({name:'AbortError'});
});
it('reserves live capacity, rotates principals then products and services background under visible demand',async()=>{
 const owner=new DemandOwner(budget),order:string[]=[];
 let release!:()=>void;
 const hold=owner.acquire(demand,'block','a',signal,()=>new Promise<void>(r=>release=r));
 await Promise.resolve();
 const add=(name:string,overrides:Partial<Demand>={})=>owner.acquire({...demand,...overrides},name,'a',signal,async()=>{order.push(name);}).result;
 const pending=[add('A'),add('A2'),add('B',{product:'B'}),add('two',{principal:'two'}),add('prefetch',{priority:'prefetch'}),add('build',{priority:'build'})];
 await add('current',{priority:'live'});expect(order).toEqual(['current']);
 release();await hold.result;await Promise.all(pending);
 expect(order.slice(1,3)).toEqual(['two','prefetch']);
 expect(order.indexOf('B')).toBeLessThan(order.indexOf('A2'));
 expect(order.indexOf('build')).toBeLessThan(order.indexOf('A2'));
});
it('bounds queues, bytes and jitter before dispatch',async()=>{
 const owner=new DemandOwner({...budget,queue:2});
 const add=(id:string)=>owner.acquire(demand,id,'a',signal,async()=>1);
 expect(()=>owner.acquire({...demand,limits:{...demand.limits,decodedBytes:513}},'x','a',signal,async()=>0)).toThrow(CapacityError);
 const a=add('a'),b=add('b');expect(()=>add('c')).toThrow('queue');
 await Promise.all([a.result,b.result]);
 expect(retryDelay(0,()=>0)).toBe(500);expect(retryDelay(100,()=>1)).toBe(30000);
});

import {ResidentBudget,SegmentBatches} from '../src/history/budget';
it('holds overlapping segment reservations until the last batch exits and caps resident memory',()=>{
 const groups=new SegmentBatches<string>(),key=(k:string)=>k;
 const [ab]=groups.reserve(['a','b'],key,64),[shared,c]=groups.reserve(['b','c'],key,64);
 expect(shared).toBe(ab);expect(c).toEqual(['c']);
 groups.release(ab,key);
 expect(groups.reserve(['b'],key,64)[0]).toBe(shared);
 groups.release(shared,key);groups.release(shared,key);groups.release(c,key);
 expect(groups.reserve(['b'],key,64)[0]).toEqual(['b']);
 const budget=new ResidentBudget(100);
 budget.replace('one',70);budget.replace('two',30);
 expect(()=>budget.replace('three',1)).toThrow(CapacityError);
 budget.replace('one',0);expect(budget.diagnostics().residentBytes).toBe(30);
});

it('serializes competing historical indicator pages without occupying live capacity',async()=>{
 const owner=new DemandOwner({...budget,slots:3,family:2,serialGroup:['positioning','liquidation-chart']});
 const order:string[]=[];
 let unblock!:()=>void;
 const first=owner.acquire(demand,'one','positioning',signal,async()=>{
  order.push('first');await new Promise<void>(resolve=>{unblock=resolve;});
 });
 const other=owner.acquire({...demand,product:'B'},'two','liquidation-chart',signal,async()=>{order.push('second');});
 const live=owner.acquire({...demand,product:'C',priority:'live'},'three','cvd',signal,async()=>{order.push('live');});
 await live.result;expect(order).toEqual(['first','live']);
 unblock();await Promise.all([first.result,other.result]);expect(order).toEqual(['first','live','second']);
});
