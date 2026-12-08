import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {selectChartInterval} from './interval-actions';
import {nativeInstance} from '../../src/indicators/model';
import {stagingClientEvidence} from './staging-evidence';
import {stagingAggregationCacheModeBlockReason} from '../staging-aggregation-cache-mode';

const TREV_PRESETS={
 '21-14':{label:'TR 21–14',spec:{version:1,kind:'trend-reversal',continuation:'21',reversal:'14',distanceUnit:'ticks'}},
 '32-19':{label:'TR 32–19',spec:{version:1,kind:'trend-reversal',continuation:'32',reversal:'19',distanceUnit:'ticks'}},
 '250-150':{label:'TR 250–150',spec:{version:1,kind:'trend-reversal',continuation:'250',reversal:'150',distanceUnit:'ticks'}},
 '70-42':{label:'TR 70–42',spec:{version:1,kind:'trend-reversal',continuation:'70',reversal:'42',distanceUnit:'ticks'}},
 '150-90':{label:'TR 150–90',spec:{version:1,kind:'trend-reversal',continuation:'150',reversal:'90',distanceUnit:'ticks'}},
 '100-60':{label:'TR 100–60',spec:{version:1,kind:'trend-reversal',continuation:'100',reversal:'60',distanceUnit:'ticks'}},
 '400-250':{label:'TR 400–250',spec:{version:1,kind:'trend-reversal',continuation:'400',reversal:'250',distanceUnit:'ticks'}},
} as const;

test('TRev preset initializes from genuine staging executions and renders footprints',async({page})=>{
 test.skip(process.env.IQ_AGGREGATION_STAGING_ACCEPTANCE!=='1','Explicit genuine staging selection required');
 test.setTimeout(process.env.IQ_AGGREGATION_HISTORY_PAGE==='1'?480000:360000);
 const artifactPrefix=process.env.IQ_AGGREGATION_RECEIPT_PREFIX??'staging-large-trev-cold-start';
 if(!/^[a-z0-9-]{1,80}$/.test(artifactPrefix))throw Error('Invalid aggregation receipt prefix');
 const targetPresetKey=process.env.IQ_AGGREGATION_TREV_PRESET??'400-250',targetPreset=TREV_PRESETS[targetPresetKey as keyof typeof TREV_PRESETS];
 if(!targetPreset)throw Error('Unsupported staging TRev preset');
 const targetMarket=process.env.IQ_AGGREGATION_MARKET??'perpetual';
 if(targetMarket!=='spot'&&targetMarket!=='perpetual')throw Error('Unsupported staging aggregation market');
 const cacheMode=process.env.IQ_AGGREGATION_CACHE_MODE??'cold';
 if(cacheMode!=='cold'&&cacheMode!=='warm')throw Error('Invalid aggregation cache mode');
 const firstDataTimeoutMs=Number(process.env.IQ_AGGREGATION_FIRST_DATA_TIMEOUT_MS??120000);
 if(!Number.isSafeInteger(firstDataTimeoutMs)||firstDataTimeoutMs<1000||firstDataTimeoutMs>120000)throw Error('Invalid first-data diagnostic timeout');
 const firstUseRowPrice=Number(process.env.IQ_AGGREGATION_ROW_PRICE??(targetMarket==='spot'?'0.01':'0.1'));
 if(!Number.isFinite(firstUseRowPrice)||firstUseRowPrice<=0)throw Error('Invalid first-use row price');
 const cachePreflightPath=`artifacts/candle-aggregation-r1/${artifactPrefix}-cache-preflight.json`;
 const summarizeCache=(jobs:any[])=>({descriptors:jobs.length,withCanonicalRecords:jobs.filter(job=>Number.isSafeInteger(job.records)&&job.records>0).length,completeCanonicalRanges:jobs.filter(job=>job.complete===true&&Number.isSafeInteger(job.records)&&job.records>0).length,records:jobs.map(job=>job.records)});
 const describeCache=(value:ReturnType<typeof summarizeCache>)=>`${value.descriptors} target descriptor(s), ${value.withCanonicalRecords} with canonical records, ${value.completeCanonicalRanges} complete`;
 const readCachePreflight=()=>{
  const snapshot=JSON.parse(execFileSync(process.execPath,[join(process.cwd(),'scripts/staging-aggregation-cache-preflight.mjs'),targetPresetKey,targetMarket,String(firstUseRowPrice)],{encoding:'utf8',timeout:60000}));
  if(snapshot.version!==1||snapshot.target?.preset!==targetPresetKey||snapshot.target?.market!==targetMarket||snapshot.target?.rowPrice!==String(firstUseRowPrice)||snapshot.worker?.enabled!==true||!Array.isArray(snapshot.cache?.matchingSpecJobs)||!Array.isArray(snapshot.cache?.matchingIdentityJobs))throw Error('Invalid staging aggregation cache preflight');
  return snapshot;
 };
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
 const cachePreflight:any={version:1,targetPresetKey,targetMarket,firstUseRowPrice,before:readCachePreflight(),after:null,
  limitations:['The read-only inventory checks exact-spec descriptors across row prices and exact-spec/row-price identity immediately before chart selection; it does not lock against another concurrent staging client.','A matching descriptor is not proof that its canonical records cover the requested viewport; completeness and record counts are reported separately.']};
 await writeFile(cachePreflightPath,JSON.stringify(cachePreflight,null,2));
 const cacheStateBefore=summarizeCache(cachePreflight.before.cache.matchingIdentityJobs);
 const cacheModeBlockReason=stagingAggregationCacheModeBlockReason(cacheMode,targetPreset.label,String(firstUseRowPrice),cachePreflight.before.cache);
 if(cacheModeBlockReason)throw Error(cacheModeBlockReason);
 const started=Date.now(),errors:string[]=[],responses:{status:number;detail:string|null;wireVersion:string|null;market:string|null;rowPrice:string|null;elapsedMs:number;bytes:number|null;requestWindow:{spec:string|null;from:string|null;to:string|null;originId:string|null;beforeFirstExecution:string|null};frame?:{state?:string|null;candles?:number|null;first?:{firstExecution?:string}|null;last?:{firstExecution?:string}|null}|null}[]=[];
 const readRenderDiagnostics=()=>page.evaluate(()=>{
  const p=(window as any).__largeTrevPanel,e=p?.engine,c=e?.chart,r=c?.getVisibleLogicalRange(),layer=c?.dataLayer,stats=e?.footprint?.stats?.()??[],rows=p?.presentationCandles?.()??[],engineProfiles=e?.footprintBars??[];
  const from=r&&layer?layer.indexToTimeFloat(Math.floor(r.from)-1):undefined,to=r&&layer?layer.indexToTimeFloat(Math.ceil(r.to)+1):undefined,visibleStats=Number.isFinite(from)&&Number.isFinite(to)?stats.filter((row:any)=>Number(row.time)>=from&&Number(row.time)<=to):[],visibleProfiles=Number.isFinite(from)&&Number.isFinite(to)?(p?.footprintBars??[]).filter((bar:any)=>Number(bar.aggregationOrderKey)>=from&&Number(bar.aggregationOrderKey)<=to&&bar.cells?.length>0):[];
  const priceRange=c?.panes?.()[0]?.priceScale?.priceRange?.()??null,barDetail=(bar:any)=>({key:bar.aggregationOrderKey,time:bar.time,open:bar.open,high:bar.high,low:bar.low,close:bar.close,cells:bar.cells?.length??0,minCell:bar.cells?.length?Math.min(...bar.cells.map((cell:any)=>cell.price)):null,maxCell:bar.cells?.length?Math.max(...bar.cells.map((cell:any)=>cell.price)):null});
  const engineVisibleProfiles=Number.isFinite(from)&&Number.isFinite(to)?engineProfiles.filter((bar:any)=>Number(bar.time)>=from&&Number(bar.time)<=to):[];
  const component=p?.executionComponent,componentKeys=new Set<number>(e?.executionComponentDiagnostics?.().keys??[]);
  return {displayMode:e?.displayMode??null,component:component?{first:component.first,last:component.last,active:component.active,before:component.before,after:component.after,keys:component.keys.length}:null,
   runs:p?.executionRuns?.map((run:any)=>({first:run.first,last:run.last,active:run.active,before:run.before,after:run.after,keys:run.keys.length}))??[],renderer:(()=>{const value=e?.executionComponentDiagnostics?.();return value?{axis:value.axis,candles:value.candles,profiles:value.profiles,keyCount:value.keys?.length??null,firstKey:value.keys?.[0]??null,lastKey:value.keys?.at(-1)??null}:null;})(),candleDomain:e?.candleDomainDiagnostics?.()??null,
   visibleRange:r??null,visibleAxisRange:{from,to},visibleCandles:rows.filter((bar:any)=>Number(bar.aggregationOrderKey)>=Number(from)&&Number(bar.aggregationOrderKey)<=Number(to)).length,
   visibleProfileMembership:visibleProfiles.map((bar:any)=>({key:bar.aggregationOrderKey,inExecutionComponent:componentKeys.size===0||componentKeys.has(bar.aggregationOrderKey)})),
   priceRange,footprintSliceKey:e?.footprintSliceKey??null,statsCount:stats.length,statsTimeRange:stats.length?{first:stats[0]?.time,last:stats.at(-1)?.time}:null,engineProfileTimeRange:engineProfiles.length?{first:engineProfiles[0]?.time,last:engineProfiles.at(-1)?.time}:null,engineVisibleProfiles:engineVisibleProfiles.slice(0,12).map(barDetail),
   panelCandles:p?.candles?.length??0,panelFootprintBars:p?.footprintBars?.length??0,panelFootprintBarsWithCells:p?.footprintBars?.filter((bar:any)=>bar.cells?.length>0).length??0,visibleFootprintBars:visibleProfiles.length,visibleFootprintStats:visibleStats.length,visibleFootprintTimes:visibleStats.map((row:any)=>row.time),visibleProfiles:visibleProfiles.slice(0,12).map(barDetail),visibleStats:visibleStats.slice(0,12)};
 });
 page.on('pageerror',error=>errors.push(error.message));
 page.on('response',response=>{
  if(!response.url().includes('/v2/history/aggregation?'))return;
  void (async()=>{
   const url=new URL(response.url()),length=response.headers()['content-length'];let body:any;
   try{body=await response.json();}catch{}
   const frame=body?.frame??body,entry={status:response.status(),detail:url.searchParams.get('detail'),wireVersion:url.searchParams.get('wireVersion'),market:url.searchParams.get('market'),rowPrice:url.searchParams.get('rowPrice'),elapsedMs:Date.now()-started,bytes:length?Number(length):null,
    requestWindow:{spec:url.searchParams.get('spec'),from:url.searchParams.get('from'),to:url.searchParams.get('to'),originId:url.searchParams.get('originId'),beforeFirstExecution:url.searchParams.get('beforeFirstExecution')},
    frame:frame&&typeof frame==='object'?{kind:frame.kind??null,state:frame.state??null,candles:Array.isArray(frame.candles)?frame.candles.length:null,progress:frame.progress??null,coverage:frame.coverage??null,origin:frame.origin??null,
     first:Array.isArray(frame.candles)&&frame.candles.length?(({id,firstExecution,lastExecution,openTimeMs,closeTimeMs,closed}:any)=>({id,firstExecution,lastExecution,openTimeMs,closeTimeMs,closed}))(frame.candles[0]):null,
     last:Array.isArray(frame.candles)&&frame.candles.length?(({id,firstExecution,lastExecution,openTimeMs,closeTimeMs,closed}:any)=>({id,firstExecution,lastExecution,openTimeMs,closeTimeMs,closed}))(frame.candles.at(-1)):null,error:frame.error??null}:null};
   responses.push(entry);
   const previous=responses.at(-2)?.frame as any,current=entry.frame as any;
   if(responses.length===1||responses.length%15===0||JSON.stringify(previous?.progress)!==JSON.stringify(current?.progress)||current?.state==='unavailable')console.log('LARGE_TREV_RESPONSE',JSON.stringify(entry));
  })();
 });
 page.on('requestfailed',request=>{if(request.url().includes('/v2/history/aggregation?'))console.log('LARGE_TREV_REQUEST_FAILED',JSON.stringify({url:new URL(request.url()).pathname,error:request.failure()?.errorText}));});
 await page.addInitScript(()=>{try{localStorage.setItem('basis.theme.v1','dark');}catch{}});
 await page.goto('/');
 await page.waitForFunction(()=>Boolean((window as any).__terminal),{},{timeout:30000});
 await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark',{},{timeout:5000});
 if(await page.evaluate(()=>(window as any).__terminal.panels.size===0))await page.getByRole('button',{name:'Add chart',exact:true}).click();
 await page.evaluate(targetMarket=>{
  const p=[...(window as any).__terminal?.panels.values()??[]].find((candidate:any)=>candidate.selection.venue==='binance');
  if(!p)throw Error('No Binance chart is available for the staging aggregation run');
  (window as any).__largeTrevPanel=p;
  if((p.selection.market??'perpetual')!==targetMarket)p.select({...p.selection,market:targetMarket});
 },targetMarket);
 await page.waitForFunction(targetMarket=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&(p.selection.market??'perpetual')===targetMarket&&p.candles.length>100&&p.status.state==='live'),targetMarket,{timeout:90000});
 const panel=page.locator('.candle-panel').filter({has:page.getByRole('button',{name:'Chart market',exact:true}).filter({hasText:'Binance'})}).first();
 let firstDataSnapshot:any=null;
 const captureFailure=async(stage:'first-data'|'live-advance'|'footprint'|'history-page'|'reload',timeoutMs:number,error:unknown)=>{
  try{cachePreflight.after=readCachePreflight();}catch(cacheError){cachePreflight.afterError=cacheError instanceof Error?cacheError.message:String(cacheError);}
  await writeFile(cachePreflightPath,JSON.stringify(cachePreflight,null,2));
  await page.evaluate(()=>{(window as any).__terminal?.feed?.send({type:'diagnostics'});});
  await page.waitForTimeout(250);
  const snapshot=await page.evaluate(()=>{
   const t=(window as any).__terminal,p=(window as any).__largeTrevPanel;
   return {fixture:t?.feed?.diagnostics?.fixture,market:p?.selection?.market,selection:p?.selection?.aggregation,rowPrice:p?.selection?.rowPrice,status:p?.status,candles:p?.candles?.length,footprintBars:p?.footprintBars?.length,executionAggregation:t?.feed?.diagnostics?.executionAggregation,sourceCapabilities:p?.aggregationCapabilities};
  });
  const render=await readRenderDiagnostics();
  const screenshotPath=`artifacts/candle-aggregation-r1/${artifactPrefix}${stage==='first-data'?'':`-${stage}`}-failure.png`;
  const failure:any={evidence:`Failed the ${stage} gate for ${targetPreset.label}; read-only preflight found ${describeCache(cacheStateBefore)} before selection. Captured source and renderer diagnostics; not acceptance.`,failureStage:stage,timeoutMs,error:error instanceof Error?error.message:String(error),firstDataTimeoutMs,cacheMode,cacheStateBefore,firstUseRowPrice,targetPresetKey,cachePreflightPath,cachePreflightBefore:cachePreflight.before,cachePreflightAfter:cachePreflight.after??null,cachePreflightAfterError:cachePreflight.afterError??null,clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),platform:process.arch,aggregation:targetPreset.spec,firstDataSnapshot,snapshot,render,responseCount:responses.length,responseProgress:responses.filter((row,i)=>i===0||i===responses.length-1||JSON.stringify((responses[i-1]?.frame as any)?.progress)!==JSON.stringify((row.frame as any)?.progress)),errors,screenshotPath};
  try{await panel.screenshot({path:screenshotPath});}catch(screenshotError){failure.screenshotError=screenshotError instanceof Error?screenshotError.message:String(screenshotError);}
  const failurePath=`artifacts/candle-aggregation-r1/${artifactPrefix}${stage==='first-data'?'':`-${stage}`}-failure.json`;
  await writeFile(failurePath,JSON.stringify(failure,null,2));
  console.log('LARGE_TREV_FAILURE',JSON.stringify(failure));
 };
 await page.evaluate(()=>{
  const t=(window as any).__terminal;(window as any).__largeTrevPanel=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance');
  t.feed.send({type:'diagnostics'});
 });
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.fixture)).toBe(false);
 await page.evaluate(rowPrice=>{
  const p=(window as any).__largeTrevPanel;p.select({...p.selection,rowPrice});
 },firstUseRowPrice);
 await page.waitForFunction(rowPrice=>(window as any).__largeTrevPanel?.selection.rowPrice===rowPrice,firstUseRowPrice,{timeout:10000});
 const switchStarted=Date.now();
 await selectChartInterval(panel,targetPreset.label);
 let visibleWindowFromMs:number|undefined;
 try{
  await expect.poll(async()=>{
  const liveRequest=responses.find(r=>r.detail==='candles'&&r.wireVersion==='6'&&r.market===targetMarket&&r.rowPrice===String(firstUseRowPrice)&&r.requestWindow.originId===null);
   const from=Number(liveRequest?.requestWindow.from);if(!Number.isSafeInteger(from))return false;
   visibleWindowFromMs=from;
   const matches=await page.evaluate(({expected,from})=>{
    const p=(window as any).__largeTrevPanel,visible=p?.candles?.filter((c:any)=>Number(c.aggregationCloseMs)>=from&&Number(c.aggregationCloseMs)<=Date.now()+10000)??[];
    return p?.selection?.aggregation?.kind==='trend-reversal'&&p.selection.aggregation.continuation===expected.continuation&&p.selection.aggregation.reversal===expected.reversal&&visible.length>=5&&visible.every((c:any)=>c.aggregationOrderKey!==undefined);
   },{expected:targetPreset.spec,from});
   const render=await readRenderDiagnostics();
   return matches&&render.visibleCandles>=5;
  },{timeout:firstDataTimeoutMs}).toBe(true);
 }catch(error){
  await captureFailure('first-data',firstDataTimeoutMs,error);
  throw error;
 }
 const firstDataMs=Date.now()-switchStarted;
 const firstDataRender=await readRenderDiagnostics();
 firstDataSnapshot=await page.evaluate(from=>{
  const p=(window as any).__largeTrevPanel,visible=p.candles.filter((c:any)=>Number(c.aggregationCloseMs)>=from&&Number(c.aggregationCloseMs)<=Date.now()+10000);
  return {bars:visible.length,firstExecution:visible[0]?.aggregationFirstExecution,lastExecution:visible.at(-1)?.aggregationLastExecution,status:p.status};
 },visibleWindowFromMs!);
 firstDataSnapshot.render=firstDataRender;
 expect(firstDataSnapshot.bars).toBeGreaterThanOrEqual(5);
 expect(firstDataRender.visibleCandles).toBeGreaterThanOrEqual(5);
 cachePreflight.after=readCachePreflight();
 if(cachePreflight.after.worker.build!==cachePreflight.before.worker.build)throw Error(`${targetMarket} aggregation worker changed during first-use acceptance`);
  if(cachePreflight.after.cache.matchingIdentityJobs.length===0)throw Error('First-use response produced no persisted TRev descriptor for the selected row price');
 await writeFile(cachePreflightPath,JSON.stringify(cachePreflight,null,2));
 const first=await page.evaluate(()=>{
  const p=(window as any).__largeTrevPanel;
  return {lastExecution:p.candles.at(-1)?.aggregationLastExecution,keys:p.candles.map((c:any)=>c.aggregationOrderKey),status:p.status,candles:p.candles.length,unknownOrdinals:p.candles.filter((c:any)=>c.aggregationOrdinal===undefined).length};
 });
 expect(first.keys.length).toBe(first.candles);
 expect(new Set(first.keys).size).toBe(first.keys.length);
 expect(first.lastExecution).toBeTruthy();
 await expect.poll(()=>responses.some(r=>r.status===200&&r.wireVersion==='6'&&r.market===targetMarket&&r.rowPrice===String(firstUseRowPrice)),{timeout:10000}).toBe(true);
 try{
  await page.waitForFunction(last=>{
   const p=(window as any).__largeTrevPanel;
   return Number(p.candles.at(-1)?.aggregationLastExecution?.split(':').at(-1))>Number(last.split(':').at(-1));
  },first.lastExecution,{timeout:90000});
 }catch(error){
  await captureFailure('live-advance',90000,error);
  throw error;
 }
 const liveAdvanceMs=Date.now()-switchStarted;
 const footprint=nativeInstance('native.footprint',{rowPrice:1,units:'btc'});
 const footprintStarted=Date.now();
 await page.evaluate(footprint=>{
  const p=(window as any).__largeTrevPanel;
  p.select({...p.selection,type:'footprint',rowPrice:1,indicators:[footprint]});
 },footprint);
 try{
  await page.waitForFunction(()=>{
   const p=(window as any).__largeTrevPanel;
   return p.engine.displayMode==='footprint'&&p.footprintBars.length>=5&&p.footprintBars.every((b:any)=>b.aggregationOrderKey!==undefined)&&p.engine.footprint?.stats().length>0;
  },{},{timeout:120000});
 }catch(error){
  await captureFailure('footprint',120000,error);
  throw error;
 }
 const footprintReadyMs=Date.now()-footprintStarted;
 let historyPage:any=null,historyPageMs:number|null=null,historyPageBars:any[]=[];
 if(process.env.IQ_AGGREGATION_HISTORY_PAGE==='1'){
  const historyStarted=Date.now(),before=await page.evaluate(()=>{
   const p=(window as any).__largeTrevPanel,first=p.presentationCandles()[0];
   return {firstExecution:first?.aggregationFirstExecution,firstOrderKey:first?.aggregationOrderKey,candles:p.candles.length};
  });
  if(typeof before.firstExecution!=='string')throw Error('TRev viewport has no earlier-page execution boundary');
  await panel.getByRole('button',{name:'Load earlier candles',exact:true}).click();
  try{
   await page.waitForFunction(boundary=>{
    const p=(window as any).__largeTrevPanel,event=p?.executionHistory?.get(boundary);
    return Boolean(event&&event.state!=='loading');
   },before.firstExecution,{timeout:120000});
  }catch(error){
   await captureFailure('history-page',120000,error);
   throw error;
  }
  historyPage=await page.evaluate(boundary=>{
   const p=(window as any).__largeTrevPanel,event=p.executionHistory.get(boundary),beforeSequence=Number(boundary.split(':').at(-1));
   return {beforeFirstExecution:boundary,beforeOrderKey:p.executionHistory.get(boundary)?.beforeFirstExecution===boundary?beforeSequence:null,event:event?{state:event.state,loadedCandles:event.loadedCandles,retryable:event.retryable}:null,
    firstExecutionAfter:p.presentationCandles()[0]?.aggregationFirstExecution,firstOrderKeyAfter:p.presentationCandles()[0]?.aggregationOrderKey,
    olderCandles:p.candles.filter((c:any)=>Number(c.aggregationOrderKey)<beforeSequence).length,candlesAfter:p.candles.length};
  },before.firstExecution);
  historyPageBars=await page.evaluate(boundary=>{
   const p=(window as any).__largeTrevPanel,before=Number(boundary.split(':').at(-1));
   return p.candles.filter((c:any)=>c.closed&&Number(c.aggregationOrderKey)<before).sort((a:any,b:any)=>Number(a.aggregationOrderKey)-Number(b.aggregationOrderKey)).map((c:any)=>({key:Number(c.aggregationOrderKey),id:c.aggregationId,firstExecution:c.aggregationFirstExecution,lastExecution:c.aggregationLastExecution,open:c.o,high:c.h,low:c.l,close:c.c,volume:c.v,closed:c.closed}));
  },before.firstExecution);
  if(historyPageBars.length===0)throw Error('Earlier TRev page returned no closed candles for reload comparison');
  historyPage.pageReplay={loadedClosedCandles:historyPageBars.length,sha256:createHash('sha256').update(JSON.stringify(historyPageBars)).digest('hex'),firstKey:historyPageBars[0]!.key,lastKey:historyPageBars.at(-1)!.key};
  historyPage.renderBefore=await readRenderDiagnostics();
  historyPageMs=Date.now()-historyStarted;
  if(historyPage.event?.state!=='ready'||historyPage.event.loadedCandles<1||historyPage.olderCandles<1){
   const error=new Error(`Earlier TRev page did not add retained candles: ${JSON.stringify(historyPage)}`);
   await captureFailure('history-page',120000,error);
   throw error;
  }
  try{
   const alreadyInSelectedRun=await page.evaluate(boundary=>{
    const p=(window as any).__largeTrevPanel,selected=new Set(p?.engine?.executionComponentDiagnostics?.().keys??[]),candles=p?.presentationCandles?.()??[];
    return Boolean(p?.executionRuns?.some((run:any)=>run.first<boundary&&run.last>=boundary&&run.keys.length===selected.size&&run.keys.every((key:number)=>selected.has(key)))&&candles.some((c:any)=>Number(c.aggregationOrderKey)<boundary));
   },historyPage.beforeOrderKey);
   if(!alreadyInSelectedRun){
    const earlierControl=panel.getByRole('button',{name:'View earlier cached range',exact:true});
    await expect(earlierControl).toBeVisible();
    await earlierControl.click();
    await page.waitForFunction(boundary=>{
     const p=(window as any).__largeTrevPanel,component=p?.executionComponent;
     return Boolean(component&&component.first<boundary&&!component.active);
    },historyPage.beforeOrderKey,{timeout:20000});
   }
   const earlierViewport=await page.evaluate(boundary=>{
    const p=(window as any).__largeTrevPanel,rows=p.presentationCandles(),older=rows.filter((c:any)=>Number(c.aggregationOrderKey)<boundary),layer=p.engine.chart.dataLayer;
    if(!older.length)return null;
    const sample=older[Math.floor(older.length/2)],index=layer.timeToIndexFloat(sample.aggregationOrderKey),from=Math.max(0,index-2),to=Math.min(layer.baseIndex,index+3);
    p.engine.setRange({from,to});
    const axisFrom=layer.indexToTimeFloat(Math.floor(from)-1),axisTo=layer.indexToTimeFloat(Math.ceil(to)+1);
    return {first:older[0].aggregationOrderKey,last:older.at(-1).aggregationOrderKey,selected:sample.aggregationOrderKey,componentFirst:p.executionComponent?.first,componentLast:p.executionComponent?.last,componentActive:p.executionComponent?.active,from,to,axisFrom,axisTo,axis:layer.length};
   },historyPage.beforeOrderKey);
   if(!earlierViewport)throw new Error('Earlier page contained no execution candles before its boundary');
   await page.waitForFunction(({from,to})=>{
    const p=(window as any).__largeTrevPanel,r=p?.engine?.chart?.getVisibleLogicalRange();
    return Boolean(r&&Math.abs(r.from-from)<0.5&&Math.abs(r.to-to)<0.5);
   },earlierViewport,{timeout:20000});
   await expect.poll(()=>responses.some(response=>{
    if(response.detail!=='footprint'||response.wireVersion!=='6'||response.market!==targetMarket||response.requestWindow.beforeFirstExecution===null||response.frame?.state!=='ready'||!response.frame.candles)return false;
    const first=Number(response.frame.first?.firstExecution?.split(':').at(-1)),last=Number(response.frame.last?.firstExecution?.split(':').at(-1));
    return Number.isSafeInteger(first)&&Number.isSafeInteger(last)&&first<=earlierViewport.axisFrom&&last>=earlierViewport.axisTo;
   }),{timeout:120000,intervals:[250,500,1000]}).toBe(true);
   const footprintHistory=responses.find(response=>{
    if(response.detail!=='footprint'||response.wireVersion!=='6'||response.market!==targetMarket||response.requestWindow.beforeFirstExecution===null||response.frame?.state!=='ready'||!response.frame.candles)return false;
    const first=Number(response.frame.first?.firstExecution?.split(':').at(-1)),last=Number(response.frame.last?.firstExecution?.split(':').at(-1));
    return Number.isSafeInteger(first)&&Number.isSafeInteger(last)&&first<=earlierViewport.axisFrom&&last>=earlierViewport.axisTo;
   })!;
   const footprintFrame=footprintHistory.frame;
   if(!footprintFrame||!footprintFrame.first?.firstExecution||!footprintFrame.last?.firstExecution)throw Error('Ready earlier Footprint history response omitted its execution bounds');
   historyPage.footprintHistory={elapsedMs:footprintHistory.elapsedMs,bars:footprintFrame.candles,firstExecution:footprintFrame.first.firstExecution,lastExecution:footprintFrame.last.firstExecution};
   await page.waitForFunction(({axisFrom,axisTo})=>{
    const p=(window as any).__largeTrevPanel,e=p?.engine,profiles=p?.footprintBars??[],stats=e?.footprint?.stats?.()??[];
    return e?.displayMode==='footprint'&&profiles.some((bar:any)=>bar.aggregationOrderKey>=axisFrom&&bar.aggregationOrderKey<=axisTo&&bar.cells?.length>0)&&stats.some((row:any)=>row.time>=axisFrom&&row.time<=axisTo);
   },earlierViewport,{timeout:20000});
   historyPage.earlierRange={...earlierViewport,render:null,footprintHistory:historyPage.footprintHistory};
   historyPage.earlierRange.render=await readRenderDiagnostics();
   await panel.screenshot({path:`artifacts/candle-aggregation-r1/${artifactPrefix}-earlier-page-footprint.png`});
   if(historyPage.earlierRange.first>=historyPage.beforeOrderKey||historyPage.earlierRange.render.visibleAxisRange.from>=historyPage.beforeOrderKey||historyPage.earlierRange.render.visibleCandles<1||historyPage.earlierRange.render.visibleFootprintBars<1||historyPage.earlierRange.render.visibleFootprintStats<1){
    throw new Error(`Earlier TRev range did not render candles and Footprint: ${JSON.stringify(historyPage.earlierRange)}`);
   }
   const laterControl=panel.getByRole('button',{name:'View later cached range',exact:true});
   if(await laterControl.isVisible()){
    await laterControl.click();
    await page.waitForFunction(boundary=>{
     const p=(window as any).__largeTrevPanel,component=p?.executionComponent;
     return Boolean(component?.active&&component.last>=boundary);
    },historyPage.beforeOrderKey,{timeout:20000});
    historyPage.laterRange=await page.evaluate(()=>{
     const p=(window as any).__largeTrevPanel,component=p.executionComponent;
     return {navigation:'range-control',first:component?.first,last:component?.last,active:component?.active};
    });
   }else{
    historyPage.laterRange=await page.evaluate(()=>{
     const p=(window as any).__largeTrevPanel,layer=p.engine.chart.dataLayer,from=Math.max(0,layer.baseIndex-10),to=layer.baseIndex+1;
     p.engine.chart.setVisibleLogicalRange({from,to});
     return {navigation:'active-run-viewport',from,to,first:p.executionComponent?.first,last:p.executionComponent?.last,active:p.executionComponent?.active};
    });
    await page.waitForFunction(()=>{
     const p=(window as any).__largeTrevPanel,layer=p?.engine?.chart?.dataLayer,r=p?.engine?.chart?.getVisibleLogicalRange();
     return Boolean(layer&&r&&r.to>=layer.baseIndex-.25&&p.executionComponent?.active);
    },{},{timeout:20000});
   }
   await page.waitForFunction(()=>{
    const p=(window as any).__largeTrevPanel,e=p?.engine;
    return e?.displayMode==='footprint'&&e.footprint?.stats?.().length>0&&e.executionComponentDiagnostics?.().profiles>0;
   },{},{timeout:20000});
   historyPage.laterRange.render=await readRenderDiagnostics();
  }catch(error){
   historyPage.renderAfterRangeNavigation=await readRenderDiagnostics();
   await captureFailure('history-page',20000,new Error(`Cached earlier-range render/navigation failed: ${error instanceof Error?error.message:String(error)}; ${JSON.stringify(historyPage)}`));
   throw error;
  }
  try{
   await page.waitForFunction(()=>{
    const p=(window as any).__largeTrevPanel,e=p?.engine;
    return e?.displayMode==='footprint'&&e.footprint?.stats?.().length>0&&e.executionComponentDiagnostics?.().profiles>0;
   },{},{timeout:20000});
  }catch(error){
   historyPage.renderAfter=await readRenderDiagnostics();
   await captureFailure('history-page',20000,new Error(`Earlier-page data loaded but visible Footprint did not recover: ${JSON.stringify(historyPage)}; ${error instanceof Error?error.message:String(error)}`));
   throw error;
  }
  historyPage.renderAfter=await readRenderDiagnostics();
  cachePreflight.final=readCachePreflight();
  await writeFile(cachePreflightPath,JSON.stringify(cachePreflight,null,2));
 }
 if(historyPage){
  const reloadBefore=await page.evaluate(()=>{
   const p=(window as any).__largeTrevPanel;
   return p.presentationCandles().filter((c:any)=>c.closed&&Number.isSafeInteger(c.aggregationOrderKey)).slice(-5).map((c:any)=>({key:c.aggregationOrderKey,id:c.aggregationId,firstExecution:c.aggregationFirstExecution,lastExecution:c.aggregationLastExecution,open:c.o,high:c.h,low:c.l,close:c.c,volume:c.v,closed:c.closed}));
  });
  if(reloadBefore.length!==5)throw Error('TRev reload parity needs five closed execution candles');
  try{
   const reloadResponseStart=responses.length;
   await page.reload();
  await page.waitForFunction(({spec,keys,minimum,targetMarket})=>{
    const t=(window as any).__terminal,p=[...(t?.panels.values()??[])].find((x:any)=>x.selection.venue==='binance'&&(x.selection.market??'perpetual')===targetMarket);
    if(!p)return false;(window as any).__largeTrevPanel=p;
    const a=p.selection.aggregation,rows=p.presentationCandles?.()??[],matched=rows.filter((c:any)=>keys.includes(Number(c.aggregationOrderKey))).length;
    return a?.kind==='trend-reversal'&&a.continuation===spec.continuation&&a.reversal===spec.reversal&&a.distanceUnit===spec.distanceUnit&&p.selection.type==='footprint'&&p.status.state==='live'&&matched>=minimum;
   },{spec:targetPreset.spec,keys:reloadBefore.map((c:any)=>c.key),minimum:Math.min(3,reloadBefore.length),targetMarket},{timeout:120000});
   await expect.poll(()=>responses.slice(reloadResponseStart).some(row=>row.wireVersion==='6'&&row.market===targetMarket),{timeout:10000}).toBe(true);
   const reloadAfter=await page.evaluate(keys=>{
    const p=(window as any).__largeTrevPanel,byKey=new Map(p.presentationCandles().map((c:any)=>[c.aggregationOrderKey,c]));
    return keys.map((key:number)=>{const c=byKey.get(key) as any;return c?{key:c.aggregationOrderKey,id:c.aggregationId,firstExecution:c.aggregationFirstExecution,lastExecution:c.aggregationLastExecution,open:c.o,high:c.h,low:c.l,close:c.c,volume:c.v,closed:c.closed}:null;});
   },reloadBefore.map((c:any)=>c.key));
   const reloaded=reloadAfter.filter(Boolean);
   if(reloaded.length!==reloadBefore.length||JSON.stringify(reloaded)!==JSON.stringify(reloadBefore))throw Error(`Reloaded closed execution candles changed: ${JSON.stringify({reloadBefore,reloadAfter})}`);
   historyPage.reloadParity={selectionRestored:true,typeRestored:'footprint',wireVersion:'6',matchedClosedCandles:reloaded.length,bars:reloaded};
   const replayBoundary=historyPage.beforeFirstExecution;
   await page.evaluate(boundary=>{
    const p=(window as any).__largeTrevPanel,first=p?.presentationCandles?.()[0];
    if(!first||typeof boundary!=='string')throw Error('Reloaded TRev chart has no execution boundary for earlier-page replay');
    p.feed.requestCandleViewport(p.params.api.id,first.t,Date.now()+5000,[],undefined,boundary);
   },replayBoundary);
   const replayKeys=historyPageBars.slice(0,Math.min(3,historyPageBars.length)).map((bar:any)=>bar.key);
   await page.waitForFunction(({boundary,keys})=>{
    const p=(window as any).__largeTrevPanel,event=p?.executionHistory?.get(boundary),loaded=new Set((p?.candles??[]).filter((c:any)=>c.closed).map((c:any)=>Number(c.aggregationOrderKey)));
    return Boolean(event?.state==='ready'&&event.loadedCandles>0&&keys.filter((key:number)=>loaded.has(key)).length===keys.length);
   },{boundary:replayBoundary,keys:replayKeys},{timeout:120000});
   const reloadedEarlierBars=await page.evaluate(boundary=>{
    const p=(window as any).__largeTrevPanel,before=Number(boundary.split(':').at(-1));
    return p.candles.filter((c:any)=>c.closed&&Number(c.aggregationOrderKey)<before).sort((a:any,b:any)=>Number(a.aggregationOrderKey)-Number(b.aggregationOrderKey)).map((c:any)=>({key:Number(c.aggregationOrderKey),id:c.aggregationId,firstExecution:c.aggregationFirstExecution,lastExecution:c.aggregationLastExecution,open:c.o,high:c.h,low:c.l,close:c.c,volume:c.v,closed:c.closed}));
   },replayBoundary);
   const earlierByKey=new Map(historyPageBars.map((bar:any)=>[bar.key,bar])),matchingEarlierBars=reloadedEarlierBars.filter((bar:any)=>earlierByKey.has(bar.key)),reloadedEarlierByKey=new Map(reloadedEarlierBars.map((bar:any)=>[bar.key,bar]));
   const baselineOverlap=historyPageBars.filter((bar:any)=>reloadedEarlierByKey.has(bar.key)),replayedOverlap=baselineOverlap.map((bar:any)=>reloadedEarlierByKey.get(bar.key));
   if(matchingEarlierBars.length<Math.min(3,historyPageBars.length))throw Error(`Earlier page did not replay enough previously loaded candles after workspace reload: ${JSON.stringify({before:historyPage.pageReplay,reloadedEarlierCandles:reloadedEarlierBars.length,matching:matchingEarlierBars.length,replayBoundary})}`);
   if(JSON.stringify(replayedOverlap)!==JSON.stringify(baselineOverlap))throw Error('Previously loaded closed TRev candles changed when their earlier page was requested after workspace reload');
   const reloadedPageHash=createHash('sha256').update(JSON.stringify(reloadedEarlierBars)).digest('hex');
   historyPage.reloadPageReplay={beforeFirstExecution:replayBoundary,loadedClosedCandles:reloadedEarlierBars.length,matchingPriorCandles:matchingEarlierBars.length,priorOverlapSha256:createHash('sha256').update(JSON.stringify(baselineOverlap)).digest('hex'),reloadedPageSha256:reloadedPageHash,exactOverlap:true};
   const alreadyInOlderRun=await page.evaluate(boundary=>{
    const p=(window as any).__largeTrevPanel,limit=Number(boundary.split(':').at(-1));
    return Boolean(p?.executionComponent&&p.executionComponent.first<limit&&p.presentationCandles().some((c:any)=>Number(c.aggregationOrderKey)<limit));
   },replayBoundary);
   if(!alreadyInOlderRun){
    const earlierControl=panel.getByRole('button',{name:'View earlier cached range',exact:true});
    await expect(earlierControl).toBeVisible();await earlierControl.click();
    await page.waitForFunction(boundary=>{const p=(window as any).__largeTrevPanel;return Boolean(p?.executionComponent&&p.executionComponent.first<Number(boundary.split(':').at(-1)));},replayBoundary,{timeout:20000});
   }
   const reloadedEarlierViewport=await page.evaluate(boundary=>{
    const p=(window as any).__largeTrevPanel,before=Number(boundary.split(':').at(-1)),older=p.presentationCandles().filter((c:any)=>Number(c.aggregationOrderKey)<before),layer=p.engine.chart.dataLayer;
    if(!older.length)return null;
    const sample=older[Math.floor(older.length/2)],index=layer.timeToIndexFloat(sample.aggregationOrderKey);if(!Number.isFinite(index)||index<0)return null;
    const from=Math.max(0,index-2),to=Math.min(layer.baseIndex,index+3);p.engine.chart.setVisibleLogicalRange({from,to});
    return {key:sample.aggregationOrderKey,from,to,axisFrom:layer.indexToTimeFloat(Math.floor(from)-1),axisTo:layer.indexToTimeFloat(Math.ceil(to)+1)};
   },replayBoundary);
   if(!reloadedEarlierViewport)throw Error('Reloaded earlier TRev page has no renderable execution candle');
   await page.waitForFunction(({from,to})=>{const p=(window as any).__largeTrevPanel,r=p?.engine?.chart?.getVisibleLogicalRange();return Boolean(r&&Math.abs(r.from-from)<0.5&&Math.abs(r.to-to)<0.5);},reloadedEarlierViewport,{timeout:20000});
   await page.waitForFunction(({axisFrom,axisTo})=>{
    const p=(window as any).__largeTrevPanel,e=p?.engine,profiles=p?.footprintBars??[],stats=e?.footprint?.stats?.()??[];
    return e?.displayMode==='footprint'&&profiles.some((bar:any)=>bar.aggregationOrderKey>=axisFrom&&bar.aggregationOrderKey<=axisTo&&bar.cells?.length>0)&&stats.some((row:any)=>row.time>=axisFrom&&row.time<=axisTo);
   },reloadedEarlierViewport,{timeout:20000});
   historyPage.reloadEarlierRangeRender=await readRenderDiagnostics();
   if(historyPage.reloadEarlierRangeRender.visibleCandles<1||historyPage.reloadEarlierRangeRender.visibleFootprintBars<1||historyPage.reloadEarlierRangeRender.visibleFootprintStats<1)throw Error(`Reloaded earlier TRev page did not render populated Footprint: ${JSON.stringify(historyPage.reloadEarlierRangeRender)}`);
   await panel.screenshot({path:`artifacts/candle-aggregation-r1/${artifactPrefix}-reloaded-earlier-page-footprint.png`});
   cachePreflight.final=readCachePreflight();
   await writeFile(cachePreflightPath,JSON.stringify(cachePreflight,null,2));
  }catch(error){
   historyPage.reloadParityFailure=error instanceof Error?error.message:String(error);
   await captureFailure('reload',120000,new Error(`TRev workspace reload/replay gate failed: ${historyPage.reloadParityFailure}`));
   throw error;
  }
 }
 await page.evaluate(()=>{(window as any).__terminal?.feed?.send({type:'diagnostics'});});
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal?.feed?.diagnostics?.fixture)).toBe(false);
 const result=await page.evaluate(()=>{
  const t=(window as any).__terminal,p=(window as any).__largeTrevPanel;
  return {fixture:t.feed.diagnostics.fixture,market:p.selection.market,aggregation:p.selection.aggregation,status:p.status,candles:p.candles.length,firstKey:p.candles[0]?.aggregationOrderKey,lastKey:p.candles.at(-1)?.aggregationOrderKey,footprintBars:p.footprintBars.length,footprintStats:p.engine.footprint.stats().length,executionAggregation:t.feed.diagnostics.executionAggregation,userAgent:navigator.userAgent};
 });
 const finalRender=await readRenderDiagnostics();
 expect(finalRender.displayMode).toBe('footprint');
 expect(finalRender.visibleCandles).toBeGreaterThan(0);
 expect(finalRender.visibleFootprintStats).toBeGreaterThan(0);
 expect(result.fixture).toBe(false);
 expect(errors).toEqual([]);
 expect(responses.some(r=>r.status===200&&r.wireVersion==='6'&&r.market===targetMarket)).toBe(true);
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
 await panel.screenshot({path:`artifacts/candle-aggregation-r1/${artifactPrefix}-footprint.png`});
 const cacheStateAfter=summarizeCache(cachePreflight.after.cache.matchingIdentityJobs),cacheStateFinal=cachePreflight.final?summarizeCache(cachePreflight.final.cache.matchingIdentityJobs):null;
 const evidence=stagingClientEvidence(`Deployed staging services and genuine Binance ${targetMarket} executions; exact-spec/row-price inventory found ${describeCache(cacheStateBefore)} before selection and ${describeCache(cacheStateAfter)} after first data (${cacheMode==='cold'?'no matching descriptor before selection':'matching descriptor existed before selection'})${historyPage?' with one earlier history page loaded':''}; this does not establish complete cached coverage, an immutable frontend release or full R1 performance acceptance`);
 await writeFile(`artifacts/candle-aggregation-r1/${artifactPrefix}.json`,JSON.stringify({evidence,clientServerUrl:process.env.IQ_STAGING_BROWSER_URL??null,clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),platform:process.arch,renderer:'canvas2d',cacheMode,cacheStateBefore,cacheStateAfter,cacheStateFinal,targetMarket,targetPresetKey,targetPreset:targetPreset.label,aggregation:targetPreset.spec,firstUseRowPrice,visibleWindowFromMs:visibleWindowFromMs!,firstVisibleBars:firstDataSnapshot,cachePreflightPath,cachePreflightBefore:cachePreflight.before,cachePreflightAfter:cachePreflight.after,cachePreflightFinal:cachePreflight.final??null,nativeReadyMs:switchStarted-started,firstDataMs,liveAdvanceMs,footprintReadyMs,historyPageMs,historyPage,result,finalRender,responses,errors},null,2));
});
