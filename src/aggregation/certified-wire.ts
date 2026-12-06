import type {ExecutionAggregationCandle,ExecutionAggregationResponse} from './wire';
import type {AggregationSourceTotals} from './session-statistics';
export type PrefixAvailability='pending'|'unavailable'|'available';
/** Origin counters are suffix-local validation statistics, never canonical
 * ordinals or a substitute for anchored CVD in an indicator. */
export type CertifiedWireCandle=Omit<ExecutionAggregationCandle,'ordinal'|'cumulativeDelta'|'cumulativeQuoteDelta'|'sessionVwap'>&{
 firstSequence:string;originOrdinal:number;originCumulativeDelta:string;originCumulativeQuoteDelta:string;
 ordinal?:number;cumulativeDelta?:string;cumulativeQuoteDelta?:string;
};
export interface CertifiedAggregationAfter {epoch:string;anchorFrom:number;cursor:number;prefixRevision?:string}
export interface CertifiedAggregationResponse extends Omit<ExecutionAggregationResponse,'version'|'candles'|'sourceTotals'|'sessionVwap'|'coverage'|'progress'|'detail'> {
 version:5;prefixRevision:string;detail:'candles'|'footprint'|'trade-size';candles:CertifiedWireCandle[];
 origin:{firstExecution:string;from:number;totals:AggregationSourceTotals};
 prefix:{ordinal:PrefixAvailability;cvd:PrefixAvailability;vwap:'pending'|'unavailable';ordinalOffset?:number;deltaOffset?:string;quoteDeltaOffset?:string};
 coverage:{from:number;to:number;complete:false;stateAnchor:number;observedThrough:number;sourceThrough:number;discardedOriginBars:number;firstRetainedOriginOrdinal:number};
 progress:{records:number;pages:number;cursor:number;watermark:number;originOrdinal:number};
}

export function certifiedPrefixRevision(prefix:CertifiedAggregationResponse['prefix']):string {
 return JSON.stringify(['prefix:1',prefix.ordinal,prefix.cvd,prefix.vwap,prefix.ordinalOffset??null,prefix.deltaOffset??null,prefix.quoteDeltaOffset??null]);
}
