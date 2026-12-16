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

test.each([7501,50001])('overview rasters reuse bounded work at %i runs per tile and invalidate on correction, scale and filtering',(rows)=>{
 const context=()=>({save:vi.fn(),restore:vi.fn(),beginPath:vi.fn(),rect:vi.fn(),clip:vi.fn(),translate:vi.fn(),fill:vi.fn(),fillText:vi.fn(),drawImage:vi.fn()});
 const surfaces:any[]=[];vi.stubGlobal('Path2D',class{rect(){}});vi.stubGlobal('OffscreenCanvas',class{constructor(public width:number,public height:number){surfaces.push(this);}getContext(){return context();}});
 try{
  let pan=0,zoom=1;const span=3840000,rc={dpr:1,plotWidth:100,plotHeight:100,timeScale:{visibleRange:()=>({from:pan,to:128/zoom+pan}),barSpacing:100/128,indexToX:(i:number)=>(i-pan)*100/128*zoom},dataLayer:{length:129,indexToTimeFloat:(i:number)=>i*60,timeToIndexFloat:(t:number)=>t/60},priceScale:{priceRange:()=>({min:90,max:110}),priceToY:(p:number)=>(110-p)*4}} as any;
  const tiles=[0,1].map(part=>{const values=new Float64Array(rows*6);for(let i=0;i<rows;i++)values.set([part*span+i,part*span+i+1,20,0,1+i%2,100],i*6);return{hash:'dense-'+part,tile:{header:{from:part*span,to:(part+1)*span,priceTile:0,priceWidth:5,layers:[{venue:'hyperliquid',kind:'observed',side:'long',leverage:null,quote:'USD',quoteVerified:true,scenario:'reported'}]},values}};});
  const data={tiles,manifest:{scenarioCatalog:[]}} as any,renderer=new HeatmapTileRenderer(),ctx=context() as any,settings=mapSettings({includeUnknownLeverage:true});
  renderer.draw(ctx,rc,data,settings,'USD');expect(renderer.metrics.projections).toBe(2);expect(surfaces).toHaveLength(2);
  for(let i=0;i<5;i++){pan=i/10;renderer.draw(ctx,rc,data,{...settings,opacity:.3},'USD');}
  expect(renderer.metrics.projections).toBe(2);expect(renderer.metrics.geometryBuilds).toBe(2);expect(surfaces).toHaveLength(2);
  zoom=1.1;rc.timeScale.barSpacing=100/128*zoom;renderer.draw(ctx,rc,data,settings,'USD');expect(renderer.metrics.projections).toBe(2);expect(surfaces).toHaveLength(2);
  pan=80;renderer.draw(ctx,rc,data,settings,'USD');pan=0;renderer.draw(ctx,rc,data,settings,'USD');expect(renderer.metrics.projections).toBe(2);expect(surfaces).toHaveLength(2);
  tiles[1].hash='corrected';renderer.draw(ctx,rc,data,settings,'USD');expect(renderer.metrics.projections).toBe(3);expect(surfaces[1].width).toBe(1);
  zoom=3;pan=50;rc.timeScale.barSpacing=100/128*zoom;renderer.draw(ctx,rc,data,settings,'USD');expect(renderer.metrics.projections).toBe(5);
  renderer.draw(ctx,rc,data,{...settings,longs:false},'USD');expect(renderer.metrics.projections).toBe(7);expect(renderer.metrics.cells).toBe(0);
  const allocated=surfaces.length;rc.plotHeight=5000;rc.priceScale.priceToY=(p:number)=>(110-p)*250;renderer.draw(ctx,rc,data,settings,'USD');expect(surfaces).toHaveLength(allocated);expect(surfaces.every(s=>s.width===1&&s.height===1)).toBe(true);
  renderer.clear();expect(surfaces.every(s=>s.width===1&&s.height===1)).toBe(true);
 }finally{vi.unstubAllGlobals();}
});


test('adjacent price tiles share the bounded raster budget without allocating empty price areas',()=>{
 const context=()=>({save:vi.fn(),restore:vi.fn(),beginPath:vi.fn(),rect:vi.fn(),clip:vi.fn(),translate:vi.fn(),fill:vi.fn(),fillText:vi.fn(),drawImage:vi.fn()});
 const surfaces:any[]=[];vi.stubGlobal('Path2D',class{rect(){}});vi.stubGlobal('OffscreenCanvas',class{constructor(public width:number,public height:number){surfaces.push(this);}getContext(){return context();}});
 try{
  const span=3840000,rc={dpr:1,plotWidth:2000,plotHeight:1000,timeScale:{visibleRange:()=>({from:0,to:64}),barSpacing:2000/64,indexToX:(i:number)=>i*2000/64},dataLayer:{length:65,indexToTimeFloat:(i:number)=>i*60,timeToIndexFloat:(t:number)=>t/60},priceScale:{priceRange:()=>({min:200,max:300}),priceToY:(p:number)=>(300-p)*10}} as any;
  const tiles=[0,1].map(part=>{const values=new Float64Array(50001*6);for(let i=0;i<50001;i++)values.set([i,i+1,part?260:250,0,1,100],i*6);return{hash:'price-'+part,tile:{header:{from:0,to:span,priceTile:part,priceWidth:1,layers:[{venue:'hyperliquid',kind:'observed',side:'long',leverage:null,quote:'USD',quoteVerified:true,scenario:'reported'}]},values}};});
  const renderer=new HeatmapTileRenderer(),ctx=context() as any;
  renderer.draw(ctx,rc,{tiles,manifest:{scenarioCatalog:[]}} as any,mapSettings({includeUnknownLeverage:true}),'USD');
  expect(surfaces.map(s=>[s.width,s.height])).toEqual([[2000,560],[2000,440]]);
  expect(ctx.drawImage.mock.calls.map((c:any[])=>c[2])).toEqual([440,0]);expect(renderer.diagnostics().rasterBytes).toBe(8000000);expect(renderer.metrics.rasterBuilds).toBe(2);renderer.clear();
 }finally{vi.unstubAllGlobals();}
});

test('visible heat scale excludes offscreen peaks, shares the maximum across tiles and respects manual overrides',()=>{
 const renderer=new HeatmapTileRenderer();
 const settings=mapSettings({model:'estimated-oi',palette:'heat',priceWidth:25,minimum:0});
 const rc={timeScale:{visibleRange:()=>({from:1,to:2})},dataLayer:{indexToTimeFloat:(i:number)=>i},priceScale:{priceRange:()=>({min:100,max:150})}};
 const tile=(hash:string,values:number[])=>({hash,tile:{header:{from:0,to:4000,priceTile:0,priceWidth:25,layers:[{venue:'binance',kind:'estimated',side:'long',leverage:5,modelVersion:'estimated-oi-v1:'+'a'.repeat(64)}]},values:new Float64Array(values)}});
 const data={tiles:[tile('a',[0,1000,4,0,99,1,1000,1500,4,0,3,1,1000,2000,6,0,88,1]),tile('b',[1500,2000,4,0,10,1,2000,3000,4,0,100,1])],manifest:{scenarioCatalog:[]}};
 const scale=(s=settings)=>(renderer as any).visibleScale(rc,data,s,'USDT');
 expect(scale()).toMatchObject({fixedMaximum:10,minimum:1});
 expect(scale({...settings,minimum:2}).minimum).toBe(2);
 expect(scale({...settings,fixedMaximum:42})).toMatchObject({fixedMaximum:42,minimum:0});
 expect(scale({...settings,palette:'spectrum'}).fixedMaximum).toBe(0);
 rc.timeScale.visibleRange=()=>({from:2,to:3});
 expect(scale().fixedMaximum).toBe(100);
 renderer.clear();
});
