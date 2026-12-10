import {test,expect} from 'vitest';
import {mapSettings,type MapColumn,type MapCell} from '../src/liquidation-map/model';
import {exposureRows,exposureSummary} from '../src/liquidation-map/chart';
import {projectHeatmapTile} from '../src/liquidation-map/tile-projection';
import type {HeatmapTile} from '../src/liquidation-map/tile-format';
const modelVersion='estimated-oi-v1:'+ 'a'.repeat(64);
const base:MapCell={instrumentId:'binance:binance-usdm:linear-perpetual:BTCUSDT',venue:'binance',kind:'estimated',side:'long',scenario:'oi-L5',leverage:5,quote:'USDT',quoteVerified:true,low:90,high:95,quantity:3,nativePrice:92,modelVersion,riskVersion:'approximation'};
const cells=[base,{...base,scenario:'oi-L75',leverage:75,quantity:7}],column:MapColumn={at:0,availableAt:0,revision:1,cells,quality:[],scenarioCatalog:cells.map(c=>({venue:c.venue,id:c.scenario,leverage:c.leverage!}))};
test('disjoint OI leverage layers sum in current profile and do not create scenario ranges',()=>{const settings=mapSettings({leverage:[5,75]});expect(exposureRows(column,settings,'USDT').get(90)).toBe(10);expect(exposureSummary(column,settings,'USDT')).toMatchObject({mean:10,minimum:10,maximum:10});expect(exposureRows(column,mapSettings({leverage:[75]}),'USDT').get(90)).toBe(7);});
test('tile rendering and current profile reconcile exactly for selected leverage',()=>{
 const tile:HeatmapTile={header:{format:1,semantics:'exact-stock-runs',dataset:'r2',modelVersion,sourceHead:1,resolution:300000,priceWidth:5,from:0,to:19200000,priceTile:0,priceBins:256,layers:cells.map(c=>({...c,instrumentId:c.instrumentId!,quoteVerified:true})),states:[],coverage:[]},values:Float64Array.from([0,300000,18,0,3,276,0,300000,18,1,7,644])};
 for(const leverage of [[5,75],[5],[75],[]]){const settings=mapSettings({leverage});const runs=projectHeatmapTile(tile,settings,'USDT',[]);expect(runs.length?runs[3]:0).toBe(exposureRows(column,settings,'USDT').get(90)??0);}
 expect([...projectHeatmapTile(tile,mapSettings({leverage:[5,75],units:'native-quote'}),'USDT',[])]).toEqual([0,300000,18,920]);
});
test('conservative alternatives remain averaged when an independent model is present',()=>{
 const c={...column,cells:[...cells,{...base,modelVersion:'conserved-cohorts-v4',scenario:'a0-L5',quantity:12},{...base,modelVersion:'conserved-cohorts-v4',scenario:'a1-L5',quantity:18}]};
 expect(exposureRows(c,mapSettings({leverage:[5,75]}),'USDT').get(90)).toBe(25);
});

test('stacked profile, visible-range POC and cumulative sides reconcile with selected exposure',async()=>{
 const {stockProfile}=await import('../src/liquidation-map/chart');
 const mixed={...column,cells:[...cells,{...base,side:'short' as const,low:110,high:115,quantity:4}]};
 const settings=mapSettings({leverage:[5,75]});const p=stockProfile(mixed,settings,'USDT',5);
 expect(p.total).toBe(14);expect(p.rows.reduce((n,r)=>n+r.total,0)).toBe(14);expect(p.poc?.price).toBe(90);
 expect(p.longCurve.at(-1)?.amount).toBe(10);expect(p.shortCurve.at(-1)?.amount).toBe(4);
 expect([...p.totals.values()].reduce((a,b)=>a+b,0)).toBe(14);
 expect(stockProfile(mixed,settings,'USDT',5,100,120).poc?.price).toBe(110);
 expect(stockProfile(mixed,mapSettings({leverage:[75]}),'USDT',5).total).toBe(7);
 expect(stockProfile({...mixed,cells:[]},settings,'USDT',5).poc).toBeUndefined();
});

test('prepared profile dictionary preserves exact quantities and rejects malformed layer indices',async()=>{
 const {validateHeatmapProfile}=await import('../src/liquidation-map/current-profile');const {low,high,quantity,nativePrice,...identity}=base;
 const wire={version:1,profileFormat:'dictionary-v1',modelVersion,asOf:0,sources:[],profile:{...column,cells:undefined,dictionary:[identity],values:[low,high,quantity,nativePrice,0]}};
 const p=validateHeatmapProfile(wire);expect(p.profile?.cells).toEqual([base]);expect((p.profile as any).values).toBeUndefined();
 expect(()=>validateHeatmapProfile({...wire,profile:{...wire.profile,values:[low,high,quantity,nativePrice,1]}})).toThrow('layer');
});
