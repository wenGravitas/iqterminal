import {SegmentBatches,sharedDemand} from '../history/budget';
import {retryDelay} from '../history/demand-owner';
type PreparedMember={key:string;m:any;block:number};
import {decodeHistory} from './history-wire';
import {historyScheduler,type HistoryScheduler} from './history-scheduler';
import {HistoryTileCache,tileKey,type TileCache} from './history-tile-cache';
export interface HistoryBounds {from:number;to:number;low:number;high:number;rowPrice:number;timeMs:number;mode:string;market?:import('./protocol').Market;}
export const preparedDepthFeed=(market:import('./protocol').Market='perpetual')=>market==='spot'?'binance:spot:BTCUSDT:spot-diff-depth':'binance:perpetual:BTCUSDT:usd-m-standard-diff-depth-rpi-excluded';
/** The legacy v1 Perp response source remains stable; Spot has its own feed identity. */
export const depthSource=(market:import('./protocol').Market='perpetual')=>market==='spot'?'binance:spot:BTCUSDT:spot-diff-depth':'usd-m-standard-diff-depth-rpi-excluded';
const owners=new WeakMap<HistoryScheduler,SegmentBatches<PreparedMember>>();
export class PreparedHistory {
 private get segments(){
  let owner=owners.get(this.scheduler);
  if(!owner){owner=new SegmentBatches<PreparedMember>();owners.set(this.scheduler,owner);}
  return owner;
 }
 readonly metrics={cacheReadMs:0,cacheWriteMs:0,cacheHits:0,tileReads:0,manifestReads:0,retries:0,headerMs:0,transferMs:0,decodeMs:0,mergeMs:0,bytes:0};
 constructor(private request:typeof fetch=(...a)=>fetch(...a),private cache:TileCache=new HistoryTileCache(),private scheduler:HistoryScheduler=historyScheduler){}
 private async cached(keys:string[]){const begin=performance.now();try{return await this.cache.getMany(keys);}finally{this.metrics.cacheReadMs+=performance.now()-begin;}}
 private async saveTiles(entries:{key:string;value:any}[]){const begin=performance.now();try{return await this.cache.putMany(entries);}finally{this.metrics.cacheWriteMs+=performance.now()-begin;}}
 private async json(url:string,signal:AbortSignal){return this.scheduler.read(url,'heatmap',signal,async shared=>{for(let attempt=0;;attempt++){const requestStart=performance.now(),response=await this.request(url,{signal:AbortSignal.any([shared,AbortSignal.timeout(30000)]),headers:{Accept:'application/vnd.iqterminal.history, application/json'}});this.metrics.headerMs+=performance.now()-requestStart;const begin=performance.now(),binary=response.headers.get('content-type')?.includes('application/vnd.iqterminal.history'),payload=binary?await response.arrayBuffer():await response.text();this.metrics.transferMs+=performance.now()-begin;this.metrics.bytes+=typeof payload==='string'?payload.length:payload.byteLength;const decodeStart=performance.now(),data=binary?decodeHistory(payload as ArrayBuffer):JSON.parse(payload as string);this.metrics.decodeMs+=performance.now()-decodeStart;if(response.ok)return data;if(response.status===409)throw Error('Historical revision changed');if(response.status===503&&attempt<5){this.metrics.retries++;await delay(shared,sharedDemand?retryDelay(attempt):Math.min(4000,500*2**attempt));continue;}throw Error(data.error??`History HTTP ${response.status}`);}},sharedDemand&&url.includes("/history/current?")?-1:0);}
 private async manifest(bounds:HistoryBounds,signal:AbortSignal,includeTiles=false){const requests:Promise<any>[]=[];const span=Math.floor(14400000/bounds.timeMs)*bounds.timeMs;
 for(let from=bounds.from;from<bounds.to;from+=span){const p=historyParams({...bounds,from,to:Math.min(bounds.to,from+span)});if(includeTiles)p.set('include','tiles');requests.push(this.json('/market-data/v2/history/manifest?'+p,signal));}
 const parts=await Promise.all(requests);return {...parts[0],current:parts.find(p=>p.current)?.current,from:bounds.from,to:bounds.to,head:parts.reduce((a,p)=>p.head.cursor>a.cursor?p.head:a,parts[0].head),buckets:parts.flatMap(p=>p.buckets),tiles:parts.flatMap(p=>p.tiles??[])};
 }
 async current(bounds:HistoryBounds,signal:AbortSignal){const params=historyParams({...bounds,to:bounds.from+bounds.timeMs});const current=await this.json('/market-data/v2/history/current?'+params,signal);if(current.state==='unavailable')throw Error(current.reason??'Current materialization unavailable');if(!current.bucket)return {ready:false};const bucket=current.bucket;if(bucket.rowPrice!==bounds.rowPrice||bucket.timeMs!==bounds.timeMs||!Number.isSafeInteger(bucket.from)||bucket.from%bounds.timeMs||bucket.cells.length>512)throw Error('Invalid forming history');return {ready:current.state==='ready',data:this.project([{...bucket,cursor:current.head.cursor,forming:true}],{head:current.head,buckets:[{...bucket,state:'forming'}]},bounds)};}
 async load(bounds:HistoryBounds,signal:AbortSignal,publish:(data:any,validated:boolean,complete:boolean)=>void){
  const market=bounds.market??'perpetual',namespace=market==='spot'?'spot:':'';
  const manifestKey=`manifest:${namespace}1:${bounds.from}:${bounds.to}:${bounds.rowPrice}:${bounds.timeMs}`;
  const geometryKey=`manifest-range:${namespace}1:${bounds.rowPrice}:${bounds.timeMs}`,saved=await this.cached([manifestKey,geometryKey]);const previous=saved.get(geometryKey);const cached=saved.get(manifestKey)??(previous?{...previous,buckets:previous.buckets.filter((b:any)=>b.from<bounds.to&&b.to>bounds.from)}:undefined);let includeTiles=!cached;
  if(cached&&!signal.aborted){const preview=await this.assemble(cached,bounds,signal,false);if(preview.tiles.length)publish(this.project(preview.tiles,cached,bounds),false,false);}
  for(;;){if(signal.aborted)throw new DOMException('Aborted','AbortError');this.metrics.manifestReads++;
   const manifest=await this.manifest(bounds,signal,includeTiles);includeTiles=false;if(manifest.version!==1||manifest.feed!==preparedDepthFeed(market)||!Array.isArray(manifest.buckets)||manifest.buckets.length>4096)throw Error('Invalid prepared history manifest');
   const result=await this.assemble(manifest,bounds,signal,true,tiles=>{if(!signal.aborted)publish(this.project(tiles,manifest,bounds),true,false);});
   const forming=manifest.buckets.some((b:any)=>b.state==='forming');
   if(forming){const m=manifest.buckets.find((x:any)=>x.state==='forming');const currentParams=historyParams({...bounds,from:m.from,to:Math.min(bounds.to,m.from+bounds.timeMs)});const current=manifest.current??await this.json('/market-data/v2/history/current?'+currentParams,signal);if(current.state==='unavailable')throw Error(current.reason??'Current materialization unavailable');if(current.bucket?.from===m.from)result.tiles.push({...current.bucket,cursor:current.head.cursor,forming:true});else result.pending=true;if(current.state==='building')result.pending=true;}
   const complete=!result.pending;
   if(!signal.aborted)publish(this.project(result.tiles,manifest,bounds),true,complete);
   if(complete){const {tiles:_tiles,current:_current,...metadata}=manifest;const union=[...metadata.buckets,...(previous?.buckets??[]).filter((b:any)=>!metadata.buckets.some((m:any)=>m.from===b.from))].slice(0,512);await this.saveTiles([{key:manifestKey,value:metadata},{key:geometryKey,value:{...metadata,buckets:union}}]);return;}
   await delay(signal,1000);
  }
 }
 private project(tiles:any[],manifest:any,bounds:HistoryBounds){const start=performance.now(),data=project(tiles,manifest,bounds);this.metrics.mergeMs+=performance.now()-start;return data;}
 private async assemble(manifest:any,bounds:HistoryBounds,signal:AbortSignal,fetchMissing:boolean,progress?:(tiles:any[])=>void){
  const first=Math.floor(bounds.low/bounds.rowPrice/64),last=Math.floor((Math.ceil(bounds.high/bounds.rowPrice)-1)/64);const wanted:{key:string;m:any;block:number}[]=[];
  for(const m of manifest.buckets)if(m.state==='ready'||m.state==='gap')for(let block=first;block<=last;block++)wanted.push({key:tileKey(m,block),m,block});
  const cached=await this.cached(wanted.map(x=>x.key));
  const market=bounds.market??'perpetual',expectedFeed=manifest.feed;
  const has=(x:typeof wanted[number])=>{const t=cached.get(x.key);if(!tileIdentityMatches(t,market,expectedFeed))return false;const from=Math.max(Math.floor(bounds.low/bounds.rowPrice),x.block*64),to=Math.min(Math.ceil(bounds.high/bounds.rowPrice),(x.block+1)*64);const required=mask(from-x.block*64,to-from);return (tileMask(t)&required)===required;};
  this.metrics.cacheHits+=wanted.filter(has).length;const inline=[];for(const t of manifest.tiles??[]){if(!tileIdentityMatches(t,market,expectedFeed))throw Error('Invalid prepared tile response');const key=tileKey(t,t.block),value=mergeTile(cached.get(key),t);cached.set(key,value);inline.push({key,value});}if(inline.length){this.metrics.tileReads+=inline.length;await this.saveTiles(inline);}const tiles=wanted.flatMap(x=>has(x)?[cached.get(x.key)]:[]);
  const missing=wanted.filter(x=>!has(x));if(fetchMissing){if(tiles.length&&(missing.length||manifest.buckets.some((b:any)=>b.state==='forming')&&!manifest.current))progress?.(tiles);
   const wantedKeys=new Set(missing.map(x=>x.key));
   const segment=(x:PreparedMember)=>JSON.stringify([market,expectedFeed,manifest.resolution.baseTimeMs,bounds.rowPrice,x.key]);
   const reservations=sharedDemand?this.segments:new SegmentBatches<PreparedMember>();
   const batches=reservations.reserve(missing,segment,64);
   await Promise.all(batches.map(async batch=>{
    try{
     if(signal.aborted)return;
     const keys=batch.map(x=>`${x.m.from}:${x.m.revision}:${x.block}`).join(',');const p=historyParams({timeMs:manifest.resolution.baseTimeMs,rowPrice:bounds.rowPrice,keys},bounds.market);const data=await this.json('/market-data/v2/history/tiles?'+p,signal);if(data.version!==1||!tileEnvelopeMatches(data,market,expectedFeed)||!Array.isArray(data.tiles)||data.tiles.length!==batch.length||data.tiles.some((t:any,i:number)=>!tileIdentityMatches(t,market,expectedFeed)||t.from!==batch[i]!.m.from||t.revision!==batch[i]!.m.revision||t.block!==batch[i]!.block||!Array.isArray(t.cells)||t.cells.length>64))throw Error('Invalid prepared tile response');this.metrics.tileReads+=data.tiles.length;
   // Completed immutable revisions remain useful if the originating panel pans.
   await this.saveTiles(data.tiles.map((value:any,i:number)=>({key:batch[i]!.key,value})));tiles.push(...data.tiles.filter((_:unknown,i:number)=>wantedKeys.has(batch[i].key)));
     if(!signal.aborted)progress?.([...tiles]);
    }finally{reservations.release(batch,segment);}
   }));}
  return {tiles,pending:manifest.buckets.some((b:any)=>b.state==='building')||fetchMissing&&tiles.length<wanted.length};
 }
 dispose(){this.cache.dispose?.();}
}
function project(tiles:any[],manifest:any,b:HistoryBounds){const cells=new Map<string,any>(),epochs=new Map<number,any>(),gaps:any[]=[];const forming=tiles.find(t=>t.forming);let confirmedTo=Math.min(b.to,forming?.to??manifest.head.at);
 for(const m of manifest.buckets){for(const span of m.spans??[])epochs.set(span.epoch,{epoch:span.epoch,from:span.from,to:span.to});if(m.state==='gap'||m.state==='unavailable')gaps.push({from:m.from,to:m.to,reason:m.reason??'No validated observations'});else if(m.state==='ready'){let at=m.from;for(const span of [...(m.spans??[])].sort((a:any,b:any)=>a.from-b.from)){if(span.from>at)gaps.push({from:at,to:span.from,reason:'Depth continuity unavailable'});at=Math.max(at,span.to);}if(at<m.to)gaps.push({from:at,to:m.to,reason:'Depth continuity unavailable'});}}
 for(const tile of tiles)for(const c of tile.cells){if(c.low<b.low||c.low>=b.high)continue;const time=Math.floor(c.time/b.timeMs)*b.timeMs,key=`${time}:${c.low}`,old=cells.get(key);if(!old){cells.set(key,{...c,time,epochs:[...c.epochs]});continue;}const merged={...old,epochs:[...new Set([...old.epochs,...c.epochs])]};for(const side of ['bid','ask']){const duration=old[side+'Duration']+c[side+'Duration'];for(const q of ['', 'Quote'])merged[side+q]=duration?((old[side+q]??0)*old[side+'Duration']+(c[side+q]??0)*c[side+'Duration'])/duration:null;merged[side+'Duration']=duration;merged[side+'Complete']=old[side+'Complete']&&c[side+'Complete'];for(const q of ['Peak','QuotePeak'])merged[side+q]=Math.max(old[side+q],c[side+q]);}cells.set(key,merged);}
 for(const c of cells.values())for(const side of ['bid','ask'])c[side+'Complete']&&=c[side+'Duration']===Math.max(0,Math.min(confirmedTo,c.time+b.timeMs)-Math.max(c.time,b.from))&&c.epochs.length===1;
 return {version:1,source:depthSource(b.market),resolution:{timeMs:b.timeMs,rowPrice:b.rowPrice,mode:b.mode},watermark:Math.max(manifest.head.cursor,forming?.cursor??0),revisions:Object.fromEntries(manifest.buckets.filter((x:any)=>x.revision).map((x:any)=>[Math.floor(x.from/b.timeMs)*b.timeMs,x.revision])),coverage:{from:b.from,to:b.to,confirmedTo,epochs:[...epochs.values()],gaps,priceSpans:manifest.buckets.flatMap((m:any)=>m.spans??[])},cells:[...cells.values()],availability:manifest.buckets.map((m:any)=>({from:m.from,to:m.to,state:m.state})),rawReplay:false};
}
function historyParams(values:Record<string,unknown>,market:HistoryBounds['market']=(values.market==='spot'?'spot':'perpetual')):URLSearchParams{const params=new URLSearchParams(Object.entries(values).filter(([key])=>key!=='market').map(([key,value])=>[key,String(value)]));if(market==='spot')params.set('market','spot');return params;}
function tileEnvelopeMatches(data:any,market:import('./protocol').Market,feed:string){
 return market==='spot'?data?.market==='spot'&&data?.feed===feed:(data?.market===undefined||data.market==='perpetual')&&(data?.feed===undefined||data.feed===feed);
}
function tileIdentityMatches(tile:any,market:import('./protocol').Market,feed:string){
 if(!tile||typeof tile!=='object'||Array.isArray(tile))return false;
 return market==='spot'?tile.feed===feed:(tile.feed===undefined||tile.feed===feed);
}
function delay(signal:AbortSignal,ms:number){return new Promise<void>((resolve,reject)=>{const timer=setTimeout(done,ms);function done(){signal.removeEventListener('abort',cancel);resolve();}function cancel(){clearTimeout(timer);signal.removeEventListener('abort',cancel);reject(new DOMException('Aborted','AbortError'));}if(signal.aborted)cancel();else signal.addEventListener('abort',cancel,{once:true});});}

function mask(start:number,count:number){return ((1n<<BigInt(count))-1n)<<BigInt(start);}
function tileMask(t:any){return t.coveredMask?BigInt(t.coveredMask):mask((t.firstRow??t.block*64)-t.block*64,t.rowCount??64);}
function mergeTile(old:any,next:any){if(!old)return {...next,coveredMask:tileMask(next).toString()};const cells=new Map(old.cells.map((c:any)=>[c.low,c]));for(const c of next.cells)cells.set(c.low,c);return {...next,cells:[...cells.values()].sort((a:any,b:any)=>a.low-b.low),coveredMask:(tileMask(old)|tileMask(next)).toString()};}
