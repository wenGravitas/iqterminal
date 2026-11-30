import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {addWidget} from './footer-actions';
async function choose(page:any,title:string){const p=page.getByRole('dialog',{name:title,exact:true});await p.getByRole('combobox',{name:'Venue',exact:true}).selectOption('lighter');await p.getByRole('combobox',{name:'Product',exact:true}).selectOption('perpetual');await p.getByRole('combobox',{name:'Search chart markets'}).fill('ETH');await p.locator('[data-market-id="lighter:perpetual:0:USDC"] .chart-market-pick').click();}

test('public native footprint worker shares the ticker feed and retains explicitly gapped observations on reopen',async({page})=>{
 test.skip(process.env.IQ_NATIVE_FOOTPRINT_PUBLIC!=='1','Explicit real-public worker API qualification');test.setTimeout(120000);
 const drain=process.env.IQ_NATIVE_FOOTPRINT_DRAIN==='1';
 let historyRequests=0;page.on('request',r=>{if(/\/v[12]\/footprints(?:\?|\/|$)/.test(r.url()))historyRequests++;});
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).__terminal));
 if(process.env.IQ_NATIVE_FOOTPRINT_STAGING==='1'){const health=await page.request.get('/market-data/v2/history/health');expect(health.ok()).toBe(true);expect((await health.json()).enabled).toBe(true);}
 await page.locator('.candle-panel').first().getByRole('button',{name:'Chart market',exact:true}).click();await choose(page,'Chart market');
 const worker=page.workers()[0];await worker.evaluate(()=>{const probe=(self as any).__nativeFootprintSocket={opened:0,closed:0,maxPhysical:0};const Native=self.WebSocket;self.WebSocket=new Proxy(Native,{construct(target,args){const socket=Reflect.construct(target,args);if(String(args[0])==='wss://mainnet.zklighter.elliot.ai/stream'){probe.opened++;probe.maxPhysical=Math.max(probe.maxPhysical,probe.opened-probe.closed);socket.addEventListener('close',()=>probe.closed++);}return socket;}});});
 await page.evaluate(()=>{
  const t=(window as any).__terminal,p=[...t.panels.values()][0];
  const state:{bars:Map<number,any>;snapshots:{count:number;records:number;generation:number}[];status:any;key:string|null;generation:number|null;reopen:()=>void;release:()=>void}=(window as any).__nativeFootprintProbe={bars:new Map(),snapshots:[],status:null,key:null,generation:null,reopen:()=>{},release:()=>{}};
  const callback=(event:any)=>{state.status=event.status;state.key=event.key;state.generation=event.generation;for(const bar of event.bars??[])state.bars.set(bar.time,bar);if(event.retentionStart!==undefined)for(const time of state.bars.keys())if(time<event.retentionStart)state.bars.delete(time);if(event.type==='footprint-snapshot'){state.snapshots.push({count:event.bars.length,records:event.bars.reduce((n:number,b:any)=>n+b.aggregateRecordCount,0),generation:event.generation});if(state.snapshots.length>10)state.snapshots.shift();}};
  state.reopen=()=>{state.release=t.feed.subscribeFootprint('native-footprint-public-probe',p.series,1,callback);};state.reopen();
 });
 const records=()=>page.evaluate(()=>[...(window as any).__nativeFootprintProbe.bars.values()].reduce((n:number,b:any)=>n+b.aggregateRecordCount,0));
 await expect.poll(records,{timeout:30000}).toBeGreaterThan(0);
 await addWidget(page,'Trade Ticker');const ticker=page.locator('.trade-ticker');await ticker.getByRole('button',{name:'Select Lighter ticker market',exact:true}).click();await choose(page,'Ticker market');await expect(ticker.locator('.ticker-row').first()).toContainText('ETH',{timeout:30000});
 expect(await worker.evaluate(()=>(self as any).__nativeFootprintSocket.opened)).toBe(1);const before=await records();
 await page.evaluate(()=>{const t=(window as any).__terminal;t.feed.requestFootprintViewport('native-footprint-public-probe',Date.now()-3600000,Date.now());(window as any).__nativeFootprintProbe.release();});
 const prior=await ticker.locator('.ticker-row').first().getAttribute('data-execution-id');await expect.poll(()=>ticker.locator('.ticker-row').first().getAttribute('data-execution-id'),{timeout:30000}).not.toBe(prior);expect(await worker.evaluate(()=>(self as any).__nativeFootprintSocket.closed)).toBe(0);
 await page.evaluate(()=>(window as any).__nativeFootprintProbe.reopen());await expect.poll(records,{timeout:30000}).toBeGreaterThan(before);
 const observation=await page.evaluate(()=>{const p=(window as any).__nativeFootprintProbe;return {status:p.status,key:p.key,snapshots:p.snapshots,bars:[...p.bars.values()]};});
 expect(observation.bars[0]).toMatchObject({source:'lighter-trade',granularity:'individual-trade',instrumentId:'lighter:perpetual:0:USDC',base:'ETH',quote:'USD',settlement:'USDC'});expect(observation.status.coverage).toBe('gapped');expect(observation.bars.some((b:any)=>b.coverage==='gapped'||b.gapBefore)).toBe(true);expect(observation.snapshots[0].count).toBe(0);expect(observation.snapshots.at(-1).records).toBeGreaterThanOrEqual(before);
 let rapid:any;
 if(drain){
  const beforeRapid=await records();
  await page.evaluate(()=>{const t=(window as any).__terminal,p=(window as any).__nativeFootprintProbe;t.dock.panels.find((panel:any)=>panel.view.contentComponent==='trade-ticker').api.close();p.release();for(let i=0;i<3;i++){p.reopen();p.release();}p.reopen();});
  await expect.poll(records,{timeout:30000}).toBeGreaterThan(beforeRapid);rapid={cycles:3,beforeRecords:beforeRapid,afterRecords:await records()};
  expect(await worker.evaluate(()=>(self as any).__nativeFootprintSocket.maxPhysical)).toBe(1);
  await page.evaluate(()=>(window as any).__nativeFootprintProbe.release());
 }else{await page.evaluate(()=>(window as any).__nativeFootprintProbe.release());await page.getByRole('button',{name:'Close Trade Ticker · ETH',exact:true}).click();}
 await expect.poll(()=>worker.evaluate(()=>(self as any).__nativeFootprintSocket.closed)).toBe(drain?2:1);expect(historyRequests).toBe(0);
 const sockets=await worker.evaluate(()=>(self as any).__nativeFootprintSocket);expect(sockets.maxPhysical).toBe(1);
 await writeFile(`artifacts/lighter-native-footprint-worker-${drain?'drain-':''}${process.env.IQ_NATIVE_FOOTPRINT_STAGING==='1'?'staging':'public'}.json`,JSON.stringify({checkedAt:new Date().toISOString(),origin:new URL(page.url()).origin,publicOnly:true,fixture:false,scope:'worker API, not chart UI qualification',historyRequests,sockets,rapid,observation},null,2)+'\n');
});
