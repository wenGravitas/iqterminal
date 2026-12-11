import {HistoryTrace,type TraceContext,type TraceSpan,type TraceStage} from './trace-contract';
export const historyTrace=new HistoryTrace(`${typeof document==='undefined'?'worker':'main'}-${crypto.randomUUID()}`);
// Early selection is accepted only in an explicit diagnostic/development build.
const selected=(globalThis as typeof globalThis&{__IQ_HISTORY_TRACE_SELECTION?:{runId:string;sampleEvery?:number}}).__IQ_HISTORY_TRACE_SELECTION;
if((import.meta.env.DEV||import.meta.env.VITE_DIAGNOSTICS==='1')&&selected)historyTrace.configure(selected.runId,selected.sampleEvery);
let sequence=0;
let current:TraceContext|undefined;let activeSpan:TraceSpan|undefined;
export const currentTraceSpan=()=>activeSpan;
export function withTraceSpan<T>(span:TraceSpan|undefined,work:()=>T):T{if(!historyTrace.enabled||!span)return work();const previous=activeSpan;activeSpan=span;try{return withTraceContext(span.context,work);}finally{activeSpan=previous;}}
export const currentTraceContext=()=>current;
export function withTraceContext<T>(context:TraceContext|undefined,work:()=>T):T{if(!historyTrace.enabled||!context)return work();const previous=current;current=context;try{return work();}finally{current=previous;}}
export function diagnosticEvent<T extends object>(value:T):T&{historyTrace?:TraceContext}{return historyTrace.enabled&&current?{...value,historyTrace:{...current}}:value;}
export function newTraceContext():TraceContext|undefined{return historyTrace.enabled?historyTrace.context(`client-${historyTrace.domain}-${++sequence}`):undefined;}
export function traceSync<T>(stage:TraceStage,work:()=>T,parent?:TraceSpan):T{if(!historyTrace.enabled)return work();parent??=activeSpan;const span=historyTrace.begin(stage,parent?.context??current??newTraceContext(),parent);try{const value=withTraceSpan(span,work);historyTrace.end(span);return value;}catch(error){historyTrace.end(span,'failed',undefined,'validation');throw error;}}
export function traceRequestHeaders(context:TraceContext|undefined){return context?{'X-IQ-View-Id':context.viewId??context.requestId}:undefined;}
export async function traceAsync<T>(stage:TraceStage,work:()=>Promise<T>,parent?:TraceSpan):Promise<T>{if(!historyTrace.enabled)return work();const span=historyTrace.begin(stage,parent?.context??current??newTraceContext(),parent);try{const value=await work();historyTrace.end(span);return value;}catch(error){historyTrace.end(span,error instanceof Error&&error.name==='AbortError'?'cancelled':'failed');throw error;}}

/** Opaque diagnostic identity, not a financial identity or security digest. */
export function traceProductId(value:string){let hash=2166136261;for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);return `product-${(hash>>>0).toString(16)}`;}
