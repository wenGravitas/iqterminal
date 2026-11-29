import Decimal from 'decimal.js';
import type {VenueOrder,OrderIntent,ExecutionSnapshot} from './foundation/domain';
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
