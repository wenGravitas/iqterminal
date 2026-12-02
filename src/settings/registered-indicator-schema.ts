import type { IndicatorDefinition } from '../indicators/model';
import { assertSettingsSchema, type ChartSettingField, type SettingsValues } from './schema';
/** Generic presentation for new registrations. Specialised adapters remain free
 * to use their incumbent normalizers and custom controls. No UI is eager-loaded. */
export function registeredIndicatorSchema(definition?: IndicatorDefinition) {
  if (!definition || definition.settingsSchema.some(field => !field.presentation)) return;
  const fields: ChartSettingField[] = definition.settingsSchema.map(field => ({ ...field.presentation!, key: field.key, label: field.label, defaultValue: field.defaultValue }));
  assertSettingsSchema(fields);
  const normalize = (source: SettingsValues): SettingsValues => {
    const values = structuredClone(definition.defaults);
    for (const field of fields) {
      const path = field.key.split('.'); let nested: unknown = source;
      for (const key of path) nested = nested && typeof nested === 'object' ? (nested as SettingsValues)[key] : undefined;
      const value = Object.hasOwn(source, field.key) ? source[field.key] : nested ?? field.defaultValue;
      let target = values;
      for (const key of path.slice(0,-1)) { if (!target[key] || typeof target[key] !== 'object' || Array.isArray(target[key])) target[key] = {}; target = target[key] as SettingsValues; }
      target[path.at(-1)!] = structuredClone(value);
      // Flat presentation paths are removed by serialize on commit.
      if (path.length > 1) values[field.key] = structuredClone(value);
    }
    return values;
  };
  const serialize = (source: SettingsValues) => { const values = normalize(source); for (const field of fields) if (field.key.includes('.')) delete values[field.key]; return values; };
  return { fields, defaults: normalize(definition.defaults), normalize, serialize, help: definition.description };
}
