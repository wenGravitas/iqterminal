import {test,expect} from '@playwright/test';
test('execution-key drawing anchors retain logical geometry, undo and canonical restoration',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>(window as any).__terminal?.panels.size>0);
 const result=await page.evaluate(async()=>{
  const {OpenAlgoCandleChart}=await import('../../src/chart/openalgo.ts'),{Scheduler}=await import('../../src/chart/scheduler.ts'),{canonicalSeries}=await import('../../src/feed/protocol.ts'),{CandleDomain}=await import('../../src/aggregation/candle-domain.ts'),{drawingAnchors}=await import('../../src/aggregation/drawing-anchors.ts');
  const host=document.createElement('div');Object.assign(host.style,{position:'fixed',left:'20px',top:'60px',width:'1000px',height:'450px',zIndex:'9999'});document.body.append(host);
  const scheduler=new Scheduler(),series=canonicalSeries({venue:'binance',market:'perpetual',interval:'1m',aggregation:{version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'50',reversal:'29'}})!,engine=new OpenAlgoCandleChart(host,scheduler,'canvas2d','execution-key-drawing-fixture',series),e=engine as any;
  const make=(ordinal:number,key:number)=>({t:Date.UTC(2026,11,6),o:100,h:110,l:90,c:101,v:1,revision:1,closed:true,aggregationId:`fixture:${key}`,aggregationOrdinal:ordinal,aggregationCloseMs:Date.UTC(2026,11,6),aggregationFirstExecution:`source:agg:${key}`});
  const rows=[make(10,100),make(11,10000),make(12,10001)];e.visible=true;e.setExecutionCandleDomain('fixture-canonical-domain');
  e.drawingLifecycle.transition(()=>{e.candleDomain=new CandleDomain('event',5000,'execution');e.setSnapshot(rows,false);});
  const axis=e.chart.dataLayer,at=(i:number)=>axis.indexToTimeFloat(i),logical=(x:number)=>axis.timeToIndexFloat(x);
  const draw=e.drawings;draw.clear();draw.add({id:'key-line',tool:'trend-line',points:[{time:at(.5),price:100},{time:at(4.5),price:106}],style:{color:'#55aa66'}});
  draw.update('key-line',{points:[{time:at(.75),price:100},{time:at(4.25),price:106}]});
  const savedDocument=e.drawingDocument(),metadata=drawingAnchors(savedDocument.drawings[0])!,before=draw.get('key-line').points.map((p:any)=>logical(p.time));
  draw.undo();const undone=draw.get('key-line').points.map((p:any)=>logical(p.time));draw.redo();
  e.setSnapshot([make(9,99),...rows],true);const prepended=draw.get('key-line').points.map((p:any)=>logical(p.time));
  e.restoreDrawingDocument(savedDocument);const restored=draw.get('key-line').points.map((p:any)=>logical(p.time)),diagnostics=e.drawingDomainDiagnostics();
  e.dispose();scheduler.dispose();host.remove();return {version:metadata.version,kinds:metadata.anchors.map(a=>a.kind),before,undone,prepended,restored,diagnostics};
 });
 expect(result.version).toBe(2);expect(result.kinds).toEqual(['event-key','event-key']);expect(result.before).toEqual([.75,4.25]);expect(result.undone).toEqual([.5,4.5]);expect(result.prepended).toEqual([1.75,5.25]);expect(result.restored).toEqual(result.prepended);expect(result.diagnostics.waiting).toBe(0);expect(errors).toEqual([]);
});
