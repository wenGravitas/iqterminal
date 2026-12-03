import {tsizeFields} from '../trade-size/fields';
import {TSIZE_ID,tsizeValues} from '../trade-size/settings';
import { journalMarkerSettings } from '../journal/indicator';
import { conditionsSettings, DEFAULT_CONDITIONS, EVENTS, CALC_KEYS } from '../market-conditions/settings';
import { liquidationSettings } from '../liquidations/settings';
import { cvdSettings, CVD_SOURCES, cvdDisplaySourceLabel, cvdIncluded } from '../feed/cvd';
import { tradeBubbleSettings, TRADE_BUBBLE_SOURCES } from '../trade-bubbles/model';
import { validateTiers, defaultTiers, SOUNDS, type Tier } from '../ticker/model';
import type { TradeTickerTierSource } from '../trade-bubbles/controls';
import type { ChartSettingField as Field, SettingsValues as Values } from './schema';
import { makeSettingControl } from './controls';
export interface IndicatorSchema { fields: readonly Field[]; defaults: Values; normalize(values: Values): Values; help: string }
const label = (key: string) => key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()).replace(/\bAtr\b/g, 'ATR').replace(/\bBbw\b/g, 'BBW').replace(/\bHv\b/g, 'HV');
const number = (key: string, name: string, min: number, max: number, tab: Field['tab'] = 'Inputs', impact: Field['impact'] = 'compute', extra: Partial<Field> = {}): Field => ({ key, label: name, kind: 'number', min, max, tab, impact, ...extra });
const bool = (key: string, name: string, tab: Field['tab'] = 'Style', impact: Field['impact'] = 'render'): Field => ({ key, label: name, kind: 'boolean', tab, impact });
const select = (key: string, name: string, options: readonly (string | number)[], tab: Field['tab'] = 'Inputs', impact: Field['impact'] = 'compute', extra: Partial<Field> = {}): Field => ({ key, label: name, kind: 'select', options: options.map(value => ({ value, label: String(value) })), tab, impact, ...extra });
const multi = (key: string, name: string, options: readonly string[], extra: Partial<Field> = {}): Field => ({ ...select(key, name, options, 'Inputs', 'data'), kind: 'multiselect', ...extra });
export const numericList = (key: string, name: string, min: number, max: number, minCount: number, maxCount: number, tab: Field['tab'] = 'Inputs'): Field => ({ key, label: name, kind: 'custom', tab, impact: tab === 'Style' ? 'render' : 'compute', custom: (value, changed) => {
  const input = document.createElement('input'); input.type = 'text'; input.setAttribute('aria-label', name);
  const write = (v: unknown) => { input.value = Array.isArray(v) ? v.join(', ') : ''; }; write(value); input.addEventListener('input', changed);
  return { element: input, read: () => input.value.trim() ? input.value.split(',').map(v => Number(v.trim())) : [], write, disable: disabled => { input.disabled = disabled; } };
}, validate: value => !Array.isArray(value) || value.length < minCount || value.length > maxCount || new Set(value).size !== value.length || value.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) ? `Enter ${minCount}–${maxCount} distinct values from ${min} to ${max}, separated by commas.` : undefined });

export function advancedIndicatorSchema(id: string, current: Values, tierSources: readonly TradeTickerTierSource[] = []): IndicatorSchema | undefined {
  if (id === TSIZE_ID) return {fields:tsizeFields,defaults:tsizeValues(undefined),normalize:tsizeValues,help:'Classifies each published event before candle aggregation. Binance events may contain multiple fills. USD proxy means one USDT/USDC unit per dollar. Custom boundaries reaggregate retained history exactly; native session sources cannot backfill earlier classifications. Per-candle bars compare visible groups; per-row bars compare visible candles; one scale compares all visible cells. Fixed scaling clips bar length only. Thresholds, colours and group visibility never change aggregation.'};
  if (id === 'native.chart-journal') return { fields: [number('clusterDistance', 'Marker cluster distance (px)', 12, 64, 'Style', 'render', { integer: true }), bool('previews', 'Show entry previews', 'Text')], defaults: { ...journalMarkerSettings(undefined) }, normalize: values => ({ ...journalMarkerSettings(values) }), help: 'Local entries for this instrument. Removing or hiding markers never deletes entries.' };
  if (id === 'native.market-conditions') return { fields: conditionsFields, defaults: structuredClone(DEFAULT_CONDITIONS), normalize: values => ({ ...conditionsSettings(values) }), help: 'Completed OHLC candles. Heuristic conditions, not a buy/sell signal. Source follows the chart unless overridden. STRONG does not mean safe to chase.' };
  if (id === 'native.liquidations') return { fields: liquidationFields, defaults: liquidationValues({}), normalize: liquidationValues, help: 'Actual reports: LONG liquidations are red; SHORT liquidations are cyan. Bybit reports bankruptcy prices. Binance sampled cumulative snapshots may overlap. Replay and settings changes remain silent.' };
  if (id === 'native.trade-bubbles') return { fields: [...bubbleFields, tierField(tierSources)], defaults: bubbleValues({}), normalize: bubbleValues, help: 'Binance BTCUSDT executions. Bubble disk area scales with notional. Dense views retain the largest exact executions. Copied tiers remain independent snapshots.' };
  if (id === 'native.multi-venue-cvd') {
    const settings = cvdSettings(current), ids = ['total', ...cvdIncluded(settings), ...settings.groups.map(group => group.id)];
    const colors: Field[] = ids.map(key => ({ key: `color:${key}`, label: `${key === 'total' ? 'Total' : settings.groups.find(group => group.id === key)?.name ?? cvdDisplaySourceLabel(key, settings)} colour`, kind: 'color', allowEmpty: true, tab: 'Style', impact: 'render', section: 'Plot colours' }));
    const normalize = (values: Values): Values => {
      const next = cvdSettings(values), overrides = { ...next.colors };
      for (const key of ids) if (Object.hasOwn(values, `color:${key}`)) { if (values[`color:${key}`]) overrides[key] = String(values[`color:${key}`]); else delete overrides[key]; }
      return { ...next, colors: overrides, ...Object.fromEntries(ids.map(key => [`color:${key}`, overrides[key] ?? ''])) };
    };
    return { fields: [select('anchor', 'Reset mode', ['daily','weekly','continuous','custom'], 'Inputs', 'data'), number('custom', 'Custom anchor (UTC milliseconds)', 1, 8640000000000000, 'Inputs', 'data', { integer: true, enabled: v => v.anchor === 'custom' }), select('units', 'CVD display unit', ['btc','usdt'], 'Inputs', 'compute'), number('totalWidth', 'Total line width', 2, 4, 'Style', 'render', { integer: true }), ...colors], defaults: normalize({ ...cvdSettings(undefined), origin: settings.origin, custom: settings.custom }), normalize, help: 'All lines share one anchor. Custom anchors round forward to the next minute. Empty colours follow the theme. Sources and aggregation membership remain available in the pane source controls. No pre-coverage flow is assumed.' };
  }
}

const conditionOptions: Record<string, readonly string[]> = { mode: ['compact','detailed','dashboard'], component: ['both','volatility','tradeability'], source: ['chart','binance:spot','binance:perpetual','hyperliquid:perpetual'], density: ['compact','detailed'] };
export const conditionsFields: readonly Field[] = Object.entries(DEFAULT_CONDITIONS).map(([key, value]): Field => {
  const calculation = (CALC_KEYS as readonly string[]).includes(key), notification = key.startsWith('alert') || key === 'combinedThreshold';
  const tab = calculation || notification || ['source','timeframes'].includes(key) ? 'Inputs' : 'Style';
  const impact: Field['impact'] = ['mode','source','timeframes'].includes(key) ? 'data' : notification ? 'lifecycle' : calculation ? 'compute' : 'render';
  const section = notification ? 'Alerts' : calculation ? 'Calculation' : tab === 'Style' ? 'Appearance' : 'Sources';
  if (key === 'timeframes') return { ...multi(key, 'Dashboard timeframes', ['1m','5m','15m','30m','1h','4h','1d']), section, validate: v => !Array.isArray(v) || !v.length ? 'Select at least one dashboard timeframe.' : undefined };
  if (key === 'alertEvents') return multi(key, 'Alert events', EVENTS, { impact: 'lifecycle', section });
  if (Array.isArray(value)) return { ...numericList(key, label(key), key === 'hvPeriods' ? 2 : key === 'bands' ? 1 : 0, key === 'hvPeriods' ? 200 : key === 'bands' ? 99 : 100, key === 'bands' ? 4 : key === 'hvPeriods' ? 1 : 0, key === 'bands' ? 4 : key === 'hvPeriods' ? 3 : 8, tab), section };
  if (conditionOptions[key]) return { ...select(key, label(key), conditionOptions[key]!, tab, impact), section };
  if (typeof value === 'boolean') return { ...bool(key, label(key), tab, impact), section };
  if (typeof value === 'string') return { key, label: label(key), kind: 'color', tab, impact, section };
  const period = ['atrPeriod','bbwPeriod','erPeriod','chopPeriod'].includes(key), lookback = ['atrLookback','bbwLookback'].includes(key), window = ['expansionWindow','exitLookback','regimeConfirmation','scoreConfirmation','alertConfirmation'].includes(key);
  return { ...number(key, label(key), period ? 2 : lookback ? 20 : window ? 1 : key === 'bbwMultiplier' ? .1 : 0, period ? 200 : lookback ? 750 : window ? 20 : key.endsWith('Weight') ? 1000 : key === 'bbwMultiplier' ? 10 : key === 'minEfficiency' ? 1 : 100, tab, impact, { integer: period || lookback || window }), section };
});
function liquidationValues(values: Values): Values {
  const previous = liquidationSettings(values), burst = { ...previous.burst };
  for (const key of Object.keys(burst) as (keyof typeof burst)[]) if (Object.hasOwn(values, `burst.${key}`)) (burst as Record<string, unknown>)[key] = values[`burst.${key}`];
  const next = liquidationSettings({ ...previous, burst }); return { ...next, ...Object.fromEntries(Object.entries(next.burst).map(([key, value]) => [`burst.${key}`, value])) };
}
export const liquidationFields: readonly Field[] = [
  multi('venues', 'Liquidation venues', ['binance','bybit']), select('side', 'Liquidated position side', ['BOTH','LONG','SHORT']), number('minimum', 'Minimum displayed liquidation size', 0, 1e12, 'Style', 'render'), select('units', 'Liquidation display unit', ['USDT','BTC']),
  bool('muted', 'Mute liquidation alerts', 'Inputs', 'lifecycle'), bool('legend', 'Show venue legend', 'Text'), bool('markers', 'Show liquidations on price chart'), number('markerMinimum', 'Minimum marker notional (USDT)', 0, 1e12, 'Style', 'render'), number('markerDensity', 'Maximum visible liquidation markers', 1, 200, 'Style', 'render', { integer: true }),
  number('burst.windowMs', 'Burst rolling window (milliseconds)', 1000, 300000), number('burst.minimum', 'Burst minimum notional (USDT)', 0, 1e12), number('burst.count', 'Burst minimum event count', 2, 4096, 'Inputs', 'compute', { integer: true }), number('burst.cooldownMs', 'Burst alert cooldown (milliseconds)', 1000, 3600000, 'Inputs', 'lifecycle'), bool('burst.alerts', 'Enable burst alerts', 'Inputs', 'lifecycle'), select('burst.sound', 'Burst sound', SOUNDS, 'Inputs', 'lifecycle'), number('burst.volume', 'Burst sound volume', 0, 1, 'Inputs', 'lifecycle'), bool('burst.toast', 'Burst toast', 'Inputs', 'lifecycle'),
];
export const bubbleFields: readonly Field[] = [
  select('sourceMode', 'Source mode', ['follow-chart','explicit','both'], 'Inputs', 'data'), multi('sources', 'Explicit sources', TRADE_BUBBLE_SOURCES, { enabled: v => v.sourceMode === 'explicit' }), number('minimumNotionalUsdt', 'Minimum notional (USDT)', 100000, 1e12, 'Inputs', 'compute'), select('side', 'Aggressor side', ['both','buy','sell'], 'Inputs', 'compute'),
  select('colorMode', 'Bubble colour source', ['tier','side'], 'Style', 'render'), ...['buyColor','sellColor'].map((key): Field => ({ key, label: key === 'buyColor' ? 'Buy bubble colour' : 'Sell bubble colour', kind: 'color', tab: 'Style', impact: 'render', enabled: v => v.colorMode === 'side' })),
  number('minRadius', 'Minimum radius (px)', 1, 24, 'Style', 'render'), number('maxRadius', 'Maximum radius (px)', 2, 32, 'Style', 'render', { validate: (v, values) => Number(v) < Number(values.minRadius) ? 'Maximum radius must be at least the minimum.' : undefined }), number('radiusCapNotional', 'Notional at maximum radius (USDT)', 100000, 1e12, 'Style', 'render'), number('opacity', 'Bubble opacity', .1, 1, 'Style', 'render'), number('maximumVisible', 'Maximum visible bubbles', 1, 500, 'Style', 'render', { integer: true }), select('labels', 'Bubble labels', ['tier','notional','both','off'], 'Text', 'render'),
];
function bubbleValues(values: Values): Values {
  const snapshot = values.$tierSnapshot as { tiers: Tier[]; choice: string } | undefined;
  const settings = tradeBubbleSettings(snapshot ? { ...values, tiers: snapshot.tiers, tierChoice: snapshot.choice } : values);
  return { ...settings, $tierSnapshot: { tiers: settings.tiers, choice: settings.tierChoice } };
}
function tierField(sources: readonly TradeTickerTierSource[]): Field {
  return { key: '$tierSnapshot', label: 'Tier snapshot', kind: 'custom', tab: 'Style', impact: 'compute', custom: (value, changed) => {
    const element = document.createElement('div'); element.className = 'chart-tier-editor'; let snapshot = structuredClone(value) as { tiers: Tier[]; choice: string }; let tiers = snapshot.tiers; let choice = snapshot.choice; let disabled = false; const disposers: (() => void)[] = [];
    const render = () => { for (const dispose of disposers.splice(0)) dispose(); element.replaceChildren();
      if (choice !== 'all' && !tiers.some(tier => tier.id === choice)) choice = 'all';
      const chosen = document.createElement('select'); chosen.setAttribute('aria-label', 'Show tier'); chosen.add(new Option('Any classified tier', 'all')); for (const tier of tiers) chosen.add(new Option(tier.name, tier.id)); chosen.value = choice; chosen.onchange = () => { choice = chosen.value; changed(); }; element.append(chosen);
      if (sources.length) { const copy = document.createElement('select'); copy.setAttribute('aria-label', 'Copy Trade Ticker tier snapshot'); copy.add(new Option('Copy Trade Ticker snapshot…', '')); for (const source of sources) copy.add(new Option(source.label, source.id)); copy.onchange = () => { const source = sources.find(s => s.id === copy.value); if (source) { tiers = validateTiers(structuredClone(source.tiers)); render(); changed(); } }; element.append(copy); }
      const unit = document.createElement('select'); unit.setAttribute('aria-label', 'Tier threshold unit'); for (const name of ['USDT','BTC']) unit.add(new Option(name, name)); unit.value = tiers[0]?.unit ?? 'USDT'; unit.onchange = () => { tiers = tiers.map(t => ({ ...t, unit: unit.value as Tier['unit'] })); changed(); }; element.append(unit);
      for (const tier of tiers) { const group = document.createElement('fieldset'), legend = document.createElement('legend'); legend.textContent = tier.name; group.append(legend);
        for (const definition of [{ key: 'name', label: 'Tier name', kind: 'text', maxLength: 60 }, { key: 'minimum', label: 'Tier minimum', kind: 'number', min: 0, max: 1e12 }, { key: 'buyColor', label: 'Buy colour', kind: 'color' }, { key: 'sellColor', label: 'Sell colour', kind: 'color' }] as const) {
          const field: Field = { ...definition, tab: 'Style', impact: 'render' }, row = document.createElement('label'); row.textContent = field.label;
          const control = makeSettingControl(field, tier[definition.key], () => { Object.assign(tier, { [definition.key]: control.read() }); changed(); }); row.append(control.element); group.append(row); if (control.dispose) disposers.push(() => control.dispose!());
        }
        const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove tier'; remove.onclick = () => { tiers = tiers.filter(t => t !== tier); render(); changed(); }; group.append(remove); element.append(group);
      }
      const add = document.createElement('button'); add.type = 'button'; add.textContent = 'Add tier'; add.disabled = tiers.length >= 12; add.onclick = () => { tiers.push({ ...defaultTiers()[0]!, id: crypto.randomUUID(), name: 'New tier', minimum: Math.max(0, ...tiers.map(t => t.minimum)) + 1, unit: tiers[0]?.unit ?? 'USDT' }); render(); changed(); }; element.append(add);
      if (disabled) for (const control of element.querySelectorAll<HTMLInputElement>('input,select,button')) control.disabled = true;
    }; render(); return { element, read: () => ({ tiers: structuredClone(tiers), choice }), write: next => { snapshot = structuredClone(next) as typeof snapshot; tiers = snapshot.tiers; choice = snapshot.choice; render(); }, disable: next => { if (disabled !== next) { disabled = next; for (const control of element.querySelectorAll<HTMLInputElement>('input,select,button')) control.disabled = next; } }, dispose: () => { for (const dispose of disposers) dispose(); } };
  }, validate: value => { try { const snapshot = value as { tiers: Tier[]; choice: string }; const tiers = validateTiers(snapshot?.tiers); if (snapshot.choice !== 'all' && !tiers.some(tier => tier.id === snapshot.choice)) return 'Choose an available tier.'; } catch (error) { return (error as Error).message; } } };
}
