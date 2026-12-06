import {Decimal} from 'decimal.js';
import {expect,it} from 'vitest';
import {ExecutionFootprints,executionFootprint,executionVersionOlder} from '../src/feed/execution-footprints';
import {decodeExecutionAggregation} from '../src/aggregation/wire-validation';
import type {AggregationTrade} from '../src/aggregation/engine';
import type {Event} from '../src/feed/protocol';
import {EXECUTION_FIXTURE_NOW as NOW,executionFixtureResponse,executionFixtureTrades} from './fixtures/execution-aggregation';
type Batch=Extract<Event,{type:'footprint-snapshot'|'footprint-patch'|'footprint-status'}>;
const response=(options:Partial<Parameters<typeof executionFixtureResponse>[0]>={})=>executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'footprint',...options});
function fixture(){const events:Batch[]=[],ids=['a','b'];let generation=0,batch=0,revision=0;const buffer=new ExecutionFootprints('profile',()=>ids,e=>events.push(e),()=>++generation,()=>++batch);return {buffer,events,ids,apply:(r=response())=>buffer.apply(r,()=>++revision,true),status:()=>buffer.status({state:'live',lastUpdate:NOW,message:'Execution candles'}),ack:(event=events.at(-1)!)=>buffer.acknowledge(event.generation,event.batchId)};}

it('projects exact observed quantities, notionals and extrema while preserving distinct identities and actual timestamps',()=>{
 const r=response();decodeExecutionAggregation(r,{source:r.source,spec:r.aggregation,detail:'footprint',rowPrice:r.geometry.rowPrice,from:r.coverage.from,to:r.coverage.to});
 const bars=r.candles.map((bar,i)=>executionFootprint(bar,r,i+1));expect(bars.map(b=>b.aggregationOrdinal)).toEqual([0,1]);expect(bars[0]!.time).toBe(bars[1]!.time);expect(bars[0]!.aggregationId).not.toBe(bars[1]!.aggregationId);
 expect(bars[0]).toMatchObject({time:(NOW-1000)/1000,aggregationOpenMs:NOW-1000,aggregationCloseMs:NOW-1000,delta:0,minDelta:0,maxDelta:.1,quoteDelta:-.6,minQuoteDelta:-.6,maxQuoteDelta:10,aggregateRecordCount:2});
 expect(bars[0]!.cells).toEqual([{price:100,bidVol:0,askVol:.1,bidNotional:0,askNotional:10},{price:106,bidVol:.1,askVol:0,bidNotional:10.6,askNotional:0}]);
 expect(()=>executionFootprint({...r.candles[0]!,cells:undefined},r,1)).toThrow('source/detail');
});
it('orders overlapping data by source execution cursor and preserves confirmed closure at equal cursors',()=>{
 const id=(cursor:number)=>`binance:perpetual:BTCUSDT:agg:${cursor}`;
 expect(executionVersionOlder({lastExecution:id(2),closed:true},id(4),false)).toBe(true);
 expect(executionVersionOlder({lastExecution:id(4),closed:false},id(4),true)).toBe(true);
 expect(executionVersionOlder({lastExecution:id(4),closed:true},id(4),false)).toBe(false);
 const f=fixture();f.apply();const before=f.buffer.snapshot(),old=response({trades:executionFixtureTrades().slice(0,1)});old.mode='patch';f.apply(old);expect(f.buffer.snapshot()).toEqual(before);
});

it('coalesces slow-consumer updates under one acknowledged batch and ignores stale acknowledgements',()=>{
 const f=fixture();f.buffer.subscribe({state:'loading',lastUpdate:0,message:'Loading'});const first=f.events[0]!;f.apply();f.status();expect(f.events).toHaveLength(1);
 f.buffer.acknowledge(first.generation+1,first.batchId);expect(f.events).toHaveLength(1);f.ack(first);const snapshot=f.events.at(-1)!;expect(snapshot.type).toBe('footprint-snapshot');if(snapshot.type==='footprint-status')throw Error('Expected data');expect(snapshot.bars).toHaveLength(2);expect(snapshot.ids).toEqual(['a','b']);expect(snapshot.aggregationDomain).toBeTruthy();
 f.apply();f.status();f.ack(first);expect(f.events).toHaveLength(2);f.ack(snapshot);expect(f.events).toHaveLength(2);
 const trades=executionFixtureTrades();trades.push({...trades[0]!,id:'binance:perpetual:BTCUSDT:agg:5',sequence:'5',price:'112',quoteNotional:'11.2'});f.apply(response({trades}));f.status();const patch=f.events.at(-1)!;expect(patch.type).toBe('footprint-snapshot');
 // A snapshot response retains historical context; a subsequent wire patch
 // updates the existing developing candle without duplicating its quantities.
 f.ack(patch);trades.push({...trades[1]!,id:'binance:perpetual:BTCUSDT:agg:6',sequence:'6',price:'112',quoteNotional:'11.2'});const current=response({trades});current.mode='patch';current.candles=current.candles.slice(-1);f.apply(current);f.status();expect(f.events.at(-1)!.type).toBe('footprint-patch');expect(f.buffer.snapshot()).toHaveLength(3);expect(f.buffer.snapshot().at(-1)!.cells.reduce((n,c)=>n+c.bidVol+c.askVol,0)).toBe(.2);
});

it('rejects conflicting cached ordinals atomically and starts a new delivery generation on an epoch reset',()=>{
 const f=fixture();f.apply();f.status();const before=f.buffer.snapshot(),old=f.events.at(-1)!;const conflict=response();conflict.mode='patch';conflict.candles[0]!.id=conflict.candles[1]!.id;
 expect(()=>f.apply(conflict)).toThrow('conflict');expect(f.buffer.snapshot()).toEqual(before);
 f.apply(response({epoch:'b'.repeat(64)}));f.status();const next=f.events.at(-1)!;expect(next.generation).toBeGreaterThan(old.generation);expect(next.type).toBe('footprint-snapshot');expect(f.buffer.snapshot()).toHaveLength(2);f.ack(old);expect(f.buffer.diagnostics().inFlight).toBe(true);f.ack(next);expect(f.buffer.diagnostics().inFlight).toBe(false);
});

it('bounds profile bars and reports retained ordinals without collapsing a timestamp tie',()=>{
 const input=Array.from({length:602},(_,i)=>{const price=100+Math.floor((i+1)/2)*6;return {...executionFixtureTrades()[0]!,id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),price:String(price),quoteNotional:new Decimal(price).mul('.1').toFixed(),side:i%2?'sell' as const:'buy' as const};});
 const f=fixture();f.apply(response({trades:input}));f.status();expect(f.buffer.size).toBe(300);expect(f.buffer.diagnostics().trimmedBars).toBe(1);expect(new Set(f.buffer.snapshot().map(b=>b.aggregationId)).size).toBe(300);
 const event=f.events.at(-1)!;if(event.type==='footprint-status')throw Error('Expected profiles');expect(event.retentionOrdinal).toBe(1);expect(event.status.history?.capacityLimited).toBe(true);expect(new Set(event.bars.map(b=>b.time)).size).toBe(1);
});

it('bounds cells across separately valid historical windows and keeps each retained profile whole',()=>{
 const trades:AggregationTrade[]=Array.from({length:20000},(_,i)=>{const price=new Decimal(100).add(new Decimal(i%200).div(10));return {id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs:NOW-100000+Math.floor(i/200)*1000,price:price.toFixed(),quantity:'0.1',quoteNotional:price.mul('.1').toFixed(),side:i%2?'sell':'buy'};});
 const f=fixture(),spec={version:1,kind:'time',period:1,unit:'second'} as const;
 for(const [from,to,input] of [[NOW-100000,NOW-50000,trades.slice(0,10000)],[NOW-50000,NOW,trades.slice(10000)]] as const){
  const r=response({spec,from,to,trades:[...input]});decodeExecutionAggregation(r,{source:r.source,spec,detail:'footprint',rowPrice:'.1',from,to});f.apply(r);
 }
 f.status();expect(f.buffer.cellCount).toBe(18000);expect(f.buffer.size).toBe(90);expect(f.buffer.snapshot().every(bar=>bar.cells.length===200&&bar.aggregateRecordCount===200)).toBe(true);expect(f.buffer.diagnostics().pending).toBe(0);
},15000);

it('retains lightweight summaries beyond dense profiles and revokes observed previews on status-only disconnection',()=>{
 const events:Batch[]=[];let generation=0,batch=0,revision=0;
 const buffer=new ExecutionFootprints('p',()=>['a'],e=>events.push(e),()=>++generation,()=>++batch,()=>NOW);
 const input=Array.from({length:605},(_,i)=>{const price=100+Math.floor((i+1)/2)*6;return {...executionFixtureTrades()[0]!,id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),price:String(price),quoteNotional:new Decimal(price).mul('.1').toFixed()};});
 buffer.apply(response({trades:input}),()=>++revision,true);buffer.status({state:'live',lastUpdate:NOW,message:'Live'});
 const event=events.at(-1)!;expect(event.analysisSummaries).toHaveLength(303);expect(buffer.size).toBe(300);
 expect(event.analysisSummaries!.at(-1)).toMatchObject({previewEligible:true,ended:false,coverageEvidence:{provenance:'execution-aggregation',gapCount:0}});
 const conflict=response({trades:input});conflict.candles=conflict.candles.slice(0,1);conflict.candles[0]!.id='conflicting-old-summary';expect(()=>buffer.apply(conflict,()=>++revision,true)).toThrow('identity/ordinal conflict');expect(buffer.diagnostics().summaries).toBe(303);
 buffer.acknowledge(event.generation,event.batchId);buffer.status({state:'stale',lastUpdate:NOW,message:'Offline'});
 expect(events.at(-1)!.analysisSummaries!.at(-1)!.previewEligible).toBe(false);
 expect(events.at(-1)!.analysisSummaries!.filter(s=>s.ended)).toHaveLength(302);
});
