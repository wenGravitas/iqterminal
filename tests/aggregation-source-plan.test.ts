import {it,expect} from 'vitest';
import {legacyAggregation} from '../src/aggregation/spec';
import {planAggregationSource,compatibleCandleSource,composeTimeCandles,type TimeAggregation} from '../src/aggregation/source-plan';
const t=(label:string)=>legacyAggregation(label) as TimeAggregation;
const native=['1m','5m','15m','1h','4h','1d'].map(t);
it('reuses native intervals and chooses the coarsest compatible lower source',()=>{
 const caps={native,orderedTrades:false,tradeHistory:false};expect(planAggregationSource(t('1h'),caps).kind).toBe('native');
 expect(planAggregationSource(t('45m'),caps)).toMatchObject({kind:'candles',source:t('15m')});expect(planAggregationSource(t('7m'),caps)).toMatchObject({kind:'candles',source:t('1m')});
 expect(planAggregationSource(t('1M'),caps)).toMatchObject({kind:'candles',source:t('1d')});
});
it('refuses upsampling and makes trade-history availability explicit',()=>{
 expect(planAggregationSource(t('15s'),{native,orderedTrades:false,tradeHistory:false}).kind).toBe('unavailable');
 expect(planAggregationSource(t('15s'),{native,orderedTrades:true,tradeHistory:false}).kind).toBe('unavailable');
 expect(planAggregationSource(t('15s'),{native,orderedTrades:true,tradeHistory:false},{history:false})).toMatchObject({kind:'trades',historical:false});
 expect(planAggregationSource(t('1m'),{native,orderedTrades:false,tradeHistory:false},{executionStatistics:true}).kind).toBe('unavailable');
});
it('checks weekly alignment rather than equating all equal durations',()=>{expect(compatibleCandleSource(t('7d'),t('1w'))).toBe(false);expect(compatibleCandleSource(t('1d'),t('1w'))).toBe(true);expect(compatibleCandleSource(t('1w'),t('1M'))).toBe(false);});
const candle=(minute:number)=>({timeMs:minute*60000,open:100+minute,high:102+minute,low:99+minute,close:101+minute,volume:2,closed:true});
it('composes arbitrary intervals from genuine lower-level OHLCV',()=>{
 const bars=composeTimeCandles(Array.from({length:14},(_,i)=>candle(i)),t('1m'),t('7m'));
 expect(bars).toHaveLength(2);expect(bars[0]).toMatchObject({timeMs:0,endMs:420000,open:100,high:108,low:99,close:107,volume:14,closed:true,complete:true,sourceBars:7});
 expect(bars[1]).toMatchObject({timeMs:420000,close:114,volume:14,complete:true});
});
it('preserves missing source intervals and incomplete leading/trailing coverage',()=>{
 const bars=composeTimeCandles([candle(1),candle(3),candle(4)],t('1m'),t('5m'));expect(bars[0]).toMatchObject({volume:6,complete:false,missingSourceBars:2});
 const tail=composeTimeCandles([candle(0),{...candle(1),closed:false}],t('1m'),t('5m'));expect(tail[0]).toMatchObject({closed:false,complete:false,missingSourceBars:3});
});
it('rejects duplicate timestamps, incompatible grids and unbounded input',()=>{
 expect(()=>composeTimeCandles([candle(0),candle(0)],t('1m'),t('5m'))).toThrow();expect(()=>composeTimeCandles([candle(0)],t('5m'),t('1m'))).toThrow();expect(()=>composeTimeCandles([candle(0),candle(1)],t('1m'),t('1m'),1)).toThrow('capacity');
});
