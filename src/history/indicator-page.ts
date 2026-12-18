import {familyPage} from './family-adapter';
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
 const page=familyPage({...source,market:'perpetual',instrument:source.venue==='hyperliquid'?'BTC':'BTCUSDT',
  epoch:null,unitsVersion:source.product==='liquidations'?'reported-v1':'BTC-v1',
  granularity:source.product==='liquidations'?'report':'interval',
  ...(source.product==='positioning'?{modelVersion:source.method}:{})},requested,
  {incarnation:null,revision:null,sourceCut:pin?.head??null,sourceThroughMs:null},
  rows,time,source.product==='liquidations'?1000:2000);
 // Preserve the v1 partial-prefix field for legacy callers.
 return {...page,source:{...page.source,...source},next:pin?.next??null,
  coverage:{...page.coverage,prefix:'unknown' as const},envelope:page};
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
  await waitForRetry(signal,Math.max(retry,500*2**attempt));
 }
}

function waitForRetry(signal:AbortSignal,delay:number){
 return new Promise<void>((resolve,reject)=>{
  const stop=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},delay);
  signal.addEventListener('abort',stop,{once:true});
 });
}

/** Live v1 polls share collector admission with native candle reads. Replay
 * explicitly deferred GETs within the original deadline. CVD holds a shared
 * scheduler slot, so keep its wait to one retry. */
export async function readIndicatorPoll(read:()=>Promise<Response>,signal:AbortSignal,mode:'scheduled'|'direct'){
 const attempts=mode==='scheduled'?1:3;
 for(let attempt=0;;attempt++){
  signal.throwIfAborted();
  const response=await read();
  if(response.status!==503||attempt===attempts)return response;
  const seconds=response.headers?.get('retry-after');
  if(!seconds||!/^[1-5]$/.test(seconds))return response;
  await response.body?.cancel();
  signal.throwIfAborted();
  await waitForRetry(signal,Math.max(Number(seconds),2**attempt)*1000);
 }
}
