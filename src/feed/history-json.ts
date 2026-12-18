import type {ResidentBudget} from '../chart/resident-budget';
let transferBudget:ResidentBudget|undefined;
// Only the dedicated chart feed worker opts in. Other JSON clients are independent.
export function setHistoryTransferBudget(budget?:ResidentBudget){transferBudget=budget;}
import {historyTrace,newTraceContext} from '../history/trace';
import type {TraceSpan} from '../history/trace-contract';
/** Bounded decoded-body transport shared by optional historical readers. */
export const HISTORY_JSON_MAX_BYTES=4*1024**2;
export class HistoryResponseFailure extends Error {
 constructor(readonly reason:'network'|'invalid'|'disabled',readonly retryable:boolean,readonly upstreamMessage?:string){super('Historical response unavailable');}
}
const HISTORY_ERROR_MESSAGE_MAX_BYTES=4096;
const HISTORY_PUBLIC_MESSAGE=/^[A-Za-z0-9][A-Za-z0-9 .,:;()'_\-]{0,159}$/;
async function safeErrorMessage(response:Response,signal:AbortSignal):Promise<string|undefined>{
 const body=response.body;if(!body)return;
 // An untyped error stream may never yield a byte. Only read JSON reasons.
 if(response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='application/json'){
  await body.cancel().catch(()=>{});return;
 }
 const length=Number(response.headers.get('content-length')??0);if(length>HISTORY_ERROR_MESSAGE_MAX_BYTES){await body.cancel().catch(()=>{});return;}
 const reader=body.getReader(),chunks:Uint8Array[]=[];let size=0,done=false,cancelling:Promise<void>|undefined;const cancel=()=>cancelling??=reader.cancel().catch(()=>{}),abort=()=>{void cancel();};signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 try{
  for(;;){signal.throwIfAborted();const part=await reader.read();signal.throwIfAborted();if(part.done){done=true;break;}size+=part.value.byteLength;if(size>HISTORY_ERROR_MESSAGE_MAX_BYTES){await cancel();return;}chunks.push(part.value);}
 }catch{return;}finally{signal.removeEventListener('abort',abort);if(cancelling)await cancelling;else if(!done)await cancel();reader.releaseLock();}
 try{const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));const message=payload&&typeof payload==='object'&&!Array.isArray(payload)?payload.error:undefined;return typeof message==='string'&&HISTORY_PUBLIC_MESSAGE.test(message)?message:undefined;}catch{return;}
}
export async function readHistoryJson<T>(response:Response,signal:AbortSignal,maxBytes:number,validate:(value:unknown)=>T){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>HISTORY_JSON_MAX_BYTES){await response.body?.cancel();throw new HistoryResponseFailure('invalid',false);}
 return readBoundedHistoryJson(response,signal,maxBytes,validate);
}
/** Larger derived aggregates opt in explicitly; incumbent readers retain 4 MiB. */
export async function readBoundedHistoryJson<T>(response:Response,signal:AbortSignal,maxBytes:number,validate:(value:unknown)=>T,parent?:TraceSpan){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>8*1024**2){await response.body?.cancel();throw new HistoryResponseFailure('invalid',false);}
 if(!response.ok){const upstreamMessage=await safeErrorMessage(response,signal);throw new HistoryResponseFailure(response.status===404?'disabled':'network',[429,500,502,503,504].includes(response.status),upstreamMessage);}
 if(Number(response.headers.get('content-length')??0)>maxBytes){await response.body?.cancel();throw new HistoryResponseFailure('invalid',false);}
 if(!response.body)throw new HistoryResponseFailure('invalid',false);
 // Reserve both the retained chunks and the contiguous copy before reading.
 const transferLease=transferBudget?.reserve(2*maxBytes,'transfer','history-json');
 if(transferBudget&&!transferLease){await response.body.cancel();throw new HistoryResponseFailure('network',true,'History transfer capacity');}
 try{
 const context=parent?.context??newTraceContext(),transfer=historyTrace.begin('transport',context,parent),owner=transfer?`body-${transfer.id}`:undefined;
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0,done=false;
 let cancelling:Promise<void>|undefined;const cancel=()=>cancelling??=reader.cancel().catch(()=>{}),abort=()=>{void cancel();};
 signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 try{
  for(;;){signal.throwIfAborted();const part=await reader.read();signal.throwIfAborted();if(part.done){done=true;break;}size+=part.value.byteLength;if(size>maxBytes)throw new HistoryResponseFailure('invalid',false);chunks.push(part.value);if(owner)historyTrace.budget(owner,'transfer-buffers',size);}
  historyTrace.end(transfer,'ok',{decodedBytes:size,...(response.headers.has('content-length')?{encodedBytes:Number(response.headers.get('content-length'))}:{})});
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
  if(owner)historyTrace.budget(owner,'transfer-buffers',size*2);
  const decode=historyTrace.begin('json-decode',context,parent);let raw:unknown;
  try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));historyTrace.end(decode,'ok',{decodedBytes:size});}catch{historyTrace.end(decode,'failed',undefined,'validation');throw new HistoryResponseFailure('invalid',false);}
  const validation=historyTrace.begin('worker-validation',context,parent);
  try{const payload=validate(raw);historyTrace.end(validation);return {payload,bytes:size};}catch{historyTrace.end(validation,'failed',undefined,'validation');throw new HistoryResponseFailure('invalid',false);}
 }catch(error){historyTrace.end(transfer,signal.aborted?'cancelled':'failed',undefined,signal.aborted?'aborted':'validation');throw error;}finally{if(owner)historyTrace.release(owner);signal.removeEventListener('abort',abort);try{if(cancelling)await cancelling;else if(!done)await cancel();}finally{reader.releaseLock();}}
 }finally{transferLease?.release();}
}
