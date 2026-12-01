import{test,expect,vi}from'vitest';import{HeatmapTileRenderer}from'../src/liquidation-map/tile-renderer';import{mapSettings}from'../src/liquidation-map/model';
test('prepared stock cells retain optional labels and reuse geometry across opacity changes',()=>{
 vi.stubGlobal('Path2D',class{rect(){}});
 try{
 const ctx={save:vi.fn(),restore:vi.fn(),beginPath:vi.fn(),rect:vi.fn(),clip:vi.fn(),translate:vi.fn(),fill:vi.fn(),fillText:vi.fn()} as any;
 const rc={dpr:1,plotWidth:100,plotHeight:100,timeScale:{visibleRange:()=>({from:0,to:10}),barSpacing:10,indexToX:(i:number)=>i*10},dataLayer:{length:11,indexToTimeFloat:(i:number)=>i*60,timeToIndexFloat:(t:number)=>t/60},priceScale:{priceRange:()=>({min:90,max:110}),priceToY:(p:number)=>(110-p)*4}} as any;
 const tile={header:{from:0,to:3840000,priceTile:0,priceWidth:5,layers:[{venue:'hyperliquid',kind:'observed',side:'long',leverage:null,quote:'USD',quoteVerified:true,scenario:'reported'}]},values:new Float64Array([0,600000,20,0,12,1200])},data={tiles:[{hash:'fixture',tile}],manifest:{scenarioCatalog:[]}} as any,renderer=new HeatmapTileRenderer(),settings=mapSettings({labels:true,includeUnknownLeverage:true});
 renderer.draw(ctx,rc,data,settings,'USD');expect(ctx.fillText).toHaveBeenCalledWith('12',2,31);const builds=renderer.metrics.geometryBuilds;renderer.draw(ctx,rc,data,{...settings,opacity:.3},'USD');expect(renderer.metrics.geometryBuilds).toBe(builds);ctx.fillText.mockClear();renderer.draw(ctx,rc,data,{...settings,labels:false},'USD');expect(ctx.fillText).not.toHaveBeenCalled();renderer.clear();
 }finally{vi.unstubAllGlobals();}
});
