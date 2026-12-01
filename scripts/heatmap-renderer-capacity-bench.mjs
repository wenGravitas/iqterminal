/** Explicit synthetic dense-stock renderer experiment. Never a data fallback,
 * market-coverage claim, full application benchmark or foreground FPS result. */
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {build} from 'vite';
import {chromium} from './test-browser-launch.mjs';
if(process.env.IQ_HEATMAP_RENDERER_CAPACITY!=='1')throw Error('Explicit synthetic renderer opt-in required');
const label=process.env.IQ_HEATMAP_ARTIFACT;assert.match(label??'',/^[a-z0-9-]{1,80}$/);
const output=resolve('artifacts/liquidation-heatmap-r1/renderer-'+label+'.json');
const temp=await mkdtemp(join(tmpdir(),'iq-heatmap-renderer-'));let browser;
try{
 const source=resolve('src/liquidation-map');
 const reference=execFileSync('git',['show','7f993b9:src/liquidation-map/tile-renderer.ts'],{encoding:'utf8'}).replace(/from\s*(['"])(\.\/[^'"]+)\1/g,(_all,_quote,path)=>'from '+JSON.stringify(resolve(source,path)));
 await writeFile(join(temp,'reference.ts'),reference);
 await writeFile(join(temp,'entry.ts'),`export {HeatmapTileRenderer} from ${JSON.stringify(source+'/tile-renderer')};export {HeatmapTileRenderer as ReferenceRenderer} from './reference';export {mapSettings} from ${JSON.stringify(source+'/model')};export {encodeHeatmapTile} from ${JSON.stringify(source+'/tile-format')};export {packResidentHeatmapTile} from ${JSON.stringify(source+'/tile-resident')};`);
 await build({configFile:false,logLevel:'error',build:{lib:{entry:join(temp,'entry.ts'),name:'HeatmapBench',formats:['iife'],fileName:()=> 'bench.js'},outDir:join(temp,'bundle'),minify:true}});
 const bundle=await readFile(join(temp,'bundle/bench.js'),'utf8');
 browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:'/usr/bin/chromium',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1920,height:1080}});
 await page.route('http://127.0.0.1/heatmap-renderer-fixture',route=>route.fulfill({contentType:'text/html',body:'<canvas width="1800" height="700"></canvas>'}));
 await page.goto('http://127.0.0.1/heatmap-renderer-fixture');await page.addScriptTag({content:bundle});
 const results=await page.evaluate(async()=>{
  const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d'),span=64*3600000,prices=80,rows=75000,tiles=[];let residentBytes=0;
  for(let part=0;part<12;part++){
   const from=part*span,header={format:1,semantics:'exact-stock-runs',dataset:'explicit-synthetic-density-fixture',modelVersion:'fixture-v1',sourceHead:1,resolution:3600000,priceWidth:500,from,to:from+span,priceTile:0,priceBins:256,layers:[{instrumentId:'fixture:BTC',venue:'hyperliquid',kind:'observed',side:'long',scenario:'reported',leverage:null,quote:'USD',quoteVerified:true,modelVersion:'fixture-v1',riskVersion:'fixture'}],states:[{quality:['synthetic-not-market-history'],sources:[]}],coverage:[{from,to:from+span,state:0}]},values=new Float64Array(rows*6),step=Math.floor(span/Math.ceil(rows/prices));
   for(let i=0;i<rows;i++){const at=from+Math.floor(i/prices)*step,price=100+i%prices,q=1+(i%97)/10;values.set([at,at+step,price,0,q,q*price*500],i*6);}
   const packed=HeatmapBench.packResidentHeatmapTile(HeatmapBench.encodeHeatmapTile({header,values}));residentBytes+=packed.buffer.byteLength;tiles.push({hash:'fixture-'+part,tile:packed.tile});
  }
  const data={tiles,manifest:{scenarioCatalog:[]}},settings=HeatmapBench.mapSettings({priceWidth:500,profile:false}),duration=30*86400000,slots=duration/3600000;
  let pan=0,zoom=1;const rc={dpr:1,plotWidth:1800,plotHeight:700,timeScale:{visibleRange:()=>({from:pan,to:slots/zoom+pan}),barSpacing:1800/slots,indexToX:i=>(i-pan)/slots*1800*zoom},dataLayer:{length:769,indexToTimeFloat:i=>i*3600,timeToIndexFloat:t=>t/3600},priceScale:{priceRange:()=>({min:50000,max:90000}),priceToY:p=>(90000-p)/40000*700}};
  const renderer=new HeatmapBench.HeatmapTileRenderer(),samples=[];
  for(const stage of ['cold','cached','pan','opacity','return','zoom','zoom-return']){
   if(stage==='pan')pan=1;if(stage==='return')pan=0;if(stage==='zoom')zoom=1.1;if(stage==='zoom-return')zoom=1;rc.timeScale.barSpacing=1800/slots*zoom;
   ctx.clearRect(0,0,1800,700);const before={...renderer.metrics},start=performance.now();renderer.draw(ctx,rc,data,stage==='opacity'?{...settings,opacity:.3}:settings,'USD');const submitted=performance.now();
   // Readback forces raster completion separately from JS draw submission.
   const pixels=ctx.getImageData(0,0,1800,700);const complete=performance.now();let nonempty=0;for(let i=3;i<pixels.data.length;i+=4)if(pixels.data[i])nonempty++;
   samples.push({stage,drawMs:submitted-start,readbackMs:complete-submitted,completeMs:complete-start,newProjections:renderer.metrics.projections-before.projections,newGeometry:renderer.metrics.geometryBuilds-before.geometryBuilds,cells:renderer.metrics.cells,nonempty});await new Promise(r=>requestAnimationFrame(r));
  }
  renderer.clear();
  // An abrupt retirement at 32h and a 16h empty remainder. Keep unrelated
  // cached tiles outside this viewport so the overview renderer stays selected.
  const first=tiles[0].tile,retirement=32*3600000,kept=[];
  for(let i=0;i<first.values.length;i+=6){const at=first.values.at(i);if(at>=retirement)continue;kept.push(at,Math.min(retirement,first.values.at(i+1)),first.values.at(i+2),first.values.at(i+3),first.values.at(i+4),first.values.at(i+5));}
  const clipped=HeatmapBench.packResidentHeatmapTile(HeatmapBench.encodeHeatmapTile({header:first.header,values:Float64Array.from(kept)})),retired={...data,tiles:[{hash:'retired',tile:clipped.tile},...tiles.slice(1)]};
  let offset=0,detailZoom=1;const detail={...rc,timeScale:{visibleRange:()=>({from:offset,to:48/detailZoom+offset}),barSpacing:1800/48,indexToX:i=>(i-offset)*1800/48*detailZoom}};
  const retirementChecks=[];
  for(const variant of ['ReferenceRenderer','HeatmapTileRenderer']){const r=new HeatmapBench[variant]();for(const [pan,z]of[[0,1],[.25,1],[.25,1.1],[0,1]]){offset=pan;detailZoom=z;detail.timeScale.barSpacing=1800/48*z;ctx.clearRect(0,0,1800,700);r.draw(ctx,detail,retired,settings,'USD');const image=ctx.getImageData(0,0,1800,700).data,boundary=(32-offset)*1800/48*detailZoom;let after=0,before=0;for(let y=0;y<700;y++)for(let x=0;x<1800;x++){const alpha=image[(y*1800+x)*4+3];if(x>boundary+2&&alpha)after++;if(x<boundary-2&&alpha)before++;}retirementChecks.push({variant,pan,zoom:detailZoom,boundary,after,before});}r.clear();}
  return{syntheticRuns:rows*tiles.length,residentBytes,days:30,priceWidth:500,samples,retirementChecks,heap:(performance.memory??{}).usedJSHeapSize};
 });
 assert.ok(results.residentBytes<=32*1024*1024);assert.ok(results.samples.every(s=>s.nonempty>0));
 assert.ok(results.retirementChecks.every(s=>s.after===0&&s.before>0),'Retired exposure must not paint into the empty interval');
 await mkdir(resolve('artifacts/liquidation-heatmap-r1'),{recursive:true});
 await writeFile(output,JSON.stringify({kind:'synthetic-density-renderer-only',notRealHistory:true,notForegroundFps:true,sha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),bundleSha256:createHash('sha256').update(bundle).digest('hex'),browser:browser.version(),results},null,2));
 console.log(JSON.stringify(results));
}finally{await browser?.close();await rm(temp,{recursive:true,force:true});}
