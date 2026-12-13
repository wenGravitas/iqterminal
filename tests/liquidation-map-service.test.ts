import {test,expect,vi,afterEach} from 'vitest';
import {LiquidationMapService} from '../src/feed/liquidation-map-service';
import {mapSettings} from '../src/liquidation-map/model';
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();vi.restoreAllMocks();});
const at=1800000000000;
const column=(time:number)=>({at:time,availableAt:time,revision:time,cells:[],quality:[]});
function setup(){vi.useFakeTimers();vi.setSystemTime(at+3600000);vi.stubEnv('VITE_DATA_MODE','staging');const service=new LiquidationMapService(()=>{});const requests:URL[]=[];vi.stubGlobal('fetch',vi.fn(async(input:string)=>{const url=new URL(input,'http://localhost');requests.push(url);const from=Number(url.searchParams.get('from')),to=Number(url.searchParams.get('to'));return new Response(JSON.stringify({version:1,semantics:'conditional-exposure',from,to,resolution:10000,priceWidth:100,columns:[column(from+1)],sources:[],head:10,next:null,asOf:Date.now()}));}));const client=(from:number,to:number)=>({from,to,settings:mapSettings({resolution:10000,lookback:60000}),pending:false,dirty:true});return{service,requests,client};}
test('overlapping navigation fetches only missing coverage and reuses warm visual-filter reads',async()=>{
 const {service,requests,client}=setup();try{
  await (service as any).read(client(at,at+60000));
  const overlap=await (service as any).read(client(at+20000,at+80000));expect(overlap.columns[0].availableAt).toBe(at+1);
  expect(requests).toHaveLength(2);
  expect(requests[1].searchParams.get('from')).toBe(String(at+60000));
  expect(requests[1].searchParams.get('to')).toBe(String(at+80000));
  await (service as any).read({...client(at+20000,at+80000),settings:mapSettings({resolution:10000,lookback:60000,opacity:.2})});
  expect(requests).toHaveLength(2);
 }finally{service.dispose();}
});
test('cursor reset discards obsolete cached history and reacquires a bounded snapshot',async()=>{
 const {service,client}=setup();try{
  await (service as any).read(client(at,at+60000));vi.setSystemTime(at+3611000);
  const fetcher=vi.mocked(fetch);fetcher.mockResolvedValueOnce(new Response('{}',{status:409}));
  const result=await (service as any).read(client(at,at+60000));
  expect(result.columns).toHaveLength(1);expect(result.generation).toBe(1);
  const url=new URL(String(fetcher.mock.calls.at(-1)![0]),'http://localhost');expect(url.searchParams.get('after')).toBe('0');expect(url.searchParams.has('head')).toBe(false);
 }finally{service.dispose();}
});
test('rapid viewport updates keep one pending request and its original grid metadata',async()=>{
 const {service,client}=setup();let resolve!:(r:Response)=>void;
 const fetcher=vi.fn(()=>new Promise<Response>(r=>{resolve=r;}));vi.stubGlobal('fetch',fetcher);
 service.subscribe('one',at,at+60000,client(at,at+60000).settings);
 const task=[...(service as any).flights.values()][0] as Promise<any>;
 for(let n=0;n<50;n++)service.subscribe('one',at+n*100,at+60000+n*100,mapSettings({resolution:10000,lookback:60000,priceWidth:250}));
 expect(fetcher).toHaveBeenCalledTimes(1);
 service.dispose();resolve(new Response(JSON.stringify({version:1,semantics:'conditional-exposure',from:at,to:at+60000,resolution:10000,priceWidth:100,columns:[],sources:[],head:1,next:null,asOf:Date.now()})));
 if(import.meta.env.VITE_SHARED_DEMAND==='1'){
  expect(new URL(String(vi.mocked(fetch).mock.calls[0][0]),'http://local').searchParams.get('priceWidth')).toBe('100');
  await expect(task).rejects.toMatchObject({name:'AbortError'});
 }else expect((await task).priceWidth).toBe(100);
 expect((service as any).cache.size).toBe(0);
});

test('dense real-shaped history switches to bounded as-of time LOD and reuses it on warm reopen',async()=>{
 const {service,client}=setup(),settings=mapSettings({resolution:60000,lookback:4*3600000});
 const cell={low:50000,high:50100,quantity:1,side:'long',venue:'bybit',kind:'estimated',scenario:'scenario-test',leverage:10,quote:'USDT',nativePrice:50050,modelVersion:'test',riskVersion:'test'};
 const cells=Array.from({length:6000},()=>cell),resolutions:number[]=[];
 vi.stubGlobal('fetch',vi.fn(async(input:string)=>{const u=new URL(input,'http://localhost'),resolution=Number(u.searchParams.get('resolution')),from=Number(u.searchParams.get('from')),to=Number(u.searchParams.get('to'));resolutions.push(resolution);
  const after=Number(u.searchParams.get('after')),dense=resolution<480000;
  const columns=Array.from({length:dense?2:1},(_,i)=>({...column(from+(i+(after?2:0))*resolution+1),cells}));
  return new Response(JSON.stringify({version:1,semantics:'conditional-exposure',from,to,resolution,priceWidth:100,columns,sources:[],head:10,next:dense&&after===0?5:null,asOf:Date.now()}));
 }));
 try{
  const request={...client(at-3*3600000,at+3600000),settings};
  const payload=await (service as any).read(request);
  expect(payload.resolution).toBeGreaterThanOrEqual(480000);
  expect(resolutions.length).toBeGreaterThan(1);
  expect(payload.columns).toHaveLength(1);expect(payload.columns[0].cells).toHaveLength(6000);
  expect(JSON.stringify(payload).length*2).toBeLessThanOrEqual(8*1024*1024);
  const before=resolutions.length;const warm=await (service as any).read({...request,settings:{...settings,opacity:.2}});
  expect(warm.resolution).toBe(payload.resolution);expect(resolutions).toHaveLength(before);
  expect((service as any).cacheBytes).toBeLessThanOrEqual(32*1024*1024);
 }finally{service.dispose();}
});

test('mandatory retirement boundaries use bounded local price LOD without restarting the transfer',async()=>{
 const {service,client}=setup(),settings=mapSettings({resolution:60000,lookback:4*3600000}),widths:number[]=[];
 const cell={low:50000,high:50100,quantity:1,side:'long',venue:'bybit',kind:'estimated',scenario:'test',leverage:10,quote:'USDT',nativePrice:50050,modelVersion:'v4',riskVersion:'test'};
 vi.stubGlobal('fetch',vi.fn(async(input:string)=>{const u=new URL(input,'http://localhost'),width=Number(u.searchParams.get('priceWidth')),from=Number(u.searchParams.get('from')),to=Number(u.searchParams.get('to')),resolution=Number(u.searchParams.get('resolution')),after=Number(u.searchParams.get('after'));widths.push(width);
 const cells=Array.from({length:35000},(_,i)=>{const low=50000+Math.floor(i/36)*100;return{...cell,scenario:'s'+i%36,low,high:low+100,nativePrice:low+50+(after?.1:0)};});
 const columns=after?[{...column(from+200001),cells}]:[{...column(from+1),validUntil:from+50001,cells},{...column(from+50001),cells:[]},{...column(from+150001),cells:[]}];
 return new Response(JSON.stringify({version:1,historyVersion:2,semantics:'conditional-exposure',from,to,resolution,priceWidth:width,columns,sources:[],head:10,next:after?null:5,asOf:Date.now()}));
 }));
 try{const request={...client(at-3*3600000,at+3600000),settings},payload=await(service as any).read(request);expect(payload.priceWidth).toBe(200);expect(payload.columns).toHaveLength(4);expect(payload.columns[0].validUntil).toBe(payload.from+50001);expect(widths).toEqual([100,100]);expect(payload.columns[0].cells.reduce((n:number,c:any)=>n+c.quantity,0)).toBe(35000);expect(payload.columns[3].cells.reduce((n:number,c:any)=>n+c.quantity,0)).toBe(35000);
 const count=widths.length;const warm=await(service as any).read({...request,settings:{...settings,opacity:.2}});expect(warm.priceWidth).toBe(200);expect(widths).toHaveLength(count);expect((service as any).cacheBytes).toBeLessThanOrEqual(32*1024*1024);
 }finally{service.dispose();}
});


test('seven-day lookback stays inside the server range limit after tile alignment',async()=>{
 const {service,requests,client}=setup();
 try{
  const to=at+3599123,lookback=7*86400000;
  await(service as any).read({...client(to-lookback,to),settings:mapSettings({lookback})});
  expect(requests.length).toBeGreaterThan(0);
  expect(Number(requests[0].searchParams.get('from'))).toBeLessThanOrEqual(to-lookback);
  expect(Number(requests.at(-1)!.searchParams.get('to'))).toBeGreaterThanOrEqual(to);
  for(const url of requests){
   const from=Number(url.searchParams.get('from')),end=Number(url.searchParams.get('to')),resolution=Number(url.searchParams.get('resolution'));
   expect(end-from).toBeLessThanOrEqual(lookback);
   expect(from%resolution).toBe(0);expect(end%resolution).toBe(0);

  }
 }finally{service.dispose();}
});


test('empty, nonfinite and future-only viewports never issue map requests',async()=>{
 const {service,client,requests}=setup();
 try{
  for(const [from,to] of [[0,0],[at+1000,at],[NaN,at],[at,NaN],[at+7200000,at+10800000]]){
   await expect((service as any).read(client(from,to))).rejects.toThrow('No recorded Liquidation Map time range');
  }
  expect(requests).toHaveLength(0);
  const payload=await(service as any).read(client(at,at+60000));
  expect(payload.columns.length).toBeGreaterThan(0);expect(requests).toHaveLength(1);
 }finally{service.dispose();}
});

async function settle(){for(let n=0;n<30;n++)await new Promise<void>(resolve=>setImmediate(resolve));}
function pagedHarness(){
 vi.spyOn(Date,'now').mockReturnValue(at+3600000);
 vi.stubEnv('VITE_DATA_MODE','staging');
 const batches:any[]=[];const service=new LiquidationMapService(batch=>batches.push(batch));
 let release!:(response:Response)=>void;
 const page=(next:number|null)=>new Response(JSON.stringify({version:1,historyVersion:2,semantics:'conditional-exposure',from:at,to:at+60000,resolution:10000,priceWidth:100,columns:[column(at+(next?1:2))],sources:[],head:10,next,asOf:Date.now()}));
 const fetcher=vi.fn().mockImplementationOnce(async()=>page(5)).mockImplementationOnce(()=>new Promise<Response>(resolve=>{release=resolve;})).mockImplementation(async()=>page(null));
 vi.stubGlobal('fetch',fetcher);
 const subscribe=(id='one',from=at)=>service.subscribe(id,from,from+60000,mapSettings({resolution:10000,lookback:60000}));
 return{service,batches,fetcher,subscribe,finish:(response=page(null))=>release(response)};
}
test('validated first page paints while later history stalls; ACK cannot duplicate acquisition',async()=>{
 const h=pagedHarness();try{
  h.subscribe();await settle();
  expect(h.batches).toHaveLength(1);expect(h.batches[0].payload.historyLoading).toBe(true);
  expect(h.batches[0].payload.columns[0].availableAt).toBe(at+1);
  expect((h.service as any).cache.size).toBe(0);
  h.service.ack('one');await settle();expect(h.fetcher).toHaveBeenCalledTimes(2);
  h.finish();await settle();expect(h.batches.at(-1).payload.historyLoading).not.toBe(true);
  expect(h.batches.at(-1).payload.columns).toHaveLength(2);
 }finally{h.service.dispose();}
});
test('slow consumer gets one coalesced final snapshot after ACK',async()=>{
 const h=pagedHarness();try{
  h.subscribe();await settle();h.finish();await settle();expect(h.batches).toHaveLength(1);
  h.service.ack('one');expect(h.batches).toHaveLength(2);expect(h.batches[1].payload.columns).toHaveLength(2);
  h.service.ack('one');expect(h.fetcher).toHaveBeenCalledTimes(2);
 }finally{h.service.dispose();}
});
test('shared history survives one consumer disposal and never paints into replacement viewport',async()=>{
 const h=pagedHarness();try{
  h.subscribe();h.subscribe('two');await settle();
  expect(h.fetcher).toHaveBeenCalledTimes(2);expect(h.batches.map(b=>b.ids[0])).toEqual(['one','two']);
  h.service.unsubscribe('two');expect([...(h.service as any).progress.values()].every((listeners:any)=>listeners.size===1)).toBe(true);h.service.ack('one');h.subscribe('one',at+120000);
  h.finish();await settle();
  expect(h.batches.slice(2).every(b=>b.ids[0]==='one'&&b.payload.from>=at+120000)).toBe(true);
  expect(h.fetcher).toHaveBeenCalledTimes(3);
 }finally{h.service.dispose();}
});
test('failed later page retains published history and releases flight resources',async()=>{
 const h=pagedHarness();try{
  h.subscribe();await settle();h.service.ack('one');
  // Resolving the stalled body with a rejected protocol payload exercises failure after admission.
  h.finish(new Response('{}',{status:503}));await settle();
  expect(h.batches).toHaveLength(2);expect(h.batches[0].payload.columns).toHaveLength(1);
  expect(h.batches[1].error).toContain('503');
  expect((h.service as any).cache.size).toBe(0);
  expect((h.service as any).flights.size).toBe(0);expect((h.service as any).progress.size).toBe(0);
 }finally{h.service.dispose();}
});

test('cold long viewport requests the recent edge first using the existing cache owner',async()=>{
 const {service,requests}=setup();vi.useRealTimers();vi.spyOn(Date,'now').mockReturnValue(at+3600000);try{
  const settings=mapSettings({resolution:60000,lookback:4*3600000});
  service.subscribe('recent',at-3*3600000,at+3600000,settings);
  await settle();
  expect(requests.length).toBeGreaterThan(1);
  expect(Number(requests[0].searchParams.get('to'))).toBe(at+3600000);
  expect(Number(requests[0].searchParams.get('to'))-Number(requests[0].searchParams.get('from'))).toBeLessThanOrEqual(8*60000);
  expect(Number(requests[1].searchParams.get('to'))).toBe(Number(requests[0].searchParams.get('from')));
 }finally{service.dispose();}
});

test('overlapping live viewport movement does not starve an admitted page',async()=>{
 const h=pagedHarness();try{
  h.subscribe();await settle();h.service.ack('one');h.subscribe('one',at+1000);
  h.finish();await settle();
  expect(h.batches.some(b=>b.payload&&!b.payload.historyLoading&&b.payload.columns.length===2)).toBe(true);
 }finally{h.service.dispose();}
});

test('column capacity compacts repeated stock locally while preserving the first removal',async()=>{
 const {service,client}=setup();let requests=0;
 const cell={low:50000,high:50100,quantity:1,side:'long',venue:'hyperliquid',kind:'observed',scenario:'reported',leverage:null,quote:'USD',nativePrice:50050,modelVersion:'test',riskVersion:'reported'};
 vi.stubGlobal('fetch',vi.fn(async(input:string)=>{
  requests++;const u=new URL(input,'http://localhost'),after=Number(u.searchParams.get('after')),end=Math.min(2100,after+256);
  return new Response(JSON.stringify({version:1,historyVersion:2,semantics:'conditional-exposure',from:at,to:at+60000,resolution:60000,priceWidth:100,head:3000,next:end<2100?end:null,sources:[],asOf:Date.now(),columns:Array.from({length:end-after},(_,i)=>({...column(at+after+i),validUntil:at+after+i+1,cells:after+i===1100?[]:[cell]}))}));
 }));
 try{
  const result=await(service as any).read({...client(at,at+60000),settings:mapSettings({resolution:60000,lookback:60000})});
  expect(requests).toBe(9);expect(result.priceWidth).toBe(100);expect(result.columns.length).toBeLessThan(2048);
  expect(result.columns.find((c:any)=>c.availableAt===at+1100)?.cells).toEqual([]);
  expect(result.columns.find((c:any)=>c.availableAt===at+1101)?.cells).toHaveLength(1);
 }finally{service.dispose();}
});

test('exhausted mandatory history falls back to an explicit bounded range without replaying wider price attempts',async()=>{
 const {service,client}=setup();const requests:URL[]=[];
 const cell={low:50000,high:50100,quantity:1,side:'long',venue:'hyperliquid',kind:'observed',scenario:'reported',leverage:null,quote:'USD',nativePrice:50050,modelVersion:'test',riskVersion:'reported'};
 vi.stubGlobal('fetch',vi.fn(async(input:string)=>{
  const u=new URL(input,'http://localhost');requests.push(u);
  const from=Number(u.searchParams.get('from')),to=Number(u.searchParams.get('to')),after=Number(u.searchParams.get('after')),dense=to-from>30*60000,total=dense?2100:2,end=Math.min(total,after+256);
  return new Response(JSON.stringify({version:1,historyVersion:2,semantics:'conditional-exposure',from,to,resolution:Number(u.searchParams.get('resolution')),priceWidth:Number(u.searchParams.get('priceWidth')),head:3000,next:end<total?end:null,sources:[],asOf:Date.now(),columns:Array.from({length:end-after},(_,i)=>({...column(from+after+i),cells:[{...cell,quantity:after+i+1}]}))}));
 }));
 try{
  const request={...client(at,at+3600000),settings:mapSettings({resolution:60000,lookback:3600000})};
  const result=await(service as any).read(request);
  expect(result.historyLimited).toBe(true);expect(result.from).toBe(at+1800000);expect(result.to).toBe(at+3600000);expect(result.priceWidth).toBe(100);
  expect(requests).toHaveLength(10);expect(requests.every(u=>u.searchParams.get('priceWidth')==='100')).toBe(true);
  expect([...(service as any).cache.values()].every((c:any)=>c.payload.from>=at+1800000)).toBe(true);
  const warm=await(service as any).read(request);expect(warm.historyLimited).toBe(true);expect(requests).toHaveLength(10);
 }finally{service.dispose();}
});

test('superseded acquisition does not start a new capacity fallback after its shared page settles',async()=>{
 const {service,client}=setup();let active=true,requests=0;
 const cell={low:50000,high:50100,quantity:1,side:'long',venue:'hyperliquid',kind:'observed',scenario:'reported',leverage:null,quote:'USD',nativePrice:50050,modelVersion:'test',riskVersion:'reported'};
 vi.stubGlobal('fetch',vi.fn(async(input:string)=>{
  requests++;const u=new URL(input,'http://localhost'),after=Number(u.searchParams.get('after')),end=Math.min(2100,after+256);
  if(after>=2048)active=false;
  return new Response(JSON.stringify({version:1,historyVersion:2,semantics:'conditional-exposure',from:at,to:at+3600000,resolution:60000,priceWidth:100,head:3000,next:end<2100?end:null,sources:[],asOf:Date.now(),columns:Array.from({length:end-after},(_,i)=>({...column(at+after+i),cells:[{...cell,quantity:after+i+1}]}))}));
 }));
 try{
  await expect((service as any).read({...client(at,at+3600000),settings:mapSettings({resolution:60000,lookback:3600000})},undefined,()=>active)).rejects.toThrow('request canceled');
  expect(requests).toBe(9);expect((service as any).flights.size).toBe(0);
 }finally{service.dispose();}
});
