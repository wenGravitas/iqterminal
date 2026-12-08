import {expect,it,vi} from 'vitest';
import {ExecutionAggregationService} from '../src/feed/execution-aggregation-service';
import {HistoryScheduler} from '../src/feed/history-scheduler';
import {ExecutionRanges,executionInRange} from '../src/feed/execution-ranges';
import {decodeRangeAggregation} from '../src/aggregation/range-wire-validation';
import {certifiedPrefixRevision} from '../src/aggregation/certified-wire';
import type {RangeAggregationResponse,AggregationRangeCatalogue} from '../src/aggregation/range-wire';
import type {Event} from '../src/feed/protocol';
import {rangeFixtureFrame} from './fixtures/execution-ranges';
import {certifiedFixtureResponse} from './fixtures/certified-aggregation';
import {executionFixtureTrades,EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec} from './fixtures/execution-aggregation';
const source='binance:perpetual:BTCUSDT',origin='b'.repeat(64),incarnation='c'.repeat(64),series={venue:'binance',market:'perpetual',interval:'1m',aggregation:spec} as const;
function catalogue(revision=0,historyBefore:'pending'|'unavailable'='unavailable'):AggregationRangeCatalogue{return {incarnation,revision,activeOrigin:origin,historyBefore,origins:[{id:origin,firstExecution:source+':agg:101',retainedFirstExecution:source+':agg:101',throughExecution:source+':agg:104'}],gaps:[],joins:[],suspendedFormingIds:[]};}
function canonical(url:URL){
 const trades=executionFixtureTrades(),all=[...trades,...[100,200].flatMap(offset=>trades.map(t=>({...t,id:source+':agg:'+String(Number(t.sequence)+offset),sequence:String(Number(t.sequence)+offset)})))],frame=certifiedFixtureResponse('footprint',NOW,all);
 frame.origin={kind:'canonical',firstExecution:null,from:frame.anchorFrom,totals:frame.origin.totals};frame.prefix={ordinal:'available',cvd:'available',vwap:'unavailable',ordinalOffset:0,deltaOffset:'0',quoteDeltaOffset:'0'};frame.prefixRevision=certifiedPrefixRevision(frame.prefix);
 frame.coverage.from=Number(url.searchParams.get('from'));frame.coverage.to=Number(url.searchParams.get('to'));
 for(const b of frame.candles){b.ordinal=b.originOrdinal;b.cumulativeDelta=b.originCumulativeDelta;b.cumulativeQuoteDelta=b.originCumulativeQuoteDelta;}
 const before=Number(url.searchParams.get('beforeFirstExecution')?.split(':').at(-1)??101);frame.candles=frame.candles.filter(c=>Number(c.firstSequence)<before);return frame;
}
const url=()=>new URL(`http://local/?from=${NOW-900000}&to=${NOW+5000}&beforeFirstExecution=${source}:agg:101`);
it('permits canonical financial history with a live catalogue only for an explicit historical request',()=>{
 const frame=canonical(url()),value:RangeAggregationResponse={version:6,scope:{kind:'canonical'},catalogue:catalogue(),frame},expected={source,spec,detail:'footprint' as const,rowPrice:'.1',tickSize:'0.1',from:frame.coverage.from,to:frame.coverage.to,beforeFirstExecution:source+':agg:101',historyDomain:frame.identity,originId:'canonical'};
 expected.rowPrice=frame.geometry.rowPrice;expect(decodeRangeAggregation(value,expected)).toEqual(value);
 expect(()=>decodeRangeAggregation(value,{...expected,originId:undefined})).toThrow('canonical');
 expect(()=>decodeRangeAggregation(value,{...expected,originId:origin})).toThrow('canonical');
 expect(()=>decodeRangeAggregation(value,{...expected,beforeFirstExecution:undefined,historyDomain:undefined})).toThrow('canonical');
 expect(()=>decodeRangeAggregation({...value,catalogue:{...catalogue(),activeOrigin:'unknown'}},expected)).toThrow('active');
 const live=rangeFixtureFrame(url(),100);expect(()=>decodeRangeAggregation({...value,frame:live},expected)).toThrow('boundary');
});
it('historical canonical frames cannot replace the live catalogue or acknowledge a later live cursor',()=>{
 const ranges=new ExecutionRanges(),live=rangeFixtureFrame(url(),100),current:RangeAggregationResponse={version:6,scope:{kind:'origin',incarnation,originId:origin,revision:0},catalogue:catalogue(),frame:live};ranges.accept(current,true);
 const history:RangeAggregationResponse={version:6,scope:{kind:'canonical'},catalogue:catalogue(1),frame:canonical(url())};expect(ranges.accept(history,false)).toEqual({changed:false,reset:false});expect(ranges.catalogue).toEqual(current.catalogue);expect(executionInRange(ranges.context(history.scope),source+':agg:1')).toBe(true);
 expect(ranges.accept(current,true)).not.toBeNull();expect(ranges.accept({...history,catalogue:{...catalogue(),incarnation:'d'.repeat(64)}},false)).toBeNull();
 expect(()=>ranges.accept(history,true)).toThrow('Historical scope');expect(ranges.catalogue).toEqual(current.catalogue);
});
it('requests canonical pages before a retained certified start and keeps live acknowledgements and connectivity independent',async()=>{
 vi.useFakeTimers();vi.setSystemTime(NOW);const events:Event[]=[],requests:URL[]=[];let building=true,revision=0,fail=false,unavailable=false;
 const service=new ExecutionAggregationService({enabled:()=>true,certifiedEnabled:()=>true,rangesEnabled:()=>true,emit:e=>events.push(e),scheduler:new HistoryScheduler(),request:async input=>{
  const request=new URL(String(input),'http://local');requests.push(request);const historical=request.searchParams.has('beforeFirstExecution');if(historical&&fail)return new Response('{}',{status:503});
  const frame=historical?canonical(request):rangeFixtureFrame(request,100);frame.detail='candles';frame.candles=frame.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);
  if(historical)frame.state=unavailable?'unavailable':building?'building':'ready';else if(request.searchParams.has('afterCursor')){frame.mode='patch';frame.candles=[];}
  const value:RangeAggregationResponse={version:6,scope:historical?{kind:'canonical'}:{kind:'origin',incarnation,originId:origin,revision},catalogue:catalogue(revision),frame};return Response.json(value);
 }});
 const prices=()=>events.filter((e):e is Extract<Event,{type:'snapshot'|'patch'}>=>e.type==='snapshot'||e.type==='patch'),history=()=>events.filter((e):e is Extract<Event,{type:'aggregation-history'}>=>e.type==='aggregation-history');
 try{
  service.command({type:'subscribe',id:'p',series});await vi.advanceTimersByTimeAsync(1);expect(prices().at(-1)!.candles.map(c=>c.aggregationOrderKey)).toEqual([101,103]);
  service.command({type:'candle-viewport',id:'p',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:101'});await vi.advanceTimersByTimeAsync(1000);
  expect(requests.find(r=>r.searchParams.has('beforeFirstExecution'))!.searchParams.get('originId')).toBe('canonical');expect(prices().at(-1)!.candles.map(c=>c.aggregationOrderKey)).toEqual([1,3,101,103]);expect(history().at(-1)!.state).toBe('loading');
  // Advancing metadata must not retire an unfinished canonical page as if its
  // reserved selector were a deleted certified-origin hash.
  revision=1;building=false;await vi.advanceTimersByTimeAsync(1500);expect(history().at(-1)!.state).toBe('ready');
  for(const r of requests.filter(r=>!r.searchParams.has('beforeFirstExecution')&&r.searchParams.has('afterCursor'))){expect(r.searchParams.get('afterScope')).toBe('origin');expect(r.searchParams.get('afterOrigin')).toBe(origin);expect(r.searchParams.get('afterCursor')).toBe('104');}
  service.command({type:'candle-viewport',id:'p',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:1'});await vi.advanceTimersByTimeAsync(1000);expect(history().at(-1)!.state).toBe('exhausted');
  fail=true;service.command({type:'candle-viewport',id:'p',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:3'});const before=requests.filter(r=>!r.searchParams.has('beforeFirstExecution')).length;await vi.advanceTimersByTimeAsync(4000);
  expect(history().at(-1)).toMatchObject({state:'unavailable',retryable:true});expect(requests.filter(r=>!r.searchParams.has('beforeFirstExecution')).length).toBeGreaterThan(before);
  expect(events.filter((e):e is Extract<Event,{type:'status'}>=>e.type==='status').at(-1)!.status).toMatchObject({state:'live',lastUpdate:NOW-1});expect(service.diagnostics().bars).toBe(4);
  fail=false;unavailable=true;service.command({type:'candle-viewport',id:'p',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:2'});await vi.advanceTimersByTimeAsync(1000);expect(history().at(-1)).toMatchObject({state:'unavailable',retryable:false});const historicalCount=requests.filter(r=>r.searchParams.has('beforeFirstExecution')).length;await vi.advanceTimersByTimeAsync(2000);expect(requests.filter(r=>r.searchParams.has('beforeFirstExecution'))).toHaveLength(historicalCount);expect(events.filter((e):e is Extract<Event,{type:'status'}>=>e.type==='status').at(-1)!.status.state).toBe('live');
 }finally{service.dispose();vi.useRealTimers();}
});
it('retries one shared historical view without aborting another consumer or restarting a healthy live cursor',async()=>{
 vi.useFakeTimers();vi.setSystemTime(NOW);const events:Event[]=[],requests:URL[]=[];let held=true,finish:((r:Response)=>void)|undefined,signal:AbortSignal|undefined;
 const service=new ExecutionAggregationService({enabled:()=>true,certifiedEnabled:()=>true,rangesEnabled:()=>true,emit:e=>events.push(e),scheduler:new HistoryScheduler(),request:async(input,init)=>{
  const request=new URL(String(input),'http://local');requests.push(request);const historical=request.searchParams.has('beforeFirstExecution');if(historical&&held){signal=init!.signal as AbortSignal;return new Promise<Response>(resolve=>finish=resolve);}
  const frame=historical?canonical(request):rangeFixtureFrame(request,100);frame.detail='candles';frame.candles=frame.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);if(!historical&&request.searchParams.has('afterCursor')){frame.mode='patch';frame.candles=[];}
  return Response.json({version:6,scope:historical?{kind:'canonical'}:{kind:'origin',incarnation,originId:origin,revision:0},catalogue:catalogue(),frame});
 }});
 try{
  for(const id of ['a','b'])service.command({type:'subscribe',id,series});await vi.advanceTimersByTimeAsync(1);
  const domain=rangeFixtureFrame(url(),100).identity,beforeFirstExecution=source+':agg:101';
  for(const id of ['a','b'])service.command({type:'candle-viewport',id,from:NOW-900000,to:NOW,known:[],beforeFirstExecution});await vi.advanceTimersByTimeAsync(1);expect(signal).toBeDefined();
  service.command({type:'execution-history-retry',id:'a',domain:'stale',beforeFirstExecution});expect(signal!.aborted).toBe(false);
  service.command({type:'execution-history-retry',id:'a',domain,beforeFirstExecution});expect(signal!.aborted).toBe(false);
  held=false;finish!(new Response('{}',{status:400}));await vi.advanceTimersByTimeAsync(1500);
  const history=events.filter((e):e is Extract<Event,{type:'aggregation-history'}>=>e.type==='aggregation-history');expect(history.find(e=>e.state==='unavailable')!.ids).toEqual(['b']);expect([...history].reverse().find(e=>e.state==='ready')!.ids).toEqual(['a']);
  const retried=requests.filter(r=>r.searchParams.has('beforeFirstExecution')&&r.searchParams.has('retry'));expect(retried).toHaveLength(1);expect(retried[0]!.searchParams.get('retry')).toBe('1');expect(retried[0]!.searchParams.has('afterCursor')).toBe(false);
  for(const request of requests.filter(r=>!r.searchParams.has('beforeFirstExecution')).slice(1)){expect(request.searchParams.get('afterCursor')).toBe('104');expect(request.searchParams.has('retry')).toBe(false);}
  expect(service.diagnostics()).toMatchObject({groups:1,clients:2,cancelled:0});
 }finally{service.dispose();vi.useRealTimers();}
});
it('reissues v5 history without an older server retry flag that could restart its live task',async()=>{
 vi.useFakeTimers();vi.setSystemTime(NOW);const requests:URL[]=[];let fail=true;
 const service=new ExecutionAggregationService({enabled:()=>true,certifiedEnabled:()=>true,emit:()=>{},scheduler:new HistoryScheduler(),request:async input=>{
  const request=new URL(String(input),'http://local');requests.push(request);const historical=request.searchParams.has('beforeFirstExecution');if(historical&&fail)return new Response('{}',{status:400});
  const frame=historical?canonical(request):rangeFixtureFrame(request,100);frame.detail='candles';frame.candles=frame.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);if(!historical&&request.searchParams.has('afterCursor')){frame.mode='patch';frame.candles=[];}return Response.json(frame);
 }});
 try{
  service.command({type:'subscribe',id:'p',series});await vi.advanceTimersByTimeAsync(1);const beforeFirstExecution=source+':agg:101',domain=rangeFixtureFrame(url(),100).identity;service.command({type:'candle-viewport',id:'p',from:NOW-900000,to:NOW,known:[],beforeFirstExecution});await vi.advanceTimersByTimeAsync(1000);
  expect(requests.filter(r=>r.searchParams.has('beforeFirstExecution'))).toHaveLength(1);fail=false;service.command({type:'execution-history-retry',id:'p',domain,beforeFirstExecution});await vi.advanceTimersByTimeAsync(1000);
  expect(requests.filter(r=>r.searchParams.has('beforeFirstExecution'))).toHaveLength(2);expect(requests.every(r=>!r.searchParams.has('retry'))).toBe(true);expect(requests.filter(r=>!r.searchParams.has('beforeFirstExecution')).slice(1).every(r=>r.searchParams.get('afterCursor')==='104')).toBe(true);
 }finally{service.dispose();vi.useRealTimers();}
});
it('does not consume an explicit live retry when the fair scheduler serves pending history first',async()=>{
 vi.useFakeTimers();vi.setSystemTime(NOW);const requests:URL[]=[];
 const service=new ExecutionAggregationService({enabled:()=>true,certifiedEnabled:()=>true,rangesEnabled:()=>true,emit:()=>{},scheduler:new HistoryScheduler(),request:async input=>{
  const request=new URL(String(input),'http://local');requests.push(request);const historical=request.searchParams.has('beforeFirstExecution'),frame=historical?canonical(request):rangeFixtureFrame(request,100);frame.detail='candles';frame.candles=frame.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);if(!historical&&request.searchParams.has('afterCursor')){frame.mode='patch';frame.candles=[];}
  return Response.json({version:6,scope:historical?{kind:'canonical'}:{kind:'origin',incarnation,originId:origin,revision:0},catalogue:catalogue(),frame});
 }});
 try{
  service.command({type:'subscribe',id:'p',series});await vi.advanceTimersByTimeAsync(1);service.command({type:'candle-viewport',id:'p',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:101'});service.command({type:'retry',id:'p'});await vi.advanceTimersByTimeAsync(1000);
  expect(requests[1]!.searchParams.has('beforeFirstExecution')).toBe(true);expect(requests[1]!.searchParams.has('retry')).toBe(false);
  const live=requests.find(r=>!r.searchParams.has('beforeFirstExecution')&&r.searchParams.has('retry'));expect(live).toBeDefined();expect(live!.searchParams.has('afterCursor')).toBe(false);
 }finally{service.dispose();vi.useRealTimers();}
});

it('seeks the requested execution boundary directly instead of walking from its earliest retained cache',async()=>{
 vi.useFakeTimers();vi.setSystemTime(NOW);const requests:URL[]=[];
 const service=new ExecutionAggregationService({enabled:()=>true,certifiedEnabled:()=>true,rangesEnabled:()=>true,emit:()=>{},scheduler:new HistoryScheduler(),request:async input=>{
  const request=new URL(String(input),'http://local');requests.push(request);const historical=request.searchParams.has('beforeFirstExecution'),frame=historical?canonical(request):rangeFixtureFrame(request,100);frame.detail='candles';frame.candles=frame.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);
  return Response.json({version:6,scope:historical?{kind:'canonical'}:{kind:'origin',incarnation,originId:origin,revision:0},catalogue:catalogue(),frame});
 }});
 try{service.command({type:'subscribe',id:'seek',series});await vi.advanceTimersByTimeAsync(1);
  service.command({type:'candle-viewport',id:'seek',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:3'});await vi.advanceTimersByTimeAsync(1000);
  expect(requests.find(r=>r.searchParams.has('beforeFirstExecution'))?.searchParams.get('beforeFirstExecution')).toBe(source+':agg:3');
 }finally{service.dispose();vi.useRealTimers();}
});
