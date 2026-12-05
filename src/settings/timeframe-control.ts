import type { SettingsControl } from './schema';
import { allTimeframes, parseTimeframeVisibility, TIMEFRAME_FAMILIES, timeframeShortcut, type TimeframeShortcut, type TimeframeVisibility,type VisibilityInterval } from './timeframe-visibility';
export function timeframeControl(value: unknown, changed: () => void, current: VisibilityInterval): SettingsControl {
  const element = document.createElement('div'); element.className = 'chart-timeframes';
  const shortcut = document.createElement('select'); shortcut.setAttribute('aria-label', 'Timeframe shortcut');
  for (const [id, label] of [['', 'Choose timeframes…'], ['all', 'All timeframes'], ['current', 'Current timeframe only'], ['lower', 'Current and lower'], ['higher', 'Current and higher'], ['intraday', 'Intraday only']]) shortcut.add(new Option(label, id));
  element.append(shortcut);
  const groups = TIMEFRAME_FAMILIES.map(family => {
    const row = document.createElement('div'), label = document.createElement('label'), enabled = document.createElement('input'), min = document.createElement('input'), max = document.createElement('input');
    row.className = 'chart-timeframe-row'; enabled.type = 'checkbox'; label.append(enabled, family[0]!.toUpperCase() + family.slice(1));
    min.setAttribute('aria-label', `${family} minimum`); max.setAttribute('aria-label', `${family} maximum`);
    for(const input of [min,max]){input.type='number';input.min='1';input.max='1000000';input.step='1';}max.placeholder='Any';
    row.append(label, min, 'to', max); element.append(row);
    for (const control of [enabled, min, max]) control.addEventListener('change', changed);
    return { family, enabled, min, max };
  });
  const reversalRow=document.createElement('label'),reversal=document.createElement('input');reversal.type='checkbox';reversalRow.className='chart-timeframe-reversal';reversalRow.append(reversal,'Trend reversal');element.append(reversalRow);reversal.addEventListener('change',changed);
  const write = (value: unknown) => { const model = value === undefined ? allTimeframes() : parseTimeframeVisibility(value);reversal.checked=model.trendReversal; for (const { family, enabled, min, max } of groups) { enabled.checked = model.groups[family].enabled; min.value = String(model.groups[family].min); max.value = model.groups[family].max===1000000?'':String(model.groups[family].max); } };
  shortcut.addEventListener('change', () => { if (shortcut.value) { write(timeframeShortcut(shortcut.value as TimeframeShortcut, current)); shortcut.value = ''; changed(); } });
  write(value);
  return { element, write, read: () => ({ version: 2, groups: Object.fromEntries(groups.map(({ family, enabled, min, max }) => [family, { enabled: enabled.checked, min: Number(min.value), max: max.value===''?1000000:Number(max.value) }])) ,trendReversal:reversal.checked } as TimeframeVisibility), disable: disabled => { shortcut.disabled = disabled;reversal.disabled=disabled; for (const group of groups) for (const control of [group.enabled, group.min, group.max]) control.disabled = disabled; } };
}
