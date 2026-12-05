import {expect,it} from 'vitest';
import {INDICATOR_AGGREGATION_AUDIT,indicatorAggregationUnavailable} from '../src/aggregation/indicator-compatibility';
import {NATIVE_DEFINITIONS} from '../src/indicators/model';
import {legacyAggregation} from '../src/aggregation/spec';
it('classifies every installed native indicator and preserves native compatibility',()=>{
 for(const definition of NATIVE_DEFINITIONS){expect(INDICATOR_AGGREGATION_AUDIT[definition.id],definition.id).toBeDefined();expect(INDICATOR_AGGREGATION_AUDIT[definition.id]!.semantics.length).toBeGreaterThan(0);expect(indicatorAggregationUnavailable(definition.id,legacyAggregation('5m'),'5m')).toBeNull();}
});
it('makes incomplete projection paths explicit instead of using their native adapter interval',()=>{
 const target=legacyAggregation('7m');expect(indicatorAggregationUnavailable('native.tpo',target,'1m')).toBeNull();expect(indicatorAggregationUnavailable('native.trade-bubbles',target,'1m')).toBeNull();
 expect(indicatorAggregationUnavailable('native.footprint-totals',target,'1m')).toMatch(/Not available on 7m/);
 expect(indicatorAggregationUnavailable('native.market-conditions',target,'1m')).toMatch(/Not available on 7m/);
 expect(indicatorAggregationUnavailable('script:custom',target,'1m')).toBeNull();expect(indicatorAggregationUnavailable('unknown',target,'1m')).toMatch(/Not available on 7m/);
});
