import {expect,it} from 'vitest';
import {retainExecutionWindows,validExecutionRetentionWindow} from '../src/aggregation/execution-retention';
import {EVENT_POSITION_MAX} from '../src/aggregation/execution-key';
import {Reconciler} from '../src/feed/reconcile';
import type {Candle} from '../src/feed/protocol';
const rows=Array.from({length:1000},(_,i)=>({key:i*3+1,volume:i+1}));
const keys=(values:readonly {key:number}[])=>values.map(v=>v.key);
it('preserves known historical observations and the live tail within a fixed budget',()=>{
 const result=retainExecutionWindows(rows,r=>r.key,[{from:301,to:328}],30);
 expect(result.rows).toHaveLength(30);expect(keys(result.rows)).toEqual([...keys(result.rows)].sort((a,b)=>a-b));
 expect(keys(result.rows)).toEqual(expect.arrayContaining(Array.from({length:10},(_,i)=>301+i*3)));
 expect(result.rows.slice(-2)).toEqual(rows.slice(-2));expect(result.capacityLimited).toBe(false);
 expect(result.rows.every(r=>rows.includes(r))).toBe(true);
});
it('allocates competing subscriber windows fairly without multiplying shared storage',()=>{
 const result=retainExecutionWindows(rows,r=>r.key,[{from:1,to:298},{from:1501,to:1798}],102);
 const first=result.rows.filter(r=>r.key<=298).length,second=result.rows.filter(r=>r.key>=1501&&r.key<=1798).length;expect(first).toBeGreaterThan(35);expect(second).toBeGreaterThan(35);expect(Math.abs(first-second)).toBeLessThanOrEqual(1);
 expect(new Set(keys(result.rows)).size).toBe(102);expect(result.capacityLimited).toBe(true);
});
it('keeps a newly loaded page next to its requested boundary instead of discarding all older rows',()=>{
 const result=retainExecutionWindows(rows,r=>r.key,[{from:1501,to:1528},{from:1,to:1498,focus:1498}],40);
 expect(keys(result.rows)).toEqual(expect.arrayContaining([1498,1495,1501,1528,2998]));
 expect(result.rows.some(r=>r.key<1498)).toBe(true);expect(result.rows).toHaveLength(40);
});
it('enforces independent resource limits and never splits a footprint',()=>{
 const input=rows.slice(0,20).map((r,i)=>({...r,cells:i===10?1000:10,days:2,bytes:100}));
 const result=retainExecutionWindows(input,r=>r.key,[{from:1,to:58}],15,{limits:[100,20,1000],cost:r=>[r.cells,r.days,r.bytes]});
 expect(result.rows).toHaveLength(10);expect(result.rows.some(r=>r.cells===1000)).toBe(false);expect(result.capacityLimited).toBe(true);
 expect(result.rows.reduce((n,r)=>n+r.cells,0)).toBeLessThanOrEqual(100);
 expect(result.rows.reduce((n,r)=>n+r.days,0)).toBeLessThanOrEqual(20);
 expect(result.rows.reduce((n,r)=>n+r.bytes,0)).toBeLessThanOrEqual(1000);
});
it('uses newest retention without a historical demand and leaves sub-budget inputs intact',()=>{
 expect(retainExecutionWindows(rows,r=>r.key,[],10).rows).toEqual(rows.slice(-10));
 expect(retainExecutionWindows(rows.slice(0,5),r=>r.key,[{from:1,to:100}],10)).toEqual({rows:rows.slice(0,5),dropped:0,capacityLimited:false});
 expect(retainExecutionWindows([],r=>(r as {key:number}).key,[],10).rows).toEqual([]);
});
it('rejects unsafe or unbounded demands and resource costs',()=>{
 for(const window of [{from:0,to:1},{from:2,to:1},{from:1,to:EVENT_POSITION_MAX+1},{from:1,to:3,focus:4}])expect(validExecutionRetentionWindow(window)).toBe(false);
 expect(()=>retainExecutionWindows(rows,r=>r.key,Array(65).fill({from:1,to:2}),10)).toThrow('demand');
 expect(()=>retainExecutionWindows(rows,r=>r.key,[],10,{limits:[10],cost:()=>[-1]})).toThrow('resources');
});
it('reconciles a full price cache with a retained historical window and emits only resident changes',()=>{
 const candle=(key:number):Candle=>({t:1000,o:100,h:110,l:90,c:101,v:key,revision:1,closed:true,aggregationId:`event:${key}`,aggregationOrderKey:key,aggregationFirstExecution:`binance:perpetual:BTCUSDT:agg:${key}`,aggregationCloseMs:1000});
 const cache=new Reconciler(),retain=(values:Candle[])=>retainExecutionWindows(values,c=>c.aggregationOrderKey!,[{from:1,to:100}],5000).rows;
 cache.merge(Array.from({length:5000},(_,i)=>candle(i+1)),retain);
 cache.merge(Array.from({length:200},(_,i)=>candle(i+5001)),retain);
 expect(cache.evicted).toBe(true);expect(cache.bars.size).toBe(5000);expect(cache.bars.get('event:1')?.v).toBe(1);expect(cache.bars.has('event:5200')).toBe(true);
 expect(cache.snapshot().every(c=>c.v===c.aggregationOrderKey)).toBe(true);
 // Eviction is an exact source-row removal, with its identity index released.
 const discarded=Array.from({length:5200},(_,i)=>i+1).find(k=>!cache.bars.has(`event:${k}`))!;
 cache.merge([{...candle(discarded),aggregationId:'replacement',revision:2}],retain);expect(cache.bars.size).toBeLessThanOrEqual(5000);
});
