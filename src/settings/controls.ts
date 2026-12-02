import type { ChartSettingField, SettingsControl } from './schema';
const recentColors: string[] = [];
export function colorControl(value: unknown, label: string, changed: () => void): SettingsControl {
  const element = document.createElement('span'); element.className = 'chart-setting-color';
  const picker = document.createElement('input'); picker.type = 'color'; picker.setAttribute('aria-label', `${label} picker`);
  const hex = document.createElement('input'); hex.type = 'text'; hex.maxLength = 9; hex.spellcheck = false; hex.setAttribute('aria-label', label); hex.placeholder = '#RRGGBB';
  const recent = document.createElement('select'); recent.setAttribute('aria-label', `${label} recent colours`); recent.add(new Option('Recent', ''));
  for (const color of recentColors) recent.add(new Option(color, color));
  const write = (next: unknown) => { hex.value = String(next ?? ''); const raw = hex.value.replace('#', ''); picker.value = /^([\da-f]{6}|[\da-f]{8})$/i.test(raw) ? '#' + raw.slice(0, 6) : /^[\da-f]{3,4}$/i.test(raw) ? '#' + [...raw.slice(0, 3)].map(c => c + c).join('') : '#000000'; };
  const remember = () => { if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex.value)) { const old = recentColors.indexOf(hex.value); if (old >= 0) recentColors.splice(old, 1); recentColors.unshift(hex.value); recentColors.length = Math.min(recentColors.length, 12); recent.replaceChildren(new Option('Recent', ''), ...recentColors.map(color => new Option(color, color))); } };
  picker.addEventListener('input', () => { hex.value = picker.value; changed(); });
  picker.addEventListener('change', remember);
  hex.addEventListener('input', () => { write(hex.value); changed(); }); hex.addEventListener('change', remember);
  recent.addEventListener('change', () => { if (recent.value) { write(recent.value); changed(); } });
  element.append(picker, hex, recent); write(value);
  return { element, read: () => hex.value, write, disable: disabled => { picker.disabled = hex.disabled = recent.disabled = disabled; } };
}
export function makeSettingControl(field: ChartSettingField, value: unknown, changed: () => void): SettingsControl {
  if (field.custom) return field.custom(value, changed);
  if (field.kind === 'color') return colorControl(value, field.label, changed);
  if (field.kind === 'multiselect') {
    const element = document.createElement('span'); element.className = 'chart-setting-multiselect';
    const boxes = (field.options ?? []).map(option => { const label = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.setAttribute('aria-label', option.label); input.addEventListener('change', changed); label.append(input, option.label); element.append(label); return { input, option }; });
    const write = (next: unknown) => { for (const { input, option } of boxes) input.checked = Array.isArray(next) && next.includes(option.value); }; write(value);
    return { element, read: () => boxes.filter(item => item.input.checked).map(item => item.option.value), write, disable: disabled => boxes.forEach(item => { item.input.disabled = disabled; }) };
  }
  const input = field.kind === 'select' ? document.createElement('select') : field.kind === 'textarea' ? document.createElement('textarea') : document.createElement('input');
  input.setAttribute('aria-label', field.label);
  if (input instanceof HTMLSelectElement) for (const option of field.options ?? []) input.add(new Option(option.label, String(option.value)));
  if (input instanceof HTMLInputElement) {
    input.type = field.kind === 'boolean' ? 'checkbox' : field.kind === 'number' ? 'number' : 'text';
    if (field.min !== undefined) input.min = String(field.min); if (field.max !== undefined) input.max = String(field.max);
    input.step = String(field.step ?? (field.integer ? 1 : 'any')); input.maxLength = field.maxLength ?? 4096;
  }
  if (input instanceof HTMLTextAreaElement) { input.rows = 3; input.maxLength = field.maxLength ?? 4096; }
  const write = (next: unknown) => { if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = next === true; else input.value = next === undefined || next === null ? '' : String(next); };
  const read = () => input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : field.kind === 'number' ? (input as HTMLInputElement).valueAsNumber : field.kind === 'select' ? field.options?.find(option => String(option.value) === input.value)?.value : input.value;
  input.addEventListener(field.kind === 'boolean' || field.kind === 'select' ? 'change' : 'input', changed); write(value);
  return { element: input, read, write, disable: disabled => { input.disabled = disabled; } };
}
