import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,chmod,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readPrivateConfiguration} from './private-configuration.mjs';
test('service configuration requires private owned bounded regular bytes',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'iq-private-config-')),path=join(dir,'config.json');
 try{
  await writeFile(path,'{"accounts":[]}',{mode:0o600});assert.deepEqual(await readPrivateConfiguration(path),{accounts:[]});
  await chmod(path,0o644);await assert.rejects(readPrivateConfiguration(path),/private regular/);
  await chmod(path,0o600);await symlink(path,join(dir,'alias'));await assert.rejects(readPrivateConfiguration(join(dir,'alias')));
  await assert.rejects(readPrivateConfiguration(dir),/private regular/);
  await assert.rejects(readPrivateConfiguration('relative.json'),/absolute/);
  await writeFile(path,' '.repeat(256*1024+1));await assert.rejects(readPrivateConfiguration(path),/256 KiB/);
  await writeFile(path,'not json');await assert.rejects(readPrivateConfiguration(path),SyntaxError);
 }finally{await rm(dir,{recursive:true,force:true});}
});
