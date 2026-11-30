import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {NativeOpenInterestService,type NativeOiEvent,type SharedOiObservation} from '../src/feed/native-open-interest-service';
import {RawOpenInterestHistory} from '../src/feed/raw-open-interest';
import {parseLighterMarketStats} from '../src/feed/lighter-market-stats';
import type {Listing} from '../src/market-identity';
import type {LighterStatsUpdate} from '../src/trading/foundation/lighter-quote-stream';
const now=1796038102896;
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto'};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(now);});afterEach(()=>vi.useRealTimers());
function setup(){let current:Listing|null=market;const callbacks:((u:LighterStatsUpdate)=>void)[]=[],release=vi.fn(),events:NativeOiEvent[]=[],refresh=vi.fn(),history=new RawOpenInterestHistory<SharedOiObservation>();
 const stream={environment:'mainnet' as const,subscribeStats:vi.fn((_m:Listing,callback:(u:LighterStatsUpdate)=>void)=>{callbacks.push(callback);callback({environment:'mainnet',marketId:0,epoch:1,observation:null,connected:false,error:'Connecting to Lighter OI stats'});return release;})};
 const service=new NativeOpenInterestService({current:()=>current,refresh},stream,history,e=>events.push(e));
 const send=(value='10',time=Date.now(),index=callbacks.length-1)=>{const observation=parseLighterMarketStats({type:'update/market_stats',channel:'market_stats:0',timestamp:time,market_stats:{market_id:0,symbol:'ETH',open_interest_usd:value}},market,1,Date.now())!.observation;callbacks[index]!({environment:'mainnet',marketId:0,epoch:1,observation,connected:true,error:null});};
 const ack=(id='a')=>{const e=[...events].reverse().find(e=>e.ids.includes(id))!;service.ack(id,e.generation,e.batchId);};
 return{service,history,events,stream,callbacks,release,refresh,send,ack,set:(m:Listing|null)=>{current=m;}};
}
it('shares source and cache ownership, coalesces behind one ACK and releases consumers independently',()=>{
 const s=setup();s.service.subscribe('a',market);const first=s.events[0]!;s.service.subscribe('b',market);expect(s.stream.subscribeStats).toHaveBeenCalledTimes(1);s.send();vi.setSystemTime(now+1);s.send('11');s.service.flush();expect(s.events.filter(e=>e.ids.includes('a'))).toHaveLength(1);s.service.ack('a',first.generation-1,first.batchId);expect(s.events.filter(e=>e.ids.includes('a'))).toHaveLength(1);s.ack();expect(s.events.at(-1)?.observations.map(r=>r.valueDecimal)).toEqual(['10','11']);
 s.service.unsubscribe('a');expect(s.release).not.toHaveBeenCalled();s.service.unsubscribe('b');expect(s.release).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);expect(s.history.diagnostics().retained).toBe(2);s.service.dispose();
});
it('recovers a saved source after discovery without admitting an unverified profile',()=>{
 const s=setup();s.set(null);s.service.subscribe('a',market);expect(s.stream.subscribeStats).not.toHaveBeenCalled();expect(s.refresh).toHaveBeenCalledTimes(1);s.ack();s.set(market);s.service.catalogueUpdated();expect(s.stream.subscribeStats).toHaveBeenCalledTimes(1);s.ack();s.send();s.service.flush();expect(s.events.at(-1)?.observations[0]).toMatchObject({units:'USD',base:'ETH'});s.service.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('preserves exact conflict barriers across Retry and additional consumers',()=>{
 const s=setup();s.service.subscribe('a',market);s.ack();s.send();s.service.flush();s.ack();s.send('11');s.service.flush();s.ack();expect(s.events.at(-1)?.status).toMatchObject({state:'failed',message:expect.stringContaining('Conflicting')});expect(s.events.at(-1)?.conflicts).toHaveLength(1);const calls=s.stream.subscribeStats.mock.calls.length;s.service.retry('a');s.service.catalogueUpdated();s.service.subscribe('b',market);expect(s.stream.subscribeStats).toHaveBeenCalledTimes(calls);expect(s.history.diagnostics().conflicts).toBe(1);s.service.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('ignores released callbacks and old ACKs after unsubscribe/reopen while retaining bounded observations',()=>{
 const s=setup();s.service.subscribe('a',market);s.ack();s.send();s.service.flush();const old=s.events.at(-1)!;s.service.unsubscribe('a');s.service.subscribe('a',market);const fresh=s.events.at(-1)!;s.send('99',now,0);s.service.ack('a',old.generation,old.batchId);expect(s.events.at(-1)).toBe(fresh);s.ack();vi.setSystemTime(now+1);s.send('11');s.service.flush();expect(s.history.observations(['lighter'],now,now+100).map(r=>r.valueDecimal)).toEqual(['10','11']);s.service.dispose();
});
it('does not cancel useful live work on Retry, bounds repeated clicks, and never starts IO for fixtures or spot',()=>{
 const s=setup();s.service.subscribe('a',market);s.ack();s.send();s.service.flush();s.ack();s.service.retry('a');expect(s.release).not.toHaveBeenCalled();s.service.setEnabled(false);s.service.subscribe('b',market);expect(vi.getTimerCount()).toBe(0);const calls=s.stream.subscribeStats.mock.calls.length;s.service.retry('b');expect(s.stream.subscribeStats).toHaveBeenCalledTimes(calls);s.service.dispose();
 const other=setup();other.service.subscribe('spot',{...market,product:'spot',id:'lighter:spot:2048:',native:'2048',quote:'USDC',settlement:undefined});expect(other.stream.subscribeStats).not.toHaveBeenCalled();expect(other.refresh).not.toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0);other.service.dispose();
});
it('keeps native observations inside the injected cache cap and does not advance history from future publications',()=>{
 const s=setup();s.service.subscribe('a',market);s.ack();for(let i=0;i<2050;i++){vi.setSystemTime(now+i);s.send(String(i));}s.service.flush();expect(s.history.diagnostics().tracked).toBe(2000);expect(s.service.diagnostics().pending).toBe(0);s.ack();expect(s.events.at(-1)?.truncated).toBe(true);
 const before=s.history.diagnostics().retained;s.send('999',Date.now()+1000);s.service.flush();expect(s.history.diagnostics().retained).toBe(before);expect(s.events.at(-1)?.status.state).toBe('stale');s.service.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('exhausts automatic retries, permits a bounded manual recovery, and retains observed history',()=>{
 const s=setup();s.service.subscribe('a',market);s.ack();s.send();s.service.flush();s.ack();
 const fail=()=>s.callbacks.at(-1)!({environment:'mainnet',marketId:0,epoch:1,observation:null,connected:false,terminal:true,error:'Temporary source outage'});
 fail();s.ack();vi.advanceTimersByTime(30000);fail();s.ack();vi.advanceTimersByTime(30000);fail();s.ack();vi.advanceTimersByTime(120000);
 expect(s.stream.subscribeStats).toHaveBeenCalledTimes(3);expect(s.history.diagnostics().retained).toBe(1);expect(vi.getTimerCount()).toBe(0);
 s.service.retry('a');for(let i=0;i<30;i++)s.service.retry('a');expect(s.stream.subscribeStats).toHaveBeenCalledTimes(4);s.ack();s.send('12');s.service.flush();s.ack();expect(s.events.at(-1)?.status.state).toBe('live');expect(s.history.diagnostics().retained).toBe(2);s.service.dispose();expect(vi.getTimerCount()).toBe(0);
});
