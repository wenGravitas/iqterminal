import {aggregationKey,aggregationLabel,legacyAggregation,type AggregationSpec} from './spec';
export type IndicatorTimeSemantics='candle'|'trade'|'timestamp'|'session';
interface Audit {semantics:readonly IndicatorTimeSemantics[];customTime:boolean;event?:boolean;note:string}
/** Audited source semantics. `customTime` describes integrated paths, not a
 * promise that a venue has the underlying observations or history. */
export const INDICATOR_AGGREGATION_AUDIT:Readonly<Record<string,Audit>>={
 'native.trade-size':{semantics:['trade','candle'],customTime:true,event:true,note:'Execution-derived candles classify exact observed notionals and published event counts; source availability is explicit.'},
 'native.chart-journal':{semantics:['timestamp'],customTime:true,event:true,note:'Journal timestamps retain their actual event times.'},
 'native.liquidation-map':{semantics:['timestamp'],customTime:true,note:'As-of exposure snapshots retain their actual availability and freshness times and project through the selected time axis; TRev remains unavailable.'},
 'native.liquidations':{semantics:['trade','timestamp'],customTime:true,note:'Reported liquidations retain actual timestamps and histogram buckets follow the selected UTC time boundaries; event-candle projections remain unavailable.'},
 'native.multi-venue-cvd':{semantics:['trade','session'],customTime:true,event:true,note:'Cumulative signed-flow values sample at each selected candle close; event candles render on the ordinal axis with actual reset times. Chart-candle numeric outputs and script composition stay unavailable on event candles.'},
 'native.raw-open-interest':{semantics:['timestamp'],customTime:true,event:true,note:'Observed levels sample at each selected candle close; event candles place them on the ordinal axis while source timestamps and gaps remain explicit. Chart-candle numeric outputs stay unavailable on event candles.'},
 'native.trade-bubbles':{semantics:['trade','timestamp'],customTime:true,note:'Executions retain their original times and prices.'},
 'native.daily-vwap':{semantics:['session','candle'],customTime:true,event:true,note:'Authoritative UTC-clipped candle segments retain saved price sources, daily prefix moments and observed elapsed support; missing coverage remains explicit.'},
 'native.effort-result':{semantics:['trade','timestamp'],customTime:true,note:'Detector windows, signed points and outcome events retain their actual timestamps and do not depend on host candle counts. Event-candle projection remains unsupported.'},
 'native.market-conditions':{semantics:['candle','timestamp'],customTime:true,event:true,note:'Candle-count metrics use selected time or event candles; event identity and continuity use ordinals, annualized volatility uses observed close times, and source gaps reset warmup.'},
 'native.footprint':{semantics:['trade','candle'],customTime:true,event:true,note:'Execution-derived profiles retain source candle identities and exact ordered-trade totals; source availability is explicit.'},
 'native.footprint-totals':{semantics:['trade','candle','session'],customTime:true,event:true,note:'Execution-derived totals use candle adjacency, anchored source CVD and observed UTC day parts; missing history remains explicit.'},
 'native.orderbook-heatmap':{semantics:['timestamp'],customTime:true,note:'Observed liquidity retains source bucket times and maps both edges through the selected time chart; source resolution stays within the collected depth tiers.'},
 'native.order-walls':{semantics:['timestamp'],customTime:true,note:'Wall lifetimes and value runs retain actual times and project through fractional time mapping; viewport padding follows selected bucket boundaries.'},
 'native.tpo':{semantics:['session','timestamp'],customTime:true,note:'TPO and opening ranges use independent one-minute/session history.'},
 'native.net-longs-shorts-estimated':{semantics:['timestamp','trade'],customTime:true,event:true,note:'Observed positioning intervals aggregate into the selected time bucket or the event candle that owns their attribution time; gaps, unavailable intervals and source provenance remain explicit. Event candles use the ordinal axis with actual UTC times retained.'},
 'native.composition-sma':{semantics:['candle'],customTime:true,note:'Length counts declared chart-candle outputs; source availability remains authoritative.'},
 'native.net-longs-estimated':{semantics:['timestamp','trade'],customTime:false,note:'Legacy positioning settings migrate to the combined indicator.'},
 'native.net-shorts-estimated':{semantics:['timestamp','trade'],customTime:false,note:'Legacy positioning settings migrate to the combined indicator.'},
};
export function indicatorAggregationUnavailable(definitionId:string,spec:AggregationSpec,carrier:string):string|null {
 if(aggregationKey(spec)===aggregationKey(legacyAggregation(carrier)))return null;
 const audit=INDICATOR_AGGREGATION_AUDIT[definitionId];
 if(spec.kind==='trend-reversal')return audit?.event?null:`Not available on ${aggregationLabel(spec)} yet. Settings retained.`;
 if(definitionId.startsWith('script:'))return null;
 return audit?.customTime?null:`Not available on ${aggregationLabel(spec)} yet. Settings retained.`;
}
