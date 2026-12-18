import{test,expect}from'vitest';import{projectHeatmapTile,inspectHeatmapTile}from'../src/liquidation-map/tile-projection';import{mapSettings}from'../src/liquidation-map/model';import type{HeatmapTile,HeatmapLayer}from'../src/liquidation-map/tile-format';
const layer:HeatmapLayer={instrumentId:'hl:BTC',venue:'hyperliquid',side:'long',kind:'observed',scenario:'reported',leverage:null,quote:'USD',quoteVerified:true,modelVersion:'v2',riskVersion:'reported'};
const tile=(rows:number[],layers=[layer]):HeatmapTile=>({header:{format:1,semantics:'exact-stock-runs',dataset:'fixture',modelVersion:'v4',sourceHead:3,resolution:60000,priceWidth:5,from:0,to:3840000,priceTile:0,priceBins:256,layers,states:[],coverage:[]},values:Float64Array.from(rows)});
test('render sweep sums simultaneous stock but never consecutive stock; removal leaves exact zero',()=>{
 const t=tile([1000,51000,18,0,.1,9,21000,51000,18,0,.2,18,151000,181000,18,0,.4,36]),s=mapSettings({minimum:0});
 const result=projectHeatmapTile(t,s,'USDT',[]);expect([...result]).toEqual([1000,21000,18,.1,21000,51000,18,.30000000000000004,151000,181000,18,.4]);expect(inspectHeatmapTile(t,51000,90,95,s,'USDT')).toEqual([]);
});
test('alternative scenarios include zero-stock alternatives in denominator and filters do not sum them',()=>{
 const t=tile([0,1000,18,0,6,540],[{...layer,kind:'estimated',leverage:10,scenario:'a0-L10'}]),s=mapSettings({leverage:[10]});
 expect([...projectHeatmapTile(t,s,'USD',[{venue:'hyperliquid',id:'a0-L10',leverage:10},{venue:'hyperliquid',id:'a1-L10',leverage:10},{venue:'hyperliquid',id:'a2-L10',leverage:10}])]).toEqual([0,1000,18,2]);
 expect(()=>projectHeatmapTile(t,s,'USD',[])).toThrow(/catalogue/);
});
test('native quote remains gated by actual quote identity; inspection retains numerical precision',()=>{
 const t=tile([0,1000,18,0,1.000000000001,90.00000000009]),s=mapSettings({units:'native-quote'});expect(projectHeatmapTile(t,s,'USDT',[]).length).toBe(0);expect(projectHeatmapTile(t,s,'USD',[])[3]).toBe(90.00000000009);expect(inspectHeatmapTile(t,500,90,95,s,'USD')[0].quantity).toBe(1.000000000001);
});


test('maximum tile span and run count retain millisecond boundaries without event-key rounding',()=>{
 const count=100000,span=3600000*64,from=Math.floor(1800000000000/span)*span,to=from+span,rows=new Float64Array(count*6);
 for(let i=0;i<count;i++)rows.set([from+123,to-321,18,0,.125,12],i*6);
 const t=tile([]);t.header={...t.header,from,to,resolution:3600000};t.values=rows;
 expect([...projectHeatmapTile(t,mapSettings({minimum:0}),'USD',[])]).toEqual([from+123,to-321,18,12500]);
});

test('OI display groups adjacent 25 USDT bins by active time and keeps the original inspection cells',()=>{
 const t=tile([0,2000,18,0,2,900,1000,3000,19,0,3,1425,0,3000,20,0,1,500],
  [{...layer,venue:'binance',quote:'USDT',kind:'estimated',leverage:5,scenario:'oi-L5',modelVersion:'estimated-oi-v1:'+'a'.repeat(64)}]);
 t.header.priceWidth=25;
 const s=mapSettings({model:'estimated-oi',priceWidth:50,units:'native-quote'});
 expect([...projectHeatmapTile(t,s,'USDT',[])]).toEqual([0,1000,9,900,1000,2000,9,2325,2000,3000,9,1425,0,3000,10,500]);
 expect(inspectHeatmapTile(t,1000,450,500,s,'USDT')).toHaveLength(2);
 expect(inspectHeatmapTile(t,2000,450,500,s,'USDT')).toHaveLength(1);
 expect([...projectHeatmapTile(t,{...s,priceWidth:25},'USDT',[])]).toEqual([0,2000,18,900,1000,3000,19,1425,0,3000,20,500]);
});

test('viewport clipping includes partial grouped bins and preserves exact adjacent price boundaries',()=>{
 const t=tile([0,2000,18,0,1,900,0,2000,19,0,2,1425,0,2000,20,0,1,500],
  [{...layer,venue:'binance',quote:'USDT',kind:'estimated',leverage:5,scenario:'oi-L5',modelVersion:'estimated-oi-v1:'+'a'.repeat(64)}]);
 t.header.priceWidth=25;
 const s=mapSettings({model:'estimated-oi',priceWidth:50,units:'native-quote'});
 const project=(min:number,max:number)=>[...projectHeatmapTile(t,s,'USDT',[],{min,max})];
 expect(project(475,500)).toEqual([0,2000,9,2325]);
 expect(project(500,505)).toEqual([0,2000,10,500]);
 expect(project(450,550)).toEqual([...projectHeatmapTile(t,s,'USDT',[])]);
 expect(project(400,450)).toEqual([]);
 expect(inspectHeatmapTile(t,1000,450,500,s,'USDT')).toHaveLength(2);
});

test('out-of-order retirements preserve later stock and coalesce equal replacements across a boundary',()=>{
 const t=tile([0,8,18,0,1,90,1,3,18,1,2,180,2,6,18,2,4,360,3,5,18,1,2,180,9,10,18,0,8,720],[layer,layer,layer]);
 expect([...projectHeatmapTile(t,mapSettings({minimum:0}),'USD',[])]).toEqual([
  0,1,18,1,1,2,18,3,2,5,18,7,5,6,18,5,6,8,18,1,9,10,18,8
 ]);
});
