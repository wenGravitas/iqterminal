import type {AggregationTrade} from '../../src/aggregation/engine';
import {executionFixtureResponse,executionFixtureTrades,EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec} from './execution-aggregation';
import {certifiedPrefixRevision,type CertifiedAggregationResponse} from '../../src/aggregation/certified-wire';
const expected={source:'binance:perpetual:BTCUSDT',spec,rowPrice:'0.1'};
export function certifiedFixtureResponse(detail:'footprint'|'trade-size'|'session-vwap'='footprint',now=NOW,trades?:AggregationTrade[]):CertifiedAggregationResponse {
 const input=trades??executionFixtureTrades(now);
 // Certified origins begin at their first real trade, so the VWAP session
 // anchor and the first candle opening time are identical (unlike a v4 window).
 const first=input.filter(trade=>trade.timeMs>=now-900000&&trade.timeMs<now-1)[0]?.timeMs??now-900000,from=detail==='session-vwap'?first:now-900000;
 const base=executionFixtureResponse({...expected,from,to:now+5000,now,detail,trades:input,anchorFrom:from,tradeSizeBoundaries:detail==='trade-size'?['10','20','30','50','100','200']:undefined}),{sourceTotals,progress,coverage,candles,sessionVwap,...header}=base;
 return {...header,version:5,prefixRevision:certifiedPrefixRevision({ordinal:'pending',cvd:'pending',vwap:'pending'}),detail,origin:{firstExecution:candles[0]!.firstExecution,from:candles[0]!.openTimeMs,totals:sourceTotals},prefix:{ordinal:'pending',cvd:'pending',vwap:'pending'},progress:{records:progress.records,pages:progress.pages,cursor:progress.cursor,watermark:progress.watermark,originOrdinal:progress.ordinal},coverage:{from:coverage.from,to:coverage.to,complete:false,stateAnchor:coverage.stateAnchor,observedThrough:coverage.observedThrough,sourceThrough:coverage.sourceThrough,discardedOriginBars:coverage.discardedBars,firstRetainedOriginOrdinal:coverage.firstRetainedOrdinal},...(sessionVwap?{sessionVwap}:{}),candles:candles.map(({ordinal,cumulativeDelta,cumulativeQuoteDelta,sessionVwap:points,...b})=>({...b,firstSequence:b.firstExecution.split(':').at(-1)!,originOrdinal:ordinal,originCumulativeDelta:cumulativeDelta,originCumulativeQuoteDelta:cumulativeQuoteDelta,...(detail==='session-vwap'?{sessionVwap:points}:{})}))};
}
