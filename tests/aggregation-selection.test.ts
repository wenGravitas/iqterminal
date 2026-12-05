import {expect,it} from 'vitest';
import {aggregationSelection} from '../src/aggregation/selection';
import {legacyAggregation,TIME_PRESETS} from '../src/aggregation/spec';
const current={venue:'binance',market:'perpetual',interval:'1m'} as const;
it('keeps the displayed aggregation separate from its compatible native source',()=>{
 for(const [target,source] of [['7m','1m'],['20m','5m'],['45m','15m'],['8h','4h'],['1w','1d'],['1M','1d']] as const){
  expect(aggregationSelection(current,legacyAggregation(target))).toMatchObject({series:{interval:source,aggregation:legacyAggregation(target)},plan:{kind:'candles'}});
 }
 expect(aggregationSelection(current,legacyAggregation('60m'))).toMatchObject({series:{interval:'1h',aggregation:legacyAggregation('60m')},plan:{kind:'native'}});
});
it('refuses unsupported seconds instead of substituting minute data',()=>{
 for(const spec of TIME_PRESETS.filter(s=>s.kind==='time'&&s.unit==='second'))expect(aggregationSelection(current,spec)).toMatchObject({unavailable:expect.stringContaining('coarse candles cannot supply')});
 expect(aggregationSelection(current,{version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'})).toMatchObject({unavailable:expect.stringContaining('Ordered execution history')});
});
