import {aggregationCapabilitySource,type AggregationCapability} from '../feed/aggregation-capability';
import {supportedIntervals} from '../feed/adapters';
import {canonicalSeries,type CanonicalSeries,type Series} from '../feed/protocol';
import {aggregationKey,aggregationSpec,legacyAggregation,type AggregationSpec} from './spec';
import {planAggregationSource,type TimeAggregation,type AggregationSourcePlan} from './source-plan';
/** Resolve the existing native adapter independently of the displayed interval. */
export function aggregationSelection(current:Series,value:AggregationSpec,capability?:AggregationCapability|null):{series:CanonicalSeries;plan:AggregationSourcePlan}|{unavailable:string} {
 const spec=aggregationSpec(value),native=supportedIntervals(current);
 const plan=planAggregationSource(spec,{native:native.map(v=>legacyAggregation(v) as TimeAggregation),orderedTrades:capability?.source===aggregationCapabilitySource(current)&&capability.coverage.through!==null,tradeHistory:capability?.source===aggregationCapabilitySource(current)&&capability.coverage.through!==null});
 if(plan.kind==='unavailable')return {unavailable:plan.reason};
 if(plan.kind==='trades'){const series=canonicalSeries({...current,aggregation:spec});return series?{series,plan}:{unavailable:'The selected market is not available.'};}
 const source=plan.kind==='native'?plan.spec:plan.source;
 const interval=native.find(v=>aggregationKey(legacyAggregation(v))===aggregationKey(source)) as Series['interval']|undefined;
 if(!interval)return {unavailable:'No compatible native candle source is available.'};
 const series=canonicalSeries({...current,interval,aggregation:spec});
 return series?{series,plan}:{unavailable:'The selected market is not available.'};
}
