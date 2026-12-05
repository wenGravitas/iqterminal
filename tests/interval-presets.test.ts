import {it,expect} from 'vitest';
import {IntervalPresetRepository,INTERVAL_PREFERENCES_KEY,intervalPreferences,defaultIntervalPreferences,PRESET_LIMIT} from '../src/aggregation/presets';
import {legacyAggregation,TREV_PRESETS} from '../src/aggregation/spec';
function fixture(){const rows=new Map<string,string>();let id=0,events=0;const storage={getItem:(key:string)=>rows.get(key)??null,setItem:(key:string,value:string)=>{rows.set(key,value);}};return{rows,storage,repo:new IntervalPresetRepository(storage,()=>`preset-${++id}`,()=>events++),events:()=>events};}
it('seeds all time and TRev presets with familiar time favourites',()=>{const {repo}=fixture(),set=repo.effective();expect(set.presets).toHaveLength(33);expect(set.favourites.map(id=>set.presets.find(p=>p.id===id)?.name)).toEqual(['1m','5m','15m','1h','4h']);});
it('creates edits duplicates reorders favourites and removes presets without changing identities',()=>{
 const {repo,events}=fixture();const id=repo.add(legacyAggregation('7m'));repo.edit(id,{name:'Seven minutes'});repo.favourite(id,true);const copy=repo.duplicate(id);repo.move(copy,0);
 expect(repo.effective().presets[0]).toMatchObject({id:copy,name:'Seven minutes copy'});expect(repo.effective().favourites).toContain(id);
 repo.remove(id);expect(repo.effective().presets.some(p=>p.id===id)).toBe(false);expect(repo.effective().favourites).not.toContain(id);expect(events()).toBe(6);
});
it('persists custom tick and price presets and reloads the same order',()=>{const {repo,storage}=fixture();repo.add(TREV_PRESETS[0]!,'BTC rotation');repo.add({version:1,kind:'trend-reversal',distanceUnit:'price',continuation:'50',reversal:'29'});expect(new IntervalPresetRepository(storage).snapshot()).toEqual(repo.snapshot());});
it('instrument edits copy global preferences and remain independent of other markets',()=>{
 const {repo}=fixture(),before=repo.effective();const id=repo.add(legacyAggregation('7m'),'7m','binance:perpetual:BTCUSDT');repo.favourite(id,true,'binance:perpetual:BTCUSDT');
 expect(repo.effective('binance:perpetual:BTCUSDT').presets).toHaveLength(34);expect(repo.effective('lighter:perpetual:ETH')).toEqual(before);
 repo.add(legacyAggregation('9m'));expect(repo.effective('binance:perpetual:BTCUSDT').presets).toHaveLength(34);
 repo.resetInstrument('binance:perpetual:BTCUSDT');expect(repo.effective('binance:perpetual:BTCUSDT')).toEqual(repo.effective());
});
it('does not lose saved bytes or publish mutations after storage refusal',()=>{
 const {repo,storage}=fixture();const before=repo.snapshot();storage.setItem=()=>{throw Error('Quota exceeded');};expect(()=>repo.add(legacyAggregation('7m'))).toThrow('Quota');expect(repo.snapshot()).toEqual(before);
});
it('rejects corrupt oversized future or prototype-bearing saved preferences without overwriting them',()=>{
 const {rows,storage}=fixture();for(const value of ['{broken',JSON.stringify({...defaultIntervalPreferences(),version:2}),JSON.stringify({version:1,global:{presets:[],favourites:[]},instruments:JSON.parse('{"__proto__":{}}')}),' '.repeat(524289)]){
 rows.set(INTERVAL_PREFERENCES_KEY,value);expect(()=>new IntervalPresetRepository(storage)).toThrow();expect(rows.get(INTERVAL_PREFERENCES_KEY)).toBe(value);
 }
});
it('bounds custom presets and rejects invalid favourites, names and order atomically',()=>{
 const {repo}=fixture();for(let i=33;i<PRESET_LIMIT;i++)repo.add(legacyAggregation('7m'));
 const before=repo.snapshot();for(const action of [()=>repo.add(legacyAggregation('8m')),()=>repo.favourite('missing',true),()=>repo.move(before.global.presets[0]!.id,-1),()=>repo.edit(before.global.presets[0]!.id,{name:'\n'})]){expect(action).toThrow();expect(repo.snapshot()).toEqual(before);}
 const bad=defaultIntervalPreferences();bad.global.favourites=['missing'];expect(()=>intervalPreferences(bad)).toThrow();
});

it('refreshes shared preference changes without publishing corrupt external writes',()=>{
 const {repo,storage,rows}=fixture();const other=new IntervalPresetRepository(storage,()=>"external");other.add(legacyAggregation('11m'));repo.reload();expect(repo.effective().presets.at(-1)?.name).toBe('11m');
 const before=repo.snapshot();rows.set(INTERVAL_PREFERENCES_KEY,'broken');expect(()=>repo.reload()).toThrow();expect(repo.snapshot()).toEqual(before);
});
