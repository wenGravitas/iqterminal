import {it,expect,vi,afterEach} from 'vitest';
import {CvdDataController} from '../src/indicators/cvd-data';
import {OpenInterestDataController} from '../src/indicators/open-interest-data';
import {ChartNumericOutputRegistry} from '../src/scripts/output-registry';
afterEach(()=>vi.unstubAllGlobals());
it('OI retry targets the current subscription, retains history, bounds clicks and explains capacity',()=>{
 vi.stubGlobal('document',{hidden:false,addEventListener(){},removeEventListener(){}});let receive!:(e:any)=>void,now=1800000000000;
 const feed={subscribeRawOpenInterest:vi.fn((_id:any,_request:any,cb:any)=>{receive=cb;return ()=>{};}),updateRawOpenInterestViewport:vi.fn(),retryRawOpenInterestHistory:vi.fn()};
 const registry=new ChartNumericOutputRegistry('review'),data=new OpenInterestDataController('review','oi',feed as any,registry,{}, {venue:'binance',interval:'1m'},()=>now,{},true),range={from:now-3600000,to:now,venues:['binance']};
 try{data.setViewport(range.from,range.to);data.setDataDemand(true);const unavailable=()=>receive({type:'raw-open-interest-history-status',ids:[],range,state:'unavailable',reason:'retry-budget'});unavailable();
 const obsolete=data.historyRecovery()!.run!;data.setHostVisible(false);data.setHostVisible(true);obsolete();expect(feed.retryRawOpenInterestHistory).not.toHaveBeenCalled();
 unavailable();const action=data.historyRecovery()!.run!;for(let i=0;i<10;i++)action();expect(feed.retryRawOpenInterestHistory).toHaveBeenCalledExactlyOnceWith('raw-open-interest:review:oi');expect(data.historyRecovery()?.loading).toBe(true);expect(data.historyRecovery()?.run).toBeUndefined();
 now+=2000;unavailable();expect(data.historyRecovery()?.run).toBeTypeOf('function');receive({type:'raw-open-interest-history-status',ids:[],range,state:'partial',reason:'capacity'});expect(data.historyRecovery()?.run).toBeUndefined();expect(data.historyRecovery()?.message).toContain('Narrow');
 data.dispose();action();expect(feed.retryRawOpenInterestHistory).toHaveBeenCalledTimes(1);
 }finally{data.dispose();registry.dispose();}
});
it('CVD retry survives unchanged failures and refuses stale actions after reconfiguration',()=>{
 let receive!:(e:any)=>void,now=1800000000000;const feed={tieredCvdEnabled:()=>true,setCvdViewport:vi.fn(),retryCvd:vi.fn(),subscribeCvd:vi.fn((_id:any,_request:any,cb:any)=>{receive=cb;return ()=>{};})};
 const registry=new ChartNumericOutputRegistry('review'),data=new CvdDataController('review','cvd',feed as any,registry,{sources:['binance:spot']},{venue:'binance',interval:'1m'},()=>now);
 const event={type:'cvd-batch',ids:[],generation:1,batchId:1,series:[{source:'binance:spot',points:[],snapshot:true,removeBefore:now-60000,coverage:{from:now-60000,to:now,gaps:[]},status:'stale',message:'Origin unavailable',asOf:now}]};
 try{data.setDataDemand(true);receive(event);const action=data.historyRecovery()!.run!;for(let i=0;i<10;i++)action();expect(feed.retryCvd).toHaveBeenCalledExactlyOnceWith('cvd:review:cvd');expect(data.historyRecovery()?.loading).toBe(true);
 now+=2000;receive(event);expect(data.historyRecovery()?.loading).toBe(false);const obsolete=data.historyRecovery()!.run!;data.configure({sources:['bybit:perpetual']},{venue:'binance',interval:'1m'});obsolete();expect(feed.retryCvd).toHaveBeenCalledTimes(1);data.dispose();action();expect(feed.retryCvd).toHaveBeenCalledTimes(1);
 }finally{data.dispose();registry.dispose();}
});
