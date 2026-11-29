import {it,expect} from 'vitest';
import {positionProtection} from '../src/trading/position-protection';
import {rehearsalAccounts,simulatedSnapshot} from '../src/trading/foundation/simulator';
import type {VenueOrder} from '../src/trading/foundation/domain';
const account={...rehearsalAccounts()[2],mode:'read-only' as const},now=100000;
const position={symbol:'BTC',nativeMarketId:1,productKind:'perp' as const,size:'2',entryPrice:'100',notional:'200',unrealizedPnl:'0'};
const stop:VenueOrder={accountId:account.id,symbol:'BTC',orderId:'123',clientOrderId:'10',nativeMarketId:1,productKind:'perp',side:'sell',size:'2',price:'89',triggerPrice:'90',reduceOnly:true,status:'pending',nativeType:'stop-loss-limit',triggerStatus:'mark-price',nativeExpirySeconds:-1};
const snapshot=(orders:VenueOrder[])=>({...simulatedSnapshot(account,now),positions:[position],orders,ordersComplete:true});
it('reports largest armed stop and target coverage without summing linked orders',()=>{
 const value=positionProtection(account,snapshot([stop,{...stop,orderId:'124',nativeType:'take-profit-limit',price:'110',triggerPrice:'111'}]),position,true,now);
 expect(value).toMatchObject({state:'covered',stopPercent:'100',targetPercent:'100'});expect(value.detail).toContain('limit 89');
 const half={...stop,size:'1'};expect(positionProtection(account,snapshot([half,{...half,orderId:'125'}]),position,true,now)).toMatchObject({state:'partial',stopPercent:'50'});
 expect(positionProtection(account,snapshot([{...stop,size:'4'}]),position,true,now).stopPercent).toBe('100');
});
it('excludes wrong native identities, side, non-reduce-only and canceled/expired stops',()=>{
 for(const patch of [{nativeMarketId:0},{accountId:'other'},{productKind:'spot' as const},{side:'buy' as const},{reduceOnly:false},{status:'canceled-oco'},{nativeExpirySeconds:99}])expect(positionProtection(account,snapshot([{...stop,...patch}]),position,true,now).state).toBe('missing');
 const short={...position,size:'-2'},state={...snapshot([{...stop,side:'buy' as const}]),positions:[short]};expect(positionProtection(account,state,short,true,now).state).toBe('covered');
});
it('does not infer child activation or size from a pending transaction or zero-size order',()=>{
 for(const patch of [{triggerStatus:'parent-order'},{triggerStatus:undefined},{size:'0'},{status:'in-progress'},{triggerStatus:'unrecognized'}])expect(positionProtection(account,snapshot([{...stop,...patch}]),position,true,now)).toMatchObject({state:'unverified',stopPercent:null});
 expect(positionProtection(account,snapshot([{...stop,status:'open',triggerStatus:'na'}]),position,true,now).label).toBe('Check stop execution');
});
it('never calls stale, disconnected, incomplete or changed-position observations protected',()=>{
 for(const patch of [{asOf:now-15001},{asOf:now+1},{ordersComplete:false},{scope:'wrong'},{positions:[{...position,size:'3'}]}])expect(positionProtection(account,{...snapshot([stop]),...patch},position,true,now).state).toBe('unverified');
 expect(positionProtection(account,snapshot([stop]),position,false,now).state).toBe('unverified');
});
it('recomputes coverage after partial closes, corrections and OCO cancellation',()=>{
 const half={...stop,size:'1'};expect(positionProtection(account,snapshot([half]),position,true,now).stopPercent).toBe('50');
 const remaining={...position,size:'1'};expect(positionProtection(account,{...snapshot([half]),positions:[remaining]},remaining,true,now).stopPercent).toBe('100');
 expect(positionProtection(account,{...snapshot([]),positions:[remaining]},remaining,true,now).state).toBe('missing');
});
