import { indicatorPreset, presetKey, type IndicatorPreset, type IndicatorCollection, type IndicatorTemplateRecord, type IndicatorTemplateRepository } from '../indicators/templates';
import {aggregationLabel} from '../aggregation/spec';
import type { IndicatorInstance } from '../indicators/model';
import type { SettingsAction } from './dialog';
import type { SettingsValues } from './schema';

export function indicatorPresetActions(repository: IndicatorTemplateRepository, instance: IndicatorInstance, parent: HTMLElement, encode: (values: SettingsValues) => IndicatorPreset, decode: (preset: IndicatorPreset, values: SettingsValues) => SettingsValues): SettingsAction[] {
  const key = presetKey(indicatorPreset(instance));
  const records = repository.load().records.filter(r => r.preset && presetKey(r.preset) === key);
  return [
    ...records.sort((a,b) => Number(b.favorite)-Number(a.favorite) || a.name.localeCompare(b.name)).map(record => ({ id: 'preset:' + record.id, label: `${record.favorite ? '★ ' : ''}${record.name}`, run: (values: SettingsValues) => { const preset = repository.load().records.find(r => r.id === record.id)?.preset; if (!preset || preset.settingsVersion !== instance.settingsVersion) throw Error('Preset is missing or uses a different settings version.'); return decode(preset, values); } })),
    { id: 'save-preset', label: 'Save as new preset…', run: values => { const name = window.prompt('Indicator preset name'); if (name?.trim()) repository.save(name.trim(), { preset: encode(values) }); } },
    { id: 'save-default', label: 'Save as user default', run: values => { const existing = repository.load(), id = existing.defaults[key], record = existing.records.find(r => r.id === id); const saved = repository.save(record?.name ?? 'User default', { preset: encode(values) }, id); repository.setDefault(key, saved); } },
    { id: 'clear-default', label: 'Use factory default for new indicators', run: () => { repository.setDefault(key, null); } },
    { id: 'manage-presets', label: 'Manage presets…', close: true, run: values => { openTemplateManager(parent, repository, { kind: 'preset', key, current: () => ({ preset: encode(values) }) }); } },
  ];
}
interface ManagerOptions {
  kind: 'preset' | 'collection'; key?: string;
  current: (record?: IndicatorTemplateRecord) => { preset: IndicatorPreset } | { collection: IndicatorCollection };
  apply?: (record: IndicatorTemplateRecord) => Promise<void>;
}
export function openTemplateManager(parent: HTMLElement, repository: IndicatorTemplateRepository, options: ManagerOptions) {
  const dialog = document.createElement('dialog'); dialog.className = 'indicator-settings indicator-template-manager chart-object-settings'; dialog.setAttribute('aria-label', options.kind === 'preset' ? 'Manage indicator presets' : 'Manage indicator templates');
  const header = document.createElement('header'), title = document.createElement('h2'), close = document.createElement('button'); title.textContent = options.kind === 'preset' ? 'Indicator presets' : 'Indicator templates'; close.textContent = 'Close'; close.type = 'button'; header.append(title,close);
  const search = document.createElement('input'); search.type = 'search'; search.placeholder = 'Search templates'; search.setAttribute('aria-label','Search templates');
  const list = document.createElement('div'), status = document.createElement('p'); status.setAttribute('role','status'); const footer = document.createElement('footer');
  let busy = false;
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!busy) dialog.close(); } });
  const run = async (action: () => void | Promise<void>) => { if (busy) return; busy = true; for (const button of dialog.querySelectorAll('button')) button.disabled = true; try { await action(); status.textContent = ''; render(); } catch (error) { status.textContent = error instanceof Error ? error.message : String(error); } finally { busy = false; for (const button of dialog.querySelectorAll('button')) button.disabled = false; } };
  function button(label: string, action: () => void | Promise<void>) { const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.onclick = () => { void run(action); }; return button; }
  function render() {
    list.replaceChildren();
    const records = repository.load().records.filter(r => r.kind === options.kind && (!options.key || r.preset && presetKey(r.preset) === options.key) && r.name.toLocaleLowerCase().includes(search.value.toLocaleLowerCase())).sort((a,b) => Number(b.favorite)-Number(a.favorite) || a.name.localeCompare(b.name));
    if (!records.length) { const empty = document.createElement('p'); empty.textContent = 'No saved templates match.'; list.append(empty); }
    for (const record of records) {
      const row = document.createElement('section'); row.className = 'indicator-template-row';
      const name = document.createElement('strong'); name.textContent = record.name;
      const info = document.createElement('small'); info.textContent = record.collection ? `${record.collection.indicators.length} indicators${record.collection.market ? ' · remembers market' : ''}${record.collection.aggregation ? ' · '+aggregationLabel(record.collection.aggregation) : record.collection.interval ? ' · ' + record.collection.interval : ''}${record.collection.chartType ? ' · ' + record.collection.chartType : ''}` : `${record.preset!.definitionId} · settings v${record.preset!.settingsVersion}${record.preset!.revisionId ? ' · pinned revision ' + record.preset!.revisionId : ''}`;
      const actions = document.createElement('div'); actions.className = 'indicator-template-actions';
      if (options.apply) actions.append(button('Apply', async () => { await options.apply!(record); dialog.close(); }));
      actions.append(button(record.favorite ? 'Unfavourite' : 'Favourite', () => { repository.edit(record.id,{favorite:!record.favorite}); }), button('Rename', () => { const name = window.prompt('Template name',record.name); if (name?.trim()) repository.edit(record.id,{name:name.trim()}); }), button('Duplicate', () => { repository.edit(record.id,'duplicate'); }), button('Update', () => { if (window.confirm(`Replace “${record.name}” with the current configuration?`)) repository.save(record.name,options.current(record),record.id); }), button('Delete', () => { if (window.confirm(`Delete “${record.name}”?`)) repository.edit(record.id,'delete'); }));
      row.append(name,info,actions); list.append(row);
    }
  }
  footer.append(button('Export JSON', () => { const blob = new Blob([repository.export()],{type:'application/json'}), url = URL.createObjectURL(blob), a = document.createElement('a'); a.href=url; a.download='iq-indicator-templates.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000); }));
  const file = document.createElement('input'); file.type='file'; file.accept='.json,application/json'; file.hidden=true;
  file.onchange=() => { const selected=file.files?.[0]; if(selected) void run(async () => { if(selected.size>2_000_000) throw Error('Import exceeds 2 MB.'); repository.import(await selected.text()); }); file.value=''; };
  footer.append(button('Import JSON',() => file.click()),file);
  dialog.append(header,search,list,status,footer); parent.append(dialog); close.onclick=() => dialog.close(); dialog.addEventListener('close',() => dialog.remove(),{once:true}); search.oninput=() => { void run(() => {}); };
  try { render(); } catch(error) { status.textContent=String(error); } dialog.showModal(); search.focus();
}

export function openIndicatorTemplateMenu(parent: HTMLElement, repository: IndicatorTemplateRepository, actions: { save(): void; manage(): void; apply(record: IndicatorTemplateRecord): Promise<void>; undo?: () => Promise<void>; redo?: () => Promise<void> }) {
  const dialog = document.createElement('dialog'); dialog.className='indicator-settings indicator-template-menu chart-object-settings'; dialog.setAttribute('aria-label','Indicator templates');
  const title=document.createElement('h2'); title.textContent='Indicator templates'; const status=document.createElement('p'); status.setAttribute('role','status');
  let busy=false; dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  const append=(label:string,action:() => void|Promise<void>) => { const b=document.createElement('button'); b.type='button'; b.textContent=label; b.onclick=async () => { if(busy)return; busy=true;for(const control of dialog.querySelectorAll('button'))control.disabled=true; try { await action(); dialog.close(); } catch(error) { status.textContent=error instanceof Error?error.message:String(error); } finally { busy=false;for(const control of dialog.querySelectorAll('button'))control.disabled=false; } }; dialog.append(b); };
  dialog.append(title); append('Save indicator template…',() => { dialog.close(); actions.save(); });
  try { const records=repository.load().records.filter(r=>r.kind==='collection').sort((a,b)=>Number(b.favorite)-Number(a.favorite)||a.name.localeCompare(b.name));
    for(const favorite of [true,false]) { const group=records.filter(r=>r.favorite===favorite); if(!group.length)continue; const heading=document.createElement('h3'); heading.textContent=favorite?'Favourites':'Saved templates';dialog.append(heading);for(const r of group)append(r.name,()=>actions.apply(r)); }
  } catch(error) { status.textContent=String(error); }
  append('Manage templates…',() => { dialog.close(); actions.manage(); });
  if(actions.undo)append('Undo indicator template',actions.undo); if(actions.redo)append('Redo indicator template',actions.redo);
  append('Close',() => {}); dialog.append(status); parent.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
}
