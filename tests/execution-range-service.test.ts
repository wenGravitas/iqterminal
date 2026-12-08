import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {ExecutionAggregationService} from '../src/feed/execution-aggregation-service';
import {HistoryScheduler} from '../src/feed/history-scheduler';
import {rangeFixtureFrame as frame} from './fixtures/execution-ranges';
import type {RangeAggregationResponse} from '../src/aggregation/range-wire';
import type {Event,Series} from '../src/feed/protocol';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec} from './fixtures/execution-aggregation';
const first='b'.repeat(64),second='d'.repeat(64),incarnation='c'.repeat(64),source='binance:perpetual:BTCUSDT',series:Series={venue:'binance',market:'perpetual',interval:'1m',aggregation:spec};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(NOW);});afterEach(()=>vi.useRealTimers());

const prices=(events:Event[])=>events.filter((e):e is Extract<Event,{type:'snapshot'|'patch'}>=>e.type==='snapshot'||e.type==='patch');
it('binds range acknowledgements, scopes snapshots and suspends only explicitly revoked forming candles',async()=>{
 const events:Event[]=[],requests:URL[]=[];let stage=0;const request=vi.fn(async(input:RequestInfo|URL)=>{
  const url=new URL(String(input),'http://local');requests.push(url);const historical=url.searchParams.has('beforeFirstExecution'),value=frame(url,stage?100:0,stage?4:3),old=frame(url,0,stage>=3?4:3),forming=old.candles[1]!.id,origins=[{id:first,firstExecution:source+':agg:1',retainedFirstExecution:source+':agg:1',throughExecution:source+':agg:'+(stage>=3?4:3)}];
  if(stage)origins.push({id:second,firstExecution:source+':agg:101',retainedFirstExecution:source+':agg:101',throughExecution:source+':agg:104'});
  const originId=historical?first:stage?second:first;if(stage===2&&!historical){value.mode='patch';value.candles=[];}if(historical){old.coverage.sourceThrough=NOW+1000;}
  const result:RangeAggregationResponse={version:6,scope:{kind:'origin',incarnation,originId,revision:stage},catalogue:{incarnation,revision:stage,activeOrigin:stage?second:first,historyBefore:'pending',origins,gaps:stage?[{left:first,right:second,state:'pending'}]:[],joins:[],suspendedFormingIds:stage>=2?[forming]:[]},frame:historical?old:value};return Response.json(result);
 });
 const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,rangesEnabled:()=>true,request,scheduler:new HistoryScheduler()});
 try{
  service.command({type:'subscribe',id:'ranged',series});await vi.advanceTimersByTimeAsync(1);expect(requests[0]!.searchParams.get('wireVersion')).toBe('6');expect(prices(events).at(-1)!.candles).toHaveLength(2);expect(events.findIndex(e=>e.type==='aggregation-ranges')).toBeLessThan(events.findIndex(e=>e.type==='snapshot'));
  stage=1;await vi.advanceTimersByTimeAsync(500);expect(requests[1]!.searchParams.get('afterOrigin')).toBe(first);expect(requests[1]!.searchParams.get('afterIncarnation')).toBe(incarnation);expect(requests[1]!.searchParams.has('afterOrdinal')).toBe(false);expect(prices(events).at(-1)!.candles).toHaveLength(4);
  stage=2;await vi.advanceTimersByTimeAsync(500);expect(requests[2]!.searchParams.get('afterOrigin')).toBe(second);const suspended=prices(events).at(-1)!;expect(suspended.type).toBe('snapshot');expect(suspended.candles).toHaveLength(3);expect(suspended.candles.filter(c=>c.aggregationFirstExecution===source+':agg:1')).toHaveLength(1);
  service.command({type:'candle-viewport',id:'ranged',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:101'});await vi.advanceTimersByTimeAsync(1000);expect(prices(events).at(-1)!.candles.some(c=>c.aggregationFirstExecution===source+':agg:3')).toBe(false);
  stage=3;service.command({type:'candle-viewport',id:'ranged',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:101'});await vi.advanceTimersByTimeAsync(1000);const history=requests.find(u=>u.searchParams.has('beforeFirstExecution'));expect(history?.searchParams.get('originId')).toBe(first);expect(history?.searchParams.has('afterCursor')).toBe(false);expect(prices(events).at(-1)!.candles.some(c=>c.aggregationFirstExecution===source+':agg:3'&&c.closed)).toBe(true);
  expect(events.filter((e):e is Extract<Event,{type:'status'}>=>e.type==='status').every(e=>e.status.lastUpdate<=NOW)).toBe(true);
 }finally{service.dispose();}
});

it('requests pending earlier history from the earliest certified origin and follows its prepended origin',async()=>{
 const events:Event[]=[],requests:URL[]=[];let stage=0;
 const request=vi.fn(async(input:RequestInfo|URL)=>{
  const url=new URL(String(input),'http://local');requests.push(url);const historical=url.searchParams.has('beforeFirstExecution'),live=frame(url,100,4),older=frame(url,0,4),before=Number(url.searchParams.get('beforeFirstExecution')?.split(':').at(-1)??0);
  const origins=[{id:first,firstExecution:source+':agg:1',retainedFirstExecution:source+':agg:1',throughExecution:source+':agg:4'},{id:second,firstExecution:source+':agg:101',retainedFirstExecution:source+':agg:101',throughExecution:source+':agg:104'}].slice(stage?0:1);
  const gaps=stage?[{left:first,right:second,state:'pending' as const}]:[];
  const currentCatalogue={incarnation,revision:stage,activeOrigin:second,historyBefore:'pending' as const,origins,gaps,joins:[],suspendedFormingIds:[]};
  const selectedOrigin=url.searchParams.get('originId');let value=historical&&selectedOrigin===first?older:live;
  if(historical)value.candles=value.candles.filter(c=>Number(c.firstSequence)<before);
  value.detail='candles';value.candles=value.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);if(!historical&&url.searchParams.has('afterCursor')){value.mode='patch';value.candles=[];}
  return Response.json({version:6,scope:historical?{kind:'origin',incarnation,originId:selectedOrigin??second,revision:stage}:{kind:'origin',incarnation,originId:second,revision:stage},catalogue:currentCatalogue,frame:value});
 });
 const service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,rangesEnabled:()=>true,request,scheduler:new HistoryScheduler()});
 try{
  service.command({type:'subscribe',id:'history',series});await vi.advanceTimersByTimeAsync(1);
  service.command({type:'candle-viewport',id:'history',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:source+':agg:101'});await vi.advanceTimersByTimeAsync(600);
  const firstPage=requests.find(url=>url.searchParams.has('beforeFirstExecution'))!;expect(firstPage.searchParams.get('originId')).toBe(second);
  const history=()=>events.filter((e):e is Extract<Event,{type:'aggregation-history'}>=>e.type==='aggregation-history');expect(history().at(-1)).toMatchObject({state:'loading',loadedCandles:0});
  stage=1;await vi.advanceTimersByTimeAsync(1500);
  const pages=requests.filter(url=>url.searchParams.has('beforeFirstExecution')),pageOrigins=pages.map(url=>url.searchParams.get('originId'));
  expect(pageOrigins[0]).toBe(second);expect(pageOrigins.at(-1)).toBe(first);expect(new Set(pageOrigins)).toEqual(new Set([second,first]));
  expect(history().at(-1)).toMatchObject({state:'ready',loadedCandles:2});expect(prices(events).at(-1)!.candles.map(c=>c.aggregationOrderKey)).toEqual([1,3,101,103]);
 }finally{service.dispose();}
});
