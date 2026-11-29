import Decimal from 'decimal.js';
import type {ExecutionAccount,VenueOrder,Fill} from './domain.ts';
type Row=Record<string,any>;
/** Native uint64 identifiers stay decimal strings across Python/JSON/DOM. */
export function nativeId(value:unknown){
 const id=typeof value==='number'&&Number.isSafeInteger(value)?String(value):value;
 if(typeof id!=='string'||!/^\d{1,20}$/.test(id)||BigInt(id)>18446744073709551615n)throw Error('Inexact native Lighter identifier');return BigInt(id).toString();
}
function amount(value:unknown,positive=false){if(typeof value!=='string'||value.length>64||!/^\d+(?:\.\d+)?$/.test(value)||!new Decimal(value).isFinite()||(positive&&new Decimal(value).lte(0)))throw Error('Invalid native Lighter amount');return value;}
function market(row:Row,markets:Row[],id:unknown){const kind=row.market_kind==='perps'?'perp':row.market_kind==='spot'?'spot':null;
 if(!kind||!Number.isSafeInteger(id)||Number(id)<0||markets.filter(m=>m.market_id===id&&m.market_type===kind&&m.symbol===row.market_symbol).length!==1)throw Error('Lighter native market identity is unverified');return kind;}
export function normalizeLighterOrders(account:ExecutionAccount,values:unknown[],markets:Row[],history=false):VenueOrder[]{
 if(account.identity.venue!=='lighter'||values.length>512)throw Error('Lighter order account or bound invalid');const identity=account.identity;
 const orders=values.map((value:any)=>{
  if(!value||value.owner_account_index!==identity.accountIndex||typeof value.is_ask!=='boolean'||typeof value.reduce_only!=='boolean'||typeof value.status!=='string'||value.status.length>80)throw Error('Authenticated Lighter order account or native market identity is unverified');
  const productKind=market(value,markets,value.market_index),orderId=nativeId(value.order_index),clientOrderId=nativeId(value.client_order_index);
  if(BigInt(clientOrderId)>281474976710655n)throw Error('Lighter client identifier exceeds native 48-bit range');
  if(value.type!==undefined&&(typeof value.type!=='string'||value.type.length>64))throw Error('Invalid native order type');
  if(value.trigger_status!==undefined&&(typeof value.trigger_status!=='string'||value.trigger_status.length>64))throw Error('Invalid native trigger state');
  if(value.order_expiry!==undefined&&(!Number.isSafeInteger(value.order_expiry)||value.order_expiry < -1))throw Error('Invalid native order expiry');
  if(value.order_version!==undefined&&(!Number.isSafeInteger(value.order_version)||value.order_version<0||value.order_version>281474976710655))throw Error('Invalid native order version');
  const conditional=['stop-loss','take-profit','stop-loss-limit','take-profit-limit'].includes(value.type);
  const triggerPrice=conditional?amount(value.trigger_price,true):undefined;
  const order:VenueOrder={accountId:account.id,symbol:value.market_symbol,orderId,clientOrderId,nativeMarketId:value.market_index,productKind,nativeType:value.type,nativeVersion:value.order_version,triggerStatus:value.trigger_status,nativeExpirySeconds:value.order_expiry,nativeTimeInForce:value.time_in_force,size:amount(value.remaining_base_amount),price:amount(value.price,!history&&!conditional),triggerPrice,side:value.is_ask?'sell':'buy',reduceOnly:value.reduce_only,status:value.status};
  if(value.initial_base_amount!==undefined)order.initialSize=amount(value.initial_base_amount);
  if(value.filled_base_amount!==undefined)order.filledSize=amount(value.filled_base_amount);
  if(history){order.initialSize=amount(value.initial_base_amount);order.filledSize=amount(value.filled_base_amount);if(!Number.isSafeInteger(value.updated_at)||value.updated_at<0)throw Error('Order history timestamp unavailable');order.updatedAt=value.updated_at;}
  return order;
 });
 if(new Set(orders.map(o=>o.orderId)).size!==orders.length)throw Error('Duplicate native Lighter order');return orders;
}
export function normalizeLighterFills(account:ExecutionAccount,values:unknown[],markets:Row[]):Fill[]{
 if(account.identity.venue!=='lighter'||values.length>100)throw Error('Lighter fill account or bound invalid');const index=account.identity.accountIndex,fills:Fill[]=[];
 for(const value of values as Row[]){
  const productKind=market(value,markets,value.market_id),id=nativeId(value.trade_id_str??value.trade_id),size=amount(value.size,true),price=amount(value.price,true);
  if(!Number.isSafeInteger(value.timestamp)||value.timestamp<0)throw Error('Lighter fill timestamp unavailable');
  const sides=[['sell','ask'],['buy','bid']] as const;let owned=false;
  for(const [side,prefix] of sides)if(value[`${prefix}_account_id`]===index){owned=true;fills.push({accountId:account.id,id:`${id}:${side}`,orderId:nativeId(value[`${prefix}_id_str`]??value[`${prefix}_id`]),symbol:value.market_symbol,nativeMarketId:value.market_id,productKind,side,size,price,fee:null,time:value.timestamp});}
  if(!owned)throw Error('Lighter fill belongs to a different account');
 }
 if(new Set(fills.map(f=>f.id)).size!==fills.length)throw Error('Duplicate native Lighter fill');return fills;
}
