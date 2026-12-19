// Explicit private staging diagnostics. Run from the frontend root.
import {readTiming} from './read-timing.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {scenarios, workspace} from './workspace.mjs';
import {focusPiOwnedWindow,verifyPiForeground} from '../g02/pi-foreground.mjs';
const {chromium}=createRequire(resolve('package.json'))('@playwright/test');
const [name,mode='full']=process.argv.slice(2);
if (!Object.hasOwn(scenarios,name)||!['full','quick'].includes(mode)) throw Error('Specify scenario and full or quick');
const pi=process.env.IQ_G02_PI_LOCAL==='1';
const url=process.env.G08_LOCAL==='1'&&!pi?'http://127.0.0.1:15883':'https://sd-fn-01.tailc14e8b.ts.net:8443';
const viewport={width:1800,height:900};
const options={headless:!pi,executablePath:'/usr/bin/chromium',
  args:pi?['--class=IQTerminalG02','--name=IQTerminalG02','--ozone-platform=x11']:[]};
const log=entry=>console.log(JSON.stringify({name,...entry}));
const groups=scenarios[name];
function install(state) {
  localStorage.setItem('basis.layout.v1',JSON.stringify(state));
  for (const id of Object.keys(state.layout.panels))
    localStorage.setItem('iqterminal:object-tree-sidebar:v1:'+id,JSON.stringify({version:1,width:280,collapsed:true}));
  const m=window.perfRun={frames:[],tasks:[],inputs:[],hidden:0};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)m.hidden++});
  new PerformanceObserver(l=>m.tasks.push(...l.getEntries().map(e=>[e.startTime,e.duration])))
    .observe({type:'longtask'});
  new PerformanceObserver(l=>m.inputs.push(...l.getEntries().filter(e=>e.interactionId)
    .map(e=>[e.startTime,e.duration,e.name,e.interactionId]))).observe({type:'event',durationThreshold:16});
  m.first={};
  const timer=setInterval(()=>{
    if (performance.now()>16000) return clearInterval(timer);
    for(const [id,p] of window.__terminal?.panels??[]){
      const prefix=id==='chart-perf-0'?'':id+'.';
      const mark=(key,value)=>{if(value&&!((prefix+key) in m.first))m.first[prefix+key]=Math.round(performance.now())};
      mark('cachedPreview',p.reloadInset?.isConnected&&!p.reloadInset.hidden);
      mark('candles',p.engine?.barCount>50&&p.status.nativeHistory?.viewport?.state==='ready');
      mark('cvd',p.cvdView?.primitive.segments);
      const sources=p.cvdView?.model.sources;
      mark('cvdBoth',p.cvdView?.primitive.segments&&sources?.get('binance:spot')?.points.length&&sources.get('binance:perpetual')?.points.length);
      mark('oi',[...(p.openInterestView?.primitives.values()??[])].some(v=>v.segments));
      mark('net',p.engine?.netPositioningDiagnostics().some(v=>v.visibleBarsDrawn));
      mark('liq',p.liquidationsView?.histogram.painted);
      mark('volume',p.studyHost?.studies.size);
      mark('footprint',p.footprintBars.length);
      mark('map',p.liquidationMapView?.tileView?.complete&&p.liquidationMapView.primitive.tileDiagnostics().cells);
    }
  },100);
  function frame(t){m.frames.push(t);requestAnimationFrame(frame)}
  requestAnimationFrame(frame);
}

function snapshot(expectedCount) {
  const panels=[...(window.__terminal?.panels.values()??[])].map(p=>{
    const v=p.liquidationMapView, native=p.status.nativeHistory;
    let missingClosed,visibleClosed;
    if(p.selection.type==='footprint'){
      // Heavy uses continuous BTCUSDT on 5m and 1h. Count closed bar starts
      // in the actual chart window, excluding any future right gutter.
      const range=p.engine?.visibleTimeRange(),step={ '5m':300, '1h':3600 }[p.selection.interval];
      if(range&&step){
        const first=Math.ceil(range.from/step),end=Math.min(Math.ceil(range.to/step),Math.floor(Date.now()/1000/step));
        visibleClosed=Math.max(0,end-first);
        missingClosed=visibleClosed-p.footprintBars.filter(b=>b.time>=first*step&&b.time<end*step).length;
      }
    }
    return {visible:p.visible,interval:p.selection.interval,market:p.selection.market,bars:p.engine?.barCount,
      ready:p.selection.type==='footprint' ? Boolean(p.footprintHasInitialView&&visibleClosed&&missingClosed===0&&v?.tileView?.complete&&v.primitive.tileDiagnostics().cells) : p.nativeCandleDataEpoch===p.selectionEpoch&&p.engine?.barCount>50&&native?.viewport?.state==='ready',
      range:p.engine?.visibleRange(),draws:p.engine?.stats.draws,epoch:p.selectionEpoch,
      viewport:native?.viewport?.state,history:native?.state,loading:p.status.state,
      visibleClosed,missingClosed,footprintError:p.footprintStatus.history?.error,
      initialView:p.footprintHasInitialView,pending:p.pendingHistoryView,footprintState:p.footprintStatus.state,footprint:p.footprintBars.length,map:v?.tileView?.complete,tiles:v?.primitive.tileDiagnostics().cells,
      studies:p.selection.indicators.map(i=>i.definitionId)};
  });
  return expectedCount===undefined?panels:panels.length===expectedCount&&panels.every(p=>p.visible&&p.ready);
}
async function seed() {
  const browser=await chromium.launch({...options,headless:true,args:[]});
  try {
    const page=await browser.newPage({viewport});
    await page.addInitScript(install,workspace(name));
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(n=>window.__terminal?.panels.size===n,groups.length);
    const selections=await page.evaluate(async groups=>{
      const list=[];
      for (const [i,ids] of groups.entries()){
        const p=window.__terminal.panels.get('chart-perf-'+i);
        for (const id of ids) {
          if(id==='volume'){await p.openPicker();await p.addStudy('builtin.volume-histogram');p.picker.close()}
          else p.addNativeIndicator('native.'+id);
        }
        list.push(p.selection);
      }
      return list;
    },groups);
    const volume=await page.evaluate(async()=>{
      const p=window.__terminal.panels.get('chart-perf-0');
      return (await p.library.list()).find(r=>r.id==='builtin.volume-histogram');
    });
    return {layout:workspace(name,selections),volume};
  } finally {await browser.close()}
}
const activeGroup=process.env.G08_ACTIVE_GROUP;
if(activeGroup&&(!/^[1-8]$/.test(activeGroup)||Number(activeGroup)>groups.length))
  throw Error('G08_ACTIVE_GROUP must identify a visible group in this scenario');
const state=await seed();
if(activeGroup)state.layout.layout.activeGroup=activeGroup;
// Let bootstrap reads from the setup browser drain before cold trials.
if(process.env.G08_SETTLE_SEED==='1')await new Promise(resolve=>setTimeout(resolve,6000));
for (const [i,ids] of groups.entries()){
  const indicators=state.layout.layout.panels['chart-perf-'+i].params.indicators;
  for (const id of ids){
    const definition=id==='volume'?'script:builtin.volume-histogram':'native.'+id;
    if(!indicators.some(item=>item.definitionId===definition)) throw Error('Missing study '+definition);
  }
}
let ctx,target,previous,switched=false;
const workspaces=()=>JSON.parse(execFileSync('i3-msg',['-t','get_workspaces']));
try {
  if(pi){
    const spaces=workspaces();
    previous=spaces.find(w=>w.focused)?.num;
    if(spaces.some(w=>w.num===9)||!(previous>0))throw Error('Require empty workspace 9');
    execFileSync('i3-msg',['workspace number 9']);
    switched=true;
  }
  ctx=await chromium.launchPersistentContext('',{...options,viewport});
  const page=ctx.pages()[0];
  if(pi) target=(await focusPiOwnedWindow()).targetWindow;
  const release=(await (await ctx.request.get(url+'/__staging/release.json')).json()).release.releaseId;
  log({release,pi,target,version:ctx.browser().version(),viewport,date:new Date().toISOString()});
  page.setDefaultTimeout(8000);
  const gpu=await ctx.browser().newBrowserCDPSession();
  const info=await gpu.send('SystemInfo.getInfo');
  log({renderer:info.gpu.auxAttributes.glRenderer,screen:await page.evaluate(()=>[screen.width,screen.height,devicePixelRatio])});
  await gpu.detach();
  let phase='open', traffic=[],errors=[],timedOut=false;
  if(process.env.G08_TRACE==='1'){
    const reads=new WeakMap(),origin=performance.now();
    // Per-run equality only. Never log query strings or headers.
    const requestKeys=new Map();
    const ms=()=>Math.round(performance.now()-origin);
    ctx.on('request',r=>{
      const path=new URL(r.url()).pathname;
      if(/^\/market-data\/v1\/(native-candles|raw-open-interest|net-positioning|cvd|liquidations)$/.test(path)){
        if(!requestKeys.has(r.url()))requestKeys.set(r.url(),requestKeys.size+1);
        reads.set(r,{path,key:requestKeys.get(r.url()),phase,start:ms(),...(path.endsWith('/native-candles')?{page:new URL(r.url()).searchParams.has('from'),...(process.env.G08_SPLIT_PAN==='1'?{startSlot:new URL(r.url()).searchParams.get('from')}:{}),interval:new URL(r.url()).searchParams.get('interval')}:{} )});
      }
    });
    ctx.on('response',r=>{
      const read=reads.get(r.request());
      if(!read)return;
      Object.assign(read,{headers:ms(),status:r.status()});
      if(r.status()===503)read.retryAfterOneSecond=r.headers()['retry-after']==='1';
      if(r.headers()['server-timing']){
        const timing=r.headers()['server-timing']??'';
        Object.assign(read,readTiming(timing));
      }
    });
    for(const event of ['requestfailed','requestfinished'])ctx.on(event,r=>{
      const read=reads.get(r);
      if(read)log({read:{...read,end:ms(),failed:event==='requestfailed',failure:r.failure()?.errorText?.match(/^net::ERR_[A-Z_]+$/)?.[0]}});
    });
  }
  // Some worker response bodies are unavailable to Playwright after the
  // application cancels them. Classify just the 503 copies in this probe.
  if(process.env.G08_CAPACITY==='1'){
    page.on('console',message=>{
      const match=/^G08-refusal (native-candles|raw-open-interest|net-positioning|cvd|liquidations) (history|query|proxy|other)$/.exec(message.text());
      if(match)log({refusal:{route:match[1],kind:match[2]}});
    });
    page.on('worker',worker=>worker.evaluate(()=>{
      const original=self.fetch.bind(self);
      self.fetch=async(...args)=>{
        const response=await original(...args);
        if(response.status===503){
          const route=/^\/market-data\/v1\/(native-candles|raw-open-interest|net-positioning|cvd|liquidations)$/.exec(new URL(response.url).pathname)?.[1];
          if(route)response.clone().json().then(data=>{
            const kind=data?.code==='history_capacity'?'history':
              data?.error==='Query capacity; retry'?'query':
              data?.error==='Local proxy request capacity; retry'?'proxy':'other';
            console.log('G08-refusal',route,kind);
          }).catch(()=>{});
        }
        return response;
      };
    }).catch(()=>log({workerProbeUnavailable:true})));
  }
  const failures=[];
  ctx.on('response',r=>{
    const path=new URL(r.url()).pathname;
    if(r.status()===503&&path.startsWith('/market-data/')){
      const observation={path,phase,retryAfter:r.headers()['retry-after']};
      failures.push(r.json().then(data=>log({failure:observation,capacity:data?.error==='Query capacity; retry'}))
        .catch(()=>log({failure:observation,unreadable:true})));
    }
  });
  ctx.on('request',r=>{
    const path=new URL(r.url()).pathname;
    if(path.startsWith('/market-data/'))traffic.push(path);
  });
  ctx.on('response',r=>{
    const path=new URL(r.url()).pathname;
    if(r.status()>=400)errors.push([phase,path,r.status()]);
  });
  page.on('pageerror',e=>errors.push([phase,e.message.slice(0,120)]));
  if(state.volume){
    await page.goto(url+'/__staging/health');
    await page.evaluate(record=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('iqterminal.openscript.library',2);
      request.onupgradeneeded=()=>request.result.createObjectStore('scripts',{keyPath:'id'});
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const tx=request.result.transaction('scripts','readwrite');
        tx.objectStore('scripts').put(record);
        tx.oncomplete=()=>{request.result.close();resolve()};
        tx.onabort=()=>reject(tx.error);
      };
    }),state.volume);
  }
  await page.addInitScript(install,state.layout);
  async function report(start=0){
    const panels=await page.evaluate(snapshot);
    const stats=await page.evaluate(start=>{
      const m=window.perfRun,f=m.frames.filter(t=>t>=start),gaps=f.slice(1).map((t,i)=>t-f[i]);
      const tasks=m.tasks.filter(([t])=>t>=start).map(([,d])=>d);
      const inputs=m.inputs.filter(([t])=>t>=start);
      return {first:m.first,ms:Math.round(performance.now()-start),raf:f.length,gapMax:Math.round(Math.max(0,...gaps)),
        taskCount:tasks.length,taskMs:tasks.reduce((a,b)=>a+b,0),maxTask:Math.max(0,...tasks),
        inputs,heapMB:Math.round(performance.memory.usedJSHeapSize/1048576),hidden:m.hidden,focused:document.hasFocus()};
    },start);
    const counts={};
    for (const path of traffic)counts[path]=(counts[path]??0)+1;
    if(phase==='open'||phase==='reload')log({assets:await page.evaluate(()=>performance.getEntriesByType('resource')
      .filter(e=>e.initiatorType==='script'||e.initiatorType==='link')
      .map(e=>[new URL(e.name).pathname,Math.round(e.startTime),Math.round(e.duration),e.transferSize])
      .sort((a,b)=>b[3]-a[3]).slice(0,8))});
    if(process.env.G08_TRACE==='1'){
      if(['settle','live'].includes(phase)){
        const origin=await page.evaluate(()=>performance.timeOrigin);
        for(const worker of page.workers()){
          const cvd=await worker.evaluate(origin=>performance.getEntriesByType('resource')
            .filter(r=>new URL(r.name).pathname==='/market-data/v1/cvd'&&new URL(r.name).searchParams.get('since')==='0')
            .map(r=>{
              const p=new URL(r.name).searchParams;
              const time=t=>Math.round(performance.timeOrigin-origin+t);
              return {market:p.get('market'),venue:p.get('venue')??'binance',start:time(r.startTime),
                headers:time(r.responseStart),end:time(r.responseEnd),bytes:r.decodedBodySize,status:r.responseStatus};
            }),origin);
          if(cvd.length)log({cvd,at:phase});
        }
      }
      if(['backfill','return','live'].includes(phase)){
        await page.evaluate(()=>{const f=window.__terminal.feed;window.previousFeedDiagnostics=f.diagnostics;f.send({type:'diagnostics'});});
        await page.waitForFunction(()=>window.__terminal.feed.diagnostics!==window.previousFeedDiagnostics,undefined,{timeout:3000});
      }
      const native=await page.evaluate(()=>{
        const t=window.__terminal,p=t.panels.get('chart-perf-0'),v=p.status.nativeHistory?.viewport;
        const pages=(t.feed.diagnostics?.staging?.requests??[]).filter(r=>r.url?.includes('/native-candles?')).slice(-4);
        return {first:p.candles[0]?.t,rows:p.candles.length,loaded:v?.loadedSlots,requested:v?.requestedSlots,
          pages:pages.map(r=>({received:r.receivedBars,bytes:r.decodedBytes,failed:!!r.error,queueMs:r.queueMs}))};
      });
      log({native,at:phase});
    }
    if(activeGroup&&(phase==='open'||phase==='reload')){
      const active=await page.evaluate(()=>window.__terminal.dock.activePanel?.id);
      log({phase,requestedGroup:activeGroup,active});
    }
    log({phase,panels,stats,counts,errors,timedOut});
    timedOut=false;
    traffic=[];errors=[];
    if(pi)await verifyPiForeground(true,target);
  }
  async function ready(){
    try {
      await page.waitForFunction(snapshot,groups.length,{timeout:12000});
    } catch(e){if(e.name!=='TimeoutError')throw e;timedOut=true}
  }
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await ready();
  await report();
  phase='settle';
  await page.waitForTimeout(7000);
  await report();
  log({detail:await page.evaluate(()=>[...window.__terminal.panels.values()].map(p=>{
    const d=p.diagnostics();
    return {oi:d.openInterest?.segments,cvd:d.cvd?.segments,net:d.netPositioning?.panes.map(x=>x.candleCount),
      liq:d.liquidations?.bars,volume:d.studies?.attached,intervals:[...p.interval.options].map(x=>x.value),
      instruments:[...p.instrument.options].slice(0,3).map(x=>x.value)};
  }))});

  async function step(label,fn,delay=0){
    phase=label;
    const start=await page.evaluate(()=>performance.now());
    await fn();
    if(delay)await page.waitForTimeout(delay);
    await report(start);
  }
  const point=await page.evaluate(()=>{
    const p=window.__terminal.panels.get('chart-perf-0'),c=p.engine.chart;
    const r=p.element.querySelector('.chart-stage').getBoundingClientRect(),plot=c.plotRect(c.primaryPaneIndex());
    return {x:r.left+plot.left+plot.width*.55,y:r.top+plot.top+plot.height*.7,w:plot.width};
  });
  const {x,y,w}=point;
  if(name==='heavy')await step('profile',async()=>{
    await page.locator('.drawing-sidebar-menu-toggle[data-drawing-group="positions"]').click();
    await page.locator('.drawing-sidebar-flyout-tool[data-drawing-tool="fixed-range-volume-profile"]').click();
    await page.mouse.click(x-w*.16,y);
    await page.mouse.move(x+w*.16,y);
    await page.mouse.click(x+w*.16,y);
    await page.waitForFunction(()=>window.__terminal.panels.get('chart-perf-0').engine.drawings.drawings()
      .some(d=>d.tool==='fixed-range-volume-profile'));
  },800);
  await step('resident',async()=>{
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+w*.22,y,{steps:20});
    await page.mouse.move(x,y,{steps:20});
    await page.mouse.up();
    for(const delta of [-100,-100,100,100])await page.mouse.wheel(0,delta);
  },350);
  if(mode==='full'){
    await step('backfill',async()=>{
      if(process.env.G08_PAN==='1'&&name!=='heavy'){
        const pan=await page.evaluate(async split=>{
          const began=performance.now();
          const p=window.__terminal.panels.get('chart-perf-0'),engine=p.engine;
          const start=p.candles[0].t,step=300000;
          const stride=split?40:10;
          for(let offset=stride;offset<=80;offset+=stride){
            const index=(start-p.candles[0].t)/step;
            engine.chart.setVisibleLogicalRange({from:index-offset,to:index-offset+110});
            await new Promise(resolve=>setTimeout(resolve,35));
            if(split&&offset===40){
              const until=performance.now()+2000;
              while(p.candles[0]?.t!==start-40*step){
                if(performance.now()>=until)throw Error('First split pan did not deliver 40 bars');
                await new Promise(resolve=>setTimeout(resolve,10));
              }
            }
          }
          return {began,expected:start-80*step};
        },process.env.G08_SPLIT_PAN==='1');
        try{
          const measured=await page.waitForFunction(({began,expected})=>{
            const p=window.__terminal.panels.get('chart-perf-0'),v=p.status.nativeHistory?.viewport;
            return p.candles[0]?.t===expected&&v?.from===expected&&v.state==='ready'&&
              v.loadedSlots===110&&v.requestedSlots===110&&{panReadyMs:Math.round(performance.now()-began)};
          },pan,{timeout:12000});
          log(await measured.jsonValue());
          await measured.dispose();
        }catch(e){if(e.name!=='TimeoutError')throw e;timedOut=true;return;}
      }else await page.evaluate(()=>{
        const p=window.__terminal.panels.get('chart-perf-0'),range=p.engine.visibleRange();
        if(p.selection.type==='footprint') {
          p.engine.chart.setVisibleLogicalRange({from:range.from-24,to:range.to-24});
          return;
        }
        p.engine.chart.setVisibleLogicalRange({from:-80,to:Math.max(30,range.to-range.from-80)});
      });
      await page.waitForTimeout(350);
      await ready();
    },400);
    await step('return',async()=>{
      await page.evaluate(()=>{const p=window.__terminal.panels.get('chart-perf-0');
        if(p.selection.type==='footprint'){
          const r=p.engine.visibleRange();
          p.engine.chart.setVisibleLogicalRange({from:r.from+24,to:r.to+24});
        }else p.engine.chart.setVisibleLogicalRange({from:p.engine.barCount-140,to:p.engine.barCount+5})});
    },400);
    for(const interval of ['1h','5m'])await step('switch-'+interval,async()=>{
      await page.evaluate(interval=>{
        const p=window.__terminal.panels.get('chart-perf-0');
        p.interval.value=interval;
        p.interval.dispatchEvent(new Event('change'));
      },interval);
      await ready();
    });
    if(name==='light'){
      for(const market of ['spot','perpetual'])await step('market-'+market,async()=>{
        await page.evaluate(market=>{
          const p=window.__terminal.panels.get('chart-perf-0');
          p.instrument.value='binance:'+market;
          p.select();
        },market);
        await ready();
      });
      for(const add of [true,false,true,false])await step(add?'add':'remove',()=>page.evaluate(add=>{
        const p=window.__terminal.panels.get('chart-perf-0');
        if(add)p.addNativeIndicator('native.liquidations');
        else p.removeIndicatorInstance('native.liquidations');
      },add),600);
    }
    phase='reload';
    await page.reload({waitUntil:'domcontentloaded'});
    await ready();
    await report();
    phase='live';
    if(name==='eight'&&process.env.G08_BOUNDARY==='1'){
      const observations=await page.evaluate(async()=>{
        const changes=[],until=performance.now()+70000;
        let prior='';
        do{
          const panels=[...window.__terminal.panels].filter(([,p])=>p.selection.interval==='1m').map(([id,p])=>({
            id,bars:p.engine.barCount,viewport:p.status.nativeHistory?.viewport?.state,
            history:p.status.nativeHistory?.state,feed:p.status.state,lastOpen:p.candles.at(-1)?.t
          }));
          const signature=JSON.stringify(panels);
          if(signature!==prior){changes.push({at:Date.now(),panels});prior=signature;}
          await new Promise(resolve=>setTimeout(resolve,50));
        }while(performance.now()<until);
        return {changes,end:Date.now()};
      });
      log({observations});
    }else await page.waitForTimeout(10000);
    await report();
  }
  await Promise.all(failures);
  const end=(await (await ctx.request.get(url+'/__staging/release.json')).json()).release.releaseId;
  if(end!==release)throw Error('Release changed during benchmark');
} finally {
  if(ctx)await ctx.close();
  if(switched&&workspaces().find(w=>w.focused)?.num===9)execFileSync('i3-msg',['workspace number '+previous]);
}
