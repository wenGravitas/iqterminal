import { type Candle, type Series, duration, instrumentOf, marketOf, validCandle } from './protocol';
import { publicJSON } from './public-request';
type Wire = Record<string, unknown>;
const object = (x: unknown): Wire => x && typeof x==='object' ? x as Wire : {};
export function hyperCandle(raw: unknown, s: Series, history=false, now=Date.now()): Candle | null {
  const d=object(raw);
  if(d.s!==instrumentOf(s).native||d.i!==s.interval) return null;
  const c:Candle={t:Number(d.t),o:Number(d.o),h:Number(d.h),l:Number(d.l),c:Number(d.c),v:Number(d.v),revision:history?0:Number(d.n),closed:Number(d.T)<now};
  return validCandle(c)?c:null;
}
export const bybitCategory = (s:Series) => marketOf(s)==='spot'?'spot':s.instrument?.namespace==='inverse'?'inverse':'linear';
export const bybitInterval = (s:Series) => s.interval==='1d'?'D':String(duration[s.interval]/60000);
export function parseLive(raw: unknown, s: Series): Candle[] {
  const m=object(raw),native=instrumentOf(s).native;
  if(s.venue==='hyperliquid') {
    if(m.channel!=='candle')return [];
    return (Array.isArray(m.data)?m.data:[m.data]).map(x=>hyperCandle(x,s)).filter((c):c is Candle=>c!==null);
  }
  if(s.venue==='bybit'){
    if(m.topic!==`kline.${bybitInterval(s)}.${native}`||!Array.isArray(m.data))return [];
    return m.data.map((d:any):Candle=>({t:Number(d.start),o:Number(d.open),h:Number(d.high),l:Number(d.low),c:Number(d.close),v:Number(bybitCategory(s)==='inverse'?d.turnover:d.volume),revision:Number(d.timestamp??m.ts),closed:d.confirm===true})).filter(validCandle);
  }
  if(s.venue!=='binance')return [];
  const d=object(m.data ?? m),k=object(d.k);
  if(d.e!=='kline'||k.s!==native||k.i!==s.interval || (d.st!==undefined && d.st!==1))return [];
  const c:Candle={t:Number(k.t),o:Number(k.o),h:Number(k.h),l:Number(k.l),c:Number(k.c),v:Number(k.v),revision:Number(d.E),closed:k.x===true};
  return validCandle(c)?[c]:[];
}
export class HttpError extends Error { constructor(message:string,readonly hard:boolean,readonly retryAfter=0) { super(message); } }
export function supportedIntervals(s:Series){return s.venue==='coinbase'?['1m','5m','15m','1h','1d']:['1m','5m','15m','30m','1h','4h','1d'];}
/** start/end are inclusive/exclusive UTC milliseconds. No executions or durable ingestion. */
export async function history(s:Series,signal:AbortSignal,start?:number,end?:number):Promise<Candle[]> {
  if(!supportedIntervals(s).includes(s.interval))throw new HttpError(`${s.venue} does not support ${s.interval} candles`,true);
  const now=Date.now(),step=duration[s.interval],native=instrumentOf(s).native;
  const limit=s.venue==='coinbase'?300:s.venue==='lighter'?500:1000;
  const from=start??(end??now)-step*limit,to=end??Math.min(now,from+step*limit);
  const read=(path:string,body?:unknown)=>publicJSON(s.venue,marketOf(s),path,signal,body);
  let rows:any[],candles:Candle[];
  if(s.venue==='hyperliquid'){
    rows=await read('/info',{type:'candleSnapshot',req:{coin:native,interval:s.interval,startTime:from,endTime:to-1}});
    candles=rows.map(x=>hyperCandle(x,s,true,now)).filter((c):c is Candle=>!!c);
  }else if(s.venue==='bybit'){
    const data=await read(`/v5/market/kline?category=${bybitCategory(s)}&symbol=${encodeURIComponent(native)}&interval=${bybitInterval(s)}&start=${from}&end=${to-1}&limit=1000`);
    candles=data.result.list.map((x:any[]):Candle=>({t:Number(x[0]),o:Number(x[1]),h:Number(x[2]),l:Number(x[3]),c:Number(x[4]),v:Number(bybitCategory(s)==='inverse'?x[6]:x[5]),revision:0,closed:Number(x[0])+step<=now}));
  }else if(s.venue==='coinbase'){
    rows=await read(`/products/${encodeURIComponent(native)}/candles?granularity=${step/1000}&start=${new Date(from).toISOString()}&end=${new Date(to-1).toISOString()}`);
    candles=rows.map((x:any[]):Candle=>({t:Number(x[0])*1000,l:Number(x[1]),h:Number(x[2]),o:Number(x[3]),c:Number(x[4]),v:Number(x[5]),revision:0,closed:Number(x[0])*1000+step<=now}));
  }else if(s.venue==='lighter'){
    const data=await read(`/api/v1/candles?market_id=${encodeURIComponent(native)}&resolution=${s.interval}&start_timestamp=${Math.floor(from/1000)}&end_timestamp=${Math.floor((to-1)/1000)}&count_back=500&set_timestamp_to_end=false`);
    candles=(data.c??data.candles).map((x:any):Candle=>({t:Number(x.t??x.timestamp),o:Number(x.o??x.open),h:Number(x.h??x.high),l:Number(x.l??x.low),c:Number(x.c??x.close),v:Number(x.v??x.volume0??0),revision:0,closed:Number(x.t??x.timestamp)+step<=now}));
  }else{
    rows=await read(`${marketOf(s)==='spot'?'/api/v3/klines':'/fapi/v1/klines'}?symbol=${encodeURIComponent(native)}&interval=${s.interval}&limit=1000&startTime=${from}&endTime=${to-1}`);
    candles=rows.map((x:any[]):Candle=>({t:Number(x[0]),o:Number(x[1]),h:Number(x[2]),l:Number(x[3]),c:Number(x[4]),v:Number(x[5]),revision:0,closed:Number(x[6])<now}));
  }
  return candles.filter(c=>validCandle(c)&&c.t>=from&&c.t<to).sort((a,b)=>a.t-b.t);
}
/** Coinbase Exchange has no native candle websocket. Both polled sources re-read cumulative native OHLCV, never synthesize volume. */
export const polledCandles = (s:Series) => s.venue==='coinbase'||s.venue==='lighter';
export const socketURL = (s:Series)=>s.venue==='hyperliquid'?'wss://api.hyperliquid.xyz/ws'
  :s.venue==='bybit'?`wss://stream.bybit.com/v5/public/${bybitCategory(s)}`
  :marketOf(s)==='spot'?'wss://data-stream.binance.vision/stream':'wss://fstream.binance.com/market/stream';
export function subscription(s:Series,subscribe:boolean,id:number) {
  const native=instrumentOf(s).native;
  return s.venue==='binance'?{method:subscribe?'SUBSCRIBE':'UNSUBSCRIBE',params:[`${native.toLowerCase()}@kline_${s.interval}`],id:String(id)}
    :s.venue==='bybit'?{op:subscribe?'subscribe':'unsubscribe',args:[`kline.${bybitInterval(s)}.${native}`]}
    :{method:subscribe?'subscribe':'unsubscribe',subscription:{type:'candle',coin:native,interval:s.interval}};
}
