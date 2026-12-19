// Fixed private staging profile. No model calls, credentials or scheduler service.
import {spawn} from 'node:child_process';
import {mkdir,rename,writeFile,statfs} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const markers={'chart-perf-2.liq':'liquidations','chart-perf-3.oi':'raw-open-interest',
 'chart-perf-4.net':'net-positioning','chart-perf-7.cvd':'cvd'};
const short=path=>path?.split('/').at(-1);

export function summarize(rows,release){
 if(rows.find(x=>x.release)?.release!==release)throw Error('release mismatch');
 const phases=rows.filter(x=>x.phase);
 const result={version:rows.find(x=>x.version)?.version,pan:rows.find(x=>x.panReadyMs)?.panReadyMs,
  issues:[],observations:{},refusals:[],probeUnavailable:rows.some(x=>x.workerProbeUnavailable)};
 for(const phase of ['open','settle','backfill','reload','live']){
  const point=phases.find(x=>x.phase===phase);
  if(!point||point.panels.length!==8||point.panels.some(p=>!p.visible||!p.ready))result.issues.push(phase+' readiness');
 }
 if(!result.pan)result.issues.push('missing pan');
 for(const p of phases){
  if(p.timedOut)result.issues.push(p.phase+' timeout');
  for(const [,path,status] of p.errors){
   if(status!==503||!path.startsWith('/market-data/'))result.issues.push(status?'HTTP '+status:'page error');
  }
  if(!['settle','live'].includes(p.phase))continue;
  const first=p.stats.first;
  const values={};
  for(const [key,name] of Object.entries(markers)){
   values[name]=first[key]??null;
   if(values[name]===null)result.issues.push(p.phase+' missing '+name);
  }
  result.observations[p.phase]={firstMs:values,heapMB:p.stats.heapMB,maxTaskMs:p.stats.maxTask,gapMs:p.stats.gapMax};
 }
 const generation=r=>r.phase==='reload'||r.phase==='live';
 const reads=rows.filter(x=>x.read).map(x=>x.read);
 const classified=rows.filter(x=>x.refusal).map(x=>x.refusal);
 for(const {failure,capacity} of rows.filter(x=>x.failure)){
  const route=short(failure.path);
  const index=classified.findIndex(x=>x.route===route);
  result.refusals.push({route,phase:failure.phase,kind:index<0?(capacity===true?'query':'unknown'):classified.splice(index,1)[0].kind});
 }
 // Work from completed reads for URL matches. An aborted request or a
 // changed polling window is never proof of same-URL recovery.
 result.retries=reads.filter(r=>r.status===503&&r.key!==undefined).map(r=>{
  const retry=reads.find(s=>s.key===r.key&&generation(s)===generation(r)&&s.start>=r.end&&s.status===200&&!s.failed);
  return {route:short(r.path),phase:r.phase,successAfterMs:retry?retry.end-r.end:null};
 });
 const errors503=phases.flatMap(p=>p.errors).filter(([,path,status])=>status===503&&path.startsWith('/market-data/')).length;
 if(errors503!==result.refusals.length)result.issues.push('incomplete refusal trace');
 result.requests=reads.length;
 result.failedReads=reads.filter(r=>r.failed).length;
 return result;
}

const range=values=>{
 const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
 if(!sorted.length)return '—';
 return [sorted[0],Math.round((sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2),sorted.at(-1)].join(' / ');
};
export function report(samples,release,state){
 const good=samples.filter(s=>s.result).map(s=>s.result);
 const refusals=good.flatMap(r=>r.refusals);
 const retries=good.flatMap(r=>r.retries);
 const routes=Object.values(markers);
 return ['# G08j overnight staging report','',state,'','Release `'+release+'`','',
  'Headless Chromium on the staging host. Each sample uses a fresh eight-chart profile, live history, pan, backfill, interval changes and reload. Times are milliseconds. Small samples have no tail percentile.','',
  `Completed ${good.length} of ${samples.length} attempts. ${good.filter(r=>!r.issues.length&&!r.refusals.length).length} had all readiness observations and no reported HTTP or page errors. ${refusals.length} market HTTP 503 responses. ${good.filter(r=>r.probeUnavailable).length} runs reported a worker probe failure.`,'',
  'First observations and pan readiness show minimum / median / maximum. Missing observations are listed per run. Indicator marks sample rendered content and cannot certify financial completeness.','',
  '| Study | Open | Reload | 503s | Later HTTP 200 on same URL / tracked 503s |','| --- | --- | --- | ---: | ---: |',
  ...routes.map(route=>{
   const times=phase=>range(good.map(r=>r.observations[phase]?.firstMs[route]));
   const matching=retries.filter(r=>r.route===route);
   return `| ${route} | ${times('settle')} | ${times('live')} | ${refusals.filter(r=>r.route===route).length} | ${matching.filter(r=>r.successAfterMs!==null).length} / ${matching.length} |`;
  }),'',
  'Pan readiness '+range(good.map(r=>r.pan))+'. A different polling URL may also restore a study. The JSON file retains per-run timing and failure counts. Heap samples are from separate sessions.','',
  '| Start UTC | Pan | Live heap MB | Max live task ms | Refusals | Issues |','| --- | ---: | ---: | ---: | --- | --- |',
  ...samples.map(({at,result:r,error})=>[at,r?.pan,r?.observations.live?.heapMB,r?.observations.live?.maxTaskMs,
   r?.refusals.map(f=>[f.phase,f.route,f.kind].join(' ')).join(', '),error??r?.issues.join(', ')].map(v=>v||v===0?v:'—').join(' | ')),
  ''].join('\n');
}

function measure(){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['scripts/g08/run.mjs','eight','full'],{
   detached:true,stdio:['ignore','pipe','ignore'],
   env:{...process.env,G08_LOCAL:'0',IQ_G02_PI_LOCAL:'0',G08_TRACE:'1',G08_PAN:'1',G08_CAPACITY:'1'}});
  let output='',failure;
  const stop=reason=>{
   failure=reason;
   if(child.pid)try{process.kill(-child.pid,'SIGKILL');}catch{}
  };
  const timer=setTimeout(()=>stop('timeout'),100000);
  child.stdout.setEncoding('utf8').on('data',chunk=>{
   if(failure)return;
   output+=chunk;
   if(output.length>2_000_000)stop('output budget');
  });
  child.on('error',()=>{failure='launch failure';});
  child.on('close',code=>{
   clearTimeout(timer);
   if(failure||code)return reject(Error(failure??'browser failure'));
   try{resolve(output.trim().split('\n').map(line=>JSON.parse(line)));}
   catch{reject(Error('incomplete trace'));}
  });
 });
}

async function main(){
 const [dir,release,countArg]=process.argv.slice(2);
 const count=Number(countArg);
 if(!dir||!/^([a-f0-9]{40}-){2}diag$/.test(release)||!Number.isInteger(count)||count<1||count>26)
  throw Error('Expected new directory, pinned private diagnostic release and 1–26 samples');
 await mkdir(dir,{mode:0o700});
 const samples=[];
 async function save(state){
  for(const [file,body] of [['samples.json',JSON.stringify({release,state,samples},null,2)+'\n'],['morning.md',report(samples,release,state)]]){
   const path=join(dir,file);
   await writeFile(path+'.tmp',body,{mode:0o600});
   await rename(path+'.tmp',path);
  }
 }
 const start=performance.now();
 await save('Starting');
 let adverse=0;
 for(let i=0;i<count;i++){
  await sleep(Math.max(0,start+i*1800000-performance.now()));
  if(performance.now()-start-i*1800000>120000)return save('Stopped after a missed interval');
  const space=await statfs(dir);
  if(space.bavail*space.bsize<50*1024**3)return save('Stopped at 50 GiB free-space floor');
  const sample={at:new Date().toISOString()};
  try{
   const response=await fetch('https://sd-fn-01.tailc14e8b.ts.net:8443/__staging/release.json',{signal:AbortSignal.timeout(10000),redirect:'error'});
   if(!response.ok)throw Error('release unavailable');
   if((await response.json()).release.releaseId!==release)return save('Stopped after release change');
   sample.result=summarize(await measure(),release);
  }catch(error){
   sample.error=['browser failure','timeout','launch failure','output budget','incomplete trace','release mismatch'].includes(error.message)?error.message:'check failed';
  }
  samples.push(sample);
  adverse=sample.error||sample.result.issues.length||sample.result.refusals.length>=4?adverse+1:0;
  if(adverse>=2||sample.error==='release mismatch'||sample.result?.refusals.length>=8)
   return save('Stopped early after errors or repeated pressure');
  await save(i+1===count?'Finished':`Running · ${i+1} of ${count} attempts recorded`);
 }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
