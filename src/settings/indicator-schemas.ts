import { materializedHeatmapEnabled } from '../liquidation-map/feature';
import { heatmapSettings } from '../feed/heatmap-model';
import { mapSettings, MAP_VENUES } from '../liquidation-map/model';
import { effortSettings, DEFAULT_EFFORT } from '../effort-result/settings';
import { tpoSettingGroups } from '../indicators/tpo-fields';
import { tpoIndicatorSettings, DEFAULT_TPO_INDICATOR_SETTINGS } from '../indicators/tpo-settings';
import { orderWallsSettings, DEFAULT_ORDER_WALLS_SETTINGS } from '../feed/order-walls';
import { netPositioningSettings } from '../indicators/model';
import { DEFAULT_DAILY_VWAP, dailyVwapSettings } from '../indicators/daily-vwap';
import { DEFAULT_FOOTPRINT_TOTALS_SETTINGS, footprintTotalsSettings } from '../indicators/model';
import type { ChartSettingField, SettingsValues } from './schema';
const field = (key: string, label: string, kind: ChartSettingField['kind'], tab: ChartSettingField['tab'], impact: ChartSettingField['impact'], extra: Partial<ChartSettingField> = {}): ChartSettingField => ({ key, label, kind, tab, impact, ...extra });
export const dailyVwapFields: readonly ChartSettingField[] = [
  field('source', 'Price source', 'select', 'Inputs', 'compute', { options: [{ value: 'hlc3', label: 'HLC3 · typical price' }, { value: 'hl2', label: 'HL2 · midpoint' }, { value: 'close', label: 'Close' }] }),
  field('multiplier', 'Band multiplier (standard deviations)', 'number', 'Inputs', 'compute', { min: .1, max: 5, step: .1 }),
  field('lineColor', 'VWAP colour', 'color', 'Style', 'render', { section: 'VWAP line' }),
  field('lineWidth', 'VWAP line width', 'number', 'Style', 'render', { min: 1, max: 3, integer: true, section: 'VWAP line' }),
  field('bands', 'Show first deviation zone (±1×)', 'boolean', 'Style', 'render', { section: 'Deviation zones' }),
  field('secondDeviation', 'Show second deviation zone (±2×)', 'boolean', 'Style', 'render', { section: 'Deviation zones' }),
  field('thirdDeviation', 'Show third deviation zone (±3×)', 'boolean', 'Style', 'render', { section: 'Deviation zones' }),
  field('bandColor', 'Band colour', 'color', 'Style', 'render', { section: 'Deviation zones' }),
  field('fillOpacity', 'Band fill opacity', 'number', 'Style', 'render', { min: 0, max: .3, step: .01, section: 'Deviation zones' }),
  field('nakedGaps', 'Show naked previous VWAP gaps', 'boolean', 'Style', 'render'),
  field('readout', 'Show time above/below readout', 'boolean', 'Text', 'render'),
];
export const footprintTotalsFields: readonly ChartSettingField[] = [
  field('deltaFlipLookback', 'Reference lookback', 'number', 'Inputs', 'compute', { min: 20, max: 200, integer: true }),
  field('deltaFlipMinimumStrength', 'Minimum relative strength', 'number', 'Inputs', 'compute', { min: 0 }),
  field('rows', 'Statistics rows', 'multiselect', 'Style', 'render', { options: [
    ['volume', 'Volume'], ['bidVolume', 'Bid volume'], ['askVolume', 'Ask volume'], ['delta', 'Delta'], ['minDelta', 'Minimum running delta'], ['maxDelta', 'Maximum running delta'], ['deltaPct', 'Delta percentage'], ['cvd', 'Cumulative delta'], ['trades', 'Trades'],
  ].map(([value, label]) => ({ value: value!, label: label! })), validate: value => !Array.isArray(value) || !value.length ? 'Select at least one statistics row.' : undefined }),
  field('highlightHighest', 'Highlight highest value in each row', 'boolean', 'Style', 'render'),
  field('highlightUtcDayExtremes', 'Highlight UTC day high / low', 'boolean', 'Style', 'render', { tooltip: 'Total Volume cells: green for the first bar at the UTC day high, red for the low. Uses loaded observations; execution-based candles retain actual UTC days. Updates live.', enabled: values => Array.isArray(values.rows) && values.rows.includes('volume') }),
  field('showCandleDuration', 'Show TRev candle duration', 'boolean', 'Style', 'render', { tooltip: 'Shows elapsed time from the first to last execution for Trend Reversal candles. It is hidden on time-based charts and uses no additional market data.' }),
  field('highlightDeltaFlips', 'Highlight delta flips', 'boolean', 'Style', 'render', { section: 'Delta flip highlight' }),
  field('deltaFlipTarget', 'Delta flip target', 'select', 'Style', 'render', { section: 'Delta flip highlight', options: [{ value: 'delta-cell', label: 'Delta cell' }, { value: 'whole-column', label: 'Whole column' }], enabled: values => values.highlightDeltaFlips === true }),
  field('showDeltaFlipLivePreview', 'Show live preview', 'boolean', 'Style', 'render', { section: 'Delta flip highlight', enabled: values => values.highlightDeltaFlips === true }),
];
export function representativeIndicatorSchema(id: string): { fields: readonly ChartSettingField[]; defaults: SettingsValues; normalize: (values: SettingsValues) => SettingsValues; help: string } | undefined {
  if (id === 'native.orderbook-heatmap') return { fields: heatmapFields, defaults: { ...heatmapSettings(undefined) }, normalize: values => ({ ...heatmapSettings(values) }), help: 'Recorded resting liquidity. Price resolution changes collection; visual settings preserve data. Quantity units follow the chart currency setting.' };
  if (id === 'native.liquidation-map') return { fields: liquidationMapFields.filter(field => !materializedHeatmapEnabled || field.key !== 'lookback'), defaults: { ...mapSettings(undefined) }, normalize: values => ({ ...mapSettings(values) }), help: 'Conditional exposure. Observed coverage is a subset. Model scenarios are uncalibrated; cross margin and unknown collateral remain unresolved.' };
  if (id === 'native.effort-result') return { fields: effortFields, defaults: { ...DEFAULT_EFFORT }, normalize: values => ({ ...effortSettings(values) }), help: '30-second directional flow stalls. Requires 500 valid reference windows. Observations, not trade recommendations.' };
  if (id === 'native.tpo') return { fields: tpoFields, defaults: tpoValues({ ...DEFAULT_TPO_INDICATOR_SETTINGS }), normalize: tpoValues, help: 'Daily, weekly and monthly boundaries use UTC. Asian, London and New York follow Market Pulse’s TSE, LSE and NYSE calendars, including DST, holidays and Tokyo’s lunch break. Missing source periods and unverified calendars remain unknown.' };
  if (id === 'native.order-walls') return { fields: orderWallsFields, defaults: { ...DEFAULT_ORDER_WALLS_SETTINGS }, normalize: values => ({ ...orderWallsSettings(values) }), help: 'Top Levels ranks observed bids and asks independently by quote notional. Partial scope means observed Top N only. Rank exits are not order removals. Visual settings preserve recorded history.' };
  if (['native.net-longs-shorts-estimated', 'native.net-longs-estimated', 'native.net-shorts-estimated'].includes(id)) return { fields: netPositioningFields, defaults: { ...netPositioningSettings(undefined), cumulative: true }, normalize: values => ({ ...netPositioningSettings(values), cumulative: values.cumulative !== false }), help: 'Estimated changes, not actual position inventory. Missing intervals remain unknown. The estimate cannot distinguish opened from closed positions.' };
  if (id === 'native.daily-vwap') return { fields: dailyVwapFields, defaults: { ...DEFAULT_DAILY_VWAP }, normalize: values => ({ ...dailyVwapSettings(values) }), help: 'Resets at 00:00 UTC. Candle-volume weighted; loaded history can be partial. Deviation uses volume-weighted population standard deviation. Naked gaps end on a price touch. Time above/below uses observed candle time; equal closes are neutral and missing intervals are excluded.' };
  if (id === 'native.footprint-totals') return { fields: footprintTotalsFields, defaults: structuredClone(DEFAULT_FOOTPRINT_TOTALS_SETTINGS), normalize: values => ({ ...footprintTotalsSettings(values) }), help: 'Delta flip strength compares the smaller absolute delta in the pair with the preceding median; the pair is excluded. This is relative size, not confidence. Totals follow the effective Footprint currency. Enable the Delta row to see a Delta cell highlight.' };
}

const tpoDataKeys = new Set(['period', 'bracketMinutes', 'rowTicks', 'tickSize', 'valueAreaPercent', 'openingRangeMinutes', 'initialBalanceMinutes', 'nakedDays']);
const tpoTextKeys = new Set(['profileMode', 'nakedLabels']);
function tpoValues(values: SettingsValues): SettingsValues { const normalized = tpoIndicatorSettings({ ...values, rowTicks: values.rowTicks === 'auto' ? 'auto' : Number(values.rowTicks) }); return { ...normalized }; }
export const tpoFields: readonly ChartSettingField[] = tpoSettingGroups.flatMap(group => group.fields.map(item => ({
  ...item, kind: item.kind === 'checkbox' ? 'boolean' as const : item.kind,
  tab: tpoDataKeys.has(item.key) ? 'Inputs' as const : tpoTextKeys.has(item.key) ? 'Text' as const : 'Style' as const,
  section: group.title, impact: tpoDataKeys.has(item.key) ? 'data' as const : 'render' as const,
  step: item.step === 'any' ? undefined : item.step ? Number(item.step) : undefined,
  options: item.options?.map(([value, label]) => ({ value: item.key === 'bracketMinutes' ? Number(value) : value, label })),
  ...(item.key === 'rowTicks' ? { kind: 'custom' as const, custom: (value: unknown, changed: () => void) => {
    const input = document.createElement('input'); input.type = 'text'; input.setAttribute('aria-label', item.label);
    input.addEventListener('input', changed); const write = (next: unknown) => { input.value = String(next); }; write(value);
    return { element: input, write, read: () => input.value === 'auto' ? 'auto' : Number(input.value), disable: (disabled: boolean) => { input.disabled = disabled; } };
  }, validate: (value: unknown) => value === 'auto' || typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 1_000_000 ? undefined : 'Enter auto or a whole number from 1 to 1,000,000.' } : {}),
})));
const select = (key: string, label: string, tab: ChartSettingField['tab'], impact: ChartSettingField['impact'], choices: readonly (string | number)[], extra: Partial<ChartSettingField> = {}) => field(key, label, 'select', tab, impact, { options: choices.map(value => ({ value, label: String(value) })), ...extra });
const number = (key: string, label: string, tab: ChartSettingField['tab'], impact: ChartSettingField['impact'], min: number, max: number, extra: Partial<ChartSettingField> = {}) => field(key, label, 'number', tab, impact, { min, max, ...extra });
const bool = (key: string, label: string, tab: ChartSettingField['tab'] = 'Style', impact: ChartSettingField['impact'] = 'render', extra: Partial<ChartSettingField> = {}) => field(key, label, 'boolean', tab, impact, extra);
const top = { section: 'Detection', visible: (values: Readonly<SettingsValues>) => values.mode === 'top-levels' };
const threshold = { section: 'Detection', visible: (values: Readonly<SettingsValues>) => values.mode === 'threshold' };
export const orderWallsFields: readonly ChartSettingField[] = [
  select('mode', 'Detection mode', 'Inputs', 'data', ['top-levels', 'threshold'], { section: 'Detection' }),
  number('topLevels', 'Top levels per side', 'Inputs', 'data', 1, 10, { ...top, integer: true }),
  number('searchRangePercent', 'Search range per side (%)', 'Inputs', 'data', .01, 10, top),
  bool('minimumNotionalEnabled', 'Minimum notional filter', 'Inputs', 'data', top),
  number('minimumNotionalUsd', 'Minimum notional (USD)', 'Inputs', 'data', 0, 1e12, { ...top, enabled: values => values.minimumNotionalEnabled === true }),
  select('method', 'Detection', 'Inputs', 'data', ['relative', 'absolute'], threshold),
  number('relativePercentile', 'Relative percentile', 'Inputs', 'data', 50, 99.9, { ...threshold, visible: values => values.mode === 'threshold' && values.method === 'relative' }),
  number('relativeFloorUsd', 'Relative USD floor', 'Inputs', 'data', 1, 1e12, { ...threshold, visible: values => values.mode === 'threshold' && values.method === 'relative' }),
  number('thresholdUsd', 'Absolute notional (USD)', 'Inputs', 'data', 1, 1e12, { ...threshold, visible: values => values.mode === 'threshold' && values.method === 'absolute' }),
  select('aggregation', 'Price aggregation', 'Inputs', 'data', ['native', 10, 25, 50, 100, 250, 'auto'], { validate: (value, values) => value === 'auto' && values.mode === 'top-levels' ? 'Top Levels requires a fixed or native price aggregation.' : undefined }),
  number('exitRatio', 'Exit threshold ratio', 'Inputs', 'data', .1, 1, threshold),
  number('minDurationMs', 'Minimum confirmation (ms)', 'Inputs', 'data', 0, 60000),
  number('historyEpisodes', 'Historical selection episodes', 'Inputs', 'data', 16, 20000, { integer: true, section: 'History' }),
  bool('highContrast', 'High contrast', 'Style', 'render', { enabled: values => values.mode === 'top-levels' }), bool('visibleRangeOnly', 'Visible range only', 'Style', 'render', { enabled: values => values.mode === 'top-levels' }),
  select('colorMode', 'Wall colour', 'Style', 'render', ['heat', 'bid-ask']),
  bool('strengthThickness', 'Thickness by strength', 'Style', 'render', { enabled: values => values.mode === 'top-levels' }), number('thicknessPx', 'Line thickness (px)', 'Style', 'render', 1, 4, { step: .5 }),
  number('opacity', 'Opacity', 'Style', 'render', 0, 1, { step: .05 }), bool('showHistory', 'Show historical walls', 'Style', 'data'),
  bool('showPriceLines', 'Price lines and size tags (active walls)', 'Text'),
];
export const netPositioningFields: readonly ChartSettingField[] = [
  select('method', 'Estimation inputs', 'Inputs', 'data', ['price-oi', 'aggressor-flow-oi']),
  field('venues', 'Venues', 'multiselect', 'Inputs', 'data', { options: ['binance', 'hyperliquid', 'bybit'].map(value => ({ value, label: value })) }),
  bool('cumulative', 'Cumulative bars', 'Inputs', 'compute'),
  select('display', 'Display', 'Style', 'render', ['stacked', 'grouped'], { enabled: values => values.cumulative !== true }),
  bool('showLongs', 'Show Longs'), bool('showShorts', 'Show Shorts'), bool('reverseOrder', 'Reverse order'),
  select('labels', 'Value labels', 'Text', 'render', ['auto', 'hover', 'off']),
];

export const heatmapFields: readonly ChartSettingField[] = [
  number('rowPrice', 'Price row (USDT)', 'Inputs', 'data', .000001, 10000),
  select('mode', 'Resting quantity', 'Style', 'render', ['average', 'peak']),
  select('contrast', 'Liquidity contrast', 'Style', 'render', ['enhanced', 'muted']),
  number('opacity', 'Opacity', 'Style', 'render', 0, 1, { step: .05 }),
  number('intensity', 'Full intensity (BTC / $10)', 'Style', 'render', .01, 10000),
  number('minimum', 'Minimum quantity (BTC)', 'Style', 'render', 0, 10000),
  bool('bids', 'Show bids'), bool('asks', 'Show asks'),
  select('labels', 'Quantity labels', 'Text', 'render', ['auto', 'off']),
];
export const liquidationMapFields: readonly ChartSettingField[] = [
  field('venues', 'Venues', 'multiselect', 'Inputs', 'data', { options: MAP_VENUES.map(value => ({ value, label: value })) }),
  field('leverage', 'Leverage scenarios', 'multiselect', 'Inputs', 'data', { options: [3, 5, 10, 25, 50, 100].map(value => ({ value, label: `${value}× model scenario` })) }),
  ...(['longs', 'shorts', 'observed', 'estimated', 'includeUnknownLeverage'] as const).map(key => bool(key, ({ longs: 'Long exposure', shorts: 'Short exposure', observed: 'Observed positions', estimated: 'Model estimates', includeUnknownLeverage: 'Unclassified observed leverage' })[key], 'Inputs', 'data')),
  number('priceWidth', 'Price grouping (native quote)', 'Inputs', 'data', 1, 10000),
  number('resolution', 'Time resolution (ms)', 'Inputs', 'data', 10000, 3600000, { integer: true }),
  number('lookback', 'Lookback (ms)', 'Inputs', 'data', 60000, 7 * 86400000),
  number('minimum', 'Minimum exposure', 'Style', 'render', 0, 1e9),
  number('opacity', 'Opacity', 'Style', 'render', .05, 1),
  number('intensity', 'Intensity', 'Style', 'render', .1, 10),
  number('fixedMaximum', 'Fixed colour maximum (0 = automatic)', 'Style', 'render', 0, 1e12),
  bool('profile', 'Right-side latest stock profile'), bool('profileCrosshair', 'Profile follows crosshair'),
  bool('labels', 'Cell labels', 'Text'), select('units', 'Exposure units', 'Text', 'render', ['BTC', 'native-quote']),
];
export const effortFields: readonly ChartSettingField[] = [
  ...([
    ['latenessMs', 'Initial lateness allowance (ms)', 0, 5000], ['effort', 'Minimum effort percentile', .5, 1],
    ['dominance', 'Minimum directional dominance', 0, 1], ['unknownFraction', 'Maximum unknown-side fraction', 0, .01],
    ['progress', 'Maximum directional progress / S', 0, 1], ['endpoint', 'Maximum absolute endpoint return / S', 0, 1],
    ['range', 'Maximum whole-window range / S', .1, 2], ['concentration', 'Minimum zone concentration', .1, 1],
    ['persistentParts', 'Required subintervals (of six)', 3, 6], ['partFraction', 'Minimum zone fraction per subinterval', .01, 1 / 3],
    ['durationFraction', 'Minimum execution duration / W', 1 / 3, 1], ['outcomeSeconds', 'Outcome horizon (seconds)', 3, 600],
    ['cooldownSeconds', 'Same-zone cooldown (seconds)', 1, 600], ['retentionDays', 'Event retention (days)', 1, 90],
  ] as const).map(([key, label, min, max]) => number(key, label, 'Inputs', 'data', min, max, { integer: ['latenessMs', 'persistentParts'].includes(key), section: 'Detection' })),
  bool('pane', 'Show signed intensity pane', 'Style', 'lifecycle'),
  bool('candidateAlerts', 'Candidate notifications', 'Inputs', 'lifecycle', { section: 'Notifications' }),
  bool('outcomeAlerts', 'Outcome notifications', 'Inputs', 'lifecycle', { section: 'Notifications' }),
  bool('sound', 'Notification sound', 'Inputs', 'lifecycle', { section: 'Notifications' }),
];
