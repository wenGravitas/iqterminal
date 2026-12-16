import {it,expect} from 'vitest';
import {familyPage,nativeCvdPage,oiPages,recordedPage} from '../src/history/family-adapter';
import {validateMinuteHistoryPayload} from '../src/feed/recorded-minute-history';
import {validateOiHistoryPayload} from '../src/feed/raw-open-interest-history';
import {recordedMinuteRequest,recordedMinuteWire} from './helpers/recorded-minute-wire';
import {oiHistoryWire} from './helpers/oi-history-wire';
import type {NativeExactCvd} from '../src/feed/cvd-exact-native';

it('clips overlapping gaps, preserves exact strings and rejects a different CVD range or source',()=>{
 const from=60000,to=240000;
 const sample={source:'binance:spot:BTCUSDT',from,to,incarnation:'cut',revision:2,watermark:'9007199254740993',
  coverage:{from,to:220000,gaps:[{from:100000,to:120000},{from:90000,to:110000}]},
  buckets:[{time:from,base:'0.00000001',quote:'-0.1234567890123456'}]} as NativeExactCvd;
 const request={from,to,source:'binance:spot'};
 const page=nativeCvdPage(sample,request);
 expect(page.coverage.available).toEqual([{from,to:90000},{from:120000,to:220000}]);
 expect(page.coverage.state).toBe('partial');
 expect(page.sourceCut).toBe(sample.watermark);
 expect(page.rows).toBe(sample.buckets);
 expect(()=>nativeCvdPage(sample,{...request,to:300000})).toThrow(/stale/);
 expect(()=>nativeCvdPage(sample,{...request,source:'binance:perpetual'})).toThrow(/stale/);
 expect(()=>familyPage(page.source,request,page,[from,to],Number,2)).toThrow(/corrupt/);
 expect(()=>familyPage(page.source,request,page,[from],Number,0)).toThrow(/capacity/);
});
it('does not turn a published sparse minute into a certified native interval',()=>{
 const p=validateMinuteHistoryPayload(recordedMinuteWire(),recordedMinuteRequest);
 const page=recordedPage(p);
 expect(page.rows).toBe(p.bars);
 expect(page.sourceCut).toBe(p.publicationSnapshot.checkpoint);
 expect(page).toMatchObject({product:'cvd',assurance:'recorded-sparse',clock:'event',sourceThroughMs:null,
  coverage:{state:'partial',available:[],prefix:{cvd:'unknown'}}});
});
it('keeps OI publication and observation clocks independent across venues',()=>{
 const r={from:Date.UTC(2026,1,1),to:Date.UTC(2026,1,1)+60000,venues:['binance','hyperliquid','bybit'] as const};
 const range={...r,venues:[...r.venues]};
 const value=validateOiHistoryPayload(oiHistoryWire(range,r.to+2000),range);
 const pages=oiPages(value);
 expect(pages).toHaveLength(3);
 for(const p of pages){
  expect(p.rows.every(o=>o.venue===p.source.venue)).toBe(true);
  expect(p).toMatchObject({clock:'observed',sourceThroughMs:null,hotAsOf:r.to+2000,retry:false});
 }
 expect(pages.find(p=>p.source.venue==='hyperliquid')!.source.instrument).toBe('BTC');
 expect(oiPages({...value,hot:{state:'unavailable'}}).every(p=>p.retry)).toBe(true);
});
