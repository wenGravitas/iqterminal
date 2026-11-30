import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {CvdService} from '../src/feed/cvd-service';
import {TieredCvdService} from '../src/feed/cvd-tiered-service';
import {CvdHistoryOwner} from '../src/feed/cvd-history-owner';
import {NativeCvdSourcePool} from '../src/feed/native-cvd-source';
import {cvdSettings,cvdUnit,cvdIncluded,type CvdEvent} from '../src/feed/cvd';
import {CvdPlotModel} from '../src/chart/cvd-model';
import {CvdDataController} from '../src/indicators/cvd-data';
import {ChartNumericOutputRegistry} from '../src/scripts/output-registry';
import type {Listing} from '../src/market-identity';
import type {NormalizedExecution} from '../src/feed/footprint';
import type {ExecutionConsumer} from '../src/feed/bybit-service';
const now=1800000001000;
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto'};
const request={sources:[],nativeInstruments:[market],anchor:'continuous' as const,origin:now-1000,custom:0};
const trade=(id=1,time=now):NormalizedExecution=>({instrumentId:market.id,venue:'lighter',market:'perpetual',nativeSymbol:'0',base:'ETH',quote:'USD',settlement:'USDC',granularity:'individual-trade',executionId:`${market.id}:trade:${id}`,timeMs:time,eventTimeMs:time,price:10,quantity:.1,priceText:'10',quantityText:'0.1',quoteNotionalText:'1',side:'buy'});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(now);});afterEach(()=>vi.useRealTimers());
it.each(['normal','tiered'] as const)('%s CVD uses shared native observations with ACK fencing and no BTC history access',async mode=>{
 const callbacks:ExecutionConsumer[]=[],release=vi.fn(),events:CvdEvent[]=[],fetcher=vi.fn(()=>Promise.reject(Error('Unexpected history IO')));
 const feed={subscribeExecutions:vi.fn((_id:string,cb:ExecutionConsumer)=>{callbacks.push(cb);cb([],{state:'live',message:'Ready',lastUpdate:now},now);return release;})};
 const pool=new NativeCvdSourcePool({current:m=>m,get:m=>({instrument:m,feed})}),owner=new CvdHistoryOwner(false),read=vi.spyOn(owner,'read');
 const service=mode==='normal'?new CvdService({},e=>events.push(e),true,fetcher,Date.now,pool):new TieredCvdService(owner,e=>events.push(e),Date.now,()=>performance.now(),pool);
 service.subscribe('a',request);const first=events[0]!;expect(first.series[0]?.source).toBe(market.id);
 callbacks[0]!([trade()],{state:'live',message:'Ready',lastUpdate:now},now);pool.flush();vi.setSystemTime(now+60000);callbacks[0]!([trade(2,now+60000)],{state:'live',message:'Ready',lastUpdate:now+60000},now);pool.flush();expect(events).toHaveLength(1);
 service.ack('a',first.generation-1,first.batchId);expect(events).toHaveLength(1);service.ack('a',first.generation,first.batchId);
 expect(events.at(-1)?.series[0]).toMatchObject({source:market.id,instrument:{base:'ETH',quote:'USD'},points:[{baseText:'0.1'},{baseText:'0.2'}]});expect(fetcher).not.toHaveBeenCalled();expect(read).not.toHaveBeenCalled();
 const admitted=events.at(-1)!;service.ack('a',admitted.generation,admitted.batchId);service.setOnline(false);expect(events.at(-1)?.series[0]).toMatchObject({status:'stale'});
 service.setOnline(true);
 service.subscribe('b',request);expect(feed.subscribeExecutions).toHaveBeenCalledTimes(1);service.unsubscribe('a');expect(release).not.toHaveBeenCalled();service.unsubscribe('b');expect(release).toHaveBeenCalledTimes(1);
 service.dispose();pool.dispose();await owner.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('shares the incumbent three-source budget across native and legacy CVD and retries only rejected ownership',()=>{
 const events:CvdEvent[]=[],feed={subscribeExecutions:vi.fn(()=>()=>{})};
 const pool=new NativeCvdSourcePool({current:m=>m,get:m=>({instrument:m,feed})});const service=new CvdService({},e=>events.push(e),false,undefined,Date.now,pool);
 service.subscribe('legacy',{...request,nativeInstruments:[],sources:['binance:spot','binance:perpetual']});service.subscribe('native',request);
 const second={...market,native:'1',id:'lighter:perpetual:1:USDC'};service.subscribe('other',{...request,nativeInstruments:[second]});
 expect(feed.subscribeExecutions).toHaveBeenCalledTimes(1);expect(events.at(-1)?.series[0]).toMatchObject({source:second.id,status:'unavailable'});
 service.unsubscribe('legacy');service.retry('other');expect(feed.subscribeExecutions).toHaveBeenCalledTimes(2);for(let i=0;i<30;i++)service.retry('other');expect(feed.subscribeExecutions).toHaveBeenCalledTimes(2);
 service.dispose();pool.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('never starts native public IO under explicit fixtures or on an ordinary legacy request',()=>{
 const feed={subscribeExecutions:vi.fn(()=>()=>{})},pool=new NativeCvdSourcePool({current:m=>m,get:m=>({instrument:m,feed})}),events:CvdEvent[]=[];
 const service=new CvdService({},e=>events.push(e),false,undefined,Date.now,pool);service.setFixture(true);service.subscribe('a',request);expect(events.at(-1)?.series[0]?.status).toBe('unavailable');expect(feed.subscribeExecutions).not.toHaveBeenCalled();
 service.subscribe('b',{...request,nativeInstruments:[],sources:['binance:spot']});expect(feed.subscribeExecutions).not.toHaveBeenCalled();service.dispose();pool.dispose();
});
it('keeps native identity/units through settings restore and refuses implicit asset or stablecoin conversion',()=>{
 const settings=cvdSettings(request);expect(cvdIncluded(settings)).toEqual([market.id]);expect(cvdUnit(settings,'btc')).toBe('ETH');expect(cvdUnit(settings,'usdt')).toBe('USD');
 const model=new CvdPlotModel();model.update({source:market.id as `lighter:${string}`,instrument:market,points:[{time:now-1000+60000,period:now-1000,base:1,quote:10,baseText:'1',quoteText:'10',observed:true,available:true,partial:true,reset:true}],snapshot:true,removeBefore:0,coverage:{from:now,to:now+1,gaps:[]},status:'live',message:'Session only',asOf:now});
 model.derive(settings,'btc');expect(model.lines.get(market.id)?.name).toContain('ETH/USD');expect(model.lines.get('total')?.points[0]?.value).toBe(1);
 const mixed=cvdSettings({...request,sources:['binance:perpetual']});expect(cvdUnit(mixed,'btc')).toBeUndefined();expect(cvdUnit(mixed,'usdt')).toBeUndefined();model.derive(mixed,'usdt');expect(model.lines.get('total')?.points[0]?.value).toBeNull();
 const outputs=model.projectNumericOutputs(settings,[{t:now-1000,o:10,h:10,l:10,c:10,v:1,revision:1,closed:false}],60000,now);expect(new Set(outputs.map(o=>o.unit))).toEqual(new Set(['ETH','USD']));expect(outputs.every(o=>!o.title.includes('BTC')&&!o.title.includes('USDT'))).toBe(true);
});
it('keeps an explicitly selected native source fixed across charts and preserves the legacy non-BTC capability gate',()=>{
 let receive!:(event:CvdEvent)=>void;const release=vi.fn(),feed={tieredCvdEnabled:()=>false,subscribeCvd:vi.fn((_id:string,_request:unknown,callback:(e:CvdEvent)=>void)=>{receive=callback;return release;})};
 const registry=new ChartNumericOutputRegistry('native'),data=new CvdDataController('native','cvd',feed as any,registry,request,{venue:'lighter',market:'perpetual',interval:'1m',instrument:market},()=>now);
 data.setDataDemand(true);expect(data.historyRecovery()?.loading).toBe(true);receive({type:'cvd-batch',ids:[],generation:1,batchId:1,series:[{source:market.id as `lighter:${string}`,instrument:market,points:[],snapshot:true,removeBefore:0,coverage:{from:now,to:now,gaps:[]},status:'live',message:'Session observations only',asOf:now}]});expect(data.historyRecovery()).toBeUndefined();
 const eth:Listing={...market,venue:'binance',native:'ETHUSDT',id:'binance:perpetual:ETHUSDT:USDT',quote:'USDT',settlement:'USDT'};
 data.configure(request,{venue:'binance',interval:'1m',instrument:eth});expect(feed.subscribeCvd).toHaveBeenCalledTimes(1);expect(data.settingsSnapshot().nativeInstruments?.[0]?.id).toBe(market.id);expect(data.model.sources.has(market.id)).toBe(true);
 data.configure({sources:['binance:perpetual']},{venue:'binance',interval:'1m',instrument:eth});expect(release).toHaveBeenCalledTimes(1);expect(feed.subscribeCvd).toHaveBeenCalledTimes(1);
 data.configure({sources:['binance:perpetual']},{venue:'binance',interval:'1m'});expect(feed.subscribeCvd).toHaveBeenCalledTimes(2);data.dispose();registry.dispose();
});
it('does not resubscribe legacy collection when an empty native selection is added to cosmetic settings',()=>{
 const feed={subscribeCvd:vi.fn(()=>()=>{})},registry=new ChartNumericOutputRegistry('legacy'),series={venue:'binance' as const,interval:'1m' as const};
 const data=new CvdDataController('legacy','cvd',feed as any,registry,{},series,()=>now);data.setDataDemand(true);data.configure({...cvdSettings({},now),nativeInstruments:[]},series);expect(feed.subscribeCvd).toHaveBeenCalledTimes(1);data.dispose();registry.dispose();
});
