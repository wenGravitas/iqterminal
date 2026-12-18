// Instrument a disposable fixture build only. Never run on a served release.
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=process.argv[2];
assert(dir && dir.endsWith('/dist/assets') && !dir.includes('releases/'));
const candidates=[];
for(const name of await readdir(dir)){
 if(!/^worker-.*\.js$/.test(name))continue;
 const path=join(dir,name),source=await readFile(path,'utf8');
 if(source.includes('initFixture'))candidates.push({path,source});
}
assert.equal(candidates.length,1);
const {path,source}=candidates[0];
assert(!source.includes('fixtureSentAt'));
function stamp(){
 const now=()=>performance.timeOrigin+performance.now();
 const post=self.postMessage.bind(self);
 let received;
 self.addEventListener('message',({data})=>{
  if(data.type==='subscribe')received=now();
 });
 self.postMessage=(data,...args)=>{
  if(data.type==='snapshot')data={...data,fixtureSentAt:now(),fixtureReceivedAt:received};
  return post(data,...args);
 };
}
await writeFile(path,'('+stamp.toString()+')();\n'+source);
