import Decimal from 'decimal.js';
import {accountScope,credentialScope,type ExecutionAccount,type Exposure,type TradePlan} from './foundation/domain';
import {protectedIocPrice,quantizeSize,validateInstrumentOrder} from './foundation/risk';
import type {DraftData} from './order-draft';
export type CloseAmount={percent:25|50|75|100}|{size:string};
export interface PositionCloseCommand {
 operation:'place';confirmation:'TESTNET';accountId:string;scope:string;credentialScope:string;idempotencyKey:string;
 nativeMarketId:number;productKind:'perp';kind:'ioc';reduceOnly:true;size:string;reviewedPositionSize:string;plan:TradePlan;
}
/** A reduction is not a new risk allocation. Its plan carries no invented stop or loss estimate. */
export function preparePositionReduction(account:ExecutionAccount,data:DraftData,position:Exposure,amount:CloseAmount,slippageBps:string,id:string,now=Date.now()):PositionCloseCommand{
 const {snapshot,spec}=data;
 if(account.environment!=='testnet'||account.identity.venue!=='lighter'||snapshot.permission!=='testnet-authorized'||snapshot.accountId!==account.id||snapshot.scope!==accountScope(account)||snapshot.environment!=='testnet'||snapshot.venue!=='lighter'||!snapshot.ordersComplete||!Number.isFinite(snapshot.asOf)||now<snapshot.asOf||now-snapshot.asOf>15000)throw Error('Fresh authenticated Lighter testnet positions required');
 if(spec.venue!=='lighter'||spec.environment!=='testnet'||!['BTC','ETH'].includes(spec.base)||position.productKind!=='perp'||position.nativeMarketId!==spec.marketId||position.symbol!==spec.base)throw Error('Select this exact native perpetual in the trading panel');
 const current=snapshot.positions.find(p=>p.nativeMarketId===spec.marketId&&p.productKind==='perp');
 if(!current||current.size!==position.size||current.symbol!==position.symbol||!new Decimal(current.size).isFinite()||new Decimal(current.size).isZero())throw Error('Position changed; refresh and review again');
 if(!/^close-[\w-]{1,90}$/.test(id))throw Error('Invalid close attempt identity');
 const total=new Decimal(current.size).abs();
 if('percent' in amount&&![25,50,75,100].includes(amount.percent))throw Error('Unsupported close percentage');
 const requested='percent' in amount?total.mul(amount.percent).div(100).toFixed():amount.size;
 const size=quantizeSize(requested,spec);
 // Check the requested amount too: rounding cannot disguise an over-sized request.
 if(new Decimal(requested).gt(total)||new Decimal(size).lte(0))throw Error('Close size must be positive and no greater than the position');
 const side=new Decimal(current.size).gt(0)?'sell':'buy';
 const entry=protectedIocPrice(side,slippageBps,spec,data.quote,now);validateInstrumentOrder(size,entry,spec);
 return {operation:'place',confirmation:'TESTNET',accountId:account.id,scope:accountScope(account),credentialScope:credentialScope(account),idempotencyKey:id,nativeMarketId:spec.marketId,productKind:'perp',kind:'ioc',reduceOnly:true,size,reviewedPositionSize:current.size,
  plan:{id,version:1,base:spec.base,side,entry,stop:'0',risk:{mode:'fixed-cash',value:'0'},stopMode:'absolute',targets:[],stopPercent:'0',slippageBps,maxDriftBps:'1000',createdAt:now,maxDelayMs:30000}};
}
