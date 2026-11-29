import Decimal from 'decimal.js';
import {accountScope,credentialScope,type ExecutionAccount,type TradePlan,type VenueOrder,type OrderIntent,type ExecutionSnapshot} from './foundation/domain.ts';
import {validateInstrumentOrder,previewAllocation} from './foundation/risk.ts';
import type {DraftData} from './order-draft';
const reviewFields=['accountId','orderId','nativeMarketId','productKind','symbol','side','reduceOnly','nativeType','nativeTimeInForce','nativeVersion','initialSize','filledSize','size','price','triggerPrice','triggerStatus','nativeExpirySeconds','status'] as const;
export function reviewedOrderTerms(order:VenueOrder){return Object.fromEntries(reviewFields.map(k=>[k,order[k]??null]));}
export function matchesReviewedOrder(value:unknown,order:VenueOrder){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const row=value as Record<string,unknown>,expected=reviewedOrderTerms(order);
 return Object.keys(row).length===reviewFields.length&&reviewFields.every(k=>row[k]===expected[k]);
}
export function nativeModificationKind(order:VenueOrder):OrderIntent['kind']|null{
 return order.nativeType==='limit'?(order.nativeTimeInForce==='post-only'?'post-only':order.nativeTimeInForce==='immediate-or-cancel'?'ioc':order.nativeTimeInForce==='good-till-time'?'limit':null)
  :order.nativeType==='market'?'ioc':['stop-loss','stop-loss-limit'].includes(order.nativeType??'')?'stop-loss':['take-profit','take-profit-limit'].includes(order.nativeType??'')?'take-profit':null;
}
interface ModificationRecord {operation:string;accountId:string;nativeMarketId?:number;productKind?:string;orderId:string|null;base:string;execution?:Pick<OrderIntent,'side'|'price'|'triggerPrice'|'reduceOnly'|'nativeModification'>}
/** Exact observed terms prove this version is present; higher unrelated versions do not acknowledge it. */
export function observesModification(record:ModificationRecord,snapshot:ExecutionSnapshot){
 const e=record.execution,m=e?.nativeModification;
 if(record.operation!=='modify'||!e||!m?.totalSize||!m.nativeType||!snapshot.ordersComplete)return false;
 const order=snapshot.orders.find(o=>o.accountId===record.accountId&&o.orderId===record.orderId&&o.nativeMarketId===record.nativeMarketId&&o.productKind===record.productKind&&o.symbol===record.base);
 if(!order||!['open','pending'].includes(order.status)||order.nativeVersion!==m.orderVersion||order.nativeType!==m.nativeType||m.nativeTimeInForce!==undefined&&order.nativeTimeInForce!==m.nativeTimeInForce||order.side!==e.side||order.reduceOnly!==e.reduceOnly||order.initialSize===undefined)return false;
 try{return new Decimal(order.initialSize).eq(m.totalSize)&&new Decimal(order.price).eq(e.price)&&(e.triggerPrice===undefined?order.triggerPrice===undefined:order.triggerPrice!==undefined&&new Decimal(order.triggerPrice).eq(e.triggerPrice));}catch{return false;}
}

export interface OrderEdit {size:string;price:string;triggerPrice?:string}
export interface OrderModificationCommand {
 operation:'modify';confirmation:'TESTNET';accountId:string;scope:string;credentialScope:string;idempotencyKey:string;
 orderId:string;nativeMarketId:number;productKind:'perp';kind:OrderIntent['kind'];reduceOnly:boolean;size:string;triggerPrice?:string;
 reviewedOrder:ReturnType<typeof reviewedOrderTerms>;reviewedPositionSize:string;plan:TradePlan;
}
/** Validate a preview source without granting mutation authority. */
export function validateOrderEditSource(account:ExecutionAccount,data:DraftData,order:VenueOrder,now=Date.now()){
 const {snapshot,spec}=data;
 if(account.identity.venue!=='lighter'||!['read-only','testnet-authorized'].includes(snapshot.permission)||snapshot.accountId!==account.id||snapshot.scope!==accountScope(account)||snapshot.environment!==account.environment||snapshot.venue!=='lighter'||!snapshot.ordersComplete||!Number.isFinite(snapshot.asOf)||now<snapshot.asOf||now-snapshot.asOf>15000)throw Error('Fresh authenticated Lighter orders required');
 if(spec.venue!=='lighter'||spec.environment!==account.environment||!['BTC','ETH'].includes(spec.base)||order.productKind!=='perp'||order.nativeMarketId!==spec.marketId||order.symbol!==spec.base||order.accountId!==account.id)throw Error('Select this exact native perpetual in the trading panel');
 const current=snapshot.orders.find(o=>o.orderId===order.orderId&&o.nativeMarketId===order.nativeMarketId);
 if(!current||!matchesReviewedOrder(reviewedOrderTerms(order),current))throw Error('Order changed; refresh and review again');
 if(!order.reduceOnly)validateEntryEditControl(account,data,order);
 if(!/^\d{1,19}$/.test(order.orderId)||BigInt(order.orderId)>9223372036854775807n)throw Error('Invalid modification identity');
 if(!['open','pending'].includes(order.status)||order.nativeExpirySeconds!==undefined&&order.nativeExpirySeconds>=0&&order.nativeExpirySeconds*1000<=now)throw Error('Order is no longer working');
 const kind=nativeModificationKind(order);
 if(!kind||kind==='ioc')throw Error('This native order kind cannot be edited here');
 const conditional=kind==='stop-loss'||kind==='take-profit';
 if(conditional&&order.triggerStatus!=='mark-price')throw Error('Wait for a confirmed active trigger before editing');
 const ordinary=(v:unknown)=>typeof v==='string'&&v.length<=64&&/^\d+(?:\.\d+)?$/.test(v);
 if(!ordinary(order.initialSize)||!ordinary(order.filledSize)||!ordinary(order.size)||!Number.isSafeInteger(order.nativeVersion)||order.nativeVersion!<0||order.nativeVersion!>=281474976710655)throw Error('Native fill quantities and order version are required');
 if(!new Decimal(order.initialSize!).eq(new Decimal(order.filledSize!).plus(order.size)))throw Error('Native fill quantities disagree; refresh the order');
 return {kind,conditional};
}

/** Unfilled attached entry edits retain the controlling plan and require observed pending children. */
export function validateEntryEditControl(account:ExecutionAccount,data:DraftData,order:VenueOrder){
 const c=data.entryControl;
 if(!c||c.accountId!==account.id||c.scope!==accountScope(account)||c.nativeMarketId!==order.nativeMarketId||c.clientOrderId!==order.clientOrderId||c.plan.base!==order.symbol||c.plan.side!==order.side||c.kind!==nativeModificationKind(order))throw Error('Entry edits require the matching original controlling risk plan');
 if(order.filledSize===undefined||!new Decimal(order.filledSize).isZero())throw Error('Partially filled entry editing is not yet qualified');
 if(!c.protection?.stop||c.plan.stopPercent!=='100')throw Error('Entry edit requires original native attached stop protection');
 for(const [key,child] of Object.entries(c.protection)){
  const matches=data.snapshot.orders.filter(o=>o.accountId===account.id&&o.nativeMarketId===order.nativeMarketId&&o.productKind==='perp'&&o.clientOrderId===child.clientOrderId);
  const o=matches[0];
  if(matches.length!==1||!o||o.symbol!==order.symbol||!o.reduceOnly||o.side===order.side||o.status!=='pending'||o.triggerStatus!=='parent-order'||o.nativeType!==(key==='stop'?'stop-loss-limit':'take-profit-limit')||!new Decimal(o.size).isZero()||o.price!==child.price||o.triggerPrice!==child.triggerPrice)throw Error('Original attached protection changed or is not fully observed; refresh before editing');
 }
 return c;
}

/** Existing exits retain their native kind. Entry edits need their controlling risk plan. */
export function prepareOrderModification(account:ExecutionAccount,data:DraftData,order:VenueOrder,edit:OrderEdit,id:string,now=Date.now()):OrderModificationCommand{
 if(account.environment!=='testnet'||data.snapshot.permission!=='testnet-authorized')throw Error('Fresh authenticated Lighter testnet orders required');
 const {kind,conditional}=validateOrderEditSource(account,data,order,now),{snapshot,spec}=data;
 if(!/^modify-[\w-]{1,90}$/.test(id))throw Error('Invalid modification identity');
 validateInstrumentOrder(edit.size,edit.price,spec);
 if(conditional){if(!edit.triggerPrice)throw Error('A trigger price is required');validateInstrumentOrder(edit.size,edit.triggerPrice,spec);}
 else if(edit.triggerPrice!==undefined)throw Error('A limit order cannot acquire a trigger');
 if(!order.reduceOnly){
  const c=validateEntryEditControl(account,data,order),plan={...structuredClone(c.plan),entry:edit.price,createdAt:now,maxDelayMs:30000};
  const allocation=previewAllocation(account,{...snapshot,orders:snapshot.orders.filter(o=>o.orderId!==order.orderId)},spec,data.quote,plan,[],now,edit.size);
  if(allocation.status!=='ready')throw Error(allocation.reasons.join('; '));
  if(new Decimal(allocation.requestedRisk).gt(c.authorizedRisk))throw Error('Edit exceeds original authorized risk');
  return {operation:'modify',confirmation:'TESTNET',accountId:account.id,scope:accountScope(account),credentialScope:credentialScope(account),idempotencyKey:id,orderId:order.orderId,nativeMarketId:spec.marketId,productKind:'perp',kind,reduceOnly:false,size:edit.size,reviewedOrder:reviewedOrderTerms(order),reviewedPositionSize:'0',plan};
 }
 const position=snapshot.positions.find(p=>p.nativeMarketId===order.nativeMarketId&&p.productKind==='perp'&&p.symbol===order.symbol);
 if(!position||new Decimal(position.size).isZero()||new Decimal(edit.size).gt(new Decimal(position.size).abs())||(new Decimal(position.size).gt(0)?order.side!=='sell':order.side!=='buy'))throw Error('Remaining size must reduce the confirmed position');
 return {operation:'modify',confirmation:'TESTNET',accountId:account.id,scope:accountScope(account),credentialScope:credentialScope(account),idempotencyKey:id,orderId:order.orderId,nativeMarketId:spec.marketId,productKind:'perp',kind,reduceOnly:true,size:edit.size,...(conditional?{triggerPrice:edit.triggerPrice}:{}),reviewedOrder:reviewedOrderTerms(order),reviewedPositionSize:position.size,
  plan:{id,version:1,base:spec.base,side:order.side,entry:edit.price,stop:'0',risk:{mode:'fixed-cash',value:'0'},stopMode:'absolute',targets:[],stopPercent:'0',slippageBps:'0',maxDriftBps:'50',createdAt:now,maxDelayMs:30000}};
}
