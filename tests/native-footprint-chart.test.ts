import {it,expect,vi} from 'vitest';
import {OpenAlgoCandleChart} from '../src/chart/openalgo';
import {supportsDepth,supportsFootprint,supportsNativeFootprint,type Candle,type FootprintBar} from '../src/feed/protocol';
import {config} from '../src/panel';
import type {Listing} from '../src/market-identity';
import {CandleDomain} from '../src/aggregation/candle-domain';
import {legacyAggregation} from '../src/aggregation/spec';
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',tickSize:.01,status:'active',sector:'Other'};
const selection={venue:'lighter' as const,market:'perpetual' as const,interval:'1m' as const,instrument:market};
const candle=(t=120000,c=100):Candle=>({t,o:90,h:110,l:80,c,v:500,closed:false,revision:1});
const footprint=(time=120):FootprintBar=>({time,open:101,high:102,low:99,close:101,revision:1,cells:[{price:100,bidVol:2,askVol:3,bidNotional:200,askNotional:300}],delta:1,minDelta:0,maxDelta:1,quoteDelta:100,minQuoteDelta:0,maxQuoteDelta:100,rowSize:1,source:'lighter-trade',granularity:'individual-trade',instrumentId:market.id,nativeSymbol:'0',base:'ETH',quote:'USD',settlement:'USDC',coverage:'partial',gapBefore:true,aggregateRecordCount:2});
function series(){let data:any[]=[];return {applyOptions:vi.fn(),setData:vi.fn((next:any[])=>{data=[...next];}),getData:()=>data,update:vi.fn((bar:any)=>{data=data.filter(b=>b.time!==bar.time).concat(bar).sort((a,b)=>a.time-b.time);})};}
function harness(native=true){
 const engine=Object.create(OpenAlgoCandleChart.prototype) as any,index=series(),prices=series(),painted={setOptions:vi.fn(),setBars:vi.fn(),stats:()=>[]};
 Object.assign(engine,{mode:'footprint',nativeFootprintCandles:false,disposed:false,visible:false,series:prices,footprintIndexSeries:index,footprint:painted,footprintTotalsPanes:new Map(),netPositioningPanes:new Map(),footprintBars:[],footprintTimes:[],candleTimes:[],pendingView:null,footprintActivity:{clear:vi.fn()},drawingLifecycle:{refresh:vi.fn()},captureView:()=>null,restoreView:vi.fn(),enqueueFootprintRefresh:vi.fn(),footprintUnits:'btc',footprintOptions:{imbalanceThreshold:0},stats:{footprintSets:0},chart:{setVisibleLogicalRange:vi.fn(),getVisibleLogicalRange:()=>({from:0,to:10}),dataLayer:{indexToTimeFloat:(i:number)=>60+i*60,timeToIndex:()=>1}}});
 Object.assign(engine,{candleDomain:new CandleDomain('time'),aggregation:legacyAggregation('1m'),candleTimer:{configure:vi.fn()},candleTimerEnabled:true});
 engine.setFootprintNativeCandles(native);return {engine,index,prices,painted};
}
it('native footprint capability and restore do not authorize collected BTC depth or totals',()=>{
 expect(supportsFootprint(selection)).toBe(true);expect(supportsDepth(selection)).toBe(false);expect(config({...selection,type:'footprint'}).type).toBe('footprint');
 for(const instrument of [{...market,native:'BTC'},{...market,quantityUnit:'contracts' as const},{...market,status:'delisted'},{...market,tickSize:0},{...market,quote:'EUR'},{...market,quote:'USDC'}])expect(supportsNativeFootprint({...selection,instrument})).toBe(false);
 const spot={...market,id:'lighter:spot:2048:',product:'spot' as const,native:'2048',name:'ETH/USDC',quote:'USDC',settlement:undefined};expect(supportsFootprint({...selection,market:'spot',instrument:spot})).toBe(true);
 expect(supportsFootprint({venue:'binance',interval:'1m'})).toBe(true);
});
it('native price index retains full history and ignores partial, late or evicted footprint OHLC',()=>{
 const {engine,index}=harness();engine.setSnapshot([candle(60000),candle()]);const initial=structuredClone(index.getData());
 engine.setFootprintBars([footprint()]);engine.applyFootprintPatch([{...footprint(60),close:9999}],60);engine.applyFootprintPatch([footprint(180)],180);
 expect(index.getData()).toEqual(initial);expect(engine.latestCandle().close).toBe(100);expect(engine.barCount).toBe(2);expect(engine.footprintBars).toHaveLength(1);
});
it('native candle corrections repaint OHLC without changing observed quantities and missing candles defer painting',()=>{
 const {engine,index,painted}=harness(),raw=footprint(),saved=structuredClone(raw);engine.setFootprintBars([raw]);engine.refreshVisibleFootprint();expect(painted.setBars).toHaveBeenLastCalledWith([]);
 engine.setSnapshot([candle()]);engine.refreshVisibleFootprint();expect(painted.setBars.mock.lastCall![0][0]).toMatchObject({open:90,high:110,low:80,close:100,cells:[{price:100.5,bidVol:2,askVol:3}]});
 engine.applyPatch([candle(120000,109)]);engine.refreshVisibleFootprint();expect(index.getData()[0].close).toBe(109);expect(painted.setBars.mock.lastCall![0][0].close).toBe(109);expect(raw).toEqual(saved);
});
it('incumbent footprint index continues to follow its collected execution bars',()=>{
 const {engine,index}=harness(false);engine.setSnapshot([candle()]);engine.setFootprintBars([footprint()]);expect(index.getData()[0].close).toBe(101);engine.applyFootprintPatch([{...footprint(),close:103}]);expect(index.getData()[0].close).toBe(103);
});

it('programmatic range changes enqueue a footprint viewport refresh',()=>{
 const {engine}=harness();engine.enqueueFootprintRefresh.mockClear();engine.setRange({from:4,to:9});expect(engine.chart.setVisibleLogicalRange).toHaveBeenCalledWith({from:4,to:9});expect(engine.enqueueFootprintRefresh).toHaveBeenCalledOnce();
});

it('native footprint keeps genuine historical candles visible without fabricating historical cells',()=>{
 const {engine,prices,painted}=harness();engine.setFootprintOptions({showCandle:true});engine.setSnapshot([candle(60000),candle(120000)]);
 expect(prices.applyOptions).toHaveBeenLastCalledWith(expect.objectContaining({visible:true}));expect(prices.getData()).toHaveLength(2);expect(engine.footprintBars).toHaveLength(0);expect(painted.setOptions).toHaveBeenLastCalledWith(expect.objectContaining({showCandle:false}));
 engine.setFootprintOptions({showCandle:false});expect(prices.applyOptions).toHaveBeenLastCalledWith(expect.objectContaining({visible:false}));
});
