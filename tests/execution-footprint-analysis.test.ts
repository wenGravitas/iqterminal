import {expect,it} from 'vitest';
import {executionFootprintSummary} from '../src/feed/execution-footprint-analysis';
import {executionFixtureResponse,executionFixtureTrades,EXECUTION_FIXTURE_NOW as NOW} from './fixtures/execution-aggregation';
const response=()=>executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'footprint',trades:executionFixtureTrades().slice(0,3)});
it('certifies threshold completion without inventing an event candle duration or gap',()=>{
 const r=response(),bar=r.candles[0]!,summary=executionFootprintSummary(bar,r,1,NOW);
 expect(summary).toMatchObject({ended:true,completionSource:'aggregation-threshold',coverageEvidence:{complete:true,provenance:'execution-aggregation',gapCount:0,toMs:bar.closeTimeMs+1}});
});
it('limits previews to fresh verified prefixes and refuses building, stale, future-clock or elapsed time buckets',()=>{
 const r=response(),bar=r.candles.at(-1)!;expect(executionFootprintSummary(bar,r,1,NOW).previewEligible).toBe(true);
 expect(executionFootprintSummary(bar,{...r,state:'building'},1,NOW).previewEligible).toBe(false);
 expect(executionFootprintSummary(bar,r,1,NOW+16000).previewEligible).toBe(false);
 expect(executionFootprintSummary(bar,{...r,coverage:{...r.coverage,sourceThrough:NOW+1001}},1,NOW).previewEligible).toBe(false);
 expect(executionFootprintSummary({...bar,bucketEndMs:NOW},r,1,NOW).previewEligible).toBe(false);
});
