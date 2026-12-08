import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {ExecutionAggregationService} from '../src/feed/execution-aggregation-service';
import {ExecutionVwap,type SessionVwapBatch} from '../src/feed/execution-vwap';
import {ExecutionDailyVwapModel} from '../src/indicators/execution-daily-vwap';
import {CandleDomain} from '../src/aggregation/candle-domain';
import {HistoryScheduler} from '../src/feed/history-scheduler';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec,executionFixtureResponse,executionFixtureForUrl,executionFixtureTrades} from './fixtures/execution-aggregation';
const series={venue:'binance',market:'perpetual',interval:'1m',aggregation:spec} as const;
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(NOW);});afterEach(()=>vi.useRealTimers());
function delivery(response=executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'session-vwap'})){
 const batches:SessionVwapBatch[]=[];let serial=0;const owner=new ExecutionVwap(()=>['a'],batch=>batches.push(batch),()=>++serial,()=>++serial);owner.apply(response,()=>++serial,true);owner.status({state:'live',message:'Source observed',lastUpdate:NOW});
 const model=new ExecutionDailyVwapModel();model.apply(batches.at(-1)!);const domain=new CandleDomain(response.aggregation.kind==='time'?'time':'event');domain.setSnapshot(response.candles.map(bar=>({t:bar.openTimeMs,o:Number(bar.open),h:Number(bar.high),l:Number(bar.low),c:Number(bar.close),v:Number(bar.volume),closed:bar.closed,revision:1,aggregationId:bar.id,aggregationCloseMs:bar.closeTimeMs,aggregationLastExecution:bar.lastExecution,...(response.aggregation.kind==='trend-reversal'?{aggregationOrdinal:bar.ordinal}:{aggregationEndMs:bar.bucketEndMs!})})));
 return {batches,owner,model,domain,response,revision:()=>++serial};
}
it('projects tied candle identities and saved price sources without manufacturing elapsed time',()=>{
 const f=delivery(),hlc3=f.model.project(f.domain,'hlc3',f.response.identity),close=f.model.project(f.domain,'close',f.response.identity);
 expect(hlc3.points.map(point=>point.time)).toEqual([1,2]);expect(hlc3.points.map(point=>point.actualTimeMs)).toEqual([NOW-1000,NOW-1000]);expect(hlc3.points.at(-1)!.value).toBe(107);expect(close.points.at(-1)!.value).toBe(109);expect(hlc3.split!.observedSeconds).toBe(0);
 vi.setSystemTime(NOW+86400000);expect(f.model.project(f.domain,'hlc3',f.response.identity)).toEqual(hlc3);expect(f.model.project(f.domain,'hlc3','other').points).toHaveLength(0);
});
it('keeps multiple real UTC days and naked identities inside one logical candle',()=>{
 const day=NOW-12*3600000,next=day+86400000,wide={...spec,continuation:'10000'},trades=executionFixtureTrades().slice(0,2).map((trade,i)=>({...trade,price:String(100+i),quoteNotional:String((100+i)/10),timeMs:next+(i?1000:-1000)}));
 const response=executionFixtureResponse({from:day,to:next+5000,now:next+2000,spec:wide,detail:'session-vwap',trades}),f=delivery(response),plot=f.model.project(f.domain,'hlc3',response.identity);
 expect(plot.points.map(point=>[point.time,point.day,point.breakBefore])).toEqual([[1,day/1000,true],[1,next/1000,true]]);expect(plot.nakedGaps).toHaveLength(1);expect(plot.nakedGaps[0]).toMatchObject({time:1,availableAt:1,actualTimeMs:next-1000,availableAtMs:next});expect(plot.split!.observedSeconds).toBe((response.sessionVwap!.asOfMs-next)/1000);
});
it('stages identity conflicts before replacing chart state and waits for matching price executions',()=>{
 const f=delivery(),before=f.model.project(f.domain,'hlc3',f.response.identity),batch=f.batches[0]!;
 expect(()=>f.model.apply({...batch,snapshot:false,bars:[{...batch.bars[1]!,ordinal:0}]})).toThrow('identity');expect(f.model.project(f.domain,'hlc3',f.response.identity)).toEqual(before);
 const price=f.domain.snapshot();price[1]!.aggregationLastExecution='binance:perpetual:BTCUSDT:agg:3';f.domain.setSnapshot(price);expect(f.model.project(f.domain,'hlc3',f.response.identity).points).toHaveLength(1);
});
it('uses the existing bounded owner, coalesces shared delivery and scopes acknowledgements',async()=>{
 const batches:SessionVwapBatch[]=[],request=vi.fn(async input=>new Response(JSON.stringify(executionFixtureForUrl(input)))),service=new ExecutionAggregationService({emit:event=>{if(event.type==='session-vwap-batch')batches.push(event);},enabled:()=>true,request:request as typeof fetch,scheduler:new HistoryScheduler()});
 const ack=(batch=batches.at(-1)!)=>service.command({type:'session-vwap-ack',id:batch.ids[0]!,generation:batch.generation,batchId:batch.batchId});
 try{service.command({type:'session-vwap-subscribe',id:'a',series});expect(service.command({type:'session-vwap-ack',id:'unrelated',generation:batches[0]!.generation,batchId:batches[0]!.batchId})).toBe(false);ack();service.command({type:'session-vwap-subscribe',id:'b',series:{...series,interval:'5m'}});ack();await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(1);expect(String(request.mock.calls[0]![0])).toContain('detail=session-vwap');const data=batches.at(-1)!;expect(data.bars).toHaveLength(2);expect(data.ids).toEqual(['a','b']);expect(service.diagnostics()).toMatchObject({vwapGroups:1,groups:1,bars:2});
  service.command({type:'session-vwap-unsubscribe',id:'a'});expect(ack(data)).toBe(true);service.command({type:'session-vwap-unsubscribe',id:'b'});await vi.advanceTimersByTimeAsync(1000);expect(request).toHaveBeenCalledTimes(1);
 }finally{service.dispose();}
});
it('refuses unavailable source prefixes explicitly without falling back to chart candles',async()=>{
 const batches:SessionVwapBatch[]=[],request=vi.fn(),service=new ExecutionAggregationService({emit:event=>{if(event.type==='session-vwap-batch')batches.push(event);},enabled:()=>false,request,scheduler:new HistoryScheduler()});
 try{service.command({type:'session-vwap-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(batches.at(-1)!.status.state).toBe('failed');expect(batches.at(-1)!.bars).toEqual([]);expect(request).not.toHaveBeenCalled();}finally{service.dispose();}
});
it('surfaces a bounded upstream coverage reason for genuine execution VWAP failures',async()=>{
 vi.useRealTimers();let resolveFailure!:()=>void;const failedStatus=new Promise<boolean>(resolve=>{const timeout=setTimeout(()=>resolve(false),2000);resolveFailure=()=>{clearTimeout(timeout);resolve(true);};});
 const batches:SessionVwapBatch[]=[],request=vi.fn(async()=>new Response(JSON.stringify({error:'Aggregation execution coverage is incomplete'}),{status:503,headers:{'content-type':'application/json'}})),service=new ExecutionAggregationService({emit:event=>{if(event.type==='session-vwap-batch'){batches.push(event);if(event.status.state==='failed')resolveFailure();}},enabled:()=>true,request,scheduler:new HistoryScheduler()});
 try{
  service.command({type:'session-vwap-subscribe',id:'a',series});const loading=batches.at(-1)!;service.command({type:'session-vwap-ack',id:'a',generation:loading.generation,batchId:loading.batchId});expect(await failedStatus).toBe(true);
  expect(request).toHaveBeenCalledOnce();expect(batches.at(-1)).toMatchObject({status:{state:'failed',message:'Aggregation execution coverage is incomplete'},bars:[],state:null});
 }finally{service.dispose();}
});
