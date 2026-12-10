import { opacity } from './presentation';
import type { ChartSettingField } from './schema';
export function footprintFields(base: string, quote: string, rowError: (price: number) => string | undefined, currencyOverride: boolean): ChartSettingField[] {
  return [
    { key: 'rowPrice', label: `Price level (${quote})`, kind: 'number', tab: 'Inputs', impact: 'data', min: .00000001, max: 10000, validate: value => rowError(Number(value)) },
    { key: 'units', label: 'Volume units', kind: 'select', tab: 'Inputs', impact: 'compute', options: [{ value: 'btc', label: `${base} base quantity` }, { value: 'usdt', label: `${quote} execution notional` }], enabled: () => !currencyOverride },
    { key: 'display', label: 'Display mode', presentation:{type:'segmented'}, kind: 'select', tab: 'Style', impact: 'render', options: [{ value: 'bidask', label: 'Bid × Ask' }, { value: 'delta', label: 'Delta' }, { value: 'volume', label: 'Volume' }, { value: 'delta-profile', label: 'Delta profile' }, { value: 'volume-delta-candle', label: 'Volume delta candle' }] },
    { key: 'cellStyle', label: 'Cell style', kind: 'select', tab: 'Style', impact: 'render', options: ['ladder','profile'].map(value => ({ value, label: value==='ladder'?'Ladder':'Profile' })), enabled: values => !['delta-profile','volume-delta-candle'].includes(String(values.display)) },
    { key: 'opacity', label: 'Cell opacity', kind: 'number', tab: 'Style', impact: 'render', min: 0, max: 1, step: .01, presentation:opacity() },
    ...([['showCandle','Show execution candle'], ['showPoc','Show POC'], ['showValueArea','Show value area'], ['showDiagonalImbalances','Show diagonal imbalances'], ['stackedImbalances','Show stacked imbalances']] as const).map(([key,label]): ChartSettingField => ({ key,label,kind:'boolean',tab:'Style',impact:'render' })),
    { key: 'imbalanceRatio', label: 'Imbalance ratio', kind: 'select', tab: 'Style', impact: 'render', options: [2,3,4].map(value => ({ value, label: `${value}:1` })) },
    { key: 'imbalanceThreshold', label: `Minimum dominant volume (${base})`, kind: 'number', tab: 'Style', impact: 'render', min: 0, max: 10 },
  ];
}
