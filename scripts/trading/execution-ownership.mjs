import {mkdir,open,readFile,lstat,unlink,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {accountScope,credentialScope} from '../../src/trading/foundation/domain.ts';
export const ownershipDirectory=join(homedir(),'.local','state','iqterminal','execution-owners');
/** Account and credential ownership is independent of display names and ledger filenames.
 * Stale locks and ledger migrations require explicit operator recovery; never steal them. */
export async function acquireExecutionOwnership(accounts,ledgerPath,directory=ownershipDirectory){
 await mkdir(directory,{recursive:true,mode:0o700});
 const info=await lstat(directory);
 if(!info.isDirectory()||info.isSymbolicLink()||(info.mode&0o077)!==0||(process.getuid&&info.uid!==process.getuid()))throw Error('Execution ownership directory must be private and owned by this user');
 const ledger=join(await realpath(dirname(ledgerPath)),basename(ledgerPath));
 const scopes=[...new Set(accounts.flatMap(account=>[`account:${accountScope(account)}`,`credential:${credentialScope(account)}`]))].sort();
 const held=[];
 let releasePromise;
 const release=()=>releasePromise??=(async()=>{
  const errors=[];
  for(const item of held.reverse()){
   try{const current=await lstat(item.path);if(current.ino!==item.stat.ino||current.dev!==item.stat.dev)throw Error('Execution ownership lock changed; refusing to remove it');await unlink(item.path);}catch(error){errors.push(error);}finally{await item.file.close();}
  }
  if(errors.length)throw new AggregateError(errors,'Execution ownership cleanup requires operator review');
 })();
 try{
  for(const scope of scopes){
   const stem=join(directory,createHash('sha256').update(scope).digest('hex')),path=stem+'.lock';
   let file;try{file=await open(path,'wx',0o600);}catch(error){if(error.code==='EEXIST')throw Error('Execution account or credential already owned; inspect the existing service or stale lock before recovery');throw error;}
   held.push({path,file,stat:await file.stat()});await file.writeFile(JSON.stringify({version:1,pid:process.pid}));await file.sync();
   const bindingPath=stem+'.json';let binding;
   try{binding=JSON.parse(await readFile(bindingPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
   if(binding){if(binding.version!==1||binding.scope!==scope||binding.ledger!==ledger)throw Error('Execution identity is bound to another intent ledger; explicit reconciled migration required');}
   else{
    const bindingFile=await open(bindingPath,'wx',0o600);
    try{await bindingFile.writeFile(JSON.stringify({version:1,scope,ledger}));await bindingFile.sync();}finally{await bindingFile.close();}
    const parent=await open(directory,'r');try{await parent.sync();}finally{await parent.close();}
   }
  }
  return release;
 }catch(error){try{await release();}catch(cleanup){throw new AggregateError([error,cleanup],'Execution ownership acquisition and cleanup failed');}throw error;}
}
