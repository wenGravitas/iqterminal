import {MatrixRowExpansion,usableMatrixMid} from '../src/depth-matrix-presentation';
import {it,expect} from 'vitest';
import {lighterDepthColumn} from '../src/feed/lighter-depth-column';
import {listingId,type Listing} from '../src/market-identity';
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto'};
const depth={venue:'lighter' as const,environment:'mainnet' as const,nativeMarketId:0,nonce:10,epoch:1,asOf:1000,bids:[{price:'99',size:'2'}],asks:[{price:'101',size:'3'}],bidTruncated:false,askTruncated:false,complete:false as const};
it('projects exact native instrument units and keeps outside coverage unknown',()=>{
 const c=lighterDepthColumn(market,depth,{low:'98',high:'103'},'1',1100);expect(c).toMatchObject({source:market.id,quantityUnit:'ETH',notionalUnit:'USD',cursor:10,epoch:1});expect(c.rows.find(row=>row.index==='99')?.bidQuantity).toBe(2);expect(c.rows.find(row=>row.index==='98')?.bidCoverage).toBe('unknown');
});
it('rejects native, environment, status, base and quote mismatches without BTC fallback',()=>{
 for(const patch of [{native:'1'},{quote:'USDT'},{base:'SOL'},{status:'delisted'}]){const m={...market,...patch};m.id=listingId(m);expect(()=>lighterDepthColumn(m,depth,{low:'98',high:'103'},'1',1100)).toThrow();}
 expect(()=>lighterDepthColumn(market,{...depth,environment:'testnet'},{low:'98',high:'103'},'1',1100)).toThrow();expect(()=>lighterDepthColumn(market,depth,{low:'98',high:'103'},'1',6001)).toThrow();
});

it('keeps spot USDC quote separate from perpetual USD price and USDC settlement',()=>{
 const spot={...market,product:'spot' as const,quote:'USDC',settlement:undefined};spot.id=listingId(spot);
 expect(lighterDepthColumn(spot,depth,{low:'98',high:'103'},'1',1100).notionalUnit).toBe('USDC');
 for(const patch of [{quote:'USDC'},{settlement:undefined},{settlement:'USDT'}]){
  const changed={...market,...patch};changed.id=listingId(changed);
  expect(()=>lighterDepthColumn(changed,depth,{low:'98',high:'103'},'1',1100)).toThrow();
 }
});

it('uses qualified native identity for midpoint and mixed-row presentation',()=>{
 const native={...market,quote:'USD'};const c=lighterDepthColumn(native,depth,{low:'98',high:'103'},'10',1100);
 expect(usableMatrixMid(c)).toBe(false);expect(usableMatrixMid(c,native)).toBe(true);
 const mixed={...c,rows:[{index:'9',low:'90',high:'100',bidQuantity:2,askQuantity:3,bidNotional:198,askNotional:303,bidCoverage:'partial' as const,askCoverage:'partial' as const}]};
 const layout=new MatrixRowExpansion().layout(mixed.rows,[mixed],1100,native);expect(layout.positions[0].height).toBe(36);
});
