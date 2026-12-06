import {afterEach,expect,it,vi} from 'vitest';
import {FeedClient} from '../src/feed/client';
import {keyOf} from '../src/feed/protocol';
class WorkerMock {static current:WorkerMock;messages:any[]=[];onmessage:((event:any)=>void)|null=null;constructor(){WorkerMock.current=this;}postMessage(command:any){this.messages.push(command);}terminate(){}}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it('uses source status for aggregated history receipts while preserving native live heartbeat behavior',()=>{
 vi.useFakeTimers();vi.setSystemTime(5000);vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.current,series={venue:'binance',market:'perpetual',interval:'1m',aggregation:{version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'}} as const,callback=vi.fn();
 try{
  const release=client.subscribe('panel',series,callback),id=worker.messages.at(-1)!.id,key=keyOf(series),receive=(event:any)=>worker.onmessage!({data:{key,ids:[id],...event}}),observed=()=>client.feedStatusSnapshot().find(s=>s.kind==='candles')!;
  receive({type:'status',status:{state:'live',message:'Observed source',lastUpdate:1000}});
  for(const type of ['snapshot','patch'])receive({type,candles:[],aggregationDomain:'derived-domain'});
  receive({type:'aggregation-history',aggregationDomain:'derived-domain',beforeFirstExecution:'binance:perpetual:BTCUSDT:agg:1',state:'loading',loadedCandles:0,retryable:false});
  expect(observed().lastUpdate).toBe(1000);expect(observed().state).toBe('live');expect(callback).toHaveBeenCalledTimes(4);
  receive({type:'status',status:{state:'stale',message:'Source interrupted',lastUpdate:1000}});receive({type:'patch',candles:[],aggregationDomain:'derived-domain'});expect(observed()).toMatchObject({state:'stale',lastUpdate:1000});
  receive({type:'status',status:{state:'live',message:'Reconciled source',lastUpdate:4000}});expect(observed().lastUpdate).toBe(4000);release();
  const native={venue:'binance',market:'perpetual',interval:'1m'} as const;client.subscribe('panel',native,()=>{});const token=worker.messages.at(-1)!.id,nativeKey=keyOf(native),send=(event:any)=>worker.onmessage!({data:{key:nativeKey,ids:[token],...event}});
  send({type:'status',status:{state:'live',message:'Native source',lastUpdate:4000}});send({type:'patch',candles:[],nativeVersion:{stream:1,request:0}});expect(observed().lastUpdate).toBe(4000);send({type:'patch',candles:[]});expect(observed().lastUpdate).toBe(5000);
 }finally{client.dispose();}
});
