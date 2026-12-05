import {test,expect} from '@playwright/test';

test('worker aggregates shared native candles incrementally and refuses unsupported execution substitutions',async({page})=>{
 test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>{const t=(window as any).__terminal;return t?.panels.size>0&&[...t.panels.values()].every((p:any)=>p.candles.length>100);});
 const before=await page.evaluate(async()=>{const t=(window as any).__terminal;t.feed.send({type:'diagnostics'});await new Promise(resolve=>setTimeout(resolve,100));return t.feed.diagnostics.series;});
 await page.evaluate(()=>{
  const state=window as any,t=state.__terminal;state.aggregationRows=new Map();state.aggregationPatches=0;state.aggregationInternalIds=false;
  const callback=(event:any)=>{if(event.type==='snapshot')state.aggregationRows.clear();if(event.type==='snapshot'||event.type==='patch')for(const c of event.candles)state.aggregationRows.set(c.t,c);if(event.type==='patch')state.aggregationPatches++;if(event.ids?.some((id:string)=>id.startsWith('aggregate-source:')))state.aggregationInternalIds=true;};
  const aggregation={version:1,kind:'time',period:7,unit:'minute'};
  state.releaseAggregationA=t.feed.subscribe('aggregation-test-a',{venue:'binance',market:'perpetual',interval:'1m',aggregation},callback);
  state.releaseAggregationB=t.feed.subscribe('aggregation-test-b',{venue:'binance',market:'perpetual',interval:'5m',aggregation},callback);
 });
 await expect.poll(()=>page.evaluate(()=>(window as any).aggregationRows.size)).toBeGreaterThan(100);
 const initial=await page.evaluate(()=>{const state=window as any,rows=[...state.aggregationRows.values()] as any[];state.__terminal.feed.send({type:'diagnostics'});return {spacing:rows[2].t-rows[1].t,ids:new Set(rows.map(c=>c.aggregationId)).size,count:rows.length,complete:rows.filter(c=>c.aggregationCoverage.complete).length,internal:state.aggregationInternalIds};});
 expect(initial.spacing).toBe(420000);expect(initial.ids).toBe(initial.count);expect(initial.complete).toBeGreaterThan(100);expect(initial.internal).toBe(false);
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.aggregation)).toMatchObject({groups:1,clients:2});
 expect(await page.evaluate(()=>(window as any).__terminal.feed.diagnostics.series)).toBe(before);
 const metrics=await page.evaluate(()=>({...((window as any).__terminal.feed.diagnostics.aggregation.sources[0])}));
 await page.evaluate(()=>(window as any).__terminal.feed.send({type:'fixture',rate:20}));
 await expect.poll(()=>page.evaluate(()=>(window as any).aggregationPatches)).toBeGreaterThan(0);
 await page.evaluate(()=>(window as any).__terminal.feed.send({type:'fixture',rate:0}));
 await expect.poll(()=>page.evaluate(()=>{
  const state=window as any,t=state.__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance'),rows=[...state.aggregationRows.values()] as any[],last=rows.sort((a,b)=>a.t-b.t).at(-1);
  const source=p.candles.filter((c:any)=>c.t>=last.t&&c.t<last.aggregationEndMs);
  return Math.abs(source.reduce((n:number,c:any)=>n+c.v,0)-last.v);
 })).toBeLessThan(.000001);
 await page.evaluate(()=>(window as any).__terminal.feed.send({type:'diagnostics'}));
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.aggregation.sources[0].sourceUpdates)).toBeGreaterThan(metrics.sourceUpdates);
 const after=await page.evaluate(()=>(window as any).__terminal.feed.diagnostics.aggregation.sources[0]);
 expect(after.targetRecomputations-metrics.targetRecomputations).toBeLessThanOrEqual(after.sourceUpdates-metrics.sourceUpdates);expect(after.sourceBars).toBeLessThanOrEqual(5000);
 await page.evaluate(()=>{const s=window as any;s.releaseAggregationA();s.releaseAggregationB();s.__terminal.feed.send({type:'diagnostics'});});
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.aggregation.groups)).toBe(0);
 await page.evaluate(()=>{
  const s=window as any,t=s.__terminal,aggregation={version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'};
  s.releaseUnsupported=t.feed.subscribe('unsupported-trev',{venue:'binance',interval:'1m',aggregation},(event:any)=>{if(event.type==='status')s.unsupportedAggregation=event.status;});
  s.releaseUnsupportedFootprint=t.feed.subscribeFootprint('unsupported-footprint',{venue:'binance',interval:'1m',aggregation:{version:1,kind:'time',period:7,unit:'minute'}},25,(event:any)=>{if(event.type==='footprint-status')s.unsupportedFootprint=event.status;});
 });
 await expect.poll(()=>page.evaluate(()=>(window as any).unsupportedAggregation)).toMatchObject({state:'failed',message:expect.stringContaining('Ordered execution history')});
 await expect.poll(()=>page.evaluate(()=>(window as any).unsupportedFootprint)).toMatchObject({state:'failed',message:expect.stringContaining('ordered execution footprint')});
 await page.evaluate(()=>{const s=window as any;s.releaseUnsupported();s.releaseUnsupportedFootprint();});expect(errors).toEqual([]);
});
