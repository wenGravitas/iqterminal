import {workerReadBudget,feedResidency} from '../chart/resident-budget';
import {CapacityError as ReadCapacityError} from '../history/demand-owner';
import {browserOwner,mapBudget,sharedDemand,productFor,productId,windowFor,readLimits} from '../history/budget';
import {historyTrace,newTraceContext} from '../history/trace';
import type {TraceContext,TraceSpan} from '../history/trace-contract';
export type HistoryLayer = 'liquidation-chart' | 'open-interest' | 'cvd-history' | 'positioning' | 'candles' | 'footprint' | 'heatmap' | 'cvd' | 'liquidations' | 'comparison' | 'order-walls' | 'trade-size' | 'session-vwap';
type Consumer<T> = {resolve:(value:T)=>void;reject:(reason:unknown)=>void;signal:AbortSignal;cancel:()=>void;trace?:TraceSpan};
type Work<T> = {key:string;layer:HistoryLayer;priority:number;queued:number;abort:AbortController;run:(signal:AbortSignal)=>Promise<T>;consumers:Set<Consumer<T>>;started?:number;trace?:TraceSpan;context?:TraceContext};
/** Shared admission for history reads. Equal-priority layers alternate; cancelling
 * a panel releases only that panel's reference to a coalesced request. */
class IncumbentScheduler {
 private work=new Map<string,Work<any>>();private active=0;private last?:HistoryLayer;
 readonly metrics={submitted:0,coalesced:0,cancelled:0,completed:0,failed:0,peakActive:0,queueMs:0,runMs:0};
 constructor(readonly concurrency=2,private clock=()=>performance.now()){if(concurrency<1||concurrency>4)throw Error('History concurrency must be bounded');}
 read<T>(key:string,layer:HistoryLayer,signal:AbortSignal,run:(signal:AbortSignal)=>Promise<T>,priority=0,context?:TraceContext):Promise<T>{
  if(signal.aborted)return Promise.reject(new DOMException('Aborted','AbortError'));
  context??=newTraceContext();
  let w=this.work.get(key) as Work<T>|undefined;
  if(!w){w={key,layer,priority,queued:this.clock(),abort:new AbortController(),run,consumers:new Set(),context,trace:historyTrace.begin('client-queue',context)};this.work.set(key,w);this.metrics.submitted++;}
  else{w.priority=Math.min(w.priority,priority);this.metrics.coalesced++;}
  const work=w;
  const promise=new Promise<T>((resolve,reject)=>{const consumer:Consumer<T>={resolve,reject,signal,trace:historyTrace.begin('request',context),cancel:()=>{work.consumers.delete(consumer);signal.removeEventListener('abort',consumer.cancel);this.metrics.cancelled++;historyTrace.end(consumer.trace,'cancelled',undefined,'aborted');reject(new DOMException('Aborted','AbortError'));if(!work.consumers.size){historyTrace.end(work.trace,'cancelled',undefined,'aborted');work.abort.abort();if(this.work.get(key)===work)this.work.delete(key);}this.pump();}};work.consumers.add(consumer);signal.addEventListener('abort',consumer.cancel,{once:true});});
  this.pump();return promise;
 }
 private pump(){while(this.active<this.concurrency){const candidates=[...this.work.values()].filter(w=>w.started===undefined&&w.consumers.size).sort((a,b)=>a.priority-b.priority||Number(a.layer===this.last)-Number(b.layer===this.last)||a.queued-b.queued);const w=candidates[0];if(!w)return;w.started=this.clock();historyTrace.end(w.trace,'ok',{queuePriority:Math.max(0,w.priority)});this.last=w.layer;this.active++;this.metrics.peakActive=Math.max(this.metrics.peakActive,this.active);this.metrics.queueMs+=w.started-w.queued;
  void Promise.resolve().then(()=>w.run(w.abort.signal)).then(value=>{this.metrics.completed++;if(this.work.get(w.key)===w)this.work.delete(w.key);for(const c of w.consumers){historyTrace.end(c.trace);c.resolve(value);}},error=>{this.metrics.failed++;if(this.work.get(w.key)===w)this.work.delete(w.key);for(const c of w.consumers){historyTrace.end(c.trace,w.abort.signal.aborted?'cancelled':'failed',undefined,w.abort.signal.aborted?'aborted':undefined);c.reject(error);}}).finally(()=>{for(const c of w.consumers)c.signal.removeEventListener('abort',c.cancel);this.metrics.runMs+=this.clock()-w.started!;if(this.work.get(w.key)===w)this.work.delete(w.key);this.active--;this.pump();});
 }}
 diagnostics(){return {...this.metrics,active:this.active,queued:[...this.work.values()].filter(w=>w.started===undefined).length};}
}


export class HistoryScheduler extends IncumbentScheduler {
 constructor(concurrency=2,clock=()=>performance.now(),private coordinated=false,private scope=''){
  super(concurrency,clock);
 }
 override read<T>(key:string,layer:HistoryLayer,signal:AbortSignal,run:(s:AbortSignal)=>Promise<T>,priority=0,context?:TraceContext,product?:string):Promise<T>{
  if(!this.coordinated)return super.read(key,layer,signal,run,priority,context);
  context??=newTraceContext();
  const queue=historyTrace.begin('client-queue',context),request=historyTrace.begin('request',context);
  let started=false;
  try{
   const {result}=browserOwner.acquire({
    product:productId(this.scope,product??productFor(layer,key)),principal:'local',consumer:context?.requestId??layer,generation:context?.consumerGeneration??0,
    window:windowFor(key),limits:readLimits,priority:priority<0?'live':priority===0?'visible':priority===1?'prefetch':'build'
   },JSON.stringify([key,context?.sourceEpoch,context?.sourceRevision]),layer,signal,async s=>{
    started=true;historyTrace.end(queue,'ok',{queuePriority:Math.max(0,priority)});
    if(import.meta.env.VITE_INCREMENTAL_CHARTS!=='1')return run(s);
    // Acquire once per admitted transport, after coalescing. A cancelling
    // consumer cannot release the reservation before the transport drains.
    const wire=workerReadBudget.reserve(readLimits.encodedBytes,'encoded',layer);
    const decoded=wire&&workerReadBudget.reserve(readLimits.decodedBytes,'decoded',layer);
    if(!wire||!decoded){wire?.release();throw new ReadCapacityError('resident read');}
    try{return await run(s);}finally{decoded.release();wire.release();}
   });
   return result.finally(()=>{if(!started)historyTrace.end(queue);})
    .then(value=>{historyTrace.end(request);return value;},error=>{historyTrace.end(request,signal.aborted?'cancelled':'failed');throw error;});
  }catch(error){historyTrace.end(queue,'failed');historyTrace.end(request,'failed');return Promise.reject(error);}
 }
 override diagnostics(){return this.coordinated?{...browserOwner.diagnostics(),...mapBudget.diagnostics(),residency:feedResidency()}:super.diagnostics();}
}
export const historyScheduler=new HistoryScheduler(2,undefined,sharedDemand);
