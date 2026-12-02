/** Presentation metadata only. Domain validators and runtime owners remain authoritative. */
export const SETTINGS_TABS = ['Inputs', 'Style', 'Text', 'Coordinates', 'Levels', 'Visibility'] as const;
export type SettingsTab = typeof SETTINGS_TABS[number];
export type SettingsImpact = 'render' | 'compute' | 'data' | 'lifecycle';
export type SettingsValues = Record<string, unknown>;
export interface SettingsOption { value: string | number | boolean; label: string; preview?: string; previewLight?: string }
export interface SettingsControl {
  element: HTMLElement;
  read(): unknown;
  write(value: unknown): void;
  disable(disabled: boolean): void;
  dispose?(): void;
}
export interface ChartSettingField {
  key: string; label: string; tab: SettingsTab; section?: string;
  kind: 'boolean' | 'number' | 'text' | 'textarea' | 'color' | 'select' | 'multiselect' | 'custom';
  /** Semantic presentation changes controls, never persistence or domain types. */
  presentation?: { type: 'opacity' | 'slider' | 'width' | 'pattern' | 'font-size' | 'segmented' | 'duration' | 'datetime' | 'gradient' | 'amount'; scale?: number; unit?: string };
  plot?: { id: string; label: string };
  advanced?: boolean;
  defaultValue?: unknown; allowEmpty?: boolean; impact: SettingsImpact;
  /** Composite editors may distinguish presentation from analytical changes. */
  classifyImpact?: (before:unknown,after:unknown)=>SettingsImpact;
  renderPreview?: (before:unknown,after:unknown)=>unknown;
  min?: number; max?: number; step?: number; integer?: boolean; maxLength?: number;
  options?: readonly SettingsOption[]; tooltip?: string;
  visible?: (values: Readonly<SettingsValues>) => boolean;
  enabled?: (values: Readonly<SettingsValues>) => boolean;
  validate?: (value: unknown, values: Readonly<SettingsValues>) => string | undefined;
  custom?: (value: unknown, changed: () => void) => SettingsControl;
}
export function sameSetting(a: unknown, b: unknown) { return Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b); }
export function changedSettings(before: SettingsValues, after: SettingsValues) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => !sameSetting(before[key], after[key]));
}
const impactRank: Record<SettingsImpact, number> = { render: 0, compute: 1, data: 2, lifecycle: 3 };
export function settingsImpact(fields: readonly ChartSettingField[], keys: readonly string[], before?:SettingsValues, after?:SettingsValues): SettingsImpact {
  return keys.reduce<SettingsImpact>((impact, key) => {
    const field=fields.find(field=>field.key===key);
    const next=field?.classifyImpact&&before&&after?field.classifyImpact(before[key],after[key]):field?.impact??'lifecycle';
    return impactRank[next] > impactRank[impact] ? next : impact;
  }, 'render');
}
export function validateSettingsFields(fields: readonly ChartSettingField[], values: SettingsValues) {
  const errors = new Map<string, string>();
  for (const field of fields) {
    if (field.visible?.(values) === false || field.enabled?.(values) === false) continue;
    const value = values[field.key]; let error: string | undefined;
    if (field.kind === 'number' && (typeof value !== 'number' || !Number.isFinite(value)
      || field.integer && !Number.isInteger(value) || field.min !== undefined && value < field.min
      || field.max !== undefined && value > field.max)) error = `Enter ${field.label.toLowerCase()} within the allowed range.`;
    if (field.kind === 'boolean' && typeof value !== 'boolean') error = `${field.label} must be on or off.`;
    if (field.kind === 'color' && !(field.allowEmpty && value === '') && (typeof value !== 'string' || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value))) error = `Choose a valid ${field.label.toLowerCase()}.`;
    if (['text', 'textarea'].includes(field.kind) && (typeof value !== 'string' || value.length > (field.maxLength ?? 4096))) error = `${field.label} is too long.`;
    if (field.kind === 'select' && !field.options?.some(option => option.value === value)) error = `Choose a supported ${field.label.toLowerCase()}.`;
    if (field.kind === 'multiselect' && (!Array.isArray(value) || value.some(item => !field.options?.some(option => option.value === item)))) error = `Choose supported ${field.label.toLowerCase()}.`;
    error ??= field.validate?.(value, values);
    if (error) errors.set(field.key, error);
  }
  return errors;
}
export function assertSettingsSchema(fields: readonly ChartSettingField[]) {
  const keys = new Set<string>();
  for (const field of fields) {
    if (!field.key || field.key.split('.').some(key => ['__proto__', 'prototype', 'constructor'].includes(key)) || keys.has(field.key)) throw Error('Invalid or duplicate settings key');
    if (!SETTINGS_TABS.includes(field.tab) || !(field.impact in impactRank) || field.kind === 'custom' && !field.custom) throw Error(`Invalid settings schema: ${field.key}`);
    keys.add(field.key);
  }
}
