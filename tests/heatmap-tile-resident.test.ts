import{test,expect}from'vitest';import{encodeHeatmapTile,decodeHeatmapTile,type HeatmapHeader}from'../src/liquidation-map/tile-format';import{packResidentHeatmapTile,decodeResidentHeatmapTile,heatmapValues}from'../src/liquidation-map/tile-resident';import{projectHeatmapTile,inspectHeatmapTile}from'../src/liquidation-map/tile-projection';import{mapSettings}from'../src/liquidation-map/model';import{HeatmapTileCache}from'../src/liquidation-map/tile-cache';import{HistoryScheduler}from'../src/feed/history-scheduler';
const header:HeatmapHeader={format:1,semantics:'exact-stock-runs',dataset:'fixture',modelVersion:'v4',sourceHead:1,resolution:3600000,priceWidth:25,from:0,to:3600000*64,priceTile:9,priceBins:256,layers:[{instrumentId:'hl:BTC',venue:'hyperliquid',kind:'observed',side:'long',scenario:'reported',leverage:null,quote:'USD',quoteVerified:true,modelVersion:'v4',riskVersion:'reported'}],states:[{quality:['fixture'],sources:[]}],coverage:[{from:0,to:3600000*64,state:0}]};
function fixture(){const rows:number[]=[];for(let i=0;i<10000;i++)rows.push(i*6000,i*6000+5379,header.priceTile*256+i%256,0,(i+1)/7,(i+1)/11*60000);return encodeHeatmapTile({header,values:Float64Array.from(rows)});}
test('resident columns retain exact values, projection and retirement without expanded row storage',()=>{
 const canonical=fixture(),raw=decodeHeatmapTile(canonical),resident=packResidentHeatmapTile(canonical),restored=decodeResidentHeatmapTile(resident.buffer);
 expect(resident.buffer.byteLength).toBe(canonical.byteLength-10000*21);expect(resident.tile.values).not.toBeInstanceOf(Float64Array);
 for(const tile of[resident.tile,restored]){const get=heatmapValues(tile);for(let i=0;i<raw.values.length;i++)expect(get(i)).toBe(raw.values[i]);
  const settings=mapSettings({minimum:0});expect(projectHeatmapTile(tile,settings,'USD',[])).toEqual(projectHeatmapTile(raw,settings,'USD',[]));
  for(const at of[0,5378,5379,5999,6000,59999379])expect(inspectHeatmapTile(tile,at,0,Infinity,settings,'USD')).toEqual(inspectHeatmapTile(raw,at,0,Infinity,settings,'USD'));
 }
 const bad=resident.buffer.slice(0);new DataView(bad).setUint32(20,0xffffffff,true);expect(()=>decodeResidentHeatmapTile(bad)).toThrow();
});
test('cache admits verified compact rows under its unchanged byte cap and refuses false size proofs on reuse',async()=>{
 const canonical=fixture(),hash=Buffer.from(await crypto.subtle.digest('SHA-256',canonical)).toString('hex'),residentBytes=canonical.byteLength-10000*21,ref={hash,bytes:canonical.byteLength,residentBytes,from:header.from,to:header.to,resolution:header.resolution,priceWidth:header.priceWidth,priceTile:header.priceTile,sourceHead:header.sourceHead};
 const fetcher=async()=>new Response(canonical.slice(0),{headers:{'Content-Type':'application/vnd.iq.heatmap-v1'}});
 const cache=new HeatmapTileCache(new HistoryScheduler(1),fetcher as typeof fetch,residentBytes),signal=new AbortController().signal;
 try{const tile=await cache.read(ref,'fixture',signal);expect(tile.encoding).toBe('packed-columns-v1');expect(tile.buffer.byteLength).toBe(residentBytes);expect(cache.diagnostics().residentBytes).toBe(residentBytes);
  await expect(cache.read({...ref,residentBytes:residentBytes-1},'fixture',signal)).rejects.toThrow(/size/);
  await expect(cache.read({...ref,bytes:ref.bytes-1},'fixture',signal)).rejects.toThrow(/size/);
 }finally{cache.close();}
});

test('compact IPC shares one retained body across charts and releases only the final owner',async()=>{
 const{HeatmapTileSender,HeatmapTileReceiver}=await import('../src/liquidation-map/tile-wire');
 const canonical=fixture(),resident=packResidentHeatmapTile(canonical),hash=Buffer.from(await crypto.subtle.digest('SHA-256',canonical)).toString('hex'),ref={hash,bytes:canonical.byteLength,residentBytes:resident.buffer.byteLength,from:header.from,to:header.to,resolution:header.resolution,priceWidth:header.priceWidth,priceTile:header.priceTile,sourceHead:1};
 const data:import('../src/liquidation-map/tile-client').HeatmapViewData={manifest:{version:1,dataset:'fixture',modelVersion:'v4',generation:1,sourceHead:1,through:header.to,from:header.from,to:header.to,resolution:header.resolution,priceWidth:header.priceWidth,timeSemantics:'exact-stock-runs',tiles:[ref],qualityStates:header.states,coverage:header.coverage,scenarioCatalog:[]},tiles:[{hash,...resident,encoding:'packed-columns-v1'}],requested:{from:0,to:60000,priceFrom:57000,priceTo:64000,width:1000,height:500},complete:true,metrics:{elapsedMs:0,requests:0,bytes:0,decodeMs:0}};
 const sender=new HeatmapTileSender(),receiver=new HeatmapTileReceiver(),wire=sender.pack(['a','b'],data),a=receiver.unpack('a',wire),b=receiver.unpack('b',wire);
 expect(wire.tiles[0].buffer.byteLength).toBe(resident.buffer.byteLength);expect(a.tiles[0]).toBe(b.tiles[0]);expect((a.tiles[0].tile.values as any).view.buffer).toBe(a.tiles[0].buffer);
 expect(sender.pack(['a','b'],data).tiles).toHaveLength(0);receiver.release('a');expect((receiver as any).pool.size).toBe(1);receiver.release('b');expect((receiver as any).pool.size).toBe(0);
 const bad=wire.tiles[0].buffer.slice(0),v=new DataView(bad),offset=v.getUint32(16,true),count=v.getUint32(12,true);v.setUint32(offset+count*4,0,true);
 expect(()=>receiver.unpack('c',{...wire,tiles:[{...wire.tiles[0],buffer:bad}]})).toThrow();expect((receiver as any).pool.size).toBe(0);
});
