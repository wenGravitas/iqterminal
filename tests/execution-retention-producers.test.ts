import {expect,it,vi} from 'vitest';
import {ExecutionAggregationService} from '../src/feed/execution-aggregation-service';
import {HistoryScheduler} from '../src/feed/history-scheduler';
import {ExecutionFootprints} from '../src/feed/execution-footprints';
import {ExecutionSizes} from '../src/feed/execution-sizes';
import {TSizeModel} from '../src/trade-size/model';
import {tsizeTotals} from '../src/trade-size/core';
import type {Event} from '../src/feed/protocol';
import type {TSizeBatch} from '../src/trade-size/protocol';
import {certifiedFixtureResponse} from './fixtures/certified-aggregation';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec,executionFixtureTrades} from './fixtures/execution-aggregation';
const trades=(count:number)=>Array.from({length:count*2},(_,i)=>({...executionFixtureTrades()[0]!,id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),price:i%2?'106':'100',quoteNotional:i%2?'10.6':'10',side:i%2?'sell' as const:'buy' as const}));
const windows=[{from:601,to:631},{from:1,to:599,focus:599}];
it('retains paged profiles through live pressure and replaces evicted interior rows under acknowledgement',()=>{
 const full=certifiedFixtureResponse('footprint',NOW,trades(800)),events:Extract<Event,{type:'footprint-snapshot'|'footprint-patch'|'footprint-status'}>[]=[];let revision=0,generation=0,batch=0;
 const owner=new ExecutionFootprints('p',()=>['a'],e=>events.push(e),()=>++generation,()=>++batch,()=>NOW),rev=()=>++revision,status=()=>owner.status({state:'live',message:'Observed',lastUpdate:NOW});
 owner.apply({...full,candles:full.candles.slice(300,600)},rev,true);status();const first=events.at(-1)!;
 owner.acknowledge(first.generation,first.batchId);
 owner.apply({...full,mode:'patch',candles:full.candles.slice(0,300)},rev,false,undefined,windows);status();
 const historical=events.at(-1)!;expect(historical.type).toBe('footprint-patch');if(historical.type==='footprint-status')throw Error('Expected data');
 const resident=new Map((first.type==='footprint-status'?[]:first.bars).map(b=>[b.aggregationId!,b]));const apply=(event:Exclude<typeof historical,{type:'footprint-status'}>)=>{if(event.type==='footprint-snapshot')resident.clear();for(const id of event.removedIds??[])resident.delete(String(id));for(const b of event.bars)resident.set(b.aggregationId!,b);};apply(historical);expect(resident.size).toBe(300);expect([...resident.values()].map(b=>b.aggregationOrderKey)).toEqual(expect.arrayContaining([599,601,631,1199]));
 // A slow consumer retains one outstanding batch. Later eviction coalesces to
 // the next exact resident snapshot rather than an append-only stale union.
 owner.apply({...full,mode:'patch',candles:full.candles.slice(600)},rev,true,undefined,windows);status();expect(events.at(-1)).toBe(historical);
 owner.acknowledge(historical.generation,historical.batchId);const latest=events.at(-1)!;
 expect(latest.type).toBe('footprint-patch');if(latest.type==='footprint-status')throw Error('Expected data');
 apply(latest);expect([...resident.values()].map(b=>b.aggregationOrderKey)).toEqual(expect.arrayContaining([599,601,631,1599]));
 expect([...resident.values()].sort((a,b)=>a.aggregationOrderKey!-b.aggregationOrderKey!)).toEqual(owner.snapshot());expect(latest.bars.length).toBeLessThan(300);expect(owner.cellCount).toBeLessThanOrEqual(18000);
 for(const bar of resident.values()){const source=full.candles.find(c=>c.id===bar.aggregationId)!;expect(bar.aggregateRecordCount).toBe(source.trades);expect(bar.cells.reduce((n,c)=>n+c.bidVol+c.askVol,0)).toBe(Number(source.volume));expect(bar.delta).toBe(Number(source.delta));}
});
it('keeps source-classified historical size bars in exact replacement snapshots',()=>{
 const full=certifiedFixtureResponse('trade-size',NOW,trades(800)),events:TSizeBatch[]=[];let sequence=0;
 const owner=new ExecutionSizes({venue:'binance',market:'perpetual',interval:'1m',aggregation:spec},['10','20','30','50','100','200'],spec,()=>['a'],e=>events.push(e),()=>++sequence,()=>++sequence),model=new TSizeModel();model.setAggregation(spec);
 const update=(from:number,to:number,live:boolean)=>{owner.apply({...full,mode:'patch',candles:full.candles.slice(from,to)},()=>++sequence,live,undefined,windows);owner.status({state:'live',message:'Observed',lastUpdate:NOW});const event=events.at(-1)!;model.apply(event);owner.acknowledge('a',event.generation,event.batchId);return event;};
 update(300,600,true);const history=update(0,300,false);expect(history.snapshot).toBe(false);expect(history.removedIds!.length).toBeGreaterThan(0);expect(model.observations).toBe(512);
 const latest=update(600,800,true);expect(latest.snapshot).toBe(false);expect(latest.sizeCandles!.length).toBeLessThan(512);expect(latest.removedIds!.length).toBeGreaterThan(0);expect(model.observations).toBe(512);
 for(const bar of latest.sizeCandles!){const source=full.candles.find(c=>c.id===bar.id)!;expect(bar.cells).toEqual(source.tradeSizes!.cells);expect(tsizeTotals(model.barAt(bar.orderKey!*1000).cells).count).toBe(source.trades);}
});
it('retains domain-bound paged price history through the real scheduler and subsequent live overflow',async()=>{
 vi.useFakeTimers();vi.setSystemTime(NOW);
 const all=certifiedFixtureResponse('footprint',NOW,trades(6000)),initial=certifiedFixtureResponse('footprint',NOW,trades(5500)),events:Event[]=[];let liveCount=5500;
 const requests:URL[]=[],service=new ExecutionAggregationService({emit:e=>events.push(e),enabled:()=>true,certifiedEnabled:()=>true,scheduler:new HistoryScheduler(),request:async input=>{
  const url=new URL(String(input),'http://local');requests.push(url);const before=url.searchParams.get('beforeFirstExecution'),after=url.searchParams.get('afterCursor');
  // The decoded aggregate financial values come from the ordered trade reducer;
  // transport pages only select whole source candles from that single result.
  const source=liveCount===6000?all:initial;
  const selected=before?source.candles.filter(c=>Number(c.firstSequence)<Number(before.split(':').at(-1))).slice(-500):after?source.candles.filter(c=>Number(c.lastExecution.split(':').at(-1))>Number(after)).slice(-500):source.candles.slice(-500);
  return Response.json({...source,coverage:{...source.coverage,from:Number(url.searchParams.get('from')),to:Number(url.searchParams.get('to'))},detail:'candles',mode:after?'patch':'snapshot',candles:selected.map(({cells,utcDays,tradeSizes,...c})=>c)});
 }});
 const price=()=>events.filter((e):e is Extract<Event,{type:'snapshot'|'patch'}>=>e.type==='snapshot'||e.type==='patch');
 try{
  service.command({type:'subscribe',id:'p',series:{venue:'binance',market:'perpetual',interval:'1m',aggregation:spec}});await vi.advanceTimersByTimeAsync(1);
  expect(price().at(-1)!.candles).toHaveLength(500);const domain=price().at(-1)!.aggregationDomain!;
  service.command({type:'execution-presentation',id:'p',domain,window:{from:10001,to:10099}});
  for(let page=0;page<10;page++){const first=price().filter(e=>e.type==='snapshot').at(-1)!.candles[0]!.aggregationFirstExecution!;service.command({type:'candle-viewport',id:'p',from:NOW-900000,to:NOW,known:[],beforeFirstExecution:first});await vi.advanceTimersByTimeAsync(1000);}
  const historical=price().filter(e=>e.type==='snapshot').at(-1)!;expect(historical.candles).toHaveLength(5000);expect(historical.candles[0]!.aggregationOrderKey).toBe(1);
  service.command({type:'execution-presentation',id:'p',domain,window:{from:1,to:101}});
  const count=requests.length;service.command({type:'execution-presentation',id:'p',domain:'stale',window:{from:10001,to:11000}});expect(requests).toHaveLength(count);
  liveCount=6000;await vi.advanceTimersByTimeAsync(1000);const latest=price().at(-1)!;
  expect(latest.type).toBe('patch');expect(latest.candles).toHaveLength(500);expect(latest.removedIds).toHaveLength(500);const resident=new Map<string|number,typeof latest.candles[number]>();for(const event of price()){if(event.type==='snapshot')resident.clear();for(const id of event.removedIds??[])resident.delete(id);for(const c of event.candles)resident.set(c.aggregationId!,c);}expect(resident.size).toBe(5000);expect([...resident.values()].map(c=>c.aggregationOrderKey)).toEqual(expect.arrayContaining([1,101,11999]));
  expect([...resident.values()].every(c=>c.v===.2&&c.closed)).toBe(true);
  expect(service.diagnostics().bars).toBe(5000);
  expect(events.filter((e):e is Extract<Event,{type:'status'}>=>e.type==='status').at(-1)!.status.state).toBe('live');
 }finally{service.dispose();vi.useRealTimers();}
},30000);
it('releases historical demand on return-to-present without aborting another subscriber window',async()=>{
 vi.useFakeTimers();vi.setSystemTime(NOW);const frame=certifiedFixtureResponse();let signal:AbortSignal|undefined,finish:((r:Response)=>void)|undefined;
 const service=new ExecutionAggregationService({emit:()=>{},enabled:()=>true,certifiedEnabled:()=>true,scheduler:new HistoryScheduler(),request:async(input,init)=>{
  const url=new URL(String(input),'http://local');if(url.searchParams.has('beforeFirstExecution')){signal=init!.signal as AbortSignal;return new Promise<Response>(resolve=>finish=resolve);}
  return Response.json({...frame,detail:'candles',mode:url.searchParams.has('afterCursor')?'patch':'snapshot',coverage:{...frame.coverage,from:Number(url.searchParams.get('from')),to:Number(url.searchParams.get('to'))},candles:url.searchParams.has('afterCursor')?[]:frame.candles.map(({cells,utcDays,tradeSizes,...c})=>c)});
 }});
 try{
  const series={venue:'binance',market:'perpetual',interval:'1m',aggregation:spec} as const;
  for(const id of ['a','b'])service.command({type:'subscribe',id,series});await vi.advanceTimersByTimeAsync(1);
  for(const id of ['a','b'])service.command({type:'candle-viewport',id,from:NOW-900000,to:NOW,known:[],beforeFirstExecution:frame.source+':agg:3'});await vi.advanceTimersByTimeAsync(1);expect(signal).toBeDefined();
  service.command({type:'execution-presentation',id:'a',domain:frame.identity,window:null});expect(signal!.aborted).toBe(false);
  service.command({type:'execution-presentation',id:'b',domain:'stale',window:null});expect(signal!.aborted).toBe(false);
  service.command({type:'execution-presentation',id:'b',domain:frame.identity,window:null});expect(signal!.aborted).toBe(true);
  finish!(Response.json(frame));await vi.advanceTimersByTimeAsync(1);expect(service.diagnostics().bars).toBe(2);
 }finally{service.dispose();vi.useRealTimers();}
});
it('bounds removal queues during a stalled consumer and coalesces to one exact resident snapshot',()=>{
 const full=certifiedFixtureResponse('footprint',NOW,trades(1000)),events:Extract<Event,{type:'footprint-snapshot'|'footprint-patch'|'footprint-status'}>[]=[];let sequence=0;
 const owner=new ExecutionFootprints('p',()=>['a'],e=>events.push(e),()=>++sequence,()=>++sequence,()=>NOW),window=[{from:1,to:31}];
 owner.apply({...full,candles:full.candles.slice(0,300)},()=>++sequence,true);owner.status({state:'live',message:'Observed',lastUpdate:NOW});const first=events[0]!;
 for(let from=300;from<900;from+=100){owner.apply({...full,mode:'patch',candles:full.candles.slice(from,from+100)},()=>++sequence,true,undefined,window);owner.status({state:'live',message:'Observed',lastUpdate:NOW});expect(owner.diagnostics().pendingRemovals).toBeLessThanOrEqual(300);}
 expect(events).toHaveLength(1);owner.acknowledge(first.generation,first.batchId);const latest=events.at(-1)!;expect(latest.type).toBe('footprint-snapshot');if(latest.type==='footprint-status')throw Error('Expected data');expect(latest.bars).toEqual(owner.snapshot());expect(latest.bars).toHaveLength(300);
 const classified=certifiedFixtureResponse('trade-size',NOW,trades(2200)),sizes:TSizeBatch[]=[],buffer=new ExecutionSizes({venue:'binance',market:'perpetual',interval:'1m',aggregation:spec},['10','20','30','50','100','200'],spec,()=>['a'],e=>sizes.push(e),()=>++sequence,()=>++sequence);
 buffer.apply({...classified,candles:classified.candles.slice(0,512)},()=>++sequence,true);buffer.status({state:'live',message:'Observed',lastUpdate:NOW});const initial=sizes[0]!;
 for(let from=512;from<2012;from+=300){buffer.apply({...classified,mode:'patch',candles:classified.candles.slice(from,from+300)},()=>++sequence,true,undefined,window);buffer.status({state:'live',message:'Observed',lastUpdate:NOW});}
 expect(sizes).toHaveLength(1);buffer.acknowledge('a',initial.generation,initial.batchId);expect(sizes.at(-1)!.snapshot).toBe(true);expect(sizes.at(-1)!.sizeCandles).toHaveLength(512);expect(sizes.at(-1)!.removedIds).toBeUndefined();
});
