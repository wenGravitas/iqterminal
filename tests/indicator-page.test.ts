import {expect,it,vi} from 'vitest';
import {indicatorPage,readIndicatorPage,readIndicatorPoll} from '../src/history/indicator-page';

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

it('replays a deferred poll once after the requested delay, retaining the second rejection',async()=>{
 vi.useFakeTimers();
 try{
  const read=vi.fn(async()=>new Response('{}',{status:503,headers:{'Retry-After':'1'}}));
  const pending=readIndicatorPoll(read,new AbortController().signal,'scheduled');
  await vi.advanceTimersByTimeAsync(999);
  expect(read).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect((await pending).status).toBe(503);
  expect(read).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});

it('does not retry unqualified refusals or extend an aborted poll',async()=>{
 for(const seconds of ['', '0','90','1.5','tomorrow']){
  const read=vi.fn(async()=>new Response('{}',{status:503,headers:{'Retry-After':seconds}}));
  expect((await readIndicatorPoll(read,new AbortController().signal,'scheduled')).status).toBe(503);
  expect(read).toHaveBeenCalledTimes(1);
 }
 vi.useFakeTimers();
 try{
  const controller=new AbortController();
  const read=vi.fn(async()=>new Response('{}',{status:503,headers:{'Retry-After':'2'}}));
  const pending=readIndicatorPoll(read,controller.signal,'direct');
  await vi.advanceTimersByTimeAsync(500);
  controller.abort();
  await expect(pending).rejects.toMatchObject({name:'AbortError'});
  expect(read).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});

it('bounds direct polling retries during repeated capacity refusals',async()=>{
 vi.useFakeTimers();
 try{
  const read=vi.fn(async()=>new Response('{}',{status:503,headers:{'Retry-After':'1'}}));
  const pending=readIndicatorPoll(read,new AbortController().signal,'direct');
  for(const [index,delay]of [1000,2000,4000].entries()){
   await vi.advanceTimersByTimeAsync(delay-1);
   expect(read).toHaveBeenCalledTimes(index+1);
   await vi.advanceTimersByTimeAsync(1);
  }
  expect((await pending).status).toBe(503);
  expect(read).toHaveBeenCalledTimes(4);
  expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});
