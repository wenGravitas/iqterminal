import{test,expect,vi,afterEach}from'vitest';
import{LiquidationHeatmapService}from'../src/feed/liquidation-heatmap-service';
import{HeatmapTileClient,type HeatmapViewData}from'../src/liquidation-map/tile-client';import{mapSettings,type MapBatch}from'../src/liquidation-map/model';
afterEach(()=>vi.useRealTimers());
const viewport={priceFrom:0,priceTo:1000,width:1000,height:600},settings=mapSettings({priceWidth:5});
const data=(generation=1):HeatmapViewData=>({manifest:{version:1,dataset:'test',modelVersion:'v4',generation,sourceHead:generation,through:60000,from:0,to:3840000,resolution:60000,priceWidth:5,timeSemantics:'exact-stock-runs',tiles:[],qualityStates:[],coverage:[],scenarioCatalog:[]},tiles:[],requested:{from:1000,to:60000,...viewport},complete:true,metrics:{elapsedMs:0,requests:0,bytes:0,decodeMs:0}});
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function setup(){vi.useFakeTimers();const events:MapBatch[]=[],tiles=new HeatmapTileClient(),read=vi.spyOn(tiles,'read').mockResolvedValue(data()),edge=vi.spyOn(tiles,'edge').mockResolvedValue(data(2)),fetcher=vi.fn(async()=>new Response(JSON.stringify({version:1,modelVersion:'v4',asOf:60000,sources:[]}))),service=new LiquidationHeatmapService(e=>events.push(e),tiles,()=>60000,fetcher as typeof fetch);return{events,tiles,read,edge,fetcher,service};}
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
