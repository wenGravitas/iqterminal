import {nativeArchiveRequest,nativeArchiveCandles,readNativeArchive,NATIVE_ARCHIVE_LIMITS,type NativeArchivePayload} from './native-kline-archive';
import {pastCandleViewport} from './candle-viewport';
import type {NativeCandlePresentationCache} from './native-candle-presentation-cache';
import {duration,instrumentKey,instrumentOf,marketOf,validCandle,type Candle,type Series} from './protocol';
import {historyScheduler,type HistoryScheduler} from './history-scheduler';
import {NATIVE_CHART_BAR_BUDGET,NATIVE_VISIBLE_BAR_BUDGET,type NativeCandleVersion} from './native-candle-state';
import {historyViewId,tracedHistoryJson} from './history-trace';
export type {NativeCandleVersion} from './native-candle-state';
export interface NativeCandleViewProgress {
 from:number;to:number;requestedSlots:number;loadedSlots:number;
 state:'loading'|'ready'|'partial'|'failed'|'capacity-limited';
 capacityLimited:boolean;retryable:boolean;error?:string;
 cachedSlots?:number;
 archive?:{state:'observed'|'unavailable';loadedSlots:number};
 unloaded:Array<{from:number;to:number;reason:'not-returned'|'capacity'}>;unloadedTruncated:boolean;
}
interface View {anchorUntil?:number;pageStart?:number;archiveWork?:Promise<void>;archive?:{state:'observed'|'unavailable';loadedSlots:number};leases:Array<()=>void>;trace:string;cached?:NativeCandleViewProgress;from:number;to:number;loadFrom:number;key:string;known:Set<number>;received:Set<number>;presented:Set<number>;abort:AbortController;busy:boolean;error?:string;attempted:boolean}
interface Page {candles:Candle[];version:NativeCandleVersion;at:number}
/** Exact native OHLC only, via the existing collector API. An optional bounded
 * presentation cache is independently revalidated; chart retention stays5000.
 * Requests share the normal history scheduler and consumer-specific cancellation. */
export class NativeCandleHistory {
 private views=new Map<string,View>();private dead=false;private online=true;
 readonly metrics={requests:0,receivedBars:0,presentedBars:0,applyMs:0};
 constructor(private series:Series,private options:{request:typeof fetch;version:()=>NativeCandleVersion;now:()=>number;
  apply:(id:string,bars:Candle[],version:NativeCandleVersion,at:number)=>number[];changed:()=>void;scheduler?:HistoryScheduler;presentation?:NativeCandlePresentationCache;nativeBars?:()=>readonly Candle[];archiveEnabled?:boolean;archiveRead?:typeof readNativeArchive}){}
 viewport(id:string,rawFrom:number,rawTo:number,knownTimes:number[],edgePan=false,liveEdge=false){
  if(this.dead||!Number.isFinite(rawFrom)||!Number.isFinite(rawTo)||rawFrom<0||rawFrom>=rawTo||rawTo>8.64e15
   ||!Array.isArray(knownTimes)||knownTimes.length>NATIVE_CHART_BAR_BUDGET||!knownTimes.every(Number.isSafeInteger))return;
  const step=duration[this.series.interval],eligible=pastCandleViewport(rawFrom,rawTo,this.options.now(),step),to=eligible.to;
  const from=Math.min(eligible.from,to),loadFrom=Math.max(from,to-NATIVE_VISIBLE_BAR_BUDGET*step),key=`${from}:${to}`;
  const known=new Set(knownTimes.filter(t=>t>=loadFrom&&t<to&&t%step===0));
  const old=this.views.get(id);
  if(old?.key===key){
   old.known=new Set([...known].filter(t=>!old.presented.has(t)));old.cached=undefined;
   if(old.busy&&this.missing(old).length===0){
    // Another native delivery satisfied this consumer. Releasing its interest
    // leaves any peer of the shared HTTP request intact.
    old.abort.abort();this.views.set(id,{...old,archiveWork:undefined,cached:undefined,abort:new AbortController(),busy:false,error:undefined,attempted:true});this.options.changed();
   }else if(!old.busy){
    old.received.clear();
    if(!this.missing(old).length){old.error=undefined;old.attempted=true;old.cached=undefined;}
    else if(!old.attempted&&!old.error)void this.load(id,old);
   }
   return;
  }
  // Binance returns up to 1,000 slots starting at the requested time. Leave
  // room on the left for an ongoing drag, without changing the displayed
  // window, the coverage calculation or the number of pages admitted.
  const presented=new Set<number>();
  // Echoed presentation rows still need native confirmation after a drag.
  if((edgePan||liveEdge)&&old)for(const t of old.presented)if(known.delete(t))presented.add(t);
  let pageStart:number|undefined;
  const fits=edgePan&&!this.options.archiveEnabled&&old?.pageStart!==undefined&&
   old.from<to&&old.to>from&&from>=old.pageStart&&to<=old.pageStart+1000*step;
  const handoff=fits&&old.busy;
  // A second drag step can arrive just after the first transport drained.
  // Keep the collector cache key, never the OHLC or the old coverage proof.
  const reuse=fits&&!old.busy&&!old.error&&from<old.from&&to<=old.to&&
   known.size>0&&old.anchorUntil!==undefined&&performance.now()<old.anchorUntil;
  if(handoff||reuse)pageStart=old.pageStart;
  else if(edgePan&&!this.options.archiveEnabled&&known.size&&to-from<=744*step&&from>256*step)
   pageStart=from-256*step;
  if(!handoff)old?.abort.abort();
  for(const release of old?.leases??[])release();
  const view:View={pageStart,anchorUntil:handoff||reuse?old.anchorUntil:undefined,leases:[],trace:historyViewId(),from,to,loadFrom,key,known,received:new Set(),presented,abort:new AbortController(),busy:false,attempted:false};
  this.views.set(id,view);
  for(let end=to;end>loadFrom;){const start=Math.max(loadFrom,end-1000*step),release=this.options.presentation?.retain(this.presentationKey(start,end));if(release)view.leases.push(release);end=start;}
  const native=this.options.nativeBars?.()??[];
  if(this.online)for(let end=to;end>loadFrom;){const start=Math.max(loadFrom,end-1000*step),key=this.presentationKey(start,end),owned=native.filter(c=>c.closed===true&&c.t%step===0&&c.t>=start&&c.t<end);
   for(const bar of owned){view.known.add(bar.t);presented.delete(bar.t);}this.options.presentation?.seed(key,owned);
   const rows=this.options.presentation?.read(key)?.filter(c=>!view.known.has(c.t));
   if(rows?.length){const covered=this.options.apply(id,rows,{stream:0,request:0},this.options.now());for(const time of covered)if(time>=start&&time<end)view.presented.add(time);this.metrics.presentedBars+=covered.length;}end=start;}
  // Register the new scheduler consumer synchronously before releasing the
  // old one. Only the current view may commit the shared result.
  try{void this.load(id,view,liveEdge);}finally{if(handoff)old.abort.abort();}
 }
 private presentationKey(from:number,to:number){return JSON.stringify([instrumentKey(this.series),instrumentOf(this.series).native,this.series.interval,from,to]);}
 private missing(v:View){
  const step=duration[this.series.interval],ranges:Array<{from:number;to:number}>=[];
  for(let t=v.loadFrom;t<v.to;t+=step)if(!v.known.has(t)&&!v.received.has(t)){
   const last=ranges.at(-1);if(last?.to===t)last.to=t+step;else ranges.push({from:t,to:t+step});
  }
  return ranges;
 }
 progress(id:string):NativeCandleViewProgress|undefined{
  const v=this.views.get(id);if(!v)return;if(v.cached)return v.cached;
  const step=duration[this.series.interval],missing=this.missing(v),capacityLimited=v.loadFrom>v.from;
  const unloaded:NativeCandleViewProgress['unloaded']=[...(capacityLimited?[{from:v.from,to:v.loadFrom,reason:'capacity' as const}]:[]),...missing.map(r=>({...r,reason:'not-returned' as const}))];
  return v.cached={from:v.from,to:v.to,requestedSlots:(v.to-v.from)/step,loadedSlots:(v.to-v.loadFrom)/step-missing.reduce((n,r)=>n+(r.to-r.from)/step,0),
   state:v.error?'failed':v.busy?'loading':capacityLimited?'capacity-limited':missing.length?'partial':'ready',capacityLimited,retryable:!!v.error||!v.busy&&missing.length>0,
   ...(v.error?{error:v.error}:{}),...(v.archive?{archive:{...v.archive}}:{}),...(v.presented.size?{cachedSlots:v.presented.size}:{}),unloaded:unloaded.slice(0,64),unloadedTruncated:unloaded.length>64};
 }
 /** Only the authoritative native bootstrap/stream may acknowledge cache slots.
  * Viewport known-times can echo presentation and cannot do so on their own. */
 confirmClosed(bars:readonly Candle[]){
  const closed=bars.filter(bar=>bar.closed===true);let changed=false;
  for(const [id,v]of this.views){const relevant=closed.filter(bar=>bar.t%duration[this.series.interval]===0&&bar.t>=v.loadFrom&&bar.t<v.to);if(!relevant.length)continue;
   changed=true;v.cached=undefined;
   const step=duration[this.series.interval];for(let end=v.to;end>v.loadFrom;){const start=Math.max(v.loadFrom,end-1000*step);this.options.presentation?.seed(this.presentationKey(start,end),relevant.filter(bar=>bar.t>=start&&bar.t<end));end=start;}
   for(const bar of relevant){v.presented.delete(bar.t);v.received.add(bar.t);}
   if(!this.missing(v).length){v.error=undefined;if(v.busy){v.abort.abort();this.views.set(id,{...v,archiveWork:undefined,cached:undefined,abort:new AbortController(),busy:false,attempted:true});}}
  }
  if(changed)this.options.changed();
 }
 retry(id:string){const v=this.views.get(id);if(!v||v.busy)return false;v.error=undefined;v.attempted=false;v.pageStart=undefined;v.anchorUntil=undefined;void this.load(id,v);return true;}
 /** Archive observations use request zero: they never acknowledge current slots.
  * The incumbent native read still revalidates them and wins any correction. */
 private async presentArchive(id:string,v:View,from:number,to:number){
  if(!this.options.archiveEnabled||this.series.venue!=='binance'||['30m','1d'].includes(this.series.interval))return;
  const step=duration[this.series.interval],end=Math.min(to,Math.floor(this.options.now()/86400000)*86400000),slots=Math.min(1000,Math.floor(NATIVE_ARCHIVE_LIMITS.rangeMs/step));
  for(let hi=end;hi>from;){const lo=Math.max(from,hi-slots*step);let wanted=false;
   for(let t=lo;t<hi;t+=step)if(!v.known.has(t)&&!v.presented.has(t)&&!v.received.has(t)){wanted=true;break;}
   if(wanted){try{
    const payload:NativeArchivePayload=await (this.options.archiveRead??readNativeArchive)(nativeArchiveRequest(this.series,lo,hi),v.abort.signal,this.options.request,this.options.scheduler??historyScheduler);
    if(this.dead||this.views.get(id)!==v||v.abort.signal.aborted)return;
    const bars=nativeArchiveCandles(payload).filter(c=>!v.known.has(c.t)&&!v.received.has(c.t)&&!v.presented.has(c.t));
    const key=this.presentationKey(from,to),cached=this.options.presentation?.read(key)??[];
    // Retain provisional bytes independently of the request. Existing cache
    // slots win; archive observations cannot replace a newer native seed.
    this.options.presentation?.put(key,[...new Map([...bars,...cached].map(c=>[c.t,c])).values()].sort((a,b)=>a.t-b.t));
    const covered=this.options.apply(id,bars,{stream:0,request:0},this.options.now());for(const t of covered)if(t>=lo&&t<hi)v.presented.add(t);
    this.metrics.presentedBars+=covered.length;v.archive={state:'observed',loadedSlots:v.presented.size};v.cached=undefined;this.options.changed();
   }catch{if(v.abort.signal.aborted)return;v.archive={state:'unavailable',loadedSlots:v.presented.size};v.cached=undefined;this.options.changed();return;}}
   hi=lo;
  }
 }
 private async load(id:string,v:View,liveEdge=false){
  if(v.busy||!this.online||this.dead||this.views.get(id)!==v||v.abort.signal.aborted)return;
  v.busy=true;v.error=undefined;v.cached=undefined;this.options.changed();
  try{
   // At the interval boundary the local clock can precede the final stream
   // update. Wait only for that one missing slot. It remains unconfirmed and
   // an older gap, disconnected view or explicit retry never waits.
   if(liveEdge&&!this.options.archiveEnabled&&v.from===v.loadFrom){
    const step=duration[this.series.interval],age=this.options.now()-v.to;
    if(age>=0&&age<350&&v.known.size>0&&v.known.size===(v.to-v.from)/step-1&&!v.known.has(v.to-step)){
     const signal=v.abort.signal;
     if(signal.aborted)return;
     await new Promise<void>(resolve=>{
      const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};
      const timer=setTimeout(done,350-age);
      signal.addEventListener('abort',done,{once:true});
     });
     if(signal.aborted||this.views.get(id)!==v)return;
    }
   }
   // Snapshot the missing plan once. A sparse/absent source is reported partial,
   // never polled in an infinite attempt to manufacture an empty covered range.
   const step=duration[this.series.interval];
   for(let to=v.to;to>v.loadFrom;){
    const from=Math.max(v.loadFrom,to-1000*step);
    let missing=false;for(let t=from;t<to;t+=step)if(!v.known.has(t)&&!v.received.has(t)){missing=true;break;}
    if(!missing){to=from;continue;}
    if(this.dead||this.views.get(id)!==v||v.abort.signal.aborted)return;
    const pageStart=v.pageStart??from;
    const params=new URLSearchParams({interval:this.series.interval,from:String(pageStart)});
    if(marketOf(this.series)==='spot')params.set('market','spot');
    const url='/market-data/v1/native-candles?'+params;
    const eligibleAt=performance.now();
    const pendingPage=(this.options.scheduler??historyScheduler).read(url,'candles',v.abort.signal,async signal=>{
     const version=this.options.version(),at=this.options.now();this.metrics.requests++;
     const data=await tracedHistoryJson(this.options.request,url,AbortSignal.any([signal,AbortSignal.timeout(60000)]),v.trace,eligibleAt,{maxDecodedBytes:2*1024*1024});
     if(data.source!=='binance-native-kline'||data.instrument!==undefined&&data.instrument!==`${instrumentKey(this.series)}:${instrumentOf(this.series).native}`||data.market!==undefined&&data.market!==marketOf(this.series)||!Array.isArray(data.candles)||data.candles.length>1000||!data.candles.every(validCandle))throw Error('Invalid native candle history identity');
     let prior=-1;for(const c of data.candles as Candle[]){if(c.t<pageStart||c.t%step||c.t<=prior)throw Error('Invalid native candle history time ordering');prior=c.t;}
     return {candles:data.candles,version,at} as Page;
    });
    // Native work owns scheduler admission first. One sequential archive lane
    // per view may provide provisional observations without blocking native IO.
    if(this.options.archiveEnabled&&!v.archiveWork)v.archiveWork=(async()=>{
     for(let end=v.to;end>v.loadFrom&&!v.abort.signal.aborted;){const start=Math.max(v.loadFrom,end-1000*step);await this.presentArchive(id,v,start,end);end=start;}
    })();
    const page=await pendingPage;
    if(this.dead||this.views.get(id)!==v||v.abort.signal.aborted)return;
    if(v.pageStart!==undefined){
     // Only anchor a dense, closed prefix. Never extend the deadline on
     // subsequent reads, or reuse a sparse response for further left pans.
     const count=(to-pageStart)/step;
     const dense=page.candles.length>=count&&page.candles[count-1].t===to-step&&page.candles.every((bar,i)=>i>=count||bar.closed);
     v.anchorUntil=dense?(v.anchorUntil??performance.now()+1000):undefined;
    }
    const closed=page.candles.filter(c=>c.t>=from&&c.t<to&&c.closed),key=this.presentationKey(from,to);
    // A sparse native reply revises only observed slots. Preserve other archive
    // presentation bytes without acknowledging them or extending their idle TTL.
    if(this.options.archiveEnabled)this.options.presentation?.seed(key,closed);
    else this.options.presentation?.put(key,closed);
    const bars=page.candles.filter(c=>c.t>=from&&c.t<to&&c.closed&&!v.known.has(c.t)&&!v.received.has(c.t));
    const applyAt=performance.now(),covered=this.options.apply(id,bars,page.version,page.at);this.metrics.receivedBars+=covered.length;this.metrics.applyMs+=performance.now()-applyAt;
    for(const t of covered)if(t>=v.loadFrom&&t<v.to){v.received.add(t);v.presented.delete(t);}
    v.cached=undefined;this.options.changed();to=from;
   }
   v.attempted=true;
  }catch(error){if(!v.abort.signal.aborted&&this.views.get(id)===v){v.error=error instanceof Error?error.message:'Native candle history failed';v.cached=undefined;}}
  finally{v.busy=false;v.cached=undefined;if(!this.dead&&this.views.get(id)===v&&!v.abort.signal.aborted)this.options.changed();}
 }
 setOnline(online:boolean){
  if(this.online===online)return;this.online=online;
  for(const [id,v]of this.views){v.abort.abort();const next={...v,anchorUntil:undefined,archiveWork:undefined,cached:undefined,known:new Set(v.known),received:new Set(v.received),presented:new Set(v.presented),abort:new AbortController(),busy:false,error:undefined};this.views.set(id,next);if(online)void this.load(id,next);}
  this.options.changed();
 }
 release(id:string){const view=this.views.get(id);view?.abort.abort();for(const release of view?.leases??[])release();this.views.delete(id);}
 dispose(){this.dead=true;for(const id of this.views.keys())this.release(id);}
 diagnostics(){return {...this.metrics,retainedOHLC:0,views:this.views.size,busy:[...this.views.values()].filter(v=>v.busy).length,retainedTimes:[...this.views.values()].reduce((n,v)=>n+new Set([...v.known,...v.received]).size,0)};}
}
