import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {LighterQuoteStream} from '../src/trading/foundation/lighter-quote-stream';
class Socket {
 readyState:0|1|2|3=0;onopen:any=null;onmessage:any=null;onclose:any=null;onerror:any=null;
 sent:any[]=[];closed=false;
 send(value:string){this.sent.push(JSON.parse(value));}
 close(){this.closed=true;this.readyState=3;}
 open(){this.readyState=1;this.onopen?.({});}
 message(value:any){this.onmessage?.({data:JSON.stringify(value)});}
 book(id=1,nonce=10,begin=0,snapshot=true){this.message({type:snapshot?'subscribed/order_book':'update/order_book',channel:`order_book:${id}`,order_book:{code:200,nonce,begin_nonce:begin,bids:[{price:'99',size:'1'}],asks:[{price:'101',size:'1'}]}});}
}
describe('shared worker Lighter quotes',()=>{
 beforeEach(()=>vi.useFakeTimers());afterEach(()=>vi.useRealTimers());
 function setup(){const sockets:Socket[]=[],urls:string[]=[];const stream=new LighterQuoteStream('mainnet',url=>{urls.push(url);const s=new Socket();sockets.push(s);return s;});return {stream,sockets,urls};}
 it('shares one native subscription, coalesces updates and releases only the departing consumer',()=>{
  const {stream,sockets,urls}=setup(),a=vi.fn(),b=vi.fn();const releaseA=stream.subscribe(1,a),releaseB=stream.subscribe(1,b);
  expect(sockets).toHaveLength(1);expect(urls[0]).toContain('mainnet.zklighter');sockets[0].open();expect(sockets[0].sent).toEqual([{type:'subscribe',channel:'order_book/1'}]);
  sockets[0].book();sockets[0].book(1,11,10,false);vi.advanceTimersByTime(100);
  expect(a).toHaveBeenCalledTimes(2);expect(a.mock.lastCall?.[0].quote.nonce).toBe(11);
  releaseA();sockets[0].book(1,12,11,false);vi.advanceTimersByTime(100);expect(a).toHaveBeenCalledTimes(2);expect(b.mock.lastCall?.[0].quote.nonce).toBe(12);
  releaseB();releaseB();expect(sockets[0].closed).toBe(true);expect(vi.getTimerCount()).toBe(0);
 });
 it('invalidates quotes on gaps and fences the old socket while reconnecting from a snapshot',()=>{
  const {stream,sockets}=setup(),updates=vi.fn();const release=stream.subscribe(1,updates);sockets[0].open();sockets[0].book();vi.advanceTimersByTime(100);
  const oldMessage=sockets[0].onmessage;sockets[0].book(1,15,14,false);
  expect(updates.mock.lastCall?.[0]).toMatchObject({quote:null,error:'Lighter order book sequence gap'});
  oldMessage({data:JSON.stringify({type:'ping'})});expect(sockets[0].sent).toHaveLength(1);
  vi.advanceTimersByTime(500);expect(sockets).toHaveLength(2);sockets[1].open();sockets[1].book(1,20);vi.advanceTimersByTime(100);
  expect(updates.mock.lastCall?.[0].quote.nonce).toBe(20);release();expect(vi.getTimerCount()).toBe(0);
 });
 it('answers heartbeat but reconnects a stalled book and bounds native market ownership',()=>{
  const {stream,sockets}=setup(),updates=vi.fn();stream.subscribe(1,updates);sockets[0].open();sockets[0].message({type:'ping'});expect(sockets[0].sent.at(-1)).toEqual({type:'pong'});
  vi.advanceTimersByTime(10_100);expect(updates.mock.lastCall?.[0].error).toContain('stale');expect(sockets[0].closed).toBe(true);
  for(let id=2;id<=8;id++)stream.subscribe(id,()=>{});expect(()=>stream.subscribe(9,()=>{})).toThrow('limit');
  stream.dispose();vi.advanceTimersByTime(60_000);expect(sockets).toHaveLength(1);expect(vi.getTimerCount()).toBe(0);
 });
 it('routes separate native markets and never treats unrelated messages as fresh quotes',()=>{
  const {stream,sockets}=setup(),a=vi.fn(),b=vi.fn();stream.subscribe(0,a);stream.subscribe(1,b);sockets[0].open();sockets[0].book(0);sockets[0].message({type:'connected'});vi.advanceTimersByTime(100);
  expect(a.mock.lastCall?.[0]).toMatchObject({marketId:0,quote:{bid:'99'}});expect(b).toHaveBeenCalledTimes(1);stream.dispose();
 });
});

it('gates worker depth on native ownership, validated snapshot, freshness and gap recovery',()=>{
 vi.useFakeTimers();
 try{
  let now=1000;const sockets:Socket[]=[];const stream=new LighterQuoteStream('mainnet',()=>{const socket=new Socket();sockets.push(socket);return socket;},()=>now);
  expect(stream.depth(1)).toBeNull();const release=stream.subscribe(1,()=>{});expect(stream.depth(1)).toBeNull();
  sockets[0].open();sockets[0].book();expect(stream.depth(1)).toMatchObject({venue:'lighter',environment:'mainnet',nativeMarketId:1,nonce:10,asOf:1000,complete:false});expect(stream.depth(0)).toBeNull();
  now=6001;expect(stream.depth(1)).toBeNull();now=999;expect(stream.depth(1)).toBeNull();now=2000;
  sockets[0].book(1,15,14,false);expect(stream.depth(1)).toBeNull();vi.advanceTimersByTime(500);sockets[1].open();sockets[1].book(1,20);expect(stream.depth(1)?.nonce).toBe(20);
  release();expect(stream.depth(1)).toBeNull();stream.dispose();expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});
