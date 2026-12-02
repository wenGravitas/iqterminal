import type { Drawing, DrawingPatch, SettingsField } from 'openalgo-charts/draw';
import { captureDrawingSettings, drawingSettingsPatch, iqDrawingSettingsSchema } from '../chart/drawing-settings';
import { intervals } from '../feed/protocol';
import type { ChartSettingField, SettingsValues } from './schema';
function adaptField(field: SettingsField): ChartSettingField {
  const tab = field.path.startsWith('text.') ? 'Text' : field.kind === 'levels' || field.group === 'levels' ? 'Levels' : field.group === 'visibility' || field.path.startsWith('intervals.') || field.path === 'visible' ? 'Visibility' : 'Style';
  const options = field.kind === 'interval' ? [{ value: '', label: 'Any interval' }, ...intervals.map(value => ({ value, label: value }))] : field.kind === 'lineStyle' && !field.options?.length ? ['solid', 'dashed', 'dotted'].map(value => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })) : field.options;
  return { key: field.path, label: field.label, tab, section: field.path.startsWith('props.iqterminal') ? 'Object metadata' : field.group === 'fill' ? 'Fill' : undefined,
    kind: field.kind === 'opacity' ? 'number' : field.kind === 'interval' || field.kind === 'lineStyle' ? 'select' : field.kind === 'levels' ? 'textarea' : field.path === 'text.value' ? 'textarea' : field.kind,
    defaultValue: field.defaultValue, min: field.min ?? (field.kind === 'opacity' ? 0 : undefined), max: field.max ?? (field.kind === 'opacity' ? 1 : undefined), step: field.step, options, impact: 'render' };
}
export function drawingSettingsAdapter(drawing: Drawing, theme?: Parameters<typeof captureDrawingSettings>[2]) {
  const native = iqDrawingSettingsSchema(drawing.tool), fields = native.fields.map(adaptField), values = captureDrawingSettings(drawing, native, theme);
  // R1 representative uses data-space anchors. All native style keys remain native.
  if (drawing.space !== 'viewport') drawing.points.forEach((point, index) => {
    const key = `point.${index}.price`; values[key] = point.price;
    fields.push({ key, label: `Price ${index + 1}`, tab: 'Coordinates', kind: 'number', impact: 'render', min: -1e15, max: 1e15 });
  });
  for (const field of native.fields) if (field.kind === 'levels') values[field.path] = JSON.stringify(values[field.path] ?? []);
  const patch = (next: SettingsValues, changed: readonly string[]): DrawingPatch => {
    const edited = Object.fromEntries(changed.filter(key => native.fields.some(field => field.path === key)).map(key => [key, next[key]]));
    for (const field of native.fields) if (field.kind === 'levels' && field.path in edited) edited[field.path] = JSON.parse(String(edited[field.path]));
    if ('intervals.from' in edited || 'intervals.to' in edited) { edited['intervals.from'] = next['intervals.from']; edited['intervals.to'] = next['intervals.to']; }
    const result = drawingSettingsPatch(drawing, edited, native, { textColorExplicit: changed.includes('text.color') ? true : undefined });
    if (changed.some(key => key.startsWith('point.'))) result.points = drawing.points.map((point, index) => ({ ...point, price: Number(next[`point.${index}.price`]) }));
    return result;
  };
  const defaults = () => {
    const source: Drawing = { ...drawing, style: {}, text: drawing.text?.value === undefined ? undefined : { value: drawing.text.value }, props: { ...drawing.props, iqterminalLabelTextColorExplicit: false } };
    const defaults = captureDrawingSettings(source, native, theme);
    return { ...values, ...defaults };
  };
  return { fields, values, patch, defaults };
}
/** Merge only supported drawing patch members; preserve identity and pane attachment. */
export function previewDrawing(drawing: Drawing, patch: DrawingPatch): Drawing {
  return { ...drawing, ...patch, style: { ...drawing.style, ...patch.style }, text: { ...drawing.text, ...patch.text }, props: { ...drawing.props, ...patch.props }, intervals: patch.intervals === null ? undefined : patch.intervals ?? drawing.intervals } as Drawing;
}
