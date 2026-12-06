import type {FootprintBar} from '../src/feed/protocol';
import {expect,it} from 'vitest';
import {aggregatedFootprintStats,projectFootprintSummaries} from '../src/chart/footprint-aggregation-projection';
import {executionFootprint} from '../src/feed/execution-footprints';
import {executionFootprintSummary} from '../src/feed/execution-footprint-analysis';
import {executionFixtureResponse,EXECUTION_FIXTURE_NOW as NOW} from './fixtures/execution-aggregation';
import {otherFootprintTotals} from '../src/footprint-totals-tooltip';
const response=()=>executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'footprint'});
it('projects timestamp ties to consecutive candle positions without changing actual time provenance',()=>{
 const r=response(),raw=r.candles.map(b=>executionFootprintSummary(b,r,1,NOW)),projected=projectFootprintSummaries(raw,true);
 expect(raw.map(s=>s.time)).toEqual([(NOW-1000)/1000,(NOW-1000)/1000]);expect(projected.map(s=>s.time)).toEqual([1,2]);
 expect(projected[0]!.aggregation!.openTimeMs).toBe(NOW-1000);expect(projectFootprintSummaries(raw,false)).toEqual(raw);
});
it('uses source-prefix CVD and observed trade counts instead of visible-slice sums in either unit',()=>{
 const r=response(),bars:FootprintBar[]=r.candles.map((b,i)=>({...executionFootprint(b,r,i+1),time:i+1,aggregationCumulativeDelta:123+i,aggregationCumulativeQuoteDelta:456+i}));
 const stats=[{time:2,cvd:-999,trades:null,volume:.2,bidVolume:.1,askVolume:.1,delta:0,minDelta:0,maxDelta:.1,deltaPct:0,poc:106,vah:112,val:106}];
 expect(aggregatedFootprintStats(stats,bars,'btc')[0]).toMatchObject({cvd:124,trades:2});expect(aggregatedFootprintStats(stats,bars,'usdt')[0]!.cvd).toBe(457);
 expect(otherFootprintTotals(bars,[2],2,'btc').cvd).toBe(124);expect(otherFootprintTotals(bars,[1,2],2,'usdt').cvd).toBe(457);
 bars[1]!.aggregationCumulativeDelta=undefined;expect(aggregatedFootprintStats(stats,bars,'btc')[0]!.cvd).toBeNaN();expect(otherFootprintTotals(bars,[2],2,'btc').cvd).toBeNull();
});
