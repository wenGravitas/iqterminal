import { amountControl } from './amount-control';
import type { ChartSettingField, SettingsControl } from './schema';
import { visualColorControl, rangeControl, choiceControl, segmentedControl, unitControl } from './visual-controls';
export const colorControl = visualColorControl;
export function makeSettingControl(field: ChartSettingField, value: unknown, changed: () => void): SettingsControl {
  if (field.custom) return field.custom(value, changed);
  if (field.presentation?.type === 'amount') return amountControl(field,value,changed);
  if (field.kind === 'color') return colorControl(value, field.label, changed, field.allowEmpty);
  if (field.presentation?.type === 'opacity' || field.presentation?.type === 'slider') return rangeControl(field,value,changed);
  if (['width','pattern','font-size','gradient'].includes(field.presentation?.type ?? '')) return choiceControl(field,value,changed);
  if (field.presentation?.type === 'segmented') return segmentedControl(field,value,changed);
  if (field.presentation?.type === 'duration' || field.presentation?.type === 'datetime') return unitControl(field,value,changed);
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
