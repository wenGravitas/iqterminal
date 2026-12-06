import type {ExecutionAggregationCandle,ExecutionAggregationResponse} from '../aggregation/wire';
import type {FootprintAnalysisSummary} from './protocol';
/** Exact validated source prefix; an event candle has an observed envelope,
 * never an invented future ending time or a time-based countdown. */
export function executionFootprintSummary(bar:ExecutionAggregationCandle,response:ExecutionAggregationResponse,revision:number,now:number):FootprintAnalysisSummary {
 const event=response.aggregation.kind==='trend-reversal',toMs=bar.bucketEndMs??bar.closeTimeMs+1;
 const preview=!bar.closed&&response.state==='ready'&&now>=bar.openTimeMs&&(bar.bucketEndMs===null||now<bar.bucketEndMs)&&now-response.coverage.sourceThrough<=15000&&response.coverage.sourceThrough<=now+1000;
 return {time:bar.openTimeMs/1000,revision,revisionSource:'execution-aggregate',sourceKey:response.identity,delta:Number(bar.delta),quoteDelta:Number(bar.quoteDelta),coverage:'observed',gapBefore:false,
  ended:bar.closed,completionSource:bar.closed?(event?'aggregation-threshold':'durable-watermark'):'unknown',previewEligible:preview,
  aggregation:{id:bar.id,...(event?{ordinal:bar.ordinal}:{}),openTimeMs:bar.openTimeMs,closeTimeMs:bar.closeTimeMs,bucketEndMs:bar.bucketEndMs,lastExecution:bar.lastExecution,cursor:response.progress.cursor,anchorFrom:response.anchorFrom},
  coverageEvidence:{provenance:'execution-aggregation',fromMs:bar.openTimeMs,toMs,validated:true,complete:bar.closed,confirmedFromMs:response.anchorFrom,confirmedToMs:bar.closed?toMs:Math.min(toMs,response.coverage.sourceThrough),gapCount:0,nonTailGapCount:0,unconfirmedTailFromMs:null}};
}
