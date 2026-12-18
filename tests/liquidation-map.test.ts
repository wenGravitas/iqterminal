import { test, expect } from 'vitest';
import { estimatedOiPreset, mapSettings, mergeMapColumns, type MapPayload } from '../src/liquidation-map/model';
import { exposureRows, selectedCells } from '../src/liquidation-map/chart';
const cell = { low: 100, high: 110, quantity: 10, side: 'long' as const, venue: 'bybit' as const, kind: 'estimated' as const, scenario: 'a', leverage: 10, quote: 'USDT', nativePrice: 105, modelVersion: 'v1', riskVersion: 'r1' };
test('map and profile average alternative scenario stock rather than summing it', () => { const c = { at: 1, availableAt: 1, revision: 1, quality: [], cells: [cell, { ...cell, scenario: 'b', quantity: 20 }] }; expect(exposureRows(c, mapSettings(undefined), 'USDT').get(100)).toBe(15); });
test('native quote valuation excludes a different quote, base view retains explicit source price', () => { const c = { at: 1, availableAt: 1, revision: 1, quality: [], cells: [cell, { ...cell, kind: 'observed' as const, venue: 'hyperliquid' as const, quote: 'USD', leverage: null }] }; expect(selectedCells(c, mapSettings({ units: 'native-quote' }), 'USDT')).toHaveLength(1); expect(selectedCells(c, mapSettings(undefined), 'USDT')).toHaveLength(2); });
test('empty source and leverage selections persist without reverting to defaults', () => { expect(mapSettings({ venues: [], leverage: [] })).toMatchObject({ venues: [], leverage: [] }); });
import { vi } from 'vitest';
import { LiquidationMapPrimitive,profileWidth,spectrum } from '../src/liquidation-map/chart';
test('prepared tile inspection retains its exact price band below two screen pixels',()=>{
 const p=new LiquidationMapPrimitive();p.settings=mapSettings({priceWidth:25,profile:false});
 p.tileView={tiles:[],manifest:{scenarioCatalog:[]}} as any;
 const ctx={save(){},restore(){},beginPath(){},rect(){},clip(){},fill(){},fillText(){},translate(){}} as any;
 const rc={dpr:1,plotWidth:500,plotHeight:100,theme:{axisText:'#aaa'},timeScale:{visibleRange:()=>({from:0,to:20}),barSpacing:7,indexToX:(i:number)=>i*7},dataLayer:{length:21,indexToTimeFloat:(i:number)=>i*60,timeToIndexFloat:(t:number)=>t/60},priceScale:{priceRange:()=>({min:0,max:100000}),priceToY:(price:number)=>(100000-price)/1000}} as any;
 p.draw(ctx,rc);expect(p.displayPriceWidth).toBe(25);
 p.tileView=undefined;p.draw(ctx,rc);expect(p.displayPriceWidth).toBeGreaterThan(25);p.detached();
});
test('resident horizontal navigation reuses native geometry and zoom invalidates it', () => { class Path {
    rect = vi.fn();
} vi.stubGlobal('Path2D', Path); try {
    let pan = 0, spacing = 7;
    const at = 1800000000000, p = new LiquidationMapPrimitive();
    p.settings = mapSettings({ profile: false });
    p.columns = [{ at: at + 120000, availableAt: at + 120000, revision: 1, quality: [], cells: [{ ...cell, kind: 'observed', leverage: null }] }];
    const fills: unknown[] = [], translations: number[] = [];
    const ctx = { save() { }, restore() { }, beginPath() { }, rect() { }, clip() { }, fill(path: unknown) { fills.push(path); }, fillText() { }, translate(x: number) { translations.push(x); } } as any;
    const rc = { dpr: 1, plotWidth: 500, plotHeight: 500, theme: { axisText: '#aaa' }, timeScale: { visibleRange: () => ({ from: 0, to: 20 }), get barSpacing() { return spacing; }, indexToX: (i: number) => 20 + i * spacing + pan }, dataLayer: { length: 21, indexToTimeFloat: (i: number) => at / 1000 + i * 60, timeToIndexFloat: (t: number) => (t - at / 1000) / 60 }, priceScale: { priceRange: () => ({ min: 0, max: 1000 }), priceToY: (price: number) => (1000 - price) / 2 } } as any;
    p.draw(ctx, rc);
    pan = 5;
    p.draw(ctx, rc);
    expect(fills).toHaveLength(2);
    expect(fills[1]).toBe(fills[0]);
    expect(translations).toContain(5);
    spacing = 14;
    p.draw(ctx, rc);
    expect(fills[2]).not.toBe(fills[0]);
}
finally {
    vi.unstubAllGlobals();
} });
import { packMap, unpackMap } from '../src/liquidation-map/wire';
test('transferable map buffers retain Float64 prices, scenarios and native quote identities', () => { const payload = { version: 1 as const, semantics: 'conditional-exposure' as const, columns: [{ at: 1800000000001, availableAt: 1800000000002, revision: 1, cells: [{ ...cell, nativePrice: 57942.123456789, quote: 'USDT' }], quality: ['subset'] }], sources: [], head: 1, next: null, from: 1, to: 2, resolution: 60000, priceWidth: 100, asOf: 1800000000003 }; const wire = packMap(payload); expect(wire.values.buffer).toBeInstanceOf(ArrayBuffer); expect(unpackMap({ ...payload, columns: [] }, wire)).toEqual(payload); });

import {mapColumnAt} from '../src/liquidation-map/model';
test('map and profile inspection use availability rather than a later event-time revision',()=>{
 const first={at:1,availableAt:10,revision:1,cells:[cell],quality:[]},later={at:2,availableAt:30,revision:2,cells:[cell],quality:[]};
 expect(mapColumnAt([first,later],9)).toBeUndefined();
 expect(mapColumnAt([first,later],20)).toBe(first);
 expect(mapColumnAt([first,later],30)).toBe(later);
 expect(mapColumnAt([first,later],Infinity)).toBe(later);
});

import {mapColumnEnd} from '../src/liquidation-map/model';
test('fine time grouping carries stock to the next snapshot without extending a known closure',()=>{
 const first={at:0,availableAt:0,revision:1,cells:[cell],quality:[]},next={...first,availableAt:50000};
 expect(mapColumnEnd(first,next,10000)).toBe(50000);
 expect(mapColumnEnd(first,undefined,10000)).toBe(120000);
 expect(mapColumnEnd(first,undefined,600000)).toBe(600000);
 expect(mapColumnEnd({...first,resolution:600000},undefined,10000)).toBe(600000);
});

import {freshProfile} from '../src/liquidation-map/model';
test('explicit first removal bounds a coarse band without a delivered successor',()=>{
 const column={at:0,availableAt:0,validUntil:50000,revision:1,cells:[cell],quality:[]};
 expect(mapColumnEnd(column,undefined,240000)).toBe(50000);
 expect(mapColumnEnd(column,{...column,availableAt:150000},240000)).toBe(50000);
});
test('latest profile uses source and native mark age without aging immutable history',()=>{
 const now=Date.now(),column={at:now-1000,availableAt:now-1000,revision:1,quality:[],cells:[{...cell,freshUntil:now+5000,markSourceTime:now-16000,markReceivedAt:now},{...cell,scenario:'b',freshUntil:now+5000,markSourceTime:now-1000}]};
 expect(freshProfile(column,now)?.cells).toHaveLength(1);expect(column.cells).toHaveLength(2);
 expect(freshProfile(column,now+6000)?.cells).toHaveLength(0);
});
test('latest profile and explicit validity travel in the same bounded worker buffer',()=>{
 const now=Date.now(),column={at:now,availableAt:now,validUntil:now+50000,revision:1,quality:[],cells:[cell]};
 const payload={version:1,columns:[column],profile:{...column,cells:[]},sources:[],head:1,next:null,from:0,to:now,resolution:240000,priceWidth:10,semantics:'conditional-exposure',asOf:now} as const;
 const wire=packMap(payload as any),result=unpackMap({...payload,columns:[],profile:undefined} as any,wire);
 expect(result.columns[0].validUntil).toBe(now+50000);expect(result.profile?.cells).toEqual([]);expect(result.columns).toHaveLength(1);
});
test('offscreen price outlier cannot flatten visible auto heatmap or profile',()=>{
 const previous=globalThis.Path2D;globalThis.Path2D=class {rect(){}} as any;
 try{
 const p=new LiquidationMapPrimitive(),now=Date.now();p.settings=mapSettings({minimum:0});p.columns=[{at:now,availableAt:now,revision:1,quality:[],cells:[{...cell,quantity:10},{...cell,low:10000,high:10010,quantity:1e9}]}];p.profile=p.columns[0];
 const colours:string[]=[];let colour='';const widths:number[]=[];
 const ctx={save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},fill(){colours.push(colour);},fillText(){},fillRect(_x:number,_y:number,w:number){widths.push(w);},set fillStyle(v:string){colour=v;},get fillStyle(){return colour;}} as any;
 const rc={dpr:1,plotWidth:500,plotHeight:500,theme:{axisText:'#aaa'},timeScale:{visibleRange:()=>({from:0,to:20}),barSpacing:10,indexToX:(i:number)=>i*10},dataLayer:{length:21,indexToTimeFloat:(i:number)=>now/1000+i*60,timeToIndexFloat:(t:number)=>(t-now/1000)/60},priceScale:{priceRange:()=>({min:0,max:1000}),priceToY:(price:number)=>(1000-price)/2}} as any;
 p.draw(ctx,rc);expect(colours).toContain(spectrum(1));expect(widths).toEqual([50,1,50]);
 }finally{globalThis.Path2D=previous;}
});

import {compactMapColumns} from '../src/liquidation-map/lod';
test('metadata compaction preserves first retirement, partial changes and new exposure at the same price',()=>{
 const base={at:0,availableAt:0,revision:1,quality:[],cells:[cell]},columns=[{...base,validUntil:5000},{...base,at:5000,availableAt:5000,validUntil:10000,cells:[{...cell,nativePrice:105.1}]},{...base,at:10000,availableAt:10000,validUntil:45000,cells:[{...cell,nativePrice:105.2}]},{...base,at:45000,availableAt:45000,validUntil:50000,cells:[{...cell,nativePrice:105.3}]},{...base,at:50000,availableAt:50000,cells:[]},{...base,at:150000,availableAt:150000,cells:[]},{...base,at:200000,availableAt:200000,cells:[cell]}];
 const result=compactMapColumns(columns,240000);expect(result.map(c=>c.availableAt)).toEqual([0,45000,50000,150000,200000]);expect(result[0].validUntil).toBe(45000);expect(mapColumnEnd(result[1],result[2],240000)).toBe(50000);expect(result[0].cells[0].nativePrice).toBe(105);
 const changed=compactMapColumns([{...base,validUntil:5000},{...base,at:5000,availableAt:5000,validUntil:10000,cells:[{...cell,quantity:5}]},{...base,at:10000,availableAt:10000,cells:[{...cell,venue:'binance'}]}],240000);expect(changed).toHaveLength(3);
});

test('completed compacted windows replace provisional geometry without dropping adjacent history or newer revisions',()=>{
 const column=(at:number,revision=1)=>({at,availableAt:at,revision,cells:[cell],quality:[]});
 const previous=[column(0),column(10,3),column(20),column(30),column(40)];
 const payload:MapPayload={version:1,semantics:'conditional-exposure',from:10,to:40,resolution:10,priceWidth:10,head:20,next:null,asOf:50,sources:[],columns:[column(10,2),column(30)]};
 expect(mergeMapColumns(previous,{...payload,historyLoading:true}).map(c=>c.availableAt)).toEqual([0,10,20,30,40]);
 const final=mergeMapColumns(previous,payload);
 expect(final.map(c=>c.availableAt)).toEqual([0,10,30,40]);expect(final[1].revision).toBe(3);
});

test('new OI maps leave future space empty and honour explicitly saved projections',()=>{
 expect(mapSettings(undefined).projected).toBe(false);
 expect(estimatedOiPreset().projected).toBe(false);
 expect(mapSettings({model:'estimated-oi'}).projected).toBe(false);
 expect(mapSettings({...estimatedOiPreset(),projected:true,projectionBars:12})).toMatchObject({projected:true,projectionBars:12});
});

test('panning clips history at the last candle and keeps the profile in a separate fixed lane',()=>{
 const p=new LiquidationMapPrimitive(),now=Date.now();
 p.settings=mapSettings({minimum:0,fixedMaximum:1});
 p.profile={at:now,availableAt:now,revision:1,quality:[],cells:[cell]};
 const rect=vi.fn(),fillRect=vi.fn(),ctx={save(){},restore(){},translate(){},beginPath(){},rect,clip(){},fillText(){},fillRect} as any;
 let pan=0;
 const rc={dpr:2,plotWidth:500,plotHeight:500,theme:{axisText:'#aaa',background:'#111'},
  timeScale:{visibleRange:()=>({from:0,to:50}),barSpacing:10,indexToX:(i:number)=>i*10+pan},
  dataLayer:{length:21,indexToTimeFloat:(i:number)=>now/1000+i*60,timeToIndexFloat:(t:number)=>(t-now/1000)/60},
  priceScale:{priceRange:()=>({min:0,max:1000}),priceToY:(price:number)=>(1000-price)/2}} as any;
 for(const shift of [0,275,350]){
  pan=shift;rect.mockClear();fillRect.mockClear();p.draw(ctx,rc);
  expect(rect.mock.calls[0]).toEqual([0,0,Math.min(500,205+shift)*2,1000]);
  expect(fillRect.mock.calls[0]).toEqual([900,0,100,1000]);
  expect(fillRect.mock.calls[1]).toEqual([900,0,2,1000]);
  expect(fillRect.mock.calls[2][0]).toBe(900);
 }
 const fillText=vi.fn(),moveTo=vi.fn();
 Object.assign(ctx,{fillText,moveTo,measureText:()=>({width:140}),lineTo(){},stroke(){},setLineDash(){}});
 p.settings.poc=true;
 for(const fixedMaximum of [1,20]){
  p.settings.fixedMaximum=fixedMaximum;
  fillRect.mockClear();fillText.mockClear();moveTo.mockClear();p.draw(ctx,rc);
  const [label,x,y]=fillText.mock.calls.find(([text])=>text.startsWith('POC '))!;
  expect(label).toContain(' · ');
  expect(x).toBe(fillRect.mock.calls[2][0]-10);
  expect(y).toBe(moveTo.mock.calls[0][1]);
  expect(ctx.textBaseline).toBe('middle');
 }
 p.settings.profile=false;fillRect.mockClear();p.draw(ctx,rc);
 expect(fillRect).not.toHaveBeenCalled();
});

test('profile drawing and hover use the same narrow width across chart sizes',()=>{
 expect(profileWidth(estimatedOiPreset(),1200)).toBeCloseTo(84);
 expect(profileWidth(estimatedOiPreset(),640)).toBeCloseTo(44.8);
 expect(profileWidth(mapSettings(undefined),1200)).toBe(50);
 expect(profileWidth(mapSettings(undefined),400)).toBe(40);
});

test('live candle ticks keep the tooltip open until pointer exit or navigation',async()=>{
 const {LiquidationMapView}=await import('../src/liquidation-map/view');
 const events=new Map<string,()=>void>();
 let move!:(e:{point?:{x:number;y:number}})=>void;
 const chart={
  addPrimitive(){},removePrimitive(){},primaryPaneIndex:()=>0,plotRect:()=>({left:0,top:0,width:500,height:300}),
  on(event:string,listener:()=>void){events.set(event,listener);return ()=>events.delete(event);},
  subscribeCrosshairMove(listener:typeof move){move=listener;return ()=>{};}
 };
 vi.stubGlobal('document',Object.assign(new EventTarget(),{createElement:()=>({style:{},setAttribute(){},remove(){}})}));
 vi.stubGlobal('window',new EventTarget());
 try{
  const view=new LiquidationMapView(Object.assign(new EventTarget(),{append(){}}) as any,chart as any,{clearChartStatus(){}} as any,{} as any,()=>{},'test');
  try{
   const tooltip=view['tooltip'];
   tooltip.hidden=false;
   events.get('data:update')!();
   expect(tooltip.hidden).toBe(false);
   move({});
   expect(tooltip.hidden).toBe(true);
   tooltip.hidden=false;
   events.get('pan')!();
   expect(tooltip.hidden).toBe(true);
  }finally{view.dispose();}
  expect(events.size).toBe(0);
 }finally{vi.unstubAllGlobals();}
});
