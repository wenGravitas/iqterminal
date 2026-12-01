import{test,expect,vi}from'vitest';import{HeatmapTileClient,selectHeatmapTier,heatmapManifestRange}from'../src/liquidation-map/tile-client';
const view={from:1000,to:60000,priceFrom:58000,priceTo:62000,width:1000,height:600};
test('LOD keeps the full requested interval and aligns deterministic time/price tiles',()=>{const tier=selectHeatmapTier({...view,to:30*86400000},{resolution:60000,priceWidth:5});expect(tier.resolution).toBe(3600000);const r=heatmapManifestRange(view,{resolution:60000,priceWidth:25});expect(r.from).toBeLessThanOrEqual(view.from);expect(r.to).toBeGreaterThanOrEqual(view.to);expect(r.priceFrom).toBeLessThanOrEqual(view.priceFrom);expect(r.priceTo).toBeGreaterThanOrEqual(view.priceTo);});
test('cached navigation and purely visual changes never fetch another manifest',async()=>{
 const fetcher=vi.fn(async(u:any)=>{const p=new URL(String(u),'http://localhost').searchParams;return new Response(JSON.stringify({version:1,dataset:'test',modelVersion:'v4',generation:1,sourceHead:1,through:60000,from:Number(p.get('from')),to:Number(p.get('to')),resolution:Number(p.get('resolution')),priceWidth:Number(p.get('priceWidth')),timeSemantics:'exact-stock-runs',tiles:[],coverage:[],scenarioCatalog:[]}));});
 const client=new HeatmapTileClient(fetcher as typeof fetch),signal=new AbortController().signal;
 await client.read(view,{resolution:60000,priceWidth:100},signal);await client.read({...view,from:2000,to:59000},{resolution:60000,priceWidth:100},signal);expect(fetcher).toHaveBeenCalledTimes(1);client.close();
});
test('manifest identity errors fail explicitly without cached false coverage',async()=>{
 const fetcher=vi.fn(async()=>new Response(JSON.stringify({version:1,timeSemantics:'wrong',tiles:[]})));const client=new HeatmapTileClient(fetcher as typeof fetch);
 await expect(client.read(view,{resolution:60000,priceWidth:100},new AbortController().signal)).rejects.toThrow(/manifest/);client.close();
});

test('browser fetch receives its required global receiver',async()=>{
 const fetcher=function(this:unknown,u:any){expect(this).toBe(globalThis);const p=new URL(String(u),'http://localhost').searchParams;return Promise.resolve(new Response(JSON.stringify({version:1,dataset:'test',modelVersion:'v4',generation:1,sourceHead:1,through:60000,from:Number(p.get('from')),to:Number(p.get('to')),resolution:Number(p.get('resolution')),priceWidth:Number(p.get('priceWidth')),timeSemantics:'exact-stock-runs',tiles:[],qualityStates:[],coverage:[],scenarioCatalog:[]})));};
 const client=new HeatmapTileClient(fetcher as typeof fetch);await client.read(view,{resolution:60000,priceWidth:100},new AbortController().signal);client.close();
});

test('navigation into a smaller resident grid does not re-read metadata',async()=>{
 const fetcher=vi.fn(async(u:any)=>{const p=new URL(String(u),'http://localhost').searchParams;return new Response(JSON.stringify({version:1,dataset:'test',modelVersion:'v4',generation:1,sourceHead:1,through:12000000,from:Number(p.get('from')),to:Number(p.get('to')),resolution:Number(p.get('resolution')),priceWidth:Number(p.get('priceWidth')),timeSemantics:'exact-stock-runs',tiles:[],qualityStates:[],coverage:[],scenarioCatalog:[]}));});
 const client=new HeatmapTileClient(fetcher as typeof fetch),signal=new AbortController().signal;
 await client.read({...view,to:12000000},{resolution:60000,priceWidth:100},signal);
 await client.read({...view,from:4000000,to:7000000},{resolution:60000,priceWidth:100},signal);
 expect(fetcher).toHaveBeenCalledTimes(1);
 await client.read({...view,from:4000000,to:7000000},{resolution:60000,priceWidth:100},signal,undefined,true);
 expect(fetcher).toHaveBeenCalledTimes(2);client.close();
});
