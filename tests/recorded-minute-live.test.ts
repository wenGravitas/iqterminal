/** Isolated, single-day storage-history-candidate publication with raw reference minutes. */
import {readFile} from 'node:fs/promises';
import {expect,test} from 'vitest';
import {RecordedMinuteSessionClient} from '../src/feed/recorded-minute-session';
import {compareDecimalText} from '../src/feed/decimal';
import type {MinuteHistoryBar,MinuteHistoryRequest} from '../src/feed/recorded-minute-history';

const hour=3600000;
test.skipIf(process.env.IQ_MINUTE_LIVE_SMOKE!=='1')('witnessed Binance day preserves sparse coverage, exact references and repeat reads',async()=>{
 const base=new URL(process.env.IQ_MINUTE_LIVE_BASE!);
 expect(base.hostname).toBe('127.0.0.1');
 const capture=JSON.parse(await readFile(process.env.IQ_MINUTE_CAPTURE!,'utf8'));
 expect(capture.synthetic).toBe(false);
 const {from,to}=capture;
 expect(to-from).toBe(24*hour);
 expect(capture.references.map((r:{from:number})=>r.from)).toEqual([from,from+12*hour,to-60000]);
 const request:typeof fetch=async(input,init)=>{
  const url=new URL(String(input),base);
  expect(url.origin).toBe(base.origin);
  const response=await fetch(url,{...init,redirect:'error'});
  expect(response.headers.get('x-iq-db-queries')).toBe('0');
  return response;
 };
 async function session(scope:MinuteHistoryRequest,ranges:MinuteHistoryRequest[]){
  const client=new RecordedMinuteSessionClient(true,request);
  try{
   const lease=await client.open(scope);
   expect(lease).toMatchObject({financialAccepted:false,currentReconciled:false});
   const pages=[];
   for(const range of ranges){
    const page=await client.read(range);
    if(!page)throw Error('Missing witnessed page');
    expect(page).toMatchObject({failures:[],truncated:false,partial:true,financialAccepted:false,currentReconciled:false});
    pages.push(page);
   }
   return pages;
  }finally{expect((await client.close()).released).toBe(true);}
 }
 const scope:MinuteHistoryRequest={dataset:'cvd',venue:'binance',market:'perpetual',from,to};
 const halves=[{...scope,to:from+12*hour},{...scope,from:from+12*hour}];
 const [a,b,c,d]=await session(scope,[...halves,...halves]);
 expect([c.bars,d.bars]).toEqual([a.bars,b.bars]);
 const bars=[...a.bars,...b.bars];
 expect(bars.map(r=>r.timeMs)).toEqual(Array.from({length:1440},(_,i)=>from+i*60000));
 function compare(bar:MinuteHistoryBar,reference:MinuteHistoryBar){
  for(const key of ['timeMs','venue','market','nativeSymbol','firstId','lastId','records'] as const)
   expect(bar[key]).toBe(reference[key]);
  for(const key of ['open','high','low','close','baseVolume','quoteVolume','base','quote'] as const)
   expect(compareDecimalText(bar[key],reference[key])).toBe(0);
 }
 for(const ref of capture.references)compare(bars[(ref.from-from)/60000],ref.bar);
 const candles=await session({...scope,dataset:'candles'},halves.map(r=>({...r,dataset:'candles'})));
 const observed=candles.flatMap(p=>p.bars);
 expect(observed.length).toBe(bars.length);
 bars.forEach((bar,i)=>compare(bar,observed[i]));
 const edge={...scope,from:from-hour,to:from+hour};
 const [boundary]=await session(edge,[edge]);
 expect(boundary.coverage.missing).toEqual([{from:from-hour,to:from}]);
 expect(boundary.bars).toEqual(bars.slice(0,60));
},60000);
