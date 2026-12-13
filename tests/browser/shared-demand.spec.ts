import {test,expect} from '@playwright/test';

test('two chart leases share a map batch, keep live capacity and reuse resident tiles',async({page})=>{
 test.skip(process.env.VITE_SHARED_DEMAND!=='1','Requires local Vite with shared demand enabled');
 await page.goto('/?fixture=1');
 await page.waitForFunction(()=>(window as any).__terminal?.panels.size===2);
 const result=await page.evaluate(async()=>{
  const {HeatmapTileClient}=await import('../../src/liquidation-map/tile-client.ts');
  const {historyScheduler}=await import('../../src/feed/history-scheduler.ts');
  const {encodeHeatmapTile}=await import('../../src/liquidation-map/tile-format.ts');
  const header={format:1 as const,semantics:'exact-stock-runs' as const,dataset:'fixture',modelVersion:'v4',sourceHead:1,resolution:60000,priceWidth:5,from:0,to:3840000,priceTile:0,priceBins:256 as const,layers:[],states:[{quality:[],sources:[]}],coverage:[]};
  const body=encodeHeatmapTile({header,values:new Float64Array()});
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',body)),n=>n.toString(16).padStart(2,'0')).join('');
  const ref={...header,bytes:body.byteLength,hash};
  const compressed=await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const meta=new TextEncoder().encode(JSON.stringify([{hash,bytes:body.byteLength,length:compressed.byteLength}]));
  const size=24+meta.byteLength+compressed.byteLength;
  const prefix=new Uint32Array([0x31424849,1,meta.length,1,24+meta.length,size]);
  let calls=0,release!:()=>void;
  const gate=new Promise<void>(r=>release=r);
  const client=new HeatmapTileClient(async(_url,init)=>{
   calls++;await gate;init?.signal?.throwIfAborted();
   return new Response(new Blob([prefix,meta,compressed]),{headers:{'Content-Type':'application/vnd.iq.heatmap-batch-v1'}});
  });
  const [a,b]=Array.from((window as any).__terminal.panels.keys(),()=>new AbortController());
  const first=client.cache.prime([ref],'fixture',a.signal).catch(e=>e.name);
  const second=client.cache.prime([ref],'fixture',b.signal);
  a.abort();
  const slow=historyScheduler.read('slow','candles',b.signal,()=>gate);
  const live=await historyScheduler.read('live','candles',b.signal,async()=>true,-1);
  const during=historyScheduler.diagnostics().active;
  release();await Promise.all([second,slow]);
  await client.cache.read(ref,'fixture',b.signal);
  const entries=client.cache.diagnostics().entries;
  client.close();
  return {calls,entries,live,during,first:await first};
 });
 expect(result).toEqual({calls:1,entries:1,live:true,during:2,first:'AbortError'});
});
