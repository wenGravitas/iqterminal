import {expect,it} from 'vitest';
import {parseLighterMarketStats} from '../src/feed/lighter-market-stats';
import type {Listing} from '../src/market-identity';
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto'};
const now=1796038102896;
const message=()=>({type:'subscribed/market_stats',channel:'market_stats:0',timestamp:now,market_stats:{market_id:0,symbol:'ETH',open_interest:'49202210.696016',open_interest_usd:'98404421.392032',mark_price:'1664.56',index_price:'1665.31',last_trade_price:'1664.22'}});
it('decodes a representative genuine ETH snapshot as exact reported USD notional, separately from base and settlement',()=>{
 expect(parseLighterMarketStats(message(),market,1,now+100)).toMatchObject({kind:'snapshot',observation:{instrumentId:market.id,base:'ETH',units:'USD',settlement:'USDC',measurement:'reported-usd-notional',valueDecimal:'98404421.392032',sourceTimeMs:now,observedAtMs:now+100,sourceTimeQuality:'api-frame-generation-ms',epoch:1,gapBefore:true}});
});
it('does not reinterpret the differently denominated open_interest field or derive base OI',()=>{
 const m=message();delete (m.market_stats as any).open_interest_usd;expect(()=>parseLighterMarketStats(m,market,1,now)).toThrow('USD notional');
});
it('keeps full update values exact and accepts a genuinely reported zero',()=>{
 const m=message();m.type='update/market_stats';m.market_stats.open_interest_usd='0.00000000000000000001';expect(parseLighterMarketStats(m,market,2,now)?.observation).toMatchObject({valueDecimal:'0.00000000000000000001',gapBefore:false,epoch:2});m.market_stats.open_interest_usd='0';expect(parseLighterMarketStats(m,market,2,now)?.observation.value).toBe(0);
});
it('ignores other channels but rejects native/product/unit collisions on its own channel',()=>{
 expect(parseLighterMarketStats({...message(),channel:'market_stats:1'},market,1,now)).toBeNull();
 for(const s of [{...message().market_stats,market_id:1},{...message().market_stats,symbol:'BTC'}])expect(()=>parseLighterMarketStats({...message(),market_stats:s},market,1,now)).toThrow('identity');
 for(const m of [{...market,product:'spot' as const},{...market,settlement:'USDT'},{...market,quantityUnit:'contracts' as const},{...market,status:'delisted'}])expect(()=>parseLighterMarketStats(message(),m,1,now)).toThrow('profile');
});
it('rejects seconds, future/invalid publication clocks and does not substitute a funding timestamp',()=>{
 for(const timestamp of [Math.floor(now/1000),now+5001,NaN,0,now+.1])expect(()=>parseLighterMarketStats({...message(),timestamp},market,1,now)).toThrow('timestamp');
 const m=message() as any;delete m.timestamp;m.market_stats.funding_timestamp=now;expect(()=>parseLighterMarketStats(m,market,1,now)).toThrow('timestamp');
 expect(()=>parseLighterMarketStats(message(),market,0,now)).toThrow('clock');
});
it('rejects malformed amounts, wrong message kinds and unsupported partial updates',()=>{
 for(const open_interest_usd of [-1,'-1','NaN','1e6','01','9'.repeat(41),undefined])expect(()=>parseLighterMarketStats({...message(),market_stats:{...message().market_stats,open_interest_usd}},market,1,now)).toThrow('notional');
 expect(()=>parseLighterMarketStats({...message(),type:'partial/market_stats'},market,1,now)).toThrow('type');
});
