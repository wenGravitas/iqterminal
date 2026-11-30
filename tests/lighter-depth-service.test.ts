import {afterEach,expect,it,vi} from 'vitest';
import {LighterDepthService} from '../src/feed/lighter-depth-service';
import {LighterQuoteStream} from '../src/trading/foundation/lighter-quote-stream';
import type {Listing} from '../src/market-identity';
const listing:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'};
class Socket{
 readyState:0|1|2|3=0;onopen:any=null;onmessage:any=null;onclose:any=null;onerror:any=null;sent:any[]=[];closed=false;
 send(value:string){this.sent.push(JSON.parse(value));}close(){this.closed=true;this.readyState=3;}
 open(){this.readyState=1;this.onopen?.({});}
 book(nonce=10,begin=0,snapshot=true){this.onmessage?.({data:JSON.stringify({type:snapshot?'subscribed/order_book':'update/order_book',channel:'order_book:0',order_book:{code:200,nonce,begin_nonce:begin,bids:[{price:'99',size:'2'}],asks:[{price:'101',size:'3'}]}})});}
}
afterEach(()=>vi.useRealTimers());
function setup(){vi.useFakeTimers();vi.setSystemTime(1000);const sockets:Socket[]=[];const stream=new LighterQuoteStream('mainnet',()=>{const socket=new Socket();sockets.push(socket);return socket;});let valid=true;const emit=vi.fn();const owner=new LighterDepthService(()=>valid?listing:null,emit,stream);return {owner,emit,sockets,invalidate:()=>{valid=false}};}
it('shares native books, projects independent viewports and releases only the final consumer',()=>{
 const {owner,emit,sockets}=setup();owner.subscribe('a',listing,{low:'98',high:'103'},'1');owner.subscribe('b',listing,{low:'99',high:'102'},'1');
 expect(sockets).toHaveLength(1);sockets[0].open();expect(sockets[0].sent).toHaveLength(1);sockets[0].book();vi.advanceTimersByTime(100);
 expect(emit.mock.calls.filter(call=>call[1].state==='live').map(call=>call[0])).toEqual(['a','b']);
 expect(emit.mock.lastCall?.[1]).toMatchObject({quantityUnit:'ETH',notionalUnit:'USD',cursor:10});
 owner.unsubscribe('a');expect(sockets[0].closed).toBe(false);const calls=emit.mock.calls.length;
 sockets[0].book(11,10,false);vi.advanceTimersByTime(100);expect(emit.mock.calls.slice(calls).every(call=>call[0]==='b')).toBe(true);
 owner.unsubscribe('b');expect(sockets[0].closed).toBe(true);expect(vi.getTimerCount()).toBe(0);owner.dispose();
});
it('retains visible rows as stale, revokes metadata identity and fences departed consumers',()=>{
 const {owner,emit,sockets,invalidate}=setup();owner.subscribe('a',listing,{low:'98',high:'103'},'1');sockets[0].open();sockets[0].book();vi.advanceTimersByTime(100);
 const rows=emit.mock.lastCall?.[1].rows;vi.advanceTimersByTime(5200);expect(emit.mock.lastCall?.[1]).toMatchObject({state:'stale',rows});
 invalidate();owner.revalidate();expect(emit.mock.lastCall?.[1].state).toBe('unavailable');expect(sockets[0].closed).toBe(true);
 owner.unsubscribe('a');const calls=emit.mock.calls.length;vi.advanceTimersByTime(30000);expect(emit).toHaveBeenCalledTimes(calls);expect(vi.getTimerCount()).toBe(0);owner.dispose();
});
it('rejects unresolved identity before opening a socket',()=>{
 const {owner,sockets,invalidate}=setup();invalidate();expect(()=>owner.subscribe('a',listing,{low:'98',high:'103'},'1')).toThrow('catalogue');expect(sockets).toHaveLength(0);owner.dispose();expect(vi.getTimerCount()).toBe(0);
});

it('releases subscription when identity expires during the synchronous first notification',()=>{
 vi.useFakeTimers();vi.setSystemTime(1000);const sockets:Socket[]=[];const stream=new LighterQuoteStream('mainnet',()=>{const socket=new Socket();sockets.push(socket);return socket;});
 let calls=0;const emit=vi.fn();const owner=new LighterDepthService(()=>++calls===1?listing:null,emit,stream);
 owner.subscribe('a',listing,{low:'98',high:'103'},'1');expect(sockets).toHaveLength(1);expect(sockets[0].closed).toBe(true);expect(emit.mock.lastCall?.[1].state).toBe('unavailable');owner.dispose();expect(vi.getTimerCount()).toBe(0);
});
