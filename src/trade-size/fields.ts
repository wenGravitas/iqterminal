import type { ChartSettingField as Field, SettingsControl } from '../settings/schema';
import { tsizeBoundaries } from './core';
const select = (key: string, label: string, options: Array<[string, string]>, tab: Field['tab'] = 'Inputs', impact: Field['impact'] = 'render'): Field => ({ key, label, kind: 'select', options: options.map(([value, label]) => ({ value, label })), tab, impact });
const toggle = (key: string, label: string, tab: Field['tab'], extra: Partial<Field> = {}): Field => ({ key, label, kind: 'boolean', tab, impact: 'render', ...extra });
function range(key: string, label: string, min: number, max: number, step: number): Field {
  return { key, label, kind: 'number', tab: 'Style', impact: 'render', min, max, step, custom: (value, changed): SettingsControl => {
    const element = document.createElement('span'); element.className = 'tsize-setting-range';
    const slider = document.createElement('input'), output = document.createElement('output'); slider.type = 'range'; slider.min = String(min); slider.max = String(max); slider.step = String(step); slider.setAttribute('aria-label', label);
    const write = (v: unknown) => { slider.value = String(v); output.value = key === 'opacity' ? `${Math.round(Number(slider.value) * 100)}%` : `${slider.value}×`; };
    slider.addEventListener('input', () => { write(slider.value); changed(); }); write(value); element.append(slider, output);
    return { element, read: () => Number(slider.value), write, disable: disabled => { slider.disabled = disabled; } };
  } };
}
const boundaries: Field = {
  key: 'boundaries', label: 'Custom size boundaries (USD proxy)', kind: 'custom', tab: 'Inputs', impact: 'data', enabled: values => values.classification === 'custom',
  tooltip: 'Six increasing lower bounds define Levels 2–7. Each published execution is classified before candle aggregation.',
  custom: (value, changed): SettingsControl => {
    const element = document.createElement('div'); element.className = 'tsize-boundaries';
    const inputs = Array.from({ length: 6 }, (_, index) => {
      const label = document.createElement('label'), input = document.createElement('input'); label.textContent = `Level ${index + 2} starts at`;
      input.type = 'number'; input.min = '0.00000001'; input.max = '1000000000000'; input.step = 'any'; input.inputMode = 'decimal'; input.setAttribute('aria-label', `Level ${index + 2} starts at (USD proxy)`); input.addEventListener('input', changed); label.append(input); element.append(label); return input;
    });
    const write = (v: unknown) => inputs.forEach((input, index) => { input.value = Array.isArray(v) ? String(v[index] ?? '') : ''; }); write(value);
    return { element, read: () => inputs.map(input => input.value), write, disable: disabled => inputs.forEach(input => { input.disabled = disabled; }) };
  }, validate: value => { try { tsizeBoundaries(value); } catch (error) { return (error as Error).message; } },
};
export const tsizeFields: readonly Field[] = [
  select('mode', 'Display mode', [['delta', 'Delta · buy minus sell notional'], ['bid-ask', 'Bid / Ask · sell / buy notional'], ['volume', 'Total notional volume'], ['count', 'Trade count · published events']]),
  select('classification', 'Trade size classification', [['fixed', 'Fixed BTC defaults'], ['custom', 'Custom ordered boundaries']], 'Inputs', 'data'), boundaries,
  { key: 'minimum', label: 'Minimum displayed notional (USD proxy)', kind: 'number', tab: 'Inputs', impact: 'render', min: 0, max: 1e15, enabled: values => values.mode !== 'count', tooltip: 'Delta uses absolute delta; Bid/Ask filters each side independently; Total Volume uses buy plus sell. Underlying data is never filtered.' },
  { key: 'minimumCount', label: 'Minimum displayed count (events)', kind: 'number', tab: 'Inputs', impact: 'render', min: 0, max: 1e9, integer: true, enabled: values => values.mode === 'count' },
  ...Array.from({ length: 7 }, (_, index) => toggle(`group${index + 1}`, `Level ${index + 1}${index === 0 ? ' · smallest' : index === 6 ? ' · largest' : ''}`, 'Inputs', { section: 'Visible size groups' })),
  ...[['buyColor', 'Aggressive buy colour'], ['sellColor', 'Aggressive sell colour'], ['backgroundColor', 'Cell background'], ['borderColor', 'Cell borders']].map(([key, label]): Field => ({ key: key!, label: label!, kind: 'color', allowEmpty: true, tab: 'Style', impact: 'render', tooltip: 'Leave empty to follow the active chart theme.' })),
  range('opacity', 'Opacity', .05, 1, .05), range('sensitivity', 'Colour sensitivity', .2, 4, .1), toggle('shading', 'Magnitude-based shading', 'Style'),
  select('normalization', 'Bar normalization', [['column', 'Per candle · compare visible groups'], ['row-visible', 'Per row · compare visible candles'], ['visible', 'One scale · visible cells'], ['fixed', 'Fixed maximum']], 'Style'),
  { key: 'fixedMaximum', label: 'Fixed bar maximum (notional or events)', kind: 'number', tab: 'Style', impact: 'render', min: 1, max: 1e18, enabled: values => values.normalization === 'fixed', tooltip: 'One half-column represents this value. Larger bars clip at the edge; labels and tooltips retain the full value.' },
  toggle('showValues', 'Show numeric values', 'Text'),
  { key: 'fontSize', label: 'Font size (px)', kind: 'number', tab: 'Text', impact: 'render', min: 8, max: 16, integer: true },
  toggle('compact', 'Compact K / M / B values', 'Text'), toggle('autoContrast', 'Automatic text contrast', 'Text'),
  { key: 'textColor', label: 'Text colour', kind: 'color', allowEmpty: true, tab: 'Text', impact: 'render', enabled: values => values.autoContrast !== true },
];
