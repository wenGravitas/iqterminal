import { opacity, width, pattern, fontSize, segmented, plot } from './presentation';
import type { Drawing, DrawingPatch, SettingsField } from 'openalgo-charts/draw';
import { captureDrawingSettings, drawingSettingsPatch, iqDrawingSettingsSchema } from '../chart/drawing-settings';
import { chartIntervals, intervals } from '../feed/protocol';
import type { ChartSettingField, SettingsValues } from './schema';
import { levelsControl } from './levels-control';
import { timeframeControl } from './timeframe-control';
import { allTimeframes, drawingTimeframes, parseTimeframeVisibility, timeframeAllowed,type VisibilityInterval } from './timeframe-visibility';
export interface DrawingCoordinateHints {available?:boolean;offsets?:readonly (number|null)[];unknownTimes?:readonly boolean[]}
function adaptField(field: SettingsField): ChartSettingField {
  const tab = field.path.startsWith('text.') || field.path === 'style.showLabels' ? 'Text' : field.kind === 'levels' || field.group === 'levels' ? 'Levels' : field.group === 'visibility' ? 'Visibility' : field.path === 'space' ? 'Coordinates' : 'Style';
  const options = field.kind === 'interval' ? [{ value: '', label: 'Any interval' }, ...intervals.map(value => ({ value, label: value }))] : field.kind === 'lineStyle' && !field.options?.length ? ['solid', 'dashed', 'dotted'].map(value => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })) : field.options;
  return { key: field.path, label: field.label, tab, section: field.path.startsWith('props.iqterminal') ? 'Object labels' : field.group === 'fill' ? 'Fill' : field.group === 'line' ? 'Line' : undefined,
    kind: field.kind === 'opacity' ? 'number' : field.kind === 'interval' || field.kind === 'lineStyle' ? 'select' : field.kind === 'levels' ? 'custom' : field.path === 'text.value' ? 'textarea' : field.kind,
    ...(field.kind === 'levels' ? { custom: levelsControl, validate: (value: unknown) => !Array.isArray(value) || value.length > 64 || value.some(level => !Number.isFinite(level.ratio) || typeof level.label !== 'string' && level.label !== undefined || level.label?.length > 80 || level.color && !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(level.color)) ? 'Enter valid level values, labels and HEX colours (up to 64 levels).' : undefined } : {}),
    presentation: ['style.fillOpacity','text.backgroundOpacity'].includes(field.path) ? opacity() : field.kind === 'opacity' ? opacity() : field.kind === 'lineStyle' ? pattern : ['style.lineWidth','text.borderWidth'].includes(field.path) ? width : field.path === 'text.fontSize' ? fontSize : ['text.bold','text.italic','text.horizontalAlign','text.verticalAlign','text.valign','text.align','text.position'].includes(field.path) ? segmented : undefined,
    plot: field.group === 'line' && ['style.color','style.lineWidth','style.lineStyle'].includes(field.path) ? plot('stroke','Line') : field.group === 'fill' ? plot('fill','Fill') : undefined,
    visible: field.path === 'text.wrapWidth' ? values=>values['text.wrap']===true : field.path === 'props.iqterminalLabel' ? values=>values['props.iqterminalLabelState']==='custom' : field.path.startsWith('text.background') && field.path !== 'text.background' ? values=>values['text.background']===true : field.path.startsWith('text.border') && field.path !== 'text.border' ? values=>values['text.border']===true : undefined,
    defaultValue: field.defaultValue, min: field.min ?? (field.kind === 'opacity' ? 0 : undefined), max: field.max ?? (field.kind === 'opacity' ? 1 : undefined), step: field.step, options, impact: 'render' };
}
export function drawingSettingsAdapter(drawing: Drawing, theme?: Parameters<typeof captureDrawingSettings>[2], current: VisibilityInterval = '1m', coordinates:DrawingCoordinateHints={}) {
  const native = iqDrawingSettingsSchema(drawing.tool), fields = native.fields.filter(field => !field.path.startsWith('intervals.')).map(adaptField), values = captureDrawingSettings(drawing, native, theme);
  for(const field of fields)if(field.key==='props.iqterminalAnalysisInterval'&&typeof values[field.key]==='string'&&values[field.key]&&!field.options?.some(option=>option.value===values[field.key]))field.options=[...(field.options??[]),{value:values[field.key] as string,label:values[field.key] as string}];
  if (drawing.tool === 'fixed-range-volume-profile') { const width = fields.find(field => field.key === 'props.width'); if (width) width.presentation = { type: 'slider', scale: 1, unit: '%' }; }
  for (const field of fields) if (field.kind === 'color' && (values[field.key] === undefined || drawing.tool === 'fib-retracement' && ['style.fillColor', 'text.color'].includes(field.key))) {
    field.allowEmpty = true; field.tooltip = 'Automatic follows the native per-level colour.'; values[field.key] ??= '';
  }
  // The native controller converts anchor space when the space setting changes.
  // Coordinate edits remain in the space in which this edit session opened.
  const viewport = drawing.space === 'viewport', points = viewport ? drawing.viewportPoints ?? [] : drawing.points;
  if(coordinates.available===false)for(const field of fields)if(field.key==='space'){field.enabled=()=>false;field.tooltip='Load compatible candle history before changing coordinates.';}
  if(coordinates.available!==false)points.forEach((point, index) => {
    for (const axis of viewport ? ['x', 'y'] : ['price', 'time']) {
      const key = `point.${index}.${axis}`; values[key] = (point as unknown as Record<string, number>)[axis];
      fields.push({ key, label: `${axis === 'time' ? (coordinates.unknownTimes?.[index]?'Observed UTC anchor (seconds)':'Anchor time') : axis === 'price' ? 'Price' : axis.toUpperCase() + ' (pane fraction)'} ${index + 1}`, tab: 'Coordinates', kind: 'number', presentation:axis==='time'?{type:'datetime',scale:.001}:undefined, impact: 'render', min: viewport ? -10 : -1e15, max: viewport ? 10 : 1e15,
        enabled: next => (next.space ?? drawing.space ?? 'data') === (drawing.space ?? 'data')&&!(axis==='time'&&coordinates.unknownTimes?.[index]),...(axis==='time'&&coordinates.unknownTimes?.[index]?{tooltip:'Future event candles have no UTC time yet. Adjust the candle offset instead.'}:{}) });
    }
    const offset=coordinates.offsets?.[index];if(!viewport&&offset!=null){const key=`point.${index}.offset`;values[key]=offset;fields.push({key,label:`Candle offset ${index+1}`,tab:'Coordinates',kind:'number',impact:'render',min:-1000000,max:1000000,step:.01,tooltip:'Position relative to the observed candle anchor; future positions have no known UTC date.',enabled:next=>(next.space??drawing.space??'data')===(drawing.space??'data')});}
  });
  delete values['intervals.from']; delete values['intervals.to'];
  values.textColorExplicit = drawing.props?.iqterminalLabelTextColorExplicit === true;
  values.timeframes = drawingTimeframes(drawing.props, drawing.intervals);
  fields.push({ key: 'timeframes', label: 'Show on timeframes', tab: 'Visibility', kind: 'custom', impact: 'render', custom: (value, changed) => timeframeControl(value, changed, current), validate: value => { try { parseTimeframeVisibility(value); } catch (error) { return (error as Error).message; } } });
  const patch = (next: SettingsValues, changed: readonly string[]): DrawingPatch => {
    const edited = Object.fromEntries(changed.filter(key => native.fields.some(field => field.path === key)).map(key => [key, next[key]]));
    for (const field of fields) if (field.kind === 'color' && field.allowEmpty && edited[field.key] === '') edited[field.key] = undefined;
    const result = drawingSettingsPatch(drawing, edited, native, { textColorExplicit: changed.includes('textColorExplicit') ? next.textColorExplicit === true : changed.includes('text.color') ? true : undefined });
    for (const field of fields) if (field.kind === 'color' && field.allowEmpty && changed.includes(field.key) && next[field.key] === '') {
      const [root, key] = field.key.split('.');
      if (root === 'style') result.style = { ...result.style, [key!]: undefined };
      if (root === 'text') result.text = { value: drawing.text?.value ?? '', ...result.text, [key!]: undefined };
    }
    if (changed.includes('timeframes')) {
      const timeframes = parseTimeframeVisibility(next.timeframes), allowed = chartIntervals.filter(interval => timeframeAllowed(timeframes, interval));
      // Retain a conservative native envelope for older consumers; the host filter handles gaps.
      result.intervals = allowed.length && allowed.length !== chartIntervals.length ? { from: allowed[0]!, to: allowed.at(-1)! } : null;
      result.props = { ...drawing.props, ...result.props, iqterminalTimeframes: timeframes };
    }
    if (changed.some(key => key.startsWith('point.')) && !changed.includes('space')) {
      if (viewport) result.viewportPoints = (drawing.viewportPoints ?? []).map((point, index) => ({ ...point, x: Number(next[`point.${index}.x`]), y: Number(next[`point.${index}.y`]) }));
      else result.points = drawing.points.map((point, index) => ({ ...point, price: Number(next[`point.${index}.price`]), time: Number(next[`point.${index}.time`]) }));
    }
    return result;
  };
  const defaults = () => {
    const source: Drawing = { ...drawing, style: {}, text: drawing.text?.value === undefined ? undefined : { value: drawing.text.value }, props: { ...drawing.props, iqterminalLabelTextColorExplicit: false } };
    const defaults = captureDrawingSettings(source, native, theme);
    for (const field of fields) if (field.kind === 'color' && defaults[field.key] === undefined) defaults[field.key] = '';
    delete defaults['intervals.from']; delete defaults['intervals.to'];
    return { ...values, ...defaults, textColorExplicit: false, timeframes: allTimeframes() };
  };
  return { fields, values, patch, defaults };
}
/** Merge only supported drawing patch members; preserve identity and pane attachment. */
export function previewDrawing(drawing: Drawing, patch: DrawingPatch): Drawing {
  return { ...drawing, ...patch, style: { ...drawing.style, ...patch.style }, text: { ...drawing.text, ...patch.text }, props: { ...drawing.props, ...patch.props }, intervals: patch.intervals === null ? undefined : patch.intervals ?? drawing.intervals } as Drawing;
}
