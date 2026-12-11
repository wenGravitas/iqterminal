import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {AggregationCapabilities} from '../src/feed/aggregation-capabilities';
import {decodeAggregationCapability,type CapabilityEvent} from '../src/feed/aggregation-capability';
import {HistoryScheduler} from '../src/feed/history-scheduler';
import {aggregationSelection} from '../src/aggregation/selection';
const series={venue:'binance',market:'perpetual',interval:'1m'} as const,source='binance:perpetual:BTCUSDT';
const capability={version:1,reducerVersion:4,enabled:true,source,epoch:'a'.repeat(64),tickSize:'0.1',kinds:['time','trend-reversal'],coverage:{from:1000,through:10000,gaps:0},limits:{requestWindowMs:604800000,candles:500}};
beforeEach(()=>vi.useFakeTimers());afterEach(()=>vi.useRealTimers());
it('validates metadata identity, finite bounds, versions and explicit disabled state',()=>{
 expect(decodeAggregationCapability(capability,source)).toEqual(capability);expect(decodeAggregationCapability({version:1,enabled:false},source)).toBeNull();
 for(const edit of [(v:any)=>v.source='other',(v:any)=>v.reducerVersion=3,(v:any)=>v.epoch='wrong',(v:any)=>v.tickSize='0',(v:any)=>v.tickSize='0.100',(v:any)=>v.coverage.through=0,(v:any)=>v.coverage.gaps=-1,(v:any)=>v.limits.candles=501,(v:any)=>v.limits.requestWindowMs=Infinity,(v:any)=>v.kinds.reverse()]){const bad=structuredClone(capability);edit(bad);expect(()=>decodeAggregationCapability(bad,source)).toThrow();}
});
it('shares demanded metadata, polls only while subscribed and disposes the final timer',async()=>{
 const events:CapabilityEvent[]=[],request=vi.fn(async(_input:RequestInfo|URL)=>Response.json(capability)),owner=new AggregationCapabilities({emit:e=>events.push(e as CapabilityEvent),enabled:()=>true,request,scheduler:new HistoryScheduler()});
 owner.command({type:'aggregation-capabilities-subscribe',id:'a',series});owner.command({type:'aggregation-capabilities-subscribe',id:'b',series:{...series,interval:'5m'}});await vi.advanceTimersByTimeAsync(1);expect(request).toHaveBeenCalledTimes(1);expect(request.mock.calls[0]?.[0]).toBe('/market-data/v2/history/aggregation/capabilities?market=perpetual&capabilityVersion=2');expect(events.at(-1)).toMatchObject({state:'ready',ids:['a','b']});
 owner.command({type:'aggregation-capabilities-unsubscribe',id:'a'});await vi.advanceTimersByTimeAsync(30000);expect(request).toHaveBeenCalledTimes(2);expect(events.at(-1)?.ids).toEqual(['b']);owner.dispose();await vi.advanceTimersByTimeAsync(60000);expect(request).toHaveBeenCalledTimes(2);
});
it('clears disabled capability and refreshes a selected fixture explicitly',async()=>{
 let value:any=capability;const events:CapabilityEvent[]=[],owner=new AggregationCapabilities({emit:e=>events.push(e as CapabilityEvent),enabled:()=>true,request:async()=>Response.json(value),scheduler:new HistoryScheduler()});
 owner.command({type:'aggregation-capabilities-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(owner.forSeries(series)).not.toBeNull();value={version:1,enabled:false};await vi.advanceTimersByTimeAsync(30000);expect(events.at(-1)).toMatchObject({state:'unavailable',capability:null});
 value=capability;owner.refresh();await vi.advanceTimersByTimeAsync(1);expect(events.at(-1)?.state).toBe('ready');owner.command({type:'online',online:false});expect(events.at(-1)?.capability).toBeNull();owner.dispose();
});
it('does not acquire unsupported or disabled sources',async()=>{
 const request=vi.fn(async(_input:RequestInfo|URL)=>Response.json(capability)),events:CapabilityEvent[]=[],owner=new AggregationCapabilities({emit:e=>events.push(e as CapabilityEvent),enabled:()=>false,request,scheduler:new HistoryScheduler()});
 owner.command({type:'aggregation-capabilities-subscribe',id:'a',series:{...series,venue:'hyperliquid'}});owner.command({type:'aggregation-capabilities-subscribe',id:'b',series});await vi.advanceTimersByTimeAsync(1);expect(request).not.toHaveBeenCalled();expect(events.at(-1)?.state).toBe('unavailable');owner.dispose();
});
it('permits real-source seconds and TRev without changing display type or inventing native candles',()=>{
 const cap=decodeAggregationCapability(capability,source)!,spec={version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'} as const;
 expect(aggregationSelection(series,spec,cap)).toMatchObject({series:{aggregation:spec,interval:'1m'},plan:{kind:'trades'}});expect(aggregationSelection(series,{version:1,kind:'time',period:7,unit:'second'},cap)).toMatchObject({plan:{kind:'trades'}});
 expect(aggregationSelection({...series,venue:'hyperliquid'},spec,cap)).toHaveProperty('unavailable');expect(aggregationSelection(series,spec,{...cap,coverage:{...cap.coverage,through:null}})).toHaveProperty('unavailable');
});
it('aborts an active metadata request when its final consumer leaves',async()=>{
 let signal:AbortSignal|undefined;const events:CapabilityEvent[]=[],owner=new AggregationCapabilities({emit:e=>events.push(e as CapabilityEvent),enabled:()=>true,scheduler:new HistoryScheduler(),request:async(_input,init)=>{signal=init!.signal as AbortSignal;return new Promise<Response>((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(signal!.reason),{once:true}));}});
 owner.command({type:'aggregation-capabilities-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(signal?.aborted).toBe(false);owner.command({type:'aggregation-capabilities-unsubscribe',id:'a'});await vi.advanceTimersByTimeAsync(1);expect(signal?.aborted).toBe(true);expect(events.filter(e=>e.state==='ready')).toHaveLength(0);owner.dispose();
});

it('decodes the explicitly requested v2 capability with negotiated details and leaves v1 bytes unchanged',()=>{
 const v2={...capability,version:2,details:['candles','footprint','trade-size','session-vwap'],wireVersions:[4,5,6]};
 expect(decodeAggregationCapability(v2,source)).toEqual(v2);
 expect(decodeAggregationCapability({...capability,version:2,details:['candles','footprint','trade-size']},source)).toMatchObject({version:2,details:['candles','footprint','trade-size']});
 expect(()=>decodeAggregationCapability({...v2,details:['candles','candles']},source)).toThrow(/detail/);
 expect(()=>decodeAggregationCapability({...v2,details:[]},source)).toThrow(/detail/);
 expect(()=>decodeAggregationCapability({...v2,details:['unknown']},source)).toThrow(/detail/);
 expect(decodeAggregationCapability(capability,source)).toEqual(capability);
 // A version-1 object carrying the new field is rejected, proving the default shape is unchanged.
 expect(()=>decodeAggregationCapability({...capability,details:['session-vwap']},source)).toThrow();
});
it('falls back once to v1 when an old server rejects the capabilityVersion query',async()=>{
 const events:CapabilityEvent[]=[],request=vi.fn(async(input:RequestInfo|URL)=>{const url=String(input);if(url.includes('capabilityVersion=2'))return new Response(JSON.stringify({error:'Invalid aggregation capability market'}),{status:400,headers:{'content-type':'application/json'}});return Response.json(capability);});
 const owner=new AggregationCapabilities({emit:e=>events.push(e as CapabilityEvent),enabled:()=>true,request,scheduler:new HistoryScheduler()});
 owner.command({type:'aggregation-capabilities-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);
 expect(request).toHaveBeenCalledTimes(2);expect(String(request.mock.calls[0]?.[0])).toContain('capabilityVersion=2');expect(String(request.mock.calls[1]?.[0])).not.toContain('capabilityVersion');expect(owner.forSeries(series)).toEqual(capability);expect(events.at(-1)?.state).toBe('ready');owner.dispose();
});
it('does not mask malformed v2 or network failure as a v1 fallback',async()=>{
 const malformed=vi.fn(async()=>new Response('not-json',{status:200,headers:{'content-type':'application/json'}}));
 let owner=new AggregationCapabilities({emit:()=>{},enabled:()=>true,request:malformed,scheduler:new HistoryScheduler()});
 owner.command({type:'aggregation-capabilities-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(malformed).toHaveBeenCalledTimes(1);expect(owner.forSeries(series)).toBeNull();owner.dispose();
 const network=vi.fn(async()=>{throw new TypeError('fetch failed');});
 owner=new AggregationCapabilities({emit:()=>{},enabled:()=>true,request:network,scheduler:new HistoryScheduler()});
 owner.command({type:'aggregation-capabilities-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);expect(network).toHaveBeenCalledTimes(1);expect(owner.forSeries(series)).toBeNull();owner.dispose();
});
it('does not downgrade the negotiated contract for unrelated client errors (401/403/other 4xx)',async()=>{
 for(const [status,message] of [[401,'Unauthorized'],[403,'Unauthorized'],[400,'Invalid aggregation request'],[401,'Unsupported aggregation capability version'],[403,'Invalid aggregation capability market']] as const){
  const events:CapabilityEvent[]=[],request=vi.fn(async(_input:RequestInfo|URL)=>new Response(JSON.stringify({error:message}),{status,headers:{'content-type':'application/json'}}));
  const owner=new AggregationCapabilities({emit:e=>events.push(e as CapabilityEvent),enabled:()=>true,request,scheduler:new HistoryScheduler()});
  owner.command({type:'aggregation-capabilities-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(1);expect(owner.forSeries(series)).toBeNull();expect(events.at(-1)?.state).toBe('unavailable');owner.dispose();
 }
});
it('falls back once to v1 on an explicit unsupported-version refusal',async()=>{
 const events:CapabilityEvent[]=[],request=vi.fn(async(input:RequestInfo|URL)=>{const url=String(input);if(url.includes('capabilityVersion=2'))return new Response(JSON.stringify({error:'Unsupported aggregation capability version'}),{status:400,headers:{'content-type':'application/json'}});return Response.json(capability);});
 const owner=new AggregationCapabilities({emit:e=>events.push(e as CapabilityEvent),enabled:()=>true,request,scheduler:new HistoryScheduler()});
 owner.command({type:'aggregation-capabilities-subscribe',id:'a',series});await vi.advanceTimersByTimeAsync(1);
 expect(request).toHaveBeenCalledTimes(2);expect(String(request.mock.calls[0]?.[0])).toContain('capabilityVersion=2');expect(String(request.mock.calls[1]?.[0])).not.toContain('capabilityVersion');expect(owner.forSeries(series)).toEqual(capability);expect(events.at(-1)?.state).toBe('ready');owner.dispose();
});
