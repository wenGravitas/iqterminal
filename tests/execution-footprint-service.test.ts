import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {ExecutionAggregationService} from '../src/feed/execution-aggregation-service';
import {HistoryScheduler} from '../src/feed/history-scheduler';
import {footprintKeyOf,type Event,type Series} from '../src/feed/protocol';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec,executionFixtureForUrl,executionFixtureTrades} from './fixtures/execution-aggregation';
type Batch=Extract<Event,{type:'footprint-snapshot'|'footprint-patch'|'footprint-status'}>;
const series:Series={venue:'binance',market:'perpetual',interval:'1m',aggregation:spec};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(NOW);});afterEach(()=>vi.useRealTimers());
function fixture(request?:typeof fetch,enabled=()=>true){
 const events:Event[]=[],fetcher=vi.fn(request??(async input=>new Response(JSON.stringify(executionFixtureForUrl(input)))));let service:ExecutionAggregationService;
 service=new ExecutionAggregationService({emit:e=>{events.push(e);if(e.type.startsWith('footprint-')){const batch=e as Batch;void Promise.resolve().then(()=>service.command({type:'footprint-ack',key:batch.key,generation:batch.generation,batchId:batch.batchId}));}},enabled,request:fetcher,scheduler:new HistoryScheduler()});
 return {events,fetcher,service,data:()=>events.filter((e):e is Extract<Batch,{type:'footprint-snapshot'|'footprint-patch'}>=>e.type==='footprint-snapshot'||e.type==='footprint-patch')};
}
it('shares profile subscriptions across native carriers while keeping row grouping and candle display independent',async()=>{
 const f=fixture();try{
  f.service.command({type:'footprint-subscribe',id:'a',series,rowPrice:1});f.service.command({type:'footprint-subscribe',id:'b',series:{...series,interval:'5m'},rowPrice:1});f.service.command({type:'subscribe',id:'price',series});await vi.advanceTimersByTimeAsync(1);
  expect(f.fetcher).toHaveBeenCalledTimes(2);expect(f.data().at(-1)!.ids).toEqual(['a','b']);expect(f.data().at(-1)!.key).toBe(footprintKeyOf(series,1));expect(f.data().at(-1)!.bars).toHaveLength(2);expect(f.data().at(-1)!.bars.map(b=>b.aggregationOrdinal)).toEqual([0,1]);expect(f.data().at(-1)!.status).toMatchObject({state:'live',tickSize:.1,rowSize:1,history:{validated:true}});
  expect(f.service.diagnostics()).toMatchObject({groups:2,clients:3,footprintGroups:1,footprintCells:4});
  f.service.command({type:'footprint-subscribe',id:'coarse',series,rowPrice:10});await vi.advanceTimersByTimeAsync(1);expect(f.service.diagnostics().footprintGroups).toBe(2);
 }finally{f.service.dispose();}
});
it('sends incremental exact profiles and cursor continuations without repeating closed candles',async()=>{
 let trades=executionFixtureTrades();const f=fixture(async input=>new Response(JSON.stringify(executionFixtureForUrl(input,{trades}))));try{
  f.service.command({type:'footprint-subscribe',id:'a',series,rowPrice:1});await vi.advanceTimersByTimeAsync(1);const count=f.data().length;await vi.advanceTimersByTimeAsync(500);expect(f.data()).toHaveLength(count);expect(String(f.fetcher.mock.calls[1]![0])).toContain('afterCursor=4');
  trades=[...trades,{...trades[0]!,id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',price:'112',quoteNotional:'11.2'}];await vi.advanceTimersByTimeAsync(500);const patch=f.data().at(-1)!;expect(patch.type).toBe('footprint-patch');expect(patch.bars).toHaveLength(1);expect(patch.bars[0]).toMatchObject({aggregationOrdinal:2,aggregateRecordCount:1,delta:.1,maxDelta:.1,minDelta:0});
 }finally{f.service.dispose();}
});
it('handles arbitrary custom-time footprints without intercepting native footprint owners',async()=>{
 const f=fixture();try{
  expect(f.service.command({type:'footprint-subscribe',id:'native',series:{...series,aggregation:undefined},rowPrice:1})).toBe(false);
  expect(f.service.command({type:'footprint-subscribe',id:'native',series:{...series,aggregation:{version:1,kind:'time',period:1,unit:'minute'}},rowPrice:1})).toBe(false);
  const target={...series,aggregation:{version:1,kind:'time',period:7,unit:'minute'} as const};f.service.command({type:'footprint-subscribe',id:'custom',series:target,rowPrice:1});await vi.advanceTimersByTimeAsync(1);expect(f.data().at(-1)!.bars).toHaveLength(1);expect(f.data().at(-1)!.bars[0]!.aggregationOrdinal).toBeUndefined();expect(f.data().at(-1)!.bars[0]!.aggregateRecordCount).toBe(4);
 }finally{f.service.dispose();}
});
it('preserves footprint retries and row settings, rejects unavailable sources and cancels unused polling',async()=>{
 let enabled=false;const f=fixture(undefined,()=>enabled);try{
  f.service.command({type:'footprint-subscribe',id:'a',series,rowPrice:10});await vi.advanceTimersByTimeAsync(1);expect(f.fetcher).not.toHaveBeenCalled();expect(f.events.at(-1)).toMatchObject({type:'footprint-status',status:{state:'failed'}});
  enabled=true;f.service.command({type:'footprint-retry',id:'a'});await vi.advanceTimersByTimeAsync(1);expect(f.data().at(-1)!.status.rowSize).toBe(10);
  f.service.command({type:'footprint-unsubscribe',id:'a'});const reads=f.fetcher.mock.calls.length;await vi.advanceTimersByTimeAsync(2000);expect(f.fetcher).toHaveBeenCalledTimes(reads);f.service.command({type:'footprint-subscribe',id:'warm',series,rowPrice:10});expect(f.data().at(-1)!.bars).toHaveLength(2);
  f.service.command({type:'footprint-subscribe',id:'invalid',series,rowPrice:.15});expect(f.events.at(-1)).toMatchObject({type:'footprint-status',status:{state:'failed'}});expect(f.service.diagnostics().footprintGroups).toBe(1);
 }finally{f.service.dispose();}
});
it.each(['candles','footprint'] as const)('older historical %s responses cannot overwrite a newer live execution prefix',async detail=>{
 const trades=executionFixtureTrades(),target={...series,aggregation:{version:1,kind:'time',period:1,unit:'second'} as const};
 const f=fixture(async input=>{const from=Number(new URL(String(input),'http://fixture.invalid').searchParams.get('from'));return new Response(JSON.stringify(executionFixtureForUrl(input,{trades:from<NOW-86400000+1000?trades.slice(0,2):trades})));});
 try{
  f.service.command(detail==='candles'?{type:'subscribe',id:'a',series:target}:{type:'footprint-subscribe',id:'a',series:target,rowPrice:1});await vi.advanceTimersByTimeAsync(1);
  f.service.command(detail==='candles'?{type:'candle-viewport',id:'a',from:NOW-86400000,to:NOW+5000,known:[]}:{type:'footprint-viewport',id:'a',from:NOW-86400000,to:NOW+5000});await vi.advanceTimersByTimeAsync(1);
  expect(f.fetcher).toHaveBeenCalledTimes(2);
  if(detail==='footprint'){const bar=f.data().at(-1)!.bars[0]!;expect(bar.aggregateRecordCount).toBe(4);expect(bar.aggregationLastExecution).toMatch(/:4$/);expect(bar.cells.reduce((sum,c)=>sum+c.bidVol+c.askVol,0)).toBeCloseTo(.4,12);}
  else{const event=f.events.filter((e):e is Extract<Event,{type:'snapshot'|'patch'}>=>e.type==='snapshot'||e.type==='patch').at(-1)!;expect(event.candles[0]).toMatchObject({v:.4,aggregationLastExecution:expect.stringMatching(/:4$/)});}
  await vi.advanceTimersByTimeAsync(500);expect(String(f.fetcher.mock.calls.at(-1)![0])).toContain('afterCursor=4');
 }finally{f.service.dispose();}
});
it.each(['candles','footprint'] as const)('an older empty %s snapshot cannot delete a newer forming candle sharing its last timestamp',async detail=>{
 const initial=executionFixtureTrades(),trades=[...initial,{...initial[0]!,id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',price:'112',quoteNotional:'11.2'}];let stale=false;
 const f=fixture(async input=>{const response=executionFixtureForUrl(input,{trades:stale?initial:trades});if(stale){response.mode='snapshot';response.candles=[];}return new Response(JSON.stringify(response));});
 try{
  f.service.command(detail==='candles'?{type:'subscribe',id:'a',series}:{type:'footprint-subscribe',id:'a',series,rowPrice:1});await vi.advanceTimersByTimeAsync(1);stale=true;await vi.advanceTimersByTimeAsync(500);
  expect(f.service.diagnostics().bars).toBe(3);
  if(detail==='footprint')expect(f.data().at(-1)!.bars.at(-1)).toMatchObject({aggregationOrdinal:2,aggregateRecordCount:1,aggregationLastExecution:expect.stringMatching(/:5$/)});
  else{const last=f.events.filter((e):e is Extract<Event,{type:'snapshot'|'patch'}>=>e.type==='snapshot'||e.type==='patch').at(-1)!;expect(last.candles.at(-1)).toMatchObject({aggregationOrdinal:2,v:.1,aggregationLastExecution:expect.stringMatching(/:5$/)});}
 }finally{f.service.dispose();}
});
