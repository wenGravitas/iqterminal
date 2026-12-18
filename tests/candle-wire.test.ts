import {expect, test, vi} from 'vitest';
import {ResidentBudget} from '../src/chart/resident-budget';
import {fixtureBars} from '../src/feed/fixtures';
import {transferSnapshot,unpackSnapshot,type PackedSnapshot} from '../src/feed/candle-wire';

const rows = fixtureBars({venue:'binance',interval:'5m'});
const snapshot = {type:'snapshot' as const,key:'candles',ids:['a','b'],candles:rows,merge:true,nativeVersion:{stream:2,request:1}};
test('transfer delivers exact OHLCV, subscriber IDs and versions without detaching worker state',()=>{
 const budget=new ResidentBudget(320000);
 const event={...snapshot,candles:rows.map((c,i)=>({...c,revision:i,v:i===0?-0:c.v/1234567}))};
 const send=vi.fn((packet:PackedSnapshot,transfer:ArrayBuffer[])=>{
  expect(budget.snapshot().used).toBe(320000);
  const copy=structuredClone(packet,{transfer});
  expect(packet.candles.byteLength).toBe(0);
  expect(unpackSnapshot(copy)).toStrictEqual(event);
 });
 expect(transferSnapshot(event,budget,send)).toBe(true);
 expect(send).toHaveBeenCalledOnce();
 expect(budget.snapshot().used).toBe(0);
 expect(event.candles.at(-1)?.revision).toBe(4999);
});
test('leave patches, short snapshots, coverage and event metadata on the original channel',()=>{
 const budget=new ResidentBudget(320000),send=vi.fn();
 for(const extra of [{aggregationId:'event',aggregationOrdinal:12},{aggregationCoverage:{complete:false,sourceBars:2,missingSourceBars:1}},{futureField:'preserve'}]){
  const candles=rows.slice();candles[255]={...rows[255]!,...extra};
  expect(transferSnapshot({...snapshot,candles},budget,send)).toBe(false);
 }
 expect(transferSnapshot({...snapshot,type:'patch'},budget,send)).toBe(false);
 expect(transferSnapshot({...snapshot,candles:rows.slice(0,255)},budget,send)).toBe(false);
 expect(transferSnapshot(snapshot,new ResidentBudget(1),send)).toBe(false);
 expect(send).not.toHaveBeenCalled();
 expect(unpackSnapshot(snapshot)).toBe(snapshot);
 expect(()=>transferSnapshot(snapshot,budget,()=>{throw Error('closed');})).toThrow('closed');
 expect(budget.snapshot().used).toBe(0);
});
test('reject truncated buffers and invalid close flags',()=>{
 expect(()=>unpackSnapshot({...snapshot,candles:new Float64Array(9)})).toThrow('length');
 const candles=new Float64Array(8);candles[7]=2;
 expect(()=>unpackSnapshot({...snapshot,candles})).toThrow('flag');
});
