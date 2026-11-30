import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {LighterQuoteStream} from '../src/trading/foundation/lighter-quote-stream';
import type {Listing} from '../src/market-identity';
class Socket{
 readyState:0|1|2|3=0;onopen:any=null;onmessage:any=null;onerror:any=null;onclose:any=null;sent:any[]=[];delayed=false;
 send(value:string){this.sent.push(JSON.parse(value));}close(){this.readyState=this.delayed?2:3;}
 open(){this.readyState=1;this.onopen?.({});}closed(){this.readyState=3;this.onclose?.({});}
 message(value:unknown){this.onmessage?.({data:JSON.stringify(value)});}
 stats(update=false,value='10',id=0){this.message({type:update?'update/market_stats':'subscribed/market_stats',channel:`market_stats:${id}`,timestamp:Date.now(),market_stats:{market_id:id,symbol:id===0?'ETH':'BTC',open_interest:'5',open_interest_usd:value}});}
 book(id=0){this.message({type:'subscribed/order_book',channel:`order_book:${id}`,order_book:{code:200,nonce:10,begin_nonce:0,bids:[{price:'99',size:'1'}],asks:[{price:'101',size:'1'}]}});}
}
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto'};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(1796038102896);});afterEach(()=>vi.useRealTimers());
function setup(){const sockets:Socket[]=[],stream=new LighterQuoteStream('mainnet',()=>{const s=new Socket();sockets.push(s);return s;});return{stream,sockets};}
it('shares one physical socket and exact stats subscription with books and independent consumers',()=>{
 const s=setup(),a=vi.fn(),b=vi.fn(),book=vi.fn(),releaseBook=s.stream.subscribe(0,book),releaseA=s.stream.subscribeStats(market,a),releaseB=s.stream.subscribeStats(market,b);
 expect(s.sockets).toHaveLength(1);const ws=s.sockets[0]!;ws.open();expect(ws.sent).toEqual([{type:'subscribe',channel:'order_book/0'},{type:'subscribe',channel:'market_stats/0'}]);ws.book();ws.stats();vi.advanceTimersByTime(100);expect(a.mock.lastCall?.[0]).toMatchObject({connected:true,observation:{units:'USD',valueDecimal:'10',nativeSymbol:'0'}});
 releaseA();ws.stats(true,'12');vi.advanceTimersByTime(100);expect(a).toHaveBeenCalledTimes(2);expect(b.mock.lastCall?.[0].observation.valueDecimal).toBe('12');releaseB();expect(ws.sent.at(-1)).toEqual({type:'unsubscribe',channel:'market_stats/0'});expect(ws.readyState).toBe(1);releaseBook();expect(ws.readyState).toBe(3);expect(vi.getTimerCount()).toBe(0);
});
it('gives a new listener only the current observation and subsequent publications, with independent copies',()=>{
 const s=setup(),a=vi.fn();s.stream.subscribeStats(market,a);const ws=s.sockets[0]!;ws.open();ws.stats();const b=vi.fn();s.stream.subscribeStats(market,b);expect(b.mock.lastCall?.[0].observation.valueDecimal).toBe('10');b.mock.lastCall![0].observation.valueDecimal='999';vi.advanceTimersByTime(100);expect(b).toHaveBeenCalledTimes(1);expect(a.mock.lastCall?.[0].observation.valueDecimal).toBe('10');ws.stats(true,'11');vi.advanceTimersByTime(100);expect(b).toHaveBeenCalledTimes(2);s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('isolates invalid OI economics from useful shared books and never substitutes another field',()=>{
 const s=setup(),stats=vi.fn(),book=vi.fn();s.stream.subscribe(0,book);s.stream.subscribeStats(market,stats);const ws=s.sockets[0]!;ws.open();ws.book();ws.message({type:'subscribed/market_stats',channel:'market_stats:0',timestamp:Date.now(),market_stats:{market_id:0,open_interest:'99'}});vi.advanceTimersByTime(100);expect(stats.mock.lastCall?.[0]).toMatchObject({connected:false,terminal:true,observation:null});expect(book.mock.lastCall?.[0].quote).not.toBeNull();expect(ws.readyState).toBe(1);s.stream.dispose();
});
it('requires a snapshot again after reconnect and starts a fresh bounded snapshot deadline',()=>{
 const s=setup(),stats=vi.fn();s.stream.subscribeStats(market,stats);s.sockets[0]!.open();s.sockets[0]!.stats();vi.advanceTimersByTime(15000);s.sockets[0]!.onerror?.({});vi.advanceTimersByTime(500);const ws=s.sockets[1]!;ws.open();vi.advanceTimersByTime(100);expect(stats.mock.lastCall?.[0].terminal).not.toBe(true);ws.stats();vi.advanceTimersByTime(100);expect(stats.mock.lastCall?.[0]).toMatchObject({connected:true,epoch:2});s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('counts stats toward the existing market and consumer caps and leaves book-only behavior lazy',()=>{
 const s=setup();expect(s.sockets).toHaveLength(0);for(let i=0;i<8;i++)s.stream.subscribeStats({...market,native:String(i),id:`lighter:perpetual:${i}:USDC`},()=>{});expect(()=>s.stream.subscribe(8,()=>{})).toThrow('market limit');for(let i=0;i<31;i++)s.stream.subscribe(0,()=>{});expect(()=>s.stream.subscribeStats(market,()=>{})).toThrow('consumer limit');s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('waits for actual socket closure on rapid stats-only reopen and cannot resurrect after disposal',()=>{
 const s=setup(),release=s.stream.subscribeStats(market,()=>{}),ws=s.sockets[0]!;ws.delayed=true;ws.open();release();const fresh=vi.fn();s.stream.subscribeStats(market,fresh);for(let i=0;i<20;i++)vi.advanceTimersByTime(100);expect(s.sockets).toHaveLength(1);ws.closed();expect(s.sockets).toHaveLength(2);s.stream.dispose();vi.advanceTimersByTime(60000);expect(s.sockets).toHaveLength(2);expect(vi.getTimerCount()).toBe(0);
});
it('bounds pending publications and rejects cached observations after a clock jump or stale interval',()=>{
 const s=setup();s.stream.subscribeStats(market,()=>{});const ws=s.sockets[0]!;ws.open();ws.stats();for(let i=0;i<128;i++)ws.stats(true,String(i));const failed=vi.fn();s.stream.subscribeStats(market,failed);expect(failed.mock.lastCall?.[0]).toMatchObject({terminal:true,observation:null});s.stream.dispose();
 const other=setup();other.stream.subscribeStats(market,()=>{});other.sockets[0]!.open();other.sockets[0]!.stats();vi.setSystemTime(Date.now()+75001);const stale=vi.fn();other.stream.subscribeStats(market,stale);expect(stale.mock.lastCall?.[0]).toMatchObject({connected:false,stale:true,observation:null});other.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
