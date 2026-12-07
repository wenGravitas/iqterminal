import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {selectChartInterval} from './interval-actions';
import {selectTheme} from './footer-actions';
import {nativeInstance} from '../../src/indicators/model';
import {stagingClientEvidence} from './staging-evidence';

test('staging accepts a new Trade Size classification on certified TRev data',async({page})=>{
  test.skip(process.env.IQ_AGGREGATION_STAGING_ACCEPTANCE!=='1','Explicit genuine staging selection required');
  test.setTimeout(240000);

  const started=Date.now();
  const errors:string[]=[];
  const responses:Array<{status:number;detail:string|null;wireVersion:string|null;query:string;url:string;body?:string;elapsedMs:number}> = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',async response=>{
    if(!response.url().includes('/v2/history/aggregation?'))return;
    const url=new URL(response.url());
    const entry:{status:number;detail:string|null;wireVersion:string|null;query:string;url:string;body?:string;elapsedMs:number}={status:response.status(),detail:url.searchParams.get('detail'),wireVersion:url.searchParams.get('wireVersion'),query:url.searchParams.toString(),url:response.url(),elapsedMs:Date.now()-started};
    if(response.status()>=400)entry.body=(await response.text().catch(()=>'' )).slice(0,1000);
    responses.push(entry);
  });

  await page.goto('/');
  await page.waitForFunction(()=>Boolean((window as any).__terminal));
  if(await page.evaluate(()=>(window as any).__terminal.panels.size===0))await page.getByRole('button',{name:'Add chart',exact:true}).click();
  await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100&&p.status.state==='live'),{},{timeout:90000});
  await selectTheme(page,'dark');
  for(const button of await page.locator('.chart-objects-panel').getByRole('button',{name:'Close Object Tree',exact:true}).all())if(await button.isVisible())await button.click();

  await page.evaluate(()=>{
    const terminal=(window as any).__terminal;
    (window as any).__stagingSizePanel=[...terminal.panels.values()].find((p:any)=>p.selection.venue==='binance');
    terminal.feed.send({type:'diagnostics'});
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.fixture)).toBe(false);

  const panel=page.locator('.candle-panel').filter({has:page.getByRole('button',{name:'Chart market',exact:true}).filter({hasText:'Binance'})}).first();
  await selectChartInterval(panel,'TR 12–8');
  await page.waitForFunction(()=>{
    const p=(window as any).__stagingSizePanel;
    return p.selection.aggregation?.kind==='trend-reversal'&&p.candles.length>100&&p.candles.every((c:any)=>c.aggregationOrderKey!==undefined)&&p.status.state==='live';
  },{},{timeout:90000});

  await page.evaluate(()=>{
    const terminal=(window as any).__terminal,commands:any[]=[];
    (window as any).__aggregationCommands=commands;
    const send=terminal.feed.send.bind(terminal.feed);
    terminal.feed.send=(command:any)=>{if(String(command.type).startsWith('trade-size-'))commands.push(structuredClone(command));return send(command);};
  });

  const boundaries=['17','31','59','107','211','419'];
  const indicator=nativeInstance('native.trade-size',{classification:'custom',boundaries,minimum:0,minimumCount:0,mode:'count',groups:[true,true,true,true,true,true,true]});
  await page.evaluate(indicator=>{
    const p=(window as any).__stagingSizePanel;
    p.select({...p.selection,indicators:[...p.selection.indicators.filter((value:any)=>value.definitionId!=='native.trade-size'),indicator]});
  },indicator);

  try { await page.waitForFunction(()=>{
    const view=(window as any).__stagingSizePanel.tradeSizeView;
    return view?.model.observations>0&&view.model.info?.state==='live';
  },{},{timeout:30000}); } catch(error) {
    await page.waitForTimeout(100);
    const debug=await page.evaluate(()=>{const t=(window as any).__terminal,p=(window as any).__stagingSizePanel;return {panelStatus:p.status,tradeSize:p.tradeSizeView?.diagnostics(),execution:t.feed.diagnostics.executionAggregation,commands:(window as any).__aggregationCommands};});
    console.log('STAGING TRADE SIZE DIAGNOSTICS',JSON.stringify({debug,responses:responses.filter(response=>response.detail==='trade-size')}));
    throw error;
  }
  const sizeOwnerResponse=responses.find(response=>response.detail==='trade-size'&&response.status===200);
  expect(sizeOwnerResponse,JSON.stringify(responses.filter(response=>response.detail==='trade-size'))).toBeDefined();
  const firstFootprintResponse=responses.length;
  const footprintUrl=new URL(sizeOwnerResponse!.url);
  footprintUrl.searchParams.set('detail','footprint');
  footprintUrl.searchParams.delete('tradeSizeBoundaries');
  const directFootprint=await page.evaluate(async url=>{
    const response=await fetch(url,{cache:'no-store'});
    const text=await response.text();
    let body:any;
    try { body=JSON.parse(text); } catch { body=null; }
    return {status:response.status,wireVersion:response.headers.get('x-iq-aggregation-wire-version'),version:body?.version,detail:body?.detail,state:body?.state,error:body?.error??null,bytes:new TextEncoder().encode(text).byteLength};
  },footprintUrl.href);
  console.log('STAGING SAME-OWNER FOOTPRINT RESPONSE',JSON.stringify(directFootprint));
  expect(directFootprint.status,JSON.stringify(directFootprint)).toBe(200);
  const footprint=nativeInstance('native.footprint',{rowPrice:1,units:'btc'});
  await page.evaluate(footprint=>{
    const p=(window as any).__stagingSizePanel;
    p.select({...p.selection,type:'footprint',rowPrice:1,indicators:[...p.selection.indicators.filter((value:any)=>value.definitionId!=='native.footprint'),footprint]});
  },footprint);
  await page.waitForFunction(()=>{
    const p=(window as any).__stagingSizePanel;
    return p.selection.type==='footprint'&&p.engine.displayMode==='footprint';
  },{},{timeout:30000});
  const footprintResponses=responses.slice(firstFootprintResponse).filter(response=>response.detail==='footprint');
  expect(footprintResponses.some(response=>response.status===200),JSON.stringify(footprintResponses)).toBe(true);
  expect(footprintResponses.some(response=>response.status===503)).toBe(false);
  try { await page.waitForFunction(()=>{
    const p=(window as any).__stagingSizePanel;
    return p.selection.type==='footprint'&&p.footprintBars.length>0&&p.footprintStatus.state==='live';
  },{},{timeout:90000}); } catch(error) {
    const debug=await page.evaluate(()=>{const t=(window as any).__terminal,p=(window as any).__stagingSizePanel;return {panelStatus:p.status,footprintStatus:p.footprintStatus,footprintBars:p.footprintBars.length,execution:t.feed.diagnostics.executionAggregation};});
    console.log('STAGING POST-CLASSIFICATION FOOTPRINT DIAGNOSTICS',JSON.stringify({debug,responses:responses.slice(firstFootprintResponse)}));
    throw error;
  }
  await page.evaluate(()=> (window as any).__terminal.feed.send({type:'diagnostics'}));
  const result=await page.evaluate(()=>{
    const terminal=(window as any).__terminal,p=(window as any).__stagingSizePanel,view=p.tradeSizeView;
    return {
      fixture:terminal.feed.diagnostics.fixture,
      aggregation:p.selection.aggregation,
      candleCount:p.candles.length,
      status:p.status,
      tradeSize:view.diagnostics(),
      sizeObservations:view.model.observations,
      sizeState:view.model.info?.state,
      sizeMessage:view.model.info?.message,
      display:p.selection.type,
      footprintBars:p.footprintBars.length,
      footprintStatus:p.footprintStatus,
      userAgent:navigator.userAgent,
    };
  });
  const sizeResponses=responses.filter(response=>response.detail==='trade-size');
  const footprintResponsesAfterClassification=responses.slice(firstFootprintResponse).filter(response=>response.detail==='footprint');
  expect(result.fixture).toBe(false);
  expect(result.aggregation.kind).toBe('trend-reversal');
  expect(result.sizeObservations).toBeGreaterThan(0);
  expect(result.sizeState).toBe('live');
  expect(result.display).toBe('footprint');
  expect(result.footprintBars).toBeGreaterThan(0);
  expect(result.footprintStatus.state).toBe('live');
  expect(sizeResponses.some(response=>response.status===200),JSON.stringify(sizeResponses)).toBe(true);
  expect(sizeResponses.some(response=>response.status===503)).toBe(false);
  expect(footprintResponsesAfterClassification.some(response=>response.status===200)).toBe(true);
  expect(footprintResponsesAfterClassification.some(response=>response.status===503)).toBe(false);
  expect(errors).toEqual([]);

  await mkdir('artifacts/candle-aggregation-r1',{recursive:true});
  await writeFile('artifacts/candle-aggregation-r1/staging-trade-size-classification.json',JSON.stringify({
    evidence:stagingClientEvidence('Deployed staging data and genuine Binance executions; new custom Trade Size classification on TRev, not an immutable frontend release, independent raw reconciliation or performance acceptance'),
    clientServerUrl:process.env.IQ_STAGING_BROWSER_URL??null,
    clientSourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    platform:process.arch,
    renderer:'canvas2d',
    elapsedMs:Date.now()-started,
    boundaries,
    result,
    responses:sizeResponses.map(({url,...response})=>response),
    footprintResponses:footprintResponsesAfterClassification.map(({url,...response})=>response),
    directFootprint,
    errors,
  },null,2));
});
