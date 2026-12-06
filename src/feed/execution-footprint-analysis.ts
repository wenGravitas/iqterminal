import type {CertifiedWireCandle,CertifiedAggregationResponse} from '../aggregation/certified-wire';
import {executionPosition} from '../aggregation/execution-key';
import type {ExecutionAggregationCandle,ExecutionAggregationResponse} from '../aggregation/wire';
import type {FootprintAnalysisSummary} from './protocol';
/** Exact validated source prefix; an event candle has an observed envelope,
 * never an invented future ending time or a time-based countdown. */
export function executionFootprintSummary(bar:ExecutionAggregationCandle|CertifiedWireCandle,response:ExecutionAggregationResponse|CertifiedAggregationResponse,revision:number,now:number):FootprintAnalysisSummary {
 const event=response.aggregation.kind==='trend-reversal',toMs=bar.bucketEndMs??bar.closeTimeMs+1;
 const preview=!bar.closed&&response.state==='ready'&&now>=bar.openTimeMs&&(bar.bucketEndMs===null||now<bar.bucketEndMs)&&now-response.coverage.sourceThrough<=15000&&response.coverage.sourceThrough<=now+1000;
 return {time:bar.openTimeMs/1000,revision,revisionSource:'execution-aggregate',sourceKey:response.identity,delta:Number(bar.delta),quoteDelta:Number(bar.quoteDelta),coverage:'observed',gapBefore:false,
  ended:bar.closed,completionSource:bar.closed?(event?'aggregation-threshold':'durable-watermark'):'unknown',previewEligible:preview,
  aggregation:{id:bar.id,...(response.version===5?{orderKey:executionPosition(bar.firstExecution),...(response.origin.firstExecution===null?{}:{origin:{firstExecution:response.origin.firstExecution,ordinal:(bar as CertifiedWireCandle).originOrdinal}}),...(bar.ordinal===undefined?{}:{ordinal:bar.ordinal})}:event?{ordinal:bar.ordinal}:{}),openTimeMs:bar.openTimeMs,closeTimeMs:bar.closeTimeMs,bucketEndMs:bar.bucketEndMs,lastExecution:bar.lastExecution,cursor:response.progress.cursor,anchorFrom:response.anchorFrom},
  coverageEvidence:{provenance:'execution-aggregation',fromMs:bar.openTimeMs,toMs,validated:true,complete:bar.closed,confirmedFromMs:response.anchorFrom,confirmedToMs:bar.closed?toMs:Math.min(toMs,response.coverage.sourceThrough),gapCount:0,nonTailGapCount:0,unconfirmedTailFromMs:null}};
}
