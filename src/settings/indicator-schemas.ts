import { liquidityPaletteGradient } from '../chart/orderbook-heatmap';
import { exposureGradient } from '../liquidation-map/palettes';
import { opacity, width, pattern, plot, linePatterns } from './presentation';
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
  field('lineColor', 'VWAP colour', 'color', 'Style', 'render', { section: 'VWAP line', plot: plot('vwap','VWAP') }),
  field('lineWidth', 'VWAP line width', 'number', 'Style', 'render', { min: 1, max: 4, section: 'VWAP line', presentation: width, plot: plot('vwap','VWAP') }),
  field('lineStyle','VWAP pattern','select','Style','render',{options:linePatterns,presentation:pattern,section:'VWAP line',plot:plot('vwap','VWAP')}),
  field('bandStyle','Band pattern','select','Style','render',{options:linePatterns,presentation:pattern,section:'Deviation zones',plot:plot('band','Shared band style')}),
  field('bandWidth','Band thickness','number','Style','render',{min:1,max:4,presentation:width,section:'Deviation zones',plot:plot('band','Shared band style')}),
  field('bands', 'Show first deviation zone (±1×)', 'boolean', 'Style', 'render', { section: 'Deviation zones' }),
  field('secondDeviation', 'Show second deviation zone (±2×)', 'boolean', 'Style', 'render', { section: 'Deviation zones' }),
  field('thirdDeviation', 'Show third deviation zone (±3×)', 'boolean', 'Style', 'render', { section: 'Deviation zones' }),
  field('bandColor', 'Band colour', 'color', 'Style', 'render', { section: 'Deviation zones',plot:plot('band','Shared band style') }),
  field('fillOpacity', 'Band fill opacity', 'number', 'Style', 'render', { min: 0, max: .3, step: .01, section: 'Deviation zones', presentation: opacity() }),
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
  if (id === 'native.liquidation-map') return { fields: liquidationMapFields.filter(field => !materializedHeatmapEnabled || field.key !== 'lookback'), defaults: { ...mapSettings(undefined) }, normalize: values => ({ ...mapSettings(values) }), help: 'Estimated OI uses Binance BTCUSDT perpetual only, with fixed 5× to 100× leverage layers. Heat scales to the visible peak and hides rows below 10% unless a fixed maximum is set. Observed coverage is a subset. Model scenarios are uncalibrated; cross margin and unknown collateral remain unresolved.' };
  if (id === 'native.effort-result') return { fields: effortFields, defaults: { ...DEFAULT_EFFORT }, normalize: values => ({ ...effortSettings(values) }), help: '30-second directional flow stalls. Requires 500 valid reference windows. Observations, not trade recommendations.' };
  if (id === 'native.tpo') return { fields: tpoFields, defaults: tpoValues({ ...DEFAULT_TPO_INDICATOR_SETTINGS }), normalize: tpoValues, help: 'Daily, weekly and monthly boundaries use UTC. Asian, London and New York follow Market Pulse’s TSE, LSE and NYSE calendars, including DST, holidays and Tokyo’s lunch break. Missing source periods and unverified calendars remain unknown.' };
  if (id === 'native.order-walls') return { fields: orderWallsFields, defaults: { ...DEFAULT_ORDER_WALLS_SETTINGS }, normalize: values => ({ ...orderWallsSettings(values) }), help: 'Top Levels ranks observed bids and asks independently by quote notional. Partial scope means observed Top N only. Rank exits are not order removals. Visual settings preserve recorded history.' };
  if (['native.net-longs-shorts-estimated', 'native.net-longs-estimated', 'native.net-shorts-estimated'].includes(id)) return { fields: netPositioningFields, defaults: { ...netPositioningSettings(undefined), cumulative: true }, normalize: values => ({ ...netPositioningSettings(values), cumulative: values.cumulative !== false }), help: 'Estimated changes, not actual position inventory. Missing intervals remain unknown. The estimate cannot distinguish opened from closed positions.' };
  if (id === 'native.daily-vwap') return { fields: dailyVwapFields, defaults: { ...DEFAULT_DAILY_VWAP }, normalize: values => ({ ...dailyVwapSettings(values) }), help: 'Resets at 00:00 UTC. Candle-volume weighted; loaded history can be partial. Deviation uses volume-weighted population standard deviation. Naked gaps end on a price touch. Time above/below uses observed candle time; equal closes are neutral and missing intervals are excluded.' };
  if (id === 'native.footprint-totals') return { fields: footprintTotalsFields, defaults: structuredClone(DEFAULT_FOOTPRINT_TOTALS_SETTINGS), normalize: values => ({ ...footprintTotalsSettings(values) }), help: 'Delta flip strength compares the smaller absolute delta in the pair with the preceding median; the pair is excluded. This is relative size, not confidence. Totals follow the effective Footprint currency. Enable the Delta row to see a Delta cell highlight.' };
}

type FieldPlot = NonNullable<ChartSettingField['plot']>;
const tpoDataKeys = new Set(['period', 'bracketMinutes', 'rowTicks', 'tickSize', 'valueAreaPercent', 'openingRangeMinutes', 'initialBalanceMinutes', 'nakedDays']);
const tpoTextKeys = new Set(['profileMode', 'nakedLabels']);
function tpoValues(values: SettingsValues): SettingsValues { const normalized = tpoIndicatorSettings({ ...values, rowTicks: values.rowTicks === 'auto' ? 'auto' : Number(values.rowTicks) }); return { ...normalized }; }
export const tpoFields: readonly ChartSettingField[] = tpoSettingGroups.flatMap(group => group.fields.map(item => ({
  ...item, kind: item.kind === 'checkbox' ? 'boolean' as const : item.kind,
  presentation: ['profileOpacity','openingRangeOpacity','initialBalanceOpacity'].includes(item.key) ? opacity(1) : item.key==='profileWidthPercent' ? {type:'slider' as const,scale:1,unit:'%'} : ['levelLineThickness','openingRangeThickness','initialBalanceThickness','nakedLineThickness'].includes(item.key) ? width : ['pocLineStyle','vahLineStyle','valLineStyle','openingRangeLineStyle','initialBalanceLineStyle','nakedPocLineStyle','nakedVahLineStyle','nakedValLineStyle'].includes(item.key) ? pattern : undefined,
  plot: ({showProfile:plot('profile','Profile'),profileWidthPercent:plot('profile-width','Width'),profileColor:plot('profile','Profile'),profileOpacity:plot('profile','Profile'),pocLineVisible:plot('poc','POC'),pocColor:plot('poc','POC'),pocLineStyle:plot('poc','POC'),vahLineVisible:plot('vah','VAH'),vahLineStyle:plot('vah','VAH'),valLineVisible:plot('val','VAL'),valLineStyle:plot('val','VAL'),openingRangeHighVisible:plot('or-high','High'),openingRangeLowVisible:plot('or-low','Low'),openingRangeMidpoint:plot('or-mid','Midpoint'),openingRangeShade:plot('or-fill','Fill'),openingRangeOpacity:plot('or-fill','Fill'),openingRangeColor:plot('opening-range','Shared range style'),openingRangeThickness:plot('opening-range','Shared range style'),openingRangeLineStyle:plot('opening-range','Shared range style'),initialBalanceHighVisible:plot('ib-high','High'),initialBalanceLowVisible:plot('ib-low','Low'),initialBalanceMidpoint:plot('ib-mid','Midpoint'),initialBalanceShade:plot('ib-fill','Fill'),initialBalanceOpacity:plot('ib-fill','Fill'),initialBalanceColor:plot('initial-balance','Shared balance style'),initialBalanceThickness:plot('initial-balance','Shared balance style'),initialBalanceLineStyle:plot('initial-balance','Shared balance style'),shadeValueArea:plot('value-area','Value area fill'),valueAreaColor:plot('value-area','Value area fill'),nakedPoc:plot('naked-poc','POC'),nakedPocColor:plot('naked-poc','POC'),nakedPocLineStyle:plot('naked-poc','POC'),nakedVah:plot('naked-vah','VAH'),nakedVahColor:plot('naked-vah','VAH'),nakedVahLineStyle:plot('naked-vah','VAH'),nakedVal:plot('naked-val','VAL'),nakedValColor:plot('naked-val','VAL'),nakedValLineStyle:plot('naked-val','VAL')} as Partial<Record<string,FieldPlot>>)[item.key],
  tab: tpoDataKeys.has(item.key) ? 'Inputs' as const : tpoTextKeys.has(item.key) ? 'Text' as const : 'Style' as const,
  section: (item.key==='showProfile'||group.title==='Appearance')&&!tpoTextKeys.has(item.key)?'Profile appearance':group.title, impact: tpoDataKeys.has(item.key) ? 'data' as const : 'render' as const,
  step: item.step === 'any' ? undefined : item.step ? Number(item.step) : undefined,
  options: item.options?.map(([value, label]) => ({ value: item.key === 'bracketMinutes' ? Number(value) : value, label })),
  ...(item.key === 'rowTicks' ? { kind: 'custom' as const, custom: (value: unknown, changed: () => void) => {
    const input = document.createElement('input'); input.type = 'text'; input.setAttribute('aria-label', item.label);
    input.addEventListener('input', changed); const write = (next: unknown) => { input.value = String(next); }; write(value);
    return { element: input, write, read: () => input.value === 'auto' ? 'auto' : Number(input.value), disable: (disabled: boolean) => { input.disabled = disabled; } };
  }, validate: (value: unknown) => value === 'auto' || typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 1_000_000 ? undefined : 'Enter auto or a whole number from 1 to 1,000,000.' } : {}),
})));
const names: Record<string,string> = {'conservative':'Conservative conditional model','estimated-oi':'Estimated Liquidations — OI Model','observed':'Observed positions','top-levels':'Top levels',threshold:'Threshold walls',relative:'Relative to book',absolute:'Fixed notional',native:'Exchange price levels',auto:'Automatic',heat:'Liquidity strength','bid-ask':'Bid / ask sides','price-oi':'Price and open interest','aggressor-flow-oi':'Trade flow and open interest',binance:'Binance',hyperliquid:'Hyperliquid',bybit:'Bybit',lighter:'Lighter',coinbase:'Coinbase',stacked:'Stacked',grouped:'Grouped',hover:'On hover',off:'Off',average:'Average',peak:'Peak',enhanced:'Enhanced',muted:'Muted','native-quote':'Native quote currency'};
const select = (key: string, label: string, tab: ChartSettingField['tab'], impact: ChartSettingField['impact'], choices: readonly (string | number)[], extra: Partial<ChartSettingField> = {}) => field(key, label, 'select', tab, impact, { options: choices.map(value => ({ value, label: names[String(value)] ?? String(value) })), ...extra });
const number = (key: string, label: string, tab: ChartSettingField['tab'], impact: ChartSettingField['impact'], min: number, max: number, extra: Partial<ChartSettingField> = {}) => field(key, label, 'number', tab, impact, { min, max, ...extra });
const bool = (key: string, label: string, tab: ChartSettingField['tab'] = 'Style', impact: ChartSettingField['impact'] = 'render', extra: Partial<ChartSettingField> = {}) => field(key, label, 'boolean', tab, impact, extra);
const top = { section: 'Detection', visible: (values: Readonly<SettingsValues>) => values.mode === 'top-levels' };
const threshold = { section: 'Detection', visible: (values: Readonly<SettingsValues>) => values.mode === 'threshold' };
export const orderWallsFields: readonly ChartSettingField[] = [
  select('mode', 'Detection mode', 'Inputs', 'data', ['top-levels', 'threshold'], { section: 'Detection' }),
  number('topLevels', 'Top levels per side', 'Inputs', 'data', 1, 10, { ...top, integer: true }),
  number('searchRangePercent', 'Search range per side (%)', 'Inputs', 'data', .01, 10, top),
  bool('minimumNotionalEnabled', 'Minimum notional filter', 'Inputs', 'data', top),
  number('minimumNotionalUsd', 'Minimum notional (USD)', 'Inputs', 'data', 0, 1e12, { ...top, presentation:{type:'amount',unit:'USD'}, enabled: values => values.minimumNotionalEnabled === true }),
  select('method', 'Detection', 'Inputs', 'data', ['relative', 'absolute'], threshold),
  number('relativePercentile', 'Relative percentile', 'Inputs', 'data', 50, 99.9, { ...threshold, visible: values => values.mode === 'threshold' && values.method === 'relative' }),
  number('relativeFloorUsd', 'Relative USD floor', 'Inputs', 'data', 1, 1e12, { ...threshold, presentation:{type:'amount',unit:'USD'}, visible: values => values.mode === 'threshold' && values.method === 'relative' }),
  number('thresholdUsd', 'Absolute notional (USD)', 'Inputs', 'data', 1, 1e12, { ...threshold, presentation:{type:'amount',unit:'USD'}, visible: values => values.mode === 'threshold' && values.method === 'absolute' }),
  select('aggregation', 'Price aggregation', 'Inputs', 'data', ['native', 10, 25, 50, 100, 250, 'auto'], { validate: (value, values) => value === 'auto' && values.mode === 'top-levels' ? 'Top Levels requires a fixed or native price aggregation.' : undefined }),
  number('exitRatio', 'Exit threshold ratio', 'Inputs', 'data', .1, 1, threshold),
  number('minDurationMs', 'Minimum wall duration', 'Inputs', 'data', 0, 60000, {advanced:true,presentation:{type:'duration',scale:.001,unit:'s'}}),

  bool('highContrast', 'High contrast', 'Style', 'render', { enabled: values => values.mode === 'top-levels' }), bool('visibleRangeOnly', 'Scale colours to visible walls', 'Style', 'render', { enabled: values => values.mode === 'top-levels', tooltip:'Colour strength is relative to walls within the visible time and price range. Panning can change colours.' }),
  select('colorMode', 'Wall colour', 'Style', 'render', ['heat', 'bid-ask']),
  bool('strengthThickness', 'Thickness by strength', 'Style', 'render', { enabled: values => values.mode === 'top-levels' }), number('thicknessPx', 'Line thickness (px)', 'Style', 'render', 1, 4, { step: .5, presentation: width }),
  field('linePattern','Line pattern','select','Style','render',{options:linePatterns,presentation:pattern}),
  number('opacity', 'Opacity', 'Style', 'render', 0, 1, { step: .01, presentation: opacity() }), bool('showHistory', 'Show historical walls', 'Style', 'data'),
  bool('showPriceLines', 'Price lines and size tags (active walls)', 'Text'),
];
export const netPositioningFields: readonly ChartSettingField[] = [
  select('method', 'Estimation inputs', 'Inputs', 'data', ['price-oi', 'aggressor-flow-oi']),
  field('venues', 'Venues', 'multiselect', 'Inputs', 'data', { options: ['binance', 'hyperliquid', 'bybit'].map(value => ({ value, label: names[value] ?? value })) }),
  bool('cumulative', 'Cumulative bars', 'Inputs', 'compute'),
  select('display', 'Display', 'Style', 'render', ['stacked', 'grouped'], { enabled: values => values.cumulative !== true }),
  bool('showLongs', 'Show Longs'), bool('showShorts', 'Show Shorts'), bool('reverseOrder', 'Reverse order'),
  select('labels', 'Value labels', 'Text', 'render', ['auto', 'hover', 'off']),
];

export const heatmapFields: readonly ChartSettingField[] = [
  number('rowPrice', 'Price row (USDT)', 'Inputs', 'data', .000001, 10000),
  select('mode', 'Resting quantity', 'Style', 'render', ['average', 'peak']),
  field('contrast','Liquidity palette','select','Style','render',{presentation:{type:'gradient'},options:[{value:'enhanced',label:'Enhanced',preview:liquidityPaletteGradient('enhanced'),previewLight:liquidityPaletteGradient('enhanced',true)},{value:'muted',label:'Muted',preview:liquidityPaletteGradient('muted'),previewLight:liquidityPaletteGradient('muted',true)}]}),
  number('opacity', 'Opacity', 'Style', 'render', 0, 1, { step: .01, presentation: opacity() }),
  number('intensity', 'Full intensity (BTC / $10)', 'Style', 'render', .01, 10000),
  number('minimum', 'Minimum quantity (BTC)', 'Style', 'render', 0, 10000,{presentation:{type:'amount',unit:'BTC'}}),
  bool('bids', 'Show bids'), bool('asks', 'Show asks'),
  select('labels', 'Quantity labels', 'Text', 'render', ['auto', 'off']),
];
export const liquidationMapFields: readonly ChartSettingField[] = [
  field('palette','Exposure palette','select','Style','render',{presentation:{type:'gradient'},options:([{value:'heat',label:'Heat · visible OI range'},{value:'spectrum',label:'Spectrum'},{value:'amber',label:'Amber'},{value:'blue',label:'Blue'}] as const).map(o=>({...o,preview:exposureGradient(o.value)}))}),
  select('model', 'Model type', 'Inputs', 'data', ['conservative', 'estimated-oi', 'observed']),
  field('venues', 'Venues', 'multiselect', 'Inputs', 'data', { options: MAP_VENUES.map(value => ({ value, label: names[value] ?? value })), visible: values => values.model !== 'estimated-oi', enabled: values => values.model !== 'estimated-oi' }),
  field('leverage', 'Leverage scenarios', 'multiselect', 'Inputs', 'data', { options: [3, 5, 10, 25, 50, 75, 100].map(value => ({ value, label: `${value}× model scenario` })), visible: values => values.model !== 'estimated-oi', enabled: values => values.model !== 'estimated-oi' }),
  ...(['longs', 'shorts', 'observed', 'estimated', 'includeUnknownLeverage'] as const).map(key => bool(key, ({ longs: 'Long exposure', shorts: 'Short exposure', observed: 'Observed positions', estimated: 'Model estimates', includeUnknownLeverage: 'Unclassified observed leverage' })[key], 'Inputs', 'data', { visible: values => values.model !== 'estimated-oi', enabled: values => values.model !== 'estimated-oi' })),
  bool('heatmap', 'Show heatmap', 'Style', 'render'),
  bool('projected', 'Project current inventory', 'Style', 'render'),
  number('projectionBars', 'Projection length (chart bars)', 'Style', 'render', 1, 100, { integer: true, visible: values => values.projected === true }),
  ...(['cumulative', 'poc', 'leverageStrip', 'stackedProfile'] as const).map(key => bool(key, ({ cumulative: 'Cumulative profile curves', poc: 'Liquidation POC', leverageStrip: 'Leverage totals', stackedProfile: 'Stack profile by leverage' })[key], 'Style', 'render')),
  bool('hover', 'Hover values', 'Style', 'render'),
  number('priceWidth', 'Price grouping (native quote)', 'Inputs', 'data', 1, 10000),
  number('resolution', 'Time grouping', 'Inputs', 'data', 10000, 3600000, { integer: true,advanced:true,presentation:{type:'duration',scale:.001,unit:'s'} }),
  number('lookback', 'Lookback', 'Inputs', 'data', 60000, 7 * 86400000,{presentation:{type:'duration',scale:1/3600000,unit:'h'},visible:values=>values.model!=='estimated-oi'}),
  field('scaling','Heatmap scaling','select','Style','render',{
    visible:v=>v.model==='estimated-oi',
    options:[{value:'adaptive',label:'Adaptive (Original)'},{value:'fixed',label:'Fixed'},{value:'rolling',label:'Rolling 24h · loaded data'}],
    tooltip:'Adaptive keeps the original display. Fixed uses an absolute colour maximum and minimum exposure. Rolling uses the strongest loaded level in the trailing 24 hours and hides levels below 10% of it. History may be partial. New data can change the reference.'
  }),
  number('fixedQuote','Colour maximum (native quote)','Style','render',1,1e12,{presentation:{type:'amount'},visible:v=>v.model==='estimated-oi'&&v.scaling==='fixed'&&v.units!=='BTC'}),
  number('fixedBtc','Colour maximum (BTC)','Style','render',.000001,1e9,{presentation:{type:'amount'},visible:v=>v.model==='estimated-oi'&&v.scaling==='fixed'&&v.units==='BTC'}),
  number('minimum', 'Minimum exposure', 'Style', 'render', 0, 1e9,{presentation:{type:'amount'}}),
  number('opacity', 'Opacity', 'Style', 'render', .05, 1, {presentation:opacity()}),
  number('intensity', 'Intensity', 'Style', 'render', .1, 10),
  number('fixedMaximum', 'Fixed colour maximum (0 = automatic)', 'Style', 'render', 0, 1e12,{presentation:{type:'amount'},visible:v=>v.model!=='estimated-oi'||v.scaling==='adaptive'}),
  bool('profile', 'Right-side latest stock profile'), bool('profileCrosshair', 'Profile follows crosshair'),
  bool('labels', 'Cell labels', 'Text'), select('units', 'Exposure units', 'Text', 'render', ['BTC', 'native-quote']),
];
export const effortFields: readonly ChartSettingField[] = [
  ...([
    ['effort', 'Minimum effort percentile', .5, 1],
    ['dominance', 'Minimum directional dominance', 0, 1], ['unknownFraction', 'Maximum unknown-side fraction', 0, .01],
    ['progress', 'Maximum progress (reference scale)', 0, 1], ['endpoint', 'Maximum endpoint return (reference scale)', 0, 1],
    ['range', 'Maximum range (reference scale)', .1, 2], ['concentration', 'Minimum zone concentration', .1, 1],
    ['persistentParts', 'Required subintervals (of six)', 3, 6], ['partFraction', 'Minimum zone fraction per subinterval', .01, 1 / 3],
    ['durationFraction', 'Minimum execution-time fraction', 1 / 3, 1], ['outcomeSeconds', 'Outcome horizon (seconds)', 3, 600],
    ['cooldownSeconds', 'Same-zone cooldown (seconds)', 1, 600], ['retentionDays', 'Event retention (days)', 1, 90],
  ] as const).map(([key, label, min, max]) => number(key, label, 'Inputs', 'data', min, max, { integer: ['latenessMs', 'persistentParts'].includes(key), section: 'Detection', advanced: !['effort','dominance','outcomeSeconds','cooldownSeconds'].includes(key) })),
  bool('pane', 'Show signed intensity pane', 'Style', 'lifecycle'),
  bool('candidateAlerts', 'Candidate notifications', 'Inputs', 'lifecycle', { section: 'Notifications' }),
  bool('outcomeAlerts', 'Outcome notifications', 'Inputs', 'lifecycle', { section: 'Notifications' }),
  bool('sound', 'Notification sound', 'Inputs', 'lifecycle', { section: 'Notifications' }),
];
