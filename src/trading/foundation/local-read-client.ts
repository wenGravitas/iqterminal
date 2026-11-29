import Decimal from 'decimal.js';
import {readHistoryJson} from '../../feed/history-json';
import {validateRegistry} from './accounts';
import {accountScope,credentialScope,type ExecutionAccount,type ExecutionSnapshot} from './domain';
import type {LighterKeyVerification} from './testnet-adapters';
export type LocalServiceProfile='mainnet-read-only'|'testnet';
export interface LocalAccountRead {account:ExecutionAccount;snapshot:ExecutionSnapshot;verification:LighterKeyVerification}
export function validateLocalAccounts(value:any,now=Date.now(),profile:LocalServiceProfile='mainnet-read-only'):LocalAccountRead[]{
 const environment=profile==='testnet'?'testnet':'mainnet';
 if(!value||value.environment!==environment||value.executionEnabled!==(profile==='testnet')||!Array.isArray(value.accounts)||!value.accounts.length||value.accounts.length>32)throw Error('Unexpected read-only service identity');
 const accounts=validateRegistry({version:1,accounts:value.accounts.map((entry:any)=>entry.account),groups:[],selectedId:null}).accounts;
 if(accounts.some(account=>account.environment!==environment||account.mode!=='read-only'))throw Error('Local service account environment mismatch');
 const decimal=(v:unknown)=>typeof v==='string'&&v.length<=64&&/^-?\d+(?:\.\d+)?$/.test(v)&&new Decimal(v).isFinite();
 const text=(v:unknown)=>typeof v==='string'&&v.length<=128;
 const entries=accounts.map((account,index)=>({account,index})).filter(({account})=>profile!=='testnet'||account.identity.venue==='lighter');
 if(!entries.length)throw Error('Local service has no Lighter accounts');
 return entries.map(({account,index})=>{
  const {snapshot:s,verification:v}=value.accounts[index],i=account.identity;
  if(account.environment!==environment||account.mode!=='read-only'||i.venue!=='lighter'||!s||!v||s.accountId!==account.id||s.scope!==accountScope(account)||s.venue!=='lighter'||s.environment!==environment||s.permission!==(profile==='testnet'?'testnet-authorized':'read-only')
   ||!Number.isFinite(s.asOf)||s.asOf>now||now-s.asOf>15_000||s.ordersComplete!==true||s.fillsComplete!==false
   ||!['equity','availableMargin','grossNotional'].every(key=>decimal(s[key]))||!Array.isArray(s.positions)||s.positions.length>512||!Array.isArray(s.orders)||s.orders.length>512||!Array.isArray(s.fills)||s.fills.length>200)throw Error('Local account snapshot scope or completeness is invalid');
  if(s.positions.some((p:any)=>!p||!Number.isSafeInteger(p.nativeMarketId)||p.nativeMarketId<0||p.productKind!=='perp'||!text(p.symbol)||!['size','entryPrice','notional','unrealizedPnl'].every(k=>decimal(p[k])))||new Set(s.positions.map((p:any)=>p.nativeMarketId)).size!==s.positions.length)throw Error('Invalid local positions');
  if(s.orders.some((o:any)=>!o||o.accountId!==account.id||!text(o.symbol)||!text(o.orderId)||!/^\d+$/.test(o.orderId)||!Number.isSafeInteger(o.nativeMarketId)||o.nativeMarketId<0||!['perp','spot'].includes(o.productKind)||!['buy','sell'].includes(o.side)||typeof o.reduceOnly!=='boolean'||!text(o.status)||o.nativeType!==undefined&&!text(o.nativeType)||!decimal(o.size)||new Decimal(o.size).lt(0)||!decimal(o.price)||(['stop-loss','take-profit','stop-loss-limit','take-profit-limit'].includes(o.nativeType)?new Decimal(o.price).lt(0)||!decimal(o.triggerPrice)||new Decimal(o.triggerPrice).lte(0):new Decimal(o.price).lte(0)))||new Set(s.orders.map((o:any)=>o.orderId)).size!==s.orders.length)throw Error('Invalid local native orders');
  if(s.fills.some((f:any)=>!f||f.accountId!==account.id||!text(f.id)||!text(f.orderId)||!text(f.symbol)||!Number.isSafeInteger(f.nativeMarketId)||f.nativeMarketId<0||!['perp','spot'].includes(f.productKind)||!['buy','sell'].includes(f.side)||!decimal(f.size)||new Decimal(f.size).lte(0)||!decimal(f.price)||new Decimal(f.price).lte(0)||f.fee!==null&&!decimal(f.fee)||!Number.isSafeInteger(f.time)||f.time<0||f.time>now)||new Set(s.fills.map((f:any)=>f.id)).size!==s.fills.length)throw Error('Invalid local fills');
  if(s.orderHistory!==undefined&&(!Array.isArray(s.orderHistory)||s.orderHistory.length>100||s.orderHistory.some((o:any)=>!o||o.accountId!==account.id||!text(o.symbol)||!text(o.orderId)||!/^\d+$/.test(o.orderId)||!Number.isSafeInteger(o.nativeMarketId)||o.nativeMarketId<0||!['perp','spot'].includes(o.productKind)||!['buy','sell'].includes(o.side)||!text(o.status)||!decimal(o.price)||new Decimal(o.price).lt(0)||!decimal(o.initialSize)||!decimal(o.filledSize)||!Number.isSafeInteger(o.updatedAt)||o.updatedAt<0)))throw Error('Invalid local order history');
  if(s.historyCoverage&&(!Number.isFinite(s.historyCoverage.asOf)||s.historyCoverage.asOf<0||s.historyCoverage.asOf>now||typeof s.historyCoverage.fillsMore!=='boolean'||typeof s.historyCoverage.ordersMore!=='boolean'||s.historyCoverage.error!==undefined&&!text(s.historyCoverage.error)))throw Error('Invalid local history coverage');
  if(v.accountIndex!==i.accountIndex||v.apiKeyIndex!==i.apiKeyIndex||!Number.isFinite(v.verifiedAt)||v.verifiedAt>now||now-v.verifiedAt>30_000||!Number.isSafeInteger(v.validUntil)||v.validUntil<0||(v.validUntil!==0&&v.validUntil*1000<=now)
   ||!Array.isArray(v.marketIds)||v.marketIds.length>4096||v.marketIds.some((id:any)=>!Number.isSafeInteger(id)||id<0)||!Array.isArray(v.series)||v.series.length>256||!Array.isArray(v.allowedIps)||v.allowedIps.length>256)throw Error('Local credential verification is invalid');
  return {account,snapshot:structuredClone(s),verification:structuredClone(v)};
 });
}
/** Session token has one controller owner; never persisted or sent outside fixed loopback. */
export class LocalReadClient {
 private profileValue:LocalServiceProfile='mainnet-read-only';
 get profile(){return this.profileValue;}
 private token='';private generation=0;private abort=new AbortController();private pending:Promise<LocalAccountRead[]>|null=null;
 private entries:LocalAccountRead[]=[];
 constructor(private readonly fetcher:typeof fetch=fetch){}
 get connected(){return Boolean(this.token);}
 get accounts(){return this.entries.map(entry=>structuredClone(entry));}
 async connect(token:string,profile:LocalServiceProfile='mainnet-read-only'){if(!['mainnet-read-only','testnet'].includes(profile))throw Error('Unknown local service profile');if(token.length<32||token.length>512)throw Error('Enter the local service session token (32–512 characters)');this.disconnect();this.profileValue=profile;this.token=token;const generation=this.generation;try{return await this.refresh();}catch(error){if(generation===this.generation)this.disconnect();throw error;}}
 refresh(){
  if(!this.token)return Promise.reject(Error('Local read-only service is disconnected'));
  if(this.pending)return this.pending;
  const generation=this.generation,profile=this.profileValue,signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(20_000)]);
  const pending=(async()=>{
   try{
    const response=await this.fetcher.call(globalThis,profile==='testnet'?'http://127.0.0.1:8789/v1/accounts':'http://127.0.0.1:8790/v1/accounts',{headers:{Authorization:`Bearer ${this.token}`},credentials:'omit',cache:'no-store',redirect:'error',signal});
    const {payload}=await readHistoryJson(response,signal,2*1024**2,value=>validateLocalAccounts(value,Date.now(),profile));
    if(generation!==this.generation)throw Error('Local service session changed');this.entries=payload;return this.accounts;
   }catch{throw Error('Local authenticated account read unavailable; check the service and session token');}
   finally{if(generation===this.generation)this.pending=null;}
  })();this.pending=pending;return pending;
 }
 find(account:ExecutionAccount){return this.entries.find(entry=>entry.account.id===account.id&&accountScope(entry.account)===accountScope(account)&&credentialScope(entry.account)===credentialScope(account)&&entry.account.identity.venue==='lighter'&&account.identity.venue==='lighter'&&entry.account.identity.owner===account.identity.owner.toLowerCase());}
 disconnect(){this.generation++;this.abort.abort();this.abort=new AbortController();this.pending=null;this.token='';this.entries=[];}
}
