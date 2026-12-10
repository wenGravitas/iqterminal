import { tierDraftImpact, tierDraftPreview } from '../src/settings/tier-presentation';
import { seriesStyleFields, seriesStyleValues, serializeSeriesStyles } from '../src/settings/series-style-schema';
import { formatSettingAmount, parseSettingAmount } from '../src/settings/amount-control';
import { CvdPlotModel } from '../src/chart/cvd-model';
import { describe, expect, it } from 'vitest';
import type { PrimitiveRenderContext, Bar } from 'openalgo-charts';
import { DailyVwapPrimitive } from '../src/chart/daily-vwap';
import { dailyVwapSettings } from '../src/indicators/daily-vwap';
import { dailyVwapFields, representativeIndicatorSchema, tpoFields } from '../src/settings/indicator-schemas';
import { advancedIndicatorSchema } from '../src/settings/advanced-indicator-schemas';
import { drawingSettingsAdapter } from '../src/settings/drawing-adapter';
import { settingsImpact, validateSettingsFields } from '../src/settings/schema';
import { orderWallDataSettingsKey, orderWallsSettings } from '../src/feed/order-walls';
import { cvdSettings } from '../src/feed/cvd';
import { openInterestSettings } from '../src/indicators/open-interest-data';
import { compositionSmaSettings } from '../src/scripts/composition';
import { mapSettings } from '../src/liquidation-map/model';
import { exposurePalette } from '../src/liquidation-map/palettes';

describe('R6 semantic settings and renderer compatibility',()=>{
  it('retains fractional legacy stroke widths and existing colours without a migration write',()=>{
    const drawing={id:'legacy',tool:'horizontal-line',paneIndex:0,zIndex:0,points:[{time:123,price:456}],style:{lineWidth:2.5,color:'#12345680'}};
    const adapter=drawingSettingsAdapter(drawing);
    expect(adapter.values['style.lineWidth']).toBe(2.5);
    expect(adapter.values['style.color']).toBe('#12345680');
    expect(adapter.fields.find(f=>f.key==='style.lineWidth')?.presentation?.type).toBe('width');
    expect(adapter.patch(adapter.values,[])).not.toHaveProperty('points');
    expect(drawing.style).toEqual({lineWidth:2.5,color:'#12345680'});
    expect(compositionSmaSettings({length:14,lineWidth:1.75,lineStyle:'dotted',color:'#123456'})).toMatchObject({length:14,lineWidth:1.75,lineStyle:'dotted'});
  });
  it('declares opacity scaling without changing the stored representation or validation',()=>{
    for(const field of tpoFields.filter(f=>f.key.endsWith('Opacity')))expect(field.presentation).toMatchObject({type:'opacity',scale:1});
    expect(dailyVwapFields.find(f=>f.key==='fillOpacity')?.presentation).toMatchObject({type:'opacity',scale:100});
    for(const id of ['native.daily-vwap','native.tpo','native.order-walls','native.orderbook-heatmap','native.liquidation-map']){
      const adapter=representativeIndicatorSchema(id)!;
      expect([...validateSettingsFields(adapter.fields,adapter.defaults)],id).toEqual([]);
    }
  });
  it('keeps style keys outside the wall acquisition contract and bounds missing/invalid patterns',()=>{
    const original=orderWallsSettings(undefined),next=orderWallsSettings({...original,linePattern:'dotted'});
    expect(orderWallDataSettingsKey(next)).toBe(orderWallDataSettingsKey(original));
    expect(cvdSettings({lineStyle:'dashed'}).lineStyle).toBe('dashed');
    expect(openInterestSettings({lineStyle:'dotted',lineWidth:2.5})).toMatchObject({lineStyle:'dotted',lineWidth:2.5});
    expect(dailyVwapSettings({lineStyle:'unknown'}).lineStyle).toBe('solid');
    expect(settingsImpact(dailyVwapFields,['lineStyle','bandStyle','bandWidth'])).toBe('render');
  });
  it('actually paints independent VWAP and band patterns without replaying calculation',()=>{
    const day=1761264000,bars:Bar[]=[100,110,105].map((close,i)=>({time:day+i*60,open:close,high:close,low:close,close,volume:1}));
    const primitive=new DailyVwapPrimitive(dailyVwapSettings({readout:false,nakedGaps:false}),()=>({from:day,to:day+120}));primitive.setData(bars,60);
    const before=structuredClone(primitive.diagnostics().latest);
    expect(primitive.configure(dailyVwapSettings({readout:false,nakedGaps:false,lineStyle:'dotted',bandStyle:'dashed',bandWidth:3}))).toBe(false);
    const strokes:number[][]=[];let current:number[]=[];
    const context=new Proxy({setLineDash:(dash:number[])=>{current=dash;},stroke:()=>strokes.push([...current])},{get:(target,key)=>Reflect.get(target,key)??(()=>{})}) as unknown as CanvasRenderingContext2D;
    const rc={dpr:1,plotWidth:500,plotHeight:300,timeScale:{visibleRange:()=>({from:0,to:2}),indexToX:(i:number)=>i*10},dataLayer:{indexToTimeFloat:(i:number)=>day+i*60,timeToIndex:(t:number)=>(t-day)/60},priceScale:{priceToY:(p:number)=>200-p},theme:{}} as unknown as PrimitiveRenderContext;
    primitive.draw(context,rc);
    expect(strokes).toContainEqual([6,4]);expect(strokes).toContainEqual([1,3]);expect(primitive.diagnostics().latest).toEqual(before);
  });
  it('resets legacy shared CVD widths to factory values rather than capturing the open-session width',()=>{
    const adapter=advancedIndicatorSchema('native.multi-venue-cvd',{totalWidth:3.5,componentWidth:1.75})!;
    expect(adapter.defaults['width:total']).toBe(2);
    const saved=adapter.serialize!({...adapter.defaults,'pattern:total':'dashed'});
    expect(saved.lineStyles).toMatchObject({total:'dashed'});
    expect(Object.keys(saved).some(key=>/^(color|width|pattern|show):/.test(key))).toBe(false);
  });
  it('keeps cached CVD derivation out of appearance work counts',()=>{
    const model=new CvdPlotModel(),settings=cvdSettings(undefined);model.derive(settings,'btc');const work={...model.work};model.derive({...settings,lineStyle:'dotted',lineWidths:{total:3},colors:{total:'#abcdef80'}},'btc');expect(model.work).toEqual(work);
  });
  it('formats financial thresholds without rounding stored precision or accepting malformed groups',()=>{for(const value of [100000,1000000000000,.0000123456789,123456.123456789])expect(parseSettingAmount(formatSettingAmount(value))).toBe(value);for(const value of ['', '12,,300','1,23','100 USDT'])expect(Number.isNaN(parseSettingAmount(value))).toBe(true);expect(parseSettingAmount('1e6')).toBe(1000000);});
  it('omits implementation budgets without deleting their saved values',()=>{const walls=representativeIndicatorSchema('native.order-walls')!,effort=representativeIndicatorSchema('native.effort-result')!;expect(walls.fields.some(f=>f.key==='historyEpisodes')).toBe(false);expect(walls.normalize({historyEpisodes:10000}).historyEpisodes).toBe(10000);expect(effort.fields.some(f=>f.key==='latenessMs')).toBe(false);expect(effort.normalize({latenessMs:1000}).latenessMs).toBe(1000);});
  it('treats custom series identifiers as own data keys without inherited object members',()=>{const series=[{id:'constructor',label:'Custom group',width:1},{id:'__proto__',label:'Other group',width:1}],values=seriesStyleValues({colors:{},hidden:[],lineStyle:'solid'},series);expect(values['color:constructor']).toBe('');expect(values['width:constructor']).toBe(1);const next=seriesStyleValues({...values,'color:__proto__':'#abcdef','width:constructor':2},series);expect([...validateSettingsFields(seriesStyleFields(series),next)]).toEqual([]);expect(JSON.parse(JSON.stringify(serializeSeriesStyles(next))).colors.__proto__).toBe('#abcdef');expect(({} as Record<string,unknown>).polluted).toBeUndefined();});
  it('classifies composite tier styling as render-only and holds analytical edits out of preview',()=>{const adapter=advancedIndicatorSchema('native.trade-bubbles',{})!,before=structuredClone(adapter.defaults.$tierSnapshot) as any,style=structuredClone(before);style.tiers[1].buyColor='#abcdef80';style.tiers[1].name='Large trades';expect(tierDraftImpact(before,style)).toBe('render');expect(settingsImpact(adapter.fields,['$tierSnapshot'],{...adapter.defaults,$tierSnapshot:before},{...adapter.defaults,$tierSnapshot:style})).toBe('render');style.tiers[1].minimum+=1;expect(tierDraftImpact(before,style)).toBe('compute');const preview=tierDraftPreview(before,style);expect(preview.tiers[1]!.minimum).toBe(before.tiers[1].minimum);expect(preview.tiers[1]!.buyColor).toBe('#abcdef80');});
  it('keeps existing exposure palette by default and supplies real alternative colour ramps',()=>{
    expect(mapSettings(undefined).palette).toBe('spectrum');
    expect(mapSettings({palette:'invalid'}).palette).toBe('spectrum');
    expect(exposurePalette('amber')[90]).not.toBe(exposurePalette('blue')[90]);
  });
});
