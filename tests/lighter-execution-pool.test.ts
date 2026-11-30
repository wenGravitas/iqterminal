import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {LighterExecutionPool} from '../src/feed/lighter-execution-pool';
import {LighterQuoteStream} from '../src/trading/foundation/lighter-quote-stream';
import {TickerService} from '../src/feed/ticker-service';
import {listingId,type Listing} from '../src/market-identity';
const listing:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'};
class Socket{
 readyState:0|1|2|3=0;onopen:any=null;onmessage:any=null;onclose:any=null;onerror:any=null;sent:any[]=[];closed=false;
 send(value:string){this.sent.push(JSON.parse(value));}close(){this.closed=true;this.readyState=3;}open(){this.readyState=1;this.onopen?.({});}
 trade(id=1,snapshot=true){this.onmessage?.({data:JSON.stringify({type:snapshot?'subscribed/trade':'update/trade',channel:'trade:0',nonce:id,trades:[{trade_id:id,market_id:0,type:'trade',price:'100',size:'1',is_maker_ask:true,timestamp:Date.now()}],liquidation_trades:[]})});}
}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(1000)});afterEach(()=>vi.useRealTimers());
function setup(){let ready=false;const load=vi.fn(),catalogue={load,resolve:(saved:Listing)=>ready?{...saved,status:'active'}:null},sockets:Socket[]=[],stream=new LighterQuoteStream('mainnet',()=>{const socket=new Socket();sockets.push(socket);return socket;}),pool=new LighterExecutionPool(catalogue,stream);return {pool,stream,sockets,load,ready:()=>{ready=true},fail:()=>{ready=false}};}
it('does no discovery or connection work for an idle lookup and shares one native subscription across consumers',()=>{
 const s=setup(),a=s.pool.get(listing)!,b=s.pool.get({...listing,name:'Ethereum'})!;expect(a.feed).toBe(b.feed);expect(s.load).not.toHaveBeenCalled();expect(s.sockets).toHaveLength(0);s.ready();const ra=a.feed.subscribeExecutions('a',()=>{}),rb=b.feed.subscribeExecutions('b',()=>{});s.sockets[0].open();expect(s.sockets[0].sent).toEqual([{type:'subscribe',channel:'trade/0'}]);expect(s.load).toHaveBeenCalledExactlyOnceWith('lighter:all',true);ra();expect(s.sockets[0].closed).toBe(false);rb();expect(s.sockets[0].closed).toBe(true);expect(vi.getTimerCount()).toBe(0);s.pool.dispose();s.stream.dispose();
});
it('bounds cached profiles to eight and evicts only idle adapters',()=>{
 const s=setup();s.ready();const releases:(()=>void)[]=[];for(let n=0;n<8;n++){const market={...listing,native:String(n)};market.id=listingId(market);releases.push(s.pool.get(market)!.feed.subscribeExecutions(String(n),()=>{}));}
 const extra={...listing,native:'8'};extra.id=listingId(extra);expect(s.pool.get(extra)).toBeUndefined();releases[0]();expect(s.pool.get(extra)).toBeDefined();for(const release of releases)release();s.pool.dispose();s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('recovers catalogue admission without resetting accepted ticker rows and rejects stale provider callbacks after Retry',()=>{
 const s=setup(),events:any[]=[];let service!:TickerService;service=new TickerService({},event=>{events.push(event);queueMicrotask(()=>service.ack(event.ids[0],event.generation,event.batchId));},Date.now,value=>s.pool.get(value));service.subscribe('a',{instrument:listing});expect(s.sockets).toHaveLength(0);expect(events.at(-1).status.state).toBe('failed');s.ready();service.recoverNative(value=>!!s.pool.current(value));s.sockets[0].open();s.sockets[0].trade();vi.advanceTimersByTime(100);s.sockets[0].trade(2,false);vi.advanceTimersByTime(200);expect(service.diagnostics().subscribers[0].retained).toBe(1);
 vi.advanceTimersByTime(1000);service.retryNative('a');expect(service.diagnostics().subscribers[0].retained).toBe(1);s.sockets[1].open();s.sockets[1].trade(2);s.sockets[1].trade(3,false);vi.advanceTimersByTime(200);expect(service.diagnostics().subscribers[0].retained).toBe(2);for(let n=0;n<20;n++)service.retryNative('a');expect(s.sockets).toHaveLength(2);service.dispose();s.pool.dispose();s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('fences a released provider callback while retaining the ledger across bounded Retry',()=>{
 const callbacks:any[]=[],release=vi.fn(),events:any[]=[];const service=new TickerService({},event=>events.push(event),Date.now,()=>({instrument:listing,feed:{subscribeExecutions:(_id,callback)=>{callbacks.push(callback);return release;}}}));service.subscribe('ticker',{instrument:listing});const first=events.at(-1);service.ack('ticker',first.generation,first.batchId);
 const print={venue:'lighter',market:'perpetual',nativeSymbol:'0',instrumentId:listing.id,base:'ETH',quote:'USD',settlement:'USDC',granularity:'individual-trade',executionId:`${listing.id}:trade:1`,timeMs:1000,eventTimeMs:1000,price:100,quantity:1,priceText:'100',quantityText:'1',quoteNotionalText:'100',side:'buy'};
 callbacks[0]([print],{state:'live',message:'live',lastUpdate:1000},0);service.flush();const batch=events.at(-1);service.ack('ticker',batch.generation,batch.batchId);service.retryNative('ticker');expect(release).toHaveBeenCalledTimes(1);expect(service.diagnostics().subscribers[0].retained).toBe(1);callbacks[0]([{...print,executionId:`${listing.id}:trade:2`}],{state:'live',message:'obsolete',lastUpdate:1000},0);expect(service.diagnostics().subscribers[0].retained).toBe(1);for(let n=0;n<20;n++)service.retryNative('ticker');expect(callbacks).toHaveLength(2);service.dispose();expect(vi.getTimerCount()).toBe(0);
});
