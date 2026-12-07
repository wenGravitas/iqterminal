import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {selectChartInterval} from './interval-actions';
import {nativeInstance} from '../../src/indicators/model';
import {stagingClientEvidence} from './staging-evidence';

const TREV_PRESETS={
 '250-150':{label:'TR 250–150',spec:{version:1,kind:'trend-reversal',continuation:'250',reversal:'150',distanceUnit:'ticks'}},
 '70-42':{label:'TR 70–42',spec:{version:1,kind:'trend-reversal',continuation:'70',reversal:'42',distanceUnit:'ticks'}},
 '150-90':{label:'TR 150–90',spec:{version:1,kind:'trend-reversal',continuation:'150',reversal:'90',distanceUnit:'ticks'}},
 '100-60':{label:'TR 100–60',spec:{version:1,kind:'trend-reversal',continuation:'100',reversal:'60',distanceUnit:'ticks'}},
 '400-250':{label:'TR 400–250',spec:{version:1,kind:'trend-reversal',continuation:'400',reversal:'250',distanceUnit:'ticks'}},
} as const;

test('TRev preset initializes from genuine staging executions and renders footprints',async({page})=>{
 test.skip(process.env.IQ_AGGREGATION_STAGING_ACCEPTANCE!=='1','Explicit genuine staging selection required');
 test.setTimeout(360000);
 const artifactPrefix=process.env.IQ_AGGREGATION_RECEIPT_PREFIX??'staging-large-trev-cold-start';
 if(!/^[a-z0-9-]{1,80}$/.test(artifactPrefix))throw Error('Invalid aggregation receipt prefix');
 const targetPresetKey=process.env.IQ_AGGREGATION_TREV_PRESET??'400-250',targetPreset=TREV_PRESETS[targetPresetKey as keyof typeof TREV_PRESETS];
 if(!targetPreset)throw Error('Unsupported staging TRev preset');
 const cacheMode=process.env.IQ_AGGREGATION_CACHE_MODE??'cold';
 if(cacheMode!=='cold'&&cacheMode!=='warm')throw Error('Invalid aggregation cache mode');
 const firstDataTimeoutMs=Number(process.env.IQ_AGGREGATION_FIRST_DATA_TIMEOUT_MS??120000);
 if(!Number.isSafeInteger(firstDataTimeoutMs)||firstDataTimeoutMs<1000||firstDataTimeoutMs>120000)throw Error('Invalid first-data diagnostic timeout');
 const firstUseRowPrice=0.1;
 const cachePreflightPath=`artifacts/candle-aggregation-r1/${artifactPrefix}-cache-preflight.json`;
 const readCachePreflight=()=>{
  const snapshot=JSON.parse(execFileSync(process.execPath,[join(process.cwd(),'scripts/staging-aggregation-cache-preflight.mjs'),targetPresetKey],{encoding:'utf8',timeout:30000}));
  if(snapshot.version!==1||snapshot.target?.preset!==targetPresetKey||snapshot.target?.rowPrice!==String(firstUseRowPrice)||snapshot.worker?.enabled!==true||!Array.isArray(snapshot.cache?.matchingSpecJobs))throw Error('Invalid staging aggregation cache preflight');
  return snapshot;
 };
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
 const cachePreflight:any={version:1,targetPresetKey,firstUseRowPrice,before:readCachePreflight(),after:null,
  limitations:['The read-only inventory checks persistent job descriptors immediately before chart selection; it does not lock against another concurrent staging client.','A missing TRev job means this preset has no persisted sibling that the candles request can reuse.']};
 await writeFile(cachePreflightPath,JSON.stringify(cachePreflight,null,2));
 const matchingBefore=cachePreflight.before.cache.matchingSpecJobs.length;
 if(cacheMode==='cold'&&matchingBefore!==0)throw Error(`TRev cache preflight found ${matchingBefore} persisted ${targetPreset.label} jobs; refusing to call the run cold`);
 if(cacheMode==='warm'&&matchingBefore===0)throw Error(`TRev cache preflight found no persisted ${targetPreset.label} job; refusing to call the run warm`);
 const started=Date.now(),errors:string[]=[],responses:{status:number;detail:string|null;wireVersion:string|null;market:string|null;rowPrice:string|null;elapsedMs:number;bytes:number|null;requestWindow:{spec:string|null;from:string|null;to:string|null;originId:string|null;beforeFirstExecution:string|null};frame?:unknown}[]=[];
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
 await page.goto('/');
 await page.waitForFunction(()=>Boolean((window as any).__terminal));
 if(await page.evaluate(()=>(window as any).__terminal.panels.size===0))await page.getByRole('button',{name:'Add chart',exact:true}).click();
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100&&p.status.state==='live'),{},{timeout:90000});
 const panel=page.locator('.candle-panel').filter({has:page.getByRole('button',{name:'Chart market',exact:true}).filter({hasText:'Binance'})}).first();
 let firstDataSnapshot:any=null;
 const captureFailure=async(stage:'first-data'|'live-advance'|'footprint',timeoutMs:number,error:unknown)=>{
  try{cachePreflight.after=readCachePreflight();}catch(cacheError){cachePreflight.afterError=cacheError instanceof Error?cacheError.message:String(cacheError);}
  await writeFile(cachePreflightPath,JSON.stringify(cachePreflight,null,2));
  await page.evaluate(()=>{(window as any).__terminal?.feed?.send({type:'diagnostics'});});
  await page.waitForTimeout(250);
  const snapshot=await page.evaluate(()=>{
   const t=(window as any).__terminal,p=(window as any).__largeTrevPanel;
   return {fixture:t?.feed?.diagnostics?.fixture,selection:p?.selection?.aggregation,rowPrice:p?.selection?.rowPrice,status:p?.status,candles:p?.candles?.length,footprintBars:p?.footprintBars?.length,executionAggregation:t?.feed?.diagnostics?.executionAggregation,sourceCapabilities:p?.aggregationCapabilities};
  });
  const screenshotPath=`artifacts/candle-aggregation-r1/${artifactPrefix}${stage==='first-data'?'':`-${stage}`}-failure.png`;
  const failure:any={evidence:`Failed the ${stage} gate for ${targetPreset.label} in ${cacheMode}-cache mode; read-only cache preflight found ${matchingBefore} matching persisted jobs before selection. Captured source and worker diagnostics; not acceptance.`,failureStage:stage,timeoutMs,error:error instanceof Error?error.message:String(error),firstDataTimeoutMs,cacheMode,firstUseRowPrice,targetPresetKey,cachePreflightPath,cachePreflightBefore:cachePreflight.before,cachePreflightAfter:cachePreflight.after??null,cachePreflightAfterError:cachePreflight.afterError??null,clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),platform:process.arch,aggregation:targetPreset.spec,firstDataSnapshot,snapshot,responseCount:responses.length,responseProgress:responses.filter((row,i)=>i===0||i===responses.length-1||JSON.stringify((responses[i-1]?.frame as any)?.progress)!==JSON.stringify((row.frame as any)?.progress)),errors,screenshotPath};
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
   const liveRequest=responses.find(r=>r.detail==='candles'&&r.wireVersion==='6'&&r.market==='perpetual'&&r.rowPrice===String(firstUseRowPrice)&&r.requestWindow.originId===null);
   const from=Number(liveRequest?.requestWindow.from);if(!Number.isSafeInteger(from))return false;
   visibleWindowFromMs=from;
   return page.evaluate(({expected,from})=>{
    const p=(window as any).__largeTrevPanel,visible=p?.candles?.filter((c:any)=>Number(c.aggregationCloseMs)>=from&&Number(c.aggregationCloseMs)<=Date.now()+10000)??[];
    return p?.selection?.aggregation?.kind==='trend-reversal'&&p.selection.aggregation.continuation===expected.continuation&&p.selection.aggregation.reversal===expected.reversal&&visible.length>=5&&visible.every((c:any)=>c.aggregationOrderKey!==undefined);
   },{expected:targetPreset.spec,from});
  },{timeout:firstDataTimeoutMs}).toBe(true);
 }catch(error){
  await captureFailure('first-data',firstDataTimeoutMs,error);
  throw error;
 }
 const firstDataMs=Date.now()-switchStarted;
 firstDataSnapshot=await page.evaluate(from=>{
  const p=(window as any).__largeTrevPanel,visible=p.candles.filter((c:any)=>Number(c.aggregationCloseMs)>=from&&Number(c.aggregationCloseMs)<=Date.now()+10000);
  return {bars:visible.length,firstExecution:visible[0]?.aggregationFirstExecution,lastExecution:visible.at(-1)?.aggregationLastExecution,status:p.status};
 },visibleWindowFromMs!);
 expect(firstDataSnapshot.bars).toBeGreaterThanOrEqual(5);
 cachePreflight.after=readCachePreflight();
 if(cachePreflight.after.worker.build!==cachePreflight.before.worker.build)throw Error('Perpetual aggregation worker changed during first-use acceptance');
 if(cachePreflight.after.cache.matchingSpecJobs.length===0)throw Error('First-use response produced no persisted TRev job descriptor');
 await writeFile(cachePreflightPath,JSON.stringify(cachePreflight,null,2));
 const first=await page.evaluate(()=>{
  const p=(window as any).__largeTrevPanel;
  return {lastExecution:p.candles.at(-1)?.aggregationLastExecution,keys:p.candles.map((c:any)=>c.aggregationOrderKey),status:p.status,candles:p.candles.length,unknownOrdinals:p.candles.filter((c:any)=>c.aggregationOrdinal===undefined).length};
 });
 expect(first.keys.length).toBe(first.candles);
 expect(new Set(first.keys).size).toBe(first.keys.length);
 expect(first.lastExecution).toBeTruthy();
 await expect.poll(()=>responses.some(r=>r.status===200&&r.wireVersion==='6'&&r.market==='perpetual'&&r.rowPrice===String(firstUseRowPrice)),{timeout:10000}).toBe(true);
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
 const result=await page.evaluate(()=>{
  const t=(window as any).__terminal,p=(window as any).__largeTrevPanel;
  return {fixture:t.feed.diagnostics.fixture,aggregation:p.selection.aggregation,status:p.status,candles:p.candles.length,firstKey:p.candles[0]?.aggregationOrderKey,lastKey:p.candles.at(-1)?.aggregationOrderKey,footprintBars:p.footprintBars.length,footprintStats:p.engine.footprint.stats().length,executionAggregation:t.feed.diagnostics.executionAggregation,userAgent:navigator.userAgent};
 });
 expect(result.fixture).toBe(false);
 expect(errors).toEqual([]);
 expect(responses.some(r=>r.status===200&&r.wireVersion==='6')).toBe(true);
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
 await panel.screenshot({path:`artifacts/candle-aggregation-r1/${artifactPrefix}-footprint.png`});
 const evidence=stagingClientEvidence(`Deployed staging services and genuine Binance executions; read-only cache inventory found ${matchingBefore} persisted ${targetPreset.label} jobs before selection and ${cachePreflight.after.cache.matchingSpecJobs.length} after first data (${cacheMode}-cache mode), not an immutable frontend release or full R1 performance acceptance`);
 await writeFile(`artifacts/candle-aggregation-r1/${artifactPrefix}.json`,JSON.stringify({evidence,clientServerUrl:process.env.IQ_STAGING_BROWSER_URL??null,clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),platform:process.arch,renderer:'canvas2d',cacheMode,targetPresetKey,targetPreset:targetPreset.label,aggregation:targetPreset.spec,firstUseRowPrice,visibleWindowFromMs:visibleWindowFromMs!,firstVisibleBars:firstDataSnapshot,cachePreflightPath,cachePreflightBefore:cachePreflight.before,cachePreflightAfter:cachePreflight.after,nativeReadyMs:switchStarted-started,firstDataMs,liveAdvanceMs,footprintReadyMs,result,responses,errors},null,2));
});
