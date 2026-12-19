// Fixed local input experiment. Chromium trace durations are diagnostic. A
// display compositor receipt is still required for physical presentation.
import {fixtureBrowser} from './fixture-browser.mjs';
import {presentedPresses} from './presentation.mjs';
import {workspace} from './workspace.mjs';
import assert from 'node:assert/strict';
const browser=await fixtureBrowser();
try{
 const page=await browser.newPage({viewport:{width:1800,height:900}});
 await page.addInitScript(layout=>localStorage.setItem('basis.layout.v1',JSON.stringify(layout)),workspace('eight'));
 await page.goto('http://127.0.0.1:4173/?fixture=1');
 await page.waitForFunction(()=>window.__terminal?.fixture&&window.__terminal.panels.size===8&&
  [...window.__terminal.panels.values()].every(p=>p.visible&&p.engine.barCount===5000));
 await page.evaluate(()=>{for(const p of window.__terminal.panels.values())p.addNativeIndicator('native.daily-vwap');});
 await page.waitForTimeout(600);
 await browser.verify();
 const {x,y}=await page.evaluate(()=>{
  const t=window.__terminal,p=t.panels.get('chart-perf-0'),c=p.engine.chart;
  const r=p.element.querySelector('.chart-stage').getBoundingClientRect(),plot=c.plotRect(c.primaryPaneIndex());
  t.resetMetrics();
  window.g08Frames=[];
  const frame=at=>{if(window.g08Frames){window.g08Frames.push(at);requestAnimationFrame(frame);}};
  requestAnimationFrame(frame);
  return {x:r.left+plot.left+plot.width*.55,y:r.top+plot.top+plot.height*.7};
 });
 const cdp=await page.context().newCDPSession(page);
 const events=new Map(),latency=[];
 cdp.on('Tracing.dataCollected',({value})=>{
  for(const e of value){
   if(e.name==="EventLatency")latency.push(e);
   if(e.name==="EventTiming"&&e.ph==="b"&&e.args?.data?.type==="pointerdown"&&Number.isFinite(e.args.data.duration)){
    if(!events.has("EventTiming-pointerdown"))events.set("EventTiming-pointerdown",[]);
    events.get("EventTiming-pointerdown").push(e.args.data.duration);
   }
   if(e.ph!=='X'||!Number.isFinite(e.dur)||!(/EventLatency|InputLatency::|MinorGC|MajorGC|EventDispatch/.test(e.name)))continue;
   const key=e.name+'-'+(e.args?.data?.type??'');
   if(!events.has(key))events.set(key,[]);
   if(events.get(key).length<5000)events.get(key).push(e.dur/1000);
  }
 });
 // Bound the trace buffer per block. Chromium can reuse IDs across traces,
 // so only aggregate independently paired durations.
 const blocks=Number(process.env.G08_INPUT_BLOCKS??1);
 assert.ok(Number.isInteger(blocks)&&blocks>=1&&blocks<=3);
 const values=[],linkedByBlock=[];
 let presses=0;
 for(let block=0;block<blocks;block++){
  await browser.verify();
  latency.length=0;
  await cdp.send('Tracing.start',{categories:'latencyInfo,benchmark,devtools.timeline,v8',transferMode:'ReportEvents'});
  await page.mouse.move(x,y);
  for(let i=0;i<300;i++){
   await page.mouse.down();await page.mouse.move(x+(i%2?0:15),y,{steps:2});await page.mouse.up();
   await page.waitForTimeout(45);
  }
  await page.waitForTimeout(150);
  const done=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
  await cdp.send('Tracing.end');const trace=await done;
  assert.ok(!trace.dataLossOccurred);
  const paired=presentedPresses(latency);
  presses+=paired.presses;
  values.push(...paired.values);
  linkedByBlock.push(paired.values.length);
 }
 const metrics=await page.evaluate(()=>{
  const t=window.__terminal,stats=t.stats();
  const frames=window.g08Frames;delete window.g08Frames;
  return {commands:stats.feedProtocol.commandTypes,longTasks:stats.longTasks,raf:frames.slice(1).map((at,i)=>at-frames[i]),scheduler:t.scheduler.diagnostics()};
 });
 const summarize=rows=>{
  rows.sort((a,b)=>a-b);
  return {n:rows.length,p95:rows.length>=100?rows[Math.ceil(rows.length*.95)-1]:null,max:rows.at(-1),sum:rows.reduce((s,n)=>s+n,0)};
 };
 await browser.verify();
  console.log(JSON.stringify({pi:browser.pi,renderer:browser.renderer,version:browser.version(),presses,linkedByBlock,presented:summarize(values),...metrics,raf:summarize(metrics.raf),
  events:Object.fromEntries([...events].map(([key,rows])=>[key,summarize(rows)]))}));
}finally{await browser.close();}
