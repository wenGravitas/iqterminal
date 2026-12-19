import {executionPosition,EVENT_POSITION_MAX} from '../aggregation/execution-key';
import {aggregationSpec,aggregationKey,legacyAggregation,type AggregationSpec} from '../aggregation/spec';
import { validListing, listingLabel, type Listing, type MarketVenue } from '../market-identity.ts';
import type { HeatmapResolution, HeatmapStatus, LiquidityBucket } from './heatmap-model';
import type { OrderWallPatch, OrderWallRequest, OrderWallSegment, OrderWallsSettings, OrderWallStatus } from './order-walls';
import type { NetPositioningEvent, NetPositioningRequest } from './net-positioning';
import type { TpoSettings, TpoSession, TpoNakedLevel } from '../indicators/tpo-engine';
import type { DepthMatrixColumn, DepthMatrixSettings, DepthMatrixViewport } from './depth-matrix';
import type { TradeBubbleBatch, TradeBubbleSource } from '../trade-bubbles/model';
import type { ComparisonEvent, ComparisonRequest } from './comparison';
export const chartIntervals = ['1m', '5m', '15m', '1h', '4h'] as const;
export const intervals = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'] as const;
export type Interval = typeof intervals[number];
export type Venue = MarketVenue;
export type Market = 'spot' | 'perpetual';
/** `market` is optional at deserialization boundaries so legacy layouts default to perpetual. */
export interface Series { venue: Venue; interval: Interval; market?: Market; instrument?: Listing; aggregation?:AggregationSpec }
export interface CanonicalSeries extends Series { market: Market }
export interface InstrumentInfo { label: string; native: string; base: string; quote: string; settlement?: string; kind: string; tickSize?: number; quantityDecimals?: number }
export const instruments: Record<string, InstrumentInfo> = {
  'bybit:perpetual': { label: 'Bybit · BTCUSDT Perp', native: 'BTCUSDT', base: 'BTC', quote: 'USDT', settlement: 'USDT', kind: 'linear perpetual' },
  'binance:spot': { label: 'Binance · BTCUSDT Spot', native: 'BTCUSDT', base: 'BTC', quote: 'USDT', kind: 'spot market' },
  'binance:perpetual': { label: 'Binance · BTCUSDT USD-M Perp', native: 'BTCUSDT', base: 'BTC', quote: 'USDT', settlement: 'USDT', kind: 'linear USD-M perpetual' },
  'hyperliquid:perpetual': { label: 'Hyperliquid · BTC Perp', native: 'BTC', base: 'BTC', quote: 'USD', settlement: 'USDC', kind: 'linear perpetual' },
};
export const duration: Record<Interval, number> = { '1m': 60000, '5m': 300000, '15m': 900000, '30m': 1800000, '1h': 3600000, '4h': 14400000, '1d': 86400000 };
export const depthBandsPercent = Object.freeze(Array.from({ length: 25 }, (_, i) => (i + 1) / 100));
export const depthSeriesNames = Object.freeze([
  'iq_depth_bid_base_v1', 'iq_depth_ask_base_v1', 'iq_depth_bid_quote_v1', 'iq_depth_ask_quote_v1',
] as const);
export function marketOf(s: { venue: Venue | 'bybit'; market?: Market }): Market { return s.market ?? 'perpetual'; }
type InstrumentSeries = { venue: Venue; market?: Market; instrument?: Listing };
/** Legacy keys remain exact BTC source choices, never aliases for another market. */
export function instrumentKey(s: InstrumentSeries): ConnectionKey {
  const legacy = `${s.venue}:${marketOf(s)}`;
  const info = instruments[legacy];
  if (!s.instrument || !s.instrument.namespace && info && info.native === s.instrument.native && info.settlement === s.instrument.settlement) return legacy as ConnectionKey;
  return s.instrument.id as ConnectionKey;
}
export function instrumentOf(s: InstrumentSeries): InstrumentInfo {
  if (s.instrument) return { ...s.instrument, label: listingLabel(s.instrument), kind: s.instrument.product };
  return instruments[instrumentKey(s)]!;
}
export function instrumentLabel(s: InstrumentSeries) { return instrumentOf(s).label; }
/** Socket ownership is venue/product; individual native symbols route inside it. */
export function connectionKey(s: InstrumentSeries): ConnectionKey { return `${s.venue}:${marketOf(s)}${s.instrument?.namespace?`:${s.instrument.namespace}`:''}` as ConnectionKey; }
export type ConnectionKey = 'binance:spot' | 'binance:perpetual' | 'hyperliquid:perpetual' | 'bybit:perpetual' | `${Venue}:${Market}:${string}`;
export function seriesAggregation(s:Series):AggregationSpec{return s.aggregation?aggregationSpec(s.aggregation):legacyAggregation(s.interval);}
const nativeAggregationIntervals=new Map(intervals.map(interval=>[aggregationKey(legacyAggregation(interval)),interval]));
function aggregationIntervalIdentity(s:Series){if(!s.aggregation)return s.interval;const key=aggregationKey(s.aggregation);return nativeAggregationIntervals.get(key)??key;}
export const keyOf = (s: Series) => {
 const base=`${instrumentKey(s)}:${instrumentOf(s).native}`;
 return `${base}:${aggregationIntervalIdentity(s)}`;
};
const discovered = new Map<string, Listing>();
export function registerListings(rows: readonly Listing[]) { for (const row of rows) if (validListing(row)) {discovered.set(row.id, row);if(discovered.size>50000)discovered.delete(discovered.keys().next().value!);} }
export function seriesForListing(instrument: Listing, interval: Interval): CanonicalSeries { return {venue:instrument.venue,market:instrument.product,interval,instrument}; }
export function seriesForInstrument(key: string, interval: Interval): CanonicalSeries | null {
  const found = discovered.get(key); if (found) return seriesForListing(found, interval);
  if (!instruments[key]) return null;
  const [venue, market] = key.split(':');
  return { venue: venue as Venue, market: market as Market, interval };
}
export function canonicalSeries(value: unknown): CanonicalSeries | null {
  if (!value || typeof value !== 'object') return null;
  const s = value as Partial<Series>;
  if (!intervals.includes(s.interval as Interval)) return null;
  let aggregation:AggregationSpec|undefined;
  try{if(s.aggregation!==undefined)aggregation=aggregationSpec(s.aggregation);}catch{return null;}
  const extra=aggregation?{aggregation}:{};
  const market = s.market ?? 'perpetual';
  if (s.instrument !== undefined) {
    if (!validListing(s.instrument) || s.instrument.venue !== s.venue || s.instrument.product !== market) return null;
    return {...seriesForListing(s.instrument, s.interval as Interval),...extra};
  }
  if (!instruments[`${s.venue}:${market}`]) return null;
  return { venue: s.venue!, market, interval: s.interval as Interval,...extra };
}
export function supportsDepth(s: Series) { return s.venue === 'binance' && instrumentOf(s).native === 'BTCUSDT'; }
/** Structural UI eligibility only; the worker still requires fresh catalogue proof. */
export function supportsNativeFootprint(s: Series) {
  const m=s.instrument;
  return s.venue==='lighter'&&Boolean(m&&validListing(m)&&m.venue===s.venue&&m.product===marketOf(s)
    &&m.status==='active'&&m.quantityUnit!=='contracts'&&m.tickSize&&Number.isFinite(m.tickSize)&&m.tickSize>0
    &&/^(0|[1-9]\d*)$/.test(m.native)&&Number.isSafeInteger(Number(m.native))&&m.base!==m.quote
    &&(m.product==='spot'?m.quote==='USDC'&&m.settlement===undefined:m.quote==='USD'&&m.settlement==='USDC'));
}
export function supportsFootprint(s: Series) { return supportsDepth(s)||supportsNativeFootprint(s); }
/** Incumbent collectors and script books only cover the exact original BTC markets. */
export function supportsScriptDepth(s: Series) { return supportsDepth(s) && marketOf(s) === 'perpetual'; }
// All times are UTC epoch milliseconds; volume is cumulative native base, never a delta.
export interface Candle {
 /** Stable aggregation identity and honest native-source coverage, independent of chart display. */
 aggregationId?:string;aggregationEndMs?:number;aggregationCoverage?:{complete:boolean;sourceBars:number;missingSourceBars:number};
 /** Event ordering keys are independent of optional canonical ordinal metadata; UTC times remain real. */
 aggregationOrdinal?:number;aggregationOrderKey?:number;aggregationCloseMs?:number;
 aggregationFirstExecution?:string;aggregationLastExecution?:string;aggregationOrigin?:import('../aggregation/range-wire').AggregationOriginPosition;
 executionCoverage?:{complete:boolean;anchorFrom:number;observedThrough:number;cursor:number};
 t: number; o: number; h: number; l: number; c: number; v: number; revision: number; closed: boolean }
export type FeedState = 'loading' | 'live' | 'reconnecting' | 'stale' | 'failed';
export interface Status { executionHistory?:{capacityLimited:boolean;retainedBars:number}; state: FeedState; message: string; lastUpdate: number; nativeHistory?: { state:'loading'|'ready'|'failed'; error?:string; loadedBars:number; viewport?:import('./native-candle-history').NativeCandleViewProgress } }
export type DepthState = 'syncing' | 'live' | 'stale' | 'failed' | 'unsupported';
export interface DepthStatus { state: DepthState; message: string; lastUpdate: number; collectionStartedAt: number | null; snapshotBidBoundary?: number | null; snapshotAskBoundary?: number | null }
export interface DepthObservation {
  sampledAt: number;
  mid: number;
  bandPercent: number;
  bidBase: number | null;
  bidQuote: number | null;
  askBase: number | null;
  askQuote: number | null;
  bidCovered: boolean;
  askCovered: boolean;
}
/** Row widths use the native quote currency and align to the venue tick grid. */
export const FOOTPRINT_DEFAULT_ROW_PRICE = 25;
export const FOOTPRINT_MAX_ROW_PRICE = 10_000;
/** Prior UI presets, retained only for persisted-layout migration. */
export const legacyFootprintRowTicks = Object.freeze([1, 2, 5, 10, 20, 50] as const);
export type FootprintRowTicks = number;
export function validFootprintRowPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= FOOTPRINT_MAX_ROW_PRICE;
}
/** Collapse harmless Number input noise so equivalent widths share one worker group. */
export function canonicalFootprintRowPrice(value: number): number {
  return validFootprintRowPrice(value) ? Number(value.toPrecision(15)) : value;
}
/** Convert a user-facing quote width to the real exchange tick grid, without rounding off-grid values. */
export function footprintTicksForPrice(rowPrice: number, tickSize: number): number | null {
  if (!validFootprintRowPrice(rowPrice) || !Number.isFinite(tickSize) || tickSize <= 0) return null;
  const count = rowPrice / tickSize;
  const nearest = Math.round(count);
  // Tolerate floating-point noise (e.g. 0.3 / 0.1), while rejecting meaningful
  // fractions such as a half tick even for very small tick sizes.
  const tolerance = Math.min(1e-7, Math.max(1, Math.abs(count)) * Number.EPSILON * 8);
  return Number.isSafeInteger(nearest) && nearest > 0 && Math.abs(count - nearest) <= tolerance ? nearest : null;
}
export const footprintKeyOf = (series: Series, rowPrice: number) => {
 return `${instrumentKey(series)}:${instrumentOf(series).native}:footprint:${aggregationIntervalIdentity(series)}:p${canonicalFootprintRowPrice(rowPrice)}`;
};
/** Stable semantic identity shared by direct, durable and prepared aggTrade summaries. */
export const footprintAnalysisSourceKey = (market: Market, interval: Interval) =>
  `binance:${market}:BTCUSDT:aggregate-trade:${interval}`;
export const tpoSourceKey = (series: Series) => `${connectionKey(series)}:${instrumentOf(series).native}:tpo:1m`;
export interface FootprintCell {
  /** Inclusive lower bound; the upper bound is price + bar.rowSize (exclusive). */
  price: number; bidVol: number; askVol: number;
  /** Exact observed sum of execution price * base quantity, not bucket price * volume. */
  bidNotional?: number; askNotional?: number;
}
export type FootprintUtcDay=Omit<import('../aggregation/session-statistics').AggregationUtcDay,'high'|'low'>&{high:number;low:number};
/** Classified execution observations. Native session sources carry exact identity and units. */
export interface FootprintBar {
  /** UTC interval opening time in seconds; normalized execution timeMs stays milliseconds. */
  time: number;
  /** Stable execution-candle identity. `time` remains actual UTC seconds. */
  aggregationId?:string;aggregationOrdinal?:number;aggregationOrderKey?:number;aggregationOpenMs?:number;aggregationCloseMs?:number;aggregationEndMs?:number;aggregationClosed?:boolean;
  aggregationFirstExecution?:string;aggregationLastExecution?:string;aggregationOrigin?:import('../aggregation/range-wire').AggregationOriginPosition;
  aggregationCumulativeDelta?:number;aggregationCumulativeQuoteDelta?:number;aggregationCvdAnchorMs?:number;aggregationUtcDays?:FootprintUtcDay[];
  revision: number;
  cells: FootprintCell[];
  delta: number;
  /** Extremes along the received execution-observation path; not intrafill extrema. */
  minDelta: number;
  maxDelta: number;
  quoteDelta?: number;
  minQuoteDelta?: number;
  maxQuoteDelta?: number;
  rowSize: number;
  source: 'binance-usdm-aggtrade' | 'binance-spot-aggtrade' | 'lighter-trade';
  granularity: 'aggregate-trade' | 'individual-trade';
  instrumentId?:string; nativeSymbol?:string; base?:string; quote?:string; settlement?:string;
  coverage: 'partial' | 'observed' | 'gapped' | 'capacity-limited';
  gapBefore: boolean;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Reported record count; legacy wire name. See granularity for aggregate versus ordinary trades. */
  aggregateRecordCount: number;
}
/** Cell-free coverage evidence retained for stable, bounded Totals analysis. */
export interface FootprintCoverageEvidence {
  provenance: 'direct-feed' | 'durable-stream' | 'prepared-tile' | 'execution-aggregation' | 'unknown';
  fromMs: number;
  toMs: number;
  validated: boolean;
  complete: boolean;
  confirmedFromMs: number | null;
  confirmedToMs: number | null;
  gapCount: number;
  nonTailGapCount: number;
  unconfirmedTailFromMs: number | null;
}
export interface FootprintAnalysisSummary {
  time: number;
  revision: number;
  revisionSource: 'direct-accumulator' | 'durable-accumulator' | 'prepared-content-hash' | 'execution-aggregate' | 'unknown';
  sourceKey: string;
  delta: number;
  quoteDelta?: number;
  coverage: FootprintBar['coverage'] | 'unknown';
  gapBefore: boolean;
  ended: boolean;
  completionSource: 'durable-watermark' | 'applied-cursor' | 'accepted-execution-time' | 'aggregation-threshold' | 'unknown';
  /** Actual observation times remain available after renderer-only projection. */
  aggregation?:{origin?:import('../aggregation/range-wire').AggregationOriginPosition;id:string;ordinal?:number;orderKey?:number;openTimeMs:number;closeTimeMs:number;bucketEndMs:number|null;lastExecution:string;cursor:number;anchorFrom:number};
  /** Set only when feed provenance proves the currently forming interval is safe to preview. */
  previewEligible: boolean;
  coverageEvidence: FootprintCoverageEvidence;
}
export function isEventFootprint(bar:FootprintBar){return bar.aggregationOrdinal!==undefined||bar.aggregationOrderKey!==undefined;}
export function footprintIdentity(bar:FootprintBar):number|string{return isEventFootprint(bar)?bar.aggregationId!:bar.time;}
export function footprintPosition(bar:FootprintBar):number{return bar.aggregationOrderKey??bar.aggregationOrdinal??bar.time;}
export function footprintAxisPosition(bar:FootprintBar):number{return bar.aggregationOrderKey??(bar.aggregationOrdinal===undefined?bar.time:bar.aggregationOrdinal+1);}
export interface FootprintStatus extends Status {
  history?: {ready:boolean;validated:boolean;views:number;error?:string;capacityLimited?:boolean;ranges?:Array<{from:number;to:number;progress?:import('./prepared-footprints').PreparedFootprintProgress}>};
  transport?: { cursor: number; backendSentAtMs: number; workerReceivedAtMs: number; workerAppliedAtMs: number };
  tickSize: number | null;
  rowSize: number | null;
  collectionStartedAt: number | null;
  firstTradeAt: number | null;
  lastTradeAt: number | null;
  eventTime: number | null;
  outages: number;
  capacityDrops: number;
  unknownSideRecords: number;
  unknownSideVolume: number;
  lateRecords: number;
  retentionStart: number | null;
  coverage: 'waiting' | 'partial' | 'continuous' | 'gapped' | 'capacity-limited' | 'unclassified';
}
export interface TpoStatus { state: 'loading' | 'ready' | 'partial' | 'failed'; message: string; coverageFrom: number; coverageTo: number; expectedMinutes: number; observedMinutes: number; missingMinutes: number; cacheHits: number; pagesFetched: number; retentionLimited: boolean }
export type TpoEvent = { type: 'tpo-snapshot' | 'tpo-patch'; ids: string[]; key: string; sessions: TpoSession[]; nakedLevels: TpoNakedLevel[]; status: TpoStatus } | { type: 'tpo-status'; ids: string[]; key: string; status: TpoStatus };
/** Oldest candidate actually present in the rendered Totals slice, independent of the 4h dense request cap. */
export type FootprintAnalysisDemand = { enabled: boolean; lookback: number; candidateFrom?: number };
export type ExecutionPresentationCommand={type:'execution-presentation';id:string;domain:string;window:import('../aggregation/execution-retention').ExecutionRetentionWindow|null};
export type Command = {type:'cvd-prime-spot';id:string} | {type:'history-trace-configure';runId:string|null;sampleEvery?:number} | {type:'execution-history-retry';id:string;domain:string;beforeFirstExecution:string} | ExecutionPresentationCommand | import('./aggregation-capability').CapabilityCommand | import('./execution-vwap').SessionVwapCommand | {type:'execution-aggregation-fixture';response:unknown} | import('../trade-size/protocol').TSizeCommand | {type:'net-positioning-viewport';id:string;from:number;to:number} | {type:'raw-open-interest-native-ack';id:string;generation:number;batchId:number}|{type:'catalogue-load'} | {type:'cvd-viewport';id:string;from:number;to:number;stepMs:number} | {type:'cvd-retry';id:string} | import('./cvd-history-owner').CvdHistoryCommand | {type:'raw-open-interest-history-viewport';id:string;from:number;to:number;known:string[]} | {type:'raw-open-interest-history-retry';id:string} | import('../liquidation-map/model').MapCommand | {type:'candle-viewport';id:string;from:number;to:number;known:number[];edgePan?:boolean;liveEdge?:boolean;beforeOrdinal?:number;beforeFirstExecution?:string} | { type: 'order-wall-retry'; id: string } | { type: 'raw-open-interest-subscribe'; id: string; request: import('./raw-open-interest').RawOpenInterestRequest } | { type: 'raw-open-interest-unsubscribe'; id: string } | { type: 'raw-open-interest-fixture'; payload: import('./raw-open-interest').RawOpenInterestPayload } | import('../liquidations/protocol').LiquidationCommand | {type:'comparison-subscribe';id:string;request:ComparisonRequest}|{type:'comparison-unsubscribe'|'comparison-retry';id:string}|{type:'cvd-subscribe';id:string;request:import('./cvd').CvdRequest}|{type:'cvd-unsubscribe';id:string}|{type:'cvd-ack';id:string;generation:number;batchId:number}|{type:'cvd-fixture';source:import('./cvd').CvdSource;payload:import('./cvd').CvdPayload} | import('../effort-result/service').EffortCommand | {type:'depth-matrix-subscribe';id:string;settings:DepthMatrixSettings} | {type:'depth-matrix-settings';id:string;settings:DepthMatrixSettings;viewport?:DepthMatrixViewport} | {type:'depth-matrix-viewport';id:string;viewport:DepthMatrixViewport} | {type:'depth-matrix-unsubscribe';id:string} | {type:'depth-matrix-retry';id:string;settings?:DepthMatrixSettings;viewport?:DepthMatrixViewport} | {type:'tpo-subscribe';id:string;series:Series;settings:TpoSettings} | {type:'tpo-settings';id:string;settings:TpoSettings} | {type:'tpo-unsubscribe';id:string} | {type:'tpo-retry';id:string} | {type:'order-wall-subscribe';id:string;request:OrderWallRequest} | {type:'order-wall-unsubscribe';id:string} | {type:'order-wall-settings';id:string;settings:OrderWallsSettings} | {type:'order-wall-viewport';id:string;from:number;to:number;autoPriceWidth?:number} | {type:'net-positioning-subscribe';id:string;request:NetPositioningRequest} | {type:'net-positioning-unsubscribe';id:string} | {type:'footprint-viewport';id:string;from:number;to:number;analysis?:FootprintAnalysisDemand;beforeOrdinal?:number;beforeFirstExecution?:string} | { type: 'heatmap-viewport'; id: string; viewport: import('./staging-heatmap').HeatmapViewport } | { type: 'trade-bubbles-subscribe'; id: string; configRevision: number; request: import('./trade-bubbles-service').TradeBubbleRequest } | { type: 'trade-bubbles-update'; id: string; configRevision: number; request: import('./trade-bubbles-service').TradeBubbleRequest } | { type: 'trade-bubbles-unsubscribe'; id: string } | { type: 'trade-bubbles-ack'; id: string; generation: number; batchId: number } | { type: 'trade-bubbles-retry'; id: string } | { type: 'trade-bubbles-fixture'; source: TradeBubbleSource; records: import('./footprint').NormalizedExecution[] } | { type: 'ticker-update'; id: string; configRevision: number; config: import('../ticker/model').TickerConfig } | { type: 'ticker-subscribe'; id: string; configRevision: number; config: import('../ticker/model').TickerConfig } | { type: 'ticker-retry'; id: string } | { type: 'ticker-unsubscribe'; id: string } | { type: 'ticker-ack'; id: string; generation: number; batchId: number } | { type: 'heatmap-subscribe'; id: string; resolution: HeatmapResolution; market?: Market } | { type: 'heatmap-unsubscribe'; id: string } | { type: 'heatmap-ack'; key: string; generation: number; batchId: number } | { type: 'subscribe'; id: string; series: Series } | { type: 'unsubscribe'; id: string } | { type: 'retry'; id: string } | { type: 'online'; online: boolean } | { type: 'diagnostics' } | { type: 'fixture'; rate: number } | { type: 'depth-subscribe'; id: string; bandPercent: number } | { type: 'depth-unsubscribe'; id: string } | { type: 'depth-retry' } | { type: 'footprint-subscribe'; id: string; series: Series; rowPrice: number } | { type: 'footprint-unsubscribe'; id: string } | { type: 'footprint-retry'; id?:string; series?:Series; rowPrice?:number } | { type: 'footprint-ack'; key: string; generation: number; batchId: number };
export type Event = ({historyTrace?:import('../history/trace-contract').TraceContext}) & (import('./execution-ranges').ExecutionHistoryEvent | import('./execution-ranges').ExecutionRangeEvent | import('./aggregation-capability').CapabilityEvent | import('./execution-vwap').SessionVwapBatch | import('../trade-size/protocol').TSizeBatch | {type:'catalogue-update'; update:import('./catalogue').CatalogueUpdate} | import('./cvd-history-owner').CvdHistoryEvent | import('../liquidation-map/model').MapBatch | import('./raw-open-interest').RawOpenInterestEvent | import('../liquidations/protocol').LiquidationBatch | ComparisonEvent | import('./cvd').CvdEvent | import('../effort-result/service').EffortUpdate | import('../effort-result/service').EffortExport | import('../effort-result/service').EffortClaim | {type:'depth-matrix-batch';ids:string[];settings:DepthMatrixSettings;viewport?:DepthMatrixViewport;columns:DepthMatrixColumn[];orderBook?:import('../order-book/projection').OrderBookProjection;emittedAt:number} | TpoEvent | TradeBubbleBatch | import('../ticker/model').TickerBatch | NetPositioningEvent | { type: 'order-wall-batch'; ids:string[]; key:string; generation:number; batchId:number; kind:'snapshot'|'patch'; segments?:OrderWallSegment[]; patches?:OrderWallPatch[]; status:OrderWallStatus } | { type: 'heatmap-batch'; ids: string[]; key: string; generation: number; batchId: number; snapshot: boolean; buckets: LiquidityBucket[]; status: HeatmapStatus } | { type: 'snapshot' | 'patch'; key: string; ids: string[]; candles: Candle[]; removedIds?:Array<number|string>; aggregationDomain?:string;aggregationPosition?:'ordinal'|'execution'; /** Bulk historical import: merge retained bars before one chart setData. */ merge?: boolean; nativeVersion?:import('./native-candle-state').NativeCandleVersion } | { type: 'status'; key: string; ids: string[]; status: Status } | { type: 'depth-status'; ids: string[]; status: DepthStatus } | { type: 'depth-history'; ids: string[]; bandPercent: number; observations: DepthObservation[] } | { type: 'depth-sample'; ids: string[]; observation: DepthObservation } | { type: 'footprint-snapshot' | 'footprint-patch'; key: string; ids: string[]; bars: FootprintBar[]; removedIds?:Array<number|string>; aggregationDomain?:string;aggregationPosition?:'ordinal'|'execution'; retentionOrdinal?:number;retentionOrderKey?:number; analysisSummaries?: FootprintAnalysisSummary[]; retentionStart: number | null; generation: number; batchId: number; status: FootprintStatus } | { type: 'footprint-status'; key: string; ids: string[]; generation: number; batchId: number; status: FootprintStatus; analysisSummaries?: FootprintAnalysisSummary[] } | { type: 'diagnostics'; data: Record<string, unknown> });
export function validSeries(s: unknown): s is Series {
  return canonicalSeries(s) !== null;
}
export function validCandle(c: Candle): boolean {
  return Boolean(c)&&[c.t,c.o,c.h,c.l,c.c,c.v,c.revision].every(Number.isFinite) && Number.isSafeInteger(c.t) && c.t > 0 && c.l > 0 && c.v >= 0 && c.h >= Math.max(c.o,c.c,c.l) && c.l <= Math.min(c.o,c.c)
   &&(c.aggregationId===undefined||typeof c.aggregationId==='string'&&c.aggregationId.length>0&&c.aggregationId.length<=2048)
   &&(c.aggregationCloseMs===undefined||Number.isSafeInteger(c.aggregationCloseMs)&&c.aggregationCloseMs>=c.t)
   &&(c.aggregationOrderKey===undefined||Number.isSafeInteger(c.aggregationOrderKey)&&c.aggregationOrderKey>0&&c.aggregationOrderKey<=EVENT_POSITION_MAX&&typeof c.aggregationId==='string'&&c.aggregationCloseMs!==undefined&&typeof c.aggregationFirstExecution==='string'&&safeExecutionKey(c.aggregationFirstExecution)===c.aggregationOrderKey)
   &&(c.aggregationOrigin===undefined||c.aggregationOrderKey!==undefined&&validAggregationOrigin(c.aggregationOrigin,c.aggregationFirstExecution!))
   &&(c.aggregationOrdinal===undefined||Number.isSafeInteger(c.aggregationOrdinal)&&c.aggregationOrdinal>=0&&c.aggregationOrdinal<Number.MAX_SAFE_INTEGER&&typeof c.aggregationId==='string'&&c.aggregationCloseMs!==undefined);
}
export function validAggregationOrigin(origin:import('../aggregation/range-wire').AggregationOriginPosition,firstExecution:string){
 if(!origin||typeof origin.firstExecution!=='string'||origin.firstExecution.length>2048||typeof firstExecution!=='string')return false;
 const start=safeExecutionKey(origin.firstExecution),first=safeExecutionKey(firstExecution);
 return Object.keys(origin).sort().join(',')==='firstExecution,ordinal'&&Number.isSafeInteger(origin.ordinal)&&origin.ordinal>=0&&start!==null&&first!==null&&start<=first&&origin.firstExecution.slice(0,origin.firstExecution.lastIndexOf(':'))===firstExecution.slice(0,firstExecution.lastIndexOf(':'));
}
function safeExecutionKey(value:string){try{return executionPosition(value);}catch{return null;}}
export function isEventCandle(c:Candle){return c.aggregationOrdinal!==undefined||c.aggregationOrderKey!==undefined;}
/** Native time identities stay byte-for-byte compatible with existing ledgers. */
export function candleIdentity(c:Candle):number|string{return isEventCandle(c)?c.aggregationId!:c.t;}
export function candlePosition(c:Candle):number{return c.aggregationOrderKey??c.aggregationOrdinal??c.t;}
export function candleAxisPosition(c:Candle):number{return c.aggregationOrderKey??(c.aggregationOrdinal===undefined?c.t/1000:c.aggregationOrdinal+1);}
export function compareCandles(a:Candle,b:Candle):number{return candlePosition(a)-candlePosition(b);}
export function validDepthBand(value: unknown): value is number {
  return typeof value === 'number' && depthBandsPercent.includes(value);
}
