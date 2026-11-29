import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readdir,rm,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {acquireExecutionOwnership} from './execution-ownership.mjs';
import {rehearsalAccounts} from '../../src/trading/foundation/simulator.ts';
const account={...rehearsalAccounts()[2],mode:'read-only'};
async function fixture(){const root=await mkdtemp(join(tmpdir(),'iq-ownership-'));return {root,owners:join(root,'owners'),ledger:join(root,'ledger.json'),close:()=>rm(root,{recursive:true,force:true})};}
test('different ledgers, display names and key indices cannot create concurrent account owners',async()=>{
 const f=await fixture();let release;
 try{release=await acquireExecutionOwnership([account],f.ledger,f.owners);
  for(const change of [{id:'renamed',name:'Another'},{identity:{...account.identity,apiKeyIndex:3}}])await assert.rejects(acquireExecutionOwnership([{...account,...change}],join(f.root,'other.json'),f.owners),/already owned/);
  await Promise.all([release(),release()]);release=null;
  assert.equal((await readdir(f.owners)).filter(p=>p.endsWith('.lock')).length,0);
 }finally{await release?.();await f.close();}
});
test('ledger identity persists through restart and is isolated by environment',async()=>{
 const f=await fixture();let release;
 try{release=await acquireExecutionOwnership([account],f.ledger,f.owners);await release();release=null;
  await assert.rejects(acquireExecutionOwnership([account],join(f.root,'replacement.json'),f.owners),/bound to another intent ledger/);
  release=await acquireExecutionOwnership([account],f.ledger,f.owners);await release();
  release=await acquireExecutionOwnership([{...account,environment:'mainnet'}],join(f.root,'mainnet.json'),f.owners);
 }finally{await release?.();await f.close();}
});
test('partial acquisition releases only its own locks and leaves the incumbent owner intact',async()=>{
 const f=await fixture();let release;
 try{release=await acquireExecutionOwnership([account],f.ledger,f.owners);
  const other={...account,id:'second',identity:{...account.identity,accountIndex:0}};
  await assert.rejects(acquireExecutionOwnership([other,account],f.ledger,f.owners),/already owned/);
  assert.equal((await readdir(f.owners)).filter(p=>p.endsWith('.lock')).length,2);
 }finally{await release?.();await f.close();}
});
test('refuses broad directory permissions and never removes a replaced lock',async()=>{
 const f=await fixture();let release;
 try{await mkdir(f.owners,{mode:0o755});await assert.rejects(acquireExecutionOwnership([account],f.ledger,f.owners),/private/);await rm(f.owners,{recursive:true});
  release=await acquireExecutionOwnership([account],f.ledger,f.owners);const path=join(f.owners,(await readdir(f.owners)).find(p=>p.endsWith('.lock')));
  await unlink(path);await writeFile(path,'replacement',{mode:0o600});await assert.rejects(release(),/operator review/);release=null;
  assert.ok((await readdir(f.owners)).some(p=>join(f.owners,p)===path));
 }finally{if(release)await release().catch(()=>{});await f.close();}
});
