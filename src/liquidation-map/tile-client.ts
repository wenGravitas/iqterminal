import{HistoryScheduler}from'../feed/history-scheduler';
import{HeatmapTileCache,type CachedTile,type TileReference}from'./tile-cache';
import{HEATMAP_TIME_TIERS,HEATMAP_PRICE_TIERS,type HeatmapCoverage}from'./tile-format';
export interface HeatmapViewport {from:number;to:number;priceFrom:number;priceTo:number;width:number;height:number}
export interface HeatmapSelection {resolution:number;priceWidth:number}
export interface HeatmapManifestView extends HeatmapSelection {version:1;dataset:string;modelVersion:string;generation:number;sourceHead:number;through:number|null;from:number;to:number;timeSemantics:'exact-stock-runs';tiles:TileReference[];qualityStates:Array<Omit<HeatmapCoverage,'from'|'to'>>;coverage:Array<{from:number;to:number;state:number}>;scenarioCatalog:Array<{venue:string;id:string;leverage:number}>}
export interface HeatmapViewData {manifest:HeatmapManifestView;tiles:CachedTile[];requested:HeatmapViewport;complete:boolean;metrics:{elapsedMs:number;requests:number;bytes:number;decodeMs:number}}
export function selectHeatmapTier(view:HeatmapViewport,preferred:HeatmapSelection):HeatmapSelection{
 const time=Math.max(preferred.resolution,(view.to-view.from)/Math.max(64,view.width)),price=Math.max(preferred.priceWidth,(view.priceTo-view.priceFrom)/Math.max(32,view.height/2));
 return{resolution:HEATMAP_TIME_TIERS.find(r=>r>=time)??3600000,priceWidth:HEATMAP_PRICE_TIERS.find(p=>p>=price)??500};
}
export function heatmapManifestRange(view:HeatmapViewport,selection:HeatmapSelection){
 if(![view.from,view.to,view.priceFrom,view.priceTo,view.width,view.height].every(Number.isFinite)||view.from<0||view.to<=view.from||view.to-view.from>365*86400000||view.priceFrom<0||view.priceTo<=view.priceFrom||view.width<=0||view.height<=0)throw Error('Invalid heatmap viewport');
 const span=selection.resolution*64,priceSpan=selection.priceWidth*256;
 return{from:Math.floor(view.from/span)*span,to:Math.ceil(view.to/span)*span,priceFrom:Math.floor(view.priceFrom/priceSpan)*priceSpan,priceTo:Math.ceil(view.priceTo/priceSpan)*priceSpan,...selection};
}
/** Prepared manifest windows and content-addressed bodies are independent of
 * visual filters. Navigation inside the same tile grid performs no new work. */
export class HeatmapTileClient {
 private scheduler=new HistoryScheduler(3);readonly cache:HeatmapTileCache;
 private manifests=new Map<string,HeatmapManifestView>();private closed=false;private abort=new AbortController();
 constructor(private fetcher:typeof fetch=fetch){this.cache=new HeatmapTileCache(this.scheduler,fetcher);}
 private async manifest(range:ReturnType<typeof heatmapManifestRange>,signal:AbortSignal,refresh=false){
  const query=new URLSearchParams(Object.entries(range).map(([key,value])=>[key,String(value)])),key=query.toString(),cached=this.manifests.get(key);
  if(cached&&!refresh){this.manifests.delete(key);this.manifests.set(key,cached);return cached;}
  if(!refresh){
   // A previously loaded wider grid also owns every enclosed viewport. Keep
   // its generation intact; explicit revalidation is the only refresh owner.
   for(const [existingKey,existing] of this.manifests){
    const bounds=new URLSearchParams(existingKey);
    if(existing.resolution===range.resolution&&existing.priceWidth===range.priceWidth&&existing.from<=range.from&&existing.to>=range.to&&Number(bounds.get('priceFrom'))<=range.priceFrom&&Number(bounds.get('priceTo'))>=range.priceTo){
     this.manifests.delete(existingKey);this.manifests.set(existingKey,existing);return existing;
    }
   }
  }
  return this.scheduler.read('heatmap-manifest:'+key,'heatmap',signal,async shared=>{
   const abort=new AbortController(),timer=setTimeout(()=>abort.abort(new DOMException('Heatmap manifest deadline','TimeoutError')),10000),combined=AbortSignal.any([shared,abort.signal]);
   try{
    const r=await this.fetcher.call(globalThis,'/market-data/v2/liquidation-map/manifest?'+key,{signal:combined});if(!r.ok)throw Error(`Prepared heatmap history unavailable (${r.status})`);
    const reader=r.body?.getReader();if(!reader)throw Error('Missing heatmap manifest body');const chunks:Uint8Array[]=[];let size=0;
    const cancel=()=>void reader.cancel(combined.reason).catch(()=>{});combined.addEventListener('abort',cancel,{once:true});
    try{for(;;){combined.throwIfAborted();const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>2*1024*1024){await reader.cancel();throw Error('Heatmap manifest capacity');}chunks.push(chunk.value);}}
    finally{combined.removeEventListener('abort',cancel);reader.releaseLock();}
    combined.throwIfAborted();const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
    const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as HeatmapManifestView;
    if(m.version!==1||m.timeSemantics!=='exact-stock-runs'||typeof m.dataset!=='string'||m.dataset.length>300||!Number.isSafeInteger(m.sourceHead)||!Number.isSafeInteger(m.generation)||m.from!==range.from||m.to!==range.to||m.resolution!==range.resolution||m.priceWidth!==range.priceWidth||!Array.isArray(m.tiles)||m.tiles.length>4096||!Array.isArray(m.coverage)||!Array.isArray(m.scenarioCatalog))throw Error('Invalid prepared heatmap manifest');
    const seen=new Set<string>();for(const tile of m.tiles){const id=[tile.from,tile.priceTile].join(':');if(seen.has(id)||tile.resolution!==range.resolution||tile.priceWidth!==range.priceWidth||tile.sourceHead>m.sourceHead||!Number.isSafeInteger(tile.from)||!Number.isSafeInteger(tile.to)||tile.from>=range.to||tile.to<=range.from||tile.to-tile.from!==tile.resolution*64||!Number.isSafeInteger(tile.bytes)||tile.bytes<24||tile.bytes>8*1024*1024||!/^[a-f0-9]{64}$/.test(tile.hash))throw Error('Invalid heatmap tile descriptor');seen.add(id);}
    if(cached&&cached.dataset===m.dataset&&m.generation<cached.generation)throw Error('Prepared heatmap generation regressed');
    combined.throwIfAborted();this.manifests.set(key,m);while(this.manifests.size>8)this.manifests.delete(this.manifests.keys().next().value!);return m;
   }finally{clearTimeout(timer);}
  },-1);
 }
 async read(view:HeatmapViewport,preferred:HeatmapSelection,signal:AbortSignal,progress?:(view:HeatmapViewData)=>void,refresh=false):Promise<HeatmapViewData>{
  if(this.closed)throw Error('Heatmap tile client closed');const begin=performance.now(),before={...this.cache.metrics},cancel=new AbortController(),interest=AbortSignal.any([signal,this.abort.signal,cancel.signal]);
  let selection=selectHeatmapTier(view,preferred),manifest:HeatmapManifestView;
  try{
   for(;;){manifest=await this.manifest(heatmapManifestRange(view,selection),interest,refresh);const bytes=manifest.tiles.reduce((n,t)=>n+t.bytes,0);
    if(bytes<=this.cache.capacity&&manifest.tiles.length<=512)break;
    const next=HEATMAP_PRICE_TIERS.find(p=>p>selection.priceWidth);if(next===undefined)throw Error('Requested heatmap exceeds prepared tile memory budget');selection={...selection,priceWidth:next};
   }
   const selected=manifest.tiles.filter(t=>t.from<view.to&&t.to>view.from&&t.priceTile*256*t.priceWidth<view.priceTo&&(t.priceTile+1)*256*t.priceWidth>view.priceFrom).sort((a,b)=>b.from-a.from),tiles:CachedTile[]=[];
   const result=(complete:boolean):HeatmapViewData=>({manifest,tiles:[...tiles],requested:view,complete,metrics:{elapsedMs:performance.now()-begin,requests:this.cache.metrics.requests-before.requests,bytes:this.cache.metrics.bytes-before.bytes,decodeMs:this.cache.metrics.decodeMs-before.decodeMs}});
   // Bounded pending queue; newest visible tiles first, with shared ownership.
   let cursor=0,last=0;
   await Promise.all(Array.from({length:Math.min(3,selected.length)},async()=>{while(cursor<selected.length){interest.throwIfAborted();const tile=selected[cursor++],value=await this.cache.read(tile,manifest.dataset,interest);tiles.push(value);if(progress&&performance.now()-last>=100){last=performance.now();progress(result(false));}}}));
   interest.throwIfAborted();return result(true);
  }catch(error){cancel.abort();throw error;}
 }
 close(){this.closed=true;this.abort.abort();this.cache.close();this.manifests.clear();}
}
