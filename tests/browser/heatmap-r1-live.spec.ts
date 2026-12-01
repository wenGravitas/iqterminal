import {test,expect,foregroundSelected} from './heatmap-r1-test';
import {writeFile} from 'node:fs/promises';
import {addIndicator} from './indicator-actions';
/** Explicit real-service acceptance; never substituted into fixture coverage. */
test('production build real staging historical paint baseline',async({page})=>{
 test.skip(process.env.IQ_HEATMAP_REAL!=='1','Requires explicit real-service selection');
 const candidate=process.env.IQ_HEATMAP_CANDIDATE==='1',live=process.env.IQ_HEATMAP_LIVE==='1',artifact=process.env.IQ_HEATMAP_ARTIFACT??(live?'candidate-live':candidate?'candidate':'baseline');
 if(!/^[a-z0-9-]+$/.test(artifact))throw Error('Invalid artifact name');
 const injectedFailure=process.env.IQ_HEATMAP_FAIL_ONCE==='1';let injected=false;
 if(injectedFailure)await page.route('**/v2/liquidation-map/manifest?**',async route=>{if(!injected){injected=true;await route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({error:'Explicit browser recovery fixture'})});}else await route.continue();});
 const responses:any[]=[];page.on('response',async r=>{if(r.url().includes('/liquidation-map/')){const sizes=await r.request().sizes().catch(()=>undefined);responses.push({url:r.url(),status:r.status(),sizes,requestTiming:r.request().timing(),timing:r.headers()['server-timing']});}});
 await page.goto('/');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.diagnostics().bars>20),{},{timeout:60000});
 const panel=page.locator('.candle-panel').first();
 const selects=panel.locator('select');for(let i=0;i<await selects.count();i++){if(await selects.nth(i).locator('option[value="5m"]').count()){await selects.nth(i).selectOption('5m');break;}}
 await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.diagnostics().series.interval==='5m'&&p.diagnostics().bars>20;});
 const start=Date.now();await addIndicator(panel,'Liquidation Map');
 let firstMs:number|undefined,completeMs:number|undefined,last:any;const samples:any[]=[];
 while(Date.now()-start<300000){
  last=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,v=p?.liquidationMapView;if(!v)return null;return{diagnostics:v.diagnostics(),status:v.status.textContent,prepared:v.tileView?{complete:v.tileView.complete,through:v.tileView.manifest.through,from:v.tileView.requested.from,to:v.tileView.requested.to,tiles:v.tileView.tiles.length}:undefined,historyLoading:v.payload?.historyLoading,historyLimited:v.payload?.historyLimited,requestedFrom:v.payload?.from,requestedTo:v.payload?.to,columns:v.primitive.columns.length,from:v.primitive.columns[0]?.availableAt,to:v.primitive.columns.at(-1)?.availableAt,memory:(performance as any).memory?.usedJSHeapSize};});
  if(last){samples.push({ms:Date.now()-start,...last});if(firstMs===undefined&&last.diagnostics.cells>0)firstMs=Date.now()-start;
   if(firstMs!==undefined&&(candidate?last.prepared?.complete:last.requestedFrom!==undefined&&last.historyLoading!==true&&last.diagnostics.acquisition!==undefined)){completeMs=Date.now()-start;break;}}
  await page.waitForTimeout(candidate?100:1000);
 }
 const initialRequests=responses.length;let liveResult:any,liveError:string|undefined;
 if(live&&completeMs!==undefined){const generation=last.diagnostics.prepared.generation;
  try{await page.waitForFunction(g=>{const p=[...(window as any).__terminal.panels.values()][0] as any,v=p?.liquidationMapView;return v?.tileView?.manifest.generation>g&&v.primitive.profile!==undefined;},generation,{timeout:45000});}catch(error){liveError=String(error);}
  liveResult=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView;return{generation:v.tileView.manifest.generation,through:v.tileView.manifest.through,profileAt:v.primitive.profile?.availableAt,profileCells:v.primitive.profile?.cells.length,status:v.status.textContent,diagnostics:v.diagnostics()};});
 }
 const result={injectedFailure,liveError,kind:'real-Pi-production-build-staging',browser:foregroundSelected()?'sandboxed foreground Chromium on Pi':'sandboxed headless Chromium',firstMs,completeMs,last,initialRequests,live:liveResult,requests:responses.length,responses,samples};
 await writeFile(`artifacts/liquidation-heatmap-r1/${artifact}-real.json`,JSON.stringify(result,null,2));await page.screenshot({path:`artifacts/liquidation-heatmap-r1/${artifact}-real.png`});
 console.log(JSON.stringify({firstMs,completeMs,last,live:liveResult,requests:responses.length}));expect(firstMs).toBeDefined();expect(completeMs).toBeDefined();expect(liveError).toBeUndefined();
 if(live){expect(responses.filter(r=>r.url.includes('/v2/liquidation-map/manifest?'))).toHaveLength(injectedFailure?2:1);expect(responses.some(r=>r.url.includes('/v2/liquidation-map/edge?')&&r.status===200)).toBe(true);}
});
