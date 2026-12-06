import {it,expect} from 'vitest';
import {CandleAggregator,type AggregationOptions,type AggregationTrade,type AggregatedCandle} from '../src/aggregation/engine';
const options:AggregationOptions={source:'binance:perpetual:BTCUSDT',spec:{version:1,kind:'trend-reversal',distanceUnit:'price',continuation:'6',reversal:'4'},tickSize:'0.1',rowPrice:'1',tradeSizeBoundaries:['10','20','30','50','100','200']};
const trades:AggregationTrade[]=['100','106','106','102','102','110','110','106','106','112','112','111'].map((price,i)=>({id:`source:agg:${i+1}`,sequence:String(i+1),timeMs:1000+Math.floor(i/4),price,quantity:'0.1',quoteNotional:String(Number(price)/10),side:i%2?'sell':'buy'}));
const financial=(bar:AggregatedCandle)=>{const {ordinal,cumulativeDelta,cumulativeQuoteDelta,...exact}=bar;return exact;};
it('replays certified boundaries with inherited direction and exactly matching financial candle statistics',()=>{
 const full=new CandleAggregator(options),closed:AggregatedCandle[]=[],starts:Array<{index:number;direction:1|-1}>=[];
 for(const [index,t] of trades.entries()){const cp=full.checkpoint();if(cp.current===null&&cp.direction!==0)starts.push({index,direction:cp.direction as 1|-1});const value=full.push(t).closed;if(value)closed.push(value);}
 const all=[...closed,...(full.snapshot()?[full.snapshot()!]:[])];expect(starts.length).toBeGreaterThan(2);
 for(const start of starts){
  const first=trades[start.index]!,configured={...options,certifiedStart:{firstExecution:first.id,open:first.price,direction:start.direction}};let seeded=new CandleAggregator(configured),rows:AggregatedCandle[]=[];
  seeded.restore(JSON.parse(JSON.stringify(seeded.checkpoint())));
  for(const t of trades.slice(start.index)){const value=seeded.push(t).closed;if(value)rows.push(value);const checkpoint=JSON.parse(JSON.stringify(seeded.checkpoint()));seeded=new CandleAggregator(configured);seeded.restore(checkpoint);}
  if(seeded.snapshot())rows.push(seeded.snapshot()!);
  expect(rows.map(financial)).toEqual(all.filter(b=>Number(b.firstExecution.split(':').at(-1))>=Number(first.sequence)).map(financial));
  expect(seeded.checkpoint().sourceTotals.trades).toBe(trades.length-start.index);
 }
});
it('binds seeded checkpoint identity and refuses a different first trade atomically',()=>{
 const configured={...options,certifiedStart:{firstExecution:trades[2]!.id,open:'106',direction:1 as const}},seeded=new CandleAggregator(configured),empty=seeded.checkpoint();
 expect(()=>new CandleAggregator(options).restore(empty)).toThrow();expect(()=>seeded.restore(new CandleAggregator(options).checkpoint())).toThrow();
 for(const wrong of [trades[1]!,{...trades[2]!,price:'105'}]){expect(()=>seeded.push(wrong)).toThrow('certified boundary');expect(seeded.checkpoint()).toEqual(empty);}
 seeded.push(trades[2]!);const invalid=seeded.checkpoint();invalid.direction=0;expect(()=>seeded.restore(invalid)).toThrow();expect(seeded.push(trades[3]!).closed?.close).toBe('102');
 const zero=new CandleAggregator(options);zero.push(trades[2]!);expect(zero.push(trades[3]!).closed).toBeNull();
});
it('rejects certified seeds on time aggregation and malformed seed parameters',()=>{
 const seed={firstExecution:'trade',open:'100',direction:1 as const};expect(()=>new CandleAggregator({...options,spec:{version:1,kind:'time',period:1,unit:'minute'},certifiedStart:seed})).toThrow();
 for(const value of [{...seed,firstExecution:''},{...seed,open:'0'},{...seed,open:'NaN'},{...seed,direction:0}])expect(()=>new CandleAggregator({...options,certifiedStart:value as any})).toThrow();
});
