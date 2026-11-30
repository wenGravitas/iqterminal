import {footprintKeyOf} from '../src/feed/protocol';
import {expect,it} from 'vitest';
import {FootprintAccumulator,type NormalizedExecution} from '../src/feed/footprint';
import {listingId,type Listing} from '../src/market-identity';
const m:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other',tickSize:.01};
const print=(n=1,patch:Partial<NormalizedExecution>={}):NormalizedExecution=>({venue:'lighter',market:'perpetual',nativeSymbol:'0',instrumentId:m.id,base:'ETH',quote:'USD',settlement:'USDC',granularity:'individual-trade',executionId:`${m.id}:trade:${n}`,timeMs:1800000001000,eventTimeMs:1800000001000,price:100.01,quantity:2.5,priceText:'100.01',quantityText:'2.5',quoteNotionalText:'250.025',side:'buy',...patch});
it('uses native base/quote values and provenance without converting to BTC/USDT or claiming aggregate fills',()=>{
 const a=new FootprintAccumulator('1m',.01,100,{},m);expect(a.ingest(print())).toBe('applied');expect(a.ingest(print(2,{side:'sell',quantity:.5,quantityText:'.5',quoteNotionalText:'50.005'}))).toBe('applied');
 expect(a.snapshot()[0]).toMatchObject({source:'lighter-trade',granularity:'individual-trade',instrumentId:m.id,nativeSymbol:'0',base:'ETH',quote:'USD',settlement:'USDC',coverage:'partial',delta:2,quoteDelta:200.02,cells:[{price:100,bidVol:.5,askVol:2.5,bidNotional:50.005,askNotional:250.025}],aggregateRecordCount:2});
});
it('rejects colliding native instruments, denominations and products without changing retained observations',()=>{
 const a=new FootprintAccumulator('1m',.01,100,{},m);a.ingest(print());const before=a.snapshot();
 for(const patch of [{venue:'binance' as const},{instrumentId:'lighter:perpetual:1:USDC'},{nativeSymbol:'1'},{base:'BTC'},{quote:'USDT'},{settlement:'USD'},{market:'spot' as const},{granularity:'aggregate-trade' as const},{executionId:'lighter:perpetual:1:USDC:trade:1'}])expect(a.ingest(print(2,patch))).toBe('invalid-grid');expect(a.snapshot()).toEqual(before);
 const legacy=new FootprintAccumulator('1m',.01,100);expect(legacy.ingest(print())).toBe('invalid-grid');expect(legacy.snapshot()).toEqual([]);
});
it('retains explicit first-bar/gap coverage and incumbent capacity bounds for native observations',()=>{
 const a=new FootprintAccumulator('1m',.01,100,{maxBars:2,maxCells:2,maxCellsPerBar:1},m);a.ingest(print());a.markGap();expect(a.snapshot()[0].coverage).toBe('gapped');expect(a.ingest(print(2,{price:101.01}))).toBe('capacity');expect(a.snapshot()[0].coverage).toBe('capacity-limited');
 a.markGap(1800000060000);a.ingest(print(3,{timeMs:1800000061000}));a.ingest(print(4,{timeMs:1800000121000}));expect(a.barCount).toBeLessThanOrEqual(2);expect(a.cellCount).toBeLessThanOrEqual(2);expect(a.snapshot()[0].gapBefore).toBe(true);
});
it('restores only the exact native profile and preserves history on a rejected restore',()=>{
 const a=new FootprintAccumulator('1m',.01,100,{},m);a.ingest(print());const bars=a.snapshot(),b=new FootprintAccumulator('1m',.01,100,{},m);b.restore(bars);expect(b.snapshot()).toEqual(bars);expect(()=>b.restore([{...bars[0],base:'BTC'}])).toThrow('identity');expect(b.snapshot()).toEqual(bars);expect(()=>new FootprintAccumulator('1m',.01,100).restore(bars)).toThrow('requires its profile');
 const spot={...m,product:'spot' as const,native:'2048',quote:'USDC',settlement:undefined};spot.id=listingId(spot);const c=new FootprintAccumulator('1m',.01,100,{},spot);expect(c.ingest(print(1,{instrumentId:spot.id,executionId:`${spot.id}:trade:1`,nativeSymbol:spot.native,market:'spot',quote:'USDC',settlement:undefined}))).toBe('applied');expect(c.latest).toMatchObject({instrumentId:spot.id,quote:'USDC',source:'lighter-trade'});expect(()=>c.restore(bars)).toThrow('identity');
});
it('requires a matching metadata tick grid and base-sized Lighter profile',()=>{
 expect(()=>new FootprintAccumulator('1m',.1,10,{},m)).toThrow('profile');expect(()=>new FootprintAccumulator('1m',.01,100,{}, {...m,quantityUnit:'contracts'})).toThrow('profile');
});

it('keys native configurations by exact instrument identity including settlement',()=>{
 const other={...m,settlement:'USDT'};other.id=listingId(other);const series={venue:'lighter' as const,market:'perpetual' as const,interval:'1m' as const,instrument:m};expect(footprintKeyOf(series,1)).not.toBe(footprintKeyOf({...series,instrument:other},1));
});
