import {it,expect} from 'vitest';
import {matchesReviewedOrder,reviewedOrderTerms,observesModification} from '../src/trading/order-modification';
import {rehearsalAccounts,simulatedSnapshot} from '../src/trading/foundation/simulator';
import type {VenueOrder} from '../src/trading/foundation/domain';
const account=rehearsalAccounts()[2];
const order:VenueOrder={accountId:account.id,orderId:'12',nativeMarketId:1,productKind:'perp',symbol:'BTC',side:'sell',reduceOnly:true,nativeType:'stop-loss-limit',nativeVersion:8,initialSize:'0.03',filledSize:'0.01',size:'0.02',price:'98000',triggerPrice:'99000',clientOrderId:'0',status:'pending'};
const record={operation:'modify',accountId:account.id,orderId:'12',nativeMarketId:1,productKind:'perp',base:'BTC',execution:{side:'sell' as const,reduceOnly:true,price:'98000',triggerPrice:'99000',nativeModification:{baseAmount:'3000',totalSize:'0.03',orderVersion:8,nativeType:'stop-loss-limit'}}};
it('binds reviews to quantities, version, native identity, activation and price',()=>{
 const review=reviewedOrderTerms(order);expect(matchesReviewedOrder(review,{...order})).toBe(true);
 for(const patch of [{orderId:'13'},{nativeMarketId:2},{nativeVersion:9},{size:'0.01'},{filledSize:'0.02'},{triggerStatus:'mark-price'},{price:'97000'}])expect(matchesReviewedOrder(review,{...order,...patch})).toBe(false);
 expect(matchesReviewedOrder({...review,extra:'ignored'},order)).toBe(false);expect(matchesReviewedOrder(undefined,order)).toBe(false);
});
it('observes only the exact modified version and terms, including after more partial fills',()=>{
 const snapshot={...simulatedSnapshot(account,Date.now()),ordersComplete:true,orders:[order]};expect(observesModification(record,snapshot)).toBe(true);
 expect(observesModification(record,{...snapshot,orders:[{...order,filledSize:'0.02',size:'0.01'}]})).toBe(true);
 for(const patch of [{nativeVersion:7},{nativeVersion:9},{orderId:'13'},{nativeMarketId:2},{nativeType:'stop-loss'},{side:'buy' as const},{reduceOnly:false},{initialSize:'0.04'},{triggerPrice:'99500'},{price:'97500'},{status:'filled'}])expect(observesModification(record,{...snapshot,orders:[{...order,...patch}]})).toBe(false);
 expect(observesModification(record,{...snapshot,ordersComplete:false})).toBe(false);expect(observesModification(record,{...snapshot,orders:[]})).toBe(false);
 expect(observesModification({...record,execution:{...record.execution,nativeModification:{baseAmount:'3000',orderVersion:8}}},snapshot)).toBe(false);
});
