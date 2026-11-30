import {afterEach,expect,it,vi} from 'vitest';
import {BinanceFootprintService} from '../src/feed/footprint-service';
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('loads ticker metadata through the incumbent development/public proxy before opening its shared venue socket',async()=>{
 vi.useFakeTimers();const fetcher=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify({symbols:[{symbol:'BTCUSDT',status:'TRADING',contractType:'PERPETUAL',baseAsset:'BTC',quoteAsset:'USDT',marginAsset:'USDT',filters:[{filterType:'PRICE_FILTER',tickSize:'0.10'}]}]})));
 vi.stubGlobal('fetch',fetcher);const sockets:string[]=[];
 class Socket{readyState=0;onopen=null;onmessage=null;onerror=null;onclose=null;constructor(url:string){sockets.push(url);}close(){this.readyState=3;}}
 vi.stubGlobal('WebSocket',Socket);const service=new BinanceFootprintService(()=>{});
 try{service.subscribeExecutions('ticker',()=>{});await vi.advanceTimersByTimeAsync(0);expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0][0]).toBe('/market-data/v1/public-markets/binancePerp/fapi/v1/exchangeInfo?symbol=BTCUSDT');expect(sockets).toEqual(['wss://fstream.binance.com/market/ws/btcusdt@aggTrade']);}finally{service.dispose();}expect(vi.getTimerCount()).toBe(0);
});
