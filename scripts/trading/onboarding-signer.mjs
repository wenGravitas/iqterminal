import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
/** Trusted service-internal IPC. Results can include newly generated private
 * keys. They must be persisted encrypted and filtered before any browser reply.
 * This child has no operation that submits transactions or L1 private keys. */
export class OnboardingSigner{
 #active;#child;#closing=false;#closePromise;
 constructor(python){if(typeof python!=='string'||!python.startsWith('/'))throw Error('Use the verified absolute Python runtime');this.python=python;}
 call(operation,params={}){
  if(this.#closing)return Promise.reject(Error('Native authorization is shutting down'));if(this.#active)return Promise.reject(Error('Native authorization is already in progress'));
  if(!['generate','registration','restrictions'].includes(operation))return Promise.reject(Error('Unsupported native authorization operation'));
  const bytes=Buffer.from(JSON.stringify({operation,params}));if(bytes.length>16384){bytes.fill(0);return Promise.reject(Error('Native authorization request exceeds bound'));}
  const env=Object.fromEntries(['PATH','HOME','LANG','LC_ALL','TZ','SSL_CERT_FILE','SSL_CERT_DIR'].filter(k=>typeof process.env[k]==='string').map(k=>[k,process.env[k]]));
  const child=spawn(this.python,[fileURLToPath(new URL('./lighter_onboarding_signer.py',import.meta.url)),'--offline-onboarding'],{env,stdio:['pipe','pipe','ignore']});this.#child=child;
  let failure,force,timer,length=0;const chunks=[];
  const terminate=()=>{child.kill('SIGTERM');if(!force)force=setTimeout(()=>child.kill('SIGKILL'),5000);};
  const fail=()=>{failure=true;terminate();};
  const closed=new Promise(resolve=>child.once('close',code=>resolve(code)));
  child.once('error',fail);child.stdin.once('error',fail);
  child.stdout.on('data',chunk=>{length+=chunk.length;if(length>32768)fail();else chunks.push(Buffer.from(chunk));});
  timer=setTimeout(fail,10000);child.stdin.end(bytes,()=>bytes.fill(0));
  const active=(async()=>{try{const code=await closed;if(failure||code!==0)throw Error('Native authorization preparation unavailable');const buffer=Buffer.concat(chunks);let response;try{response=JSON.parse(buffer.toString('utf8'));}finally{buffer.fill(0);}if(response?.ok!==true||!response.result||typeof response.result!=='object')throw Error('Native authorization preparation unavailable');return response.result;}catch{throw Error('Native authorization preparation unavailable');}finally{clearTimeout(timer);clearTimeout(force);bytes.fill(0);for(const c of chunks)c.fill(0);if(this.#active===active){this.#active=undefined;this.#child=undefined;}}})();this.#active=active;return active;
 }
 close(){if(!this.#closePromise){this.#closing=true;const active=this.#active,child=this.#child;this.#closePromise=(async()=>{if(child){child.stdin.end();child.kill('SIGTERM');const force=setTimeout(()=>child.kill('SIGKILL'),5000);try{await active?.catch(()=>{});}finally{clearTimeout(force);}}})();}return this.#closePromise;}
}
