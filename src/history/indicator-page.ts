/** A v1 read only proves the rows it returned. In particular neither feed
 * certifies the absence of trades in an empty time bucket. */
export type IndicatorSource =
 | {product:'positioning';assurance:'inferred';clock:'observed';venue:'binance'|'bybit'|'hyperliquid';method:'price-oi'|'aggressor-flow-oi'}
 | {product:'liquidations';assurance:'recorded-sparse';clock:'event';venue:'binance'|'bybit'};

export function indicatorPage<T>(source:IndicatorSource, requested:{from:number;to:number},
 rows:readonly T[], time:(row:T)=>number, pin:{head:number;next:string|null}|undefined) {
 const {from,to}=requested;
 if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from>=to||
    rows.length>(source.product==='liquidations'?1000:2000)||
    (source.product==='liquidations')!==!!pin||
    pin&&(!Number.isSafeInteger(pin.head)||pin.head<0||pin.next!==null&&
      (typeof pin.next!=='string'||!pin.next.length||pin.next.length>4096)))throw Error('Invalid indicator page');
 let previous=from;
 for(const row of rows){
  const at=time(row);
  if(!Number.isSafeInteger(at)||at<previous||at>=to)throw Error('Out of order or out of range indicator row');
  previous=at;
 }
 return {version:1 as const,source:{...source,market:'perpetual',instrument:source.venue==='hyperliquid'?'BTC':'BTCUSDT'},
  sourceCut:pin?.head??null,next:pin?.next??null,coverage:{requested,state:'partial' as const,prefix:'unknown' as const},rows};
}

/** Retry only the refused page, under the caller's existing deadline. */
export async function readIndicatorPage(read:()=>Promise<Response>,signal:AbortSignal){
 for(let attempt=0;;attempt++){
  signal.throwIfAborted();
  const response=await read();
  if(attempt===3||![429,503].includes(response.status))return response;
  const header=response.headers.get('retry-after');
  const retry=header===null?0:Number(header)*1000;
  if(!Number.isFinite(retry)||retry>5000)return response;
  await response.body?.cancel();
  signal.throwIfAborted();
  await new Promise<void>((resolve,reject)=>{
   const stop=()=>{clearTimeout(timer);reject(signal.reason);};
   const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},Math.max(retry,500*2**attempt));
   signal.addEventListener('abort',stop,{once:true});
  });
 }
}
