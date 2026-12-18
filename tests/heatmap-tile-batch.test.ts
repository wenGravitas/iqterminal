import{packHeatmapTransport}from'../src/liquidation-map/tile-packed';
import{test,expect,vi}from'vitest';import{gzipSync}from'node:zlib';
import{HeatmapTileCache}from'../src/liquidation-map/tile-cache';import{fetchHeatmapBatch}from'../src/liquidation-map/tile-batch';import{HistoryScheduler}from'../src/feed/history-scheduler';import{encodeHeatmapTile}from'../src/liquidation-map/tile-format';
async function fixture(priceTile:number){const h={format:1 as const,semantics:'exact-stock-runs' as const,dataset:'fixture',modelVersion:'v4',sourceHead:1,resolution:60000,priceWidth:5,from:0,to:3840000,priceTile,priceBins:256 as const,layers:[],states:[{quality:[],sources:[]}],coverage:[]},buffer=encodeHeatmapTile({header:h,values:new Float64Array()}),hash=Buffer.from(await crypto.subtle.digest('SHA-256',buffer)).toString('hex');return{buffer,ref:{hash,bytes:buffer.byteLength,from:h.from,to:h.to,resolution:h.resolution,priceWidth:h.priceWidth,priceTile,sourceHead:1}};}
function bundle(items:Awaited<ReturnType<typeof fixture>>[],corrupt=false,packed=false){const bodies=items.map(i=>gzipSync(new Uint8Array(packed?packHeatmapTransport(i.buffer):i.buffer))),metadata=Buffer.from(JSON.stringify(items.map((i,n)=>({hash:i.ref.hash,bytes:i.ref.bytes,length:bodies[n].length,...(packed?{encoding:"gzip-packed-columns-v1"}:{})})))),prefix=Buffer.alloc(24),size=24+metadata.length+bodies.reduce((n,b)=>n+b.length,0);[0x31424849,1,metadata.length,items.length,24+metadata.length,size].forEach((v,i)=>prefix.writeUInt32LE(v,i*4));const data=Buffer.concat([prefix,metadata,...bodies]);if(corrupt)data[0]^=1;return new Response(data,{headers:{'Content-Type':'application/vnd.iq.heatmap-batch-v1'}});}
test('overlapping chart batches download each member once and preserve independent cancellation',async()=>{
 const items=await Promise.all([0,1,2].map(fixture)),a=new AbortController(),b=new AbortController();let release!:()=>void;const gate=new Promise<void>(r=>release=r),seen:string[]=[],signals:AbortSignal[]=[];
 const fetcher=vi.fn(async(url:any,o:any)=>{const ids=new URL(url,'http://localhost').searchParams.get('tiles')!.split(',');seen.push(...ids);signals.push(o.signal);await gate;return bundle(ids.map(id=>items.find(i=>i.ref.hash===id)!));});
 const cache=new HeatmapTileCache(new HistoryScheduler(3),fetcher as typeof fetch);
 const first=cache.prime(items.slice(0,2).map(i=>i.ref),'fixture',a.signal).catch(e=>e.name),second=cache.prime(items.slice(1).map(i=>i.ref),'fixture',b.signal);await new Promise(r=>setTimeout(r,0));a.abort();expect(await first).toBe('AbortError');expect(signals.every(s=>!s.aborted)).toBe(true);release();await second;
 expect(new Set(seen).size).toBe(3);expect(seen.length).toBe(3);for(const i of items.slice(1))await cache.read(i.ref,'fixture',b.signal);expect(fetcher).toHaveBeenCalledTimes(2);cache.close();
});
test('corrupt batch is not admitted; bounded retry uses a fresh attempt',async()=>{
 const item=await fixture(0);let bad=true;const fetcher=vi.fn(async()=>bundle([item],bad)),cache=new HeatmapTileCache(new HistoryScheduler(1),fetcher as typeof fetch),signal=new AbortController().signal;
 await expect(cache.prime([item.ref],'fixture',signal)).rejects.toThrow(/header/);expect(cache.diagnostics().entries).toBe(0);bad=false;await cache.prime([item.ref],'fixture',signal);expect(cache.diagnostics().entries).toBe(1);cache.close();
});
test('body deadline cancels underlying batch stream and releases scheduler admission',async()=>{
 const item=await fixture(0),cancel=vi.fn(),scheduler=new HistoryScheduler(1),fetcher=vi.fn(async()=>new Response(new ReadableStream({cancel}),{headers:{'Content-Type':'application/vnd.iq.heatmap-batch-v1'}})),cache=new HeatmapTileCache(scheduler,fetcher as typeof fetch);vi.useFakeTimers();
 try{const pending=cache.prime([item.ref],'fixture',new AbortController().signal).catch(e=>e.name);await vi.advanceTimersByTimeAsync(30001);expect(await pending).toBe('TimeoutError');expect(cancel).toHaveBeenCalledOnce();await vi.advanceTimersByTimeAsync(0);expect(scheduler.diagnostics().active).toBe(0);expect(vi.getTimerCount()).toBe(0);}finally{cache.close();vi.useRealTimers();}
});
test('final disposal cancels stalled headers; transport rejects duplicate and mismatched members',async()=>{
 const item=await fixture(0);let shared:AbortSignal|undefined;const fetcher=vi.fn((_u:any,o:any)=>new Promise<Response>((_r,reject)=>{shared=o.signal;o.signal.addEventListener('abort',()=>reject(o.signal.reason),{once:true});})),cache=new HeatmapTileCache(new HistoryScheduler(1),fetcher as typeof fetch);
 const pending=cache.prime([item.ref],'fixture',new AbortController().signal).catch(e=>e.name);await new Promise(r=>setTimeout(r,0));cache.close();expect(await pending).toBe('AbortError');expect(shared?.aborted).toBe(true);
 await expect(fetchHeatmapBatch(fetcher as typeof fetch,[item.ref,item.ref],new AbortController().signal)).rejects.toThrow(/references/);
 const other=await fixture(1);await expect(fetchHeatmapBatch((async()=>bundle([other])) as typeof fetch,[item.ref],new AbortController().signal)).rejects.toThrow(/mismatch/);
});

test('opt-in packed batch restores canonical bytes before hash admission',async()=>{
 const item=await fixture(0),plain=await fetchHeatmapBatch((async()=>bundle([item])) as typeof fetch,[item.ref],new AbortController().signal);
 const fetcher=vi.fn(async(_url:any,_options:any)=>bundle([item],false,true)),cache=new HeatmapTileCache(new HistoryScheduler(1),fetcher as typeof fetch),signal=new AbortController().signal;
 await cache.prime([item.ref],'fixture',signal,true);expect(fetcher.mock.calls[0][0]).toContain('&packed=1');
 expect((await cache.read(item.ref,'fixture',signal)).buffer).toEqual(plain.get(item.ref.hash)?.canonical);cache.close();
});


test('a slow bounded batch completes once instead of timing out and retransferring its members',async()=>{
 const item=await fixture(0);vi.useFakeTimers();
 const fetcher=vi.fn((_url:any,o:any)=>new Promise<Response>((resolve,reject)=>{const timer=setTimeout(()=>resolve(bundle([item])),13000);o.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(o.signal.reason);},{once:true});}));
 const cache=new HeatmapTileCache(new HistoryScheduler(1),fetcher as typeof fetch);
 try{const pending=cache.prime([item.ref],'fixture',new AbortController().signal);await vi.advanceTimersByTimeAsync(13000);await pending;expect(fetcher).toHaveBeenCalledOnce();expect(cache.diagnostics().entries).toBe(1);expect(cache.diagnostics().scheduler.active).toBe(0);}finally{cache.close();vi.useRealTimers();}
});

test('packed columns retain nonempty financial fields only after the canonical SHA check',async()=>{
 const item=await fixture(0);
 const header={format:1 as const,semantics:'exact-stock-runs' as const,dataset:'fixture',modelVersion:'v4',sourceHead:1,resolution:60000,priceWidth:5,from:0,to:3840000,priceTile:0,priceBins:256 as const,
  layers:[{instrumentId:'hl:BTC',venue:'hyperliquid',kind:'observed' as const,side:'long' as const,scenario:'reported',leverage:null,quote:'USD',quoteVerified:true,modelVersion:'v4',riskVersion:'reported'}],
  states:[{quality:[],sources:[]}],coverage:[{from:0,to:3840000,state:0}]};
 item.buffer=encodeHeatmapTile({header,values:Float64Array.of(10,100,18,0,1/7,90/7)});
 item.ref.bytes=item.buffer.byteLength;
 const cache=new HeatmapTileCache(new HistoryScheduler(1),async()=>bundle([item],false,true)),signal=new AbortController().signal;
 try{
  await expect(cache.prime([item.ref],'fixture',signal,true)).rejects.toThrow(/integrity/);
  expect(cache.diagnostics().entries).toBe(0);
  item.ref.hash=Buffer.from(await crypto.subtle.digest('SHA-256',item.buffer)).toString('hex');
  await cache.prime([item.ref],'fixture',signal,true);
  const resident=await cache.read(item.ref,'fixture',signal);
  expect(new Uint8Array(resident.buffer)).toEqual(new Uint8Array(packHeatmapTransport(item.buffer)));
 }finally{cache.close();}
});
