import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {LighterExecutionFeed} from '../src/feed/lighter-execution-service';
import {LighterDepthService} from '../src/feed/lighter-depth-service';
import {LighterQuoteStream} from '../src/trading/foundation/lighter-quote-stream';
import type {Listing} from '../src/market-identity';
const listing:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'};
class Socket{
 readyState:0|1|2|3=0;onopen:any=null;onmessage:any=null;onclose:any=null;onerror:any=null;sent:any[]=[];closed=false;
 send(value:string){this.sent.push(JSON.parse(value));}close(){this.closed=true;this.readyState=3;}open(){this.readyState=1;this.onopen?.({});}message(value:unknown){this.onmessage?.({data:JSON.stringify(value)});}
 trades(id=1,snapshot=true){this.message({type:snapshot?'subscribed/trade':'update/trade',channel:'trade:0',nonce:id,trades:[{trade_id:id,market_id:0,type:'trade',price:'100.01',size:'0.1',is_maker_ask:true,timestamp:1000}],liquidation_trades:[]});}
 book(){this.message({type:'subscribed/order_book',channel:'order_book:0',order_book:{code:200,nonce:1,begin_nonce:0,bids:[{price:'99',size:'1'}],asks:[{price:'101',size:'1'}]}});}
}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(1000)});afterEach(()=>vi.useRealTimers());
function setup(){let valid=true;const sockets:Socket[]=[],stream=new LighterQuoteStream('mainnet',()=>{const socket=new Socket();sockets.push(socket);return socket;}),resolve=()=>valid?listing:null;const feed=new LighterExecutionFeed(listing,resolve,stream);return {feed,stream,sockets,resolve,invalidate:()=>{valid=false},recover:()=>{valid=true}};}
it('exposes an overdue physical close as stale and recovers only after actual closure',()=>{
 const s=setup(),callback=vi.fn();try{s.feed.subscribeExecutions('a',callback);const socket=s.sockets[0];socket.open();socket.trades();vi.advanceTimersByTime(100);socket.close=()=>{socket.closed=true;socket.readyState=2;};socket.onerror({});vi.advanceTimersByTime(10000);
  expect(callback.mock.lastCall?.[0]).toEqual([]);expect(callback.mock.lastCall?.[1]).toMatchObject({state:'stale',message:expect.stringContaining('close has not drained')});expect(s.sockets).toHaveLength(1);
  socket.readyState=3;socket.onclose({});expect(s.sockets).toHaveLength(2);s.sockets[1].open();s.sockets[1].trades();vi.advanceTimersByTime(100);expect(callback.mock.lastCall?.[1].state).toBe('live');expect(callback.mock.lastCall?.[0]).toEqual([]);
 }finally{s.feed.dispose();s.stream.dispose();}expect(vi.getTimerCount()).toBe(0);
});
it('excludes subscription snapshots and delivers only validated subsequent session prints',()=>{
 const s=setup(),callback=vi.fn();const release=s.feed.subscribeExecutions('a',callback);s.sockets[0].open();s.sockets[0].trades();vi.advanceTimersByTime(100);
 expect(callback.mock.lastCall?.[0]).toEqual([]);expect(callback.mock.lastCall?.[1]).toMatchObject({state:'live',message:expect.stringContaining('no backfill')});
 s.sockets[0].trades(2,false);vi.advanceTimersByTime(100);expect(callback.mock.lastCall?.[0]).toHaveLength(1);expect(callback.mock.lastCall?.[0][0]).toMatchObject({instrumentId:listing.id,base:'ETH',quote:'USD'});expect(callback.mock.lastCall?.[2]).toBe(1000);
 release();s.feed.dispose();expect(vi.getTimerCount()).toBe(0);expect(s.sockets[0].closed).toBe(true);s.stream.dispose();
});
it('fences old release callbacks and does not replay prior or queued prints to a reopened consumer',()=>{
 const s=setup(),old=vi.fn(),fresh=vi.fn();const release=s.feed.subscribeExecutions('a',old);s.feed.subscribeExecutions('b',()=>{});s.sockets[0].open();s.sockets[0].trades();vi.advanceTimersByTime(100);s.sockets[0].trades(2,false);
 vi.setSystemTime(1050);s.feed.subscribeExecutions('a',fresh);release();vi.advanceTimersByTime(100);expect(fresh.mock.lastCall?.[0]).toEqual([]);expect(fresh.mock.lastCall?.[2]).toBe(1050);
 s.sockets[0].trades(3,false);vi.advanceTimersByTime(100);expect(fresh.mock.lastCall?.[0][0].executionId).toContain('trade:3');s.feed.dispose();s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('revokes changed metadata without reviving on recovery until an explicit resubscribe',()=>{
 const s=setup(),callback=vi.fn();s.feed.subscribeExecutions('a',callback);s.sockets[0].open();s.sockets[0].trades();vi.advanceTimersByTime(100);s.invalidate();vi.advanceTimersByTime(1000);
 expect(callback.mock.lastCall?.[1]).toMatchObject({state:'failed',message:expect.stringContaining('metadata')});expect(s.sockets[0].closed).toBe(true);expect(vi.getTimerCount()).toBe(0);s.recover();vi.advanceTimersByTime(30000);expect(s.sockets).toHaveLength(1);
 s.feed.subscribeExecutions('a',callback);expect(s.sockets).toHaveLength(2);s.feed.dispose();s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('disposes depth and execution adapters independently without killing their injected shared owner',()=>{
 const s=setup(),depth=new LighterDepthService(s.resolve,()=>{},s.stream),callback=vi.fn();depth.subscribe('book',listing,{low:'90',high:'110'},'1');s.feed.subscribeExecutions('tape',callback);s.sockets[0].open();s.sockets[0].book();s.sockets[0].trades();vi.advanceTimersByTime(100);
 depth.dispose();expect(s.sockets[0].closed).toBe(false);s.sockets[0].trades(2,false);vi.advanceTimersByTime(100);expect(callback.mock.lastCall?.[0]).toHaveLength(1);
 const book=s.stream.subscribe(0,()=>{});s.feed.dispose();expect(s.sockets[0].closed).toBe(false);book();expect(s.sockets[0].closed).toBe(true);s.stream.subscribe(0,()=>{});expect(s.sockets).toHaveLength(2);s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('rejects missing metadata without opening a connection and releases synchronous expiry interest',()=>{
 const s=setup(),callback=vi.fn();s.invalidate();s.feed.subscribeExecutions('a',callback);expect(s.sockets).toHaveLength(0);expect(callback.mock.lastCall?.[1].state).toBe('failed');s.feed.dispose();expect(vi.getTimerCount()).toBe(0);
 let calls=0;const feed=new LighterExecutionFeed(listing,()=>++calls===1?listing:null,s.stream);feed.subscribeExecutions('a',callback);expect(s.sockets[0].closed).toBe(true);feed.dispose();s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('reports connection gaps while retaining the last observed update time',()=>{
 const s=setup(),callback=vi.fn();s.feed.subscribeExecutions('a',callback);s.sockets[0].open();s.sockets[0].trades();vi.advanceTimersByTime(100);const last=callback.mock.lastCall?.[1].lastUpdate;s.sockets[0].onclose();expect(callback.mock.lastCall?.[0]).toEqual([]);expect(callback.mock.lastCall?.[1]).toMatchObject({state:'reconnecting',lastUpdate:last});expect(callback.mock.lastCall?.[2]).toBe(0);s.feed.dispose();s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});

it('cleans synchronous adapter disposal without closing a foreign execution owner',()=>{
 const s=setup();s.feed.subscribeExecutions('tape',()=>{});s.sockets[0].open();s.sockets[0].trades();vi.advanceTimersByTime(100);
 const depth=new LighterDepthService(s.resolve,()=>depth.dispose(),s.stream);depth.subscribe('book',listing,{low:'90',high:'110'},'1');expect(s.sockets[0].closed).toBe(false);expect(s.sockets[0].sent.at(-1)).toEqual({type:'unsubscribe',channel:'order_book/0'});
 expect(()=>depth.subscribe('again',listing,{low:'90',high:'110'},'1')).toThrow('disposed');s.feed.dispose();s.stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('rejects a testnet transport for a mainnet catalogue identity before admission',()=>{
 const socket=vi.fn(),stream=new LighterQuoteStream('testnet',socket),feed=new LighterExecutionFeed(listing,()=>listing,stream),callback=vi.fn();feed.subscribeExecutions('a',callback);expect(socket).not.toHaveBeenCalled();expect(callback.mock.lastCall?.[1]).toMatchObject({state:'failed',message:expect.stringContaining('mainnet')});feed.dispose();stream.dispose();expect(vi.getTimerCount()).toBe(0);
});
