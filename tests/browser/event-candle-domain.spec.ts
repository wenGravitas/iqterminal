import {test,expect} from '@playwright/test';

test('execution candles sharing timestamps retain logical geometry, actual readouts and history anchors',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.emulateMedia({colorScheme:'dark'});await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.candles.length>100));
 const initial=await page.evaluate(async()=>{
  const {OpenAlgoCandleChart}=await import('../../src/chart/openalgo.ts'),{Scheduler}=await import('../../src/chart/scheduler.ts'),{canonicalSeries}=await import('../../src/feed/protocol.ts');
  const host=document.createElement('div');host.dataset.eventCandleFixture='true';Object.assign(host.style,{position:'fixed',left:'20px',top:'60px',width:'1000px',height:'450px',zIndex:'9999',background:'#030504'});document.body.append(host);
  const scheduler=new Scheduler(),series=canonicalSeries({venue:'binance',market:'perpetual',interval:'1m',aggregation:{version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'50',reversal:'29'}})!;
  const e=new OpenAlgoCandleChart(host,scheduler,'canvas2d','event-domain-fixture',series),time=Date.UTC(2026,11,5,12),make=(ordinal:number,t=time)=>({t,o:100+ordinal,h:103+ordinal,l:98+ordinal,c:101+ordinal,v:1,revision:1,closed:ordinal!==41,aggregationId:`fixture-event:${ordinal}`,aggregationOrdinal:ordinal,aggregationCloseMs:t});
  e.visible=true;e.setSnapshot(Array.from({length:32},(_,i)=>make(i+10)),false);e.setRange({from:0,to:31});scheduler.invalidate(e);
  (window as any).__eventDomain={e,scheduler,host,make,series,time,nativeDemands:0};e.onEventCandleViewport=demand=>(window as any).__eventDomain.demand=demand;e.onCandleViewport=()=>{(window as any).__eventDomain.nativeDemands++;};e.chart.subscribeCrosshairMove(event=>{if(event.time!==null)(window as any).__eventDomain.crosshair={coordinate:event.time,bar:e.barAtAxisCoordinate(event.time),candle:e.candleAtAxisCoordinate(event.time)};});
  await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  const bars=e.series.getData(),xs=bars.map(b=>e.chart.timeScale.indexToX(e.chart.dataLayer.timeToIndex(b.time)!)),plot=e.chart.plotRect(0)!,bounds=host.getBoundingClientRect();
  return {count:e.barCount,positions:bars.map(b=>b.time),spacing:xs.slice(1).map((x,i)=>x-xs[i]),latest:e.latestCandle(),timer:e.candleTimerDiagnostics(),demand:(window as any).__eventDomain.demand,nativeDemands:(window as any).__eventDomain.nativeDemands,hover:{x:bounds.left+plot.left+xs[8]!,y:bounds.top+plot.top+plot.height/2},expectedTime:time/1000};
 });
 expect(initial.count).toBe(32);expect(initial.positions).toEqual(Array.from({length:32},(_,i)=>i+11));expect(initial.spacing.every(x=>x>0&&Math.abs(x-initial.spacing[0]!)<.001)).toBe(true);expect(initial.latest!.time).toBe(initial.expectedTime);expect(initial.timer.intervalSeconds).toBe(0);
 expect(initial.demand).toMatchObject({observedFromMs:initial.expectedTime*1000,observedToMs:initial.expectedTime*1000+1});expect(initial.demand.fromOrdinal).toBeLessThan(1000);expect(initial.demand.toOrdinal).toBeLessThan(1000);expect(initial.nativeDemands).toBe(0);
 await page.mouse.move(initial.hover.x,initial.hover.y);await expect.poll(()=>page.evaluate(()=>(window as any).__eventDomain.crosshair?.candle?.aggregationId)).toBe('fixture-event:18');
 expect(await page.evaluate(()=>(window as any).__eventDomain.crosshair.bar.time)).toBe(initial.expectedTime);
 const changed=await page.evaluate(()=>{
  const {e,make,time}= (window as any).__eventDomain;e.setRange({from:4.25,to:20.25});const before=e.chart.getVisibleLogicalRange(),anchor=e.chart.dataLayer.indexToTimeFloat(before.from);
  e.setSnapshot(Array.from({length:42},(_,i)=>make(i)),true);const after=e.chart.getVisibleLogicalRange(),restored=e.chart.dataLayer.indexToTimeFloat(after.from);
  e.applyPatch([{...make(41),h:202,c:200,v:2,closed:true,revision:2,aggregationCloseMs:time+1},{...make(42,time+1),o:200,h:205,l:198,c:201,closed:false}],true);
  return {anchor,restored,count:e.barCount,ids:e.candleDomainDiagnostics(),latest:e.latestCandle(),range:e.visibleTimeRange(),timer:e.candleTimerDiagnostics(),closing:e.candleAtAxisCoordinate(42)};
 });
 expect(changed.restored).toBeCloseTo(changed.anchor,8);expect(changed.count).toBe(43);expect(changed.ids.kind).toBe('event');expect(changed.closing).toMatchObject({aggregationId:'fixture-event:41',c:200,v:2,closed:true});expect(changed.latest!.time).toBe(initial.expectedTime+.001);expect(changed.timer.intervalSeconds).toBe(0);expect(changed.range!.from).toBe(initial.expectedTime);
 await page.screenshot({path:test.info().outputPath('event-candles.png')});
 const native=await page.evaluate(async()=>{
  const {e,scheduler,host,time}=(window as any).__eventDomain,{canonicalSeries}=await import('../../src/feed/protocol.ts');
  e.setSnapshot([],false);e.setDrawingContext(canonicalSeries({venue:'binance',market:'perpetual',interval:'1m'})!);e.setSnapshot(Array.from({length:4},(_,i)=>({t:time+i*60000,o:100,h:110,l:90,c:101,v:1,revision:1,closed:i<3})),false);
  const result={kind:e.candleDomainDiagnostics().kind,times:e.series.getData().map((b:any)=>b.time),latest:e.latestCandle().time,disposedCount:0};e.dispose();result.disposedCount=e.candleDomainDiagnostics().count;scheduler.dispose();host.remove();return result;
 });
 expect(native.kind).toBe('time');expect(native.times[1]!-native.times[0]!).toBe(60);expect(native.latest).toBe(initial.expectedTime+180);expect(native.disposedCount).toBe(0);expect(errors).toEqual([]);
});
