/** Diagnostic protocol v1. Never put source tuples, URLs, SQL or error text here. */
export const TRACE_VERSION=1;
export const TRACE_STAGES=['request','gateway','proxy','sql-queue','sql','sql-decode','producer-queue','producer','discovery','object-read','decompression','decimal-normalization','reducer','checkpoint-restore','financial-validation','serialization','hash','file-write','fsync','manifest','prune','client-queue','transport','json-decode','worker-validation','worker-merge','main-model','draw-submission','tile-projection','tile-raster'] as const;
export type TraceStage=typeof TRACE_STAGES[number];
export type TraceResult='ok'|'cancelled'|'failed'|'unavailable';
export type TraceReason='aborted'|'capacity'|'validation'|'publication'|'disposed'|'superseded'|'not-observable';
export type CacheTier='resident'|'prepared'|'source'|'miss'|'unknown';
export interface TraceContext {runId:string;requestId:string;viewId?:string;consumerGeneration?:number;productId?:string;sourceEpoch?:string;protocol?:number;sourceRevision?:string}
export interface TraceCounts {requestedFromMs?:number;requestedToMs?:number;admittedFromMs?:number;admittedToMs?:number;sourceCut?:number;encodedBytes?:number;decodedBytes?:number;rows?:number;cells?:number;cacheTier?:CacheTier;queuePriority?:number;retry?:number}
export interface TraceRecord extends TraceContext,TraceCounts {version:1;domain:string;id:number;parentId?:number;stage:TraceStage;startMs:number;durationMs:number;exclusiveMs:number|null;timing:'elapsed'|'accumulated-synchronous';result:TraceResult;reason?:TraceReason}
export interface TraceSpan {readonly id:number;readonly context:TraceContext;readonly stage:TraceStage;readonly start:number;readonly parent?:TraceSpan;ended:boolean;children:[number,number][];overflow:boolean;counts:TraceCounts;accumulatedMs?:number;serialChildMs:number;activeChildren:number}
export type BudgetKind='encoded-cache'|'decoded-rows'|'transfer-buffers'|'model-arrays'|'geometry-estimate'|'raster-estimate'|'untracked-native';
const BUDGET_KINDS:BudgetKind[]=['encoded-cache','decoded-rows','transfer-buffers','model-arrays','geometry-estimate','raster-estimate','untracked-native'];
const token=(v:unknown)=>typeof v==='string'&&/^[a-zA-Z0-9_:.-]{1,128}$/.test(v);
const count=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
/** Fixed limits bound diagnostic state independently of the size of the data path. */
export class HistoryTrace {
 enabled=false;private runId='';private sequence=0;private sample=0;private sampleEvery=1;
 private events:Array<{event:'exchange'|'received'|'durable'|'source';epochMs:number;uncertaintyMs:number|null;clockDomain:string;runId:string;requestId:string}>=[];
 private ring:TraceRecord[]=[];private totals=new Map<TraceStage,{count:number;failed:number;cancelled:number;inclusiveMs:number;exclusiveMs:number;unknownExclusive:number;maxMs:number;buckets:number[]}>();
 private budgetPeaks=new Map<BudgetKind,number>();
 private budgets=new Map<string,{kind:BudgetKind;bytes:number|null;peakBytes:number|null}>();
 dropped=0;evicted=0;private epoch=0;
 constructor(readonly domain:string,private clock=()=>performance.now(),readonly capacity=512){if(!token(domain)||!Number.isInteger(capacity)||capacity<1||capacity>2048)throw Error('Invalid diagnostic bounds');}
 configure(runId:string|null,sampleEvery=1){this.enabled=false;this.epoch++;this.ring=[];this.events=[];this.totals.clear();this.budgets.clear();this.budgetPeaks.clear();this.sample=0;this.dropped=0;this.evicted=0;if(runId!==null&&token(runId)&&Number.isInteger(sampleEvery)&&sampleEvery>=1&&sampleEvery<=10000){this.runId=runId;this.sampleEvery=sampleEvery;this.enabled=true;}}
 context(requestId:string):TraceContext|undefined {if(!this.enabled)return;return {runId:this.runId,requestId};}
 begin(stage:TraceStage,context?:TraceContext,parent?:TraceSpan):TraceSpan|undefined {
  if(!this.enabled)return;
  try{
   if(!TRACE_STAGES.includes(stage))throw Error();
   if(parent?.ended)parent=undefined;
   if(!parent&&++this.sample%this.sampleEvery!==0)return;
   const input=parent?.context??context;if(!input)return;if(!token(input.requestId)||input.runId!==this.runId)throw Error();
   // Explicit allowlist: runtime callers cannot smuggle arbitrary payload fields.
   const safe:TraceContext={runId:this.runId,requestId:input.requestId};
   for(const key of ['viewId','productId','sourceEpoch','sourceRevision'] as const)if(input[key]!==undefined){if(!token(input[key]))throw Error();safe[key]=input[key];}
   for(const key of ['consumerGeneration','protocol'] as const)if(input[key]!==undefined){if(!Number.isSafeInteger(input[key])||input[key]!<0)throw Error();safe[key]=input[key];}
   const span:TraceSpan={id:++this.sequence,context:safe,stage,start:this.clock(),parent,ended:false,children:[],overflow:false,counts:{},serialChildMs:0,activeChildren:0};
   if(parent)parent.activeChildren++;this.epochs.set(span,this.epoch);return span;
  }catch{this.dropped++;}
 }
 private epochs=new WeakMap<TraceSpan,number>();
 end(span:TraceSpan|undefined,result:TraceResult='ok',counts?:TraceCounts,reason?:TraceReason){
  if(!span||span.ended||!this.enabled||this.epochs.get(span)!==this.epoch)return;
  try{
   span.ended=true;const end=this.clock(),durationMs=span.accumulatedMs??Math.max(0,end-span.start);
   if(!['ok','cancelled','failed','unavailable'].includes(result)||reason!==undefined&&!['aborted','capacity','validation','publication','disposed','superseded','not-observable'].includes(reason))throw Error();
   const safe:TraceCounts={};const input=counts??span.counts;
   for(const key of ['requestedFromMs','requestedToMs','admittedFromMs','admittedToMs','sourceCut','encodedBytes','decodedBytes','rows','cells','queuePriority','retry'] as const)if(input[key]!==undefined){if(!count(input[key]))throw Error();safe[key]=input[key];}
   if(input.cacheTier!==undefined){if(!['resident','prepared','source','miss','unknown'].includes(input.cacheTier))throw Error();safe.cacheTier=input.cacheTier;}
   let childMs=0,last=span.start;for(const [a,b]of span.children.sort((a,b)=>a[0]-b[0])){const start=Math.max(last,a,span.start),stop=Math.min(end,b);if(stop>start){childMs+=stop-start;last=stop;}}
   const exclusiveMs=span.overflow||span.activeChildren>0?null:Math.max(0,durationMs-childMs-span.serialChildMs);
   if(span.parent)span.parent.activeChildren--;
   if(span.parent&&!span.parent.ended){if(span.accumulatedMs!==undefined)span.parent.serialChildMs+=durationMs;else if(span.parent.children.length<64)span.parent.children.push([span.start,end]);else span.parent.overflow=true;}
   const record:TraceRecord={version:1,domain:this.domain,...span.context,...safe,id:span.id,...(span.parent?{parentId:span.parent.id}:{}),stage:span.stage,timing:span.accumulatedMs!==undefined?'accumulated-synchronous':'elapsed',startMs:span.start,durationMs,exclusiveMs,result,...(reason?{reason}:{})};
   if(this.ring.length===this.capacity){this.ring.shift();this.evicted++;}this.ring.push(record);
   let t=this.totals.get(span.stage);if(!t){t={count:0,failed:0,cancelled:0,inclusiveMs:0,exclusiveMs:0,unknownExclusive:0,maxMs:0,buckets:Array(8).fill(0)};this.totals.set(span.stage,t);}t.count++;t.failed+=Number(result==='failed');t.cancelled+=Number(result==='cancelled');t.inclusiveMs+=durationMs;t.exclusiveMs+=exclusiveMs??0;t.unknownExclusive+=Number(exclusiveMs===null);t.maxMs=Math.max(t.maxMs,durationMs);t.buckets[[1,4,16,64,256,1024,4096].findIndex(x=>durationMs<=x)<0?7:[1,4,16,64,256,1024,4096].findIndex(x=>durationMs<=x)]++;
  }catch{this.dropped++;}
 }
 budget(owner:string,kind:BudgetKind,bytes:number|null){if(!this.enabled)return;try{if(!token(owner)||!BUDGET_KINDS.includes(kind)||bytes!==null&&!count(bytes)||kind==='untracked-native'&&bytes!==null)throw Error();const key=owner+':'+kind,old=this.budgets.get(key);if(!old&&this.budgets.size>=128){this.dropped++;return;}this.budgets.set(key,{kind,bytes,peakBytes:bytes===null?null:Math.max(old?.peakBytes??0,bytes)});const total=[...this.budgets.values()].filter(b=>b.kind===kind).reduce((n,b)=>n+(b.bytes??0),0);this.budgetPeaks.set(kind,Math.max(this.budgetPeaks.get(kind)??0,total));}catch{this.dropped++;}}
 timestamp(event:'exchange'|'received'|'durable'|'source',epochMs:number,uncertaintyMs:number|null,context?:TraceContext){if(!this.enabled||!context)return;try{if(!['exchange','received','durable','source'].includes(event)||!count(epochMs)||uncertaintyMs!==null&&!count(uncertaintyMs)||!context||context.runId!==this.runId||!token(context.requestId))throw Error();if(this.events.length===64)this.events.shift();this.events.push({event,epochMs,uncertaintyMs,clockDomain:event==='exchange'||event==='source'?'source-wall-clock':this.domain+'-wall-clock',runId:this.runId,requestId:context.requestId});}catch{this.dropped++;}}
 release(owner:string){if(!this.enabled)return;for(const kind of BUDGET_KINDS)this.budgets.delete(owner+':'+kind);}
 snapshot(){return {version:TRACE_VERSION,enabled:this.enabled,domain:this.domain,runId:this.enabled?this.runId:null,clock:'process-monotonic',capacity:this.capacity,sampleEvery:this.sampleEvery,dropped:this.dropped,evicted:this.evicted,records:this.ring.map(r=>({...r})),sourceTimestamps:this.events.map(e=>({...e})),histograms:[...this.totals].map(([stage,t])=>({stage,...t,buckets:[...t.buckets]})),budget:{totals:BUDGET_KINDS.map(kind=>{const entries=[...this.budgets.values()].filter(b=>b.kind===kind);return {kind,currentKnownBytes:kind==='untracked-native'?null:entries.reduce((n,b)=>n+(b.bytes??0),0),unknownEntries:entries.filter(b=>b.bytes===null).length,peakKnownBytes:kind==='untracked-native'?null:this.budgetPeaks.get(kind)??0};}),entries:[...this.budgets].map(([owner,b])=>({owner,...b})),untrackedNativeBytes:null},unavailable:TRACE_STAGES.filter(s=>!this.totals.has(s))};}
}
