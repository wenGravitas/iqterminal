import {validateImportedAccount} from './imported-account';
import {readHistoryJson} from '../../feed/history-json';
/** Browser transport to the installed same-origin account component. It never
 * receives the underlying service bearer token or stores secrets in persistence. */
export class LocalAccountClient{
 private csrf:string|null=null;private pendingPair:Promise<void>|null=null;private requests=new Set<AbortController>();private dead=false;private disconnecting=false;private generation=0;
 constructor(private fetcher:typeof fetch=fetch,private origin=location.origin){const u=new URL(origin);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||u.origin!==origin||!u.port||typeof location!=='undefined'&&location.origin!==origin)throw Error('Open the installed local IQ application to authorize an account.');}
 private async request(path:string,method:'GET'|'POST'|'DELETE',body?:unknown,csrf=this.csrf,external?:AbortSignal){
  if(this.dead)throw Error('Local account connection is closed');if(this.requests.size>=4)throw Error('An account operation is already in progress. Wait and retry.');
  const abort=new AbortController(),generation=this.generation;this.requests.add(abort);const signal=AbortSignal.any([abort.signal,...(external?[external]:[]),AbortSignal.timeout(['accounts/import','accounts/review','accounts/reconnect'].includes(path)?60000:path==='account-data'?25000:10000)]);
  try{const response=await this.fetcher.call(globalThis,`${this.origin}/local-account/${path}`,{method,headers:{'X-IQ-Local-App':'1',...(csrf?{'X-IQ-CSRF':csrf}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},credentials:'same-origin',cache:'no-store',redirect:'error',signal,...(body===undefined?{}:{body:JSON.stringify(body)})});
   const {payload}=await readHistoryJson(response,signal,path==='account-data'?2*1024**2:32*1024,value=>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid local account response');return value as Record<string,unknown>;});
   if(this.dead||generation!==this.generation)throw Error('Local account session changed');return payload;
  }catch{throw Error('Local account connection did not complete. Check its status before retrying.');}
  finally{this.requests.delete(abort);}
 }
 async health(){const p=await this.request('health','GET');if(p.service!=='iqterminal-local-accounts'||p.version!==1||p.executionEnabled!==false||typeof p.vaultUnlocked!=='boolean'||typeof p.vaultExists!=='boolean')throw Error('The installed local account service is unavailable or incompatible.');return{vaultUnlocked:p.vaultUnlocked,vaultExists:p.vaultExists,tradingLocked:true as const};}
 pair(){if(this.disconnecting)return Promise.reject(Error('Local account session is disconnecting'));if(this.dead)return Promise.reject(Error('Local account connection is closed'));if(this.pendingPair)return this.pendingPair;const pending=(async()=>{const p=await this.request('session','POST',{});if(p.paired!==true||typeof p.csrf!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(p.csrf)||!Number.isSafeInteger(p.expiresAt)||!Number.isSafeInteger(p.absoluteExpiresAt)||Number(p.expiresAt)>Number(p.absoluteExpiresAt)||Number(p.expiresAt)<=Date.now())throw Error('Local account pairing is unavailable.');this.csrf=p.csrf;})().finally(()=>{if(this.pendingPair===pending)this.pendingPair=null;});this.pendingPair=pending;return pending;}
 async vaultStatus(){await this.pair();const p=await this.request('vault','GET');if(typeof p.unlocked!=='boolean'||typeof p.exists!=='boolean')throw Error('Invalid local vault status');return{unlocked:p.unlocked,exists:p.exists};}
 private async unlockOperation(action:'create'|'unlock',passphrase:string){if(passphrase.length<12||new TextEncoder().encode(passphrase).length>1024)throw Error('Use a vault passphrase of 12–1024 characters');await this.pair();const p=await this.request(`vault/${action}`,'POST',{passphrase});if(p.unlocked!==true||p.executionEnabled!==false)throw Error('The local vault did not confirm unlocking.');}
 createVault(passphrase:string){return this.unlockOperation('create',passphrase);}
 unlockVault(passphrase:string){return this.unlockOperation('unlock',passphrase);}
 async lockVault(){await this.pair();const p=await this.request('vault/lock','POST',{});if(p.unlocked!==false)throw Error('The local vault did not confirm locking.');this.csrf=null;}
 async savedAccounts(){await this.pair();const p=await this.request('accounts','GET');if(p.executionEnabled!==false||!Array.isArray(p.accounts)||p.accounts.length>32)throw Error('Invalid saved account list');return p.accounts.map(validateImportedAccount);}
 async credentialSlots(scope:{owner:string;environment:'mainnet'|'testnet';accountIndex:number}){await this.pair();const p=await this.request('accounts/keys','POST',scope);if(p.executionEnabled!==false||!Array.isArray(p.keys)||p.keys.length>251||p.keys.some((k:any)=>!Number.isInteger(k.apiKeyIndex)||k.apiKeyIndex<4||k.apiKeyIndex>254||!/^0x[0-9a-f]{80}$/.test(k.publicKey))||new Set(p.keys.map((k:any)=>k.apiKeyIndex)).size!==p.keys.length)throw Error('Invalid dedicated key catalogue');return p.keys as {apiKeyIndex:number;publicKey:string}[];}
 private async connectionAction(action:string,body:unknown){await this.pair();const p=await this.request(`accounts/${action}`,'POST',body);if(p.executionEnabled!==false)throw Error('Local execution must remain locked');return validateImportedAccount(p.account);}
 importCredential(input:{owner:string;environment:'mainnet'|'testnet';accountIndex:number;name:string;privateKey:string;apiKeyIndex?:number}){return this.connectionAction('import',input);}
 reviewAccount(r:{id:string;revision:number;review:string}){return this.connectionAction('review',r);}
 reconnectAccount(id:string){return this.connectionAction('reconnect',{id});}
 async readAccounts(signal:AbortSignal){await this.pair();signal.throwIfAborted();const p=await this.request('account-data','GET',undefined,this.csrf,signal);signal.throwIfAborted();return p;}
 async disconnect(){if(this.dead||this.disconnecting)return;this.disconnecting=true;const csrf=this.csrf;this.csrf=null;this.generation++;for(const abort of this.requests)abort.abort();this.requests.clear();this.pendingPair=null;try{if(csrf)await this.request('session','DELETE',undefined,csrf);}finally{this.disconnecting=false;}}
 dispose(){this.dead=true;this.generation++;this.csrf=null;for(const abort of this.requests)abort.abort();this.requests.clear();}
}
