import{test,expect,vi}from'vitest';import{HeatmapTileCache}from'../src/liquidation-map/tile-cache';import{encodeHeatmapTile,type HeatmapHeader}from'../src/liquidation-map/tile-format';import{HistoryScheduler}from'../src/feed/history-scheduler';
const h:HeatmapHeader={format:1,semantics:'exact-stock-runs',dataset:'fixture',modelVersion:'v4',sourceHead:1,resolution:60000,priceWidth:5,from:0,to:3840000,priceTile:0,priceBins:256,layers:[],states:[{quality:[],sources:[]}],coverage:[{from:0,to:1000,state:0}]};
async function fixture(){const buffer=encodeHeatmapTile({header:h,values:new Float64Array()}),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');return{buffer,ref:{hash,bytes:buffer.byteLength,from:h.from,to:h.to,resolution:h.resolution,priceWidth:h.priceWidth,priceTile:h.priceTile,sourceHead:h.sourceHead}};}
const response=(bytes:ArrayBuffer)=>new Response(bytes,{headers:{'Content-Type':'application/vnd.iq.heatmap-v1'}});
test('identical charts share one download; retained tiles require no network',async()=>{
 const{buffer,ref}=await fixture();let release!:()=>void;const gate=new Promise<void>(r=>release=r),fetcher=vi.fn(async()=>{await gate;return response(buffer);});const cache=new HeatmapTileCache(new HistoryScheduler(2),fetcher as typeof fetch),signal=new AbortController().signal;
 const a=cache.read(ref,'fixture',signal),b=cache.read(ref,'fixture',signal);release();expect(await a).toBe(await b);expect(fetcher).toHaveBeenCalledTimes(1);await cache.read(ref,'fixture',signal);expect(fetcher).toHaveBeenCalledTimes(1);cache.close();
});
test('one consumer cancellation does not abort useful shared work; final disposal does',async()=>{
 const{buffer,ref}=await fixture();let release!:()=>void,shared:AbortSignal|undefined;const gate=new Promise<void>(r=>release=r),fetcher=vi.fn(async(_u:any,o:any)=>{shared=o.signal;await gate;return response(buffer);});const cache=new HeatmapTileCache(new HistoryScheduler(2),fetcher as typeof fetch),a=new AbortController(),b=new AbortController();
 const first=cache.read(ref,'fixture',a.signal).catch(e=>e.name),second=cache.read(ref,'fixture',b.signal);await new Promise(r=>setTimeout(r,0));a.abort();expect(await first).toBe('AbortError');expect(shared?.aborted).toBe(false);release();await second;cache.close();expect(cache.diagnostics().residentBytes).toBe(0);
});
test('hash/identity corruption never enters cache and later valid retry can recover',async()=>{
 const{buffer,ref}=await fixture();let corrupt=true;const fetcher=vi.fn(async()=>{const bytes=buffer.slice(0);if(corrupt)new Uint8Array(bytes)[0]^=1;return response(bytes);});const cache=new HeatmapTileCache(new HistoryScheduler(2),fetcher as typeof fetch),signal=new AbortController().signal;
 await expect(cache.read(ref,'fixture',signal)).rejects.toThrow(/integrity/);expect(cache.diagnostics().entries).toBe(0);corrupt=false;await cache.read(ref,'fixture',signal);await expect(cache.read(ref,'other',signal)).rejects.toThrow(/dataset/);cache.close();
});
