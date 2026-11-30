import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {NativeFootprintService} from '../src/feed/native-footprint-service';
import type {Listing} from '../src/market-identity';
import type {NormalizedExecution} from '../src/feed/footprint';
const m:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',tickSize:.01,status:'active',sector:'Other'};
const series={venue:'lighter' as const,market:'perpetual' as const,interval:'1m' as const,instrument:m};
const base=1800000001000;
const print=(id=1,patch:Partial<NormalizedExecution>={}):NormalizedExecution=>({instrumentId:m.id,venue:'lighter',market:'perpetual',nativeSymbol:'0',base:'ETH',quote:'USD',settlement:'USDC',granularity:'individual-trade',executionId:`${m.id}:trade:${id}`,timeMs:base,eventTimeMs:base,price:100.01,quantity:2.5,priceText:'100.01',quantityText:'2.5',quoteNotionalText:'250.025',side:'buy',...patch});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(base);});afterEach(()=>vi.useRealTimers());
function setup(){
 let current:Listing|null={...m};const callbacks:any[]=[],released=vi.fn(),events:any[]=[];
 const feed={subscribeExecutions:vi.fn((_id:string,callback:any)=>{callbacks.push(callback);callback([],{state:current?'live':'failed',message:current?'Native ready':'Metadata unavailable',lastUpdate:Date.now()},Date.now());return released;})};
 const provider={current:()=>current,get:()=>({feed,instrument:current??m})};const owner=new NativeFootprintService(provider,e=>events.push(e));
 const ack=()=>{const e=events.at(-1);owner.ack(e.key,e.generation,e.batchId);};
 const send=(records:NormalizedExecution[],index=callbacks.length-1,state='live')=>callbacks[index](records,{state,message:state,lastUpdate:Date.now()},Date.now());
 return {owner,events,feed,released,callbacks,ack,send,set:(value:Listing|null)=>{current=value;}};
}
it('shares one exact configuration and publishes native observations without double counting',()=>{
 const s=setup();s.owner.subscribe('a',series,1);s.ack();s.owner.subscribe('b',series,1);s.ack();expect(s.feed.subscribeExecutions).toHaveBeenCalledTimes(1);
 s.send([print()]);s.owner.flush();expect(s.events.at(-1).bars[0]).toMatchObject({instrumentId:m.id,source:'lighter-trade',base:'ETH',quote:'USD',delta:2.5});expect(s.events.at(-1).ids).toEqual(['a','b']);s.ack();s.send([print()]);s.owner.flush();expect(s.owner.diagnostics().entries[0].recent).toBe(1);s.owner.unsubscribe('a');expect(s.released).not.toHaveBeenCalled();s.owner.unsubscribe('b');expect(s.released).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);s.owner.dispose();
});
it('coalesces bounded updates behind one unacknowledged batch and ignores stale ACKs',()=>{
 const s=setup();s.owner.subscribe('a',series,1);const initial=s.events[0];s.send(Array.from({length:1000},(_,i)=>print(i+1,{timeMs:base+i*60000})));s.owner.flush();expect(s.events).toHaveLength(1);expect(s.owner.diagnostics().entries[0]).toMatchObject({bars:300,pending:300,inFlight:true});s.owner.ack(initial.key,initial.generation-1,initial.batchId);expect(s.events).toHaveLength(1);s.ack();expect(s.events.at(-1).bars).toHaveLength(300);expect(s.owner.diagnostics().entries[0].pending).toBe(0);s.owner.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('retains idle observations across reopen and fences the released callback and generation',()=>{
 const s=setup();s.owner.subscribe('a',series,1);s.ack();s.send([print()]);s.owner.flush();const old=s.events.at(-1);s.owner.unsubscribe('a');s.owner.subscribe('a',series,1);const reopened=s.events.at(-1);expect(reopened.generation).not.toBe(old.generation);expect(reopened.bars[0].aggregateRecordCount).toBe(1);s.send([print(2)],0);s.owner.ack(reopened.key,old.generation,old.batchId);expect(s.owner.diagnostics().entries[0].inFlight).toBe(true);s.ack();s.send([print(3)]);s.owner.flush();expect(s.events.at(-1).bars[0]).toMatchObject({aggregateRecordCount:2,coverage:'gapped'});s.owner.dispose();
});
it('does not cancel useful shared work on Retry and keeps failed-source retry bounded',()=>{
 const s=setup(),settle=()=>{for(let i=0;i<8&&s.owner.diagnostics().entries.some(g=>g.inFlight);i++)s.ack();expect(s.owner.diagnostics().entries.every(g=>!g.inFlight)).toBe(true);};
 s.owner.subscribe('a',series,1);s.owner.subscribe('b',series,1);settle();
 s.send([print()]);s.owner.flush();settle();s.owner.retry('a');expect(s.released).not.toHaveBeenCalled();settle();
 vi.advanceTimersByTime(1000);s.send([],0,'failed');s.owner.flush();settle();
 s.owner.retry('a');expect(s.released).toHaveBeenCalledTimes(1);for(let i=0;i<20;i++)s.owner.retry('a');expect(s.callbacks).toHaveLength(2);settle();
 s.send([print(2)],0);s.send([print(),print(3)],1);s.owner.flush();expect(s.events.at(-1).bars[0].aggregateRecordCount).toBe(2);s.owner.dispose();
});
it('recovers current metadata without clearing history and rejects incompatible grid changes',()=>{
 const s=setup();s.set(null);s.owner.subscribe('a',series,1);expect(s.events.at(-1).status.state).toBe('failed');s.ack();s.set({...m});s.owner.catalogueUpdated();s.ack();s.send([print()]);s.owner.flush();s.ack();s.set({...m,tickSize:.1});s.owner.catalogueUpdated();s.send([print(2)]);s.owner.flush();expect(s.events.at(-1).bars[0].aggregateRecordCount).toBe(2);s.ack();s.set({...m,tickSize:.3});s.owner.catalogueUpdated();s.owner.flush();expect(s.events.at(-1).status.state).toBe('failed');expect(s.owner.diagnostics().entries[0].bars).toBe(1);s.owner.dispose();
});
it('holds an integrity barrier across Retry, refresh and additional consumers',()=>{
 const s=setup();s.owner.subscribe('a',series,1);s.ack();s.send([print()]);s.owner.flush();s.ack();s.send([print(1,{quantity:9,quantityText:'9',quoteNotionalText:'900.09'})]);s.owner.flush();expect(s.events.at(-1).status).toMatchObject({state:'failed',coverage:'gapped'});expect(s.events.at(-1).bars[0].aggregateRecordCount).toBe(1);const subscriptions=s.callbacks.length;s.owner.retry('a');s.owner.catalogueUpdated();s.owner.subscribe('b',series,1);expect(s.callbacks).toHaveLength(subscriptions);s.send([print(3)]);expect(s.owner.diagnostics().entries[0].recent).toBe(1);s.owner.dispose();
});
it('evicts only idle configurations at the eight-profile cap and admits a scoped retried request',()=>{
 const s=setup();for(let i=1;i<=8;i++)s.owner.subscribe(String(i),series,i);s.owner.subscribe('9',series,9);expect(s.owner.has('9')).toBe(false);expect(s.events.at(-1).status.state).toBe('failed');s.owner.unsubscribe('1');s.owner.retry('9',series,9);expect(s.owner.has('9')).toBe(true);expect(s.owner.diagnostics().groups).toBe(8);expect(s.released).toHaveBeenCalledTimes(1);s.owner.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('releases a source that fails identity validation synchronously during subscription',()=>{
 const release=vi.fn(),events:any[]=[];
 const feed={subscribeExecutions:vi.fn((_id:string,callback:any)=>{callback([print(1,{nativeSymbol:'1'})],{state:'live',message:'Ready',lastUpdate:base},base);return release;})};
 const owner=new NativeFootprintService({current:()=>({...m}),get:()=>({feed,instrument:{...m}})},event=>events.push(event));
 owner.subscribe('a',series,1);
 expect(events.at(-1).status).toMatchObject({state:'failed'});
 expect(events.at(-1).status.message).toContain('identity mismatch');
 expect(owner.diagnostics().entries[0].bars).toBe(0);
 expect(release).toHaveBeenCalledTimes(1);
 owner.retry('a');owner.catalogueUpdated();expect(feed.subscribeExecutions).toHaveBeenCalledTimes(1);
 owner.dispose();expect(release).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);
});
