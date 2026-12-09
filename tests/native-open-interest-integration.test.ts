import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {StagingRawOpenInterestService} from '../src/feed/staging-raw-open-interest';
import {OpenInterestDataController,openInterestSettings,openInterestNumericPlotKey} from '../src/indicators/open-interest-data';
import {ChartNumericOutputRegistry} from '../src/scripts/output-registry';
import {parseLighterMarketStats} from '../src/feed/lighter-market-stats';
import type {LighterStatsUpdate} from '../src/trading/foundation/lighter-quote-stream';
import type {RawOpenInterestEvent} from '../src/feed/raw-open-interest';
import type {Listing} from '../src/market-identity';
const now=1796038102896;
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto'};
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(now);vi.stubGlobal('document',{hidden:false,addEventListener(){},removeEventListener(){}});});afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
function setup(){const callbacks:{m:Listing;cb:(u:LighterStatsUpdate)=>void}[]=[],events:RawOpenInterestEvent[]=[],released=vi.fn(),request=vi.fn(()=>Promise.reject(Error('Unexpected BTC/history IO')));const listeners=new Map<string,(e:RawOpenInterestEvent)=>void>();
 const stream={environment:'mainnet' as const,subscribeStats:vi.fn((m:Listing,cb:(u:LighterStatsUpdate)=>void)=>{callbacks.push({m,cb});cb({environment:'mainnet',marketId:Number(m.native),epoch:1,observation:null,connected:false,error:'Connecting native OI'});return released;})};
 const service=new StagingRawOpenInterestService(e=>{events.push(e);for(const id of e.ids)listeners.get(id)?.(e);},false,request,Date.now,{provider:{current:m=>m,refresh:vi.fn()},stream});
 const feed={subscribeRawOpenInterest:vi.fn((id:string,r:any,cb:(e:RawOpenInterestEvent)=>void)=>{listeners.set(id,cb);service.subscribe(id,r);return()=>{listeners.delete(id);service.unsubscribe(id);};}),updateRawOpenInterestViewport:vi.fn(),retryRawOpenInterestHistory:vi.fn((id:string)=>service.retryNative(id))};
 const registry=new ChartNumericOutputRegistry('native'),data=new OpenInterestDataController('native','oi',feed as any,registry,{instrument:market},{venue:'lighter',market:'perpetual',interval:'1m',instrument:market},Date.now,{},true);
 const ack=()=>{const e=[...events].reverse().find(e=>e.type==='raw-open-interest-native')!;if(e.type==='raw-open-interest-native')service.nativeAck(e.ids[0]!,e.generation,e.batchId);};
 const send=(value='98404421.392032',index=callbacks.length-1)=>{const {m,cb}=callbacks[index]!,observation=parseLighterMarketStats({type:'update/market_stats',channel:`market_stats:${m.native}`,timestamp:Date.now(),market_stats:{market_id:Number(m.native),symbol:m.base,open_interest_usd:value}},m,1,Date.now())!.observation;cb({environment:'mainnet',marketId:Number(m.native),epoch:1,observation,connected:true,error:null});};
 data.setHostCandles([{t:Math.floor(now/60000)*60000,o:1,h:1,l:1,c:1,v:1,revision:1,closed:false}]);
 return{service,stream,events,released,request,feed,registry,data,ack,send,callbacks};
}
it('projects live native USD notional through the existing OI controller without BTC history or archive calls',async()=>{
 const s=setup();s.data.setViewport(now-3600000,now);s.data.setDataDemand(true);s.ack();s.send();vi.advanceTimersByTime(1000);
 const frame=s.data.viewFrame();expect(frame.lines.get('lighter')?.points.at(-1)).toMatchObject({value:98404421.392032,unit:'USD',sourceTimeQuality:'api-frame-generation-ms'});expect(frame.lines.get('total')?.points.at(-1)?.sourceTimeQuality).toBe('api-frame-generation-ms');
 const outputs=s.registry.outputsForOwner('oi');expect(outputs).toHaveLength(2);expect(outputs.every(o=>o.unit==='USD')).toBe(true);expect(outputs.some(o=>o.plotKey===openInterestNumericPlotKey('total',market))).toBe(true);expect(s.feed.updateRawOpenInterestViewport).not.toHaveBeenCalled();expect(s.request).not.toHaveBeenCalled();expect(s.data.historyRecovery()).toBeUndefined();
 s.service.setEnabled(false);expect(s.service.diagnostics().native?.history.retained).toBe(1);s.data.dispose();s.service.dispose();s.registry.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('samples event candles at their real closes, renders on the ordinal axis and keeps chart-candle outputs explicitly unavailable',()=>{
 const s=setup();const trev={version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'50',reversal:'29'} as const;
 s.data.configure({instrument:market},{venue:'lighter',market:'perpetual',interval:'1m',instrument:market,aggregation:trev});
 s.data.setDataDemand(true);s.ack();s.send();
 const t=Math.floor(now/1000)*1000;
 const candle=(ordinal:number,closeMs:number)=>({t,o:1,h:1,l:1,c:1,v:1,revision:1,closed:true,aggregationId:`event-${ordinal}`,aggregationOrdinal:ordinal,aggregationCloseMs:closeMs,aggregationFirstExecution:`lighter:perpetual:${ordinal+1}`});
 s.data.setHostCandles([candle(0,t+1000),candle(1,t+2000)]);
 vi.advanceTimersByTime(1000);s.ack();s.send('12');vi.advanceTimersByTime(1000);
 const frame=s.data.viewFrame(),points=frame.lines.get('lighter')!.points;
 expect(points).toHaveLength(2);
 expect(points.map(point=>point.axis)).toEqual([1000,2000]);
 expect(points[1]).toMatchObject({time:t,value:12,unit:'USD'});
 const readout=s.data.readoutAt(2000);expect(readout.lines.find(line=>line.id==='lighter')?.value).toBe(12);
 expect(s.registry.outputsForOwner('oi').every(output=>!output.available)).toBe(true);
 s.data.dispose();s.service.dispose();s.registry.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('retains an explicitly configured native source across charts, retargets only explicitly, and fences old callbacks',()=>{
 const s=setup();s.data.setDataDemand(true);s.ack();s.send();vi.advanceTimersByTime(1000);s.ack();const old=s.callbacks[0]!;
 const btc:Listing={...market,id:'lighter:perpetual:1:USDC',native:'1',base:'BTC',name:'BTC'};
 s.data.configure({instrument:market},{venue:'lighter',interval:'1m',instrument:btc});expect(s.feed.subscribeRawOpenInterest).toHaveBeenCalledTimes(1);expect(s.data.settingsSnapshot().instrument?.id).toBe(market.id);
 s.data.configure({instrument:btc},{venue:'lighter',interval:'1m',instrument:btc});expect(s.feed.subscribeRawOpenInterest).toHaveBeenCalledTimes(2);s.ack();const before=s.data.diagnostics().dataRevision;old.cb({environment:'mainnet',marketId:0,epoch:1,observation:null,connected:false,error:'Late old failure'});expect(s.data.diagnostics().dataRevision).toBe(before);
 s.send('12');vi.advanceTimersByTime(1000);expect(s.registry.outputsForOwner('oi').every(o=>o.sourceScope.includes(btc.id))).toBe(true);expect(s.data.viewFrame().lines.get('lighter')?.points.at(-1)?.value).toBe(12);s.data.dispose();s.service.dispose();s.registry.dispose();
});
it('keeps unsupported native/spot settings explicit and does not restore default BTC venues',()=>{
 expect(openInterestSettings({instrument:{...market,product:'spot'}})).toMatchObject({instrument:null,venues:[]});expect(openInterestSettings({instrument:null,venues:['binance']})).toMatchObject({instrument:null,venues:[]});expect(Object.hasOwn(openInterestSettings({}),'instrument')).toBe(false);
});
it('keeps explicit fixtures isolated and resets retained native presentation when fixture mode is selected',()=>{
 const s=setup();s.data.setDataDemand(true);s.ack();s.send();vi.advanceTimersByTime(1000);expect(s.data.diagnostics().retainedObservations).toBe(1);s.service.setFixtureSelected(true);expect(s.data.diagnostics().retainedObservations).toBe(0);const calls=s.stream.subscribeStats.mock.calls.length;
 s.service.subscribe('fixture',{venues:[],instrument:market});expect(s.stream.subscribeStats).toHaveBeenCalledTimes(calls);s.data.dispose();s.service.dispose();s.registry.dispose();expect(vi.getTimerCount()).toBe(0);
});
