import type { FibLevel } from 'openalgo-charts/draw';
import { colorControl } from './controls';
import type { SettingsControl } from './schema';
export function levelsControl(value: unknown, changed: () => void): SettingsControl {
  const element = document.createElement('div'); element.className = 'chart-levels';
  let rows: { enabled: HTMLInputElement; ratio: HTMLInputElement; label: HTMLInputElement; color: SettingsControl; original: FibLevel }[] = [];
  let disabled = false;
  const read = () => rows.map(row => {
    const next = { ...row.original };
    if (row.enabled.checked !== (row.original.enabled !== false)) next.enabled = row.enabled.checked;
    if (row.ratio.valueAsNumber !== row.original.ratio) next.ratio = row.ratio.valueAsNumber;
    if (row.label.value !== (row.original.label ?? '')) next.label = row.label.value;
    if (row.color.read() !== (row.original.color ?? '#787b86')) next.color = String(row.color.read());
    return next;
  });
  const write = (value: unknown) => {
    for(const row of rows)row.color.dispose?.(); element.replaceChildren(); rows = [];
    for (const [index, level] of ((Array.isArray(value) ? value : []) as FibLevel[]).entries()) {
      const row = document.createElement('div'); row.className = 'chart-level-row';
      const enabled = document.createElement('input'), ratio = document.createElement('input'), label = document.createElement('input'), remove = document.createElement('button');
      enabled.type = 'checkbox'; enabled.checked = level.enabled !== false; enabled.setAttribute('aria-label', `Level ${index + 1} enabled`);
      ratio.type = 'number'; ratio.step = 'any'; ratio.value = String(level.ratio); ratio.setAttribute('aria-label', `Level ${index + 1} ratio`);
      label.value = level.label ?? ''; label.maxLength = 80; label.setAttribute('aria-label', `Level ${index + 1} label`);
      const color = colorControl(level.color ?? '#787b86', `Level ${index + 1} colour`, changed);
      remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `Remove level ${index + 1}`); remove.addEventListener('click', () => { const next = read(); next.splice(index, 1); write(next); changed(); });
      for (const input of [enabled, ratio, label]) input.addEventListener(input === enabled ? 'change' : 'input', changed);
      rows.push({ enabled, ratio, label, color, original: level }); row.append(enabled, ratio, color.element, label, remove); element.append(row);
    }
    const add = document.createElement('button'); add.type = 'button'; add.textContent = 'Add level'; add.disabled = rows.length >= 64;
    add.addEventListener('click', () => { if (rows.length < 64) { write([...read(), { ratio: 1, enabled: true, color: '#787b86' }]); changed(); } }); element.append(add);
    for (const input of element.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,select,button')) input.disabled ||= disabled;
  };
  write(value);
  return { element, read, write, dispose:()=>{for(const row of rows)row.color.dispose?.();}, disable: value => { disabled = value; for (const input of element.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,select,button')) input.disabled = disabled || input.textContent === 'Add level' && rows.length >= 64; } };
}
