import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {selectChartInterval} from './interval-actions';
import {nativeInstance} from '../../src/indicators/model';
import {stagingClientEvidence} from './staging-evidence';

test('large TRev preset initializes from genuine staging executions and renders footprints',async({page})=>{
 test.skip(process.env.IQ_AGGREGATION_STAGING_ACCEPTANCE!=='1','Explicit genuine staging selection required');
 test.setTimeout(360000);
 const artifactPrefix=process.env.IQ_AGGREGATION_RECEIPT_PREFIX??'staging-large-trev-cold-start';
 if(!/^[a-z0-9-]{1,80}$/.test(artifactPrefix))throw Error('Invalid aggregation receipt prefix');
 const firstDataTimeoutMs=Number(process.env.IQ_AGGREGATION_FIRST_DATA_TIMEOUT_MS??120000);
 if(!Number.isSafeInteger(firstDataTimeoutMs)||firstDataTimeoutMs<1000||firstDataTimeoutMs>120000)throw Error('Invalid first-data diagnostic timeout');
 const firstUseRowPrice=1;
 const started=Date.now(),errors:string[]=[],responses:{status:number;detail:string|null;wireVersion:string|null;market:string|null;rowPrice:string|null;elapsedMs:number;bytes:number|null;requestWindow:unknown;frame?:unknown}[]=[];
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
 await selectChartInterval(panel,'TR 400–250');
 try{
  await page.waitForFunction(()=>{
   const p=(window as any).__largeTrevPanel;
   return p.selection.aggregation?.kind==='trend-reversal'&&p.selection.aggregation.continuation==='400'&&p.selection.aggregation.reversal==='250'&&p.candles.length>=5&&p.candles.every((c:any)=>c.aggregationOrderKey!==undefined);
  },{},{timeout:firstDataTimeoutMs});
 }catch(error){
  await page.evaluate(()=>{(window as any).__terminal?.feed?.send({type:'diagnostics'});});
  await page.waitForTimeout(250);
  const snapshot=await page.evaluate(()=>{
   const t=(window as any).__terminal,p=(window as any).__largeTrevPanel;
   return {fixture:t?.feed?.diagnostics?.fixture,selection:p?.selection?.aggregation,rowPrice:p?.selection?.rowPrice,status:p?.status,candles:p?.candles?.length,footprintBars:p?.footprintBars?.length,executionAggregation:t?.feed?.diagnostics?.executionAggregation,sourceCapabilities:p?.aggregationCapabilities};
  });
  const failure={evidence:`Failed ${firstDataTimeoutMs}-millisecond first-data gate for TR 400–250. Captured source and worker diagnostics; not acceptance.`,firstDataTimeoutMs,firstUseRowPrice,clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),platform:process.arch,aggregation:{version:1,kind:'trend-reversal',continuation:'400',reversal:'250',distanceUnit:'ticks'},snapshot,responseCount:responses.length,responseProgress:responses.filter((row,i)=>i===0||i===responses.length-1||JSON.stringify((responses[i-1]?.frame as any)?.progress)!==JSON.stringify((row.frame as any)?.progress)),errors};
  await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
  await writeFile(`artifacts/candle-aggregation-r1/${artifactPrefix}-failure.json`,JSON.stringify(failure,null,2));
  await panel.screenshot({path:`artifacts/candle-aggregation-r1/${artifactPrefix}-failure.png`});
  console.log('LARGE_TREV_FAILURE',JSON.stringify(failure));
  throw error;
 }
 const firstDataMs=Date.now()-switchStarted;
 const first=await page.evaluate(()=>{
  const p=(window as any).__largeTrevPanel;
  return {lastExecution:p.candles.at(-1)?.aggregationLastExecution,keys:p.candles.map((c:any)=>c.aggregationOrderKey),status:p.status,candles:p.candles.length,unknownOrdinals:p.candles.filter((c:any)=>c.aggregationOrdinal===undefined).length};
 });
 expect(first.keys.length).toBe(first.candles);
 expect(new Set(first.keys).size).toBe(first.keys.length);
 expect(first.lastExecution).toBeTruthy();
 await expect.poll(()=>responses.some(r=>r.status===200&&r.wireVersion==='6'&&r.market==='perpetual'&&r.rowPrice===String(firstUseRowPrice)),{timeout:10000}).toBe(true);
 await page.waitForFunction(last=>{
  const p=(window as any).__largeTrevPanel;
  return Number(p.candles.at(-1)?.aggregationLastExecution?.split(':').at(-1))>Number(last.split(':').at(-1));
 },first.lastExecution,{timeout:90000});
 const liveAdvanceMs=Date.now()-switchStarted;
 const footprint=nativeInstance('native.footprint',{rowPrice:1,units:'btc'});
 const footprintStarted=Date.now();
 await page.evaluate(footprint=>{
  const p=(window as any).__largeTrevPanel;
  p.select({...p.selection,type:'footprint',rowPrice:1,indicators:[footprint]});
 },footprint);
 await page.waitForFunction(()=>{
  const p=(window as any).__largeTrevPanel;
  return p.engine.displayMode==='footprint'&&p.footprintBars.length>=5&&p.footprintBars.every((b:any)=>b.aggregationOrderKey!==undefined)&&p.engine.footprint?.stats().length>0;
 },{},{timeout:120000});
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
 await writeFile(`artifacts/candle-aggregation-r1/${artifactPrefix}.json`,JSON.stringify({evidence:stagingClientEvidence('Deployed staging services and genuine Binance executions; first-use server-cache key selected after a read-only descriptor check, not an immutable frontend release or full R1 performance acceptance'),clientServerUrl:process.env.IQ_STAGING_BROWSER_URL??null,clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),platform:process.arch,renderer:'canvas2d',aggregation:{version:1,kind:'trend-reversal',continuation:'400',reversal:'250',distanceUnit:'ticks'},firstUseRowPrice,nativeReadyMs:switchStarted-started,firstDataMs,liveAdvanceMs,footprintReadyMs,result,responses,errors},null,2));
});
