// Fixed, explicit fixture. Connects only to the loopback diagnostics build.
import {fixtureBrowser} from './fixture-browser.mjs';
import assert from 'node:assert/strict';
import {workspace} from './workspace.mjs';

// Observe the existing fixture chart methods. No rendering, data delivery or
// scheduling is driven by the probe. Draw completion measures submission only.
function instrumentReturns(){
 const panel=window.__terminal.panels.values().next().value;
 const engine=Object.getPrototypeOf(panel.engine);
 const drawn=new WeakSet();
 const worker=window.__terminal.feed.worker;
 const dispatch=worker.onmessage;
 worker.onmessage=function(event){
  const {data}=event;
  if(window.returnTimes&&data.type==='snapshot'&&data.fixtureSentAt){
   const start=performance.timeOrigin+window.returnStart;
   (window.returnTimes.worker??=[]).push({
    received:data.fixtureReceivedAt-start,sent:data.fixtureSentAt-start,
    dispatched:performance.now()-window.returnStart
   });
   delete data.fixtureSentAt;delete data.fixtureReceivedAt;
  }
  return dispatch.call(this,event);
 };
 worker.addEventListener('message',({data})=>{
  const times=window.returnTimes;
  if(!times||data.type!=='snapshot')return;
  const at=performance.now()-window.returnStart;
  const item=times.delivery??={first:at,calls:0,packed:0,bytes:0};
  item.calls++;item.last=at;
  if(data.candles instanceof Float64Array){item.packed++;item.bytes+=data.candles.byteLength;}
 },{capture:true});
 function observe(proto,method,stage,accept){
  const original=proto[method];
  if(typeof original!=='function')throw Error('Missing fixture method '+method);
  proto[method]=function(...args){
   const times=window.returnTimes;
   if(!times||!accept(this,args))return original.apply(this,args);
   const start=performance.now();
   const draws=stage==='emptyDraw'?this.stats.draws:0;
   const result=original.apply(this,args);
   const end=performance.now();
   const entry=times[stage]??={first:start-window.returnStart,calls:0,total:0};
   entry.calls++;entry.total+=end-start;entry.last=end-window.returnStart;
   if(stage==='emptyDraw')entry.paints=(entry.paints??0)+this.stats.draws-draws;
   if(stage==='draw'&&!drawn.has(this)){
    drawn.add(this);entry.distinct=(entry.distinct??0)+1;entry.lastFirstDraw=entry.last;
   }
   return result;
  };
 }
 observe(Object.getPrototypeOf(panel),'init','init',()=>true);
 observe(engine,'draw','emptyDraw',chart=>chart.barCount===0&&chart.visible);
 observe(engine,'setSnapshot','install',(_,args)=>args[0].length===5000);
 observe(engine,'draw','draw',chart=>chart.barCount===5000&&chart.visible);
 observe(Object.getPrototypeOf(panel),'syncPaneLayoutControls','controls',()=>true);
 observe(Object.getPrototypeOf(panel.engine.candleDomain),'setSnapshot','domain',(_,args)=>args[0].length===5000);
 observe(Object.getPrototypeOf(panel.engine.dailyVwap),'setData','vwap',(_,args)=>args[0].length===5000);
}

const soak=process.env.G08_SOAK==='1';
const paired=process.env.G08_PAIRED==='1';
assert.ok(!(soak&&paired),'Run paired and soak tests separately');
const cases=paired
 ? [4173,4174,4174,4173].map(port=>({port,name:'eight'}))
 : (soak?['eight']:['light','four','eight']).map(name=>({port:4173,name}));
const browser=await fixtureBrowser();
try{
 for(const {port,name} of cases){
  const page=await browser.newPage({viewport:{width:1800,height:900}});
  const size=Object.keys(workspace(name).layout.panels).length;
  const cdp=await page.context().newCDPSession(page);
  const errors=[],reads=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.context().on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(path.startsWith('/market-data/'))reads.push(path);
  });
  await page.addInitScript(layout=>localStorage.setItem('basis.layout.v1',JSON.stringify(layout)),workspace(name));
  await page.goto(`http://127.0.0.1:${port}/?fixture=1`);
  const ready=()=>page.waitForFunction(count=>{
   const t=window.__terminal;
   return t?.fixture&&t.panels.size===count&&[...t.panels.values()].every(p=>p.visible&&p.engine.barCount===5000);
  },size,{timeout:15000});
  await ready();
  await page.evaluate(()=>{
   const t=window.__terminal;
   for(const p of t.panels.values())p.addNativeIndicator('native.daily-vwap');
   t.workspaces.saveCurrent(true);
  });
  await page.waitForTimeout(500);
  await browser.verify();
  const point=await page.evaluate(()=>{
   const t=window.__terminal,p=t.panels.get('chart-perf-0'),c=p.engine.chart;
   const r=p.element.querySelector('.chart-stage').getBoundingClientRect(),plot=c.plotRect(c.primaryPaneIndex());
   t.resetMetrics();
   return {x:r.left+plot.left+plot.width*.55,y:r.top+plot.top+plot.height*.7,w:plot.width};
  });
  const start=reads.length;
  await page.mouse.move(point.x,point.y);await page.mouse.down();
  for(const offset of [.22,0])await page.mouse.move(point.x+point.w*offset,point.y,{steps:20});
  await page.mouse.up();
  for(const delta of [-100,-100,100,100])await page.mouse.wheel(0,delta);
  await page.waitForTimeout(250);
  const motion=await page.evaluate(()=>{
   const t=window.__terminal,s=t.stats();
   return {rafMax:Math.max(0,...s.frameIntervals),longTasks:s.longTasks,commands:s.feedProtocol.commandTypes};
  });
  const history=reads.slice(start);
  assert.deepEqual(history,[]);
  await page.evaluate(instrumentReturns);
  const samples=[];
  for(let i=0;i<(soak?60:5);i++){
   const before=await page.evaluate(n=>{
    const t=window.__terminal,w=t.workspaces;
    if(n===0){window.original=w.active.id;w.create('G08 empty',false);window.empty=w.active.id;}
    else w.switchTo(window.empty);
    if(t.panels.size!==0)throw Error('Outgoing chart retained');
    window.returnTimes={};const start=window.returnStart=performance.now();w.switchTo(window.original);window.mount=performance.now()-start;return start;
   },i);
   await ready();
   const elapsed=await page.evaluate(start=>Math.round(performance.now()-start),before);
   await browser.verify();
   await page.waitForTimeout(250);
   const allocated=await cdp.send('Runtime.getHeapUsage');
   await cdp.send('HeapProfiler.collectGarbage');
   const retained=await cdp.send('Runtime.getHeapUsage');
   const result=await page.evaluate(()=>{
    const s=window.__terminal.stats();
    return {stages:window.returnTimes,mountMs:window.mount,subscriptions:s.feedProtocol.subscriptions,models:s.panels[0].residency?.models,
      bars:s.panels.map(p=>p.bars)};
   });
   samples.push({elapsed,beforeGC:allocated.usedSize,afterGC:retained.usedSize,backing:retained.backingStorageSize,...result});
  }
  await browser.verify();
  console.log(JSON.stringify({...(paired?{port}:{}),pi:browser.pi,renderer:browser.renderer,name,browser:browser.version(),motion,history,samples,errors}));
  for(const s of samples){
   if(paired)assert.equal(s.stages.draw?.distinct,size);
   assert.equal(s.subscriptions.candles,size);
   assert.deepEqual(s.subscriptions,samples[0].subscriptions);
   assert.equal(s.models?.used,samples[0].models?.used);
   assert.equal(s.bars.filter(n=>n===5000).length,size);
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
}finally{await browser.close();}
