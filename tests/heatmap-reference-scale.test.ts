import {expect,test} from 'vitest';
import {estimatedOiPreset,mapSettings} from '../src/liquidation-map/model';
import {ReferenceScale} from '../src/liquidation-map/reference-scale';
import type {HeatmapViewData} from '../src/liquidation-map/tile-client';

const day=86_400_000;
const tile=(hash:string,start:number,amount:number)=>({hash,tile:{
 header:{from:start,to:start+1000,priceWidth:25,priceTile:0,layers:[{venue:'binance',side:'long',kind:'estimated',leverage:5,modelVersion:'estimated-oi-v1:'+'a'.repeat(64),quote:'USDT',quoteVerified:true}]},
 values:new Float64Array([start,start+1000,10,0,amount,amount*100])
}});
const view=(tiles:ReturnType<typeof tile>[],to=day+1000,generation=1)=>({
 requested:{to},manifest:{dataset:'test',generation,resolution:300000,priceWidth:25,to,through:to,scenarioCatalog:[]},tiles
} as unknown as HeatmapViewData);
const settings=mapSettings({...estimatedOiPreset(),scaling:'rolling'});

test('legacy automatic and manual visual settings restore unchanged',()=>{
 expect(estimatedOiPreset().scaling).toBe('adaptive');
 expect(mapSettings({model:'estimated-oi',fixedMaximum:45,scaling:'bad'})).toMatchObject({scaling:'adaptive',fixedMaximum:45});
 const fixed=mapSettings({...settings,scaling:'fixed',minimum:12,fixedBtc:3,fixedQuote:123456});
 const reference=new ReferenceScale();
 expect(reference.resolve(view([]),fixed,'USDT','')).toMatchObject({minimum:12,fixedMaximum:123456});
 expect(reference.resolve(view([]),{...fixed,units:'BTC'},'USDT','')).toMatchObject({minimum:12,fixedMaximum:3});
 expect(fixed.fixedMaximum).toBe(0);
});

test('rolling uses loaded stock, excludes expired and future runs, preserves a zoomed-away peak and expires it',()=>{
 const reference=new ReferenceScale(),old=tile('old',1000,42),recent=tile('new',day,2);
 const resolve=(data:HeatmapViewData)=>reference.resolve(data,settings,'USDT','filter');
 expect(resolve(view([tile('expired',0,100),old,recent,tile('future',day+1000,100)]))).toMatchObject({fixedMaximum:4200,minimum:420});
 expect(resolve(view([recent])).fixedMaximum).toBe(4200);
 expect(resolve(view([recent],day+2000)).fixedMaximum).toBe(200);
 expect(resolve(view([old,recent])).fixedMaximum).toBe(4200);
 expect(resolve(view([recent],day+1000,2)).fixedMaximum).toBe(200);
 expect(reference.resolve(view([recent]),{...settings,minimum:99,units:'BTC'},'USDT','btc')).toMatchObject({minimum:99,fixedMaximum:2});
 expect([...old.tile.values]).toEqual([1000,2000,10,0,42,4200]);
});
