import {TSIZE_ID,tsizeSettings} from '../trade-size/settings';
import { parseTimeframeVisibility, allTimeframes, timeframeAllowed, type TimeframeVisibility } from '../settings/timeframe-visibility';
import {LIQUIDATION_MAP_ID,mapSettings} from '../liquidation-map/model';
import { JOURNAL_DEFINITION } from '../journal/indicator';
import { LIQUIDATIONS_ID, liquidationSettings } from '../liquidations/settings';
import { CVD_ID,cvdSettings } from '../feed/cvd';
import { DAILY_VWAP_ID, DEFAULT_DAILY_VWAP, dailyVwapSettings } from './daily-vwap';
import { EFFORT_RESULT_ID, DEFAULT_EFFORT, effortSettings, effortRecord } from '../effort-result/settings';
import { MARKET_CONDITIONS_ID, DEFAULT_CONDITIONS, conditionsSettings } from '../market-conditions/settings';
import { validStudyPins, type StudyPin, type ScriptInputView } from '../scripts/host';
import type { ScriptRecord } from '../scripts/library';
import { DEFAULT_ORDER_WALLS_SETTINGS, ORDER_WALLS_ID, orderWallsSettings } from '../feed/order-walls';
import type { NetPositioningMethod, NetPositioningSide, NetPositioningVenue } from '../feed/net-positioning';
import type { NetPositioningDisplay } from '../chart/net-positioning-layout';
import { DEFAULT_TPO_INDICATOR_SETTINGS, tpoIndicatorSettings } from './tpo-settings';
import { TRADE_BUBBLES_ID, TRADE_BUBBLE_DEFAULT_SETTINGS, tradeBubbleSettings } from '../trade-bubbles/model';
import { INDICATOR_COMPOSITION_SMA_ID, compositionSmaSettings, validateNumericInputs, validatePlotScaleIds } from '../scripts/composition';
import { OPEN_INTEREST_ID, openInterestSettings } from './open-interest-data';
export { ORDER_WALLS_ID } from '../feed/order-walls';

export const INDICATOR_CONFIG_VERSION = 1;
export const FOOTPRINT_ID = 'native.footprint';
export const FOOTPRINT_TOTALS_ID = 'native.footprint-totals';
export const TPO_ID = 'native.tpo';
export const COMPOSITION_SMA_ID = INDICATOR_COMPOSITION_SMA_ID;
export const DEFAULT_FOOTPRINT_TOTALS_ROWS = ['volume', 'bidVolume', 'askVolume', 'delta'] as const;
export const DEFAULT_FOOTPRINT_TOTALS_SETTINGS = {
  rows: [...DEFAULT_FOOTPRINT_TOTALS_ROWS], highlightHighest: false, highlightUtcDayExtremes: true, highlightDeltaFlips: true, showCandleDuration: true,
  deltaFlipTarget: 'delta-cell' as const, deltaFlipLookback: 50, deltaFlipMinimumStrength: 0.25, showDeltaFlipLivePreview: true,
};
export type FootprintTotalsSettings = {
  rows: import('openalgo-charts/profile').FootprintStatRow[]; highlightHighest: boolean; highlightUtcDayExtremes: boolean;
  showCandleDuration: boolean;
  highlightDeltaFlips: boolean; deltaFlipTarget: 'delta-cell' | 'whole-column'; deltaFlipLookback: number;
  deltaFlipMinimumStrength: number; showDeltaFlipLivePreview: boolean;
};
const FOOTPRINT_TOTAL_ROWS: readonly import('openalgo-charts/profile').FootprintStatRow[] = [
  'volume', 'bidVolume', 'askVolume', 'delta', 'minDelta', 'maxDelta', 'deltaPct', 'cvd', 'trades',
];
export function footprintTotalsSettings(value: unknown): FootprintTotalsSettings {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const source = Array.isArray(raw.rows) ? raw.rows : [...DEFAULT_FOOTPRINT_TOTALS_ROWS];
  const rows = FOOTPRINT_TOTAL_ROWS.filter(row => source.includes(row));
  const lookback = typeof raw.deltaFlipLookback === 'number' && Number.isFinite(raw.deltaFlipLookback)
    ? Math.max(20, Math.min(200, Math.trunc(raw.deltaFlipLookback))) : DEFAULT_FOOTPRINT_TOTALS_SETTINGS.deltaFlipLookback;
  const minimum = typeof raw.deltaFlipMinimumStrength === 'number' && Number.isFinite(raw.deltaFlipMinimumStrength)
    && raw.deltaFlipMinimumStrength >= 0 ? raw.deltaFlipMinimumStrength : DEFAULT_FOOTPRINT_TOTALS_SETTINGS.deltaFlipMinimumStrength;
  return {
    rows: rows.length ? rows : [...DEFAULT_FOOTPRINT_TOTALS_ROWS], highlightHighest: raw.highlightHighest === true, highlightUtcDayExtremes: raw.highlightUtcDayExtremes !== false,
    showCandleDuration: raw.showCandleDuration !== false,
    // A missing flag is the legacy saved state. New instances seed the defaults below.
    highlightDeltaFlips: raw.highlightDeltaFlips === true,
    deltaFlipTarget: raw.deltaFlipTarget === 'whole-column' ? 'whole-column' : 'delta-cell',
    deltaFlipLookback: lookback, deltaFlipMinimumStrength: minimum,
    showDeltaFlipLivePreview: raw.showDeltaFlipLivePreview !== false,
  };
}
export const HEATMAP_ID = 'native.orderbook-heatmap';
export const NET_POSITIONING_ID = 'native.net-longs-shorts-estimated';
export const NET_LONGS_ID = 'native.net-longs-estimated';
export const NET_SHORTS_ID = 'native.net-shorts-estimated';
export const NET_POSITIONING_IDS = [NET_POSITIONING_ID] as const;
export const LEGACY_NET_POSITIONING_IDS = [NET_LONGS_ID, NET_SHORTS_ID] as const;
export const NET_POSITIONING_HELP = 'Estimates whether changes in open interest are associated with long-side or short-side activity. Opening and closing intent is not directly observable from these inputs.';
export type NetPositioningLabels = 'auto' | 'hover' | 'off';
export interface NetPositioningBaseSettings {
  method: NetPositioningMethod; venues: NetPositioningVenue[]; display: NetPositioningDisplay; labels: NetPositioningLabels;
  colors?: Partial<Record<NetPositioningVenue, string>>;
}
export interface LegacyNetPositioningSnapshot extends NetPositioningBaseSettings { visible: boolean }
export interface NetPositioningSettings extends NetPositioningBaseSettings, Record<string, unknown> {
  showLongs: boolean; showShorts: boolean; reverseOrder: boolean; cumulative?: boolean;
  /** Original per-side settings kept when a saved pair had conflicting shared options. */
  legacyPreserved?: Partial<Record<NetPositioningSide, LegacyNetPositioningSnapshot>>;
}
function netPositioningBaseSettings(value: unknown): NetPositioningBaseSettings {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const method = raw.method === 'aggressor-flow-oi' ? 'aggressor-flow-oi' : 'price-oi';
  const input = Array.isArray(raw.venues) ? raw.venues : ['binance'];
  const selected = new Set(input.filter((venue): venue is NetPositioningVenue => venue === 'binance' || venue === 'hyperliquid' || venue === 'bybit'));
  const venues = (['binance', 'hyperliquid', 'bybit'] as const).filter(venue => selected.has(venue));
  const rawColors = raw.colors && typeof raw.colors === 'object' && !Array.isArray(raw.colors) ? raw.colors as Record<string, unknown> : {};
  const colors = Object.fromEntries((['binance', 'hyperliquid', 'bybit'] as const).flatMap(venue => {
    const value = rawColors[venue];
    return typeof value === 'string' && /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value) ? [[venue, value]] : [];
  })) as Partial<Record<NetPositioningVenue, string>>;
  return { method, venues: [...venues], display: raw.display === 'grouped' ? 'grouped' : 'stacked', labels: raw.labels === 'hover' || raw.labels === 'off' ? raw.labels : 'auto', ...(Object.keys(colors).length ? { colors } : {}) };
}
export function netPositioningSettings(value: unknown): NetPositioningSettings {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const base = netPositioningBaseSettings(raw);
  const preserved = raw.legacyPreserved && typeof raw.legacyPreserved === 'object' && !Array.isArray(raw.legacyPreserved)
    ? raw.legacyPreserved as Record<string, unknown> : {};
  const legacyPreserved = Object.fromEntries((['longs', 'shorts'] as const).flatMap(side => {
    const item = preserved[side];
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const saved = item as Record<string, unknown>;
    return [[side, { ...netPositioningBaseSettings(saved), visible: saved.visible !== false }]];
  })) as NetPositioningSettings['legacyPreserved'];
  return { ...base, ...(typeof raw.cumulative === 'boolean' ? {cumulative:raw.cumulative} : {}), showLongs: raw.showLongs !== false, showShorts: raw.showShorts !== false, reverseOrder: raw.reverseOrder === true,
    ...(legacyPreserved && Object.keys(legacyPreserved).length ? { legacyPreserved } : {}) };
}
export type Placement = 'price-presentation' | 'overlay' | 'pane' | 'attachment';
export interface SettingField { key: string; label: string; kind: string; defaultValue: unknown;
  /** Optional declarative presentation; UI modules are loaded only when opened. */
  presentation?: Omit<import('../settings/schema').ChartSettingField, 'key' | 'label' | 'defaultValue'>;
}
export interface IndicatorDefinition {
  id: string; name: string; description: string; category: string; implementation: 'builtin' | 'scripted';
  settingsVersion: number; defaults: Record<string, unknown>; settingsSchema: readonly SettingField[];
  placements: readonly Placement[]; dataRequirements: readonly string[]; sourceBinding: 'chart';
  multiplicity: 'single' | 'multiple'; capabilities: { editScript: boolean; duplicate: boolean };
}
export interface IndicatorInstance {
  instanceId: string; definitionId: string; settingsVersion: number; visible: boolean;
  /** Missing in older layouts means enabled. Shared panes use one value grid. */
  priceGrid?: boolean;
  timeframes?: TimeframeVisibility;
  source: { kind: string; [key: string]: unknown }; placement: Placement; settings: Record<string, unknown>;
  /** Stable composition identity; independent of the market-bound `source`. */
  paneId?: string;
  numericInputs?: Record<string, import('../scripts/composition').NumericOutputRef>;
  plotScaleIds?: Record<string, import('openalgo-charts').PriceScaleId>;
  /** Immutable script revision pin. Its settings/visibility are held by the instance. */
  script?: Omit<StudyPin, 'attachmentId' | 'settings' | 'visible'>;
}
export const DEFAULT_FOOTPRINT_VIEW = { displayMode: 'bidask' as const, cellStyle: 'ladder' as const, statsPosition: 'bottom' as const, opacity: .85, showCandle: true, showPoc: true, showValueArea: true, showDiagonalImbalances: true, stackedImbalances: false, imbalanceRatio: 3 as const, imbalanceThreshold: .01 };
export const NATIVE_DEFINITIONS: readonly IndicatorDefinition[] = [
  {id:TSIZE_ID,name:'Trade Size',description:'Trade-size segmented aggressor notional and event counts · selected chart market only',category:'Order Flow',implementation:'builtin',settingsVersion:1,defaults:{...tsizeSettings(undefined)},settingsSchema:[
    {key:'mode',label:'Display mode',kind:'select',defaultValue:'delta'},
    {key:'classification',label:'Trade size classification',kind:'select',defaultValue:'fixed'},
    {key:'boundaries',label:'Custom size boundaries',kind:'native',defaultValue:[...tsizeSettings(undefined).boundaries]},
    {key:'minimum',label:'Minimum displayed notional',kind:'number',defaultValue:50000}],
   placements:['pane'],dataRequirements:['classified-normalized-executions'],sourceBinding:'chart',multiplicity:'single',capabilities:{editScript:false,duplicate:false}},

  JOURNAL_DEFINITION,
  {id:LIQUIDATION_MAP_ID,name:'Liquidation Map',description:'Conditional observed and modelled BTC perpetual exposure with explicit source coverage',category:'Order Flow',implementation:'builtin',settingsVersion:1,defaults:{...mapSettings(undefined)},settingsSchema:[],placements:['overlay'],dataRequirements:['conditional-exposure'],sourceBinding:'chart',multiplicity:'single',capabilities:{editScript:false,duplicate:false}},
  {id:LIQUIDATIONS_ID,name:'Liquidations',description:'Actual reported long/short liquidations · Bybit bankruptcy prices / sampled Binance',category:'Order Flow',implementation:'builtin',settingsVersion:1,defaults:{...liquidationSettings(undefined)},settingsSchema:[],placements:['pane'],dataRequirements:['actual-liquidation-reports'],sourceBinding:'chart',multiplicity:'single',capabilities:{editScript:false,duplicate:false}},
  {id:CVD_ID,name:'Multi-Venue CVD',description:'Executed aggressor-side cumulative volume delta · historical/live · Spot and Perpetual',category:'Order Flow',implementation:'builtin',
   settingsVersion:1,defaults:{...cvdSettings(undefined)},settingsSchema:[{key:'anchor',label:'Reset mode',kind:'select',defaultValue:'daily'},{key:'units',label:'Quantity unit',kind:'select',defaultValue:'btc'}],
   placements:['pane'],dataRequirements:['signed-executions'],sourceBinding:'chart',multiplicity:'single',capabilities:{editScript:false,duplicate:false}},
  {id:OPEN_INTEREST_ID,name:'Open Interest',description:'Perpetual open interest · verified BTC venue levels or selected Lighter reported USD notional · observed coverage',category:'Order Flow',implementation:'builtin',
   settingsVersion:1,defaults:{...openInterestSettings(undefined)},settingsSchema:[{key:'venues',label:'Perpetual venues',kind:'native',defaultValue:['binance','hyperliquid','bybit']}],
   placements:['pane'],dataRequirements:['observed-perpetual-open-interest-levels'],sourceBinding:'chart',multiplicity:'single',capabilities:{editScript:false,duplicate:false}},
  {id:TRADE_BUBBLES_ID,name:'Trade Bubbles',description:'Size-scaled BTCUSDT executions · independent shared-feed overlay',category:'Order Flow',implementation:'builtin',settingsVersion:1,defaults:{...TRADE_BUBBLE_DEFAULT_SETTINGS,tiers:TRADE_BUBBLE_DEFAULT_SETTINGS.tiers.map(tier=>({...tier}))},settingsSchema:[
    {key:'sourceMode',label:'Execution sources',kind:'select',defaultValue:'follow-chart'},
    {key:'minimumNotionalUsdt',label:'Minimum notional (USDT)',kind:'number',defaultValue:100000},
    {key:'side',label:'Aggressor side',kind:'select',defaultValue:'both'},
    {key:'maximumVisible',label:'Maximum visible bubbles',kind:'number',defaultValue:120}],
   placements:['overlay'],dataRequirements:['normalized-executions'],sourceBinding:'chart',multiplicity:'single',capabilities:{editScript:false,duplicate:false}},
  { id: DAILY_VWAP_ID, name: 'Daily VWAP', description: 'UTC daily candle-volume weighted price with deviation bands', category: 'Volume', implementation: 'builtin',
    settingsVersion: 1, defaults: { ...DEFAULT_DAILY_VWAP }, settingsSchema: Object.entries(DEFAULT_DAILY_VWAP).map(([key,value]) => ({key,label:key,kind:typeof value,defaultValue:value})),
    placements: ['overlay'], dataRequirements: ['candles'], sourceBinding: 'chart', multiplicity: 'single', capabilities: {editScript:false,duplicate:false} },
  {id:EFFORT_RESULT_ID,name:'Effort–Result',description:'Persistent directional flow stalls · Binance BTCUSDT USD-M · trade-price proxy',category:'Order Flow',implementation:'builtin',settingsVersion:1,defaults:effortRecord(DEFAULT_EFFORT),settingsSchema:Object.entries(DEFAULT_EFFORT).map(([key,value])=>({key:key==='retentionDays'?key:`${key==='pane'?'presentation':typeof value==='boolean'?'notifications':'calculation'}.${key}`,label:key,kind:typeof value,defaultValue:value})),placements:['overlay','pane'],dataRequirements:['normalized-executions'],sourceBinding:'chart',multiplicity:'single',capabilities:{editScript:false,duplicate:false}},
  { id: MARKET_CONDITIONS_ID, name: 'Market Conditions', description: 'Completed-candle volatility regimes and heuristic tradeability · OHLC only', category: 'Trend', implementation: 'builtin',
    settingsVersion: 1, defaults: { ...DEFAULT_CONDITIONS }, settingsSchema: Object.entries(DEFAULT_CONDITIONS).map(([key,value]) => ({ key, label: key, kind: Array.isArray(value) ? 'multi' : typeof value, defaultValue: value })), placements: ['pane'], dataRequirements: ['candles'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
  { id: FOOTPRINT_ID, name: 'Footprint', description: 'Observed executed bid/ask volume · Binance BTCUSDT and native Lighter session trades', category: 'Order Flow', implementation: 'builtin',
    settingsVersion: 1, defaults: { rowPrice: 25, units: 'btc', view: DEFAULT_FOOTPRINT_VIEW }, settingsSchema: [
      { key: 'rowPrice', label: 'Price level (USDT)', kind: 'number', defaultValue: 25 },
      { key: 'units', label: 'Volume units', kind: 'select', defaultValue: 'btc' },
      ...['displayMode','cellStyle','opacity','showCandle','showPoc','showValueArea','showDiagonalImbalances','stackedImbalances','imbalanceRatio','imbalanceThreshold'].map(key => ({ key: `view.${key}`, label: key, kind: 'native', defaultValue: DEFAULT_FOOTPRINT_VIEW[key as keyof typeof DEFAULT_FOOTPRINT_VIEW] }))],
    placements: ['price-presentation'], dataRequirements: ['executions'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
  { id: FOOTPRINT_TOTALS_ID, name: 'Footprint Totals', description: 'Per-candle footprint statistics on their own time-aligned pane', category: 'Order Flow', implementation: 'builtin',
    settingsVersion: 1, defaults: { ...DEFAULT_FOOTPRINT_TOTALS_SETTINGS }, settingsSchema: [
      { key: 'rows', label: 'Statistics rows', kind: 'multi', defaultValue: [...DEFAULT_FOOTPRINT_TOTALS_ROWS] },
      { key: 'highlightHighest', label: 'Highlight highest value in each row', kind: 'boolean', defaultValue: false },
      { key: 'highlightUtcDayExtremes', label: 'Highlight UTC day high / low', kind: 'boolean', defaultValue: true },
      { key: 'showCandleDuration', label: 'Show TRev candle duration', kind: 'boolean', defaultValue: true },
      { key: 'highlightDeltaFlips', label: 'Highlight delta flips', kind: 'boolean', defaultValue: true },
      { key: 'deltaFlipTarget', label: 'Target', kind: 'select', defaultValue: 'delta-cell' },
      { key: 'deltaFlipLookback', label: 'Reference lookback', kind: 'number', defaultValue: 50 },
      { key: 'deltaFlipMinimumStrength', label: 'Minimum relative strength', kind: 'number', defaultValue: 0.25 },
      { key: 'showDeltaFlipLivePreview', label: 'Show live preview', kind: 'boolean', defaultValue: true }],
    placements: ['pane'], dataRequirements: ['executions'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
  { id: HEATMAP_ID, name: 'Order-book Heatmap', description: 'Observed resting liquidity · Binance BTCUSDT Spot and USD-M Perp', category: 'Order Flow', implementation: 'builtin',
    settingsVersion: 1, defaults: { presentationVersion: 2, rowPrice: 10, bucketMs: 500, mode: 'average', opacity: .55, intensity: 100, minimum: .01, labels: 'auto', bids: true, asks: true },
    settingsSchema: [
      { key: 'rowPrice', label: 'Price row (USDT)', kind: 'number', defaultValue: 10 },
      { key: 'bucketMs', label: 'Time bucket', kind: 'select', defaultValue: 500 },
      { key: 'mode', label: 'Resting quantity', kind: 'select', defaultValue: 'average' },
      ...['opacity', 'intensity', 'minimum'].map(key => ({ key, label: key, kind: 'number', defaultValue: key === 'opacity' ? .55 : key === 'intensity' ? 100 : .01 })),
      { key: 'labels', label: 'Quantity labels', kind: 'select', defaultValue: 'auto' },
      ...['bids', 'asks'].map(key => ({ key, label: `Show ${key}`, kind: 'boolean', defaultValue: true }))],
    placements: ['overlay'], dataRequirements: ['synchronized-book'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
  { id: ORDER_WALLS_ID, name: 'Order Walls', description: 'Observed resting BTC liquidity walls · Binance BTCUSDT Spot and USD-M Perp', category: 'Order Flow', implementation: 'builtin',
    settingsVersion: 2, defaults: { ...DEFAULT_ORDER_WALLS_SETTINGS }, settingsSchema: [
      { key: 'mode', label: 'Detection mode', kind: 'select', defaultValue: 'top-levels' },
      { key: 'topLevels', label: 'Top levels per side', kind: 'number', defaultValue: 8 },
      { key: 'searchRangePercent', label: 'Search range per side (%)', kind: 'number', defaultValue: 10 },
      ...['minimumNotionalEnabled','highContrast','visibleRangeOnly','strengthThickness'].map(key=>({ key, label:key, kind:'boolean', defaultValue:DEFAULT_ORDER_WALLS_SETTINGS[key as keyof typeof DEFAULT_ORDER_WALLS_SETTINGS] })),
      { key: 'method', label: 'Detection', kind: 'select', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.method },
      { key: 'relativePercentile', label: 'Relative percentile', kind: 'number', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.relativePercentile },
      { key: 'relativeFloorUsd', label: 'Relative USD floor', kind: 'number', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.relativeFloorUsd },
      { key: 'thresholdUsd', label: 'Absolute notional (USD)', kind: 'number', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.thresholdUsd },
      { key: 'aggregation', label: 'Price aggregation', kind: 'select', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.aggregation },
      { key: 'colorMode', label: 'Wall colour', kind: 'select', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.colorMode },
      { key: 'thicknessPx', label: 'Line thickness (px)', kind: 'number', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.thicknessPx },
      { key: 'opacity', label: 'Opacity', kind: 'number', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.opacity },
      { key: 'showHistory', label: 'Show historical walls', kind: 'boolean', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.showHistory },
      { key: 'exitRatio', label: 'Exit threshold ratio', kind: 'number', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.exitRatio },
      { key: 'minDurationMs', label: 'Minimum confirmation (ms)', kind: 'number', defaultValue: DEFAULT_ORDER_WALLS_SETTINGS.minDurationMs }],
    placements: ['overlay'], dataRequirements: ['order-book-history'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
  { id: TPO_ID, name: 'TPO Profile', description: 'Time-price opportunities by day, week, month or Market Pulse session, with opening ranges and naked levels from 1-minute candles', category: 'Volume', implementation: 'builtin',
    settingsVersion: 1, defaults: { ...DEFAULT_TPO_INDICATOR_SETTINGS }, settingsSchema: [
      { key: 'bracketMinutes', label: 'Bracket duration', kind: 'select', defaultValue: 30 },
      { key: 'rowTicks', label: 'Row size in exchange ticks', kind: 'native', defaultValue: 'auto' },
      { key: 'valueAreaPercent', label: 'Value area (%)', kind: 'number', defaultValue: 70 },
      { key: 'openingRangeMinutes', label: 'Opening range (minutes)', kind: 'number', defaultValue: 30 },
      { key: 'initialBalanceMinutes', label: 'Initial balance (minutes)', kind: 'number', defaultValue: 60 },
      { key: 'nakedDays', label: 'Naked level history (days)', kind: 'number', defaultValue: 90 }],
    placements: ['overlay'], dataRequirements: ['1-minute-candle-history'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
  { id: NET_POSITIONING_ID, name: 'Net Longs & Shorts', description: NET_POSITIONING_HELP, category: 'Order Flow', implementation: 'builtin',
    settingsVersion: 1, defaults: { method: 'price-oi', venues: ['binance'], display: 'stacked', labels: 'auto', showLongs: true, showShorts: true, reverseOrder: false }, settingsSchema: [
      { key: 'method', label: 'Estimation inputs', kind: 'select', defaultValue: 'price-oi' },
      { key: 'display', label: 'Display', kind: 'select', defaultValue: 'stacked' },
      { key: 'labels', label: 'Value labels', kind: 'select', defaultValue: 'auto' },
      { key: 'cumulative', label: 'Cumulative bars', kind: 'boolean', defaultValue: true },
      { key: 'showLongs', label: 'Show Longs', kind: 'boolean', defaultValue: true },
      { key: 'showShorts', label: 'Show Shorts', kind: 'boolean', defaultValue: true },
      { key: 'reverseOrder', label: 'Reverse order', kind: 'boolean', defaultValue: false }],
    placements: ['pane'], dataRequirements: ['recorded-open-interest-intervals'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
  { id: COMPOSITION_SMA_ID, name: 'SMA', description: 'Full-window simple moving average of a declared numeric indicator output', category: 'Volume', implementation: 'builtin',
    settingsVersion: 1, defaults: { length: 20, color: '#63c7b2' }, settingsSchema: [
      { key: 'source', label: 'Input', kind: 'indicator-output', defaultValue: null },
      { key: 'length', label: 'Length', kind: 'number', defaultValue: 20 },
      { key: 'color', label: 'Line colour', kind: 'color', defaultValue: '#63c7b2' }],
    placements: ['overlay', 'pane'], dataRequirements: ['indicator-output:chart-candles-v1'], sourceBinding: 'chart', multiplicity: 'multiple', capabilities: { editScript: false, duplicate: true } },
];
const LEGACY_NET_POSITIONING_DEFINITIONS: readonly IndicatorDefinition[] = [
  { id: NET_LONGS_ID, name: 'Net Longs — Estimated', description: NET_POSITIONING_HELP, category: 'Order Flow', implementation: 'builtin',
    settingsVersion: 1, defaults: { method: 'price-oi', venues: ['binance'], display: 'stacked', labels: 'auto' }, settingsSchema: [], placements: ['pane'],
    dataRequirements: ['recorded-open-interest-intervals'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
  { id: NET_SHORTS_ID, name: 'Net Shorts — Estimated', description: NET_POSITIONING_HELP, category: 'Order Flow', implementation: 'builtin',
    settingsVersion: 1, defaults: { method: 'price-oi', venues: ['binance'], display: 'stacked', labels: 'auto' }, settingsSchema: [], placements: ['pane'],
    dataRequirements: ['recorded-open-interest-intervals'], sourceBinding: 'chart', multiplicity: 'single', capabilities: { editScript: false, duplicate: false } },
];
export function scriptDefinition(record: ScriptRecord, inputs: readonly ScriptInputView[] = []): IndicatorDefinition {
  const revision = record.revisions.find(r => r.id === record.currentRevision);
  const depth = revision?.declaredCapabilities.includes('iqterminal.depth.series.v1');
  return { id: `script:${record.id}`, name: record.title, description: record.description,
    category: !record.builtin ? 'My Scripts' : depth ? 'Order Flow' : record.id === 'builtin.volume-histogram' ? 'Volume' : 'Trend',
    implementation: 'scripted', settingsVersion: 1, defaults: Object.fromEntries(inputs.map(input => [input.key, input.defaultValue])), settingsSchema: inputs,
    placements: ['overlay', 'pane'], dataRequirements: depth ? ['candles', 'depth-series'] : ['candles'], sourceBinding: 'chart',
    multiplicity: 'multiple', capabilities: { editScript: true, duplicate: true } };
}
export function nativeDefinition(id: string) { return NATIVE_DEFINITIONS.find(d => d.id === id) ?? LEGACY_NET_POSITIONING_DEFINITIONS.find(d => d.id === id); }
export function scriptInstance(pin: StudyPin): IndicatorInstance {
  const { attachmentId, settings, visible, paneId, numericInputs, plotScaleIds, ...script } = pin;
  return { instanceId: attachmentId, definitionId: `script:${pin.scriptId}`, settingsVersion: 1, visible, source: { kind: 'chart' }, placement: pin.placement ?? 'overlay', settings,
    ...(paneId ? { paneId } : {}), ...(numericInputs ? { numericInputs: validateNumericInputs(numericInputs) } : {}),
    ...(plotScaleIds ? { plotScaleIds: validatePlotScaleIds(plotScaleIds) } : {}), script };
}
export function studyPins(instances: readonly IndicatorInstance[]): StudyPin[] {
  return validStudyPins(instances.filter(i => i.settingsVersion === 1 && i.source.kind === 'chart' && i.script && i.definitionId === `script:${i.script.scriptId}`).map(i => ({ ...i.script, attachmentId: i.instanceId, settings: i.settings, visible: i.visible,
    ...(i.paneId ? { paneId: i.paneId } : {}), ...(i.numericInputs ? { numericInputs: validateNumericInputs(i.numericInputs) } : {}),
    ...(i.plotScaleIds ? { plotScaleIds: validatePlotScaleIds(i.plotScaleIds) } : {}) })));
}
export function nativeInstance(id: string, settings: Record<string, unknown>, visible = true, options: { instanceId?: string; placement?: Placement; paneId?: string; numericInputs?: unknown; plotScaleIds?: unknown } = {}): IndicatorInstance {
  const placement = options.placement ?? (id === FOOTPRINT_ID ? 'price-presentation' : id === LIQUIDATIONS_ID || id === TSIZE_ID || id === CVD_ID || id === OPEN_INTEREST_ID || id === FOOTPRINT_TOTALS_ID || id === MARKET_CONDITIONS_ID || NET_POSITIONING_IDS.includes(id as typeof NET_POSITIONING_IDS[number]) || LEGACY_NET_POSITIONING_IDS.includes(id as typeof LEGACY_NET_POSITIONING_IDS[number]) ? 'pane' : 'overlay');
  return { instanceId: options.instanceId ?? (id === COMPOSITION_SMA_ID ? `sma-${crypto.randomUUID()}` : id), definitionId: id, settingsVersion: 1, visible, source: { kind: 'chart' }, placement, settings,
    ...(options.paneId ? { paneId: options.paneId } : {}),
    ...(options.numericInputs ? { numericInputs: validateNumericInputs(options.numericInputs) } : {}),
    ...(options.plotScaleIds ? { plotScaleIds: validatePlotScaleIds(options.plotScaleIds) } : {}) };
}
/** Bounded plain configuration. Unknown definitions and future settings versions remain recoverable. */
export function validateInstances(value: unknown): IndicatorInstance[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>(), singletons = new Set<string>();
  const result: IndicatorInstance[] = [];
  for (const raw of value.slice(0, 24)) {
    if (!raw || typeof raw !== 'object' || typeof raw.instanceId !== 'string' || !raw.instanceId || raw.instanceId.length > 120
      || typeof raw.definitionId !== 'string' || raw.definitionId.length > 160 || !Number.isInteger(raw.settingsVersion) || raw.settingsVersion < 1
      || !raw.settings || typeof raw.settings !== 'object' || Array.isArray(raw.settings) || ids.has(raw.instanceId)) continue;
    const definition = nativeDefinition(raw.definitionId);
    if (definition?.multiplicity === 'single' && singletons.has(definition.id)) continue;
    let copy: IndicatorInstance;
    try { const json = JSON.stringify(raw); if (json.length > 12000) continue; copy = JSON.parse(json); } catch { continue; }
    if (typeof raw.priceGrid !== 'boolean') delete copy.priceGrid;
    if (raw.timeframes !== undefined) {
      try { copy.timeframes = parseTimeframeVisibility(raw.timeframes); }
      catch { const closed = allTimeframes(); for (const range of Object.values(closed.groups)) range.enabled = false;closed.trendReversal=false; copy.timeframes = closed; }
    }
    copy.visible = raw.visible !== false; copy.source = raw.source && typeof raw.source === 'object' && typeof raw.source.kind === 'string' ? copy.source : { kind: 'chart' };
    copy.placement = definition?.placements.includes(raw.placement as Placement) ? raw.placement as Placement
      : definition?.placements[0] ?? (['overlay','pane','attachment','price-presentation'].includes(raw.placement) ? raw.placement : 'overlay');
    if (typeof raw.paneId === 'string' && raw.paneId.length > 0 && raw.paneId.length <= 120) copy.paneId = raw.paneId; else delete copy.paneId;
    if (raw.numericInputs && typeof raw.numericInputs === 'object' && !Array.isArray(raw.numericInputs)) copy.numericInputs = validateNumericInputs(raw.numericInputs); else delete copy.numericInputs;
    if (raw.plotScaleIds && typeof raw.plotScaleIds === 'object' && !Array.isArray(raw.plotScaleIds)) copy.plotScaleIds = validatePlotScaleIds(raw.plotScaleIds); else delete copy.plotScaleIds;
    // R1 stored the chosen source scale in both the reference and the plot
    // assignment. Keep that legacy presentation hint on the SMA plot before
    // normalizing the input reference to a scale-independent calculation link.
    if (copy.definitionId === COMPOSITION_SMA_ID && !copy.plotScaleIds?.p0
      && raw.numericInputs && typeof raw.numericInputs === 'object' && !Array.isArray(raw.numericInputs)) {
      const legacySource = (raw.numericInputs as Record<string, unknown>).source;
      const legacyScaleId = legacySource && typeof legacySource === 'object' && !Array.isArray(legacySource)
        ? (legacySource as Record<string, unknown>).scaleId : undefined;
      const sourceScale = validatePlotScaleIds({ p0: legacyScaleId }).p0;
      if (sourceScale) copy.plotScaleIds = { ...copy.plotScaleIds, p0: sourceScale };
    }
    if (copy.definitionId === COMPOSITION_SMA_ID && copy.settingsVersion === 1) copy.settings = { ...compositionSmaSettings(copy.settings) };
    if (copy.definitionId === EFFORT_RESULT_ID && copy.settingsVersion === 1) copy.settings = effortRecord(effortSettings(copy.settings));
    if (copy.definitionId === MARKET_CONDITIONS_ID && copy.settingsVersion === 1) copy.settings = { ...conditionsSettings(copy.settings) };
    if (copy.definitionId === ORDER_WALLS_ID && [1,2].includes(copy.settingsVersion)) { copy.settings = { ...orderWallsSettings(copy.settingsVersion === 1 && !('mode' in copy.settings) ? { ...copy.settings, mode: 'threshold' } : copy.settings) }; copy.settingsVersion = 2; }
    if (copy.definitionId === FOOTPRINT_TOTALS_ID && copy.settingsVersion === 1) copy.settings = { ...footprintTotalsSettings(copy.settings) };
    if(copy.definitionId===LIQUIDATION_MAP_ID&&copy.settingsVersion===1)copy.settings={...mapSettings(copy.settings)};
    if (copy.definitionId === LIQUIDATIONS_ID && copy.settingsVersion === 1) copy.settings = {...liquidationSettings(copy.settings)};
    if (copy.definitionId === TSIZE_ID && copy.settingsVersion === 1) copy.settings = { ...tsizeSettings(copy.settings) };
    if (copy.definitionId === CVD_ID && copy.settingsVersion === 1) copy.settings = { ...cvdSettings(copy.settings) };
    if (copy.definitionId === OPEN_INTEREST_ID && copy.settingsVersion === 1) copy.settings = { ...openInterestSettings(copy.settings) };
    if (copy.definitionId === TRADE_BUBBLES_ID && copy.settingsVersion === 1) copy.settings = { ...tradeBubbleSettings(copy.settings) };
    if (copy.definitionId === DAILY_VWAP_ID && copy.settingsVersion === 1) copy.settings = { ...dailyVwapSettings(copy.settings) };
    if (copy.definitionId === TPO_ID && copy.settingsVersion === 1) copy.settings = { ...tpoIndicatorSettings(copy.settings) };
    if (NET_POSITIONING_IDS.includes(copy.definitionId as typeof NET_POSITIONING_IDS[number]) && copy.settingsVersion === 1) copy.settings = { ...netPositioningSettings(copy.settings) };
    else if (LEGACY_NET_POSITIONING_IDS.includes(copy.definitionId as typeof LEGACY_NET_POSITIONING_IDS[number]) && copy.settingsVersion === 1) copy.settings = { ...netPositioningBaseSettings(copy.settings) };
    if (raw.definitionId.startsWith('script:')) {
      const pin = studyPins([{ ...copy, source: { kind: 'chart' }, settingsVersion: 1 }])[0];
      if (pin) copy = { ...scriptInstance(pin), settingsVersion: raw.settingsVersion, placement: copy.placement, source: copy.source, ...(typeof copy.priceGrid === 'boolean' ? { priceGrid: copy.priceGrid } : {}), ...(copy.timeframes ? { timeframes: copy.timeframes } : {}) };
    }
    ids.add(copy.instanceId); if (definition?.multiplicity === 'single') singletons.add(definition.id); result.push(copy);
  }
  return mergeLegacyNetPositioning(result);
}

function mergeLegacyNetPositioning(instances: IndicatorInstance[]): IndicatorInstance[] {
  const legacy = instances.filter(instance => LEGACY_NET_POSITIONING_IDS.includes(instance.definitionId as typeof LEGACY_NET_POSITIONING_IDS[number])
    && instance.settingsVersion === 1 && instance.source.kind === 'chart');
  if (!legacy.length) return instances;
  const longs = legacy.find(instance => instance.definitionId === NET_LONGS_ID);
  const shorts = legacy.find(instance => instance.definitionId === NET_SHORTS_ID);
  const existing = instances.find(instance => instance.definitionId === NET_POSITIONING_ID && instance.settingsVersion === 1);
  const snapshots = {
    ...(longs ? { longs: { ...netPositioningBaseSettings(longs.settings), visible: longs.visible } } : {}),
    ...(shorts ? { shorts: { ...netPositioningBaseSettings(shorts.settings), visible: shorts.visible } } : {}),
  } satisfies Partial<Record<NetPositioningSide, LegacyNetPositioningSnapshot>>;
  const remaining = instances.filter(instance => !legacy.includes(instance));

  if (existing) {
    const settings = netPositioningSettings(existing.settings);
    const merged = { ...settings, legacyPreserved: { ...settings.legacyPreserved, ...snapshots } };
    return remaining.map(instance => instance === existing ? { ...existing, settings: netPositioningSettings(merged) } : instance);
  }

  const longsSettings = longs ? netPositioningBaseSettings(longs.settings) : null;
  const shortsSettings = shorts ? netPositioningBaseSettings(shorts.settings) : null;
  const preferred = longsSettings ?? shortsSettings ?? netPositioningBaseSettings(undefined);
  const venues = (['binance', 'hyperliquid', 'bybit'] as const).filter(venue =>
    Boolean(longsSettings?.venues.includes(venue) || shortsSettings?.venues.includes(venue)));
  const sharedConflict = Boolean(longsSettings && shortsSettings && JSON.stringify(longsSettings) !== JSON.stringify(shortsSettings));
  const settings = netPositioningSettings({
    ...preferred,
    venues,
    colors: { ...shortsSettings?.colors, ...longsSettings?.colors },
    showLongs: Boolean(longs?.visible),
    showShorts: Boolean(shorts?.visible),
    reverseOrder: false,
    ...(sharedConflict ? { legacyPreserved: snapshots } : {}),
  });
  const firstLegacy = Math.min(...legacy.map(instance => instances.indexOf(instance)));
  const combined: IndicatorInstance = {
    instanceId: NET_POSITIONING_ID,
    definitionId: NET_POSITIONING_ID,
    settingsVersion: 1,
    visible: Boolean(longs?.visible || shorts?.visible),
    source: { kind: 'chart' },
    placement: 'pane',
    settings,
    ...((longs?.priceGrid !== undefined || shorts?.priceGrid !== undefined) ? { priceGrid: longs?.priceGrid ?? shorts?.priceGrid } : {}),
  };
  const insertion = instances.slice(0, firstLegacy).filter(instance => !legacy.includes(instance));
  const tail = instances.slice(firstLegacy + 1).filter(instance => !legacy.includes(instance));
  return [...insertion, combined, ...tail.filter(instance => remaining.includes(instance))];
}
export function migrateIndicators(source: Record<string, unknown>, legacy: {
  type: string; rowPrice: number; footprintUnits: string; footprint: unknown; heatmap: { enabled: boolean }; studies: StudyPin[];
}): IndicatorInstance[] {
  // Presence is authoritative even for an empty array: removed natives must never return on reload.
  if (Array.isArray(source.indicators)) return validateInstances(source.indicators);
  const result = legacy.studies.map(scriptInstance);
  if (legacy.type === 'footprint') result.unshift(nativeInstance(FOOTPRINT_ID, { rowPrice: legacy.rowPrice, units: legacy.footprintUnits, view: legacy.footprint }));
  if (legacy.heatmap.enabled) result.push(nativeInstance(HEATMAP_ID, { ...legacy.heatmap }));
  return result;
}
/** Script host stays authoritative for successful applies, including editor operations. */
export function withStudyPins(instances: readonly IndicatorInstance[], pins: StudyPin[]) {
  const native = instances.filter(i => !i.definitionId.startsWith('script:') || i.settingsVersion !== 1 || i.source.kind !== 'chart' || !studyPins([i]).length);
  return validateInstances([...native, ...pins.map(pin => { const instance = scriptInstance(pin), previous = instances.find(item => item.instanceId === instance.instanceId); return { ...instance, ...(typeof previous?.priceGrid === 'boolean' ? { priceGrid: previous.priceGrid } : {}), ...(previous?.timeframes ? { timeframes: previous.timeframes } : {}) }; })]);
}

/** Runtime handles never enter saved configuration. Existing hosts own all calculations/resources. */
export interface IndicatorHandle {
  updateSettings(settings: Record<string, unknown>): void | Promise<void>;
  setVisible(visible: boolean): void;
  dispose(): void;
}
export class IndicatorLifecycle {
  private handles = new Map<string, { instance: IndicatorInstance; handle: IndicatorHandle }>();
  constructor(private create: (instance: IndicatorInstance) => IndicatorHandle | undefined, private failed: (instance: IndicatorInstance, error: unknown) => void = () => {}) {}
  reconcile(instances: readonly IndicatorInstance[]) {
    const wanted = new Set(instances.map(i => i.instanceId));
    for (const [id, item] of this.handles) if (!wanted.has(id)) { this.handles.delete(id); try { item.handle.dispose(); } catch (error) { this.failed(item.instance, error); } }
    for (const instance of instances) {
      try {
      let old = this.handles.get(instance.instanceId);
      if (old && (old.instance.definitionId !== instance.definitionId || old.instance.settingsVersion !== instance.settingsVersion || JSON.stringify(old.instance.source) !== JSON.stringify(instance.source))) {
        this.handles.delete(instance.instanceId); old.handle.dispose(); old = undefined;
      }
      if (!old) { const handle = this.create(instance); if (handle) this.handles.set(instance.instanceId, { instance, handle }); }
      else {
        const previous = old.instance; old.instance = instance;
        if (JSON.stringify(previous.settings) !== JSON.stringify(instance.settings)) Promise.resolve(old.handle.updateSettings(instance.settings)).catch(error => this.failed(instance, error));
        if (previous.visible !== instance.visible) old.handle.setVisible(instance.visible);
        old.instance = instance;
      }
      } catch (error) { this.failed(instance, error); }
    }
  }
  dispose() { for (const item of this.handles.values()) { try { item.handle.dispose(); } catch (error) { this.failed(item.instance,error); } } this.handles.clear(); }
}

/** Runtime visibility never rewrites the user's manual state or persistent identity. */
export function indicatorTimeframeAllowed(instance: IndicatorInstance, interval: import('../settings/timeframe-visibility').VisibilityInterval): boolean {
  return timeframeAllowed(instance.timeframes, interval);
}
export function effectiveIndicator(instance: IndicatorInstance, interval: import('../settings/timeframe-visibility').VisibilityInterval): IndicatorInstance {
  return instance.visible && !indicatorTimeframeAllowed(instance, interval) ? { ...instance, visible: false } : instance;
}
