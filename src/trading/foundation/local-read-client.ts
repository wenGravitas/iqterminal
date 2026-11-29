import {retainedUnprotectedEntry} from './unprotected-entry';
import type {UnprotectedEntryAuthorization} from './domain';
import {retainedEntryControl,type EntryControl} from './entry-plan';
import {matchesReviewedOrder,type OrderModificationCommand} from '../order-modification';
import type {PositionCloseCommand} from '../position-close';
import type {TestnetEntryCommand,UnprotectedTestnetEntryCommand} from '../draft-execution';
import Decimal from 'decimal.js';
import {readHistoryJson} from '../../feed/history-json';
import {validateRegistry} from './accounts';
import {accountScope,credentialScope,type ExecutionAccount,type ExecutionSnapshot,type VenueOrder} from './domain';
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
  if(s.orders.some((o:any)=>!o||o.accountId!==account.id||!text(o.symbol)||!text(o.orderId)||!/^\d+$/.test(o.orderId)||!Number.isSafeInteger(o.nativeMarketId)||o.nativeMarketId<0||!['perp','spot'].includes(o.productKind)||!['buy','sell'].includes(o.side)||typeof o.reduceOnly!=='boolean'||!text(o.status)||o.nativeType!==undefined&&!text(o.nativeType)||o.nativeVersion!==undefined&&(!Number.isSafeInteger(o.nativeVersion)||o.nativeVersion<0||o.nativeVersion>281474976710655)||o.initialSize!==undefined&&!decimal(o.initialSize)||o.filledSize!==undefined&&!decimal(o.filledSize)||o.triggerStatus!==undefined&&!text(o.triggerStatus)||o.nativeExpirySeconds!==undefined&&(!Number.isSafeInteger(o.nativeExpirySeconds)||o.nativeExpirySeconds< -1)||!decimal(o.size)||new Decimal(o.size).lt(0)||!decimal(o.price)||(['stop-loss','take-profit','stop-loss-limit','take-profit-limit'].includes(o.nativeType)?new Decimal(o.price).lt(0)||!decimal(o.triggerPrice)||new Decimal(o.triggerPrice).lte(0):new Decimal(o.price).lte(0)))||new Set(s.orders.map((o:any)=>o.orderId)).size!==s.orders.length)throw Error('Invalid local native orders');
  if(s.fills.some((f:any)=>!f||f.accountId!==account.id||!text(f.id)||!text(f.orderId)||!text(f.symbol)||!Number.isSafeInteger(f.nativeMarketId)||f.nativeMarketId<0||!['perp','spot'].includes(f.productKind)||!['buy','sell'].includes(f.side)||!decimal(f.size)||new Decimal(f.size).lte(0)||!decimal(f.price)||new Decimal(f.price).lte(0)||f.fee!==null&&!decimal(f.fee)||!Number.isSafeInteger(f.time)||f.time<0||f.time>now)||new Set(s.fills.map((f:any)=>f.id)).size!==s.fills.length)throw Error('Invalid local fills');
  if(s.orderHistory!==undefined&&(!Array.isArray(s.orderHistory)||s.orderHistory.length>100||s.orderHistory.some((o:any)=>!o||o.accountId!==account.id||!text(o.symbol)||!text(o.orderId)||!/^\d+$/.test(o.orderId)||!Number.isSafeInteger(o.nativeMarketId)||o.nativeMarketId<0||!['perp','spot'].includes(o.productKind)||!['buy','sell'].includes(o.side)||!text(o.status)||!decimal(o.price)||new Decimal(o.price).lt(0)||!decimal(o.initialSize)||!decimal(o.filledSize)||!Number.isSafeInteger(o.updatedAt)||o.updatedAt<0)))throw Error('Invalid local order history');
  if(s.historyCoverage&&(!Number.isFinite(s.historyCoverage.asOf)||s.historyCoverage.asOf<0||s.historyCoverage.asOf>now||typeof s.historyCoverage.fillsMore!=='boolean'||typeof s.historyCoverage.ordersMore!=='boolean'||s.historyCoverage.error!==undefined&&!text(s.historyCoverage.error)))throw Error('Invalid local history coverage');
  if(v.accountIndex!==i.accountIndex||v.apiKeyIndex!==i.apiKeyIndex||!Number.isFinite(v.verifiedAt)||v.verifiedAt>now||now-v.verifiedAt>30_000||!Number.isSafeInteger(v.validUntil)||v.validUntil<0||(v.validUntil!==0&&v.validUntil*1000<=now)
   ||!Array.isArray(v.marketIds)||v.marketIds.length>4096||v.marketIds.some((id:any)=>!Number.isSafeInteger(id)||id<0)||!Array.isArray(v.series)||v.series.length>256||!Array.isArray(v.allowedIps)||v.allowedIps.length>256)throw Error('Local credential verification is invalid');
  return {account,snapshot:structuredClone(s),verification:structuredClone(v)};
 });
}
export interface LocalIntent {reservationKind?:'unprotected-exclusive';entryAuthorization?:UnprotectedEntryAuthorization;entryControl?:EntryControl;modificationObserved?:boolean;reduction?:boolean;operation?:'place'|'modify'|'cancel';orderId?:string|null;orderTerminal?:boolean;intentId:string;accountId:string;scope:string;base:string;nativeMarketId?:number;status:'unknown'|'acknowledged'|'rejected';risk:string|null;reconciledFlat?:boolean;message:string}
function validateIntents(value:unknown,accounts:LocalAccountRead[]):LocalIntent[]{
 if(!Array.isArray(value)||value.length>10000)throw Error('Invalid local intent ledger');
 const result:LocalIntent[]=[];
 for(const r of value){
  const account=accounts.find(a=>a.account.id===r?.accountId)?.account;if(!account)continue;
  if(!r||typeof r.intentId!=='string'||!/^[-\w:]{1,100}$/.test(r.intentId)||r.scope!==accountScope(account)||r.environment!=='testnet'||!['BTC','ETH'].includes(r.base)||!['unknown','acknowledged','rejected'].includes(r.status)||r.risk!==null&&(typeof r.risk!=='string'||r.risk.length>64||!/^\d+(?:\.\d+)?$/.test(r.risk))||r.nativeMarketId!==undefined&&(!Number.isSafeInteger(r.nativeMarketId)||r.nativeMarketId<0)||r.reconciledFlat!==undefined&&typeof r.reconciledFlat!=='boolean'||r.reconciledFlat===true&&r.risk!==null||r.operation!==undefined&&!['place','modify','cancel'].includes(r.operation)||r.orderTerminal!==undefined&&(typeof r.orderTerminal!=='boolean'||!['cancel','modify'].includes(r.operation)&&!(r.execution?.reduceOnly===true&&r.execution?.kind==='ioc'))||r.modificationObserved!==undefined&&(typeof r.modificationObserved!=='boolean'||r.operation!=='modify')||r.orderId!==undefined&&r.orderId!==null&&(typeof r.orderId!=='string'||!/^\d{1,20}$/.test(r.orderId)))throw Error('Invalid local intent identity');
  if(r.reservationKind!==undefined&&r.reservationKind!=='unprotected-exclusive')throw Error('Unknown local reservation kind');
  const entryAuthorization=r.reservationKind==='unprotected-exclusive'?retainedUnprotectedEntry(r.entryAuthorization):undefined;
  if(entryAuthorization&&(r.risk!==null||r.operation!=='place'||r.nativeMarketId===undefined||r.entryPlan!==undefined||r.base!==entryAuthorization.base||r.planId!==entryAuthorization.id||r.execution?.reduceOnly!==false||r.execution.side!==entryAuthorization.side||r.execution.price!==entryAuthorization.entry||r.execution.size!==entryAuthorization.size||r.execution.protection?.stop))throw Error('Invalid local exclusive authorization');
  if(!entryAuthorization&&r.entryAuthorization!==undefined)throw Error('Unscoped local exclusive authorization');
  result.push({reservationKind:r.reservationKind,entryAuthorization,entryControl:retainedEntryControl(r),modificationObserved:r.modificationObserved,reduction:r.execution?.reduceOnly===true&&r.execution?.kind==='ioc',operation:r.operation,orderId:r.orderId,orderTerminal:r.orderTerminal,intentId:r.intentId,accountId:r.accountId,scope:r.scope,base:r.base,nativeMarketId:r.nativeMarketId,status:r.status,risk:r.risk,reconciledFlat:r.reconciledFlat,message:r.operation==='modify'?(r.modificationObserved?'Reviewed modification observed; refresh current order state.':r.orderTerminal?'Native order is terminal; check fills and position.':r.status==='rejected'?'Modification rejected.':r.status==='unknown'?'Modification outcome unknown. Check status; do not resend.':'Modification submitted; awaiting native order confirmation.'):r.execution?.reduceOnly===true&&r.execution?.kind==='ioc'?(r.orderTerminal?'Close order is terminal; check remaining position and protection.':r.status==='rejected'?'Close rejected.':r.status==='unknown'?'Close outcome unknown. Check status; do not resend.':'Close submitted; check authoritative position and protection.'):r.operation==='cancel'?(r.orderTerminal?'Native order is terminal; check fills and position.':r.status==='unknown'?'Cancellation outcome unknown. Check status; do not resend.':r.status==='rejected'?'Cancellation rejected.':'Cancellation submitted; wait for authoritative order state.'):r.reconciledFlat?'Authoritative reconciliation confirms terminal orders and a flat account.':r.status==='unknown'?'Outcome unknown. Reconcile this attempt; do not resend.':r.status==='rejected'?'Order rejected; no confirmed protection.':'Transaction submitted; reconcile orders and protection.'});
 }
 if(new Set(result.map(r=>r.intentId)).size!==result.length)throw Error('Duplicate local intent');return result;
}
/** Session token has one controller owner; never persisted or sent outside fixed loopback. */
export class LocalReadClient {
 private unprotectedPolicy=false;
 get allowUnprotectedEntries(){return this.connected&&this.profileValue==='testnet'&&this.unprotectedPolicy;}
 private profileValue:LocalServiceProfile='mainnet-read-only';
 get profile(){return this.profileValue;}
 private token='';private generation=0;private abort=new AbortController();private pending:Promise<LocalAccountRead[]>|null=null;
 private entries:LocalAccountRead[]=[];private intents=new Map<string,LocalIntent>();private commandPending=false;
 get submitting(){return this.commandPending;}
 activeIntent(account:ExecutionAccount,base:string){return [...this.intents.values()].find(r=>r.scope===accountScope(account)&&(r.base===base||r.reservationKind==='unprotected-exclusive')&&r.status!=='rejected'&&(r.reservationKind==='unprotected-exclusive'&&!r.reconciledFlat||r.risk!==null||r.reduction&&!r.orderTerminal&&!r.reconciledFlat||r.status==='unknown'&&!r.reconciledFlat&&!r.modificationObserved&&!((r.operation==='cancel'||r.operation==='modify'||r.reduction)&&r.orderTerminal)));}
 reductionAttempt(account:ExecutionAccount,marketId:number){return [...this.intents.values()].find(r=>r.scope===accountScope(account)&&r.nativeMarketId===marketId&&r.reduction&&r.status!=='rejected'&&!r.orderTerminal&&!r.reconciledFlat);}
 modificationAttempt(account:ExecutionAccount,orderId:string){return [...this.intents.values()].find(r=>r.scope===accountScope(account)&&r.operation==='modify'&&r.orderId===orderId&&r.status!=='rejected'&&!r.modificationObserved&&!r.orderTerminal&&!r.reconciledFlat);}
 orderAttempt(account:ExecutionAccount,orderId:string){return [...this.intents.values()].find(r=>r.scope===accountScope(account)&&r.operation==='cancel'&&r.orderId===orderId&&r.status!=='rejected');}
 entryControl(account:ExecutionAccount,marketId:number){const records=[...this.intents.values()].filter(r=>r.scope===accountScope(account)&&r.accountId===account.id&&r.nativeMarketId===marketId&&r.entryControl&&r.risk!==null&&r.status!=='rejected'&&!r.reconciledFlat);return records.length===1?structuredClone(records[0].entryControl):undefined;}
 private mergeIntents(rows:LocalIntent[]){for(const r of rows){const old=this.intents.get(r.intentId);if(old&&(old.reservationKind!==r.reservationKind||old.entryAuthorization&&JSON.stringify(old.entryAuthorization)!==JSON.stringify(r.entryAuthorization)||old.scope!==r.scope||old.accountId!==r.accountId||old.base!==r.base||old.nativeMarketId!==undefined&&old.nativeMarketId!==r.nativeMarketId||old.operation!==undefined&&old.operation!==r.operation||old.orderId!=null&&old.orderId!==r.orderId||old.entryControl&&r.entryControl&&JSON.stringify(old.entryControl)!==JSON.stringify(r.entryControl)))throw Error('Local intent identity changed');}if(new Set([...this.intents.keys(),...rows.map(r=>r.intentId)]).size>10000)throw Error('Local intent capacity reached');for(let r of rows){const old=this.intents.get(r.intentId);r={...r,entryControl:r.entryControl??old?.entryControl};this.intents.set(r.intentId,old?.orderTerminal?{...r,orderTerminal:true,message:'Native order is terminal; check fills and position.'}:old?.modificationObserved?{...r,modificationObserved:true,message:'Reviewed modification was observed; refresh current order state.'}:r);}}
 private eventRelease?:()=>void;
 watchInvalidations(listener:()=>void){
  this.eventRelease?.();if(!this.token)throw Error('Local account session is disconnected');
  const abort=new AbortController(),generation=this.generation,profile=this.profileValue,token=this.token;
  let dead=false,timer:ReturnType<typeof setTimeout>|undefined,wake:(()=>void)|undefined;
  const delay=(ms:number)=>new Promise<void>(resolve=>{wake=resolve;timer=setTimeout(()=>{wake=undefined;resolve();},ms);});
  const release=()=>{if(dead)return;dead=true;abort.abort();clearTimeout(timer);wake?.();wake=undefined;if(this.eventRelease===release)this.eventRelease=undefined;};
  this.eventRelease=release;
  void (async()=>{let cursor='',failures=0;while(!dead&&generation===this.generation){const started=Date.now();try{
   const response=await this.fetcher.call(globalThis,`http://127.0.0.1:${profile==='testnet'?8789:8790}/v1/account-events?cursor=${encodeURIComponent(cursor)}`,{headers:{Authorization:`Bearer ${token}`},credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(25000)])});
   const {payload}=await readHistoryJson(response,abort.signal,1024,value=>{const v=value as any;if(!v||typeof v.cursor!=='string'||v.cursor.length>100||typeof v.changed!=='boolean')throw Error('Invalid account event cursor');return {cursor:v.cursor,changed:v.changed};});
   if(dead||generation!==this.generation)break;const initial=!cursor;cursor=payload.cursor;failures=0;
   if(payload.changed&&!initial){await delay(6000);if(!dead&&generation===this.generation)listener();}else await delay(Math.max(0,1000-(Date.now()-started)));
  }catch{if(dead||generation!==this.generation)break;failures=Math.min(failures+1,6);await delay(Math.min(30000,1000*2**(failures-1)));}}})().finally(release);
  return release;
 }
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
    const {payload}=await readHistoryJson(response,signal,2*1024**2,value=>{const accounts=validateLocalAccounts(value,Date.now(),profile);const policy=(value as any).allowUnprotectedEntries;if(policy!==undefined&&typeof policy!=='boolean'||profile!=='testnet'&&policy===true)throw Error('Invalid service entry policy');return {allowUnprotectedEntries:policy===true,accounts,intents:profile==='testnet'?validateIntents((value as any).intents,accounts):[]};});
    if(generation!==this.generation)throw Error('Local service session changed');this.mergeIntents(payload.intents);this.entries=payload.accounts;this.unprotectedPolicy=payload.allowUnprotectedEntries;return this.accounts;
   }catch{if(generation===this.generation)this.unprotectedPolicy=false;throw Error('Local authenticated account read unavailable; check the service and session token');}
   finally{if(generation===this.generation)this.pending=null;}
  })();this.pending=pending;return pending;
 }
 async submitTestnet(command:TestnetEntryCommand|UnprotectedTestnetEntryCommand){
  const exclusive='entryAuthorization' in command;const terms=exclusive?command.entryAuthorization:command.plan;
  if(exclusive&&!this.allowUnprotectedEntries)throw Error('Unprotected service policy is disabled');
  const entry=this.entries.find(e=>e.account.id===command.accountId);
  if(!this.token||this.profileValue!=='testnet'||!entry||entry.account.environment!=='testnet'||this.commandPending)throw Error('Testnet execution session is unavailable or busy');
  if(this.activeIntent(entry.account,terms.base)||this.intents.has(command.idempotencyKey))throw Error('An entry attempt already exists; reconcile it instead of resending');
  const unknown:LocalIntent={intentId:command.idempotencyKey,accountId:entry.account.id,scope:accountScope(entry.account),base:terms.base,nativeMarketId:command.nativeMarketId,status:'unknown',risk:exclusive?null:'0',reservationKind:exclusive?'unprotected-exclusive':undefined,entryAuthorization:exclusive?retainedUnprotectedEntry(command.entryAuthorization):undefined,operation:exclusive?'place':undefined,message:'Outcome unknown. Reconcile this attempt; do not resend.'};
  this.mergeIntents([unknown]);return this.commandRequest('/v1/commands',command,unknown);
 }
 async closeTestnet(command:PositionCloseCommand){
  const entry=this.entries.find(e=>e.account.id===command.accountId),now=Date.now();
  if(!this.token||this.profileValue!=='testnet'||!entry||this.commandPending||command.scope!==accountScope(entry.account)||command.credentialScope!==credentialScope(entry.account)||!entry.snapshot.ordersComplete||now<entry.snapshot.asOf||now-entry.snapshot.asOf>15000)throw Error('Fresh authenticated testnet positions required');
  const position=entry.snapshot.positions.find(p=>p.nativeMarketId===command.nativeMarketId&&p.productKind==='perp');
  if(!position||position.size!==command.reviewedPositionSize||position.symbol!==command.plan.base)throw Error('Position changed; review again');
  if(this.reductionAttempt(entry.account,command.nativeMarketId)||this.intents.has(command.idempotencyKey))throw Error('A close attempt exists; check its status');
  const unknown:LocalIntent={reduction:true,operation:'place',intentId:command.idempotencyKey,accountId:entry.account.id,scope:command.scope,base:command.plan.base,nativeMarketId:command.nativeMarketId,status:'unknown',risk:null,message:'Close outcome unknown. Check status; do not resend.'};
  this.mergeIntents([unknown]);return this.commandRequest('/v1/commands',command,unknown);
 }
 async modifyTestnet(command:OrderModificationCommand){
  const entry=this.entries.find(e=>e.account.id===command.accountId),now=Date.now();
  if(!this.token||this.profileValue!=='testnet'||!entry||this.commandPending||command.scope!==accountScope(entry.account)||command.credentialScope!==credentialScope(entry.account)||!entry.snapshot.ordersComplete||now<entry.snapshot.asOf||now-entry.snapshot.asOf>15000)throw Error('Fresh authenticated testnet orders required');
  const order=entry.snapshot.orders.find(o=>o.orderId===command.orderId&&o.nativeMarketId===command.nativeMarketId&&o.productKind==='perp');
  if(!order||!matchesReviewedOrder(command.reviewedOrder,order))throw Error('Order changed; review again');
  if(this.modificationAttempt(entry.account,command.orderId)||this.orderAttempt(entry.account,command.orderId)||this.intents.has(command.idempotencyKey))throw Error('An order attempt exists; check its status');
  const unknown:LocalIntent={operation:'modify',orderId:command.orderId,intentId:command.idempotencyKey,accountId:entry.account.id,scope:command.scope,base:command.plan.base,nativeMarketId:command.nativeMarketId,status:'unknown',risk:null,message:'Modification outcome unknown. Check status; do not resend.'};
  this.mergeIntents([unknown]);return this.commandRequest('/v1/commands',command,unknown);
 }
 async cancelTestnet(account:ExecutionAccount,order:VenueOrder,id:string){
  const entry=this.find(account),now=Date.now();
  if(!this.token||this.profileValue!=='testnet'||account.environment!=='testnet'||!entry||this.commandPending||!entry.snapshot.ordersComplete||now<entry.snapshot.asOf||now-entry.snapshot.asOf>15000)throw Error('Fresh authenticated testnet orders are required');
  const known=entry.snapshot.orders.find(o=>o.orderId===order.orderId&&o.nativeMarketId===order.nativeMarketId&&o.productKind===order.productKind);
  if(!known||known.accountId!==account.id||known.productKind!=='perp'||!['BTC','ETH'].includes(known.symbol)||!/^\d{1,19}$/.test(known.orderId)||BigInt(known.orderId)>9223372036854775807n)throw Error('Native order cannot be safely canceled');
  if(this.orderAttempt(account,order.orderId)||this.intents.has(id))throw Error('A cancellation attempt already exists; check its status');
  const unknown:LocalIntent={operation:'cancel',orderId:known.orderId,intentId:id,accountId:account.id,scope:accountScope(account),base:known.symbol,nativeMarketId:known.nativeMarketId,status:'unknown',risk:null,message:'Cancellation outcome unknown. Check status; do not resend.'};
  this.mergeIntents([unknown]);return this.commandRequest('/v1/commands',{operation:'cancel',confirmation:'TESTNET',accountId:account.id,scope:accountScope(account),credentialScope:credentialScope(account),nativeMarketId:known.nativeMarketId,productKind:known.productKind,orderId:known.orderId,idempotencyKey:id},unknown);
 }
 async reconcileTestnet(intent:LocalIntent){
  if(!this.token||this.profileValue!=='testnet'||this.commandPending||!this.entries.some(e=>e.account.id===intent.accountId&&accountScope(e.account)===intent.scope))throw Error('Reconnect this exact testnet account before reconciliation');
  return this.commandRequest('/v1/reconcile',{accountId:intent.accountId,intentId:intent.intentId},intent);
 }
 private async commandRequest(path:string,body:unknown,fallback:LocalIntent){
  this.commandPending=true;const generation=this.generation,signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(20_000)]),accounts=this.accounts;
  try{
   const response=await this.fetcher.call(globalThis,`http://127.0.0.1:8789${path}`,{method:'POST',headers:{Authorization:`Bearer ${this.token}`,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',signal});
   if(path==='/v1/commands'&&response.status===400){
    const parsed=new Response(response.body,{status:200,headers:response.headers});
    await readHistoryJson(parsed,signal,32*1024,value=>{const v=value as any;if(v?.admission!=='not-recorded'||v.intentId!==fallback.intentId||v.accountId!==fallback.accountId)throw Error('Unproven rejection');return true;});
    if(generation!==this.generation)throw Error('Execution session changed');
    const rejected:LocalIntent={...fallback,status:'rejected',risk:null,message:'Command rejected before dispatch. Refresh and review.'};this.mergeIntents([rejected]);return rejected;
   }
   const {payload}=await readHistoryJson(response,signal,32*1024,value=>{const rows=validateIntents([value],accounts);if(rows.length!==1||rows[0].intentId!==fallback.intentId)throw Error('Wrong command result');return rows[0];});
   if(generation!==this.generation)throw Error('Execution session changed');this.mergeIntents([payload]);return {...payload};
  }catch{return {...fallback};}finally{this.commandPending=false;}
 }
 find(account:ExecutionAccount){return this.entries.find(entry=>entry.account.id===account.id&&accountScope(entry.account)===accountScope(account)&&credentialScope(entry.account)===credentialScope(account)&&entry.account.identity.venue==='lighter'&&account.identity.venue==='lighter'&&entry.account.identity.owner===account.identity.owner.toLowerCase());}
 disconnect(){this.eventRelease?.();this.generation++;this.abort.abort();this.abort=new AbortController();this.pending=null;this.token='';this.entries=[];this.unprotectedPolicy=false;}
}
