import {aggregationKey,aggregationLabel,aggregationSpec,TIME_PRESETS,TREV_PRESETS,type AggregationSpec} from './spec';
export const INTERVAL_PREFERENCES_KEY='basis.interval-preferences.v1';
export const INTERVAL_PREFERENCES_EVENT='basis-interval-preferences-change';
export const PRESET_LIMIT=128,INSTRUMENT_OVERRIDE_LIMIT=64;
export interface IntervalPreset {id:string;name:string;spec:AggregationSpec}
export interface IntervalPresetSet {presets:IntervalPreset[];favourites:string[]}
export interface IntervalPreferences {version:1;global:IntervalPresetSet;instruments:Record<string,IntervalPresetSet>}
export interface IntervalPreferenceStorage {getItem(key:string):string|null;setItem(key:string,value:string):void}
function presetName(value:unknown){if(typeof value!=='string'||!value.trim()||value.trim().length>40||/[\u0000-\u001f\u007f]/.test(value))throw Error('Use an interval name between 1 and 40 characters');return value.trim();}
function validId(value:unknown):value is string{return typeof value==='string'&&value.length>0&&value.length<=180&&!/[\u0000-\u001f\u007f]/.test(value);}
function instrumentId(value:unknown):value is string{return typeof value==='string'&&value.length>0&&value.length<=256&&!['__proto__','prototype','constructor'].includes(value)&&!/[\u0000-\u001f\u007f]/.test(value);}
function presetSet(value:unknown):IntervalPresetSet{
 if(!value||typeof value!=='object')throw Error('Invalid interval preferences');
 const v=value as IntervalPresetSet;
 if(!Array.isArray(v.presets)||v.presets.length>PRESET_LIMIT||!Array.isArray(v.favourites)||v.favourites.length>PRESET_LIMIT)throw Error('Interval preset limit exceeded');
 const ids=new Set<string>();const presets=v.presets.map(p=>{
  if(!p||!validId(p.id)||ids.has(p.id))throw Error('Invalid or duplicate interval preset');ids.add(p.id);
  return {id:p.id,name:presetName(p.name),spec:aggregationSpec(p.spec)};
 });
 if(v.favourites.some(id=>!ids.has(id))||new Set(v.favourites).size!==v.favourites.length)throw Error('Invalid interval favourites');
 return {presets,favourites:[...v.favourites]};
}
export function defaultIntervalPreferences():IntervalPreferences{
 const presets=[...TIME_PRESETS,...TREV_PRESETS].map(spec=>({id:`default:${aggregationKey(spec)}`,name:aggregationLabel(spec),spec:structuredClone(spec)}));
 return {version:1,global:{presets,favourites:presets.filter(p=>['1m','5m','15m','1h','4h'].includes(p.name)).map(p=>p.id)},instruments:{}};
}
export function intervalPreferences(value:unknown):IntervalPreferences{
 if(!value||typeof value!=='object')throw Error('Invalid interval preferences');
 const v=value as IntervalPreferences;
 if(v.version!==1||!v.instruments||typeof v.instruments!=='object'||Array.isArray(v.instruments)||Object.keys(v.instruments).length>INSTRUMENT_OVERRIDE_LIMIT)throw Error('Unsupported interval preferences');
 const instruments:Record<string,IntervalPresetSet>={};
 for(const [id,set] of Object.entries(v.instruments)){if(!instrumentId(id))throw Error('Invalid instrument override');instruments[id]=presetSet(set);}
 return {version:1,global:presetSet(v.global),instruments};
}
/** Global preference storage port, following the existing local preference boundary.
 * Mutations validate and persist before publication; storage failures preserve state. */
export class IntervalPresetRepository{
 private state:IntervalPreferences;
 constructor(private storage:IntervalPreferenceStorage,private newId:()=>string=()=>crypto.randomUUID(),private notify:()=>void=()=>{}){
  const raw=storage.getItem(INTERVAL_PREFERENCES_KEY);
  if(raw===null)this.state=defaultIntervalPreferences();
  else {if(raw.length>524288)throw Error('Interval preference capacity exceeded');this.state=intervalPreferences(JSON.parse(raw));}
 }
 reload(){const raw=this.storage.getItem(INTERVAL_PREFERENCES_KEY);if(raw!==null&&raw.length>524288)throw Error('Interval preference capacity exceeded');this.state=raw===null?defaultIntervalPreferences():intervalPreferences(JSON.parse(raw));}
 snapshot(){return structuredClone(this.state);}
 effective(instrument?:string):IntervalPresetSet{
  if(instrument!==undefined&&!instrumentId(instrument))throw Error('Invalid instrument override');
  return structuredClone(instrument&&Object.hasOwn(this.state.instruments,instrument)?this.state.instruments[instrument]!:this.state.global);
 }
 private update(instrument:string|undefined,edit:(set:IntervalPresetSet)=>void){
  if(instrument!==undefined&&!instrumentId(instrument))throw Error('Invalid instrument override');
  const next=this.snapshot();
  const set=instrument?(next.instruments[instrument]??=structuredClone(next.global)):next.global;
  edit(set);const validated=intervalPreferences(next),raw=JSON.stringify(validated);
  if(raw.length>524288)throw Error('Interval preference capacity exceeded');
  this.storage.setItem(INTERVAL_PREFERENCES_KEY,raw);this.state=validated;this.notify();
 }
 add(spec:AggregationSpec,name=aggregationLabel(spec),instrument?:string){
  const id=this.newId();if(!validId(id))throw Error('Invalid preset identity');
  this.update(instrument,set=>{if(set.presets.some(p=>p.id===id))throw Error('Duplicate preset identity');set.presets.push({id,name,spec:aggregationSpec(spec)});});return id;
 }
 edit(id:string,patch:{name?:string;spec?:AggregationSpec},instrument?:string){this.update(instrument,set=>{const p=set.presets.find(p=>p.id===id);if(!p)throw Error('Interval preset no longer exists');if(patch.name!==undefined)p.name=presetName(patch.name);if(patch.spec!==undefined)p.spec=aggregationSpec(patch.spec);});}
 duplicate(id:string,instrument?:string){const p=this.effective(instrument).presets.find(p=>p.id===id);if(!p)throw Error('Interval preset no longer exists');return this.add(p.spec,`${p.name.slice(0,35)} copy`,instrument);}
 remove(id:string,instrument?:string){this.update(instrument,set=>{if(!set.presets.some(p=>p.id===id))throw Error('Interval preset no longer exists');set.presets=set.presets.filter(p=>p.id!==id);set.favourites=set.favourites.filter(key=>key!==id);});}
 move(id:string,to:number,instrument?:string){this.update(instrument,set=>{const from=set.presets.findIndex(p=>p.id===id);if(from<0||!Number.isInteger(to)||to<0||to>=set.presets.length)throw Error('Invalid preset order');const [p]=set.presets.splice(from,1);set.presets.splice(to,0,p!);});}
 favourite(id:string,enabled:boolean,instrument?:string){this.update(instrument,set=>{if(!set.presets.some(p=>p.id===id))throw Error('Interval preset no longer exists');set.favourites=set.favourites.filter(key=>key!==id);if(enabled)set.favourites.push(id);});}
 resetInstrument(instrument:string){
  if(!instrumentId(instrument))throw Error('Invalid instrument override');
  const next=this.snapshot();delete next.instruments[instrument];const raw=JSON.stringify(next);
  this.storage.setItem(INTERVAL_PREFERENCES_KEY,raw);this.state=next;this.notify();
 }
}
