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
  field('highlightDeltaFlips', 'Highlight delta flips', 'boolean', 'Style', 'render', { section: 'Delta flip highlight' }),
  field('deltaFlipTarget', 'Delta flip target', 'select', 'Style', 'render', { section: 'Delta flip highlight', options: [{ value: 'delta-cell', label: 'Delta cell' }, { value: 'whole-column', label: 'Whole column' }], enabled: values => values.highlightDeltaFlips === true }),
  field('showDeltaFlipLivePreview', 'Show live preview', 'boolean', 'Style', 'render', { section: 'Delta flip highlight', enabled: values => values.highlightDeltaFlips === true }),
];
export function representativeIndicatorSchema(id: string): { fields: readonly ChartSettingField[]; defaults: SettingsValues; normalize: (values: SettingsValues) => SettingsValues; help: string } | undefined {
  if (id === 'native.daily-vwap') return { fields: dailyVwapFields, defaults: { ...DEFAULT_DAILY_VWAP }, normalize: values => ({ ...dailyVwapSettings(values) }), help: 'Resets at 00:00 UTC. Candle-volume weighted; loaded history can be partial. Deviation uses volume-weighted population standard deviation. Naked gaps end on a price touch. Time above/below uses observed candle time; equal closes are neutral and missing intervals are excluded.' };
  if (id === 'native.footprint-totals') return { fields: footprintTotalsFields, defaults: structuredClone(DEFAULT_FOOTPRINT_TOTALS_SETTINGS), normalize: values => ({ ...footprintTotalsSettings(values) }), help: 'Delta flip strength compares the smaller absolute delta in the pair with the preceding median; the pair is excluded. This is relative size, not confidence. Totals follow the effective Footprint currency. Enable the Delta row to see a Delta cell highlight.' };
}
