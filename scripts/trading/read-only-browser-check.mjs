/** Explicit fixture adapter; exercises Chromium's real loopback CORS boundary. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStagingStaticServer,stagingUpstreams} from '../staging-static-server.mjs';
import {chromium} from '@playwright/test';
import {createLighterReadOnlyService} from './testnet-service.mjs';
import {rehearsalAccounts,simulatedSnapshot} from '../../src/trading/foundation/simulator.ts';
const directory=await mkdtemp(join(tmpdir(),'iq-read-browser-'));
const compiled=process.env.IQ_READ_BROWSER_COMPILED==='1';
await writeFile(join(directory,'release.json'),JSON.stringify({fixture:true,source:'local-candidate-check'}));
const web=compiled?createStagingStaticServer({staticRoot:'dist',releaseFile:join(directory,'release.json'),routes:[],upstreams:stagingUpstreams('pi')}):createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Isolated service boundary check</title>');});
let service,browser,mutations=0;
const timings={},cpuStart=process.cpuUsage(),probeStart=performance.now();
try{
 await new Promise(resolve=>web.listen(compiled?4173:0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${web.address().port}`;
 const account={...rehearsalAccounts()[2],environment:'mainnet',mode:'read-only'};
 const token='explicit-fixture-browser-boundary-token';
 service=await createLighterReadOnlyService({configuration:{accounts:[account],credentialEnvs:{[account.id]:'FIXTURE_ONLY'}},token,origin,port:compiled?8790:19947,ledgerPath:join(directory,'ledger.json'),ownershipDirectory:join(directory,'owners'),adapterFactory:()=>({verifyCredential:async()=>({accountIndex:account.identity.accountIndex,apiKeyIndex:account.identity.apiKeyIndex,verifiedAt:Date.now(),validUntil:0,marketIds:[0,1],series:[],allowedIps:[]}),readAccount:async()=>({...simulatedSnapshot(account,Date.now()),permission:'read-only',fillsComplete:false}),submit:async()=>{mutations++;},dispose(){}})});
 const endpoint=`http://127.0.0.1:${service.server.address().port}`;
 browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--ozone-platform=headless']});
 const page=await browser.newPage();await page.goto(origin);
 if(compiled){
  await page.locator('button#trading-accounts').click();
  await page.getByText('Lighter authenticated account reads',{exact:true}).click();
  await page.getByLabel('Lighter read-only service token',{exact:true}).fill(token);
  timings.connectStart=performance.now();
  await page.getByRole('button',{name:'Connect Lighter account reads',exact:true}).click();
  await page.getByText('Authenticated Lighter mainnet reads connected · ticket execution remains locked',{exact:true}).waitFor({timeout:10000}).catch(async error=>{console.error(await page.locator('.tf-service').allTextContents());throw error;});
 timings.initialConnectMs=performance.now()-timings.connectStart;delete timings.connectStart;
 }
 const result=await page.evaluate(async({endpoint,token})=>{
  const request=(path,method='GET',auth=token)=>fetch(endpoint+path,{method,headers:{Authorization:`Bearer ${auth}`,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})});
  const read=await request('/v1/accounts');const data=await read.json();
  return {status:read.status,environment:data.environment,enabled:data.executionEnabled,permission:data.accounts[0].snapshot.permission,unauthorized:(await request('/v1/accounts','GET','wrong')).status,mutation:(await request('/v1/commands','POST')).status};
 },{endpoint,token});
 assert.deepEqual(result,{status:200,environment:'mainnet',enabled:false,permission:'read-only',unauthorized:403,mutation:403});
 await page.goto(origin.replace('127.0.0.1','localhost'));
 assert.equal(await page.evaluate(async endpoint=>{try{await fetch(endpoint+'/v1/accounts',{headers:{Authorization:'Bearer explicit-fixture-browser-boundary-token'}});return false;}catch{return true;}},endpoint),true);
 if(compiled){
  await page.goto(origin);
  await page.waitForTimeout(1000); // Allow persisted Dockview layout restoration before opening its panel.
  const stored=await page.evaluate(()=>JSON.stringify({...localStorage}));
  assert.equal(stored.includes(token),false,'Session bearer must never persist in browser storage');
  await page.locator('button#trading-accounts').click();
  await page.getByText('Lighter authenticated account reads',{exact:true}).click();
  const input=page.getByLabel('Lighter read-only service token',{exact:true});
  assert.equal(await input.inputValue(),'','Reload must not restore an authenticated token');
  await input.fill(token);
  const reconnectStart=performance.now();
  await page.getByRole('button',{name:'Connect Lighter account reads',exact:true}).click();
  await page.getByText('Authenticated Lighter mainnet reads connected · ticket execution remains locked',{exact:true}).waitFor();
  timings.reconnectMs=performance.now()-reconnectStart;
  const disconnectStart=performance.now();
  await page.getByRole('button',{name:'Disconnect Lighter account reads',exact:true}).click();
  await page.getByText('Local authenticated reads disconnected. Existing venue orders are unchanged.',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),'');timings.disconnectMs=performance.now()-disconnectStart;
 }
 assert.equal(mutations,0);
 const evidence={fixture:true,compiledUI:compiled,platform:'Pi ARM64 headless Chromium; fixture adapter; no venue latency',browser:browser.version(),...result,wrongOriginBlocked:true,mutations,timings,totalMs:performance.now()-probeStart,hostProcessCpuMicros:process.cpuUsage(cpuStart),hostProcessMemory:process.memoryUsage()};
 if(process.env.IQ_READ_BROWSER_EVIDENCE)await writeFile(process.env.IQ_READ_BROWSER_EVIDENCE,JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await browser?.close();await service?.close();await new Promise(resolve=>web.close(resolve));await rm(directory,{recursive:true,force:true});}
