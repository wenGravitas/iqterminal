import type{PrimitiveRenderContext}from'openalgo-charts';
import type{MapSettings}from'./model';import type{HeatmapViewData}from'./tile-client';import{projectHeatmapTile}from'./tile-projection';
const colour=(t:number)=>{const stops=[[0,205,245],[0,225,145],[225,235,20],[245,45,20]],v=Math.min(.999,Math.max(0,t))*3,i=Math.floor(v),f=v-i;return`rgb(${stops[i].map((x,k)=>Math.round(x+(stops[i+1][k]-x)*f)).join(',')})`;};
const palette=Array.from({length:128},(_,i)=>colour(i/127));
interface Prepared {filter:string;values:Float64Array;geometry?:{key:string;anchor:number;x:number;paths:Map<number,Path2D>;cells:number;labels:Array<{left:number;right:number;y:number;text:string;colour:string}>}}
/** Retained Canvas2D paths consume compact stock runs directly. Numerical
 * projection and geometry are reused until data/filter/scale changes. Palette
 * normalization has a stable reference, independent of arriving neighbour tiles. */
export class HeatmapTileRenderer {
 private prepared=new Map<string,Prepared>();private bytes=0;
 readonly metrics={draws:0,cells:0,lastMs:0,maxMs:0,projections:0,geometryBuilds:0};
 draw(ctx:CanvasRenderingContext2D,rc:PrimitiveRenderContext,data:HeatmapViewData,settings:MapSettings,quote:string){
  const started=performance.now(),range=rc.timeScale.visibleRange(),from=rc.dataLayer.indexToTimeFloat(range.from)*1000,to=rc.dataLayer.indexToTimeFloat(range.to)*1000,prices=rc.priceScale.priceRange(),d=rc.dpr;
  const filter=JSON.stringify([settings.venues,settings.longs,settings.shorts,settings.observed,settings.estimated,settings.leverage,settings.includeUnknownLeverage,settings.units,quote,data.manifest.scenarioCatalog]);
  // Fixed reference with logarithmic scaling: loading adjacent history cannot
  // change the colour of an already rendered stock value. Explicit fixed scale
  // retains linear behaviour for users who choose one.
  const reference=settings.units==='BTC'?100:10000000;
  const scale=(amount:number)=>settings.fixedMaximum?amount/settings.fixedMaximum:Math.log1p(amount)/Math.log1p(reference);
  const key=JSON.stringify([filter,settings.minimum,settings.intensity,settings.fixedMaximum,settings.labels,prices,rc.timeScale.barSpacing,rc.plotWidth,rc.plotHeight,d,rc.dataLayer.length,rc.dataLayer.indexToTimeFloat(0),rc.dataLayer.indexToTimeFloat(rc.dataLayer.length-1)]);
  let cells=0,labelCount=0;ctx.save();ctx.beginPath();ctx.rect(0,0,rc.plotWidth*d,rc.plotHeight*d);ctx.clip();ctx.globalAlpha=settings.opacity;
  for(const cached of data.tiles){const tile=cached.tile,h=tile.header;if(h.from>=to||h.to<=from||h.priceTile*256*h.priceWidth>=prices.max||(h.priceTile+1)*256*h.priceWidth<=prices.min)continue;
   let p=this.prepared.get(cached.hash);if(!p||p.filter!==filter){if(p)this.bytes-=p.values.byteLength;const values=projectHeatmapTile(tile,settings,quote,data.manifest.scenarioCatalog);p={filter,values};this.prepared.delete(cached.hash);
    while((this.bytes+values.byteLength>16*1024*1024||this.prepared.size>=256)&&this.prepared.size){const oldest=this.prepared.keys().next().value!;this.bytes-=this.prepared.get(oldest)!.values.byteLength;this.prepared.delete(oldest);}
    this.prepared.set(cached.hash,p);this.bytes+=values.byteLength;this.metrics.projections++;
   }
   const anchor=h.from,x=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(anchor/1000));
   if(!p.geometry||p.geometry.key!==key){const paths=new Map<number,Path2D>(),labels:NonNullable<Prepared['geometry']>['labels']=[];let count=0;const v=p.values;
    for(let i=0;i<v.length;i+=4){const amount=v[i+3],price=v[i+2]*h.priceWidth;if(amount<settings.minimum||price>=prices.max||price+h.priceWidth<=prices.min)continue;
     const left=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(v[i]/1000)),right=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(v[i+1]/1000)),top=rc.priceScale.priceToY(price+h.priceWidth),bottom=rc.priceScale.priceToY(price),index=Math.max(0,Math.min(127,Math.floor(scale(amount)*settings.intensity*127)));
     let path=paths.get(index);if(!path){path=new Path2D();paths.set(index,path);}path.rect((left-x)*d,top*d,Math.max(0,right-left)*d,Math.max(1,bottom-top)*d);count++;
     if(settings.labels&&right-left>48&&bottom-top>14&&labels.length<512)labels.push({left:(left-x)*d,right:(right-x)*d,y:(top+11)*d,text:amount.toPrecision(2),colour:index>108?'#fff':'#090909'});
    }
    p.geometry={key,anchor,x,paths,cells:count,labels};this.metrics.geometryBuilds++;
   }
   ctx.save();ctx.translate(x*d,0);for(const[index,path]of p.geometry.paths){ctx.fillStyle=palette[index];ctx.fill(path);}ctx.restore();if(settings.labels&&labelCount<512){ctx.font=`${9*d}px monospace`;ctx.textAlign='left';for(const label of p.geometry.labels){const left=Math.max(0,label.left+x*d),right=Math.min(rc.plotWidth*d,label.right+x*d);if(right-left<=48*d)continue;ctx.fillStyle=label.colour;ctx.fillText(label.text,left+2*d,label.y);if(++labelCount>=512)break;}}cells+=p.geometry.cells;
  }
  ctx.restore();this.metrics.draws++;this.metrics.cells=cells;this.metrics.lastMs=performance.now()-started;this.metrics.maxMs=Math.max(this.metrics.maxMs,this.metrics.lastMs);return this.metrics;
 }
 clear(){this.prepared.clear();this.bytes=0;}
}
