import type { Series } from '../feed/protocol';
import type { TSizeCoverage, TSizeExecution, TSizeInstrument, TSizeMinute } from './core';
import type {AggregationSpec} from '../aggregation/spec';
import type {AggregationSizeCell} from '../aggregation/size-statistics';
export interface TSizeCandle {origin?:import('../aggregation/range-wire').AggregationOriginPosition;id:string;ordinal?:number;orderKey?:number;openTimeMs:number;closeTimeMs:number;endTimeMs?:number;closed:boolean;lastExecution:string;cells:AggregationSizeCell[];revision:number}
export interface TSizeRequest { series: Series; boundaries: string[] }
export interface TSizeInfo {
  instrument: TSizeInstrument; boundaries: string[]; state: 'loading' | 'live' | 'stale' | 'unavailable';
  message: string; semantics: string; coverage: TSizeCoverage; loadingPages: number; loadedPages: number;
}
export interface TSizeBatch {
  type: 'trade-size-batch'; ids: string[]; generation: number; batchId: number;
  snapshot: boolean; minutes: TSizeMinute[]; removeBefore: number; removeRanges: Array<{ from: number; to: number }>;
  info: TSizeInfo;
  /** Execution-derived candles retain UTC and identity; only the renderer
   * assigns event-axis positions. Native minute delivery is unchanged. */
  removedIds?:string[];aggregation?:AggregationSpec;domain?:string;sizeCandles?:TSizeCandle[];
}
export type TSizeCommand = { type: 'trade-size-subscribe'; id: string; request: TSizeRequest }
  | { type: 'trade-size-unsubscribe' | 'trade-size-retry'; id: string }
  | { type: 'trade-size-viewport'; id: string; from: number; to: number; beforeOrdinal?: number; beforeFirstExecution?: string }
  | { type: 'trade-size-ack'; id: string; generation: number; batchId: number }
  | { type: 'trade-size-fixture'; instrument: TSizeInstrument; records: TSizeExecution[] };
