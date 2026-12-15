import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import type {ExecutionAggregationResponse} from '../../src/aggregation/wire';

test('maintained server pages keep candle and Footprint IDs through earlier history and return',async({page})=>{
 const cwd=process.env.IQ_MAINTAINED_FIXTURE_SERVER;
 test.skip(!cwd,'Explicit local server fixture checkout required');
 test.setTimeout(90000);
 const errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 const data:ExecutionAggregationResponse=JSON.parse(execFileSync(process.execPath,['--import','tsx','ops/maintained-fixture.ts'],
  {cwd,encoding:'utf8',timeout:30000,maxBuffer:4*1024**2}));
 const ids=data.candles.map(c=>c.id);
 expect(new Set(ids).size).toBe(1002);
 await page.evaluate(response=>{
  const t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance');
  (window as any).__maintained=p;
  t.feed.send({type:'execution-aggregation-fixture',response});
  p.select({...p.selection,market:'perpetual',interval:'1m',aggregation:response.aggregation,type:'candle',indicators:[]});
 },data);
 await page.waitForFunction(()=>(window as any).__maintained.candles.length===500);
 for(const count of [1000,1002]){
  await page.evaluate(()=>(window as any).__maintained.engine.setRange({from:-20,to:20}));
  await page.waitForFunction(n=>(window as any).__maintained.candles.length===n,count);
 }
 expect(await page.evaluate(()=>(window as any).__maintained.candles.map((c:any)=>c.aggregationId))).toEqual(ids);
 await page.evaluate(async()=>{
  const {nativeInstance}=await import('../../src/indicators/model.ts'),p=(window as any).__maintained;
  p.select({...p.selection,type:'footprint',rowPrice:1,indicators:[nativeInstance('native.footprint',{rowPrice:1,units:'btc',view:p.selection.footprint})]});
 });
 await page.waitForFunction(()=>(window as any).__maintained.footprintBars.length===300);
 expect(await page.evaluate(()=>(window as any).__maintained.candles.length)).toBe(1002);
 const footprint=await page.evaluate(()=>(window as any).__maintained.footprintBars.map((b:any)=>b.aggregationId));
 expect(footprint).toEqual(ids.slice(-footprint.length));
 await page.evaluate(()=>{const p=(window as any).__maintained;p.select({...p.selection,type:'candle',indicators:[]});});
 await page.waitForFunction(id=>(window as any).__maintained.candles.at(-1)?.aggregationId===id,ids.at(-1));
 const saved=await page.evaluate(()=>{
  const t=(window as any).__terminal;
  const panel=[...t.panels.entries()].find(([,p])=>p===(window as any).__maintained)[0];
  const workspace=t.workspaces.active.id;
  t.workspaces.create('Maintained history check',false);
  return {panel,workspace};
 });
 await page.waitForFunction(id=>(window as any).__terminal.workspaces.active.id!==id,saved.workspace);
 await page.evaluate(id=>(window as any).__terminal.workspaces.switchTo(id),saved.workspace);
 // No second fixture publication. The restored panel must reuse the same product.
 await page.waitForFunction(({panel,last})=>{
  const p=(window as any).__terminal.panels.get(panel);
  return p && p!==(window as any).__maintained && p.candles.at(-1)?.aggregationId===last;
 },{panel:saved.panel,last:ids.at(-1)},{timeout:15000});
 const restored=await page.evaluate(id=>(window as any).__terminal.panels.get(id).candles.map((c:any)=>c.aggregationId),saved.panel);
 expect(restored.length).toBeGreaterThanOrEqual(500);
 expect(restored).toEqual(ids.slice(-restored.length));
 expect(errors).toEqual([]);
});
