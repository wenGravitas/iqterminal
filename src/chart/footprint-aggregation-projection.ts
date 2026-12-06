import type {FootprintBarStats} from 'openalgo-charts/profile';
import type {FootprintAnalysisSummary,FootprintBar} from '../feed/protocol';
import type {FootprintUnits} from './footprint-units';

/** Only renderer-owned coordinates change. Execution times stay in metadata. */
export function projectFootprintSummaries(summaries:readonly FootprintAnalysisSummary[],event:boolean):FootprintAnalysisSummary[]{
 return event?summaries.flatMap(summary=>summary.aggregation?.orderKey!==undefined?[{...summary,time:summary.aggregation.orderKey}]:summary.aggregation?.ordinal===undefined?[]:[{...summary,time:summary.aggregation.ordinal+1}]):[...summaries];
}
/** CVD is a source-prefix counter, independent of the visible table slice. */
export function aggregatedFootprintStats(stats:readonly FootprintBarStats[],bars:readonly FootprintBar[],units:FootprintUnits):FootprintBarStats[]{
 const byTime=new Map(bars.map(bar=>[bar.time,bar]));
 return stats.map(stat=>{
  const bar=byTime.get(stat.time);if(!bar?.aggregationId)return stat;
  const cvd=units==='btc'?bar.aggregationCumulativeDelta:bar.aggregationCumulativeQuoteDelta;
  return {...stat,cvd:cvd!==undefined&&Number.isFinite(cvd)?cvd:Number.NaN,trades:bar.aggregateRecordCount??null};
 });
}
