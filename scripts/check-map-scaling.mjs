// Explicit synthetic stock, real Chromium canvas. No market connections.
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {build} from 'vite';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';

async function bundle(name,pinned) {
 const result=await build({configFile:false,logLevel:'error',plugins:[{
  name:'map-scaling-fixture',
  resolveId(id){if(id==='fixture'||id===resolve('fixture'))return '\0fixture';},
  load(id){
   if(id==='\0fixture')return ['model','tile-renderer','tile-projection'].map(file=>
    'export * from '+JSON.stringify(resolve('src/liquidation-map/'+file+'.ts'))).join(';');
   if(pinned&&id.startsWith(resolve('src/liquidation-map')+'/'))
    return execFileSync('git',['show','liq-heatmap-baseline-2026-12-18:'+id.slice(process.cwd().length+1)],{encoding:'utf8'});
  }
 }],build:{write:false,minify:false,lib:{entry:'fixture',name,formats:['iife']}}});
 return (Array.isArray(result)?result[0]:result).output[0].code;
}
const original=await bundle('original',true),candidate=await bundle('candidate',false);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
try{
 const page=await browser.newPage();
 await page.route('http://127.0.0.1/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.goto('http://127.0.0.1/');
 await page.addScriptTag({content:original});
 await page.addScriptTag({content:candidate});
 const results=await page.evaluate(()=>{
  const checks=[];
  for(const dense of [false,true]){
   const rows=[],n=dense?10001:8;
   for(let i=0;i<n;i++)rows.push(i*1000,(i+1)*1000,4+i%3,0,1+i%20,100*(1+i%20));
   const header={from:0,to:n*1000,priceTile:0,priceWidth:25,layers:[{venue:'binance',kind:'estimated',leverage:5,side:'long',quote:'USDT',quoteVerified:true,modelVersion:'estimated-oi-v1:'+'a'.repeat(64)}]};
   const tile={header,values:new Float64Array(rows)};
   const data={requested:{to:header.to},tiles:[{hash:'fixture',tile}],manifest:{scenarioCatalog:[],generation:1,to:header.to,through:header.to}};
   for(const zoom of [1,2])for(const fixedMaximum of [0,1500]){
    const spacing=400*zoom/n;
    const rc={dpr:1,plotWidth:400,plotHeight:160,timeScale:{barSpacing:spacing,visibleRange:()=>({from:0,to:n/zoom}),indexToX:i=>i*spacing},
     dataLayer:{length:n+1,indexToTimeFloat:i=>i,timeToIndexFloat:t=>t},priceScale:{priceRange:()=>({min:75,max:200}),priceToY:p=>200-p}};
    const settings={model:'estimated-oi',priceWidth:25,palette:'heat',units:'native-quote',fixedMaximum,minimum:0};
    const canvas=document.createElement('canvas');canvas.width=400;canvas.height=160;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const render=(lib,renderer,scaling)=>{
     ctx.clearRect(0,0,400,160);
     const s=lib.mapSettings({...settings,scaling});
     renderer.draw(ctx,rc,data,s,'USDT');
     const pixels=ctx.getImageData(0,0,400,160).data;
     return {pixels,values:lib.projectHeatmapTile(tile,s,'USDT',[])};
    };
    const a=new original.HeatmapTileRenderer(),b=new candidate.HeatmapTileRenderer();
    const expected=render(original,a);
    if(!expected.pixels.some(Boolean)||dense!==!!a.metrics.rasterBuilds)throw Error('Missing fixture coverage');
    for(const mode of [undefined,'fixed','rolling','adaptive']){
     const actual=render(candidate,b,mode);
     if(actual.values.length!==expected.values.length||actual.values.some((v,i)=>v!==expected.values[i]))throw Error('Changed stock');
     const changed=actual.pixels.some((v,i)=>v!==expected.pixels[i]);
     if((!mode||mode==='adaptive')&&changed)throw Error('Adaptive pixels changed');
     if(mode==='fixed'&&!changed)throw Error('Fixed scale did not apply');
    }
    checks.push({dense,zoom,fixedMaximum});a.clear();b.clear();
   }
  }
  return checks;
 });
 assert.equal(results.length,8);
 console.log('Eight pinned canvas comparisons passed across both renderer paths, two zooms and automatic/manual settings.');
}finally{await browser.close();}
