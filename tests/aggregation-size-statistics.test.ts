import {expect,it} from 'vitest';
import {Decimal} from 'decimal.js';
import {CandleAggregator,type AggregationTrade,type AggregationOptions} from '../src/aggregation/engine';
import {aggregationSizeBoundaries,validateAggregationSizes} from '../src/aggregation/size-statistics';
import {tsizeBoundaries} from '../src/trade-size/core';
const boundaries=['10','20','30','50','100','200'],source='binance:perpetual:BTCUSDT',start=Date.UTC(2026,11,6);
const time:AggregationOptions={source,spec:{version:1,kind:'time',period:1,unit:'minute'},tickSize:'0.1',rowPrice:'1',tradeSizeBoundaries:boundaries};
function trade(index:number,quantity='0.1',price='100',timeMs=start):AggregationTrade{return {id:`${source}:agg:${index+1}`,sequence:String(index+1),timeMs,price,quantity,quoteNotional:new Decimal(price).mul(quantity).toFixed(),side:index%2?'sell':'buy'};}
it('uses the incumbent exact classification and assigns equality to the higher group',()=>{
 expect(aggregationSizeBoundaries(['10.00','20','30','50','100','200'])).toEqual(tsizeBoundaries(['10.00','20','30','50','100','200']));
 for(const bad of [[],['10','10','30','50','100','200'],['.1','20','30','50','100','200'],['0.000000001','20','30','50','100','200']])expect(()=>aggregationSizeBoundaries(bad)).toThrow();
 const reducer=new CandleAggregator(time);['0.01','.1','.2','.3','.5','1','2'].forEach((q,index)=>reducer.push(trade(index,String(Number(q)))));
 const bar=reducer.snapshot()!;expect(bar.tradeSizes!.cells.map(cell=>cell.buyCount+cell.sellCount)).toEqual([1,1,1,1,1,1,1]);
 expect(bar.tradeSizes!.cells[1]).toEqual({buy:'0',sell:'10',buyCount:0,sellCount:1});validateAggregationSizes(bar.tradeSizes,boundaries,bar);
 const duplicate=reducer.push(trade(6,'2'));expect(duplicate.duplicate).toBe(true);expect(reducer.snapshot()).toEqual(bar);
 bar.tradeSizes!.cells[0]!.buy='999';expect(reducer.snapshot()!.tradeSizes!.cells[0]!.buy).toBe('1');
});
it('retains identical size assignments through every historical/live checkpoint split, threshold closure and timestamp ties',()=>{
 const options:AggregationOptions={...time,spec:{version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'}};
 const trades=Array.from({length:40},(_,i)=>trade(i,['0.01','0.1','0.2','0.5','1','2'][i%6]!,String(100+Math.floor(i/2)*6),start+Math.floor(i/6)));
 const replay=(split:number)=>{let reducer=new CandleAggregator(options);const bars=[];
  for(let i=0;i<trades.length;i++){if(i===split){const checkpoint=reducer.checkpoint();reducer=new CandleAggregator(options);reducer.restore(checkpoint);}const result=reducer.push(trades[i]!);if(result.closed)bars.push(result.closed);}
  const forming=reducer.snapshot();if(forming)bars.push(forming);return bars;
 };
 const expected=replay(-1);for(let split=0;split<=trades.length;split++)expect(replay(split)).toEqual(expected);
 expect(expected.reduce((n,bar)=>n+bar.tradeSizes!.cells.reduce((sum,cell)=>sum+cell.buyCount+cell.sellCount,0),0)).toBe(trades.length);
 expect(expected.reduce((sum,bar)=>sum.add(bar.quoteVolume),new Decimal(0)).eq(trades.reduce((sum,t)=>sum.add(t.quoteNotional),new Decimal(0)))).toBe(true);
});
it('refuses malformed profiles and retained group corruption before installing a warm checkpoint',()=>{
 const reducer=new CandleAggregator({...time,dedupCapacity:2});for(let i=0;i<5;i++)reducer.push(trade(i,'0.1'));
 const checkpoint=reducer.checkpoint();new CandleAggregator({...time,dedupCapacity:2}).restore(checkpoint);
 const bad=structuredClone(checkpoint);const cells=bad.current!.tradeSizes!.cells;cells[0]!.buy='19.8';cells[0]!.buyCount=2;cells[1]!.buy='10.2';cells[1]!.buyCount=1;
 // Totals and each group's count/range are plausible in isolation, but the
 // retained $10 buy leaves an impossible nonzero residual with zero events.
 validateAggregationSizes(bad.current!.tradeSizes,boundaries,bad.current!);
 expect(()=>new CandleAggregator({...time,dedupCapacity:2}).restore(bad)).toThrow('Checkpoint executions disagree');
 const wrongCounts=structuredClone(checkpoint);wrongCounts.current!.tradeSizes!.cells[1]!.buyCount=0;expect(()=>reducer.restore(wrongCounts)).toThrow();expect(reducer.checkpoint()).toEqual(checkpoint);
 const wrongBoundaries=structuredClone(checkpoint);wrongBoundaries.current!.tradeSizes!.boundaries[0]='9';expect(()=>reducer.restore(wrongBoundaries)).toThrow();
 expect(()=>new CandleAggregator({...time,tradeSizeBoundaries:['9',...boundaries.slice(1)]}).restore(checkpoint)).toThrow('Incompatible');
 const native=new CandleAggregator({...time,tradeSizeBoundaries:undefined});native.push(trade(0));expect(native.snapshot()).not.toHaveProperty('tradeSizes');expect(native.key).not.toBe(reducer.key);
});
