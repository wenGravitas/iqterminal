import{HeatmapTileSender,HeatmapTileReceiver}from'../src/liquidation-map/tile-wire';
import{test,expect,vi}from'vitest';
import{HeatmapTileClient,type HeatmapViewData}from'../src/liquidation-map/tile-client';
import{encodeHeatmapTile,decodeHeatmapTile,type HeatmapTile}from'../src/liquidation-map/tile-format';
import{inspectHeatmapTile}from'../src/liquidation-map/tile-projection';import{mapSettings}from'../src/liquidation-map/model';
const view={from:0,to:100000,priceFrom:0,priceTo:1000,width:1000,height:600};
const quality={quality:['fixture'],sources:[]};
const layer={instrumentId:'hl:BTC',venue:'hyperliquid',side:'long' as const,kind:'observed' as const,scenario:'reported',leverage:null,quote:'USD',quoteVerified:true,modelVersion:'v2',riskVersion:'reported'};
async function tile(from:number,to:number,head:number){const value:HeatmapTile={header:{format:1,semantics:'exact-stock-runs',dataset:'fixture',modelVersion:'v4',sourceHead:head,resolution:60000,priceWidth:5,from:0,to:3840000,priceTile:0,priceBins:256,layers:[layer],states:[quality],coverage:[{from,to,state:0}]},values:Float64Array.from([from,to,18,0,1,90])},buffer=encodeHeatmapTile(value),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');return{cached:{hash,buffer,tile:decodeHeatmapTile(buffer)},ref:{hash,bytes:buffer.byteLength,sourceHead:head,from:0,to:3840000,resolution:60000,priceWidth:5,priceTile:0,deltaFrom:from,deltaTo:to}};}
async function baseline(){const first=await tile(1000,31000,2);return{manifest:{version:1 as const,dataset:'fixture',modelVersion:'v4',generation:2,sourceHead:2,through:31000,from:0,to:3840000,resolution:60000,priceWidth:5,timeSemantics:'exact-stock-runs' as const,tiles:[first.ref],qualityStates:[quality],coverage:[{from:1000,to:31000,state:0}],scenarioCatalog:[]},tiles:[first.cached],requested:view,complete:true,metrics:{elapsedMs:0,requests:1,bytes:0,decodeMs:0}} satisfies HeatmapViewData;}
test('prepared edge downloads only new intervals; retirement and empty updates never resurrect history',async()=>{
 const data=await baseline(),next=await tile(31000,61000,3);let generation=4;
 const fetcher=vi.fn(async(u:any)=>{if(String(u).includes('/tiles/'))return new Response(next.cached.buffer,{headers:{'Content-Type':'application/vnd.iq.heatmap-v1'}});return new Response(JSON.stringify({version:1,dataset:'fixture',modelVersion:'v4',after:generation===4?2:4,generation,sourceHead:generation,from:generation===4?31000:91000,to:generation===4?91000:100000,tiles:generation===4?[next.ref]:[],qualityStates:[quality],coverage:[{from:generation===4?31000:91000,to:generation===4?91000:100000,state:0}]}));});
 const client=new HeatmapTileClient(fetcher as typeof fetch),signal=new AbortController().signal,updated=await client.edge(data,view,signal);expect(updated.tiles).toHaveLength(2);expect(updated.manifest.coverage).toEqual([{from:1000,to:91000,state:0}]);expect(updated.tiles.flatMap(t=>inspectHeatmapTile(t.tile,61000,90,95,mapSettings({minimum:0}),'USD'))).toEqual([]);
 generation=5;const empty=await client.edge(updated,view,signal);expect(empty.tiles).toHaveLength(2);expect(fetcher.mock.calls.filter(c=>String(c[0]).includes('/tiles/'))).toHaveLength(1);expect(fetcher.mock.calls.some(c=>String(c[0]).includes('/manifest'))).toBe(false);expect(data.manifest.through).toBe(31000);client.close();
});
test('late/overlapping edge identity cannot replace admitted data',async()=>{
 const data=await baseline(),next=await tile(30000,61000,3),fetcher=vi.fn(async()=>new Response(JSON.stringify({version:1,dataset:'fixture',modelVersion:'v4',after:2,generation:3,sourceHead:3,from:31000,to:61000,tiles:[next.ref],qualityStates:[quality],coverage:[]}))),client=new HeatmapTileClient(fetcher as typeof fetch);
 await expect(client.edge(data,view,new AbortController().signal)).rejects.toThrow(/overlap/);expect(data.tiles).toHaveLength(1);expect(fetcher).toHaveBeenCalledTimes(1);client.close();
});
test('expired edge explicitly refreshes prepared history rather than inventing continuity',async()=>{
 const data=await baseline(),client=new HeatmapTileClient((async()=>new Response('{}',{status:409})) as typeof fetch),read=vi.spyOn(client,'read').mockResolvedValue(data);
 expect(await client.edge(data,view,new AbortController().signal)).toBe(data);expect(read.mock.calls[0][4]).toBe(true);client.close();
});

test('live IPC transfers only additions and retained bodies are shared across chart consumers',async()=>{
 const base=await baseline(),sender=new HeatmapTileSender(),receiver=new HeatmapTileReceiver(),first=sender.pack(['a'],base),decoded=receiver.unpack('a',first);expect(first.tiles).toHaveLength(1);
 const next=await tile(31000,61000,3),updated={...base,manifest:{...base.manifest,generation:3,sourceHead:3,through:61000},tiles:[...base.tiles,next.cached]},delta=sender.pack(['a'],updated);expect(delta.tiles).toHaveLength(1);expect(delta.retain).toHaveLength(2);const joined=receiver.unpack('a',delta);expect(joined.tiles[0]).toBe(decoded.tiles[0]);
 const other=receiver.unpack('b',sender.pack(['b'],updated));expect(other.tiles[0]).toBe(joined.tiles[0]);expect(sender.pack(['a'],updated).tiles).toHaveLength(0);
 receiver.release('a');sender.release('a');receiver.release('b');expect(()=>receiver.unpack('a',{...delta,tiles:[]})).toThrow(/Missing/);receiver.clear();
});
test('an expired immutable body gets one bounded manifest refresh, never an infinite retry',async()=>{
 const{HeatmapRevisionExpired}=await import('../src/liquidation-map/tile-cache'),base=await baseline(),fetcher=vi.fn(async()=>new Response(JSON.stringify(base.manifest))),client=new HeatmapTileClient(fetcher as typeof fetch),body=vi.spyOn(client.cache,'read').mockRejectedValue(new HeatmapRevisionExpired('expired'));
 await expect(client.read(view,{resolution:60000,priceWidth:5},new AbortController().signal)).rejects.toThrow(/expired/);expect(fetcher).toHaveBeenCalledTimes(2);expect(body).toHaveBeenCalledTimes(2);expect(base.tiles).toHaveLength(1);client.close();
});
test('prepared base and tail share a grid without overlapping stock or changing historical hashes',async()=>{
 const base=await baseline(),tail=await tile(31000,61000,3),manifest={...base.manifest,sourceHead:3,generation:3,through:61000,tiles:[{...base.manifest.tiles[0],validFrom:0,validTo:31000},{...tail.ref,validFrom:31000,validTo:61000}]};
 const fetcher=vi.fn(async(u:any)=>String(u).includes('/manifest')?new Response(JSON.stringify(manifest)):new Response(String(u).endsWith(tail.ref.hash)?tail.cached.buffer:base.tiles[0].buffer,{headers:{'Content-Type':'application/vnd.iq.heatmap-v1'}})),client=new HeatmapTileClient(fetcher as typeof fetch);
 const result=await client.read(view,{resolution:60000,priceWidth:5},new AbortController().signal);expect(result.tiles).toHaveLength(2);expect(result.tiles.flatMap(t=>inspectHeatmapTile(t.tile,31000,90,95,mapSettings({minimum:0}),'USD')).reduce((n,c)=>n+c.quantity,0)).toBe(1);
 manifest.tiles[1].validFrom=30000;await expect(client.read(view,{resolution:60000,priceWidth:5},new AbortController().signal,undefined,true)).rejects.toThrow(/overlap/);client.close();
});
