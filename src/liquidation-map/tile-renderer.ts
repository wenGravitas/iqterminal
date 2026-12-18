import { ReferenceScale } from './reference-scale';
import {chartCacheBudget} from '../chart/resident-budget';
import {traceSync} from '../history/trace';
import {historyTrace,newTraceContext,currentTraceSpan,withTraceSpan} from '../history/trace';
let rendererSequence=0;
import { exposurePalette } from './palettes';
import type{PrimitiveRenderContext}from'openalgo-charts';
import type{MapSettings}from'./model';import type{HeatmapViewData}from'./tile-client';import{displayTileWidth,projectHeatmapTile}from'./tile-projection';
interface Prepared {filter:string;values:Float64Array;geometry?:{key:string;anchor:number;x:number;paths:Map<number,Path2D>;cells:number;labels:Array<{left:number;right:number;y:number;text:string;colour:string}>}}
interface Raster {key:string;canvas:OffscreenCanvas;bytes:number;anchor:number;offset:number;span:number;cells:number}
/** Retained Canvas2D paths consume compact stock runs directly. Numerical
 * projection and geometry are reused until data/filter/scale changes. Palette
 * normalization has a stable reference, independent of arriving neighbour tiles. */
export class HeatmapTileRenderer {
 private allowance?:ReturnType<typeof chartCacheBudget.reserve>;
 private readonly traceOwner=`tile-renderer-${++rendererSequence}`;
 private prepared=new Map<string,Prepared>();private bytes=0;
 private rasters=new Map<string,Raster>();private rasterBytes=0;
 private reference?:ReferenceScale;
 private peak?:{key:string;amount:number;scale:string;tiles:Map<string,{from:number;to:number;amount:number}>};
 private filter(settings:MapSettings,quote:string,data:HeatmapViewData){
  return JSON.stringify([settings.model,settings.priceWidth,settings.venues,settings.longs,settings.shorts,settings.observed,settings.estimated,settings.leverage,settings.includeUnknownLeverage,settings.units,quote,data.manifest.scenarioCatalog]);
 }
 private projection(cached:HeatmapViewData['tiles'][number],settings:MapSettings,quote:string,data:HeatmapViewData,filter:string,prices:{min:number;max:number}){
   const tile=cached.tile;
   filter=JSON.stringify([filter,prices.min,prices.max]);
   let p=this.prepared.get(cached.hash);if(!p||p.filter!==filter){if(p)this.bytes-=p.values.byteLength;const values=projectHeatmapTile(tile,settings,quote,data.manifest.scenarioCatalog,prices);p={filter,values};this.prepared.delete(cached.hash);
    while((this.bytes+this.rasterBytes+values.byteLength>16*1024*1024||this.prepared.size>=256)&&this.prepared.size){const oldest=this.prepared.keys().next().value!;this.bytes-=this.prepared.get(oldest)!.values.byteLength;this.prepared.delete(oldest);}
    this.prepared.set(cached.hash,p);this.bytes+=values.byteLength;this.metrics.projections++;
   }
   return p;
 }
 // Use one scale across all tiles, including partial deliveries. Never include
 // prefetched rows outside the viewport or a retired run ending at its edge.
 private visibleScale(rc:PrimitiveRenderContext,data:HeatmapViewData,settings:MapSettings,quote:string){
  if(settings.model!=='estimated-oi'||settings.palette!=='heat'||settings.fixedMaximum)return settings;
  const range=rc.timeScale.visibleRange(),prices=rc.priceScale.priceRange();
  const from=rc.dataLayer.indexToTimeFloat(range.from)*1000,to=rc.dataLayer.indexToTimeFloat(range.to)*1000;
  const filter=this.filter(settings,quote,data);
  const key=JSON.stringify([filter,from,to,prices.min,prices.max,data.tiles.map(t=>t.hash)]);
  if(this.peak?.key!==key){
   // Panning changes the clipped interval only at the two ends. Keep the
   // exact maximum of each unchanged interior tile for this price window.
   const scale=JSON.stringify([filter,prices.min,prices.max]);
   const previous=this.peak?.scale===scale?this.peak.tiles:undefined;
   const tiles=new Map<string,{from:number;to:number;amount:number}>();
   let amount=0;
   for(const cached of data.tiles){
    const h=cached.tile.header,w=h.priceWidth;
    if((h.validFrom??h.from)>=to||(h.validTo??h.to)<=from||h.priceTile*256*w>=prices.max||(h.priceTile+1)*256*w<=prices.min)continue;
    const start=Math.max(from,h.validFrom??h.from),end=Math.min(to,h.validTo??h.to);
    const hit=previous?.get(cached.hash);
    if(hit&&hit.from===start&&hit.to===end){
     tiles.set(cached.hash,hit);amount=Math.max(amount,hit.amount);continue;
    }
    const v=this.projection(cached,settings,quote,data,filter,prices).values;
    let maximum=0;
    for(let i=0;i<v.length;i+=4){
     const width=displayTileWidth(w,settings),price=v[i+2]*width;
     if(v[i]<to&&v[i+1]>from&&price<prices.max&&price+width>prices.min)maximum=Math.max(maximum,v[i+3]);
    }
    tiles.set(cached.hash,{from:start,to:end,amount:maximum});
    amount=Math.max(amount,maximum);
   }
   this.peak={key,amount,scale,tiles};
  }
  const maximum=this.peak.amount;
  return {...settings,fixedMaximum:maximum,minimum:Math.max(settings.minimum,maximum*.1)};
 }
 readonly metrics={draws:0,cells:0,lastMs:0,maxMs:0,projections:0,geometryBuilds:0,rasterBuilds:0};
 draw(ctx:CanvasRenderingContext2D,rc:PrimitiveRenderContext,data:HeatmapViewData,settings:MapSettings,quote:string){
  const bounded=import.meta.env.VITE_INCREMENTAL_CHARTS==='1';
  if(bounded&&!this.allowance)this.allowance=chartCacheBudget.reserve(16*1024**2);
  const parent=currentTraceSpan(),span=historyTrace.begin('draw-submission',parent?.context??newTraceContext(),parent);return withTraceSpan(span,()=>{try{
  // Clip at screen resolution, leaving the underlying stock timestamps intact.
  const striped=settings.model==='estimated-oi'&&settings.palette==='heat'&&rc.timeScale.barSpacing>=4;
  if(striped)ctx.save();
  try{
  if(striped){
   const d=rc.dpr,step=rc.timeScale.barSpacing,origin=rc.timeScale.indexToX(0);
   ctx.beginPath();
   for(let x=origin%step-step;x<rc.plotWidth;x+=step){
    ctx.rect(Math.round(x*d),0,Math.round((x+step)*d)-Math.round(x*d)-1,rc.plotHeight*d);
   }
   ctx.clip();
  }
  if(settings.model==='estimated-oi'&&(settings.scaling==='fixed'||settings.scaling==='rolling')){
   this.reference??=new ReferenceScale();
   settings=this.reference.resolve(data,settings,quote,this.filter(settings,quote,data));
  }else{
   settings=this.visibleScale(rc,data,settings,quote);
  }
  // Dense overview paths otherwise evict each other's numerical projections on
  // every frame. Cache their raster once; financial inspection still uses the
  // original exact numerical runs. Labels/detail retain the path renderer.
  if((!bounded||this.allowance)&&typeof OffscreenCanvas!=='undefined'&&!settings.labels&&data.tiles.reduce((n,t)=>n+t.tile.values.length/6,0)>10000&&this.drawRasters(ctx,rc,data,settings,quote))return this.metrics;
  this.clearRasters();
  return this.drawPaths(ctx,rc,data,settings,quote);
  }finally{if(striped)ctx.restore();}
 }catch(error){historyTrace.end(span,'failed');throw error;}finally{if(bounded&&!this.allowance){this.prepared.clear();this.bytes=0;}if(span){historyTrace.budget(this.traceOwner,'model-arrays',this.bytes);historyTrace.budget(this.traceOwner,'raster-estimate',this.rasterBytes);historyTrace.budget(this.traceOwner,'geometry-estimate',null);historyTrace.budget(this.traceOwner,'untracked-native',null);historyTrace.end(span);}}});
 }
 private drawRasters(ctx:CanvasRenderingContext2D,rc:PrimitiveRenderContext,data:HeatmapViewData,settings:MapSettings,quote:string){return traceSync('tile-raster',()=>{
  const started=performance.now(),range=rc.timeScale.visibleRange(),from=rc.dataLayer.indexToTimeFloat(range.from)*1000,to=rc.dataLayer.indexToTimeFloat(range.to)*1000,d=rc.dpr,prices=rc.priceScale.priceRange();
  const visible=data.tiles.filter(t=>{const h=t.tile.header;return(h.validFrom??h.from)<to&&(h.validTo??h.to)>from&&h.priceTile*256*h.priceWidth<prices.max&&(h.priceTile+1)*256*h.priceWidth>prices.min;});
  const layout=visible.map(t=>{const h=t.tile.header,anchor=h.validFrom??h.from,end=h.validTo??h.to,x=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(anchor/1000))*d,right=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(end/1000))*d,left=Math.floor(x),width=Math.ceil(right)-left;
   const y1=rc.priceScale.priceToY(h.priceTile*256*h.priceWidth)*d,y2=rc.priceScale.priceToY((h.priceTile+1)*256*h.priceWidth)*d;
   const top=Math.max(0,Math.floor(Math.min(y1,y2))),bottom=Math.min(Math.ceil(rc.plotHeight*d),Math.ceil(Math.max(y1,y2)));
   return{t,anchor,x,left,top,span:right-x,width,height:bottom-top};});
  // No cache-size increase and no enormous offscreen surfaces on detail zoom.
  const scratch=Math.max(0,...layout.map(l=>l.t.tile.values.length/6*64));
  if(layout.some(l=>l.width<1||l.height<1||l.width>4096||l.height>4096)||layout.reduce((n,l)=>n+l.width*l.height*4,0)+scratch>16*1024*1024)return false;
  const {opacity:_opacity,...visual}=settings,key=JSON.stringify([visual,quote,data.manifest.scenarioCatalog,prices,rc.plotHeight,d,rc.dataLayer.length,rc.dataLayer.indexToTimeFloat(0),rc.dataLayer.indexToTimeFloat(rc.dataLayer.length-1)]);
  const wanted=new Set((data.manifest.tiles??data.tiles).map(t=>t.hash));
  for(const[hash,r]of this.rasters){const l=layout.find(l=>l.t.hash===hash),ratio=l?l.span/r.span:1;if(!wanted.has(hash)||r.key!==key||ratio<.5||ratio>2){this.rasterBytes-=r.bytes;this.rasters.delete(hash);r.canvas.width=1;r.canvas.height=1;}}
  // Reused surfaces retain their allocation at the original scale. Account for
  // those bytes, not just the current viewport widths, before creating anything.
  const missingBytes=layout.reduce((n,l)=>n+(this.rasters.has(l.t.hash)?0:l.width*l.height*4),0);
  // Keep a resident tile that just left the viewport when space permits; small
  // repeated zooms must not evict/rebuild the boundary tile on every turn.
  for(const[hash,r]of this.rasters){if(this.rasterBytes+missingBytes+scratch<=16*1024*1024)break;if(!layout.some(l=>l.t.hash===hash)){this.rasterBytes-=r.bytes;this.rasters.delete(hash);r.canvas.width=1;r.canvas.height=1;}}
  if(this.rasterBytes+missingBytes+scratch>16*1024*1024)return false;
  // Raster and numerical projection storage share the existing 16 MiB budget.
  // Auto-scaling already projected visible stock. Consume those arrays once
  // instead of sorting every boundary again. Reserve all missing surfaces
  // before drawing, and release each projection as its raster is produced.
  // Only clipped edge tiles need to rescan stock during a horizontal pan.
  // Keep their numerical projections while the raster layout is stable.
  const pending=new Set(layout.filter(l=>{
   if(!this.rasters.has(l.t.hash))return true;
   const h=l.t.tile.header;
   return !missingBytes&&((h.validFrom??h.from)<from||(h.validTo??h.to)>to);
  }).map(l=>l.t.hash));
  for(const [hash,p] of this.prepared){
   if(!pending.has(hash)||this.bytes+this.rasterBytes+missingBytes>16*1024*1024){
    this.bytes-=p.values.byteLength;this.prepared.delete(hash);
   }
  }
  const draws=this.metrics.draws;let cells=0;
  // Consume hits before missing projections can evict them. Painting below
  // still follows the original manifest order.
  const buildOrder=missingBytes&&this.prepared.size?[...layout].sort((a,b)=>Number(this.prepared.has(b.t.hash))-Number(this.prepared.has(a.t.hash))):layout;
  for(const l of buildOrder){let raster=this.rasters.get(l.t.hash);
   if(!raster){const canvas=new OffscreenCanvas(l.width,l.height),off=canvas.getContext('2d');if(!off){canvas.width=1;canvas.height=1;return false;}
    const local={...rc,plotWidth:l.width/d,plotHeight:l.height/d,priceScale:{priceRange:()=>prices,priceToY:(price:number)=>rc.priceScale.priceToY(price)-l.top/d},timeScale:{visibleRange:()=>range,barSpacing:rc.timeScale.barSpacing,indexToX:(index:number)=>rc.timeScale.indexToX(index)-l.left/d}} as PrimitiveRenderContext;
    if(!this.prepared.has(l.t.hash)){
     const reserve=l.t.tile.values.length/6*64;
     while(this.prepared.size&&this.bytes+this.rasterBytes+l.width*l.height*4+reserve>16*1024*1024){
      const oldest=this.prepared.keys().next().value!;
      this.bytes-=this.prepared.get(oldest)!.values.byteLength;this.prepared.delete(oldest);
     }
    }
    this.drawPaths(off as unknown as CanvasRenderingContext2D,local,{...data,tiles:[l.t]},{...settings,opacity:1},quote);
    raster={key,canvas,bytes:l.width*l.height*4,anchor:l.anchor,offset:l.left-l.x,span:l.span,cells:this.metrics.cells};this.rasters.set(l.t.hash,raster);this.rasterBytes+=raster.bytes;this.metrics.rasterBuilds++;
    const used=this.prepared.get(l.t.hash);
    if(used){this.bytes-=used.values.byteLength;this.prepared.delete(l.t.hash);}
   }
   cells+=raster.cells;
  }
  ctx.save();ctx.beginPath();ctx.rect(0,0,rc.plotWidth*d,rc.plotHeight*d);ctx.clip();ctx.globalAlpha=settings.opacity;
  // Horizontal chart zoom is affine while the data-layer identity is unchanged.
  // Reuse within a bounded 0.5–2x scale band; larger zooms rebuild at native
  // resolution. Nearest-neighbour sampling avoids blending exposure intensities.
  // Exact numerical crosshair inspection remains independent of the raster.
  ctx.imageSmoothingEnabled=false;
  for(const l of layout){const raster=this.rasters.get(l.t.hash)!,ratio=l.span/raster.span;ctx.drawImage(raster.canvas,l.x+raster.offset*ratio,l.top,raster.canvas.width*ratio,raster.canvas.height);}
  ctx.restore();this.metrics.draws=draws+1;this.metrics.cells=cells;this.metrics.lastMs=performance.now()-started;this.metrics.maxMs=Math.max(this.metrics.maxMs,this.metrics.lastMs);return true;

 });}
 private drawPaths(ctx:CanvasRenderingContext2D,rc:PrimitiveRenderContext,data:HeatmapViewData,settings:MapSettings,quote:string){return traceSync('tile-projection',()=>{
  const started=performance.now(),range=rc.timeScale.visibleRange(),from=rc.dataLayer.indexToTimeFloat(range.from)*1000,to=rc.dataLayer.indexToTimeFloat(range.to)*1000,prices=rc.priceScale.priceRange(),d=rc.dpr;
  const filter=this.filter(settings,quote,data);
  // Fixed reference with logarithmic scaling: loading adjacent history cannot
  // change the colour of an already rendered stock value. Explicit fixed scale
  // retains linear behaviour for users who choose one.
  const reference=settings.units==='BTC'?100:10000000;
  const scale=(amount:number)=>settings.fixedMaximum?amount/settings.fixedMaximum:Math.log1p(amount)/Math.log1p(reference);
  const key=JSON.stringify([filter,settings.minimum,settings.intensity,settings.fixedMaximum,settings.labels,prices,rc.timeScale.barSpacing,rc.plotWidth,rc.plotHeight,d,rc.dataLayer.length,rc.dataLayer.indexToTimeFloat(0),rc.dataLayer.indexToTimeFloat(rc.dataLayer.length-1)]);
  let cells=0,labelCount=0;ctx.save();ctx.beginPath();ctx.rect(0,0,rc.plotWidth*d,rc.plotHeight*d);ctx.clip();ctx.globalAlpha=settings.opacity;
  for(const cached of data.tiles){const tile=cached.tile,h=tile.header;if(h.from>=to||h.to<=from||h.priceTile*256*h.priceWidth>=prices.max||(h.priceTile+1)*256*h.priceWidth<=prices.min)continue;
   const p=this.projection(cached,settings,quote,data,filter,prices);
   const anchor=h.from,x=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(anchor/1000));
   if(!p.geometry||p.geometry.key!==key){const paths=new Map<number,Path2D>(),labels:NonNullable<Prepared['geometry']>['labels']=[];let count=0;const v=p.values;
    for(let i=0;i<v.length;i+=4){const width=displayTileWidth(h.priceWidth,settings),amount=v[i+3],price=v[i+2]*width;if(amount<settings.minimum||price>=prices.max||price+width<=prices.min)continue;
     const left=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(v[i]/1000)),right=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(v[i+1]/1000)),top=rc.priceScale.priceToY(price+width),bottom=rc.priceScale.priceToY(price),index=Math.max(0,Math.min(127,Math.floor(scale(amount)*settings.intensity*127)));
     let path=paths.get(index);if(!path){path=new Path2D();paths.set(index,path);}path.rect((left-x)*d,top*d,Math.max(0,right-left)*d,Math.max(1,bottom-top)*d);count++;
     if(settings.labels&&right-left>48&&bottom-top>14&&labels.length<512)labels.push({left:(left-x)*d,right:(right-x)*d,y:(top+11)*d,text:amount.toPrecision(2),colour:index>108?'#fff':'#090909'});
    }
    p.geometry={key,anchor,x,paths,cells:count,labels};this.metrics.geometryBuilds++;
   }
   ctx.save();ctx.translate(x*d,0);for(const[index,path]of p.geometry.paths){ctx.fillStyle=exposurePalette(settings.palette)[index];ctx.fill(path);}ctx.restore();if(settings.labels&&labelCount<512){ctx.font=`${9*d}px monospace`;ctx.textAlign='left';for(const label of p.geometry.labels){const left=Math.max(0,label.left+x*d),right=Math.min(rc.plotWidth*d,label.right+x*d);if(right-left<=48*d)continue;ctx.fillStyle=label.colour;ctx.fillText(label.text,left+2*d,label.y);if(++labelCount>=512)break;}}cells+=p.geometry.cells;
  }
  ctx.restore();this.metrics.draws++;this.metrics.cells=cells;this.metrics.lastMs=performance.now()-started;this.metrics.maxMs=Math.max(this.metrics.maxMs,this.metrics.lastMs);return this.metrics;

 });}
 private clearRasters(){for(const r of this.rasters.values()){r.canvas.width=1;r.canvas.height=1;}this.rasters.clear();this.rasterBytes=0;}
 // A hidden map may keep only raster surfaces and the matching scale key.
 park(){
  this.reference=undefined;
  this.prepared.clear();this.bytes=0;
  if(historyTrace.enabled)historyTrace.budget(this.traceOwner,'model-arrays',0);
  this.metrics.cells=0;
  return this.rasters.size>0;
 }
 diagnostics(){return{...this.metrics,projectionBytes:this.bytes,rasterBytes:this.rasterBytes};}
 clear(){this.reference=undefined;this.peak=undefined;this.allowance?.release();this.allowance=undefined;historyTrace.release(this.traceOwner);this.prepared.clear();this.bytes=0;this.clearRasters();}
}
