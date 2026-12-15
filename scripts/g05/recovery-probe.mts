// Run only on an isolated copy prepared from the wide trial. This process
// deliberately kills itself. Never load these hooks into a running service.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';

const [server,wide,copy,point]=process.argv.slice(2);
assert(copy && point && resolve(copy)!==resolve(wide));
const json=async(path:string)=>JSON.parse(await fs.readFile(path,'utf8'));
const receipt=await json(wide+'/create.json'), pin=await json(wide+'/pin.json');
const domain=await json(wide+'/domain.json');
const {maintain,commonPresets}=await import(server+'/src/products/producer-registry.ts');
const {committedReader}=await import(server+'/src/products/committed-reader.ts');
const {key}=commonPresets[0];
let chunk=256;
const readCommitted=committedReader(domain.market,domain.epoch,domain.anchorFrom,
 async()=>({epoch:domain.epoch,pin}),async()=>{
  assert(++chunk<=260);
  return JSON.parse(gunzipSync(await fs.readFile(wide+'/r'+chunk+'.gz')).toString());
 });
const registry=await maintain(copy,{...domain,readCommitted},[key],{
 days:1,recoverableDays:1,reserveBytes:50*1024**3,bytes:51*1024**2
});
const snapshot=()=>registry.snapshot(key)(domain.anchorFrom,pin.last.timeMs+1,32);
const initial=await snapshot();
const recovery=point==='recover';
assert.equal(initial.revision,recovery && process.argv[6]==='published'?65:64);
assert.equal(initial.sourceCut,receipt.cursor-(65-initial.revision)*8000);
if(!recovery){
 const open=fs.open,link=fs.link;
 let index=0,kind='';
 const hit=(stage:string)=>{
  if(point!==kind+'-'+stage)return;
  process.kill(process.pid,'SIGKILL');
 };
 fs.open=async(...args)=>{
  const file=await open(...args);
  if(args[1]==='wx'){
   index++;
   kind=index===1?'data':index===4?'manifest':index===5?'commit':'other';
   const write=file.writeFile.bind(file);
   file.writeFile=async(data:Buffer)=>{
    hit('before');
    if(point===kind+'-partial'){
     await write(data.subarray(0,data.length>>1));
     hit('partial');
    }
    await write(data);
    hit('written');
   };
  }
  if(args[1]==='wx'||args[0]===copy+'/formation-v1-'+receipt.product){
   const sync=file.sync.bind(file);
   file.sync=async()=>{
    await sync();
    hit(args[1]==='wx'?'synced':'durable');
   };
  }
  return file;
 };
 fs.link=async(temp,path)=>{
  if(kind==='commit')assert.equal(path,copy+'/formation-v1-'+receipt.product+'/commit-65');
  if(kind==='manifest')assert.equal(path,copy+'/formation-v1-'+receipt.product+'/object-'+receipt.manifest);
  await link(temp,path);
  hit('linked');
 };
 syncBuiltinESMExports();
}
if(initial.revision===64)await registry.tick(4);
assert(recovery,'missed interruption');
const end=await snapshot();
assert.equal(end.manifestHash,receipt.manifest);
assert.equal(end.sourceCut,receipt.cursor);
assert.equal(chunk,initial.revision===64?260:256);
console.log(JSON.stringify({reopened:initial.revision,final:end.revision,replayed:(chunk-256)*2000}));
