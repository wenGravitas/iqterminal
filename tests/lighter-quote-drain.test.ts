import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {LighterQuoteStream} from '../src/trading/foundation/lighter-quote-stream';
class Socket {
 readyState:0|1|2|3=0;onopen:any=null;onmessage:any=null;onclose:any=null;onerror:any=null;sent:any[]=[];closes=0;throwClose=false;
 send(value:string){this.sent.push(JSON.parse(value));}
 close(){this.closes++;if(this.throwClose)throw Error('Controlled close failure');this.readyState=2;}
 open(){this.readyState=1;this.onopen?.({});}
 finish(){this.readyState=3;this.onclose?.({});}
 book(nonce=10,begin=0,snapshot=true){this.onmessage?.({data:JSON.stringify({type:snapshot?'subscribed/order_book':'update/order_book',channel:'order_book:1',order_book:{code:200,nonce,begin_nonce:begin,bids:[{price:'99',size:'1'}],asks:[{price:'101',size:'1'}]}})});}
}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(1000);});afterEach(()=>vi.useRealTimers());
function setup(){const sockets:Socket[]=[],stream=new LighterQuoteStream('mainnet',()=>{const socket=new Socket();sockets.push(socket);return socket;});return{stream,sockets,dispose(){stream.dispose();for(const socket of sockets)socket.finish();}};}
it('bounds rapid final-release/reopen to one physical socket until actual close',()=>{
 const s=setup();try{
  const release=s.stream.subscribe(1,()=>{}),old=s.sockets[0];old.open();old.book();const late=old.onmessage;release();
  for(let i=0;i<50;i++)s.stream.subscribe(2,()=>{})();const updates=vi.fn(),next=s.stream.subscribe(2,updates);
  expect(s.sockets).toHaveLength(1);expect(old.readyState).toBe(2);late({data:JSON.stringify({type:'ping'})});expect(old.sent.at(-1)).not.toEqual({type:'pong'});
  old.finish();expect(s.sockets).toHaveLength(2);s.sockets[1].open();expect(s.sockets[1].sent).toEqual([{type:'subscribe',channel:'order_book/2'}]);old.finish();expect(s.sockets).toHaveLength(2);
  next();expect(vi.getTimerCount()).toBe(0);
 }finally{s.dispose();}expect(vi.getTimerCount()).toBe(0);
});
it.each([100,1000])('preserves backoff and actual-close ordering when close completes after %ims',delay=>{
 const s=setup();try{const update=vi.fn();s.stream.subscribe(1,update);s.sockets[0].open();s.sockets[0].book();s.sockets[0].book(15,14,false);expect(update.mock.lastCall?.[0].quote).toBeNull();
  vi.advanceTimersByTime(delay);expect(s.sockets).toHaveLength(1);s.sockets[0].finish();if(delay<500){expect(s.sockets).toHaveLength(1);vi.advanceTimersByTime(500-delay);}expect(s.sockets).toHaveLength(2);
 }finally{s.dispose();}expect(vi.getTimerCount()).toBe(0);
});
it('reports an overdue drain without abandoning it and releases timers with the final interest',()=>{
 const s=setup();try{const first=s.stream.subscribe(1,()=>{});first();const updates=vi.fn(),release=s.stream.subscribe(2,updates);vi.advanceTimersByTime(10000);
  expect(s.sockets).toHaveLength(1);expect(updates.mock.lastCall?.[0]).toMatchObject({quote:null,error:expect.stringMatching(/clos.*drain/i)});
  release();expect(vi.getTimerCount()).toBe(0);const next=vi.fn();s.stream.subscribe(3,next);expect(next.mock.lastCall?.[0].error).toMatch(/clos.*drain/i);expect(s.sockets).toHaveLength(1);
  s.sockets[0].finish();expect(s.sockets).toHaveLength(2);
 }finally{s.dispose();}expect(vi.getTimerCount()).toBe(0);
});
it('does not equate a failed close request with drain or resurrect after concurrent disposal',()=>{
 const s=setup();try{s.stream.subscribe(1,()=>{});const socket=s.sockets[0];socket.open();socket.throwClose=true;socket.book(15,14,false);vi.advanceTimersByTime(1000);expect(s.sockets).toHaveLength(1);expect(socket.readyState).toBe(1);
 s.stream.dispose();s.stream.dispose();expect(socket.closes).toBe(1);socket.finish();vi.advanceTimersByTime(60000);expect(s.sockets).toHaveLength(1);expect(vi.getTimerCount()).toBe(0);expect(()=>s.stream.subscribe(1,()=>{})).toThrow('disposed');
 }finally{s.dispose();}
});
it('does not orphan a deadline timer when the host clock advances before it fires',()=>{
 const s=setup();try{s.stream.subscribe(1,()=>{})();const a=s.stream.subscribe(2,()=>{});expect(vi.getTimerCount()).toBe(1);vi.setSystemTime(Date.now()+20000);const b=s.stream.subscribe(3,()=>{});expect(s.sockets).toHaveLength(1);expect(vi.getTimerCount()).toBe(0);a();b();expect(vi.getTimerCount()).toBe(0);}finally{s.dispose();}
});
it('does not bypass reconnect backoff when an error observer adds another consumer',()=>{
 const sockets:Socket[]=[],stream=new LighterQuoteStream('mainnet',()=>{const socket=new Socket();socket.close=()=>{socket.closes++;socket.finish();};sockets.push(socket);return socket;});
 try{let added=false;stream.subscribe(1,update=>{if(!added&&update.error?.includes('sequence gap')){added=true;stream.subscribe(2,()=>{});}});sockets[0].open();sockets[0].book();sockets[0].book(15,14,false);expect(added).toBe(true);expect(sockets).toHaveLength(1);vi.advanceTimersByTime(499);expect(sockets).toHaveLength(1);vi.advanceTimersByTime(1);expect(sockets).toHaveLength(2);}finally{stream.dispose();}expect(vi.getTimerCount()).toBe(0);
});
