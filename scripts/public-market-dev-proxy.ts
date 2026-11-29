import type { ProxyOptions } from 'vite';
/** Direct development uses fixed public origins to avoid browser CORS restrictions.
 * Staging uses the server's bounded public-market gateway instead. */
export function publicMarketDevProxy():Record<string,ProxyOptions>{
 const origins:Record<string,[string,string]>={
  binanceSpot:['https://data-api.binance.vision','/api/v3/(exchangeInfo|klines)'],
  binancePerp:['https://fapi.binance.com','/fapi/v1/(exchangeInfo|klines)'],
  bybit:['https://api.bybit.com','/v5/market/(instruments-info|kline)'],
  hyperliquid:['https://api.hyperliquid.xyz','/info'],lighter:['https://mainnet.zklighter.elliot.ai','/api/v1/(orderBooks|candles)'],
  coinbase:['https://api.exchange.coinbase.com','/products(?:/[A-Za-z0-9_-]+/candles)?'],
 };
 return Object.fromEntries(Object.entries(origins).map(([route,[target,path]])=>[
  `^/market-data/v1/public-markets/${route}${path}(?:\\?|$)`,
  {target,changeOrigin:true,proxyTimeout:20000,rewrite:(path:string)=>path.replace(`/market-data/v1/public-markets/${route}`,'')},
 ]));
}
