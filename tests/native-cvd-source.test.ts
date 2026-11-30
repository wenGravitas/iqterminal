import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {NativeCvdSourcePool,type NativeCvdFrame} from '../src/feed/native-cvd-source';
import type {Listing} from '../src/market-identity';
import type {NormalizedExecution} from '../src/feed/footprint';
import type {ExecutionConsumer} from '../src/feed/bybit-service';
const now=1800000001000;
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto'};
const request={sources:[],anchor:'continuous' as const,origin:now-1000,custom:0};
const trade=(id=1,patch:Partial<NormalizedExecution>={}):NormalizedExecution=>({instrumentId:market.id,venue:'lighter',market:'perpetual',nativeSymbol:'0',base:'ETH',quote:'USD',settlement:'USDC',granularity:'individual-trade',executionId:`${market.id}:trade:${id}`,timeMs:now,eventTimeMs:now,price:10,quantity:.1,priceText:'10',quantityText:'0.1',quoteNotionalText:'1',side:'buy',...patch});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(now);});afterEach(()=>vi.useRealTimers());
function setup(){
 let current:Listing|null={...market};const callbacks:ExecutionConsumer[]=[],releases=vi.fn(),events:NativeCvdFrame[]=[];
 const feed={subscribeExecutions:vi.fn((_id:string,callback:ExecutionConsumer)=>{callbacks.push(callback);callback([],{state:'live',message:'Ready',lastUpdate:Date.now()},Date.now());return releases;})};
 const refresh=vi.fn(),pool=new NativeCvdSourcePool({current:()=>current,get:()=>({feed,instrument:current??market}),refresh});
 const acquire=(id:string,m=market,r=request)=>pool.acquire(id,m,r,frame=>events.push(frame));
 const send=(trades:NormalizedExecution[],index=callbacks.length-1,state:'live'|'stale'='live')=>callbacks[index]!(trades,{state,message:state,lastUpdate:Date.now()},Date.now());
 return {pool,feed,callbacks,releases,events,acquire,send,refresh,set:(value:Listing|null)=>{current=value;}};
}
it('shares one execution interest and anchor calculation, while consumers release independently',()=>{
 const s=setup(),a=s.acquire('a'),b=s.acquire('b');expect(s.feed.subscribeExecutions).toHaveBeenCalledTimes(1);s.send([trade()]);s.pool.flush();expect(s.events.at(-1)).toMatchObject({source:market.id,instrument:{base:'ETH',quote:'USD'},status:'live',points:[{baseText:'0.1',quoteText:'1',partial:true}]});
 a();expect(s.releases).not.toHaveBeenCalled();b();expect(s.releases).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);s.pool.dispose();
});
it('coalesces all changed minutes before flush and fences released callbacks after reopen',()=>{
 const s=setup(),a=s.acquire('a');s.send([trade()]);vi.setSystemTime(now+60000);s.send([trade(2,{timeMs:now+60000})]);s.pool.flush();expect(s.events.at(-1)?.points.map(p=>p.baseText)).toEqual(['0.1','0.2']);expect(s.events.at(-1)?.snapshot).toBe(true);
 a();s.acquire('a');s.send([trade(3)],0);s.pool.flush();expect(s.events.at(-1)?.points.at(-1)?.baseText).toBe('0.2');s.pool.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('does not cancel useful shared work on Retry and bounds failed-source retries',()=>{
 const s=setup();s.acquire('a');s.acquire('b');s.pool.retry('a');expect(s.releases).not.toHaveBeenCalled();s.send([],0,'stale');vi.advanceTimersByTime(1000);s.pool.retry('a');expect(s.releases).toHaveBeenCalledTimes(1);
 for(let i=0;i<100;i++)s.pool.retry('b');expect(s.callbacks).toHaveLength(2);s.pool.dispose();
});
it('preserves admitted values and a conflict barrier through Retry and new consumers',()=>{
 const s=setup();s.acquire('a');s.send([trade()]);s.pool.flush();s.send([trade(2),trade(1,{side:'sell'})]);s.pool.flush();expect(s.events.at(-1)).toMatchObject({status:'unavailable',points:[{baseText:'0.1'}]});expect(s.events.at(-1)?.message).toContain('Conflicting');
 s.pool.retry('a');s.acquire('b');expect(s.callbacks).toHaveLength(1);expect(s.events.at(-1)?.points[0]?.baseText).toBe('0.1');s.pool.dispose();
});
it('requires fresh matching metadata and releases synchronous revoked work',()=>{
 const s=setup();s.set(null);s.acquire('a');expect(s.feed.subscribeExecutions).not.toHaveBeenCalled();expect(s.refresh).toHaveBeenCalledTimes(1);expect(s.events.at(-1)?.message).toContain('metadata unavailable');
 s.set({...market});s.pool.catalogueUpdated();expect(s.callbacks).toHaveLength(1);s.send([trade()]);s.pool.flush();s.set({...market,base:'BTC'});s.send([trade(2)]);s.pool.flush();expect(s.releases).toHaveBeenCalledTimes(1);expect(s.events.at(-1)?.points[0]?.baseText).toBe('0.1');s.pool.dispose();
});
it('allows only three native source owners, evicts only idle sources, and keeps rejected identity',()=>{
 const s=setup(),release=s.acquire('a');
 for(let i=1;i<3;i++){const m={...market,native:String(i),id:`lighter:perpetual:${i}:USDC`};s.set(m);s.acquire(String(i),m);}
 const fourth={...market,native:'3',id:'lighter:perpetual:3:USDC'};s.set(fourth);s.acquire('four',fourth);expect(s.events.at(-1)).toMatchObject({source:fourth.id,status:'unavailable'});expect(s.pool.diagnostics().sources).toBe(3);
 release();s.acquire('four',fourth);expect(s.pool.diagnostics()).toMatchObject({sources:3,consumers:3});s.pool.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('bounds calculation/consumer ownership without discarding the active source',()=>{
 const s=setup();for(let i=0;i<8;i++)s.acquire(String(i),market,{...request,origin:i*60000});s.acquire('ninth');expect(s.events.at(-1)?.message).toContain('capacity');expect(s.pool.diagnostics()).toMatchObject({sources:1,consumers:8});expect(s.callbacks).toHaveLength(1);s.pool.dispose();
});
it('settles synchronous subscription failure without leaking ownership or timers',()=>{
 const events:NativeCvdFrame[]=[],feed={subscribeExecutions:()=>{throw Error('Execution owner disposed');}};
 const pool=new NativeCvdSourcePool({current:()=>market,get:()=>({feed,instrument:market})});
 const release=pool.acquire('a',market,request,frame=>events.push(frame));expect(events.at(-1)).toMatchObject({status:'unavailable',message:expect.stringContaining('disposed')});
 release();expect(vi.getTimerCount()).toBe(0);pool.dispose();
});
