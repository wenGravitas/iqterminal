import { MAX_STUDIES_PER_CHART } from '../scripts/host';
import {aggregationSpec,type AggregationSpec} from '../aggregation/spec';
import { nativeDefinition, validateInstances, studyPins, type IndicatorInstance } from './model';
import { validateComposition, numericOutputId, numericOutputScaleId, compositionPaneId, compositionScaleId, type IndicatorCompositionState } from '../scripts/composition';
import { canonicalSeries, intervals, type CanonicalSeries, type Interval } from '../feed/protocol';
import { parseTimeframeVisibility } from '../settings/timeframe-visibility';
import type { IQDrawingTemplateStorage } from '../chart/drawing-templates';

export const INDICATOR_TEMPLATE_KEY = 'iqterminal:indicator-templates:v1';
export interface IndicatorPreset {
  definitionId: string; settingsVersion: number; settings: Record<string, unknown>;
  timeframes?: IndicatorInstance['timeframes']; revisionId?: string; quantityUnits?: 'btc' | 'usdt';
}
export interface IndicatorPaneLayout { members: string[]; weight: number; collapsed: boolean }
export interface IndicatorCollection {
  paneLayout?: IndicatorPaneLayout[]; quantityUnits?: 'btc' | 'usdt';
  indicators: IndicatorInstance[]; composition: IndicatorCompositionState; paneOrder: string[];
  market?: CanonicalSeries; interval?: Interval; aggregation?:AggregationSpec; chartType?: 'candle' | 'footprint';
}
/** A market-only template retains the chart's aggregation. A legacy timeframe
 * template replaces any custom aggregation with that saved fixed interval. */
export function indicatorCollectionSeries(collection:IndicatorCollection,current:CanonicalSeries):CanonicalSeries {
 const market=collection.market??current;
 return {...market,instrument:market.instrument,interval:collection.interval??current.interval,
  aggregation:collection.aggregation??(collection.interval?undefined:current.aggregation)};
}
export interface IndicatorTemplateRecord {
  id: string; name: string; favorite: boolean; revision: number; updatedAt: number;
  kind: 'preset' | 'collection'; preset?: IndicatorPreset; collection?: IndicatorCollection;
}
export interface IndicatorTemplateCatalog {
  version: 1; revision: number; records: IndicatorTemplateRecord[]; defaults: Record<string, string>;
}
const fail = (message: string): never => { throw Error(message); };
const object = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : fail('Expected a template object.');
const text = (v: unknown, max = 160): string => typeof v === 'string' && v.trim() && v.length <= max && !/[\u0000-\u001f]/.test(v) ? v.trim() : fail('Invalid template name or identifier.');
/** Imports contain configuration only, never source, tokens, or prototype keys. */
function safe(value: unknown, depth = 0): void {
  if (depth > 12) fail('Template nesting is too deep.');
  if (value === null || typeof value === 'boolean' || typeof value === 'string' && value.length <= 16000 || typeof value === 'number' && Number.isFinite(value)) return;
  if (Array.isArray(value)) { if (value.length > 512) fail('Template array is too large.'); value.forEach(v => safe(v, depth + 1)); return; }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const entries = Object.entries(value); if (entries.length > 256) fail('Template object is too large.');
    for (const [key, v] of entries) { if (/^(?:__proto__|prototype|constructor|password|secret|privateKey|apiKey|accessToken|refreshToken|credentials)$/i.test(key)) fail('Unsafe template property.'); if (v !== undefined) safe(v, depth + 1); }
    return;
  }
  fail('Template must contain finite JSON configuration values.');
}
export function presetKey(preset: Pick<IndicatorPreset, 'definitionId' | 'revisionId'>) { return preset.definitionId + (preset.revisionId ? '@' + preset.revisionId : ''); }
export function parseIndicatorPreset(value: unknown): IndicatorPreset {
  safe(value); const raw = object(value), definitionId = text(raw.definitionId), settingsVersion = raw.settingsVersion;
  if (!Number.isInteger(settingsVersion) || settingsVersion < 1) fail('Invalid settings version.');
  const settings = structuredClone(object(raw.settings));
  if (JSON.stringify(settings).length > 12000) fail('Indicator settings are too large.');
  if (raw.quantityUnits !== undefined && raw.quantityUnits !== 'btc' && raw.quantityUnits !== 'usdt') fail('Unsupported quantity unit.');
  return { definitionId, settingsVersion, settings, ...(raw.quantityUnits ? { quantityUnits: raw.quantityUnits } : {}), ...(raw.timeframes === undefined ? {} : { timeframes: parseTimeframeVisibility(raw.timeframes) }), ...(raw.revisionId === undefined ? {} : { revisionId: text(raw.revisionId) }) };
}
export function indicatorPreset(instance: IndicatorInstance): IndicatorPreset {
  return parseIndicatorPreset({ definitionId: instance.definitionId, settingsVersion: instance.settingsVersion, settings: instance.settings, ...(instance.timeframes ? { timeframes: instance.timeframes } : {}), ...(instance.script ? { revisionId: instance.script.revisionId } : {}) });
}
export function applyIndicatorPreset(instance: IndicatorInstance, value: IndicatorPreset): IndicatorInstance {
  const preset = parseIndicatorPreset(value);
  if (presetKey(preset) !== presetKey(indicatorPreset(instance)) || preset.settingsVersion !== instance.settingsVersion) fail('Preset belongs to a different indicator, settings version or pinned script revision.');
  return { ...structuredClone(instance), settings: preset.settings, timeframes: preset.timeframes };
}
/** Validate configuration structurally without deleting unknown future records from storage. */
export function parseIndicatorPaneLayout(value: unknown, ids?: ReadonlySet<string>): IndicatorPaneLayout[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 24) fail('Invalid indicator pane layout.');
  return (value as unknown[]).map(raw => {
    const p = object(raw);
    if (!Array.isArray(p.members) || !p.members.length || p.members.length > 24 || p.members.some((id: unknown) => typeof id !== 'string' || id.length > 120 || ids && id !== '@price' && !ids.has(id))) fail('Invalid pane members.');
    if (typeof p.weight !== 'number' || !Number.isFinite(p.weight) || p.weight <= 0 || p.weight > 100 || typeof p.collapsed !== 'boolean') fail('Invalid pane dimensions.');
    return { members: [...p.members], weight: p.weight, collapsed: p.collapsed };
  });
}
export function validIndicatorPaneLayout(value: unknown, ids: ReadonlySet<string>): IndicatorPaneLayout[] {
  try { return parseIndicatorPaneLayout(value).map(p => ({ ...p, members: p.members.filter(id => id === '@price' || ids.has(id)) })).filter(p => p.members.length); } catch { return []; }
}
export function parseIndicatorCollection(value: unknown): IndicatorCollection {
  safe(value); const raw = object(value);
  if (!Array.isArray(raw.indicators) || raw.indicators.length > 24) fail('A template supports at most 24 indicators.');
  const ids = new Set<string>(), singles = new Set<string>();
  const instances = raw.indicators.map((v: unknown) => {
    const i = object(v), id = text(i.instanceId, 120), definitionId = text(i.definitionId), definition = nativeDefinition(definitionId);
    if (ids.has(id)) fail('Duplicate indicator instance.'); ids.add(id);
    if (definition?.multiplicity === 'single' && singles.has(definitionId)) fail('Duplicate single-instance indicator.'); singles.add(definitionId);
    if (i.source?.kind !== 'chart' || typeof i.visible !== 'boolean') fail('Unsupported indicator source or visibility.');
    if (!['pane','overlay','attachment','price-presentation'].includes(i.placement)) fail('Invalid indicator placement.');
    const preset = parseIndicatorPreset(i);
    const clean: IndicatorInstance = { instanceId: id, definitionId, settingsVersion: preset.settingsVersion, settings: preset.settings, visible: i.visible, source: { kind: 'chart' }, placement: i.placement,
      ...(preset.timeframes ? { timeframes: preset.timeframes } : {}), ...(i.paneId ? { paneId: text(i.paneId, 120) } : {}), ...(typeof i.priceGrid === 'boolean' ? { priceGrid: i.priceGrid } : {}),
      ...(i.numericInputs ? { numericInputs: structuredClone(i.numericInputs) } : {}), ...(i.plotScaleIds ? { plotScaleIds: structuredClone(i.plotScaleIds) } : {}), ...(i.script ? { script: structuredClone(i.script) } : {}) };
    if (clean.script && (definitionId !== 'script:' + clean.script.scriptId || studyPins([clean]).length !== 1)) fail('Invalid script revision pin.');
    if (clean.script) { const pin = studyPins([clean])[0]; clean.script = { scriptId: pin.scriptId, revisionId: pin.revisionId, title: pin.title, description: pin.description }; }
    if (definitionId.startsWith('script:') && !clean.script) fail('Missing script revision pin.');
    return clean;
  });
  if (raw.composition?.version !== 1) fail('Unsupported composition version.');
  const composition = validateComposition(raw.composition, [...ids]);
  for (const pane of [...(raw.composition.panes ?? []), ...(raw.composition.embeddedBands ?? [])]) if (!Array.isArray(pane.memberIds) || pane.memberIds.some((id: unknown) => typeof id !== 'string' || !ids.has(id))) fail('Composition pane refers to an absent indicator.');
  // The normal workspace loader repairs stale references. A template must reject
  // them before replacing the target collection instead of silently dropping them.
  const originalComposition = object(raw.composition);
  for (const key of ['panes','embeddedBands','plots','scales','opaqueLegacyPanes']) if (!Array.isArray(originalComposition[key]) || originalComposition[key].length !== (composition as any)[key].length) fail(`Invalid composition ${key}.`);
  const ordered = orderIndicatorDependencies(instances);
  for (const i of ordered) {
    const normalized = validateInstances([i])[0];
    if (!normalized || Object.keys(normalized.numericInputs ?? {}).length !== Object.keys(i.numericInputs ?? {}).length) fail('Invalid numeric input reference.');
    if (Object.keys(normalized.plotScaleIds ?? {}).length !== Object.keys(i.plotScaleIds ?? {}).length) fail('Invalid price scale reference.');
  }
  if (!Array.isArray(raw.paneOrder) || raw.paneOrder.length > 64 || raw.paneOrder.some((id: unknown) => typeof id !== 'string' || id.length > 160)) fail('Invalid pane order.');
  const market = raw.market === undefined ? undefined : canonicalSeries(raw.market) ?? fail('Unsupported saved market.');
  if (raw.interval !== undefined && !intervals.includes(raw.interval)) fail('Unsupported saved timeframe.');
  const aggregation=raw.aggregation===undefined?undefined:aggregationSpec(raw.aggregation);
  if (raw.chartType !== undefined && !['candle','footprint'].includes(raw.chartType)) fail('Unsupported chart type.');
  if (raw.quantityUnits !== undefined && raw.quantityUnits !== 'btc' && raw.quantityUnits !== 'usdt') fail('Unsupported quantity unit.');
  return { indicators: instances, composition, ...(raw.quantityUnits ? { quantityUnits: raw.quantityUnits } : {}), paneLayout: parseIndicatorPaneLayout(raw.paneLayout, ids), paneOrder: [...raw.paneOrder], ...(market ? { market } : {}), ...(raw.interval ? { interval: raw.interval } : {}), ...(aggregation?{aggregation}:{}), ...(raw.chartType ? { chartType: raw.chartType } : {}) };
}
export function orderIndicatorDependencies(instances: readonly IndicatorInstance[]): IndicatorInstance[] {
  const byId = new Map(instances.map(i => [i.instanceId, i])), visited = new Set<string>(), active = new Set<string>(), result: IndicatorInstance[] = [];
  function visit(i: IndicatorInstance) {
    if (active.has(i.instanceId)) fail('Indicator dependency cycle.'); if (visited.has(i.instanceId)) return;
    active.add(i.instanceId);
    for (const ref of Object.values(i.numericInputs ?? {})) {
      const source = byId.get(ref.instanceId); if (!source) fail('Template refers to an indicator outside this chart.');
      if (ref.outputId !== numericOutputId(ref.instanceId, ref.plotKey)) fail('Invalid numeric output identity.');
      visit(source!);
    }
    active.delete(i.instanceId); visited.add(i.instanceId); result.push(i);
  }
  instances.forEach(visit); return result;
}
export function assertCollectionCompatible(collection: IndicatorCollection) {
  if (collection.indicators.filter(i => i.script).length > MAX_STUDIES_PER_CHART) fail(`A chart supports at most ${MAX_STUDIES_PER_CHART} scripted studies.`);
  for (const i of collection.indicators) {
    for (const ref of Object.values(i.numericInputs ?? {})) { const source = collection.indicators.find(p => p.instanceId === ref.instanceId)!; if (!source.script && !['native.multi-venue-cvd','native.raw-open-interest','native.composition-sma'].includes(source.definitionId)) fail(`Indicator ${source.definitionId} does not expose composable numeric outputs.`); if (source.definitionId === 'native.composition-sma' && ref.plotKey !== 'p0') fail('SMA exposes only its p0 output.'); }
    const definition = nativeDefinition(i.definitionId);
    if (!definition && !i.script) fail(`Indicator ${i.definitionId} is not installed.`);
    if (i.settingsVersion !== (definition?.settingsVersion ?? 1)) fail(`Unsupported settings version for ${i.definitionId}.`);
  }
}
/** Remap only reference-bearing properties; setting strings and labels are untouched. */
export function remapIndicatorCollection(value: IndicatorCollection, id: () => string = () => crypto.randomUUID()) {
  const collection = parseIndicatorCollection(value), ids = new Map<string, string>();
  for (const i of collection.indicators) ids.set(i.instanceId, `template-${id()}`);
  for (const pane of collection.composition.panes) if (pane.id !== '@price') ids.set(pane.id, `template-pane-${id()}`);
  for (const band of collection.composition.embeddedBands) ids.set(band.id, `template-band-${id()}`);
  const reference = (value: string) => {
    if (ids.has(value)) return ids.get(value)!;
    if (!/^(?:pane:|output:|plot:|scale:|overlay:|composition:|numeric:)/.test(value)) return value;
    // Replace longest identities first, with placeholders to avoid recursive substitution.
    let result = value; const entries = [...ids].sort((a,b) => b[0].length - a[0].length);
    entries.forEach(([old], n) => { result = result.split(old).join(`\u0000${n}\u0000`); });
    entries.forEach(([,fresh], n) => { result = result.split(`\u0000${n}\u0000`).join(fresh); }); return result;
  };
  const remap = (value: any, key = ''): any => {
    if (['settings','script','title','name','definitionId','contextId','schemaId','outputKey','plotKey','unit','aggregation'].includes(key)) return value;
    if (typeof value === 'string') return reference(value);
    if (Array.isArray(value)) return value.map(v => remap(v));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k, remap(v,k)]));
    return value;
  };
  // Script pins repeat pane/input/scale references: remap those explicitly.
  // Unit scales encode pane identity in a hash, so string replacement cannot
  // remap them. Preserve native default-scale semantics and shared assignments.
  for (const instance of collection.indicators) for (const unit of ['BTC','USDT','USD']) {
    const oldPane = instance.paneId ?? compositionPaneId(instance.instanceId), newPane = reference(oldPane);
    const oldScale = numericOutputScaleId(oldPane, '', unit), newScale = numericOutputScaleId(newPane, '', unit);
    ids.set(oldScale,newScale); ids.set(compositionScaleId(oldScale),compositionScaleId(newScale));
  }
  const engineScales = new Set([...collection.composition.scales.map(s=>s.engineScaleId), ...collection.indicators.flatMap(i=>Object.values(i.plotScaleIds??{}))]);
  for (const oldScale of engineScales) if (oldScale.startsWith('overlay:') && !ids.has(oldScale)) {
    const fresh = `overlay:template-${id()}` as import('openalgo-charts').PriceScaleId;
    ids.set(oldScale,fresh); ids.set(compositionScaleId(oldScale),compositionScaleId(fresh));
  }
  const result = remap(collection) as IndicatorCollection;
  result.indicators.forEach(i => { if (i.script) i.script = { ...i.script, ...(i.script.paneId ? { paneId: reference(i.script.paneId) } : {}), ...(i.script.numericInputs ? { numericInputs: remap(i.script.numericInputs) } : {}), ...(i.script.plotScaleIds ? { plotScaleIds: remap(i.script.plotScaleIds) } : {}) }; });
  return parseIndicatorCollection(result);
}
export function parseIndicatorTemplateCatalog(value: unknown): IndicatorTemplateCatalog {
  if (typeof value === 'string') { if (value.length > 2_000_000) fail('Template catalog exceeds 2 MB.'); value = JSON.parse(value); }
  safe(value); const raw = object(value);
  if (raw.version !== 1 || !Number.isSafeInteger(raw.revision) || raw.revision < 0) fail('Unsupported indicator template catalog version.');
  if (!Array.isArray(raw.records) || raw.records.length > 100) fail('Template catalog supports at most 100 records.');
  const ids = new Set<string>();
  const records: IndicatorTemplateRecord[] = raw.records.map((v: unknown) => {
    const r = object(v), id = text(r.id, 120); if (ids.has(id)) fail('Duplicate template identifier.'); ids.add(id);
    if (!Number.isSafeInteger(r.revision) || r.revision < 1 || !Number.isSafeInteger(r.updatedAt) || r.updatedAt < 0 || typeof r.favorite !== 'boolean') fail('Invalid template metadata.');
    const base = { id, name: text(r.name, 64), favorite: r.favorite, revision: r.revision, updatedAt: r.updatedAt };
    if (r.kind === 'preset') return { ...base, kind: 'preset', preset: parseIndicatorPreset(r.preset) };
    if (r.kind === 'collection') return { ...base, kind: 'collection', collection: parseIndicatorCollection(r.collection) };
    return fail('Unknown template kind.');
  });
  const defaults: Record<string,string> = {};
  for (const [key,id] of Object.entries(object(raw.defaults))) { const preset = records.find(r => r.id === id)?.preset; if (!preset || presetKey(preset) !== key) fail('Invalid default preset reference.'); defaults[key] = id as string; }
  return { version: 1, revision: raw.revision, records, defaults };
}
export class IndicatorTemplateRepository {
  constructor(private storage: IQDrawingTemplateStorage, private id: () => string = () => crypto.randomUUID()) {}
  // Read every operation so independent charts/tabs never overwrite a stale cache.
  load(): IndicatorTemplateCatalog { const raw = this.storage.read(); return raw === null ? { version: 1, revision: 0, records: [], defaults: {} } : parseIndicatorTemplateCatalog(raw); }
  private commit(value: IndicatorTemplateCatalog) { const clean = parseIndicatorTemplateCatalog({ ...value, revision: value.revision + 1 }); const json = JSON.stringify(clean); if (json.length > 2_000_000) fail('Template catalog exceeds 2 MB.'); this.storage.write(json); return structuredClone(clean); }
  save(name: string, payload: { preset: IndicatorPreset } | { collection: IndicatorCollection }, updateId?: string) {
    const catalog = this.load(), old = updateId ? catalog.records.find(r => r.id === updateId) : undefined;
    if (updateId && !old) fail('Template no longer exists.');
    const record: IndicatorTemplateRecord = { id: old?.id ?? this.id(), name, favorite: old?.favorite ?? false, revision: (old?.revision ?? 0) + 1, updatedAt: Date.now(), kind: 'preset' in payload ? 'preset' : 'collection', ...payload };
    if (old && (old.kind !== record.kind || old.preset && presetKey(old.preset) !== presetKey((record.preset)!))) fail('Cannot change template identity.');
    catalog.records = old ? catalog.records.map(r => r.id === old.id ? record : r) : [...catalog.records, record]; this.commit(catalog); return record.id;
  }
  edit(id: string, change: { name?: string; favorite?: boolean } | 'delete' | 'duplicate') {
    const c = this.load(), record = c.records.find(r => r.id === id); if (!record) fail('Template no longer exists.');
    if (change === 'delete') { c.records = c.records.filter(r => r.id !== id); c.defaults = Object.fromEntries(Object.entries(c.defaults).filter(([,v]) => v !== id)); }
    else if (change === 'duplicate') c.records.push({ ...structuredClone(record!), id: this.id(), name: (record!.name + ' copy').slice(0,64), revision: 1, updatedAt: Date.now() });
    else Object.assign(record!, change, { revision: record!.revision + 1, updatedAt: Date.now() });
    return this.commit(c);
  }
  setDefault(key: string, id: string | null) { const c = this.load(); if (id === null) delete c.defaults[key]; else c.defaults[key] = id; return this.commit(c); }
  defaultPreset(instance: IndicatorInstance) { const c = this.load(); return c.records.find(r => r.id === c.defaults[presetKey(indicatorPreset(instance))])?.preset; }
  defaultFor(instance: IndicatorInstance) { const preset = this.defaultPreset(instance); return preset ? applyIndicatorPreset(instance, preset) : instance; }
  export() { return JSON.stringify(this.load(), null, 2); }
  import(json: string) { const incoming = parseIndicatorTemplateCatalog(json), current = this.load(); if (incoming.records.some(r => current.records.some(c => c.id === r.id))) fail('Import contains existing IDs. Delete conflicting records or import into an empty catalog.'); return this.commit({ ...current, records: [...current.records, ...incoming.records], defaults: { ...current.defaults, ...incoming.defaults } }); }
}
export function localIndicatorTemplates(storage: Pick<Storage, 'getItem' | 'setItem'>) { return new IndicatorTemplateRepository({ read: () => storage.getItem(INDICATOR_TEMPLATE_KEY), write: value => storage.setItem(INDICATOR_TEMPLATE_KEY, value) }); }
