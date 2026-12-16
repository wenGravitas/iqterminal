import {expect,it,vi} from 'vitest';
import {indicatorPage,readIndicatorPage} from '../src/history/indicator-page';

it('keeps observations sparse and checks half-open attribution and pinned pages',()=>{
 const source={product:'positioning',clock:'observed',method:'price-oi',venue:'hyperliquid',assurance:'inferred'} as const;
 const range={from:1,to:10};
 expect(indicatorPage(source,range,[],Number,undefined)).toMatchObject({coverage:{state:'partial',prefix:'unknown'},source:{instrument:'BTC'},sourceCut:null});
 for(const rows of [[1,10],[0],[5,4]])expect(()=>indicatorPage(source,range,rows,Number,undefined)).toThrow();
 expect(()=>indicatorPage(source,range,[2],Number,{head:2,next:null})).toThrow();
});
it('retries a refused page, observes cancellation and honours long retry-after',async()=>{
 vi.useFakeTimers();
 try{
  const c=new AbortController();
  const read=vi.fn(async()=>new Response('{}',{status:503}));
  const pending=readIndicatorPage(read,c.signal);
  await vi.advanceTimersByTimeAsync(550);
  expect(read).toHaveBeenCalledTimes(2);
  c.abort();await expect(pending).rejects.toMatchObject({name:'AbortError'});
  expect(vi.getTimerCount()).toBe(0);
  const later=vi.fn(async()=>new Response('{}',{status:429,headers:{'retry-after':'90'}}));
  expect((await readIndicatorPage(later,new AbortController().signal)).status).toBe(429);
  expect(later).toHaveBeenCalledTimes(1);
 }finally{vi.useRealTimers();}
});
