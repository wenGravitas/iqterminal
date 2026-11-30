import {LocalAccountSessions} from './local-account-session.mjs';
const MAX_BODY=16*1024;
function json(response,status,body,cookie){if(response.destroyed)return;const bytes=Buffer.from(JSON.stringify(body));response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Length':bytes.length,...(cookie?{'Set-Cookie':cookie}:{})});response.end(bytes);}
function readJson(request,signal){return new Promise((resolve,reject)=>{
 const chunks=[];let length=0,done=false;
 const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);request.off('data',data);request.off('end',end);request.off('aborted',aborted);request.off('error',aborted);signal.removeEventListener('abort',cancelled);for(const chunk of chunks)chunk.fill(0);error?reject(error):resolve(value);};
 const aborted=()=>finish(Error('Account request interrupted'));
 const cancelled=()=>{finish(Error('Account request cancelled'));request.destroy();};
 const data=chunk=>{length+=chunk.length;if(length>MAX_BODY){finish(Error('Account request exceeds body bound'));request.destroy();}else chunks.push(Buffer.from(chunk));};
 const end=()=>{try{const bytes=Buffer.concat(chunks);let body;try{body=JSON.parse(bytes.toString('utf8'));}finally{bytes.fill(0);}if(!body||typeof body!=='object'||Array.isArray(body))throw Error();finish(null,body);}catch{finish(Error('Invalid account request'));}};
 const timer=setTimeout(cancelled,3000);request.on('data',data);request.once('end',end);request.once('aborted',aborted);request.once('error',aborted);signal.addEventListener('abort',cancelled,{once:true});
 if(signal.aborted)cancelled();else if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers['content-type']??'')||!Number.isSafeInteger(Number(request.headers['content-length']??0))||Number(request.headers['content-length']??0)>MAX_BODY){finish(Error('Invalid account body headers'));request.destroy();}
 });}
/** Installed local application only. No generic proxy, signing, mutation or
 * configuration route. Existing-key import is available only to an unlocked, paired local application. */
export class LocalAccountGateway{
 #sessions;#active=new Set();#closing=false;#closePromise;#vaultBusy=false;#expiring=false;#expiryWork;#expiryError=false;
 constructor({origin,vault,beforeLock=async()=>{},afterUnlock=async()=>{},accounts=()=>null,readAccounts=async()=>{throw Error();},readEvents=async()=>{throw Error();},now=Date.now}){this.#sessions=new LocalAccountSessions(origin,{now,onExpired:()=>{if(!this.#sessions.hasSessions)this.#expireVault();}});this.vault=vault;this.beforeLock=beforeLock;this.afterUnlock=afterUnlock;this.accounts=accounts;this.readAccounts=readAccounts;this.readEvents=readEvents;}
 handle=(request,response,url)=>{
  const run=this.#handle(request,response,url);this.#active.add(run);void run.then(()=>this.#active.delete(run),()=>this.#active.delete(run));return run;
 };
 async #handle(request,response,url){
  if(this.#closing)return json(response,503,{error:'Local accounts are shutting down. Reconnect when IQ is ready.'});
  if(this.#expiring||this.#expiryError)return json(response,409,{error:'Local account session expired. Wait for the vault to lock, then unlock your accounts again.'});
  if(this.#active.size>=4)return json(response,429,{error:'An account operation is already in progress. Wait and retry.'});
  try{this.#sessions.boundary(request,{mutation:request.method!=='GET'});}catch{return json(response,403,{error:'Open the installed local IQ application to connect accounts.'});}
  const eventRequest=url.pathname==='/local-account/account-events'&&request.method==='GET';
  if(url.search&&!eventRequest)return json(response,400,{error:'Account requests do not accept URL parameters.'});
  const path=url.pathname,method=request.method;
  if(path==='/local-account/health'&&method==='GET'){try{const vault=await this.vault.status();return json(response,200,{service:'iqterminal-local-accounts',version:1,executionEnabled:false,vaultUnlocked:vault.unlocked,vaultExists:vault.exists});}catch{return json(response,503,{error:'The local vault requires attention before account setup.'});}}
  const pairing=path==='/local-account/session'&&method==='POST';let session;
  if(!pairing)try{session=this.#sessions.authenticate(request,{mutation:method!=='GET'});}catch{return json(response,401,{error:'Reconnect the local IQ account session.'});}
  if(path==='/local-account/session'&&method==='DELETE'){return json(response,200,{disconnected:true},this.#sessions.revoke(request));}
  if(path==='/local-account/vault'&&method==='GET'){try{return json(response,200,await this.vault.status(),session.cookie);}catch{return json(response,503,{error:'The local vault requires attention before account setup.'});}}
  if(eventRequest){const cursor=url.searchParams.get('cursor');if(url.searchParams.size!==1||cursor===null||cursor.length>100||!/^[a-zA-Z0-9:-]*$/.test(cursor))return json(response,400,{error:'Invalid account event cursor.'});if(this.#events.size>=2||this.#vaultBusy||!this.vault.unlocked)return json(response,409,{error:'Account event connection is unavailable or busy.'});const abort=new AbortController(),cancel=()=>abort.abort();this.#events.add(abort);response.once('close',cancel);try{return json(response,200,await this.readEvents(cursor,abort.signal),session.cookie);}catch{return json(response,409,{error:'Account event connection changed. Reconnect local accounts.'});}finally{response.off('close',cancel);this.#events.delete(abort);}}
  if(path==='/local-account/account-data'&&method==='GET'){try{if(this.#vaultBusy||!this.vault.unlocked)throw Error();return json(response,200,await this.readAccounts(),session.cookie);}catch{return json(response,409,{error:'Authenticated account data is unavailable. Unlock or reconnect its saved connection.'});}}
  if(path==='/local-account/accounts'&&method==='GET'){try{if(this.#vaultBusy||!this.vault.unlocked)throw Error();const manager=this.accounts();if(!manager)throw Error();return json(response,200,{accounts:await manager.list(),executionEnabled:false},session.cookie);}catch{return json(response,409,{error:'Unlock local accounts before reconnecting.'});}}
  const accountAction=path.startsWith('/local-account/accounts/')?path.slice('/local-account/accounts/'.length):null;
  const allowedAccountAction=['keys','import','review','reconnect','rename','remove'].includes(accountAction);
  if(!pairing&&!allowedAccountAction&&!['/local-account/vault/create','/local-account/vault/unlock','/local-account/vault/lock'].includes(path)||method!=='POST')return json(response,404,{error:'Unknown local account action.'});
  const abort=new AbortController();this.#bodies.add(abort);let ownsVault=false;
  try{
   const body=await readJson(request,abort.signal);if(this.#closing)return json(response,503,{error:'Local accounts are shutting down.'});
   if(pairing){if(Object.keys(body).length)return json(response,400,{error:'Invalid local pairing request.'});const paired=this.#sessions.pair(request);if(this.#expiring)return json(response,401,{error:'Local session expired; unlock your accounts again.'});return json(response,200,paired.body,paired.cookie);}
   if(allowedAccountAction){
    if(this.#vaultBusy||!this.vault.unlocked)return json(response,409,{error:'Unlock local accounts before connecting.'});
    const manager=this.accounts();if(!manager)return json(response,503,{error:'Local accounts are not ready. Reconnect and retry.'});
    const fields={keys:['accountIndex','environment','owner'],import:['accountIndex','apiKeyIndex','environment','name','owner','privateKey'],review:['id','review','revision'],reconnect:['id'],rename:['id','revision','name'],remove:['id','revision']}[accountAction];
    if(Object.keys(body).some(k=>!fields.includes(k)))return json(response,400,{error:'Invalid account connection request.'});
    try{let result;if(accountAction==='keys')result={keys:await manager.keys(body)};else if(accountAction==='import')result={account:await manager.importCredential(body)};else if(accountAction==='review')result={account:await manager.confirm(body.id,body.revision,body.review)};else if(accountAction==='rename')result={account:await manager.rename(body.id,body.revision,body.name)};else if(accountAction==='remove')result=await manager.remove(body.id,body.revision);else result={account:await manager.reconnect(body.id)};return json(response,200,{...result,executionEnabled:false},session.cookie);}
    catch{return json(response,409,{error:'Account connection did not complete. Review its saved status before retrying. Verify the account, dedicated key and finite market restrictions in Lighter.'});}
    finally{if(Object.hasOwn(body,'privateKey'))body.privateKey='';}
   }
   const lock=path==='/local-account/vault/lock';if(lock?Object.keys(body).length:Object.keys(body).join(',')!=='passphrase'||typeof body.passphrase!=='string')return json(response,400,{error:'Invalid vault request.'});
   if(this.#vaultBusy)return json(response,409,{error:'A vault operation is already in progress. Wait and retry.'});this.#vaultBusy=true;ownsVault=true;
   if(lock){await this.beforeLock();await this.vault.lock();this.#sessions.revokeAll();return json(response,200,{unlocked:false});}
   try{await(path.endsWith('/create')?this.vault.create(body.passphrase):this.vault.unlock(body.passphrase));}finally{body.passphrase='';}
   if(this.#closing)return json(response,503,{error:'Local accounts are shutting down.'});
   await this.afterUnlock();return json(response,200,{unlocked:true,executionEnabled:false},session.cookie);
  }catch{return json(response,409,{error:'Account vault operation did not complete. Check your passphrase or reconnect and retry.'});}
  finally{if(ownsVault)this.#vaultBusy=false;this.#bodies.delete(abort);}
 }
 #events=new Set();
 #expireVault(){if(this.#closing||this.#expiring)return;this.#expiring=true;for(const event of this.#events)event.abort();this.#expiryWork=Promise.resolve().then(async()=>{await Promise.allSettled([...this.#active]);this.#vaultBusy=true;try{await this.beforeLock();await this.vault.lock();this.#sessions.revokeAll();}catch{this.#expiryError=true;}finally{this.#vaultBusy=false;this.#expiring=false;}});}
 #bodies=new Set();
 close(){if(!this.#closePromise){this.#closing=true;this.#sessions.close();for(const abort of this.#bodies)abort.abort();for(const event of this.#events)event.abort();this.#closePromise=(async()=>{await Promise.allSettled([...this.#active]);await this.#expiryWork;await this.beforeLock();await this.vault.close();})();}return this.#closePromise;}
 diagnostics(){return{active:this.#active.size,bodies:this.#bodies.size,closing:this.#closing,sessions:this.#sessions.diagnostics().sessions};}
}
