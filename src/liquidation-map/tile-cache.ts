import {mapBudget,sharedDemand} from '../history/budget';
import {segmentKey} from '../history/demand-owner';
import {historyTrace} from '../history/trace';
let cacheSequence=0;
import{MAP_CACHE_BASE,retainHeatmapColumns,packResidentHeatmapTile,canonicalHeatmapBytes,heatmapValues,type NumericalHeatmapTile}from'./tile-resident';
import{fetchHeatmapBatch,HeatmapRevisionExpired,heatmapHttpError}from'./tile-batch';
export{HeatmapRevisionExpired}from'./tile-batch';
import{HistoryScheduler}from'../feed/history-scheduler';
import{HEATMAP_MAX_BYTES}from'./tile-format';
export interface TileReference {residentBytes?:number;validFrom?:number;validTo?:number;hash:string;bytes:number;from:number;to:number;resolution:number;priceWidth:number;priceTile:number;sourceHead:number}
export interface CachedTile {hash:string;buffer:ArrayBuffer;encoding?:'packed-columns-v1';tile:NumericalHeatmapTile}
export interface TilePersistence {read(hash:string,signal:AbortSignal):Promise<ArrayBuffer|undefined>;write(hash:string,bytes:ArrayBuffer):Promise<void>;close():void}
const hashBytes=async(bytes:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
/** Shared, consumer-owned admission uses the incumbent history scheduler.
 * Cancellation releases only the caller's interest, and the final cancellation
 * drains the fetch/body deadline before that concurrency slot is reused. */
export class HeatmapTileCache {
 // Only caches borrowing unused shared capacity are registered. Eviction
 // drops LRU references, never mutates tiles held by an active chart.
 private static borrowers=new Set<HeatmapTileCache>();
 private trim(limit:number){
  while(this.bytes>limit&&this.cache.size){
   const oldest=this.cache.keys().next().value!;
   this.bytes-=this.cache.get(oldest)!.buffer.byteLength;
   this.cache.delete(oldest);
  }
  if(sharedDemand){
   mapBudget.replace(this.traceOwner,this.bytes);
   if(this.bytes<=MAP_CACHE_BASE)HeatmapTileCache.borrowers.delete(this);
  }
  if(historyTrace.enabled)historyTrace.budget(this.traceOwner,'model-arrays',this.bytes);
 }
 private readonly traceOwner=`tile-cache-${++cacheSequence}`;
 private batches=new Map<string,{refs:TileReference[];users:number}>();
 private bounds=new WeakMap<NumericalHeatmapTile,{from:number;to:number}>();
 private cache=new Map<string,CachedTile>();private bytes=0;private closed=false;
 private abort=new AbortController();
 readonly metrics={requests:0,hits:0,persistentHits:0,bytes:0,decodeMs:0};
 constructor(private scheduler=new HistoryScheduler(3),private fetcher:typeof fetch=fetch,readonly capacity=MAP_CACHE_BASE,private persistence?:TilePersistence){}
 private admit(value:CachedTile){
  if(value.buffer.byteLength>this.capacity)throw Error('Heatmap tile exceeds cache capacity');
  const existing=this.cache.get(value.hash);if(existing)return existing;
  const size=value.buffer.byteLength;
  let limit=this.capacity;
  if(sharedDemand){
   const free=()=>mapBudget.limit-mapBudget.diagnostics().residentBytes;
   // Give a competing map its base allocation back before borrowing.
   for(const other of HeatmapTileCache.borrowers){
    if(free()>=size)break;
    if(other!==this)other.trim(Math.max(MAP_CACHE_BASE,other.bytes-(size-free())));
   }
   limit=Math.min(limit,Math.max(MAP_CACHE_BASE,this.bytes+free()));
  }
  if(this.bytes+size>limit)this.trim(limit-size);
  if(sharedDemand){
   mapBudget.replace(this.traceOwner,this.bytes+size);
   if(this.bytes+size>MAP_CACHE_BASE)HeatmapTileCache.borrowers.add(this);
  }
  this.cache.set(value.hash,value);this.bytes+=value.buffer.byteLength;if(historyTrace.enabled){historyTrace.budget(this.traceOwner,'model-arrays',this.bytes);historyTrace.budget(this.traceOwner,'decoded-rows',null);historyTrace.budget(this.traceOwner,'encoded-cache',null);historyTrace.budget(this.traceOwner,'untracked-native',null);}return value;
 }
 private identity(reference:TileReference,dataset:string,tile:NumericalHeatmapTile){
  const h=tile.header,canonicalBytes=canonicalHeatmapBytes(tile);if(reference.bytes!==canonicalBytes||reference.residentBytes!==undefined&&reference.residentBytes!==canonicalBytes-tile.values.length/6*21)throw Error('Heatmap retained size mismatch');if(h.dataset!==dataset||h.from!==reference.from||h.to!==reference.to||h.resolution!==reference.resolution||h.priceWidth!==reference.priceWidth||h.priceTile!==reference.priceTile||h.sourceHead!==reference.sourceHead)throw Error('Heatmap tile source/revision/dataset mismatch');
  const from=reference.validFrom??h.validFrom??h.from,to=reference.validTo??h.validTo??h.to;if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<(h.validFrom??h.from)||to>(h.validTo??h.to)||from>=to)throw Error('Invalid heatmap stock interval');
  let bounds=this.bounds.get(tile);if(!bounds){const value=heatmapValues(tile);bounds={from:tile.values.length?value(0):Infinity,to:-Infinity};for(let i=1;i<tile.values.length;i+=6)bounds.to=Math.max(bounds.to,value(i));this.bounds.set(tile,bounds);}if(bounds.from<from||bounds.to>to)throw Error('Heatmap stock exceeds prepared interval');
 }
 private async validate(reference:TileReference,dataset:string,bytes:ArrayBuffer,columns?:ArrayBuffer):Promise<CachedTile>{
  if(bytes.byteLength!==reference.bytes||await hashBytes(bytes)!==reference.hash)throw Error('Heatmap tile integrity mismatch');
  const start=performance.now(),resident=columns?retainHeatmapColumns(columns,bytes):packResidentHeatmapTile(bytes);this.metrics.decodeMs+=performance.now()-start;if(reference.residentBytes!==undefined&&reference.residentBytes!==resident.buffer.byteLength)throw Error('Heatmap resident size mismatch');this.identity(reference,dataset,resident.tile);return{hash:reference.hash,...resident,encoding:'packed-columns-v1'};
 }
 /** Reserve missing members synchronously, so overlapping charts join the
  * same consumer-owned batch even when their complete viewports differ. */
 async prime(refs:TileReference[],dataset:string,signal:AbortSignal,packed=false,preview?:(ready:CachedTile[])=>void):Promise<void>{
  if(this.closed||signal.aborted)throw new DOMException('Aborted','AbortError');
  if(refs.length>512)throw Error('Heatmap batch queue capacity');
  const key=(ref:TileReference)=>segmentKey(dataset,ref.hash,ref.sourceHead),groups=new Set<{refs:TileReference[];users:number}>(),missing:TileReference[]=[];
  for(const ref of refs){const hit=this.cache.get(ref.hash);if(hit){this.identity(ref,dataset,hit.tile);continue;}const existing=this.batches.get(key(ref));if(existing)groups.add(existing);else if(!missing.some(r=>key(r)===key(ref)))missing.push(ref);}
  if(this.batches.size+missing.length>512)throw Error('Heatmap batch queue capacity');
  let group:{refs:TileReference[];users:number}|undefined,total=0;
  for(const ref of missing){
   if(!group||group.refs.length>=16||total+ref.bytes>7*1024*1024){group={refs:[],users:0};groups.add(group);total=0;}
   group.refs.push(ref);total+=ref.bytes;this.batches.set(key(ref),group);
  }
  // Walk only the newest contiguous prefix of admitted batches. A later
  // request may finish first or share only part of another consumer's batch.
  let sent=0,last=-Infinity;
  const report=()=>{
   if(!preview||groups.size<4||performance.now()-last<800)return;
   const ready:CachedTile[]=[];
   for(const ref of refs){
    const value=this.cache.get(ref.hash);
    if(!value)break;
    this.identity(ref,dataset,value.tile);
    ready.push(value);
   }
   if(ready.length<sent+2||ready.length>=refs.length-1)return;
   sent=ready.length;last=performance.now();preview(ready);
  };
  const cancel=new AbortController(),interest=AbortSignal.any([signal,this.abort.signal,cancel.signal]);
  try{await Promise.all([...groups].map(batch=>{
   batch.users++;
   return this.scheduler.read(JSON.stringify(['heatmap-batch',dataset,packed,batch.refs.map(key)]),'heatmap',interest,async shared=>{
    const deadline=new AbortController(),timer=setTimeout(()=>deadline.abort(new DOMException('Heatmap batch deadline','TimeoutError')),30000),requestSignal=AbortSignal.any([shared,deadline.signal]);
    try{
     this.metrics.requests++;const bodies=await fetchHeatmapBatch(this.fetcher,batch.refs,requestSignal,packed),values:CachedTile[]=[];
     // Validate the entire batch before admitting any member.
     for(const ref of batch.refs){requestSignal.throwIfAborted();const body=bodies.get(ref.hash)!;values.push(await this.validate(ref,dataset,body.canonical,body.packed));}
     requestSignal.throwIfAborted();for(const value of values){this.metrics.bytes+=bodies.get(value.hash)!.canonical.byteLength;void this.persistence?.write(value.hash,bodies.get(value.hash)!.canonical).catch(()=>{});}
    return values;
    }finally{clearTimeout(timer);}
   }).then(values=>{interest.throwIfAborted();for(const value of values)this.admit(value);report();}).finally(()=>{if(--batch.users===0)for(const ref of batch.refs)if(this.batches.get(key(ref))===batch)this.batches.delete(key(ref));});
  }));}catch(error){cancel.abort();throw error;}
 }
 read(reference:TileReference,dataset:string,signal:AbortSignal,priority=0):Promise<CachedTile>{
  if(this.closed||signal.aborted)return Promise.reject(new DOMException('Aborted','AbortError'));
  if(!/^[a-f0-9]{64}$/.test(reference.hash)||!Number.isSafeInteger(reference.bytes)||reference.bytes<24||reference.bytes>HEATMAP_MAX_BYTES)return Promise.reject(Error('Invalid heatmap tile reference'));
  const hit=this.cache.get(reference.hash);if(hit){try{this.identity(reference,dataset,hit.tile);}catch(error){return Promise.reject(error);}this.metrics.hits++;this.cache.delete(reference.hash);this.cache.set(reference.hash,hit);return Promise.resolve(hit);}
  const interest=AbortSignal.any([signal,this.abort.signal]);
  return this.scheduler.read(segmentKey(dataset,reference.hash,reference.sourceHead),'heatmap',interest,async shared=>{
   const abort=new AbortController(),timer=setTimeout(()=>abort.abort(new DOMException('Heatmap tile deadline','TimeoutError')),10000),requestSignal=AbortSignal.any([shared,abort.signal]);
   try{
    const saved=await this.persistence?.read(reference.hash,requestSignal).catch(()=>undefined);requestSignal.throwIfAborted();
    if(saved){try{const value=await this.validate(reference,dataset,saved);requestSignal.throwIfAborted();this.metrics.persistentHits++;return value;}catch(error){if(requestSignal.aborted)throw error;}}
    this.metrics.requests++;const response=await this.fetcher.call(globalThis,`/market-data/v2/liquidation-map/tiles/${reference.hash}`,{signal:requestSignal});
    if(response.status===404)throw new HeatmapRevisionExpired('Prepared tile revision expired');
    if(!response.ok)throw heatmapHttpError(`Prepared heatmap tile unavailable (${response.status})`,response.status);
    if(!response.headers.get('content-type')?.startsWith('application/vnd.iq.heatmap-v1'))throw Error('Invalid heatmap content type');
    // Content-Length may be compressed. Bound the decoded stream independently.
    const reader=response.body?.getReader();if(!reader)throw Error('Missing heatmap tile body');const chunks:Uint8Array[]=[];let size=0;
    const cancel=()=>void reader.cancel(requestSignal.reason).catch(()=>{});requestSignal.addEventListener('abort',cancel,{once:true});
    try{for(;;){requestSignal.throwIfAborted();const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>reference.bytes||size>HEATMAP_MAX_BYTES){await reader.cancel();throw Error('Heatmap body capacity');}chunks.push(part.value);}}
    finally{requestSignal.removeEventListener('abort',cancel);reader.releaseLock();}
    requestSignal.throwIfAborted();const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const value=await this.validate(reference,dataset,bytes.buffer);requestSignal.throwIfAborted();this.metrics.bytes+=size;
    void this.persistence?.write(reference.hash,bytes.buffer).catch(()=>{});return value;
   }finally{clearTimeout(timer);}
  },priority).then(value=>{interest.throwIfAborted();this.identity(reference,dataset,value.tile);return this.admit(value);});
 }
 diagnostics(){return{...this.metrics,residentBytes:this.bytes,entries:this.cache.size,scheduler:this.scheduler.diagnostics()};}
 close(){HeatmapTileCache.borrowers.delete(this);if(sharedDemand)mapBudget.replace(this.traceOwner,0);historyTrace.release(this.traceOwner);this.closed=true;this.abort.abort();this.cache.clear();this.bytes=0;this.persistence?.close();}
}
