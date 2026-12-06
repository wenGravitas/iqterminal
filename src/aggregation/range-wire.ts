/** Reserved request selector for the incumbent canonical history reader. */
export const CANONICAL_HISTORY_ORIGIN='canonical';
/** Local counters align retained source runs; they are never canonical ordinals. */
export interface AggregationOriginPosition {firstExecution:string;ordinal:number}
import type {CertifiedAggregationAfter,CertifiedAggregationPending,CertifiedAggregationResponse} from './certified-wire';
/** The outer protocol scopes snapshots and acknowledgements. Financial payloads
 * retain the independently validated v5 contract; catalogue IDs are not candles. */
export interface AggregationRangeCatalogue {
 incarnation:string;revision:number;activeOrigin:string;historyBefore:'pending'|'unavailable';
 origins:{id:string;firstExecution:string;retainedFirstExecution:string;throughExecution:string}[];
 gaps:{left:string;right:string;state:'pending'|'unavailable'}[];
 joins:{left:string;right:string;ordinalOffset:number}[];
 suspendedFormingIds:string[];
}
export type AggregationRangeScope={kind:'origin';incarnation:string;originId:string;revision:number}|{kind:'canonical'};
export interface RangeAggregationAfter extends CertifiedAggregationAfter {scope:AggregationRangeScope}
export interface RangeAggregationResponse {
 version:6;catalogue:AggregationRangeCatalogue|null;scope:AggregationRangeScope|null;
 frame:CertifiedAggregationResponse|CertifiedAggregationPending;
}
