/** The staging proxy can send two native and two history reads concurrently.
 * The collector admits three HTTP queries. Keep candles independent and let
 * one study through while both native sockets are occupied. This is local to
 * a worker, so server refusals and existing Retry-After handling still matter. */
export function collectorReads(request:typeof fetch):typeof fetch {
 let native=0,studies=0;
 const waiting=new Set<()=>void>();
 function drain(){
  for(const start of waiting){
   if(native>=2&&studies)break;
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
  // Bound retained callbacks. Beyond the local queue use normal proxy
  // admission. Keep the original URL, abort signal and deadline throughout.
  if(native>=2&&studies&&waiting.size<16){
   await new Promise<void>((resolve,reject)=>{
    const cancel=()=>{waiting.delete(start);reject(signal!.reason);};
    const start=()=>{
     waiting.delete(start);
     signal?.removeEventListener('abort',cancel);
     studies++;
     resolve();
    };
    waiting.add(start);
    signal?.addEventListener('abort',cancel,{once:true});
   });
  }else studies++;
  try{signal?.throwIfAborted();return await request(input,init);}
  finally{studies--;drain();}
 };
}
