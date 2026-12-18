/** Two native sockets and two history sockets can exceed the collector's
 * three HTTP slots. Native reads stay independent. The four v1 studies
 * share a worker-local cooldown after a collector capacity refusal.
 * Each caller still owns its request deadline, retry count and response. */
export function collectorReads(request:typeof fetch):typeof fetch {
 let native=0,studies=0;
 let blockedUntil=0,probe=false,timer:ReturnType<typeof setTimeout>|undefined;
 const waiting=new Set<()=>void>();
 const busy=()=>studies>0&&(native>=2||probe);
 function drain(){
  if(timer!==undefined){clearTimeout(timer);timer=undefined;}
  if(!waiting.size)return;
  const delay=blockedUntil-performance.now();
  if(delay>0){timer=setTimeout(drain,delay);return;}
  for(const start of waiting){
   if(busy())break;
   start();
  }
 }
 return async (input,init)=>{
  if(typeof input!=='string'||(init?.method??'GET')!=='GET')return request(input,init);
  if(input.startsWith('/market-data/v1/native-candles?')){
   native++;
   try{return await request(input,init);}
   finally{native--;drain();}
  }
  if(!/^\/market-data\/v1\/(?:liquidations|raw-open-interest|net-positioning|cvd)\?/.test(input))
   return request(input,init);
  const signal=init?.signal;
  signal?.throwIfAborted();
  // Preserve the existing queue bound and normal proxy overflow admission.
  if((busy()||blockedUntil>performance.now())&&waiting.size<16){
   await new Promise<void>((resolve,reject)=>{
    const cancel=()=>{waiting.delete(start);reject(signal!.reason);drain();};
    const start=()=>{
     waiting.delete(start);
     signal?.removeEventListener('abort',cancel);
     studies++;
     resolve();
    };
    waiting.add(start);
    signal?.addEventListener('abort',cancel,{once:true});
    drain();
   });
  }else studies++;
  try{
   signal?.throwIfAborted();
   const response=await request(input,init);
   if(response.status===503&&response.headers?.get('retry-after')==='1'){
    // A single real waiter tests recovery. Don't manufacture a retry or
    // release the entire queue together when the server's second expires.
    blockedUntil=performance.now()+1000;
    probe=true;
   }else if(response.ok&&performance.now()>=blockedUntil)probe=false;
   return response;
  }finally{studies--;drain();}
 };
}
