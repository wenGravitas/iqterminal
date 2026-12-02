import { setSettingSlider } from './settings-actions';
import { test, expect, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
async function ready(page: Page) { await page.goto('/?fixture=1&fixtureTime=now'); await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20); }
const expensive=['native.order-walls','native.orderbook-heatmap','native.liquidation-map','native.tpo','native.footprint-totals','native.trade-bubbles'];

test('representative setups round-trip without touching another chart or drawings',async({page})=>{
  await ready(page);
  await page.evaluate(()=>(window as any).__terminal.addChart({venue:'binance',market:'perpetual',interval:'5m'}));
  const result=await page.evaluate(async()=>{
    const panels=[...(window as any).__terminal.panels.values()] as any[],p=panels[0],other=panels[1],otherBefore=structuredClone(other.selection),trading=p.tradingController,tradeOverlay=p.selection.tradingOverlay;
    const bar=p.candles.at(-1);p.engine.drawings.add({tool:'horizontal-line',points:[{time:bar.t/1000,price:bar.c}],style:{color:'#123456'}});const drawings=p.engine.drawings.toJSON();
    const scenarios=[
      ['Scalping',['native.footprint','native.footprint-totals','native.multi-venue-cvd','native.raw-open-interest','native.trade-bubbles']],
      ['Auction',['native.tpo','native.daily-vwap']],
      ['Liquidity',['native.order-walls','native.orderbook-heatmap','native.liquidation-map','native.trade-bubbles']],
      ['Swing',['native.daily-vwap','native.raw-open-interest']],
    ] as const;
    const samples=[];
    for(const [name,ids] of scenarios){
      const empty=p.captureIndicatorTemplate();empty.indicators=[];empty.paneOrder=[];empty.paneLayout=[];empty.composition={version:1,panes:[],embeddedBands:[],plots:[],scales:[],opaqueLegacyPanes:[]};empty.chartType='candle';await p.applyIndicatorTemplate(empty);
      for(const id of ids)p.addNativeIndicator(id);
      const captured=p.captureIndicatorTemplate({chartType:name==='Scalping'}),start=performance.now();await p.applyIndicatorTemplate(captured);
      const restored=p.captureIndicatorTemplate({chartType:name==='Scalping'});
      samples.push({name,applicationMs:performance.now()-start,expected:captured.indicators.map((i:any)=>i.definitionId),actual:restored.indicators.map((i:any)=>i.definitionId),settingsMatch:captured.indicators.every((i:any)=>JSON.stringify(i.settings)===JSON.stringify(restored.indicators.find((j:any)=>j.definitionId===i.definitionId)?.settings)),type:p.selection.type});
    }
    return {samples,otherBefore,otherAfter:other.selection,drawingsBefore:drawings,drawingsAfter:p.engine.drawings.toJSON(),sameTradingOwner:trading===p.tradingController,tradeOverlayBefore:tradeOverlay,tradeOverlayAfter:p.selection.tradingOverlay};
  });
  for(const sample of result.samples){expect(sample.actual,sample.name).toEqual(sample.expected);expect(sample.settingsMatch,sample.name).toBe(true);}
  expect(result.samples[0].type).toBe('footprint');expect(result.otherAfter).toEqual(result.otherBefore);expect(result.drawingsAfter).toEqual(result.drawingsBefore);expect(result.sameTradingOwner).toBe(true);expect(result.tradeOverlayAfter).toBe(result.tradeOverlayBefore);
  await writeFile('artifacts/unified-chart-settings/r5-scenarios.json',JSON.stringify({kind:'Explicit fixture; target-chart isolation; no trading orders',samples:result.samples},null,2));
});

test('expensive indicator style changes preserve subscriptions and history commands',async({page})=>{
  await ready(page);const requests:string[]=[];page.on('request',r=>{if(r.url().includes('/market-data/'))requests.push(r.url());});
  const cases=[['native.order-walls','opacity','0.6'],['native.orderbook-heatmap','opacity','0.6'],['native.liquidation-map','opacity','0.6'],['native.tpo','profileOpacity','65'],['native.footprint-totals','highlightHighest','check'],['native.trade-bubbles','opacity','0.6']] as const;
  const samples=[];
  for(const [id,key,value] of cases){
    await page.evaluate(async id=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator(id);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));},id);
    // Wait for the map's existing debounced initial/resize acquisition, then
    // measure only the settings interaction, not the preceding indicator add.
    await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return !p.liquidationMapView || p.liquidationMapView.subscription && p.liquidationMapView.timer===undefined;});
    await page.evaluate(id=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.feed.resetProtocolDiagnostics();p.openIndicatorSettings(p.selection.indicators.find((i:any)=>i.definitionId===id));},id);
    const dialog=page.locator('dialog.chart-object-settings[open]');await expect(dialog).toBeVisible();await dialog.getByRole('tab',{name:'Style',exact:true}).click();
    const before=requests.length,start=Date.now();const control=dialog.locator(`[data-setting-path="${key}"]`);if(value==='check')await control.check();else await setSettingSlider(control,Number(value),key==='profileOpacity'?1:100);
    await dialog.getByRole('button',{name:'OK',exact:true}).click();await expect(dialog).not.toBeVisible();
    const diagnostics=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.feed.protocolDiagnostics();});
    const forbidden=Object.keys(diagnostics.commandTypes).filter(type=>/-subscribe$|-unsubscribe$|-settings$|-viewport$|-retry$/.test(type));
    expect(forbidden,id).toEqual([]);expect(requests.length-before,id).toBe(0);samples.push({id,interactionMs:Date.now()-start,commands:diagnostics.commandTypes,subscriptions:diagnostics.subscriptions,historicalRequests:requests.length-before});
  }
  await writeFile('artifacts/unified-chart-settings/r5-style-work.json',JSON.stringify({kind:'Explicit fixture; worker-protocol instrumentation, not real venue history throughput',samples},null,2));
});

test('rapid timeframe changes do not reacquire restricted expensive indicators',async({page})=>{
  await ready(page);
  const result=await page.evaluate(async ids=>{
    const p=[...(window as any).__terminal.panels.values()][0] as any,restriction={version:1,groups:{minutes:{enabled:false,min:1,max:15},hours:{enabled:false,min:1,max:4}}};
    for(const id of ids){p.addNativeIndicator(id);const instance=p.selection.indicators.find((i:any)=>i.definitionId===id);p.changeIndicator(instance.instanceId,{timeframes:restriction});}
    const before=structuredClone(p.selection.indicators);p.feed.resetProtocolDiagnostics();
    for(const interval of ['5m','1h','15m','4h','1m']){p.interval.value=interval;p.select();await new Promise(r=>requestAnimationFrame(r));}
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return {before,after:p.selection.indicators,protocol:p.feed.protocolDiagnostics(),views:{map:!!p.liquidationMapView,bubbles:!!p.tradeBubblesView,tpoSubscription:!!p.releaseTpo,heatmapSubscription:!!p.releaseHeatmap,wallsSubscription:!!p.releaseOrderWalls}};
  },expensive);
  expect(result.after).toEqual(result.before);expect(result.views).toEqual({map:false,bubbles:false,tpoSubscription:false,heatmapSubscription:false,wallsSubscription:false});
  expect(Object.keys(result.protocol.commandTypes).filter(type=>/(heatmap|order-wall|liquidation-map|tpo|footprint|trade-bubbles).*(-subscribe|-viewport|-settings)$/.test(type))).toEqual([]);
  await writeFile('artifacts/unified-chart-settings/r5-hidden-work.json',JSON.stringify({kind:'Explicit fixture; five rapid chart interval switches with all indicator groups disabled',...result.protocol,views:result.views},null,2));
});
