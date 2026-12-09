import {expect,it} from 'vitest';
import {INDICATOR_AGGREGATION_AUDIT,indicatorAggregationUnavailable} from '../src/aggregation/indicator-compatibility';
import {NATIVE_DEFINITIONS} from '../src/indicators/model';
import {legacyAggregation} from '../src/aggregation/spec';
it('classifies every installed native indicator and preserves native compatibility',()=>{
 for(const definition of NATIVE_DEFINITIONS){expect(INDICATOR_AGGREGATION_AUDIT[definition.id],definition.id).toBeDefined();expect(INDICATOR_AGGREGATION_AUDIT[definition.id]!.semantics.length).toBeGreaterThan(0);expect(indicatorAggregationUnavailable(definition.id,legacyAggregation('5m'),'5m')).toBeNull();}
});
it('makes incomplete projection paths explicit instead of using their native adapter interval',()=>{
 const target=legacyAggregation('7m');expect(indicatorAggregationUnavailable('native.tpo',target,'1m')).toBeNull();expect(indicatorAggregationUnavailable('native.trade-bubbles',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.multi-venue-cvd',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.effort-result',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.footprint-totals',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.trade-size',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.liquidation-map',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.raw-open-interest',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.net-longs-shorts-estimated',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.liquidations',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.market-conditions',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.orderbook-heatmap',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.order-walls',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('script:custom',target,'1m')).toBeNull();expect(indicatorAggregationUnavailable('unknown',target,'1m')).toMatch(/Not available on 7m/);
});
it('admits execution footprint projection while keeping unadapted time-based indicators explicit',()=>{
 const event={version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'50',reversal:'29'} as const;
 expect(indicatorAggregationUnavailable('native.trade-size',event,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.chart-journal',event,'1m')).toBeNull();expect(indicatorAggregationUnavailable('native.footprint-totals',event,'1m')).toBeNull();expect(indicatorAggregationUnavailable('native.footprint',event,'1m')).toBeNull();expect(indicatorAggregationUnavailable('native.footprint',legacyAggregation('7m'),'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.daily-vwap',event,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.raw-open-interest',event,'1m')).toMatch(/Not available on TR/);
 expect(indicatorAggregationUnavailable('native.multi-venue-cvd',event,'1m')).toMatch(/Not available on TR/);
 expect(indicatorAggregationUnavailable('native.net-longs-shorts-estimated',event,'1m')).toMatch(/Not available on TR/);
 expect(indicatorAggregationUnavailable('native.liquidations',event,'1m')).toMatch(/Not available on TR/);
 expect(indicatorAggregationUnavailable('native.liquidation-map',event,'1m')).toMatch(/Not available on TR/);
 expect(indicatorAggregationUnavailable('native.effort-result',event,'1m')).toMatch(/Not available on TR/);
 for(const id of ['native.market-conditions'])expect(indicatorAggregationUnavailable(id,event,'1m')).toMatch(/Not available on TR/);
});
