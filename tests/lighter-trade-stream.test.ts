import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {LighterQuoteStream} from '../src/trading/foundation/lighter-quote-stream';
import {listingId,type Listing} from '../src/market-identity';
const listing:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'};
class Socket{
 readyState:0|1|2|3=0;onopen:any=null;onmessage:any=null;onclose:any=null;onerror:any=null;sent:any[]=[];closed=false;
 send(value:string){this.sent.push(JSON.parse(value));}close(){this.closed=true;this.readyState=3;}open(){this.readyState=1;this.onopen?.({});}message(value:unknown){this.onmessage?.({data:JSON.stringify(value)});}
 trades(id=1,snapshot=true,patch={}){this.message({type:snapshot?'subscribed/trade':'update/trade',channel:'trade:0',nonce:id,trades:[{trade_id:id,market_id:0,type:'trade',price:'100.01',size:'0.1',is_maker_ask:true,timestamp:1000,...patch}],liquidation_trades:[]});}
 book(){this.message({type:'subscribed/order_book',channel:'order_book:0',order_book:{code:200,nonce:1,begin_nonce:0,bids:[{price:'99',size:'1'}],asks:[{price:'101',size:'1'}]}});}
}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(1000)});afterEach(()=>vi.useRealTimers());
function setup(){const sockets:Socket[]=[];const stream=new LighterQuoteStream('mainnet',()=>{const socket=new Socket();sockets.push(socket);return socket;});return {stream,sockets};}
it('shares a socket between books and trades and preserves independent owners and batch kinds',()=>{
 const {stream,sockets}=setup(),book=vi.fn(),a=vi.fn(),b=vi.fn();const rb=stream.subscribe(0,book),ra=stream.subscribeTrades(listing,a),rc=stream.subscribeTrades(listing,b);
 expect(sockets).toHaveLength(1);sockets[0].open();expect(sockets[0].sent).toEqual([{type:'subscribe',channel:'order_book/0'},{type:'subscribe',channel:'trade/0'}]);sockets[0].book();sockets[0].trades();sockets[0].trades(2,false);vi.advanceTimersByTime(100);
 expect(a.mock.calls.slice(1).map(call=>call[0].batch.kind)).toEqual(['snapshot','update']);expect(a.mock.lastCall?.[0].batch.trades[0].instrumentId).toBe(listing.id);
 rb();ra();expect(sockets[0].closed).toBe(false);expect(sockets[0].sent.at(-1)).toEqual({type:'unsubscribe',channel:'order_book/0'});const count=a.mock.calls.length;sockets[0].trades(3,false);vi.advanceTimersByTime(100);expect(a).toHaveBeenCalledTimes(count);expect(b.mock.lastCall?.[0].batch.trades[0].executionId).toContain('trade:3');rc();expect(sockets[0].closed).toBe(true);expect(vi.getTimerCount()).toBe(0);
});
it('does not replay queued observations to a consumer that joined after receipt',()=>{
 const {stream,sockets}=setup(),a=vi.fn(),b=vi.fn();stream.subscribeTrades(listing,a);sockets[0].open();sockets[0].trades();stream.subscribeTrades(listing,b);vi.advanceTimersByTime(100);expect(a).toHaveBeenCalledTimes(2);expect(b).toHaveBeenCalledTimes(1);expect(b.mock.lastCall?.[0]).toMatchObject({batch:null,connected:true});sockets[0].trades(2,false);vi.advanceTimersByTime(100);expect(b.mock.lastCall?.[0].batch.kind).toBe('update');stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('deduplicates reconnect snapshots, fences old sockets and rejects conflicting execution identities',()=>{
 const {stream,sockets}=setup(),a=vi.fn();stream.subscribeTrades(listing,a);sockets[0].open();sockets[0].trades();vi.advanceTimersByTime(100);const old=sockets[0].onmessage;sockets[0].onclose();vi.advanceTimersByTime(500);sockets[1].open();sockets[1].trades();vi.advanceTimersByTime(100);expect(a.mock.lastCall?.[0].batch).toMatchObject({kind:'snapshot',trades:[]});old({data:JSON.stringify({type:'ping'})});expect(sockets[0].sent).toHaveLength(1);sockets[1].trades(1,false,{price:'101'});expect(a.mock.lastCall?.[0]).toMatchObject({batch:null,connected:false,error:'Conflicting Lighter execution identity'});stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('bounds snapshot deadlines and transport silence but permits quiet trades with heartbeats',()=>{
 const {stream,sockets}=setup(),a=vi.fn();stream.subscribeTrades(listing,a);sockets[0].open();sockets[0].trades();vi.advanceTimersByTime(100);for(let n=0;n<4;n++){vi.advanceTimersByTime(9000);sockets[0].message({type:'ping'});}expect(sockets).toHaveLength(1);expect(sockets[0].closed).toBe(false);vi.advanceTimersByTime(30100);expect(a.mock.lastCall?.[0].connected).toBe(false);stream.dispose();expect(vi.getTimerCount()).toBe(0);
 const next=setup();next.stream.subscribeTrades(listing,()=>{});next.sockets[0].open();vi.advanceTimersByTime(10100);expect(next.sockets[0].closed).toBe(true);next.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('keeps the shared eight-market and 32-consumer bounds without leaking rejected books',()=>{
 const {stream,sockets}=setup();for(let n=0;n<32;n++)stream.subscribeTrades(listing,()=>{});expect(()=>stream.subscribe(0,()=>{})).toThrow('consumer limit');sockets[0].open();expect(sockets[0].sent).toEqual([{type:'subscribe',channel:'trade/0'}]);for(let id=1;id<8;id++)stream.subscribe(id,()=>{});const other={...listing,native:'8'};other.id=listingId(other);expect(()=>stream.subscribeTrades(other,()=>{})).toThrow('market limit');stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('gives a book added to a mature trade connection its own snapshot deadline',()=>{
 const {stream,sockets}=setup();stream.subscribeTrades(listing,()=>{});sockets[0].open();sockets[0].trades();vi.advanceTimersByTime(15000);sockets[0].message({type:'ping'});stream.subscribe(0,()=>{});vi.advanceTimersByTime(100);expect(sockets[0].closed).toBe(false);sockets[0].book();vi.advanceTimersByTime(100);expect(stream.depth(0)).not.toBeNull();stream.dispose();expect(vi.getTimerCount()).toBe(0);
});

it('owns repeated identical callbacks independently across both subscription types',()=>{
 const {stream,sockets}=setup(),callback=vi.fn();const a=stream.subscribeTrades(listing,callback),b=stream.subscribeTrades(listing,callback),c=stream.subscribe(0,callback),d=stream.subscribe(0,callback);
 sockets[0].open();a();c();expect(sockets[0].sent.filter(message=>message.type==='unsubscribe')).toHaveLength(0);b();expect(sockets[0].closed).toBe(false);expect(sockets[0].sent.at(-1)).toEqual({type:'unsubscribe',channel:'trade/0'});d();expect(sockets[0].closed).toBe(true);expect(vi.getTimerCount()).toBe(0);
});
it('fails closed on out-of-order startup, native collisions and bounded-delivery overflow',()=>{
 const first=setup(),callback=vi.fn();first.stream.subscribeTrades(listing,callback);first.sockets[0].open();first.sockets[0].trades(1,false);expect(callback.mock.lastCall?.[0].error).toContain('before snapshot');first.stream.dispose();
 const next=setup(),updates=vi.fn();next.stream.subscribeTrades(listing,updates);expect(()=>next.stream.subscribeTrades({...listing,base:'BTC'},()=>{})).toThrow('Conflicting');next.sockets[0].open();next.sockets[0].trades();
 const trades=Array.from({length:1024},(_,n)=>({trade_id:n+2,market_id:0,type:'trade',price:'100',size:'1',is_maker_ask:true,timestamp:1000}));
 next.sockets[0].message({type:'update/trade',channel:'trade:0',nonce:2,trades,liquidation_trades:[]});next.sockets[0].message({type:'update/trade',channel:'trade:0',nonce:3,trades:trades.map(trade=>({...trade,trade_id:trade.trade_id+1024})),liquidation_trades:[]});
 expect(updates.mock.lastCall?.[0]).toMatchObject({connected:false,batch:null,error:expect.stringContaining('delivery limit')});next.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
