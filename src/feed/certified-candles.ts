import type {CertifiedWireCandle,CertifiedAggregationResponse} from '../aggregation/certified-wire';
import {executionPosition} from '../aggregation/execution-key';
import type {Candle} from './protocol';
/** Already-decoded exact candles; prefix counters never determine placement. */
export function certifiedCandle(bar:CertifiedWireCandle,response:CertifiedAggregationResponse,revision:number):Candle {
 return {t:bar.openTimeMs,o:Number(bar.open),h:Number(bar.high),l:Number(bar.low),c:Number(bar.close),v:Number(bar.volume),closed:bar.closed,revision,aggregationId:bar.id,aggregationOrderKey:executionPosition(bar.firstExecution),...(response.origin.firstExecution===null?{}:{aggregationOrigin:{firstExecution:response.origin.firstExecution,ordinal:bar.originOrdinal}}),...(bar.ordinal===undefined?{}:{aggregationOrdinal:bar.ordinal}),aggregationCloseMs:bar.closeTimeMs,aggregationFirstExecution:bar.firstExecution,aggregationLastExecution:bar.lastExecution,executionCoverage:{complete:bar.closed,anchorFrom:response.anchorFrom,observedThrough:response.coverage.sourceThrough,cursor:response.progress.cursor}};
}
