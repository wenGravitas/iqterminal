export interface Demand {
  consumer:string; principal:string; generation:number; product:string;
  window:{from:number;to:number}; priority:'live'|'visible'|'prefetch'|'build';
  limits:{encodedBytes:number;decodedBytes:number;rows:number;deadlineMs:number};
}
export interface Lease { release():void; signal:AbortSignal }
export interface AdmissionDecision {
  allowed:boolean; reason:string; retryAfterMs?:number;
  costClass:'resident'|'immutable-read'|'cold-read'|'projection-build'|'formation-build';
}
export interface ProductSnapshot<T> {
  product:string; incarnation:string; revision:number; sourceCut:string;
  coverage:{requested:{from:number;to:number};available:{from:number;to:number}[];
    gaps:{from:number;to:number;reason:string}[];sourceCursor:string;sourceThroughMs:number;
    prefix:{ordinal:'known'|'unknown';cvd:'known'|'unknown';session:'complete'|'partial'|'unknown'};
    precision:'exact'|'estimated';state:'ready'|'partial'|'building'|'unavailable'};
  rows:readonly T[]; next?:{segment:string;offset:number};
}

export function retryDelay(attempt:number,random=Math.random){
 const ceiling=Math.min(30000,1000*2**Math.min(5,Math.max(0,attempt)));
 return Math.round(ceiling*(.5+.5*random()));
}
export class CapacityError extends Error {
 readonly code='history_capacity';
 readonly retryAfterMs=retryDelay(0);
 constructor(readonly reason:string){super('History capacity: '+reason);}
}
export function segmentKey(product:string,hash:string,revision:string|number){
 return JSON.stringify([product,hash,revision]);
}
type Priority=Demand['priority'];
type Ticket={d:Demand;key:string;family:string;queued:number;abort:AbortController;
 run:(signal:AbortSignal)=>Promise<unknown>;users:Set<(error:unknown,value?:unknown)=>void>};
export interface Budget {slots:number;queue:number;products:number;encoded:number;decoded:number;family:number;leases:number;serialGroup?:readonly string[]}
const rotation:Priority[]=['visible','visible','prefetch','visible','build','visible','prefetch'];
/** A cancelled operation retains its slot and byte reservation through transport drain. */
export class DemandOwner {
 private pending=new Map<string,Ticket>();
 private running=new Set<Ticket>();
 private cursor=0;
 private sequence=0;
 private turns=new Map<string,number>();
 readonly metrics={submitted:0,coalesced:0,cancelled:0,rejected:0,completed:0,failed:0,peakActive:0,queueMs:0,runMs:0};
 constructor(readonly budget:Budget,private clock=()=>performance.now(),private visibleLimit=(principal:string)=>budget.family){}
 private all(){return [...new Set([...this.pending.values(),...this.running])];}
 acquire<T>(d:Demand,segment:string,family:string,signal:AbortSignal,run:(s:AbortSignal)=>Promise<T>,current=()=>d.generation){
  const key=JSON.stringify([d.principal,d.product,segment]);
  let found=this.pending.get(key);
  const all=this.all(), b=this.budget, reserve=d.priority==='live'?0:1;
  const reject=(reason:string):never=>{this.metrics.rejected++;throw new CapacityError(reason);};
  if(signal.aborted)throw new DOMException('Aborted','AbortError');
  if(all.reduce((n,t)=>n+t.users.size,0)>=b.leases-reserve)reject('leases');
  if(!found){
   if(all.filter(t=>!this.running.has(t)).length>=b.queue-reserve)reject('queue');
   if(new Set([...all.map(t=>t.d.product),d.product]).size>b.products-reserve)reject('products');
   for(const [field,limit] of [['encodedBytes',b.encoded],['decodedBytes',b.decoded]] as const){
    const cost=d.limits[field];
    if(!Number.isSafeInteger(cost)||cost<0||cost+all.reduce((n,t)=>n+t.d.limits[field],0)>limit*(reserve ? .875 : 1))reject(field);
   }
   found={key,d:{...d},family,queued:this.clock(),abort:new AbortController(),run,users:new Set()};
   this.pending.set(key,found);this.metrics.submitted++;
  }else{
   this.metrics.coalesced++;
   const ranks=['live','visible','prefetch','build'];
   if(!this.running.has(found)&&ranks.indexOf(d.priority)<ranks.indexOf(found.d.priority))found.d.priority=d.priority;
  }
  const task=found, controller=new AbortController();
  const lease:Lease={signal:controller.signal,release:()=>controller.abort()};
  const result=new Promise<T>((resolve,reject)=>{
   const cancel=()=>{
    this.metrics.cancelled++;finish(new DOMException('Aborted','AbortError'));
    if(!task.users.size){
     if(this.pending.get(key)===task)this.pending.delete(key);
     task.abort.abort();this.pump();
    }
   };
   const release=()=>lease.release();
   const timer=setTimeout(release,d.limits.deadlineMs);
   const finish=(error:unknown,value?:unknown)=>{
    clearTimeout(timer);signal.removeEventListener('abort',release);lease.signal.removeEventListener('abort',cancel);
    task.users.delete(finish);
    if(current()!==d.generation)reject(new DOMException('Superseded','AbortError'));
    else if(error!==null)reject(error);
    else resolve(value as T);
   };
   task.users.add(finish);signal.addEventListener('abort',release,{once:true});lease.signal.addEventListener('abort',cancel,{once:true});
  });
  this.pump();
  return {lease,result};
 }
 private pump(){
  while(this.running.size<this.budget.slots){
   const active=[...this.running], history=active.filter(t=>t.d.priority!=='live');
   const ready=[...this.pending.values()].filter(t=>!this.running.has(t));
   const canRead=history.length<Math.max(1,this.budget.slots-1);
   const eligibleHistory=ready.filter(t=>{
    if(t.d.priority==='live'||!canRead||history.filter(h=>h.family===t.family).length>=this.budget.family)return false;
    // A group of paged readers can share one database slot. Live work
    // and unrelated history remain independent, including during drain.
    const group=this.budget.serialGroup;
    if(group?.includes(t.family)&&history.some(h=>group.includes(h.family)))return false;
    return t.d.priority!=='visible'||history.filter(h=>h.d.priority==='visible'&&h.d.principal===t.d.principal).length<this.visibleLimit(t.d.principal);
   });
   const live=ready.filter(t=>t.d.priority==='live');
   const preferHistory=eligibleHistory.length>0&&active.length>history.length&&active.length>=this.budget.slots-1;
   const candidates=live.length&&!preferHistory?live:eligibleHistory;
   if(!candidates.length)return;
   let priority:Priority='live';
   if(!candidates.some(t=>t.d.priority==='live')){
    do{priority=rotation[this.cursor];this.cursor=(this.cursor+1)%rotation.length;}while(!candidates.some(t=>t.d.priority===priority));
   }
   const principal=(t:Ticket)=>JSON.stringify([t.d.principal]);
   const product=(t:Ticket)=>JSON.stringify([t.d.principal,t.d.product]);
   const age=(key:string)=>this.turns.get(key)??0;
   const task=candidates.filter(t=>t.d.priority===priority).sort((a,b)=>age(principal(a))-age(principal(b))||age(product(a))-age(product(b))||a.queued-b.queued)[0];
   this.running.add(task);
   for(const key of [principal(task),product(task)]){
    this.turns.delete(key);this.turns.set(key,++this.sequence);
    if(this.turns.size>this.budget.leases*2)this.turns.delete(this.turns.keys().next().value!);
   }
   const start=this.clock();this.metrics.queueMs+=start-task.queued;
   this.metrics.peakActive=Math.max(this.metrics.peakActive,this.running.size);
   const finish=(error:unknown,value?:unknown)=>{
    if(this.pending.get(task.key)===task)this.pending.delete(task.key);
    this.running.delete(task);this.metrics.runMs+=this.clock()-start;
    if(error===null)this.metrics.completed++;else this.metrics.failed++;
    for(const done of task.users)done(error,value);
    this.pump();
   };
   void (async()=>{task.abort.signal.throwIfAborted();return task.run(task.abort.signal);})()
    .then(value=>finish(null,value),error=>finish(error??Error('History failed')));
  }
 }
 diagnostics(){
  const all=this.all(), waiting=all.filter(t=>!this.running.has(t));
  const counts=(tasks:Ticket[])=>Object.fromEntries(['live','visible','prefetch','build'].map(p=>[p,tasks.filter(t=>t.d.priority===p).length]));
  return {...this.metrics,active:this.running.size,queued:waiting.length,activeByClass:counts([...this.running]),queuedByClass:counts(waiting),
   oldestWaitMs:Math.max(0,...waiting.map(t=>this.clock()-t.queued)),products:new Set(all.map(t=>t.d.product)).size,
   encodedBytes:all.reduce((n,t)=>n+t.d.limits.encodedBytes,0),decodedBytes:all.reduce((n,t)=>n+t.d.limits.decodedBytes,0)};
 }
}
