import {expect,it} from 'vitest';
import {decodeExecutionAggregation} from '../src/aggregation/wire-validation';
import {readBoundedHistoryJson,readHistoryJson} from '../src/feed/history-json';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec,executionFixtureResponse,executionFixtureTrades} from './fixtures/execution-aggregation';
const expected={source:'binance:perpetual:BTCUSDT',spec,detail:'footprint' as const,rowPrice:'0.1',from:NOW-900000,to:NOW+5000};
const response=()=>executionFixtureResponse({...expected,detail:'footprint'});
it('checks exact execution volume, delta, notional and profile totals, including finer actual prices',()=>{
 const trades=executionFixtureTrades().slice(0,2).map((t,i)=>({...t,price:i?'106.02':'100.01',quantity:'0.00000001',quoteNotional:i?'0.0000010602':'0.0000010001'}));
 const data=decodeExecutionAggregation(executionFixtureResponse({...expected,trades}),expected);expect(data.candles[0]).toMatchObject({open:'100.01',close:'106.02',volume:'2e-8',delta:'0',quoteVolume:'0.0000020603'});expect(data.candles[0]!.cells!.map(c=>c.price)).toEqual(['100','106']);
});
it('binds observed-prefix counters, consecutive CVD endpoints and actual UTC execution extrema',()=>{
 const data=response();expect(data.sourceTotals).toEqual({volume:'0.4',quoteVolume:'42.4',delta:'0',quoteDelta:'-1.2',trades:4});expect(data.candles[0]).toMatchObject({cumulativeDelta:'0',cumulativeQuoteDelta:'-0.6'});
 expect(data.candles[0]!.utcDays![0]).toMatchObject({high:'106',low:'100',firstTimeMs:NOW-1000,lastTimeMs:NOW-1000,highExecution:expect.stringMatching(/:2$/),lowExecution:expect.stringMatching(/:1$/)});
 const edits:Array<(v:any)=>void>=[v=>v.sourceTotals.trades++,v=>v.sourceTotals.delta='0.1',v=>delete v.candles[0].cumulativeDelta,v=>v.candles[0].cumulativeDelta='0.1',v=>v.candles[1].cumulativeQuoteDelta='-0.6',v=>delete v.candles[0].utcDays,v=>v.candles[0].utcDays[0].day++,v=>v.candles[0].utcDays[0].highTimeMs=NOW+1000,v=>v.candles[0].utcDays[0].high='105',v=>v.candles[0].utcDays[0].trades++,v=>v.candles[0].utcDays[0].lastExecution='binance:perpetual:BTCUSDT:agg:4',v=>v.candles[0].utcDays[0].extra=true];
 for(const edit of edits){const value=response();edit(value);expect(()=>decodeExecutionAggregation(value,expected)).toThrow();}
});
it('keeps day profiles out of candle-only responses while preserving the explicit CVD source anchor',()=>{
 const price=executionFixtureResponse({...expected,detail:'candles'});expect(price.candles[0]!.utcDays).toBeUndefined();expect(price.sourceTotals.trades).toBe(4);expect(decodeExecutionAggregation(price,{...expected,detail:'candles'}).anchorFrom).toBe(expected.from);
 price.candles[0]!.utcDays=response().candles[0]!.utcDays;expect(()=>decodeExecutionAggregation(price,{...expected,detail:'candles'})).toThrow('Unexpected footprint');
});
it('validates thin classified candles against the requested groups and exact signed totals',()=>{
 const tradeSizeBoundaries=['10','20','30','50','100','200'],want={...expected,detail:'trade-size' as const,tradeSizeBoundaries},make=()=>executionFixtureResponse({...want});
 const data=decodeExecutionAggregation(make(),want);expect(data.candles[0]!.cells).toBeUndefined();expect(data.candles[0]!.utcDays).toBeUndefined();expect(data.candles[0]!.tradeSizes!.cells[1]).toEqual({buy:'10',sell:'10.6',buyCount:1,sellCount:1});
 for(const edit of [(v:any)=>delete v.candles[0].tradeSizes,(v:any)=>v.candles[0].tradeSizes.version=2,(v:any)=>v.candles[0].tradeSizes.cells[1].buyCount=0,(v:any)=>v.candles[0].tradeSizes.cells[1].buy='10.1',(v:any)=>v.candles[0].tradeSizes.boundaries[0]='11',(v:any)=>v.candles[0].tradeSizes.cells.push({buy:'0',sell:'0',buyCount:0,sellCount:0})]){const value=make();edit(value);expect(()=>decodeExecutionAggregation(value,want)).toThrow();}
 const wrongKind=make();wrongKind.detail='candles';expect(()=>decodeExecutionAggregation(wrongKind,{...expected,detail:'candles'})).toThrow('Unexpected aggregation size');expect(()=>decodeExecutionAggregation(make(),{...want,tradeSizeBoundaries:undefined})).toThrow('classification');
});
it('binds UTC-clipped VWAP prefixes to actual candle parts, source settings and observed support',()=>{
 const want={...expected,detail:'session-vwap' as const},make=()=>executionFixtureResponse(want),decoded=decodeExecutionAggregation(make(),want);
 expect(decoded.sessionVwap!.session!.moments.hlc3.weight).toBe('0.4');expect(decoded.candles[0]!.cells).toBeUndefined();expect(decoded.candles[0]!.sessionVwap).toHaveLength(1);
 for(const edit of [(v:any)=>v.sessionVwap.asOfMs++,(v:any)=>v.sessionVwap.anchorFrom++,(v:any)=>v.candles[0].sessionVwap[0].segment.part.volume='0.3',(v:any)=>v.candles[0].sessionVwap[0].session.moments.hlc3.mean='100',(v:any)=>v.candles[1].sessionVwap[0].session.moments.hlc3.weight='0.2',(v:any)=>v.candles[0].sessionVwap[0].supportToMs=expected.to+1,(v:any)=>v.sessionVwap.session.moments.hlc3.m2='999999']){const value=make();edit(value);expect(()=>decodeExecutionAggregation(value,want)).toThrow();}
});
it('refuses scope, version, grouping, identity, cursor and timestamp contradictions',()=>{
 const edits:Array<(v:any)=>void>=[v=>v.version=1,v=>v.source='other',v=>v.epoch='wrong',v=>v.mode='live',v=>v.geometry.rowPrice='1',v=>v.identity='other',v=>v.progress.cursor=0,v=>v.coverage.sourceThrough=v.coverage.observedThrough,v=>v.coverage.complete=true,v=>v.candles[0].id='other',v=>v.candles[0].bucketEndMs=NOW,v=>v.candles[0].closeTimeMs=NOW+5000,v=>v.candles[1].ordinal=0];
 for(const edit of edits){const v=response();edit(v);expect(()=>decodeExecutionAggregation(v,expected)).toThrow();}
});
it('refuses financially inconsistent cells and never accepts canonical price strings as rounded quantities',()=>{
 const edits:Array<(v:any)=>void>=[v=>v.candles[0].volume='0.3',v=>v.candles[0].delta='0.1',v=>v.candles[0].quoteVolume='21',v=>v.candles[0].quoteDelta='0',v=>v.candles[0].high='99',v=>v.candles[0].cells.reverse(),v=>v.candles[0].cells[0].buy='0',v=>v.candles[0].cells[0].price='100.1',v=>v.candles[0].volume='0.200',v=>v.candles[0].volume='1e-1000'];
 for(const edit of edits){const v=response();edit(v);expect(()=>decodeExecutionAggregation(v,expected)).toThrow();}
});
it('bounds response records/cells and requires continuation context for patches',()=>{
 const count=response();count.candles=Array.from({length:502},()=>count.candles[0]!);expect(()=>decodeExecutionAggregation(count,expected)).toThrow('capacity');
 const cells=response();cells.candles[0]!.cells=Array.from({length:18001},()=>cells.candles[0]!.cells![0]!);expect(()=>decodeExecutionAggregation(cells,expected)).toThrow('capacity');
 const patch=response();patch.mode='patch';expect(()=>decodeExecutionAggregation(patch,expected)).toThrow('continuation');
 const after={epoch:patch.epoch,anchorFrom:patch.anchorFrom,cursor:0,ordinal:-1};expect(decodeExecutionAggregation(patch,{...expected,after}).mode).toBe('patch');
});
it('distinguishes time closure from event thresholds and rejects footprint cells on candle-only responses',()=>{
 const timeSpec={version:1,kind:'time',period:1,unit:'second'} as const,time=executionFixtureResponse({...expected,spec:timeSpec,detail:'candles'});expect(decodeExecutionAggregation(time,{...expected,spec:timeSpec,detail:'candles'}).candles[0]!.closed).toBe(false);
 time.candles[0]!.closed=true;expect(()=>decodeExecutionAggregation(time,{...expected,spec:timeSpec,detail:'candles'})).toThrow('bucket');
 const price=executionFixtureResponse(expected);price.detail='candles';expect(()=>decodeExecutionAggregation(price,{...expected,detail:'candles'})).toThrow('Unexpected footprint');
});
it('opts into bounded 8 MiB derived JSON without widening incumbent readers or leaking cancelled bodies',async()=>{
 const signal=new AbortController().signal,text=JSON.stringify('x'.repeat(5*1024**2));const read=await readBoundedHistoryJson(new Response(text),signal,8*1024**2,v=>v as string);expect(read.payload.length).toBe(5*1024**2);
 await expect(readHistoryJson(new Response('{}'),signal,8*1024**2,v=>v)).rejects.toMatchObject({reason:'invalid'});
 let cancelled=false;const stream=new ReadableStream({cancel(){cancelled=true;}});await expect(readBoundedHistoryJson(new Response(stream,{headers:{'Content-Length':String(9*1024**2)}}),signal,8*1024**2,v=>v)).rejects.toMatchObject({reason:'invalid'});expect(cancelled).toBe(true);
});

it('binds ordinal history replies to a strict exclusive boundary and snapshot mode',()=>{
 expect(decodeExecutionAggregation(response(),{...expected,beforeOrdinal:2}).candles).toHaveLength(2);
 expect(()=>decodeExecutionAggregation(response(),{...expected,beforeOrdinal:1})).toThrow(/ordinal page/);
 expect(()=>decodeExecutionAggregation(response(),{...expected,beforeOrdinal:-1})).toThrow();
 const patch={...response(),mode:'patch' as const};expect(()=>decodeExecutionAggregation(patch,{...expected,beforeOrdinal:2})).toThrow(/ordinal page/);
});

it('binds execution history replies to exclusive source keys and semantic domain',()=>{
 const data=response(),want={...expected,beforeFirstExecution:expected.source+':agg:5',historyDomain:data.identity};
 expect(decodeExecutionAggregation(data,want).candles).toHaveLength(2);
 expect(()=>decodeExecutionAggregation(data,{...want,beforeFirstExecution:expected.source+':agg:3'})).toThrow(/execution page/);
 for(const boundary of ['other:agg:5',expected.source+':agg:1e2',expected.source+':agg:9007199254740992'])expect(()=>decodeExecutionAggregation(data,{...want,beforeFirstExecution:boundary})).toThrow();
 for(const fields of [{historyDomain:'stale'},{historyDomain:undefined},{beforeOrdinal:2},{after:{epoch:data.epoch,anchorFrom:data.anchorFrom,cursor:0,ordinal:-1}}])expect(()=>decodeExecutionAggregation(data,{...want,...fields})).toThrow();
 expect(()=>decodeExecutionAggregation({...data,mode:'patch'},want)).toThrow();
});
it('checks field bounds on reused decimals and keeps geometry outside canonical amount parsing',()=>{
 const negative=response(),bar=negative.candles[0]!;
 expect(bar.quoteDelta.startsWith('-')).toBe(true);
 bar.cells![0]!.buy=bar.quoteDelta;
 expect(()=>decodeExecutionAggregation(negative,expected)).toThrow('Invalid aggregation response decimal');
 const spelling=response();
 spelling.geometry.rowPrice='0.10';
 expect(()=>decodeExecutionAggregation(spelling,expected)).not.toThrow();
 spelling.candles[0]!.cells![0]!.buy='0.10';
 expect(()=>decodeExecutionAggregation(spelling,expected)).toThrow('Invalid aggregation response decimal');
});
