import {it,expect} from 'vitest';
import {Decimal} from 'decimal.js';
import {CandleAggregator,type AggregationTrade,type AggregationOptions} from '../src/aggregation/engine';
import {VWAP_SOURCES} from '../src/aggregation/session-vwap';
const start=Date.UTC(2026,11,6),source='binance:perpetual:BTCUSDT';
const options:AggregationOptions={source,spec:{version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'},tickSize:'0.1',rowPrice:'1',sessionVwap:{anchorFrom:start}};
function trade(index:number,price:number,timeMs=start+index*1000,quantity='1'):AggregationTrade{return {id:`${source}:agg:${index+1}`,sequence:String(index+1),timeMs,price:String(price),quantity,quoteNotional:new Decimal(price).mul(quantity).toFixed(),side:index%2?'sell':'buy'};}
it('preserves all candle-price source modes and committed session moments after a closing execution',()=>{
 const engine=new CandleAggregator(options),bars=[100,106,112,118].map((price,index)=>engine.push(trade(index,price)).closed).filter(Boolean);
 expect(engine.snapshot()).toBeNull();expect(bars).toHaveLength(2);const point=bars[1]!.sessionVwap![0]!;
 expect(point.session.moments).toEqual({hlc3:{weight:'4',mean:'110',m2:'144'},hl2:{weight:'4',mean:'109',m2:'144'},close:{weight:'4',mean:'112',m2:'144'}});
 expect(point.session.clock.hlc3).toEqual({aboveMs:2000,belowMs:0,neutralMs:0});expect(point.session.partial).toBe(false);
 const checkpoint=engine.checkpoint(),warm=new CandleAggregator(options);warm.restore(checkpoint);expect(warm.checkpoint()).toEqual(checkpoint);warm.push(trade(4,120));expect(warm.snapshot()!.sessionVwap![0]!.session.moments.hlc3.weight).toBe('5');
});
it('clips a developing event candle at real midnight and tests naked levels only against subsequent day parts',()=>{
 const midnight=start+86400000,engine=new CandleAggregator({...options,spec:{...options.spec as any,continuation:'10000'}});
 engine.push(trade(0,100,midnight-1000));engine.push(trade(1,101,midnight+1000));const bar=engine.snapshot()!;
 expect(bar.sessionVwap).toHaveLength(2);expect(bar.sessionVwap!.map(point=>[point.session.day,point.session.moments.hlc3.weight,point.supportFromMs,point.supportToMs])).toEqual([[start,'1',midnight-1000,midnight],[midnight,'1',midnight,midnight+1000]]);
 expect(engine.sessionVwapSnapshot(midnight+1000)!.naked.map(level=>[level.day,level.availableAtMs,level.value])).toEqual(VWAP_SOURCES.map(()=>[start,midnight,'100']));
 engine.push(trade(2,99,midnight+2000));expect(engine.sessionVwapSnapshot(midnight+2000)!.naked).toEqual([]);expect(engine.snapshot()!.sessionVwap![1]!.session.moments.close).toMatchObject({weight:'2',mean:'99'});
});
it('replaces provisional OHLCV and elapsed support instead of cumulatively adding each update',()=>{
 const engine=new CandleAggregator({...options,spec:{version:1,kind:'time',period:1,unit:'minute'}});engine.push(trade(0,100,start+1000));const first=engine.snapshot(start+10000)!;expect(first.sessionVwap![0]!.session.moments.hlc3.weight).toBe('1');expect(first.sessionVwap![0]!.supportToMs).toBe(start+10000);
 engine.push(trade(1,106,start+2000));const second=engine.snapshot(start+20000)!;expect(second.sessionVwap![0]!.session.moments.hlc3).toMatchObject({weight:'2',mean:'104'});expect(second.sessionVwap![0]!.session.clock.hlc3).toMatchObject({aboveMs:20000,neutralMs:0});
 expect(engine.snapshot(start+20000)).toEqual(second);expect(engine.snapshot()!.sessionVwap![0]!.supportToMs).toBe(start+2000);
 engine.push(trade(2,110,start+60000));const next=engine.snapshot()!;expect(next.sessionVwap![0]!.session.moments.hlc3.weight).toBe('3');expect(next.sessionVwap![0]!.session.clock.hlc3.aboveMs).toBe(60000);
});
it('replays every warm checkpoint split identically across timestamp ties and UTC rollover',()=>{
 const trades=Array.from({length:32},(_,index)=>trade(index,100+Math.floor((index+1)/2)*6,start+86400000-5+Math.floor(index/4),index%3?'0.1':'0.2'));
 const replay=(split:number)=>{let engine=new CandleAggregator(options);const bars=[];for(let i=0;i<trades.length;i++){if(i===split){const checkpoint=engine.checkpoint();engine=new CandleAggregator(options);engine.restore(JSON.parse(JSON.stringify(checkpoint)));}const result=engine.push(trades[i]!);if(result.closed)bars.push(result.closed);}return {bars,checkpoint:engine.checkpoint(),profile:engine.sessionVwapSnapshot(trades.at(-1)!.timeMs)};};
 const full=replay(-1);for(let split=0;split<=trades.length;split++)expect(replay(split)).toEqual(full);
});
it('uses coverage anchors for completeness and refuses malformed or differently anchored warm state',()=>{
 const engine=new CandleAggregator({...options,sessionVwap:{anchorFrom:start+1000}});engine.push(trade(0,100,start+1000));expect(engine.snapshot()!.sessionVwap![0]!.session.partial).toBe(true);const before=engine.checkpoint();
 for(const edit of [(state:any)=>state.sessionVwap.anchorFrom--,(state:any)=>state.sessionVwap.session.moments.hlc3.mean='999',(state:any)=>state.sessionVwap.active.part.volume='2',(state:any)=>state.current.sessionVwap[0].supportToMs=start+86400001]){const state=structuredClone(before);edit(state);expect(()=>engine.restore(state)).toThrow();expect(engine.checkpoint()).toEqual(before);}
 expect(()=>new CandleAggregator(options).restore(before)).toThrow('Incompatible');const complete=new CandleAggregator(options);complete.push(trade(0,100,start+3600000));expect(complete.snapshot()!.sessionVwap![0]!.session.partial).toBe(false);
});
it('can finalize a complete prior session at an observed horizon with no midnight execution',()=>{
 const engine=new CandleAggregator(options);engine.push(trade(0,100,start+1000));engine.push(trade(1,106,start+2000));expect(engine.snapshot()).toBeNull();expect(engine.sessionVwapSnapshot(start+86400000-1)!.naked).toHaveLength(0);const atMidnight=engine.sessionVwapSnapshot(start+86400000)!;expect(atMidnight.naked).toHaveLength(3);expect(atMidnight.naked.every(level=>level.availableAtMs===start+86400000)).toBe(true);
 const warm=new CandleAggregator(options);warm.restore(engine.checkpoint());expect(warm.sessionVwapSnapshot(start+86400000)).toEqual(atMidnight);
});
