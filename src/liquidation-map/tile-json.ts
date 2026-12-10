/** Bounded JSON metadata transport. Deadline includes response consumption;
 * cancellation releases the body and its listener, not just a raced promise. */
export async function readHeatmapJson(fetcher:typeof fetch,url:string,signal:AbortSignal,maxBytes=2*1024*1024,headers?:HeadersInit):Promise<{status:number;value:any;etag?:string}>{
 const deadline=new AbortController(),timer=setTimeout(()=>deadline.abort(new DOMException('Heatmap metadata deadline','TimeoutError')),10000),combined=AbortSignal.any([signal,deadline.signal]);
 try{const response=await fetcher.call(globalThis,url,{signal:combined,...(headers?{headers}:{})}),etag=response.headers.get('etag')??undefined;combined.throwIfAborted();if(response.status===304)return{status:304,value:undefined,etag};const reader=response.body?.getReader();if(!reader)throw Error('Missing heatmap metadata body');const chunks:Uint8Array[]=[];let size=0;
  const cancel=()=>void reader.cancel(combined.reason).catch(()=>{});combined.addEventListener('abort',cancel,{once:true});
  try{for(;;){combined.throwIfAborted();const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>maxBytes){await reader.cancel();throw Error('Heatmap metadata capacity');}chunks.push(chunk.value);}}
  finally{combined.removeEventListener('abort',cancel);reader.releaseLock();}
  combined.throwIfAborted();const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return{status:response.status,value:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),etag};
 }finally{clearTimeout(timer);}
}
