import {expect,it} from 'vitest';
import {candleValueArea,PositioningRangePreview} from '../src/chart/positioning-range';
import type {FootprintBar} from '../src/feed/protocol';
const bar=(volumes=[10,20,50,10,10])=>({rowSize:10,cells:volumes.map((v,i)=>({price:100+i*10,bidVol:v/2,askVol:v/2})),coverage:'observed',gapBefore:false} as FootprintBar);
it('derives the contiguous 70% area from actual price-volume rows, using row edges',()=>{
 expect(candleValueArea(bar())).toEqual({low:110,high:130,partial:false});
 expect(candleValueArea(bar([100]))).toEqual({low:100,high:110,partial:false});
 expect(candleValueArea({...bar(),coverage:'partial'})).toMatchObject({partial:true});
 expect(candleValueArea({...bar(),gapBefore:true})).toMatchObject({partial:true});
});
it('does not invent value area from OHLC, empty, invalid or capacity-limited observations',()=>{
 for(const input of [undefined,bar([0]),{...bar(),rowSize:0},{...bar(),coverage:'capacity-limited'},{...bar(),cells:[{price:NaN,bidVol:1,askVol:2}]}])expect(candleValueArea(input as any)).toBeNull();
});
it('the hover preview has no autoscale contribution and releases its transient state',()=>{
 const p=new PositioningRangePreview();let updates=0;p.attached({requestUpdate:()=>updates++} as any);expect(p.autoscaleInfo()).toBeNull();
 p.set({timeMs:60000,endMs:120000,low:100,high:110,side:'shorts',venue:'hyperliquid',reference:'Binance chart candle',partial:false});
 expect(p.diagnostics().active).toBe(true);p.set(p.diagnostics().range);expect(updates).toBe(1);p.set(null);expect(p.diagnostics().active).toBe(false);
 p.detached();expect(p.diagnostics().range).toBeNull();
});

import {positioningRangeLabel} from '../src/chart/positioning-range';
import {amountCaption} from '../src/chart/venue-label';
it('labels combined hover/drawing quantities as TOTAL without attributing them to the first venue',()=>{
 const range={aggregate:true,timeMs:0,endMs:60000,low:100,high:110,side:'longs' as const,venue:'binance' as const,reference:'BTC chart',partial:false,baseAmount:670,quoteAmount:40200000};
 expect(positioningRangeLabel(range)).toBe('TOTAL · Net Longs · candle VA 70% (proxy)');
 expect(amountCaption(range,'btc')).toBe('TOTAL 670 BTC');
 expect(amountCaption(range,'usdt')).toContain('USD quote');
});

import {candlePocCell} from '../src/chart/positioning-range';
it('uses only the highest-volume cell and retains its bid and ask volumes',()=>{
 expect(candlePocCell(bar())).toEqual({low:120,high:130,bidVolume:25,askVolume:25,partial:false});
 expect(candlePocCell(bar([20,20]))).toMatchObject({low:100,high:110});
 expect(candlePocCell({...bar(),coverage:'partial'})).toMatchObject({partial:true});
 expect(candlePocCell({...bar(),coverage:'capacity-limited'})).toBeNull();
 expect(candlePocCell(bar([0]))).toBeNull();
 expect(candlePocCell({...bar(),cells:[{price:100,bidVol:-1,askVol:50}]} as any)).toBeNull();
});
