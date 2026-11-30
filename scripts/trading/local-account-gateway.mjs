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
 * configuration route. Credential provisioning is deliberately not wired yet. */
export class LocalAccountGateway{
 #sessions;#active=new Set();#closing=false;#closePromise;
 constructor({origin,vault,beforeLock=async()=>{},afterUnlock=async()=>{}}){this.#sessions=new LocalAccountSessions(origin);this.vault=vault;this.beforeLock=beforeLock;this.afterUnlock=afterUnlock;}
 handle=(request,response,url)=>{
  const run=this.#handle(request,response,url);this.#active.add(run);void run.then(()=>this.#active.delete(run),()=>this.#active.delete(run));return run;
 };
 async #handle(request,response,url){
  if(this.#closing)return json(response,503,{error:'Local accounts are shutting down. Reconnect when IQ is ready.'});
  if(this.#active.size>=4)return json(response,429,{error:'An account operation is already in progress. Wait and retry.'});
  try{this.#sessions.boundary(request,{mutation:request.method!=='GET'});}catch{return json(response,403,{error:'Open the installed local IQ application to connect accounts.'});}
  if(url.search)return json(response,400,{error:'Account requests do not accept URL parameters.'});
  const path=url.pathname,method=request.method;
  if(path==='/local-account/health'&&method==='GET')return json(response,200,{service:'iqterminal-local-accounts',version:1,executionEnabled:false,vaultUnlocked:this.vault.unlocked});
  const pairing=path==='/local-account/session'&&method==='POST';let session;
  if(!pairing)try{session=this.#sessions.authenticate(request,{mutation:method!=='GET'});}catch{return json(response,401,{error:'Reconnect the local IQ account session.'});}
  if(path==='/local-account/session'&&method==='DELETE'){return json(response,200,{disconnected:true},this.#sessions.revoke(request));}
  if(path==='/local-account/vault'&&method==='GET')return json(response,200,{unlocked:this.vault.unlocked},session.cookie);
  if(!pairing&&!['/local-account/vault/create','/local-account/vault/unlock','/local-account/vault/lock'].includes(path)||method!=='POST')return json(response,404,{error:'Unknown local account action.'});
  const abort=new AbortController();this.#bodies.add(abort);
  try{
   const body=await readJson(request,abort.signal);if(this.#closing)return json(response,503,{error:'Local accounts are shutting down.'});
   if(pairing){if(Object.keys(body).length)return json(response,400,{error:'Invalid local pairing request.'});const paired=this.#sessions.pair(request);return json(response,200,paired.body,paired.cookie);}
   const lock=path==='/local-account/vault/lock';if(lock?Object.keys(body).length:Object.keys(body).join(',')!=='passphrase'||typeof body.passphrase!=='string')return json(response,400,{error:'Invalid vault request.'});
   if(lock){await this.beforeLock();await this.vault.lock();this.#sessions.revokeAll();return json(response,200,{unlocked:false});}
   try{await(path.endsWith('/create')?this.vault.create(body.passphrase):this.vault.unlock(body.passphrase));}finally{body.passphrase='';}
   if(this.#closing)return json(response,503,{error:'Local accounts are shutting down.'});
   await this.afterUnlock();return json(response,200,{unlocked:true,executionEnabled:false},session.cookie);
  }catch{return json(response,409,{error:'Account vault operation did not complete. Check your passphrase or reconnect and retry.'});}
  finally{this.#bodies.delete(abort);}
 }
 #bodies=new Set();
 close(){if(!this.#closePromise){this.#closing=true;this.#sessions.close();for(const abort of this.#bodies)abort.abort();this.#closePromise=(async()=>{await Promise.allSettled([...this.#active]);await this.beforeLock();await this.vault.close();})();}return this.#closePromise;}
 diagnostics(){return{active:this.#active.size,bodies:this.#bodies.size,closing:this.#closing,sessions:this.#sessions.diagnostics().sessions};}
}
