import {expect,it} from 'vitest';
import {parseLighterTrades} from '../src/feed/lighter-trades';
import {listingId,type Listing} from '../src/market-identity';
const listing:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'};
const trade={trade_id:43015681750,trade_id_str:'43015681750',market_id:0,type:'trade',price:'1677.75',size:'0.0005',is_maker_ask:true,timestamp:1796016581307};
const message={type:'subscribed/trade',channel:'trade:0',nonce:29351945206,trades:[trade],liquidation_trades:[{type:'liquidation'}]};
it('normalizes verified native decimals and aggressor direction without duplicating liquidation payloads',()=>{
 const result=parseLighterTrades(message,listing,1796016581400)!;expect(result.kind).toBe('snapshot');expect(result.trades).toHaveLength(1);expect(result.trades[0]).toMatchObject({venue:'lighter',instrumentId:listing.id,nativeSymbol:'0',base:'ETH',quote:'USD',settlement:'USDC',executionId:'lighter:perpetual:0:USDC:trade:43015681750',priceText:'1677.75',quantityText:'0.0005',quoteNotionalText:'0.838875',side:'buy',receivedAtMs:1796016581400});
 expect(parseLighterTrades({...message,type:'update/trade',nonce:message.nonce+100,trades:[{...trade,is_maker_ask:false}]},listing)?.trades[0].side).toBe('sell');
});
it('keeps spot, perpetual and exact large native trade identities distinct',()=>{
 const spot={...listing,product:'spot' as const,quote:'USDC',settlement:undefined};spot.id=listingId(spot);
 const id='90071992547409931234',wire={...message,trades:[{...trade,trade_id:Number(id),trade_id_str:id}]};
 expect(parseLighterTrades(wire,listing)?.trades[0].executionId).not.toBe(parseLighterTrades(wire,spot)?.trades[0].executionId);
 expect(parseLighterTrades(wire,listing)?.trades[0].executionId).toContain(id);
});
it('ignores other channels but rejects wrong native markets, ambiguous sides and malformed financial fields',()=>{
 expect(parseLighterTrades({...message,channel:'trade:1'},listing)).toBeNull();
 for(const patch of [{market_id:1},{is_maker_ask:undefined},{type:'liquidation'},{price:'NaN'},{price:'1e2'},{size:'0'},{timestamp:0},{trade_id:Infinity},{trade_id:'43015681750'},{trade_id_str:'other'},{trade_id_str:'123'}])expect(()=>parseLighterTrades({...message,trades:[{...trade,...patch}]},listing)).toThrow();
 for(const patch of [{nonce:-1},{type:'other'},{trades:Array(1025).fill(trade)},{liquidation_trades:null}])expect(()=>parseLighterTrades({...message,...patch},listing)).toThrow();
 expect(()=>parseLighterTrades(message,{...listing,status:'delisted'})).toThrow();expect(()=>parseLighterTrades(message,{...listing,quantityUnit:'contracts'})).toThrow();
});
