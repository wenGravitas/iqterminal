import{test,expect}from'vitest';import{HeatmapTileClient}from'../src/liquidation-map/tile-client';import{encodeHeatmapTile,type HeatmapHeader}from'../src/liquidation-map/tile-format';
/** Capacity fixture, not claimed market coverage or browser performance. */
test('a full numerical view fits the unchanged resident cap without coarsening or dropping tiles',async()=>{
 const resolution=3600000,span=resolution*64,count=70,rows=10000,refs:any[]=[],bodies=new Map<string,ArrayBuffer>();
 for(let part=0;part<count;part++){
  const from=part*span,h:HeatmapHeader={format:1,semantics:'exact-stock-runs',dataset:'capacity-fixture',modelVersion:'v4',sourceHead:1,resolution,priceWidth:25,from,to:from+span,priceTile:9,priceBins:256,layers:[{instrumentId:'hl:BTC',venue:'hyperliquid',kind:'observed',side:'long',scenario:'reported',leverage:null,quote:'USD',quoteVerified:true,modelVersion:'v4',riskVersion:'reported'}],states:[{quality:['explicit-capacity-fixture'],sources:[]}],coverage:[{from,to:from+span,state:0}]},values=new Float64Array(rows*6);
  for(let i=0;i<rows;i++)values.set([from+i*1000,from+i*1000+999,9*256+i%256,0,1.5,90000],i*6);
  const bytes=encodeHeatmapTile({header:h,values}),hash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');bodies.set(hash,bytes);refs.push({hash,bytes:bytes.byteLength,residentBytes:bytes.byteLength-rows*21,from,to:h.to,resolution,priceWidth:25,priceTile:9,sourceHead:1});
 }
 expect(refs.reduce((n,r)=>n+r.bytes,0)).toBeGreaterThan(32*1024*1024);expect(refs.reduce((n,r)=>n+r.residentBytes,0)).toBeLessThan(32*1024*1024);
 let manifests=0,requests=0;const fetcher=async(input:any)=>{const url=new URL(String(input),'http://localhost');if(url.pathname.endsWith('/manifest')){manifests++;expect(url.searchParams.get('priceWidth')).toBe('25');return new Response(JSON.stringify({version:1,dataset:'capacity-fixture',modelVersion:'v4',generation:1,sourceHead:1,through:count*span,from:0,to:count*span,resolution,priceWidth:25,timeSemantics:'exact-stock-runs',tiles:refs,qualityStates:[{quality:['explicit-capacity-fixture'],sources:[]}],coverage:[{from:0,to:count*span,state:0}],scenarioCatalog:[]}));}requests++;const bytes=bodies.get(url.pathname.split('/').at(-1)!)!;return new Response(bytes.slice(0),{headers:{'Content-Type':'application/vnd.iq.heatmap-v1'}});};
 const client=new HeatmapTileClient(fetcher as typeof fetch),view={from:0,to:count*span,priceFrom:57600,priceTo:64000,width:1920,height:1080},signal=new AbortController().signal;
 try{const result=await client.read(view,{resolution,priceWidth:25},signal);expect(result.complete).toBe(true);expect(result.tiles).toHaveLength(count);expect(result.requested).toEqual(view);expect(result.manifest.priceWidth).toBe(25);expect(client.cache.diagnostics().residentBytes).toBe(refs.reduce((n,r)=>n+r.residentBytes,0));expect(manifests).toBe(1);expect(requests).toBe(count);
  await client.read(view,{resolution,priceWidth:25},signal);expect(requests).toBe(count);expect(manifests).toBe(1);
 }finally{client.close();}
},60000);
