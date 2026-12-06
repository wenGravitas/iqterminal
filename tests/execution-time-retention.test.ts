import {expect,it} from 'vitest';
import {retainOrderedWindows,retainExecutionWindows} from '../src/aggregation/execution-retention';
import {ExecutionFootprints} from '../src/feed/execution-footprints';
import {ExecutionSizes} from '../src/feed/execution-sizes';
import {TSizeModel} from '../src/trade-size/model';
import type {TSizeBatch} from '../src/trade-size/protocol';
import type {Event} from '../src/feed/protocol';
import {executionFixtureResponse,executionFixtureTrades,EXECUTION_FIXTURE_NOW as now} from './fixtures/execution-aggregation';
const spec={version:1,kind:'time',period:2,unit:'second'} as const,start=now-2000000;
const trades=Array.from({length:800},(_,i)=>({...executionFixtureTrades()[0]!,id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs:start+i*2000,price:i%2?'106':'100',quoteNotional:i%2?'10.6':'10'}));
const window={from:start,to:start+20000,focus:start+10000};
it('retains UTC millisecond windows without relaxing execution-key validation',()=>{
 const rows=trades.map(t=>t.timeMs),selected=retainOrderedWindows(rows,n=>n,[window],300);expect(selected.rows).toEqual(expect.arrayContaining([start,start+20000,rows.at(-1)]));expect(selected.rows.length).toBe(300);
 expect(()=>retainExecutionWindows(rows,n=>n,[window],300)).toThrow('retention');
});
it('keeps historical custom-time profiles through live pressure within all existing budgets',()=>{
 const frame=executionFixtureResponse({from:start,to:now+5000,now,spec,trades,detail:'footprint'}),events:Extract<Event,{type:'footprint-snapshot'|'footprint-patch'|'footprint-status'}>[]=[];let n=0;
 const owner=new ExecutionFootprints('time',()=>['a'],e=>events.push(e),()=>++n,()=>++n,()=>now),revision=()=>++n;
 const update=(from:number,to:number,live:boolean)=>{owner.apply({...frame,candles:frame.candles.slice(from,to)},revision,live,undefined,[window]);owner.status({state:'live',message:'Observed',lastUpdate:now});const event=events.at(-1)!;owner.acknowledge(event.generation,event.batchId);};
 update(300,600,true);update(0,300,false);update(600,800,true);
 expect(owner.size).toBe(300);expect(owner.snapshot().map(b=>b.time*1000)).toEqual(expect.arrayContaining([start,start+10000,start+1598000]));expect(owner.cellCount).toBeLessThanOrEqual(18000);
 for(const bar of owner.snapshot()){const original=frame.candles.find(c=>c.id===bar.aggregationId)!;expect(bar.delta).toBe(Number(original.delta));expect(bar.aggregationCumulativeDelta).toBe(Number(original.cumulativeDelta));expect(bar.aggregateRecordCount).toBe(original.trades);}
});
it('keeps historical custom-time size bars with exact consumer removal deltas',()=>{
 const boundaries=['10','20','30','50','100','200'],frame=executionFixtureResponse({from:start,to:now+5000,now,spec,trades,detail:'trade-size',tradeSizeBoundaries:boundaries}),events:TSizeBatch[]=[];let n=0;
 const owner=new ExecutionSizes({venue:'binance',market:'perpetual',interval:'1m',aggregation:spec},boundaries,spec,()=>['a'],e=>events.push(e),()=>++n,()=>++n),model=new TSizeModel();model.setAggregation(spec);
 const update=(from:number,to:number,live:boolean)=>{owner.apply({...frame,mode:'patch',candles:frame.candles.slice(from,to)},()=>++n,live,undefined,[window]);owner.status({state:'live',message:'Observed',lastUpdate:now});const event=events.at(-1)!;model.apply(event);owner.acknowledge('a',event.generation,event.batchId);return event;};
 update(300,600,true);update(0,300,false);const latest=update(600,800,true);expect(model.observations).toBe(512);expect(latest.removedIds!.length).toBeGreaterThan(0);expect(model.barAt(start).cells).toEqual(frame.candles[0]!.tradeSizes!.cells);expect(model.barAt(start+1598000).cells).toEqual(frame.candles.at(-1)!.tradeSizes!.cells);
});

it('retains a paged custom-time price viewport across live overflow and releases its historical owner at latest',async()=>{
 const {vi}=await import('vitest'),{ExecutionAggregationService}=await import('../src/feed/execution-aggregation-service'),{HistoryScheduler}=await import('../src/feed/history-scheduler'),{executionFixtureForUrl}=await import('./fixtures/execution-aggregation');
 vi.useFakeTimers();vi.setSystemTime(now);let source=Array.from({length:6000},(_,i)=>({...trades[0]!,id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs:now-12000000+i*2000}));const events:Event[]=[],requests:URL[]=[];
 const service=new ExecutionAggregationService({enabled:()=>true,emit:e=>events.push(e),scheduler:new HistoryScheduler(),request:async input=>{const url=new URL(String(input),'http://local');requests.push(url);const frame=executionFixtureForUrl(input,{trades:source,now:Date.now()});frame.candles=frame.candles.slice(-500);return Response.json(frame);}}),prices=()=>events.filter((e):e is Extract<Event,{type:'snapshot'|'patch'}>=>e.type==='snapshot'||e.type==='patch');
 try{service.command({type:'subscribe',id:'p',series:{venue:'binance',market:'perpetual',interval:'1m',aggregation:spec}});await vi.advanceTimersByTimeAsync(1);const domain=prices().at(-1)!.aggregationDomain;
  for(let page=0;page<10;page++){const from=now-800000-(page+1)*1000000;service.command({type:'candle-viewport',id:'p',from,to:from+1000000,known:[]});await vi.advanceTimersByTimeAsync(1000);}
  expect(service.diagnostics().bars).toBe(5000);const historical=prices().filter(e=>e.type==='snapshot').at(-1)!,oldest=historical.candles[0]!.t;expect(oldest).toBe(now-10800000);expect(historical.aggregationDomain).toBe(domain);
  source=[...source,...[0,1].map((i)=>({...trades[0]!,id:`binance:perpetual:BTCUSDT:agg:${6001+i}`,sequence:String(6001+i),timeMs:now+100+i*2000}))];await vi.advanceTimersByTimeAsync(1000);
  const resident=new Map<number,typeof historical.candles[number]>();let read=0;const merge=()=>{for(const e of prices().slice(read)){if(e.type==='snapshot')resident.clear();for(const id of e.removedIds??[])resident.delete(Number(id));for(const c of e.candles)resident.set(c.t,c);}read=prices().length;};merge();expect(resident.size).toBe(5000);expect(resident.has(oldest)).toBe(true);expect(resident.has(now+2000)).toBe(true);
  service.command({type:'candle-viewport',id:'p',from:now-100000,to:Date.now()+5000,known:[]});const count=requests.filter(r=>Number(r.searchParams.get('from'))<now-800000).length;
  source=[...source,...[0,1].map(i=>({...trades[0]!,id:`binance:perpetual:BTCUSDT:agg:${6003+i}`,sequence:String(6003+i),timeMs:now+4100+i*2000}))];await vi.advanceTimersByTimeAsync(2000);merge();expect(resident.size).toBe(5000);expect(resident.has(oldest)).toBe(false);expect(requests.filter(r=>Number(r.searchParams.get('from'))<now-800000)).toHaveLength(count);expect(prices().every(e=>e.aggregationDomain===domain)).toBe(true);
 }finally{service.dispose();vi.useRealTimers();}
},30000);
