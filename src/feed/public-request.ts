import type { MarketVenue, Product } from '../market-identity';
export const publicOrigins = { binanceSpot:'https://data-api.binance.vision',binancePerp:'https://fapi.binance.com',bybit:'https://api.bybit.com',hyperliquid:'https://api.hyperliquid.xyz',lighter:'https://mainnet.zklighter.elliot.ai',coinbase:'https://api.exchange.coinbase.com' };
export function publicURL(venue: MarketVenue, product: Product, path: string) {
  const route = venue === 'binance' ? (product === 'spot' ? 'binanceSpot' : 'binancePerp') : venue;
  return (import.meta.env.DEV || import.meta.env.VITE_DATA_MODE === 'staging') ? `/market-data/v1/public-markets/${route}${path}` : `${publicOrigins[route]}${path}`;
}
export class PublicDataError extends Error {
  constructor(message:string,readonly retryAfter=0){super(message);}
}
export async function publicJSON(venue:MarketVenue,product:Product,path:string,signal:AbortSignal,body?:unknown):Promise<any> {
  const response=await fetch(publicURL(venue,product,path),{signal,...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if(!response.ok)throw new PublicDataError(`${venue} ${path.split('?')[0]} HTTP ${response.status}`,Number(response.headers.get('Retry-After')??0)*1000);
  if(response.headers.get('X-IQ-Catalogue-Stale')==='1')throw new PublicDataError(`${venue} catalogue refresh unavailable; retaining last successful discovery`,30000);
  const data=await response.json();
  if(venue==='bybit'&&data.retCode!==0)throw new PublicDataError(`Bybit ${data.retCode}: ${data.retMsg}`);
  if(venue==='lighter'&&data.code!==200)throw new PublicDataError(`Lighter ${data.code}: ${data.message??'request rejected'}`);
  return data;
}
