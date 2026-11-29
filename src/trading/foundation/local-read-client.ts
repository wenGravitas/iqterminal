import Decimal from 'decimal.js';
import {readHistoryJson} from '../../feed/history-json';
import {validateRegistry} from './accounts';
import {accountScope,credentialScope,type ExecutionAccount,type ExecutionSnapshot} from './domain';
import type {LighterKeyVerification} from './testnet-adapters';
export interface LocalAccountRead {account:ExecutionAccount;snapshot:ExecutionSnapshot;verification:LighterKeyVerification}
export function validateLocalAccounts(value:any,now=Date.now()):LocalAccountRead[]{
 if(!value||value.environment!=='mainnet'||value.executionEnabled!==false||!Array.isArray(value.accounts)||!value.accounts.length||value.accounts.length>32)throw Error('Unexpected read-only service identity');
 const accounts=validateRegistry({version:1,accounts:value.accounts.map((entry:any)=>entry.account),groups:[],selectedId:null}).accounts;
 const decimal=(v:unknown)=>typeof v==='string'&&v.length<=64&&/^-?\d+(?:\.\d+)?$/.test(v)&&new Decimal(v).isFinite();
 const text=(v:unknown)=>typeof v==='string'&&v.length<=128;
 return accounts.map((account,index)=>{
  const {snapshot:s,verification:v}=value.accounts[index],i=account.identity;
  if(account.environment!=='mainnet'||account.mode!=='read-only'||i.venue!=='lighter'||!s||!v||s.accountId!==account.id||s.scope!==accountScope(account)||s.venue!=='lighter'||s.environment!=='mainnet'||s.permission!=='read-only'
   ||!Number.isFinite(s.asOf)||s.asOf>now||now-s.asOf>15_000||s.ordersComplete!==true||s.fillsComplete!==false
   ||!['equity','availableMargin','grossNotional'].every(key=>decimal(s[key]))||!Array.isArray(s.positions)||s.positions.length>512||!Array.isArray(s.orders)||s.orders.length>512||!Array.isArray(s.fills)||s.fills.length!==0)throw Error('Local account snapshot scope or completeness is invalid');
  if(s.positions.some((p:any)=>!p||!text(p.symbol)||!['size','entryPrice','notional','unrealizedPnl'].every(k=>decimal(p[k])))||new Set(s.positions.map((p:any)=>p.symbol)).size!==s.positions.length)throw Error('Invalid local positions');
  if(s.orders.some((o:any)=>!o||o.accountId!==account.id||!text(o.symbol)||!text(o.orderId)||!/^\d+$/.test(o.orderId)||!Number.isSafeInteger(o.nativeMarketId)||o.nativeMarketId<0||!['perp','spot'].includes(o.productKind)||!['buy','sell'].includes(o.side)||typeof o.reduceOnly!=='boolean'||!text(o.status)||!decimal(o.size)||new Decimal(o.size).lt(0)||!decimal(o.price)||new Decimal(o.price).lte(0))||new Set(s.orders.map((o:any)=>o.orderId)).size!==s.orders.length)throw Error('Invalid local native orders');
  if(v.accountIndex!==i.accountIndex||v.apiKeyIndex!==i.apiKeyIndex||!Number.isFinite(v.verifiedAt)||v.verifiedAt>now||now-v.verifiedAt>30_000||!Number.isSafeInteger(v.validUntil)||v.validUntil<0||(v.validUntil!==0&&v.validUntil*1000<=now)
   ||!Array.isArray(v.marketIds)||v.marketIds.length>4096||v.marketIds.some((id:any)=>!Number.isSafeInteger(id)||id<0)||!Array.isArray(v.series)||v.series.length>256||!Array.isArray(v.allowedIps)||v.allowedIps.length>256)throw Error('Local credential verification is invalid');
  return {account,snapshot:structuredClone(s),verification:structuredClone(v)};
 });
}
/** Session token has one controller owner; never persisted or sent outside fixed loopback. */
export class LocalReadClient {
 private token='';private generation=0;private abort=new AbortController();private pending:Promise<LocalAccountRead[]>|null=null;
 private entries:LocalAccountRead[]=[];
 constructor(private readonly fetcher:typeof fetch=fetch){}
 get connected(){return Boolean(this.token);}
 get accounts(){return this.entries.map(entry=>structuredClone(entry));}
 async connect(token:string){if(token.length<32||token.length>512)throw Error('Enter the local service session token (32–512 characters)');this.disconnect();this.token=token;const generation=this.generation;try{return await this.refresh();}catch(error){if(generation===this.generation)this.disconnect();throw error;}}
 refresh(){
  if(!this.token)return Promise.reject(Error('Local read-only service is disconnected'));
  if(this.pending)return this.pending;
  const generation=this.generation,signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(20_000)]);
  const pending=(async()=>{
   try{
    const response=await this.fetcher.call(globalThis,'http://127.0.0.1:8790/v1/accounts',{headers:{Authorization:`Bearer ${this.token}`},credentials:'omit',cache:'no-store',redirect:'error',signal});
    const {payload}=await readHistoryJson(response,signal,2*1024**2,validateLocalAccounts);
    if(generation!==this.generation)throw Error('Local service session changed');this.entries=payload;return this.accounts;
   }catch{throw Error('Local authenticated account read unavailable; check the service and session token');}
   finally{if(generation===this.generation)this.pending=null;}
  })();this.pending=pending;return pending;
 }
 find(account:ExecutionAccount){return this.entries.find(entry=>entry.account.id===account.id&&accountScope(entry.account)===accountScope(account)&&credentialScope(entry.account)===credentialScope(account)&&entry.account.identity.venue==='lighter'&&account.identity.venue==='lighter'&&entry.account.identity.owner===account.identity.owner.toLowerCase());}
 disconnect(){this.generation++;this.abort.abort();this.abort=new AbortController();this.pending=null;this.token='';this.entries=[];}
}
