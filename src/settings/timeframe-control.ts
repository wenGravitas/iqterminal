import type { Interval } from '../feed/protocol';
import type { SettingsControl } from './schema';
import { allTimeframes, parseTimeframeVisibility, TIMEFRAME_FAMILIES, TIMEFRAME_VALUES, timeframeShortcut, type TimeframeShortcut, type TimeframeVisibility } from './timeframe-visibility';
export function timeframeControl(value: unknown, changed: () => void, current: Interval): SettingsControl {
  const element = document.createElement('div'); element.className = 'chart-timeframes';
  const shortcut = document.createElement('select'); shortcut.setAttribute('aria-label', 'Timeframe shortcut');
  for (const [id, label] of [['', 'Choose timeframes…'], ['all', 'All timeframes'], ['current', 'Current timeframe only'], ['lower', 'Current and lower'], ['higher', 'Current and higher'], ['intraday', 'Intraday only']]) shortcut.add(new Option(label, id));
  element.append(shortcut);
  const groups = TIMEFRAME_FAMILIES.map(family => {
    const row = document.createElement('div'), label = document.createElement('label'), enabled = document.createElement('input'), min = document.createElement('select'), max = document.createElement('select');
    row.className = 'chart-timeframe-row'; enabled.type = 'checkbox'; label.append(enabled, family[0]!.toUpperCase() + family.slice(1));
    min.setAttribute('aria-label', `${family} minimum`); max.setAttribute('aria-label', `${family} maximum`);
    for (const size of TIMEFRAME_VALUES[family]) { min.add(new Option(String(size), String(size))); max.add(new Option(String(size), String(size))); }
    row.append(label, min, 'to', max); element.append(row);
    for (const control of [enabled, min, max]) control.addEventListener('change', changed);
    return { family, enabled, min, max };
  });
  const write = (value: unknown) => { const model = value === undefined ? allTimeframes() : parseTimeframeVisibility(value); for (const { family, enabled, min, max } of groups) { enabled.checked = model.groups[family].enabled; min.value = String(model.groups[family].min); max.value = String(model.groups[family].max); } };
  shortcut.addEventListener('change', () => { if (shortcut.value) { write(timeframeShortcut(shortcut.value as TimeframeShortcut, current)); shortcut.value = ''; changed(); } });
  write(value);
  return { element, write, read: () => ({ version: 1, groups: Object.fromEntries(groups.map(({ family, enabled, min, max }) => [family, { enabled: enabled.checked, min: Number(min.value), max: Number(max.value) }])) } as TimeframeVisibility), disable: disabled => { shortcut.disabled = disabled; for (const group of groups) for (const control of [group.enabled, group.min, group.max]) control.disabled = disabled; } };
}
