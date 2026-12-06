import type {AggregatedCandle,AggregatedCell} from './engine';
import type {AggregationSourceTotals,AggregationUtcDay} from './session-statistics';
import type {SessionVwapSnapshot} from './session-vwap';
import {aggregationKey,type AggregationSpec} from './spec';
export const EXECUTION_AGGREGATION_LIMITS=Object.freeze({responseBytes:8*1024**2,candles:501,cells:18000,utcDays:18000});
export interface AggregationAfter {epoch:string;anchorFrom:number;cursor:number;ordinal:number}
export type AggregationDetail='candles'|'footprint'|'trade-size'|'session-vwap';
export type ExecutionAggregationCandle=Omit<AggregatedCandle,'cells'|'utcDays'>&{cells?:AggregatedCell[];utcDays?:AggregationUtcDay[]};
export interface ExecutionAggregationResponse {
 version:4;mode:'snapshot'|'patch';detail:AggregationDetail;aggregation:AggregationSpec;source:string;epoch:string;anchorFrom:number;identity:string;sourceTotals:AggregationSourceTotals;
 geometry:{tickSize:string;rowPrice:string};state:'building'|'ready'|'unavailable';error?:string;candles:ExecutionAggregationCandle[];
 sessionVwap?:SessionVwapSnapshot;
 coverage:{from:number;to:number;complete:boolean;stateAnchor:number;observedThrough:number;sourceThrough:number;discardedBars:number;firstRetainedOrdinal:number};
 progress:{records:number;pages:number;cursor:number;watermark:number;ordinal:number};
}
/** Geometry-independent candle domain. Time buckets need no trend warm anchor. */
export function executionAggregationIdentity(value:{epoch:string;source:string;aggregation:AggregationSpec;tickSize:string;anchorFrom:number}){
 return JSON.stringify(['execution-aggregation:4',value.epoch,value.source,aggregationKey(value.aggregation),value.tickSize,value.aggregation.kind==='trend-reversal'?value.anchorFrom:null]);
}
