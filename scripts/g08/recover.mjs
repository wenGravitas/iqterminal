import {chromium} from '@playwright/test';
import {workspace} from './workspace.mjs';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
try{
 const page=await browser.newPage({viewport:{width:1800,height:900}});
 await page.addInitScript(s=>localStorage.setItem('basis.layout.v1',JSON.stringify(s)),workspace('typical'));
 const reads=new Map();
 await page.context().route(/\/market-data\/v1\/(net-positioning|raw-open-interest|cvd)\?/,route=>{
  const url=route.request().url(),path=new URL(url).pathname;
  const r=reads.get(path);
  if(!r){
   reads.set(path,{time:performance.now(),url});
   return route.fulfill({status:503,headers:{'Retry-After':'1'},json:{error:'Query capacity; retry'}});
  }
  if(url===r.url&&!r.delay)r.delay=performance.now()-r.time;
  return route.continue();
 });
 await page.goto('http://127.0.0.1:15883');
 await page.waitForFunction(()=>window.__terminal?.panels.get('chart-perf-0')?.candles.length>10);
 await page.evaluate(()=>{const p=window.__terminal.panels.get('chart-perf-0');for(const id of ['raw-open-interest','net-longs-shorts-estimated','multi-venue-cvd'])p.addNativeIndicator('native.'+id)});
 await page.waitForTimeout(4000);
 for(const [path,r]of reads)console.log(path,Math.round(r.delay));
 const values=await page.evaluate(()=>{const p=window.__terminal.panels.get('chart-perf-0');return [p.cvdView?.primitive.segments,[...p.openInterestView.primitives.values()].some(v=>v.segments),p.engine.netPositioningDiagnostics().some(v=>v.visibleBarsDrawn)]});
 console.log(values);assert.equal(reads.size,3);assert.ok([...reads.values()].every(r=>r.delay>=990&&r.delay<4000));assert.ok(values.every(Boolean));
}finally{await browser.close()}
