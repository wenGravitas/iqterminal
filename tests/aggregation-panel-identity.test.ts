import {expect,it,vi} from 'vitest';
import {CandlePanel} from '../src/panel';
import type {Candle} from '../src/feed/protocol';
const candle=(ordinal:number):Candle=>({t:1000,o:100,h:110,l:90,c:101,v:1,revision:1,closed:true,aggregationId:`event:${ordinal}`,aggregationOrdinal:ordinal,aggregationCloseMs:1000});
function panel(){const p=Object.create(CandlePanel.prototype) as any;Object.assign(p,{candles:[],nativeCandleVersions:{retain:vi.fn()}});return p;}
it('the actual panel merge retains distinct event IDs and replaces corrections at stable positions',()=>{
 const p=panel();p.mergeCandles([candle(3),candle(1),candle(2)]);p.mergeCandles([{...candle(2),c:105,revision:2}]);expect(p.candles.map((c:Candle)=>[c.aggregationOrdinal,c.c])).toEqual([[1,101],[2,105],[3,101]]);
});
it('the actual panel merge refuses conflicting batches before changing a valid prefix',()=>{
 const p=panel();p.mergeCandles([candle(1)]);const original=structuredClone(p.candles);
 for(const input of [[candle(2),{...candle(1),aggregationId:'other'}],[{...candle(2),aggregationId:'event:1'}],[candle(2),{...candle(3),aggregationOrdinal:undefined,aggregationId:undefined,aggregationCloseMs:undefined}]]){expect(()=>p.mergeCandles(input)).toThrow();expect(p.candles).toEqual(original);}
});
it('event trimming retains logical positions rather than deduplicating tied times through the native viewport ledger',()=>{
 const p=panel();p.nativeCandleDemand={from:1000,to:2000};p.mergeCandles(Array.from({length:5001},(_,i)=>candle(i)));expect(p.candles).toHaveLength(5000);expect(p.candles[0].aggregationOrdinal).toBe(1);expect(p.candles.at(-1).aggregationOrdinal).toBe(5000);
});
