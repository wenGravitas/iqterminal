import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {ExecutionAggregationService} from '../src/feed/execution-aggregation-service';
import {HistoryScheduler} from '../src/feed/history-scheduler';
import type {Event,Series} from '../src/feed/protocol';
import type {TSizeBatch} from '../src/trade-size/protocol';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec,executionFixtureForUrl,executionFixtureTrades} from './fixtures/execution-aggregation';
const boundaries=['10','20','30','50','100','200'],series:Series={venue:'binance',market:'perpetual',interval:'1m',aggregation:spec};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(NOW);});afterEach(()=>vi.useRealTimers());
function fixture(){const events:Event[]=[];let epoch='a'.repeat(64),trades=executionFixtureTrades();const request=vi.fn(async(input:RequestInfo|URL)=>new Response(JSON.stringify(executionFixtureForUrl(input,{epoch,trades}))));
 const service=new ExecutionAggregationService({emit:event=>events.push(event),enabled:()=>true,scheduler:new HistoryScheduler(),request:request as typeof fetch});
 const batches=()=>events.filter((event):event is TSizeBatch=>event.type==='trade-size-batch');const ack=(batch=batches().at(-1)!)=>service.command({type:'trade-size-ack',id:batch.ids[0]!,generation:batch.generation,batchId:batch.batchId});
 return {service,request,batches,ack,epoch:(value:string)=>{epoch=value;},trades:(value:typeof trades)=>{trades=value;}};
}
it('uses one classified execution group and acknowledged thin delivery across carrier intervals',async()=>{
 const f=fixture();try{
  expect(f.service.command({type:'trade-size-subscribe',id:'a',request:{series,boundaries}})).toBe(true);const initial=f.batches().at(-1)!;expect(f.service.command({type:'trade-size-ack',id:'native-minute-client',generation:initial.generation,batchId:initial.batchId})).toBe(false);f.ack();
  f.service.command({type:'trade-size-subscribe',id:'b',request:{series:{...series,interval:'5m'},boundaries}});f.ack();await vi.advanceTimersByTimeAsync(1);
  const batch=f.batches().at(-1)!;expect(f.request).toHaveBeenCalledTimes(1);expect(String(f.request.mock.calls[0]![0])).toContain('tradeSizeBoundaries=');expect(batch.ids).toEqual(['a','b']);expect(batch.minutes).toEqual([]);expect(batch.sizeCandles).toHaveLength(2);expect(batch.sizeCandles!.map(bar=>bar.ordinal)).toEqual([0,1]);expect(batch.sizeCandles![0]!.openTimeMs).toBe(batch.sizeCandles![1]!.openTimeMs);expect(batch.sizeCandles![0]!.cells[1]).toEqual({buy:'10',sell:'10.6',buyCount:1,sellCount:1});expect(f.service.diagnostics()).toMatchObject({sizeGroups:1,groups:1,bars:2});
 }finally{f.service.dispose();}
});
it('coalesces slow consumers and accepts a pending shared acknowledgement after its original consumer leaves',async()=>{
 const f=fixture();try{
  f.service.command({type:'trade-size-subscribe',id:'a',request:{series,boundaries}});f.ack();f.service.command({type:'trade-size-subscribe',id:'b',request:{series,boundaries}});f.ack();await vi.advanceTimersByTimeAsync(1);const pending=f.batches().at(-1)!;
  f.service.command({type:'trade-size-unsubscribe',id:'a'});f.trades([...executionFixtureTrades(),{...executionFixtureTrades()[0]!,id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',timeMs:NOW-2,price:'112',quoteNotional:'11.2'}]);await vi.advanceTimersByTimeAsync(1000);expect(f.batches().at(-1)).toBe(pending);expect(f.ack(pending)).toBe(true);expect(f.batches().at(-1)!.ids).toEqual(['b']);f.ack();
  const count=f.batches().length;await vi.advanceTimersByTimeAsync(500);expect(f.batches().length).toBe(count);
  f.service.command({type:'trade-size-unsubscribe',id:'b'});const reads=f.request.mock.calls.length;await vi.advanceTimersByTimeAsync(1000);expect(f.request.mock.calls.length).toBe(reads);
 }finally{f.service.dispose();}
});
it('resets source epochs without allowing retired acknowledgements to release new data',async()=>{
 const f=fixture();try{
  f.service.command({type:'trade-size-subscribe',id:'a',request:{series,boundaries}});f.ack();await vi.advanceTimersByTimeAsync(1);const old=f.batches().at(-1)!;
  f.epoch('b'.repeat(64));await vi.advanceTimersByTimeAsync(500);const next=f.batches().at(-1)!;expect(next.domain).not.toBe(old.domain);expect(next.generation).not.toBe(old.generation);expect(next.snapshot).toBe(true);expect(f.ack(old)).toBe(false);expect(f.ack(next)).toBe(true);
 }finally{f.service.dispose();}
});
it('retains the native minute owner, keys custom classification separately and explicitly refuses unavailable execution sources',async()=>{
 const f=fixture();try{
  expect(f.service.command({type:'trade-size-subscribe',id:'native',request:{series:{...series,aggregation:undefined},boundaries}})).toBe(false);
  for(const [id,bounds]of [['a',boundaries],['b',['11',...boundaries.slice(1)]]] as const)f.service.command({type:'trade-size-subscribe',id,request:{series,boundaries:[...bounds]}});
  expect(f.service.diagnostics()).toMatchObject({groups:2,sizeGroups:2});
  f.service.command({type:'trade-size-subscribe',id:'hyper',request:{series:{...series,venue:'hyperliquid'},boundaries}});expect(f.batches().at(-1)!.info.state).toBe('unavailable');expect(f.batches().at(-1)!.info.message).toContain('not available');
 }finally{f.service.dispose();}
});
