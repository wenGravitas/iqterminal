import{test,expect}from'@playwright/test';
import{createHash}from'node:crypto';
import{gzipSync}from'node:zlib';
import{writeFile}from'node:fs/promises';
import{encodeHeatmapTile,type HeatmapHeader}from'../../src/liquidation-map/tile-format';
import{packHeatmapTransport}from'../../src/liquidation-map/tile-packed';
import{addIndicator}from'./indicator-actions';

/** Explicit synthetic capacity check. Native production worker, transport,
 * cache, chart and renderer; fixture requests are isolated to this context. */
test('populated binary history through the production browser pipeline',async({page,context})=>{
 test.skip(process.env.IQ_HEATMAP_DENSE!=='1','Explicit synthetic capacity selection required');
 const days=Number(process.env.IQ_HEATMAP_DENSE_DAYS??30);if(![7,30].includes(days))throw Error('Explicit 7 or 30 day fixture required');
 const artifact=process.env.IQ_HEATMAP_ARTIFACT??`dense-browser-${days}d`;if(!/^[a-z0-9-]+$/.test(artifact))throw Error('Invalid fixture artifact name');
 const resolution=days===7?900000:3600000,span=resolution*64,count=Math.ceil(days*86400000/span),through=Math.floor(Date.now()/span)*span,from=through-count*span;
 const dataset='fixture-synthetic-30-day-capacity',modelVersion='fixture-v4',bodies=new Map<string,Buffer>();
 const refs:any[]=[];let runs=0,canonicalBytes=0,residentBytes=0;
 for(let start=from;start<through;start+=span){
  const header:HeatmapHeader={format:1,semantics:'exact-stock-runs',dataset,modelVersion,sourceHead:1,resolution,priceWidth:25,from:start,to:start+span,priceTile:9,priceBins:256,layers:[{instrumentId:'hyperliquid:perpetual:BTC',venue:'hyperliquid',kind:'observed',side:'long',scenario:'reported',leverage:null,quote:'USD',quoteVerified:true,modelVersion,riskVersion:'fixture'}],states:[{quality:['synthetic-capacity-fixture'],sources:[]}],coverage:[{from:start,to:start+span,state:0}]};
  const values=new Float64Array(75000*6);
  for(let i=0;i<75000;i++){const t=start+Math.floor(i/256)*Math.floor(span/293),price=2304+i%256,q=1+(i%31)/7;values.set([t,Math.min(t+Math.floor(span/293)-1,start+span),price,0,q,q*price*25],i*6);}
  const canonical=encodeHeatmapTile({header,values}),packed=packHeatmapTransport(canonical),hash=createHash('sha256').update(new Uint8Array(canonical)).digest('hex');
  bodies.set(hash,gzipSync(new Uint8Array(packed),{level:3}));refs.push({hash,bytes:canonical.byteLength,residentBytes:packed.byteLength,from:start,to:start+span,resolution,priceWidth:25,priceTile:9,sourceHead:1});runs+=75000;canonicalBytes+=canonical.byteLength;residentBytes+=packed.byteLength;
 }
 expect(residentBytes).toBeLessThan(32*1024*1024);
 const requests:string[]=[],errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/v2/liquidation-map/**',async route=>{
  const u=new URL(route.request().url()),q=u.searchParams;requests.push(u.pathname);
  if(u.pathname.endsWith('/health'))return route.fulfill({json:{through}});
  if(u.pathname.endsWith('/manifest')){
   const a=Number(q.get('from')),b=Number(q.get('to'));
   if(Number(q.get('resolution'))!==resolution||Number(q.get('priceWidth'))!==25)return route.fulfill({status:400,json:{error:'Fixture supports only the explicitly selected grid'}});
   return route.fulfill({json:{version:1,batchVersion:1,packedVersion:1,dataset,modelVersion,generation:1,sourceHead:1,through,from:a,to:b,resolution,priceWidth:25,timeSemantics:'exact-stock-runs',tiles:refs.filter(t=>t.from<b&&t.to>a),qualityStates:[{quality:['synthetic-capacity-fixture'],sources:[]}],coverage:[{from:Math.max(a,from),to:Math.min(b,through),state:0}],scenarioCatalog:[]}});
  }
  if(u.pathname.endsWith('/batch')){
   const ids=(q.get('tiles')??'').split(',');expect(ids.length).toBeLessThanOrEqual(16);
   const metadata=Buffer.from(JSON.stringify(ids.map(hash=>({hash,length:bodies.get(hash)!.length,bytes:refs.find(t=>t.hash===hash).bytes,encoding:'gzip-packed-columns-v1'})))),prefix=Buffer.alloc(24),parts=ids.map(id=>bodies.get(id)!);
   const total=24+metadata.length+parts.reduce((n,b)=>n+b.length,0);[0x31424849,1,metadata.length,ids.length,24+metadata.length,total].forEach((n,i)=>prefix.writeUInt32LE(n,i*4));
   return route.fulfill({contentType:'application/vnd.iq.heatmap-batch-v1',body:Buffer.concat([prefix,metadata,...parts])});
  }
  return route.fulfill({status:503,json:{error:'Synthetic fixture has no live edge'}});
 });
 await page.addInitScript(()=>localStorage.setItem('basis.theme.v1','dark'));
 await page.goto('/');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
 const panel=page.locator('.candle-panel').first();
 for(const select of await panel.locator('select').all())if(await select.locator('option[value="4h"]').count()){await select.selectOption('4h');break;}
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.diagnostics().series.interval==='4h'&&p.diagnostics().bars>=180;},{},{timeout:60000});
 await addIndicator(panel,'Liquidation Map');await panel.getByRole('button',{name:'Hide Liquidation Map',exact:true}).click();
 await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();const dialog=panel.getByRole('dialog',{name:'Liquidation Map settings'});
 await dialog.getByLabel('Time resolution (ms)',{exact:true}).fill(String(resolution));await dialog.getByLabel('Price grouping (native quote)',{exact:true}).fill('25');await dialog.getByLabel('Cell labels',{exact:true}).uncheck();await dialog.getByRole('button',{name:'Apply',exact:true}).click();
 const range=await page.evaluate(({from,to})=>{const p=[...(window as any).__terminal.panels.values()][0] as any,c=p.engine.chart;c.setAutoScale(false);c.panes()[c.primaryPaneIndex()].priceScale.setPriceRange({min:57600,max:64000});const r={from:c.dataLayer.timeToIndexFloat(from/1000),to:c.dataLayer.timeToIndexFloat(to/1000)};p.engine.setRange(r);return r;},{from:through-days*86400000,to:through});
 await page.waitForTimeout(250);requests.length=0;
 const started=Date.now();await panel.getByRole('button',{name:'Show Liquidation Map',exact:true}).click();
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView;return v.tileView?.complete&&v.diagnostics().cells>0;},{},{timeout:60000});
 const coldMs=Date.now()-started,cold=await page.evaluate(()=>{const v=([...(window as any).__terminal.panels.values()][0] as any).liquidationMapView;return{diagnostics:v.diagnostics(),renderer:{...v.primitive.tileRenderer.metrics},requested:v.tileView.requested,tiles:v.tileView.tiles.length,memory:(performance as any).memory?.usedJSHeapSize};});
 const initialRequests=[...requests];requests.length=0;
 const frames=await page.evaluate(async r=>{const p=[...(window as any).__terminal.panels.values()][0] as any,result:number[]=[];let previous=performance.now();for(let i=0;i<20;i++){const trim=1+i%5;p.engine.setRange({from:r.from+trim,to:r.to-trim});await new Promise<void>(resolve=>requestAnimationFrame(at=>{result.push(at-previous);previous=at;resolve();}));}return result;},range);
 await page.waitForTimeout(250);const navigationRequests=[...requests],after=await page.evaluate(()=>({...([...(window as any).__terminal.panels.values()][0] as any).liquidationMapView.primitive.tileRenderer.metrics}));
 const result={kind:'synthetic-populated-production-browser-capacity',notRealHistory:true,days,browser:'sandboxed headless Chromium on Pi; not foreground FPS',runs,canonicalBytes,residentBytes,compressedBytes:[...bodies.values()].reduce((n,b)=>n+b.length,0),coldMs,cold,initialRequests,navigationRequests,after,frames,errors};
 await writeFile(`artifacts/liquidation-heatmap-r1/${artifact}.json`,JSON.stringify(result,null,2));await page.evaluate(()=>{const label=document.createElement('div');label.textContent='SYNTHETIC CAPACITY FIXTURE — not market history';label.style.cssText='position:fixed;right:20px;top:80px;z-index:99999;background:#201b05;color:#ffe48a;padding:8px;font:12px monospace';document.body.append(label);});await page.screenshot({path:`artifacts/liquidation-heatmap-r1/${artifact}.png`});
 console.log(JSON.stringify(result));expect(cold.tiles).toBe(count);expect(navigationRequests).toEqual([]);expect(after.projections).toBe(cold.renderer.projections);expect(after.geometryBuilds).toBe(cold.renderer.geometryBuilds);expect(errors).toEqual([]);expect(cold.requested.to-cold.requested.from).toBeCloseTo(days*86400000,0);
});
