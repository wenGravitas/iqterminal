const {chromium,expect}=require('/home/daz/workarea/iqterminal/node_modules/@playwright/test');
const fs=require('node:fs');const crypto=require('node:crypto');const assert=require('node:assert/strict');
const base='http://127.0.0.1:4185',expected='2488f8958dbf11203ad7a363cf8b880c0050105f-f95cafa16577733c2bebdb79c93699e9896f563d';
const plan={source:'genuine retained Binance perpetual BTCUSDT',preset:'TR 12–8 ticks',windowMs:900000,browserDeadlineMs:120000,maxMaterializerRecords:250000,maxRawOracleRecords:3000,maxOracleCandles:3,fixtures:false,diagnostics:false,note:'At most one TRev owner; incumbent 15s idle-work lease bounds work after browser closure. No cold historical paging or benchmark.'};fs.writeFileSync('/tmp/g01-acceptance-plan.json',JSON.stringify(plan,null,2));
(async()=>{let browser;const receipt={plan,startedAt:new Date().toISOString(),errors:[],responses:[],status:'running'};
try{
 const wrapper=await(await fetch(base+'/__staging/release.json')).json();const release=wrapper.release;assert.equal(release.releaseId,expected);assert.equal(release.configuration.diagnostics,false);receipt.release=release;
 for(const a of release.assets.sha256){const r=await fetch(base+'/'+a.path);assert.equal(r.status,200);const b=Buffer.from(await r.arrayBuffer());assert.equal(crypto.createHash('sha256').update(b).digest('hex'),a.sha256);}receipt.assetHashesVerified=release.assets.files;
 browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--ozone-platform=headless','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const id='chart-binance',layout={grid:{root:{type:'branch',data:[{type:'leaf',data:{views:[id],activeView:id,id:'1'},size:1366}],size:700},width:1366,height:700,orientation:'HORIZONTAL'},panels:{[id]:{id,contentComponent:'candle',tabComponent:'compact-chart',title:'Candles',params:{venue:'binance',market:'perpetual',interval:'1m',type:'candle',studies:[]},minimumHeight:140,minimumWidth:220}},activeGroup:'1'};
 const context=await browser.newContext({viewport:{width:1366,height:900},storageState:{cookies:[],origins:[{origin:base,localStorage:[{name:'basis.layout.v1',value:JSON.stringify({version:5,layout})},{name:'iqterminal:object-tree-sidebar:v1:'+id,value:JSON.stringify({version:1,width:280,collapsed:true})}]}]}});
 const page=await context.newPage();page.on('pageerror',e=>receipt.errors.push(e.message));const frames=[];const pending=[];
 page.on('response',r=>{if(r.url().includes('/v2/history/aggregation?')){const u=new URL(r.url());const task=r.json().then(body=>{receipt.responses.push({url:r.url(),status:r.status(),detail:u.searchParams.get('detail'),wire:u.searchParams.get('wireVersion'),state:body.frame?.state??body.state,candles:body.frame?.candles?.length??body.candles?.length??0,error:body.error});if(r.ok())frames.push({url:r.url(),body});}).catch(()=>{});pending.push(task);}});
 const deadline=Date.now()+plan.browserDeadlineMs;const guard=setInterval(async()=>{try{const h=await(await fetch('http://127.0.0.1:18788/health')).json();if(Date.now()>deadline||h.aggregation.records>plan.maxMaterializerRecords){receipt.abortReason='acceptance work ceiling reached';await context.close();}}catch{}},1000);
 try{
 await page.goto(base,{waitUntil:'domcontentloaded'});receipt.diagnosticGlobalPresent=await page.evaluate(()=>!!window.__terminal);assert.equal(receipt.diagnosticGlobalPresent,false);
 const panel=page.locator('.candle-panel').first();await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toBeVisible({timeout:20000});await panel.getByRole('button',{name:'Choose interval',exact:true}).click();
 const preset=page.getByRole('dialog',{name:'Candle interval',exact:true}).getByRole('button',{name:'Select TR 12–8',exact:true});await expect(preset).toBeEnabled({timeout:15000});await preset.click();
 await expect.poll(()=>frames.some(x=>x.body.version===6&&x.body.frame?.candles?.length>0),{timeout:60000}).toBe(true);
 await panel.getByRole('button',{name:'Indicators',exact:true}).click();await panel.getByRole('button',{name:'Add Daily VWAP',exact:true}).click();await panel.locator('.indicator-picker').getByRole('button',{name:'Done',exact:true}).click();
 await expect.poll(()=>frames.some(x=>x.body.frame?.detail==='session-vwap'&&x.body.frame?.candles?.length>0),{timeout:45000}).toBe(true);
 await expect(panel.getByRole('button',{name:'Daily VWAP settings',exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'Choose interval',exact:true})).toContainText('TR 12–8');
 receipt.canvasCount=await panel.locator('canvas').count();assert.ok(receipt.canvasCount>0);await page.screenshot({path:'/tmp/g01-staging-browser.png'});await Promise.allSettled(pending);
 receipt.candleFrame=frames.findLast(x=>x.body.frame?.detail==='candles'&&x.body.frame?.candles?.length>0);receipt.vwapFrame=frames.findLast(x=>x.body.frame?.detail==='session-vwap'&&x.body.frame?.candles?.length>0);
 assert.equal(receipt.vwapFrame.body.version,6);assert.ok(receipt.vwapFrame.body.frame.sessionVwap);assert.equal(receipt.vwapFrame.body.frame.sessionVwap.session.partial,true);assert.equal(receipt.errors.length,0);receipt.status='passed';
 }finally{clearInterval(guard);await context.close();}
}catch(e){receipt.status='failed';receipt.failure=e.stack;process.exitCode=1;}
finally{if(browser)await browser.close();receipt.finishedAt=new Date().toISOString();fs.writeFileSync('/tmp/g01-staging-browser.json',JSON.stringify(receipt,null,2));console.log(JSON.stringify({status:receipt.status,assetHashesVerified:receipt.assetHashesVerified,errors:receipt.errors,responses:receipt.responses.slice(-8),failure:receipt.failure}));}
})();
