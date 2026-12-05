import {supportedIntervals} from '../feed/adapters';
import {canonicalSeries,type CanonicalSeries,type Series} from '../feed/protocol';
import {aggregationKey,aggregationSpec,legacyAggregation,type AggregationSpec} from './spec';
import {planAggregationSource,type TimeAggregation,type AggregationSourcePlan} from './source-plan';
/** Resolve the existing native adapter independently of the displayed interval. */
export function aggregationSelection(current:Series,value:AggregationSpec):{series:CanonicalSeries;plan:AggregationSourcePlan}|{unavailable:string} {
 const spec=aggregationSpec(value),native=supportedIntervals(current);
 const plan=planAggregationSource(spec,{native:native.map(v=>legacyAggregation(v) as TimeAggregation),orderedTrades:false,tradeHistory:false});
 if(plan.kind==='unavailable')return {unavailable:plan.reason};
 if(plan.kind==='trades')return {unavailable:'Ordered execution history is not available for this interval yet.'};
 const source=plan.kind==='native'?plan.spec:plan.source;
 const interval=native.find(v=>aggregationKey(legacyAggregation(v))===aggregationKey(source)) as Series['interval']|undefined;
 if(!interval)return {unavailable:'No compatible native candle source is available.'};
 const series=canonicalSeries({...current,interval,aggregation:spec});
 return series?{series,plan}:{unavailable:'The selected market is not available.'};
}
