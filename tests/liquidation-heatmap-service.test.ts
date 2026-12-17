import{HeatmapTransportUnavailable}from'../src/liquidation-map/tile-batch';
import{test,expect,vi,afterEach}from'vitest';
import{LiquidationHeatmapService}from'../src/feed/liquidation-heatmap-service';
import{HeatmapTileClient,type HeatmapViewData}from'../src/liquidation-map/tile-client';import{mapSettings,type MapBatch}from'../src/liquidation-map/model';
afterEach(()=>vi.useRealTimers());
test('unchanged prepared profile avoids body/IPC repeats but still expires and reaches new consumers',async()=>{
 let now=60000;const{service,fetcher,events}=setup(()=>now),etag='"'+'a'.repeat(64)+'"';
 fetcher.mockImplementationOnce(async()=>new Response(JSON.stringify({version:1,modelVersion:'estimated-oi-v1:test',asOf:60000,sources:[],profile:{at:60000,availableAt:60000,revision:1,cells:[],quality:[],scenarioCatalog:[]}}),{headers:{ETag:etag}}));
 fetcher.mockImplementation(async()=>new Response(null,{status:304,headers:{ETag:etag}}));
 service.subscribe('a',1000,60000,settings,viewport);await flush();service.ack('a');await vi.advanceTimersByTimeAsync(2000);service.ack('a');
 const profiles=()=>events.filter(e=>e.currentProfile);expect(profiles()).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(2000);service.ack('a');expect(profiles()).toHaveLength(1);expect((fetcher.mock.calls as any)[1][1].headers).toEqual({'If-None-Match':etag});
 now=160000;await vi.advanceTimersByTimeAsync(2000);service.ack('a');expect(events.some(e=>e.currentError?.includes('delayed'))).toBe(true);
 service.subscribe('b',1000,60000,settings,viewport);await flush();service.ack('b');await vi.advanceTimersByTimeAsync(2000);service.ack('b');expect(profiles().some(e=>e.ids.includes('b'))).toBe(true);service.dispose();
});
const viewport={priceFrom:0,priceTo:1000,width:1000,height:600},settings=mapSettings({priceWidth:5});
const data=(generation=1):HeatmapViewData=>({manifest:{version:1,dataset:'test',modelVersion:'v4',generation,sourceHead:generation,through:60000,from:0,to:3840000,resolution:60000,priceWidth:5,timeSemantics:'exact-stock-runs',tiles:[],qualityStates:[],coverage:[],scenarioCatalog:[]},tiles:[],requested:{from:1000,to:60000,...viewport},complete:true,metrics:{elapsedMs:0,requests:0,bytes:0,decodeMs:0}});
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
test('recent receipt does not hide delayed OI source time or discard prepared history',async()=>{
 const{service,fetcher,events}=setup(()=>300000);
 fetcher.mockImplementation(async()=>new Response(JSON.stringify({version:1,modelVersion:'estimated-oi-v1:test',asOf:300000,sources:[],profile:{at:60000,availableAt:300000,revision:1,cells:[],quality:['delayed-observation'],scenarioCatalog:[]}})));
 service.subscribe('a',1000,60000,settings,viewport);await flush();service.ack('a');await vi.advanceTimersByTimeAsync(2000);
 expect(events.some(e=>e.tileView?.complete)).toBe(true);expect(events.at(-1)?.currentError).toMatch(/delayed/);expect(events.at(-1)?.currentProfile?.profile?.at).toBe(60000);service.dispose();
});
function setup(now=()=>60000){vi.useFakeTimers();const events:MapBatch[]=[],tiles=new HeatmapTileClient(),read=vi.spyOn(tiles,'read').mockResolvedValue(data()),edge=vi.spyOn(tiles,'edge').mockResolvedValue(data(2)),fetcher=vi.fn(async()=>new Response(JSON.stringify({version:1,modelVersion:'v4',asOf:60000,sources:[]}))),service=new LiquidationHeatmapService(e=>events.push(e),tiles,now,fetcher as typeof fetch);return{events,tiles,read,edge,fetcher,service};}
test('profile and edge share ACK backpressure without losing either update; disposal removes poll timers',async()=>{
 const{service,events,read,edge,fetcher}=setup();service.subscribe('a',1000,60000,settings,viewport);await flush();expect(events).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(2000);expect(edge).toHaveBeenCalledTimes(1);expect(fetcher).toHaveBeenCalledTimes(1);expect(events).toHaveLength(1);
 service.ack('a');expect(events).toHaveLength(2);expect(events[1].tileView?.manifest.generation).toBe(2);expect(events[1].currentProfile?.asOf).toBe(60000);
 service.subscribe('a',2000,61000,{...settings,opacity:.2},viewport);expect(read).toHaveBeenCalledTimes(1);service.unsubscribe('a');await vi.advanceTimersByTimeAsync(20000);expect(edge).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);service.dispose();
});
test('obsolete edge after navigation cannot paint into replacement grid',async()=>{
 const{service,events,edge,read}=setup();let release!:(d:HeatmapViewData)=>void;edge.mockImplementation(()=>new Promise(r=>release=r));service.subscribe('a',1000,60000,settings,viewport);await flush();service.ack('a');await vi.advanceTimersByTimeAsync(2000);service.ack('a');
 read.mockResolvedValue({...data(3),requested:{from:4000000,to:5000000,...viewport}});service.subscribe('a',4000000,5000000,settings,viewport);await flush();service.ack('a');release(data(2));await flush();expect(events.filter(e=>e.tileView).map(e=>e.tileView!.manifest.generation)).toEqual([1,3]);service.dispose();expect(vi.getTimerCount()).toBe(0);
});
test('a final consumer disposal aborts a stalled profile body and permits clean reopen',async()=>{
 const{service,fetcher}=setup();let cancelled=0;fetcher.mockImplementation(async()=>new Response(new ReadableStream({cancel(){cancelled++;}})));
 service.subscribe('a',1000,60000,settings,viewport);await flush();await vi.advanceTimersByTimeAsync(2000);service.unsubscribe('a');await flush();expect(cancelled).toBe(1);expect(vi.getTimerCount()).toBe(0);
 fetcher.mockImplementation(async()=>new Response(JSON.stringify({version:1,modelVersion:'v4',asOf:60000,sources:[]})));service.subscribe('b',1000,60000,settings,viewport);await flush();await vi.advanceTimersByTimeAsync(2000);expect(fetcher).toHaveBeenCalledTimes(2);service.dispose();
});

test('initial transient failure retries with a bounded budget and recovers without a new subscription',async()=>{
 let now=60000;const{service,read,events}=setup(()=>now);read.mockRejectedValueOnce(new HeatmapTransportUnavailable('History unavailable (502)'));
 service.subscribe('a',1000,60000,settings,viewport);await flush();expect(events[0].error).toMatch(/retrying/);service.ack('a');now+=2000;await vi.advanceTimersByTimeAsync(2000);service.ack('a');expect(read).toHaveBeenCalledTimes(2);expect(events.some(e=>e.tileView?.complete)).toBe(true);service.dispose();expect(vi.getTimerCount()).toBe(0);
});
test('persistent transport failure exhausts retries; integrity failures and same-grid settings do not restart work',async()=>{
 let now=60000;const{service,read}=setup(()=>now);read.mockRejectedValue(new HeatmapTransportUnavailable('History unavailable (503)'));service.subscribe('a',1000,60000,settings,viewport);await flush();
 for(let i=0;i<10;i++){now+=2000;await vi.advanceTimersByTimeAsync(2000);service.ack('a');}expect(read).toHaveBeenCalledTimes(3);service.subscribe('a',1000,60000,{...settings,opacity:.2},viewport);await flush();expect(read).toHaveBeenCalledTimes(3);
 service.unsubscribe('a');read.mockRejectedValue(Error('Heatmap tile integrity mismatch'));service.subscribe('b',1000,60000,settings,viewport);await flush();now+=10000;await vi.advanceTimersByTimeAsync(10000);expect(read).toHaveBeenCalledTimes(4);service.dispose();expect(vi.getTimerCount()).toBe(0);
});
test('resident pans across grid boundaries retain the admitted tile set without reacquisition',async()=>{
 const{service,read,events}=setup(),wide={...data(),manifest:{...data().manifest,to:11520000},requested:{from:1000,to:10000000,...viewport},tiles:[{hash:'left'},{hash:'right'}] as any};
 read.mockResolvedValue(wide);service.subscribe('a',1000,10000000,settings,viewport);await flush();service.ack('a');
 for(const[from,to]of[[4000000,8000000],[2000,9999000],[4000000,8000000]]){service.subscribe('a',from,to,settings,viewport);await flush();service.ack('a');}
 expect(read).toHaveBeenCalledTimes(1);expect(events.filter(e=>e.tileView).every(e=>e.tileView!.tiles===wide.tiles)).toBe(true);
 expect(events.at(-1)!.tileView!.requested.from).toBe(4000000);
 service.subscribe('a',1000,12000000,settings,viewport);await flush();expect(read).toHaveBeenCalledTimes(2);
 service.subscribe('a',4000000,8000000,{...settings,resolution:300000},viewport);await flush();expect(read).toHaveBeenCalledTimes(3);service.dispose();
});

test('first OI subscription starts one shared profile request after history without an initial edge read',async()=>{
 const {service,read,edge,fetcher}=setup();
 const oi=mapSettings({model:'estimated-oi',priceWidth:50});
 service.subscribe('a',1000,60000,oi,viewport);
 service.subscribe('b',1000,60000,oi,viewport);
 expect(read).toHaveBeenCalledTimes(2);
 expect(fetcher).not.toHaveBeenCalled();
 await flush();
 expect(fetcher).toHaveBeenCalledTimes(1);
 expect(edge).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1999);
 expect(fetcher).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(1);
 expect(fetcher).toHaveBeenCalledTimes(2);
 expect(edge).toHaveBeenCalledTimes(2);
 service.dispose();
});

test('slow OI history still gets the profile deadline and late completion cannot double-poll',async()=>{
 const {service,read,edge,fetcher}=setup();
 let finish!:(view:HeatmapViewData)=>void;
 read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 service.subscribe('a',1000,60000,mapSettings({model:'estimated-oi'}),viewport);
 await vi.advanceTimersByTimeAsync(2000);
 expect(fetcher).toHaveBeenCalledTimes(1);
 expect(edge).not.toHaveBeenCalled();
 finish(data());
 await flush();
 expect(fetcher).toHaveBeenCalledTimes(1);
 service.dispose();
});
