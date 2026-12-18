import {sharedDemand} from '../history/budget';
import {traceAsync} from '../history/trace';
import {isOiInventory} from './model';
import{MAP_CACHE_BASE,OI_OVERVIEW_LIMIT,mapViewLimit,heatmapValues}from'./tile-resident';
import{heatmapHttpError}from'./tile-batch';
import{readHeatmapJson}from'./tile-json';
import{HistoryScheduler}from'../feed/history-scheduler';
import{HeatmapRevisionExpired,HeatmapTileCache,type CachedTile,type TileReference}from'./tile-cache';
import{HEATMAP_TIME_TIERS,HEATMAP_PRICE_TIERS,type HeatmapCoverage}from'./tile-format';
export interface HeatmapViewport {from:number;to:number;priceFrom:number;priceTo:number;width:number;height:number}
export interface HeatmapSelection {resolution:number;priceWidth:number}
export interface HeatmapManifestView extends HeatmapSelection {version:1;batchVersion?:1;packedVersion?:1;dataset:string;modelVersion:string;generation:number;sourceHead:number;through:number|null;from:number;to:number;timeSemantics:'exact-stock-runs';tiles:TileReference[];qualityStates:Array<Omit<HeatmapCoverage,'from'|'to'>>;coverage:Array<{from:number;to:number;state:number}>;scenarioCatalog:Array<{venue:string;id:string;leverage:number}>}
export interface HeatmapViewData {manifest:HeatmapManifestView;tiles:CachedTile[];requested:HeatmapViewport;complete:boolean;previewTotal?:number;metrics:{elapsedMs:number;requests:number;bytes:number;decodeMs:number}}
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
 private scheduler:HistoryScheduler;readonly cache:HeatmapTileCache;
 private manifests=new Map<string,HeatmapManifestView>();private closed=false;private abort=new AbortController();
 constructor(private fetcher:typeof fetch=fetch,model="incumbent"){this.scheduler=new HistoryScheduler(3,undefined,sharedDemand,model+":");this.cache=new HeatmapTileCache(this.scheduler,fetcher,sharedDemand&&model==="oi"?OI_OVERVIEW_LIMIT:MAP_CACHE_BASE);}
 private async manifest(range:ReturnType<typeof heatmapManifestRange>,signal:AbortSignal,refresh=false){return traceAsync('discovery',async ()=>{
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
    const r=await this.fetcher.call(globalThis,'/market-data/v2/liquidation-map/manifest?'+key,{signal:combined});if(!r.ok)throw heatmapHttpError(`Prepared heatmap history unavailable (${r.status})`,r.status);
    const reader=r.body?.getReader();if(!reader)throw Error('Missing heatmap manifest body');const chunks:Uint8Array[]=[];let size=0;
    const cancel=()=>void reader.cancel(combined.reason).catch(()=>{});combined.addEventListener('abort',cancel,{once:true});
    try{for(;;){combined.throwIfAborted();const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>2*1024*1024){await reader.cancel();throw Error('Heatmap manifest capacity');}chunks.push(chunk.value);}}
    finally{combined.removeEventListener('abort',cancel);reader.releaseLock();}
    combined.throwIfAborted();const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
    const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as HeatmapManifestView;
    if(m.version!==1||m.timeSemantics!=='exact-stock-runs'||typeof m.dataset!=='string'||m.dataset.length>300||!Number.isSafeInteger(m.sourceHead)||!Number.isSafeInteger(m.generation)||m.from!==range.from||m.to!==range.to||m.resolution!==range.resolution||m.priceWidth!==range.priceWidth||!Array.isArray(m.tiles)||m.tiles.length>4096||!Array.isArray(m.coverage)||!Array.isArray(m.scenarioCatalog))throw Error('Invalid prepared heatmap manifest');
    const seen=new Set<string>(),intervals=new Map<string,Array<{from:number;to:number}>>();for(const tile of m.tiles){const id=[tile.from,tile.priceTile].join(':'),from=tile.validFrom??tile.from,to=tile.validTo??tile.to;
     if(seen.has(tile.hash)||tile.resolution!==range.resolution||tile.priceWidth!==range.priceWidth||tile.sourceHead>m.sourceHead||!Number.isSafeInteger(tile.from)||!Number.isSafeInteger(tile.to)||tile.from>=range.to||tile.to<=range.from||tile.to-tile.from!==tile.resolution*64||!Number.isSafeInteger(tile.bytes)||tile.bytes<24||tile.bytes>8*1024*1024||tile.residentBytes!==undefined&&(!Number.isSafeInteger(tile.residentBytes)||tile.residentBytes<24||tile.residentBytes>tile.bytes)||!/^[a-f0-9]{64}$/.test(tile.hash)||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<tile.from||to>tile.to||from>=to)throw Error('Invalid heatmap tile descriptor');seen.add(tile.hash);let spans=intervals.get(id);if(!spans){spans=[];intervals.set(id,spans);}spans.push({from,to});
    }
    for(const spans of intervals.values()){spans.sort((a,b)=>a.from-b.from);for(let i=1;i<spans.length;i++)if(spans[i].from<spans[i-1].to)throw Error('Prepared heatmap stock intervals overlap');}

    if(cached&&cached.dataset===m.dataset&&m.generation<cached.generation)throw Error('Prepared heatmap generation regressed');
    combined.throwIfAborted();return m;
   }finally{clearTimeout(timer);}
  },sharedDemand?0:-1).then(m=>{signal.throwIfAborted();this.manifests.set(key,m);while(this.manifests.size>8)this.manifests.delete(this.manifests.keys().next().value!);return m;});

 });}
 private viewLimit(m:HeatmapManifestView){
  return Math.min(this.cache.capacity,mapViewLimit(m.priceWidth,isOiInventory(m)));
 }
 async read(view:HeatmapViewport,preferred:HeatmapSelection,signal:AbortSignal,progress?:(view:HeatmapViewData)=>void,refresh=false):Promise<HeatmapViewData>{return traceAsync('request',async ()=>{
  if(this.closed)throw Error('Heatmap tile client closed');const begin=performance.now(),before={...this.cache.metrics},cancel=new AbortController(),interest=AbortSignal.any([signal,this.abort.signal,cancel.signal]);
  let selection=selectHeatmapTier(view,preferred),manifest:HeatmapManifestView;
  const visible=(m:HeatmapManifestView)=>m.tiles.filter(t=>(t.validFrom??t.from)<view.to&&(t.validTo??t.to)>view.from&&t.priceTile*256*t.priceWidth<view.priceTo&&(t.priceTile+1)*256*t.priceWidth>view.priceFrom);
  try{
   for(;;){manifest=await this.manifest(heatmapManifestRange(view,selection),interest,refresh);const selected=visible(manifest),bytes=selected.reduce((n,t)=>n+(t.residentBytes??t.bytes),0);
    if(bytes<=this.viewLimit(manifest)&&selected.length<=512)break;
    const next=HEATMAP_PRICE_TIERS.find(p=>p>selection.priceWidth);if(next===undefined)throw Error('Requested heatmap exceeds prepared tile memory budget');selection={...selection,priceWidth:next};
   }
   const selected=visible(manifest).sort((a,b)=>(b.validFrom??b.from)-(a.validFrom??a.from)),tiles:CachedTile[]=[];
   const result=(complete:boolean):HeatmapViewData=>({manifest,tiles:[...tiles],requested:view,complete,metrics:{elapsedMs:performance.now()-begin,requests:this.cache.metrics.requests-before.requests,bytes:this.cache.metrics.bytes-before.bytes,decodeMs:this.cache.metrics.decodeMs-before.decodeMs}});
   // Bounded pending queue; newest visible tiles first, with shared ownership.
   if(manifest.batchVersion===1){
    // For a single non-overlapping price strip, every admitted interval
    // contains all its layers. Never expose a partial cross-price profile.
    const preview=progress&&isOiInventory(manifest)&&manifest.priceWidth===500&&selected.length>=8&&
     selected.every((t,i)=>t.priceTile===selected[0].priceTile&&(!i||(t.validTo??t.to)<=(selected[i-1].validFrom??selected[i-1].from)))
     ?(ready:CachedTile[])=>{
       const last=selected[ready.length-1],start=last.validFrom??last.from;
       const coverage=manifest.coverage.filter(c=>c.to>start).map(c=>({...c,from:Math.max(c.from,start)}));
       progress({...result(false),tiles:ready,previewTotal:selected.length,manifest:{...manifest,coverage}});
      }:undefined;
    await this.cache.prime(selected,manifest.dataset,interest,manifest.packedVersion===1,preview);
   }
   // Primed batches have already reported their verified prefix.
   let cursor=0,last=0;
   await Promise.all(Array.from({length:Math.min(3,selected.length)},async()=>{while(cursor<selected.length){interest.throwIfAborted();const tile=selected[cursor++],value=await this.cache.read(tile,manifest.dataset,interest);tiles.push(value);if(progress&&manifest.batchVersion!==1&&performance.now()-last>=100){last=performance.now();progress(result(false));}}}));
   interest.throwIfAborted();return result(true);
  }catch(error){cancel.abort();if(error instanceof HeatmapRevisionExpired&&!refresh&&!signal.aborted)return this.read(view,preferred,signal,progress,true);throw error;}

 });}
 async edge(data:HeatmapViewData,view:HeatmapViewport,signal:AbortSignal):Promise<HeatmapViewData>{
  if(this.closed)throw Error('Heatmap tile client closed');
  const m=data.manifest,range=heatmapManifestRange(view,m),interest=AbortSignal.any([signal,this.abort.signal]);
  const query=new URLSearchParams({dataset:m.dataset,after:String(m.generation),resolution:String(m.resolution),priceWidth:String(m.priceWidth),priceFrom:String(range.priceFrom),priceTo:String(range.priceTo)});
  const response=await this.scheduler.read('heatmap-edge:'+query,'heatmap',interest,shared=>readHeatmapJson(this.fetcher,'/market-data/v2/liquidation-map/edge?'+query,shared),-2);
  if(response.status===409)return this.read(view,m,interest,undefined,true);
  if(response.status!==200)throw Error(`Prepared heatmap edge unavailable (${response.status})`);
  const edge=response.value;
  if(edge.version!==1||edge.dataset!==m.dataset||edge.modelVersion!==m.modelVersion||edge.after!==m.generation||!Number.isSafeInteger(edge.generation)||edge.generation<m.generation||!Number.isSafeInteger(edge.sourceHead)||edge.sourceHead<m.sourceHead||edge.from!==m.through||edge.to!==null&&(!Number.isSafeInteger(edge.to)||edge.from!==null&&edge.to<edge.from)||!Array.isArray(edge.tiles)||edge.tiles.length>512||!Array.isArray(edge.coverage)||!Array.isArray(edge.qualityStates))throw Error('Prepared edge identity/continuity conflict');
  if(edge.generation===m.generation){if(edge.sourceHead!==m.sourceHead||edge.to!==m.through||edge.tiles.length||edge.coverage.length)throw Error('Unchanged edge contains mutations');return{...data,requested:view};}
  const qualityStates=[...m.qualityStates],ids=new Map(qualityStates.map((q,i)=>[JSON.stringify(q),i])),stateMap:number[]=[];
  for(const q of edge.qualityStates){if(!q||!Array.isArray(q.quality)||!Array.isArray(q.sources))throw Error('Invalid edge quality');const key=JSON.stringify(q);let id=ids.get(key);if(id===undefined){id=qualityStates.length;qualityStates.push(q);ids.set(key,id);}stateMap.push(id);}
  const coverage=m.coverage.map(c=>({...c}));let end=edge.from??0;
  for(const c of edge.coverage){if(!Number.isSafeInteger(c.from)||!Number.isSafeInteger(c.to)||c.from<end||c.to<=c.from||c.to>edge.to||!Number.isSafeInteger(c.state)||stateMap[c.state]===undefined)throw Error('Invalid edge coverage');end=c.to;const previous=coverage.at(-1),state=stateMap[c.state];if(previous&&c.from<previous.to)throw Error('Edge coverage overlaps history');if(previous&&previous.to===c.from&&previous.state===state)previous.to=c.to;else coverage.push({from:c.from,to:c.to,state});}
  const refs=edge.tiles as Array<TileReference&{deltaFrom:number;deltaTo:number}>,intervals=new Map<string,number>();
  for(const tile of refs){const key=tile.from+':'+tile.priceTile;if(tile.resolution!==m.resolution||tile.priceWidth!==m.priceWidth||tile.sourceHead<=m.sourceHead||tile.sourceHead>edge.sourceHead||!Number.isSafeInteger(tile.deltaFrom)||!Number.isSafeInteger(tile.deltaTo)||tile.deltaFrom<(edge.from??0)||tile.deltaTo<=tile.deltaFrom||tile.deltaTo>edge.to||tile.deltaFrom<(intervals.get(key)??-Infinity))throw Error('Invalid edge tile identity/overlap');intervals.set(key,tile.deltaTo);}
  const retained=data.tiles.filter(t=>(t.tile.header.validTo??t.tile.header.to)>view.from&&(t.tile.header.validFrom??t.tile.header.from)<view.to),budget=retained.reduce((n,t)=>n+t.buffer.byteLength,0)+refs.reduce((n,t)=>n+(t.residentBytes??t.bytes),0);
  if(!Number.isFinite(budget)||budget>this.viewLimit(m)||retained.length+refs.length>512)return this.read(view,m,interest,undefined,true);
  const additions:CachedTile[]=[];let cursor=0;const cancel=new AbortController(),reading=AbortSignal.any([interest,cancel.signal]);
  try{if(m.batchVersion===1)await this.cache.prime(refs,m.dataset,reading,m.packedVersion===1);await Promise.all(Array.from({length:Math.min(3,refs.length)},async()=>{while(cursor<refs.length){reading.throwIfAborted();const ref=refs[cursor++],tile=await this.cache.read(ref,m.dataset,reading,-1);const value=heatmapValues(tile.tile);for(let i=0;i<tile.tile.values.length;i+=6)if(value(i)<ref.deltaFrom||value(i+1)>ref.deltaTo)throw Error('Edge stock overlaps historical prefix');additions.push(tile);}}));}
  catch(error){cancel.abort();if(error instanceof HeatmapRevisionExpired&&!signal.aborted)return this.read(view,m,signal,undefined,true);throw error;}
  interest.throwIfAborted();const hashes=new Set(retained.map(t=>t.hash));for(const tile of additions){if(hashes.has(tile.hash))throw Error('Duplicate edge stock tile');hashes.add(tile.hash);retained.push(tile);}
  return{...data,requested:view,tiles:retained,manifest:{...m,generation:edge.generation,sourceHead:edge.sourceHead,through:edge.to,qualityStates,coverage},complete:true};
 }
 close(){this.closed=true;this.abort.abort();this.cache.close();this.manifests.clear();}
}
