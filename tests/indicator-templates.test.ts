import { DAILY_VWAP_ID } from '../src/indicators/daily-vwap';
import { describe, expect, it } from 'vitest';
import { IndicatorTemplateRepository, applyIndicatorPreset, indicatorPreset, indicatorCollectionSeries, parseIndicatorCollection, remapIndicatorCollection, parseIndicatorTemplateCatalog, assertCollectionCompatible } from '../src/indicators/templates';
import { nativeInstance, COMPOSITION_SMA_ID } from '../src/indicators/model';
import { migrateComposition, numericOutputId, numericOutputSchemaId } from '../src/scripts/composition';
const provider = () => nativeInstance(DAILY_VWAP_ID, { color: '#abcdef' });
function collection() { const i = provider(); return { indicators: [i], composition: migrateComposition(undefined, [i]), paneOrder: [] }; }
const storage = () => { let value: string | null = null; return { read: () => value, write: (v: string) => { value = v; } }; };
describe('indicator presets and collections', () => {
  it('never rewrites aggregation distances that happen to equal an instance identifier',()=>{
    const item=collection();item.indicators[0]!.instanceId='50';item.composition=migrateComposition(undefined,item.indicators);
    const aggregation={version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'price'} as const;
    expect(remapIndicatorCollection({...item,aggregation}).aggregation).toEqual(aggregation);
  });
  it('round-trips actual aggregation settings and retains legacy timeframe semantics',()=>{
    const aggregation={version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'} as const;
    const store=storage(),repo=new IndicatorTemplateRepository(store,()=> 'aggregation-template');
    repo.save('Reversal',{collection:{...collection(),interval:'1m',aggregation,chartType:'footprint'}});
    const saved=new IndicatorTemplateRepository(store).load().records[0]!.collection!;
    expect(saved.aggregation).toEqual(aggregation);expect(remapIndicatorCollection(saved).aggregation).toEqual(aggregation);
    const current={venue:'binance',market:'perpetual',interval:'5m',aggregation} as const;
    expect(indicatorCollectionSeries(saved,current)).toMatchObject({interval:'1m',aggregation});
    expect(indicatorCollectionSeries({...collection(),interval:'30m'},current)).toMatchObject({interval:'30m',aggregation:undefined});
    expect(indicatorCollectionSeries({...collection(),market:{venue:'hyperliquid',market:'perpetual',interval:'1h'}},current)).toMatchObject({venue:'hyperliquid',interval:'5m',aggregation,instrument:undefined});
    expect(()=>parseIndicatorCollection({...collection(),aggregation:{...aggregation,version:99}})).toThrow(/version/);
    expect(parseIndicatorCollection({...collection(),interval:'1d'}).interval).toBe('1d');
  });
  it('persists defaults, copies independently and preserves target identity', () => {
    const store = storage(), repo = new IndicatorTemplateRepository(store, () => 'one');
    const instance = provider(), preset = indicatorPreset(instance), id = repo.save('My VWAP', { preset }); repo.setDefault(instance.definitionId, id);
    const target = { ...instance, instanceId: 'another', settings: { color: '#112233' }, paneId: 'my-pane' };
    const applied = new IndicatorTemplateRepository(store).defaultFor(target);
    expect(applied.instanceId).toBe('another'); expect(applied.paneId).toBe('my-pane'); expect(applied.settings).toEqual(preset.settings);
    applied.settings.color = '#000000'; expect(repo.load().records[0].preset?.settings.color).toBe('#abcdef');
    expect(() => applyIndicatorPreset(target, { ...preset, settingsVersion: 99 })).toThrow(/version/);
  });
  it('rejects corrupt records, pollution, cycles, outside references and unknown versions without writing', () => {
    const store = storage(), repo = new IndicatorTemplateRepository(store); repo.save('Valid', { collection: collection() }); const before = store.read();
    expect(() => repo.import('{bad')).toThrow(); expect(store.read()).toBe(before);
    expect(() => parseIndicatorTemplateCatalog(JSON.parse('{"version":1,"revision":0,"records":[],"defaults":{},"__proto__":{}}'))).toThrow(/Unsafe/);
    const invalid = collection(); invalid.indicators[0].settingsVersion = 999;
    expect(() => assertCollectionCompatible(parseIndicatorCollection(invalid))).toThrow(/version/);
    const i = provider(); i.numericInputs = { source: { kind: 'indicator-output', version: 1, instanceId: i.instanceId, outputId: numericOutputId(i.instanceId,'p0'), plotKey:'p0', schemaId: numericOutputSchemaId('p0','BTC'), domain:'chart-candles-v1',contextId:'test',unit:'BTC' } };
    expect(() => parseIndicatorCollection({ ...collection(), indicators: [i] })).toThrow(/cycle/);
    i.numericInputs.source.instanceId = 'missing'; expect(() => parseIndicatorCollection({ ...collection(), indicators: [i] })).toThrow(/outside/);
  });
  it('remaps internal identities without modifying settings or revision pins', () => {
    const c = collection(), p = c.indicators[0]; const sma = nativeInstance(COMPOSITION_SMA_ID,{length:20,color:'#123456'},true,{ instanceId:'sma-old', numericInputs:{source:{kind:'indicator-output',version:1,instanceId:p.instanceId,outputId:numericOutputId(p.instanceId,'p0'),plotKey:'p0',schemaId:numericOutputSchemaId('p0','BTC'),domain:'chart-candles-v1',contextId:'chart:old',unit:'BTC'}} });
    c.indicators.push(sma); c.composition = migrateComposition(undefined,c.indicators); let n = 0;
    const remapped = remapIndicatorCollection(c,() => String(++n));
    expect(remapped.indicators[0].instanceId).not.toBe(p.instanceId);
    expect(remapped.indicators[1].numericInputs?.source.instanceId).toBe(remapped.indicators[0].instanceId);
    expect(remapped.indicators[1].settings).toEqual(sma.settings);
  });
  it('leaves persisted data intact on quota failure', () => {
    const store = storage(); const repo = new IndicatorTemplateRepository(store); repo.save('A',{collection:collection()}); const before = store.read();
    const broken = new IndicatorTemplateRepository({ read:store.read,write:() => { throw Error('quota'); } });
    expect(() => broken.save('B',{collection:collection()})).toThrow('quota'); expect(store.read()).toBe(before);
  });
});
