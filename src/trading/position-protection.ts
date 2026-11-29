import Decimal from 'decimal.js';
import {accountScope,type ExecutionAccount,type ExecutionSnapshot,type Exposure,type VenueOrder} from './foundation/domain';
export interface PositionProtection {
 state:'unverified'|'missing'|'partial'|'covered';label:string;detail:string;stopPercent:string|null;targetPercent:string|null;
}
/** Describe observed orders, never a guarantee of execution or an inferred group allocation. */
export function positionProtection(account:ExecutionAccount,snapshot:ExecutionSnapshot|null,position:Exposure,authenticated:boolean,now=Date.now()):PositionProtection{
 const unknown=(detail:string):PositionProtection=>({state:'unverified',label:'Protection unverified',detail,stopPercent:null,targetPercent:null});
 if(!authenticated||!snapshot||account.identity.venue!=='lighter'||snapshot.venue!=='lighter'||snapshot.scope!==accountScope(account)||snapshot.accountId!==account.id||snapshot.environment!==account.environment||!snapshot.ordersComplete||!Number.isFinite(snapshot.asOf)||now<snapshot.asOf||now-snapshot.asOf>15000)return unknown('Refresh authenticated account state to verify remaining protection.');
 const current=snapshot.positions.find(p=>p.nativeMarketId===position.nativeMarketId&&p.productKind==='perp');
 if(!Number.isSafeInteger(position.nativeMarketId)||position.productKind!=='perp'||!current||current.size!==position.size||current.symbol!==position.symbol)return unknown('The native position changed; refresh before assessing protection.');
 const size=new Decimal(position.size).abs();if(!size.isFinite()||size.lte(0))return unknown('No nonzero native position is confirmed.');
 const side=new Decimal(position.size).gt(0)?'sell':'buy';
 const candidates=snapshot.orders.filter(o=>o.accountId===account.id&&o.nativeMarketId===position.nativeMarketId&&o.productKind==='perp'&&o.symbol===position.symbol&&o.reduceOnly&&o.side===side);
 let unresolvedStop=false,workingStop=false;const active:{stop:VenueOrder[];target:VenueOrder[]}={stop:[],target:[]};
 for(const o of candidates){
  const kind=['stop-loss','stop-loss-limit'].includes(o.nativeType??'')?'stop':['take-profit','take-profit-limit'].includes(o.nativeType??'')?'target':null;if(!kind)continue;
  if(o.status==='filled'||o.status==='canceled'||o.status.startsWith('canceled-'))continue;
  if(o.nativeExpirySeconds!==undefined&&o.nativeExpirySeconds!==-1&&o.nativeExpirySeconds*1000<=now)continue;
  // Pending mark-price orders are waiting for their trigger. Parent-order and unknown states are not armed proof.
  if(!['open','pending'].includes(o.status)||o.triggerStatus!=='mark-price'||!o.triggerPrice||new Decimal(o.triggerPrice).lte(0)||new Decimal(o.size).lte(0)){
   if(kind==='stop'){unresolvedStop=true;workingStop=o.status==='open'&&['na','ready'].includes(o.triggerStatus??'')||workingStop;}continue;
  }
  active[kind].push(o);
 }
 const largest=(rows:VenueOrder[])=>rows.reduce<VenueOrder|undefined>((best,o)=>!best||new Decimal(o.size).gt(best.size)?o:best,undefined);
 const stop=largest(active.stop),target=largest(active.target);
 const percent=(o:VenueOrder|undefined)=>o?Decimal.min(100,new Decimal(o.size).div(size).mul(100)).toDecimalPlaces(2,Decimal.ROUND_DOWN).toFixed():null;
 const stopPercent=percent(stop),targetPercent=percent(target);
 const state:PositionProtection['state']=stop?(new Decimal(stop.size).gte(size)?'covered':'partial'):unresolvedStop?'unverified':'missing';
 const label=stop?`Stop covers ${stopPercent}%`:workingStop?'Check stop execution':unresolvedStop?'Stop not confirmed active':'No confirmed stop';
 const describe=(o:VenueOrder|undefined,name:string)=>o?`${name} #${o.orderId}: ${o.size} ${position.symbol} at trigger ${o.triggerPrice}${o.nativeType?.endsWith('-limit')?`, limit ${o.price}`:''}.`:'';
 return {state,label,stopPercent,targetPercent,detail:[describe(stop,'Largest armed stop'),describe(target,'Largest armed target'),!stop?'No armed stop with a confirmed positive quantity was found.':'',unresolvedStop?'Other stop quantities or activation states remain unverified.':'','Linked orders are not summed. Orders can change or fail to fill; conditional limits can remain unfilled through a gap.'].filter(Boolean).join(' ')};
}
