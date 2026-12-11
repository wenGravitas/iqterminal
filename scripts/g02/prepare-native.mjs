/** Separately authorized bounded preparation; never presented as a warm baseline. */
import {chromium} from '@playwright/test';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {verifyPiForeground,focusPiOwnedWindow} from './pi-foreground.mjs';
if(process.argv[2]!=='--authorized-preparation')throw Error('Explicit native preparation authorization required');
const manifest=JSON.parse(await readFile(process.argv[3])),out=process.argv[4];await mkdir(out,{recursive:true});
const storage=await readFile(manifest.storageStatePath);if(createHash('sha256').update(storage).digest('hex')!==manifest.storageStateSha256)throw Error('Preparation workspace changed');
const browser=await chromium.connectOverCDP(manifest.browserCdp),context=browser.contexts()[0],pages=context.pages();if(pages.length!==1||pages[0].url()!=='about:blank')throw Error('Owned empty browser required');
const page=pages[0];manifest.viewport=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));await page.evaluate(()=>document.title='IQTerminal-G02-Recorder');await page.bringToFront();const foreground=await focusPiOwnedWindow();let count=0,stopped=false,snapshot;const requests=[];
await page.route('**/market-data/**',async route=>{if(stopped||++count>64){await route.abort();return;}requests.push(new URL(route.request().url()).pathname);await route.continue();});
await page.addInitScript(({origins})=>{for(const origin of origins)if(location.origin===origin.origin)for(const item of origin.localStorage)localStorage.setItem(item.name,item.value);},JSON.parse(storage));
const start=performance.now();try{
 await page.goto(manifest.route,{waitUntil:'domcontentloaded',timeout:15000});
 while(performance.now()-start<45000&&count<=64){
  snapshot=await page.evaluate(id=>window.__terminal?.historyTrace.nativePresence(id),manifest.panelId);
  if(snapshot?.inventory?.state==='live'&&snapshot.inventory.coverage?.state==='ready'&&snapshot.inventory.objects.filter(o=>o.closed).length>=30)break;
  await page.waitForTimeout(500);
 }
 stopped=true;const elapsedMs=performance.now()-start;await page.unroute('**/market-data/**');
 await writeFile(join(out,'preparation.json'),JSON.stringify({version:1,phase:'authorized-preparation-not-baseline',foreground,elapsedMs,limitMs:45000,maxMarketDataRequests:64,requestCount:count,requests,snapshot},null,2));
 if(!snapshot?.inventory||snapshot.inventory.state!=='live'||snapshot.inventory.coverage?.state!=='ready'||count>64)throw Error('Native preparation did not obtain qualified resident objects within budget');
 const i=snapshot.inventory,closed=i.objects.filter(o=>o.closed&&o.id>=i.coverage.from&&o.id+60000<=i.coverage.to);let selected=[];
 for(const object of closed){if(selected.length&&object.id!==selected.at(-1).id+60000)selected=[];selected.push(object);if(selected.length===30)break;}
 if(selected.length<30)throw Error('No contiguous prepared native window');
 manifest.action='native-resident';manifest.cacheClass='resident-warm';manifest.case='native-prepared-foreground';manifest.target={from:selected[0].id,to:selected.at(-1).id+60000,nativeGeneration:i.generation,nativeSource:i.source,nativeObjectsSha256:createHash('sha256').update(JSON.stringify(selected)).digest('hex')};manifest.limits={durationMs:20000,maxHistoryRequests:64,maxNewProducts:0};
 await writeFile(join(out,'manifest.json'),JSON.stringify(manifest,null,2));
}catch(error){await page.close();throw error;}finally{await browser.close();}
