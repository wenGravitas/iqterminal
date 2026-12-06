import {test,expect} from '@playwright/test';

test('event journal captures and indexed markers use actual UTC time and deterministic timestamp ties',async({page})=>{
 test.setTimeout(60000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 const time=await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),{nativeInstance}=await import('../../src/indicators/model.ts'),t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance'),now=Date.now(),response=fixture.executionFixtureResponse({from:now-900000,to:now+5000,now});
  (window as any).__journalExecution={p,response,queries:[]};const repo=t.journal.repository,query=repo.queryChartLinks.bind(repo);repo.queryChartLinks=(q:any)=>{(window as any).__journalExecution.queries.push({...q});return query(q);};
  t.feed.send({type:'execution-aggregation-fixture',response});p.select({...p.selection,venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation,type:'candle',indicators:[nativeInstance('native.chart-journal',{})]});return response.candles[0]!.openTimeMs;
 });
 await page.waitForFunction(()=>(window as any).__journalExecution.p.candles.length===2);await page.evaluate(()=>(window as any).__journalExecution.p.engine.chart.setVisibleLogicalRange({from:-1,to:3}));
 const snapshot=await page.evaluate(async time=>{
  const s=(window as any).__journalExecution,p=s.p,{freezeSnapshot}=await import('../../src/journal/snapshot.ts'),{captureRecord}=await import('../../src/journal/capture.ts'),{createEntry}=await import('../../src/journal/model.ts'),{imageAsset}=await import('../../src/journal/repository.ts'),{pngBytes}=await import('../../tests/helpers/journal.ts');
  const snapshot=freezeSnapshot(p.journalSnapshotInput(),Date.now()),asset=await imageAsset(crypto.randomUUID(),new Blob([pngBytes()],{type:'image/png'})),capture=captureRecord(snapshot,crypto.randomUUID(),asset.id,asset.id,[],time),entry=createEntry(capture,time,Date.now());
  await (window as any).__terminal.journal.repository.saveEntry(entry,[asset]);s.entry=entry;
  p.journalBridge.setContextAnchor({time:1});const anchor=p.journalBridge.anchor;
  // Whitespace has no observed market time and must not manufacture a date.
  p.journalBridge.setContextAnchor({time:999});const whitespace=p.journalBridge.anchor;
  return {range:snapshot.visibleRange,aggregation:snapshot.config.aggregation,anchor,whitespace,coordinate:p.engine.coordinateAtActualTime(time),lastCoordinate:p.engine.chart.timeToCoordinate(2)};
 },time);
 expect(snapshot).toMatchObject({range:{from:time,to:time+1},aggregation:{kind:'trend-reversal'},anchor:time});expect(snapshot.whitespace).toBeUndefined();expect(snapshot.coordinate).toBe(snapshot.lastCoordinate);
 const panel=page.locator('.candle-panel').filter({has:page.locator('.journal-marker')});await expect(panel.locator('.journal-marker')).toHaveCount(1);
 const marker=await page.evaluate(()=>{const s=(window as any).__journalExecution,p=s.p,plot=p.engine.chart.plotRect(p.engine.chart.primaryPaneIndex()),button=p.element.querySelector('.journal-marker');return {left:parseFloat(button.style.left),expected:p.engine.chart.timeToCoordinate(2)-plot.left,queries:s.queries,clusters:p.journalBridge.markers.diagnostics.clusters};});
 expect(marker.left).toBeCloseTo(marker.expected,4);expect(marker.clusters).toBe(1);expect(marker.queries.length).toBeGreaterThan(0);expect(marker.queries.every((q:any)=>q.from>1700000000000&&q.to>q.from)).toBe(true);
 await panel.locator('.journal-marker').focus();await page.keyboard.press('Enter');await expect(page.locator('.global-journal-panel')).toBeVisible();expect(errors).toEqual([]);
});
