import {certifiedFixtureResponse} from './fixtures/certified-aggregation';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {ExecutionAggregationService} from '../src/feed/execution-aggregation-service';
import {HistoryScheduler} from '../src/feed/history-scheduler';
import type {Event,Series} from '../src/feed/protocol';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec,executionFixtureTrades,executionFixtureForUrl,executionFixtureResponse} from './fixtures/execution-aggregation';
import {rangeFixtureFrame} from './fixtures/execution-ranges';
const series:Series={venue:'binance',market:'perpetual',interval:'1m',aggregation:spec};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(NOW);});afterEach(()=>vi.useRealTimers());
const priceEvents=(events:Event[])=>events.filter((e):e is Extract<Event,{type:'snapshot'|'patch'}>=>e.type==='snapshot'||e.type==='patch');
function fixture(request?:typeof fetch,enabled=()=>true){const events:Event[]=[],fetcher=vi.fn(request??(async input=>new Response(JSON.stringify(executionFixtureForUrl(input))))),service=new ExecutionAggregationService({emit:e=>events.push(e),enabled,request:fetcher,scheduler:new HistoryScheduler()});return {events,fetcher,service};}
it('shares a canonical execution source across adapter intervals and preserves timestamp ties',async()=>{
 const f=fixture();try{expect(f.service.command({type:'subscribe',id:'a',series})).toBe(true);f.service.command({type:'subscribe',id:'b',series:{...series,interval:'5m'}});await vi.advanceTimersByTimeAsync(1);
  expect(f.fetcher).toHaveBeenCalledTimes(1);const rows=priceEvents(f.events).at(-1)!;expect(rows.ids).toEqual(['a','b']);expect(rows.candles).toHaveLength(2);expect(rows.candles[0]!.t).toBe(rows.candles[1]!.t);expect(new Set(rows.candles.map(c=>c.aggregationId)).size).toBe(2);expect(rows.candles.map(c=>c.aggregationOrdinal)).toEqual([0,1]);expect(rows.aggregationDomain).toBeTruthy();expect(rows.candles.map(c=>c.v)).toEqual([.2,.2]);
  expect(f.service.diagnostics()).toMatchObject({groups:1,clients:2,bars:2});
 }finally{f.service.dispose();}
});
it('uses source cursor continuation and publishes only changed candles for live updates',async()=>{
 let trades=executionFixtureTrades(),now=NOW;const f=fixture(async input=>new Response(JSON.stringify(executionFixtureForUrl(input,{trades,now}))));try{
  f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);const first=priceEvents(f.events).at(-1)!;
  await vi.advanceTimersByTimeAsync(500);expect(priceEvents(f.events)).toHaveLength(1);expect(String(f.fetcher.mock.calls[1]![0])).toContain('afterCursor=4');
  trades=[...trades,{...trades[0]!,id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',timeMs:NOW-1,price:'112',quoteNotional:'11.2'},{...trades[1]!,id:'binance:perpetual:BTCUSDT:agg:6',sequence:'6',timeMs:NOW+100,price:'118',quoteNotional:'11.8'}];now=NOW+102;
  await vi.advanceTimersByTimeAsync(500);const patch=priceEvents(f.events).at(-1)!;expect(patch.type).toBe('patch');expect(patch.candles).toHaveLength(1);expect(patch.candles[0]).toMatchObject({aggregationOrdinal:2,v:.2});expect(patch.candles[0]!.revision).toBeGreaterThan(first.candles[1]!.revision);expect(f.service.diagnostics().bars).toBe(3);
 }finally{f.service.dispose();}
});
it('resets the identity namespace on a source epoch change rather than merging conflicting ordinals',async()=>{
 let epoch='a'.repeat(64);const f=fixture(async input=>new Response(JSON.stringify(executionFixtureForUrl(input,{epoch}))));try{
  f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);const first=priceEvents(f.events).at(-1)!;epoch='b'.repeat(64);await vi.advanceTimersByTimeAsync(500);const next=priceEvents(f.events).at(-1)!;
  expect(next.type).toBe('snapshot');expect(next.aggregationDomain).not.toBe(first.aggregationDomain);expect(next.candles).toHaveLength(2);expect(next.candles[0]!.aggregationId).not.toBe(first.candles[0]!.aggregationId);expect(f.service.diagnostics().bars).toBe(2);
 }finally{f.service.dispose();}
});
it('keeps unchanged source data quiet and reuses a short idle cache without polling unused charts',async()=>{
 const f=fixture();try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);f.service.command({type:'unsubscribe',id:'a'});await vi.advanceTimersByTimeAsync(1000);expect(f.fetcher).toHaveBeenCalledTimes(1);
  f.service.command({type:'subscribe',id:'b',series});expect(priceEvents(f.events).at(-1)!.ids).toEqual(['b']);await vi.advanceTimersByTimeAsync(1);expect(String(f.fetcher.mock.calls[1]![0])).toContain('afterCursor=4');f.service.command({type:'unsubscribe',id:'b'});await vi.advanceTimersByTimeAsync(10002);expect(f.service.diagnostics()).toMatchObject({groups:0,clients:0,bars:0});
 }finally{f.service.dispose();}
});
it('refuses unsupported sources without native or fixture fallback and can retry after source activation',async()=>{
 let enabled=false;const f=fixture(undefined,()=>enabled);try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(f.fetcher).not.toHaveBeenCalled();expect(f.service.diagnostics().failedSubscriptions).toBe(1);
  enabled=true;f.service.command({type:'retry',id:'a'});await vi.advanceTimersByTimeAsync(1);expect(priceEvents(f.events).at(-1)!.candles).toHaveLength(2);
  f.service.command({type:'subscribe',id:'hyper',series:{...series,venue:'hyperliquid'}});await vi.advanceTimersByTimeAsync(1);expect(f.fetcher).toHaveBeenCalledTimes(1);
 }finally{f.service.dispose();}
});
it('does not intercept native or compatible composed time candles',()=>{
 const f=fixture();try{expect(f.service.command({type:'subscribe',id:'native',series:{...series,aggregation:undefined}})).toBe(false);expect(f.service.command({type:'subscribe',id:'composed',series:{...series,aggregation:{version:1,kind:'time',period:7,unit:'minute'}}})).toBe(false);expect(f.service.diagnostics().groups).toBe(0);}finally{f.service.dispose();}
});
it('requires explicit retry after invalid responses and includes the backend retry flag',async()=>{
 let bad=true;const f=fixture(async input=>new Response(JSON.stringify(bad?{version:99}:executionFixtureForUrl(input))));try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(priceEvents(f.events)).toHaveLength(0);await vi.advanceTimersByTimeAsync(10000);expect(f.fetcher).toHaveBeenCalledTimes(1);bad=false;f.service.command({type:'retry',id:'a'});await vi.advanceTimersByTimeAsync(1);expect(String(f.fetcher.mock.calls[1]![0])).toContain('retry=1');expect(priceEvents(f.events).at(-1)!.candles).toHaveLength(2);}finally{f.service.dispose();}
});
it('retries transient transport errors without creating another source group',async()=>{
 let failed=true;const f=fixture(async input=>failed?(failed=false,new Response('{}',{status:503})):new Response(JSON.stringify(executionFixtureForUrl(input))));try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);await vi.advanceTimersByTimeAsync(1001);expect(f.fetcher).toHaveBeenCalledTimes(2);expect(f.service.diagnostics()).toMatchObject({groups:1,clients:1,bars:2});}finally{f.service.dispose();}
});
it('cancels the last consumer and releases every timer and pending delivery on disposal',async()=>{
 let resolve!: (value:Response)=>void,signal:AbortSignal|undefined;const f=fixture(async(_input,init)=>{signal=init!.signal as AbortSignal;return new Promise<Response>(done=>resolve=done);});f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);f.service.command({type:'unsubscribe',id:'a'});expect(signal!.aborted).toBe(true);f.service.dispose();resolve(new Response('{}'));await vi.advanceTimersByTimeAsync(1);expect(priceEvents(f.events)).toHaveLength(0);expect(f.service.diagnostics()).toMatchObject({groups:0,clients:0,bars:0});
});
it('pauses offline and resumes with the prior source cursor without refetching a native series',async()=>{
 const f=fixture();try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);f.service.command({type:'online',online:false});await vi.advanceTimersByTimeAsync(2000);expect(f.fetcher).toHaveBeenCalledTimes(1);f.service.command({type:'online',online:true});await vi.advanceTimersByTimeAsync(1);expect(f.fetcher).toHaveBeenCalledTimes(2);expect(String(f.fetcher.mock.calls[1]![0])).toContain('afterCursor=4');expect(f.service.diagnostics().bars).toBe(2);}finally{f.service.dispose();}
});
it('retains a shared historical read for its remaining consumer and cancels only a superseded viewport',async()=>{
 let release!:(value:Response)=>void,signal:AbortSignal|undefined,held:RequestInfo|URL|undefined;
 const f=fixture(async(input,init)=>{const from=Number(new URL(String(input),'http://fixture.invalid').searchParams.get('from'));if(from<NOW-86400000+1000){held=input;signal=init!.signal as AbortSignal;return new Promise<Response>(done=>release=done);}return new Response(JSON.stringify(executionFixtureForUrl(input)));});
 const seconds={...series,aggregation:{version:1,kind:'time',period:1,unit:'second'} as const};try{
  f.service.command({type:'subscribe',id:'a',series:seconds});f.service.command({type:'subscribe',id:'b',series:seconds});await vi.advanceTimersByTimeAsync(1);expect(priceEvents(f.events).at(-1)!.candles).toHaveLength(1);
  const viewport={type:'candle-viewport' as const,from:NOW-86400000,to:NOW-86399000,known:[]};f.service.command({...viewport,id:'a'});await vi.advanceTimersByTimeAsync(1);expect(signal).toBeDefined();f.service.command({...viewport,id:'b'});f.service.command({type:'unsubscribe',id:'a'});expect(signal!.aborted).toBe(false);
  f.service.command({...viewport,id:'b',from:NOW-172800000,to:NOW-172799000});expect(signal!.aborted).toBe(true);const count=priceEvents(f.events).length;release(new Response(JSON.stringify(executionFixtureForUrl(held!))));await vi.advanceTimersByTimeAsync(1);expect(priceEvents(f.events)).toHaveLength(count);expect(f.service.diagnostics().bars).toBe(1);
 }finally{f.service.dispose();}
});
it('bounds groups and remembered refusals, and lets a refused subscriber retry after capacity is released',async()=>{
 const f=fixture();try{
  for(let i=0;i<8;i++)f.service.command({type:'subscribe',id:`chart:${i}`,series:{...series,aggregation:{...spec,continuation:String(50+i)}}});
  f.service.command({type:'subscribe',id:'ninth',series:{...series,aggregation:{...spec,continuation:'70'}}});expect(f.service.diagnostics()).toMatchObject({groups:8,clients:8,failedSubscriptions:1});
  f.service.command({type:'unsubscribe',id:'chart:0'});f.service.command({type:'retry',id:'ninth'});expect(f.service.diagnostics()).toMatchObject({groups:8,clients:8,failedSubscriptions:0});
  for(let i=0;i<100;i++)f.service.command({type:'subscribe',id:`refused:${i}`,series:{...series,venue:'hyperliquid'}});expect(f.service.diagnostics().failedSubscriptions).toBe(32);
 }finally{f.service.dispose();}
});
it('drops continuation cursors and refreshes the complete candle domain when authoritative tick metadata changes',async()=>{
 let tickSize='0.1';const events:Event[]=[],urls:string[]=[],service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,tickSize:()=>tickSize,scheduler:new HistoryScheduler(),request:async input=>{urls.push(String(input));return Response.json(executionFixtureForUrl(input,{tickSize}));}});
 try{service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);const old=priceEvents(events).at(-1)!;expect(old.candles).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(500);expect(new URL(urls.at(-1)!,'http://fixture').searchParams.has('afterCursor')).toBe(true);
  tickSize='0.5';await vi.advanceTimersByTimeAsync(500);const query=new URL(urls.at(-1)!,'http://fixture').searchParams;expect(query.get('rowPrice')).toBe('0.5');expect(query.has('afterCursor')).toBe(false);
  const next=priceEvents(events).at(-1)!;expect(next.type).toBe('snapshot');expect(next.aggregationDomain).not.toBe(old.aggregationDomain);expect(next.candles).toHaveLength(1);expect(next.candles[0]!.v).toBe(.4);
 }finally{service.dispose();}
});

it('routes explicit TRev ordinal history through the scheduler without forward cursor fields',async()=>{
 const f=fixture();try{
  f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);
  f.service.command({type:'candle-viewport',id:'a',from:NOW-60000,to:NOW,known:[],beforeOrdinal:2});await vi.advanceTimersByTimeAsync(1001);
  const pages=f.fetcher.mock.calls.map(c=>new URL(String(c[0]),'http://local')).filter(url=>url.searchParams.has('beforeOrdinal'));
  expect(pages.length).toBeGreaterThan(0);expect(pages[0]!.searchParams.get('beforeOrdinal')).toBe('2');expect(pages[0]!.searchParams.has('afterCursor')).toBe(false);
  const count=pages.length;f.service.command({type:'candle-viewport',id:'a',from:NOW-60000,to:NOW,known:[],beforeOrdinal:2});await vi.advanceTimersByTimeAsync(1000);
  expect(f.fetcher.mock.calls.filter(c=>String(c[0]).includes('beforeOrdinal')).length).toBe(count);
 }finally{f.service.dispose();}
});

it('keeps paged equal-timestamp history when the live source continues polling',async()=>{
 const trades=Array.from({length:2004},(_,i)=>({id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs:NOW-1000,price:i%2?'106':'100',quantity:'0.1',quoteNotional:i%2?'10.6':'10',side:'buy' as const}));
 const full=executionFixtureResponse({from:NOW-900000,to:NOW+5000,now:NOW,trades,detail:'candles'});
 const f=fixture(async input=>{const url=new URL(String(input),'http://local'),before=url.searchParams.get('beforeOrdinal'),after=url.searchParams.has('afterCursor'),value=structuredClone(full);value.mode=after?'patch':'snapshot';value.candles=after?[]:before===null?value.candles.slice(-500):value.candles.filter(c=>c.ordinal<Number(before)).slice(-500);value.coverage={...value.coverage,from:Number(url.searchParams.get('from')),to:Number(url.searchParams.get('to')),complete:false,discardedBars:0,firstRetainedOrdinal:0};return Response.json(value);});
 try{
  f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(f.service.diagnostics().bars).toBe(500);
  f.service.command({type:'candle-viewport',id:'a',from:NOW-1000,to:NOW,known:[],beforeOrdinal:502});await vi.advanceTimersByTimeAsync(1001);expect(f.service.diagnostics().bars).toBe(1000);
  f.service.command({type:'candle-viewport',id:'a',from:NOW-1000,to:NOW,known:[],beforeOrdinal:2});await vi.advanceTimersByTimeAsync(1000);expect(f.service.diagnostics().bars).toBe(1002);
  await vi.advanceTimersByTimeAsync(1000);expect(f.service.diagnostics().bars).toBe(1002);const last=priceEvents(f.events).filter(e=>e.type==='snapshot').at(-1)!;expect(new Set(last.candles.map(c=>c.aggregationId)).size).toBe(1002);
 }finally{f.service.dispose();}
},15000);

it('uses a lagging producer own earliest ordinal when the chart requests older history',async()=>{
 const value=executionFixtureResponse({from:NOW-900000,to:NOW+5000,now:NOW,detail:'candles'});value.candles=value.candles.slice(1);value.coverage.firstRetainedOrdinal=0;value.coverage.discardedBars=0;value.coverage.complete=false;
 const f=fixture(async input=>{const url=new URL(String(input),'http://local'),response=structuredClone(value);response.coverage.from=Number(url.searchParams.get('from'));response.coverage.to=Number(url.searchParams.get('to'));if(url.searchParams.has('beforeOrdinal'))response.candles=[];return Response.json(response);});
 try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);f.service.command({type:'candle-viewport',id:'a',from:NOW-1000,to:NOW,known:[],beforeOrdinal:0});await vi.advanceTimersByTimeAsync(1001);expect(f.fetcher.mock.calls.some(c=>String(c[0]).includes('beforeOrdinal=1'))).toBe(true);}finally{f.service.dispose();}
});

it('retains ordinal viewport demand while initial source metadata is pending',async()=>{
 let finish:((response:Response)=>void)|undefined,first=true;
 const f=fixture(async input=>{if(first){first=false;return new Promise<Response>(resolve=>{finish=resolve;});}return Response.json(executionFixtureForUrl(input));});
 try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);f.service.command({type:'candle-viewport',id:'a',from:NOW-1000,to:NOW,known:[],beforeOrdinal:2});expect(finish).toBeDefined();finish!(Response.json(executionFixtureForUrl(f.fetcher.mock.calls[0]![0])));await vi.advanceTimersByTimeAsync(1001);expect(f.fetcher.mock.calls.some(c=>String(c[0]).includes('beforeOrdinal=2'))).toBe(true);}finally{f.service.dispose();}
});

it('shares domain-bound execution pages and excludes forward cursor fields',async()=>{
 const f=fixture(async input=>{const url=new URL(String(input),'http://local'),value=executionFixtureForUrl(input),before=url.searchParams.get('beforeFirstExecution');if(before){const sequence=Number(before.split(':').at(-1));value.candles=value.candles.filter(c=>Number(c.firstExecution.split(':').at(-1))<sequence);}return Response.json(value);});
 try{
  f.service.command({type:'subscribe',id:'a',series});f.service.command({type:'subscribe',id:'b',series});await vi.advanceTimersByTimeAsync(1);
  const domain=priceEvents(f.events).at(-1)!.aggregationDomain!,beforeFirstExecution='binance:perpetual:BTCUSDT:agg:3';
  for(const id of ['a','b'])f.service.command({type:'candle-viewport',id,from:NOW-1000,to:NOW,known:[],beforeFirstExecution});
  await vi.advanceTimersByTimeAsync(1001);
  const pages=()=>f.fetcher.mock.calls.map(c=>new URL(String(c[0]),'http://local')).filter(u=>u.searchParams.has('beforeFirstExecution'));
  expect(pages()).toHaveLength(1);expect(pages()[0]!.searchParams.get('historyDomain')).toBe(domain);expect(pages()[0]!.searchParams.get('beforeFirstExecution')).toBe(beforeFirstExecution);expect(pages()[0]!.searchParams.has('afterCursor')).toBe(false);expect(pages()[0]!.searchParams.has('beforeOrdinal')).toBe(false);
  f.service.command({type:'candle-viewport',id:'a',from:NOW-1000,to:NOW,known:[],beforeFirstExecution});await vi.advanceTimersByTimeAsync(1000);expect(pages()).toHaveLength(1);
 }finally{f.service.dispose();}
});
it('retains execution cursor demand until canonical domain metadata arrives',async()=>{
 let finish:((r:Response)=>void)|undefined,first=true;
 const f=fixture(async input=>{if(first){first=false;return new Promise<Response>(resolve=>finish=resolve);}const url=new URL(String(input),'http://local'),value=executionFixtureForUrl(input);if(url.searchParams.has('beforeFirstExecution'))value.candles=[];return Response.json(value);});
 try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);f.service.command({type:'candle-viewport',id:'a',from:NOW-1000,to:NOW,known:[],beforeFirstExecution:'binance:perpetual:BTCUSDT:agg:1'});finish!(Response.json(executionFixtureForUrl(f.fetcher.mock.calls[0]![0])));await vi.advanceTimersByTimeAsync(1001);expect(f.fetcher.mock.calls.some(c=>new URL(String(c[0]),'http://local').searchParams.has('beforeFirstExecution'))).toBe(true);}finally{f.service.dispose();}
});

it('keeps a ready-empty earlier page pending until the certified prefix settles',async()=>{
 const events:Event[]=[],requests:URL[]=[],source='binance:perpetual:BTCUSDT',originId='a'.repeat(64),incarnation='b'.repeat(64);let pageCalls=0;
 const request=vi.fn(async(input:RequestInfo|URL)=>{
  const url=new URL(String(input),'http://local');requests.push(url);const frame=rangeFixtureFrame(url,100,4,'candles',NOW),historical=url.searchParams.has('beforeFirstExecution');
  if(historical){pageCalls++;frame.candles=[];frame.state='ready';}
  const revision=historical?pageCalls:0,catalogue={incarnation,revision,activeOrigin:originId,historyBefore:'pending' as const,origins:[{id:originId,firstExecution:frame.origin.firstExecution,retainedFirstExecution:frame.origin.firstExecution,throughExecution:`${source}:agg:${frame.progress.cursor}`}],gaps:[],joins:[],suspendedFormingIds:[]};
  return Response.json({version:6,catalogue,scope:{kind:'origin',incarnation,originId,revision},frame});
 });
 const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,rangesEnabled:()=>true,request,scheduler:new HistoryScheduler()});
 const historyEvents=()=>events.filter((e):e is Extract<Event,{type:'aggregation-history'}>=>e.type==='aggregation-history');
 const pageRequests=()=>requests.filter(url=>url.searchParams.has('beforeFirstExecution'));
 try{
  service.command({type:'subscribe',id:'pending-prefix',series});await vi.advanceTimersByTimeAsync(1);
  const current=priceEvents(events).at(-1)!;expect(current.aggregationDomain).toBeTruthy();const beforeFirstExecution=rangeFixtureFrame(new URL(`http://local/?from=${NOW-900000}&to=${NOW+5000}`),100,4,'candles',NOW).origin.firstExecution!;
  service.command({type:'candle-viewport',id:'pending-prefix',from:NOW-1000,to:NOW,known:[],beforeFirstExecution});await vi.advanceTimersByTimeAsync(1);
  expect(pageRequests()).toHaveLength(1);expect(pageRequests()[0]!.searchParams.get('historyDomain')).toBe(current.aggregationDomain);expect(pageRequests()[0]!.searchParams.has('afterCursor')).toBe(false);expect(historyEvents().at(-1)).toMatchObject({beforeFirstExecution,state:'loading',loadedCandles:0});
  await vi.advanceTimersByTimeAsync(1000);
  expect(pageRequests()).toHaveLength(2);expect(historyEvents().at(-1)).toMatchObject({beforeFirstExecution,state:'loading',loadedCandles:0});
 }finally{service.dispose();}
});

it('negotiates certified candle transport and acknowledges prefix metadata independently of ordinals',async()=>{
 const events:Event[]=[],requests:URL[]=[],request=vi.fn(async(input:RequestInfo|URL)=>{const url=new URL(String(input),'http://local');requests.push(url);const value=certifiedFixtureResponse();value.detail='candles';value.candles=value.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);value.coverage.from=Number(url.searchParams.get('from'));value.coverage.to=Number(url.searchParams.get('to'));
  if(url.searchParams.has('afterCursor')){value.mode='patch';value.candles=[];}return Response.json(value);});
 const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,request,scheduler:new HistoryScheduler()});
 try{service.command({type:'subscribe',id:'certified',series});await vi.advanceTimersByTimeAsync(1);expect(requests[0]!.searchParams.get('wireVersion')).toBe('5');const first=priceEvents(events).at(-1)!;expect(first.aggregationPosition).toBe('execution');expect(first.candles.map(c=>c.aggregationOrderKey)).toEqual([1,3]);expect(first.candles.every(c=>c.aggregationOrdinal===undefined)).toBe(true);
  service.command({type:'candle-viewport',id:'certified',from:NOW-60000,to:NOW,known:[],beforeOrdinal:2});
  await vi.advanceTimersByTimeAsync(500);expect(requests[1]!.searchParams.get('afterCursor')).toBe('4');expect(requests[1]!.searchParams.has('afterOrdinal')).toBe(false);expect(requests[1]!.searchParams.get('afterPrefixRevision')).toContain('prefix:1');expect(priceEvents(events)).toHaveLength(1);expect(requests.every(url=>!url.searchParams.has('beforeOrdinal'))).toBe(true);
 }finally{service.dispose();}
});
it('upgrades a restored TRev subscription after the advertised range capability arrives',async()=>{
 let advertised=false,expectedRangeBars=0;const events:Event[]=[],requests:URL[]=[],source='binance:perpetual:BTCUSDT';
 const request=vi.fn(async(input:RequestInfo|URL)=>{
  const url=new URL(String(input),'http://local');requests.push(url);
  if(url.searchParams.get('wireVersion')===null){const unavailable=executionFixtureForUrl(input);unavailable.candles=[];unavailable.state='unavailable';unavailable.error='Aggregation source continuity or unread retention changed';return Response.json(unavailable);}
  const frame=rangeFixtureFrame(url,100,4,'candles',NOW),originId='a'.repeat(64),incarnation='b'.repeat(64),catalogue={incarnation,revision:0,activeOrigin:originId,historyBefore:'pending' as const,origins:[{id:originId,firstExecution:frame.origin.firstExecution,retainedFirstExecution:frame.origin.firstExecution,throughExecution:`${source}:agg:${frame.progress.cursor}`}],gaps:[],joins:[],suspendedFormingIds:[]};expectedRangeBars=frame.candles.length;
  return Response.json({version:6,catalogue,scope:{kind:'origin',incarnation,originId,revision:0},frame});
 });
 const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>advertised,rangesEnabled:()=>advertised,request,scheduler:new HistoryScheduler()});
 try{
  service.command({type:'subscribe',id:'restored',series});await vi.advanceTimersByTimeAsync(1);
  expect(requests).toHaveLength(1);expect(requests[0]!.searchParams.has('wireVersion')).toBe(false);expect(events.some(e=>e.type==='status'&&e.status.state==='failed')).toBe(true);
  advertised=true;service.capabilitiesChanged(source,'ready');await vi.advanceTimersByTimeAsync(1);
  expect(requests.at(-1)!.searchParams.get('wireVersion')).toBe('6');expect(priceEvents(events).at(-1)?.candles).toHaveLength(expectedRangeBars);expect(service.diagnostics()).toMatchObject({groups:1,clients:1,bars:expectedRangeBars});
 }finally{service.dispose();}
});
it('restarts an in-flight legacy TRev request when range capability becomes ready',async()=>{
 let advertised=false,expectedRangeBars=0;const events:Event[]=[],requests:URL[]=[],source='binance:perpetual:BTCUSDT';
 const request=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=new URL(String(input),'http://local');requests.push(url);
  if(url.searchParams.get('wireVersion')===null)return await new Promise<Response>((_resolve,reject)=>{
   const signal=init?.signal;if(!signal)throw Error('Legacy request did not receive an abort signal');
   signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
  });
  const frame=rangeFixtureFrame(url,100,4,'candles',NOW),originId='c'.repeat(64),incarnation='d'.repeat(64),catalogue={incarnation,revision:0,activeOrigin:originId,historyBefore:'pending' as const,origins:[{id:originId,firstExecution:frame.origin.firstExecution,retainedFirstExecution:frame.origin.firstExecution,throughExecution:`${source}:agg:${frame.progress.cursor}`}],gaps:[],joins:[],suspendedFormingIds:[]};expectedRangeBars=frame.candles.length;
  return Response.json({version:6,catalogue,scope:{kind:'origin',incarnation,originId,revision:0},frame});
 });
 const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>advertised,rangesEnabled:()=>advertised,request,scheduler:new HistoryScheduler()});
 try{
  service.command({type:'subscribe',id:'restored-inflight',series});await vi.advanceTimersByTimeAsync(1);
  expect(requests).toHaveLength(1);expect(requests[0]!.searchParams.has('wireVersion')).toBe(false);
  advertised=true;service.capabilitiesChanged(source,'ready');await vi.advanceTimersByTimeAsync(500);
  expect(requests.at(-1)!.searchParams.get('wireVersion')).toBe('6');expect(priceEvents(events).at(-1)?.candles).toHaveLength(expectedRangeBars);expect(service.diagnostics()).toMatchObject({groups:1,clients:1,bars:expectedRangeBars});
 }finally{service.dispose();}
});
it('does not accept certified responses without explicit source capability',async()=>{
 const f=fixture(async()=>Response.json(certifiedFixtureResponse()));try{f.service.command({type:'subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(priceEvents(f.events)).toHaveLength(0);expect(f.events.some(e=>e.type==='status'&&e.status.state==='failed')).toBe(true);}finally{f.service.dispose();}
});

it('polls pending certification without acknowledging a fabricated cursor or clearing established candles',async()=>{
 const events:Event[]=[],requests:URL[]=[];
 const request=vi.fn(async(input:RequestInfo|URL)=>{const url=new URL(String(input),'http://local');requests.push(url);const full=certifiedFixtureResponse();full.detail='candles';full.candles=full.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);full.coverage.from=Number(url.searchParams.get('from'));full.coverage.to=Number(url.searchParams.get('to'));
 if(requests.length===1||requests.length===3)return Response.json({version:5,kind:'pending',state:'building',source:full.source,aggregation:full.aggregation,epoch:full.epoch,anchorFrom:full.anchorFrom,identity:full.identity,detail:full.detail,geometry:full.geometry,coverage:{from:full.coverage.from,to:full.coverage.to,sourceThrough:full.coverage.sourceThrough},progress:{phase:'certifying',records:2000,pages:1}});
 return Response.json(full);});
 const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,request,scheduler:new HistoryScheduler()});
 try{service.command({type:'subscribe',id:'pending',series});await vi.advanceTimersByTimeAsync(1);expect(priceEvents(events)).toHaveLength(0);expect(events.some(e=>e.type==='status'&&e.status.state==='loading')).toBe(true);
 await vi.advanceTimersByTimeAsync(500);expect(requests[1]!.searchParams.has('afterCursor')).toBe(false);expect(priceEvents(events)).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(500);expect(requests[2]!.searchParams.get('afterCursor')).toBe('4');expect(priceEvents(events)).toHaveLength(1);expect(service.diagnostics().bars).toBe(2);
 }finally{service.dispose();}
});
it('explicit retry requests a fresh reconciliation snapshot while preserving established closed candles',async()=>{
 let bad=false;const f=fixture(async input=>Response.json(bad?{version:99}:executionFixtureForUrl(input)));try{f.service.command({type:'subscribe',id:'retry-snapshot',series});await vi.advanceTimersByTimeAsync(1);expect(priceEvents(f.events).at(-1)!.candles).toHaveLength(2);bad=true;await vi.advanceTimersByTimeAsync(500);expect(f.service.diagnostics().bars).toBe(2);bad=false;f.service.command({type:'retry',id:'retry-snapshot'});await vi.advanceTimersByTimeAsync(1);const url=new URL(String(f.fetcher.mock.calls.at(-1)![0]),'http://local');expect(url.searchParams.get('retry')).toBe('1');expect(url.searchParams.has('afterCursor')).toBe(false);expect(priceEvents(f.events).at(-1)!.candles).toHaveLength(2);}finally{f.service.dispose();}
});

it('refuses certified session VWAP when the server advertises v5 without the session-VWAP detail',async()=>{
 const request=vi.fn(),events:Event[]=[],service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,sessionVwapEnabled:()=>false,request,scheduler:new HistoryScheduler()});
 try{service.command({type:'session-vwap-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(service.diagnostics().failedSubscriptions).toBe(1);expect(request).not.toHaveBeenCalled();expect(events.some(e=>e.type==='session-vwap-batch'&&(e as any).status?.state==='failed')).toBe(true);}finally{service.dispose();}
});
it('does not refuse canonical time session VWAP on a server advertising v5 without the certified detail',async()=>{
 const request=vi.fn(async input=>new Response(JSON.stringify(executionFixtureForUrl(input)))),events:Event[]=[],service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,sessionVwapEnabled:()=>false,request,scheduler:new HistoryScheduler()});
 const timeSeries={...series,aggregation:{version:1,kind:'time',period:7,unit:'second'} as const};
 try{service.command({type:'session-vwap-subscribe',id:'a',series:timeSeries});await vi.advanceTimersByTimeAsync(1);expect(service.diagnostics().failedSubscriptions).toBe(0);expect(request).toHaveBeenCalled();}finally{service.dispose();}
});
it('re-admits a refused session VWAP subscription when the server later advertises the detail',async()=>{
 let vwapEnabled=false;const request=vi.fn(async input=>new Response(JSON.stringify(executionFixtureForUrl(input)))),events:Event[]=[],service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,sessionVwapEnabled:()=>vwapEnabled,request,scheduler:new HistoryScheduler()});
 try{
  service.command({type:'session-vwap-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(service.diagnostics().failedSubscriptions).toBe(1);expect(request).not.toHaveBeenCalled();
  vwapEnabled=true;service.capabilitiesChanged('binance:perpetual:BTCUSDT','ready');await vi.advanceTimersByTimeAsync(1);expect(service.diagnostics().failedSubscriptions).toBe(0);expect(request).toHaveBeenCalled();
 }finally{service.dispose();}
});
it('does not let retry bypass an unsupported certified session-VWAP detail',async()=>{
  let advertised=false;const events:Event[]=[],request=vi.fn(async input=>new Response(JSON.stringify(executionFixtureForUrl(input))));
  const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>advertised,sessionVwapEnabled:()=>false,request,scheduler:new HistoryScheduler()});
  try{
   // Subscribes before capability metadata resolves: a v4 canonical request is made.
   service.command({type:'session-vwap-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(request).toHaveBeenCalledTimes(1);
   // Consume initial batches as the real worker client does before inspecting
   // a subsequent status change; the owner permits only one unacknowledged batch.
   for(let i=0;i<events.length;i++){const event=events[i]!;if(event.type==='session-vwap-batch')service.command({type:'session-vwap-ack',id:'a',generation:event.generation,batchId:event.batchId});}
   // The source later advertises certified (v5) without the session-VWAP detail.
   advertised=true;service.capabilitiesChanged('binance:perpetual:BTCUSDT','ready');
   expect(events.some(e=>e.type==='session-vwap-batch'&&(e as any).status?.state==='failed')).toBe(true);
   // A retry must not re-issue a request the capability just refused.
   const before=request.mock.calls.length;service.command({type:'session-vwap-retry',id:'a'});await vi.advanceTimersByTimeAsync(1);
   expect(request.mock.calls.length).toBe(before);expect(events.some(e=>e.type==='session-vwap-batch'&&(e as any).status?.state==='failed')).toBe(true);
  }finally{service.dispose();}
});
it('re-admits a refused session-VWAP subscription only when its own source advertises the detail',async()=>{
  let vwapAdvertised=false;const events:Event[]=[],request=vi.fn(async input=>new Response(JSON.stringify(executionFixtureForUrl(input))));
  const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,sessionVwapEnabled:s=>s.market==='perpetual'?vwapAdvertised:false,request,scheduler:new HistoryScheduler()});
  try{
   service.command({type:'session-vwap-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(service.diagnostics().failedSubscriptions).toBe(1);expect(request).not.toHaveBeenCalled();
   vwapAdvertised=true;
   // An unrelated source becoming ready must not re-admit the perpetual refusal.
   service.capabilitiesChanged('binance:spot:BTCUSDT','ready');await vi.advanceTimersByTimeAsync(1);
   expect(service.diagnostics().failedSubscriptions).toBe(1);expect(request).not.toHaveBeenCalled();
   // Only the matching source re-admits it.
   service.capabilitiesChanged('binance:perpetual:BTCUSDT','ready');await vi.advanceTimersByTimeAsync(1);
   expect(service.diagnostics().failedSubscriptions).toBe(0);expect(request).toHaveBeenCalled();
  }finally{service.dispose();}
});
