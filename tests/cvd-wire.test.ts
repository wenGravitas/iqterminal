import {expect,test,vi} from 'vitest';
import {ResidentBudget} from '../src/chart/resident-budget';
import {transferCvd,unpackCvd} from '../src/feed/cvd-wire';
import type {CvdEvent,CvdSeries,CvdSource} from '../src/feed/cvd';

function series(source:CvdSource):CvdSeries{
 const start=Date.UTC(2026,11,1);
 return {source,points:Array.from({length:256},(_,i)=>({time:start+(i+1)*60000,period:start,
   base:i===0?-0:1/(i-128.5),quote:1234.123456789*i,observed:!!(i&1),available:!!(i&2),partial:!!(i&4),reset:!!(i&8)})),
  snapshot:true,removeBefore:start,coverage:{from:start,to:start+256*60000,gaps:[{from:start,to:start+60000}]},
  status:'stale',message:'test',asOf:start+256*60000};
}
const event=():CvdEvent=>({type:'cvd-batch',ids:['panel'],generation:3,batchId:8,
 series:[series('binance:spot'),series('binance:perpetual')]});

test('both CVD sources round-trip all flags, Float64 quantities, resets, coverage and ACK identity',()=>{
 const e=event(),size=2*256*5*8,budget=new ResidentBudget(size);
 const expected=structuredClone(e);
 const sent=transferCvd(e,budget,(packet,transfer)=>{
  expect(transfer).toHaveLength(2);expect(budget.snapshot().used).toBe(size);
  const copy=structuredClone(packet,{transfer});
  expect(packet.series[0]!.points.length).toBe(0);
  expect(unpackCvd(copy)).toStrictEqual(expected);
 });
 expect(sent).toBe(true);expect(e).toStrictEqual(expected);expect(budget.snapshot().used).toBe(0);
});

test('CVD deltas, exact text, extensions and allocation refusals preserve the original batch',()=>{
 const budget=new ResidentBudget(100000),send=vi.fn();
 for(const modify of [
  (s:CvdSeries)=>{s.snapshot=false;},(s:CvdSeries)=>{s.points.length=2;},
  (s:CvdSeries)=>{s.points[0]!.baseText='9007199254740993.00000001';},
  (s:CvdSeries)=>{Object.assign(s.points.at(-1)!,{quality:1});}
 ]){
  const e=event();modify(e.series[1]!);
  expect(transferCvd(e,budget,send)).toBe(false);expect(unpackCvd(e)).toBe(e);
  expect(budget.snapshot().used).toBe(0);
 }
 expect(transferCvd(event(),new ResidentBudget(1),send)).toBe(false);
 expect(send).not.toHaveBeenCalled();
 expect(()=>transferCvd(event(),budget,()=>{throw Error('closed');})).toThrow('closed');
 expect(budget.snapshot().used).toBe(0);
});
