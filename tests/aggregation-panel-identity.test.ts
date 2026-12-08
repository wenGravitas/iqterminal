import {expect,it,vi} from 'vitest';
import {CandlePanel} from '../src/panel';
import type {Candle,FootprintBar} from '../src/feed/protocol';
import {executionFootprint} from '../src/feed/execution-footprints';
import {EXECUTION_FIXTURE_NOW as NOW,executionFixtureResponse} from './fixtures/execution-aggregation';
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
it('the actual footprint panel retains tied timestamps, stable corrections and ordinal retention',()=>{
 const p=panel(),response=executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'footprint'}),bars=response.candles.map((b,i)=>executionFootprint(b,response,i+1));p.footprintBars=[];
 p.mergeFootprints([...bars].reverse(),bars[0]!.time,0);expect(p.footprintBars.map((b:FootprintBar)=>b.aggregationId)).toEqual(bars.map(b=>b.aggregationId));
 p.mergeFootprints([{...bars[1]!,revision:3}],bars[0]!.time,1);expect(p.footprintBars).toHaveLength(1);expect(p.footprintBars[0]).toMatchObject({aggregationOrdinal:1,revision:3});
});
it('the actual footprint panel refuses identity conflicts before publishing any patch prefix',()=>{
 const p=panel(),response=executionFixtureResponse({from:NOW-900000,to:NOW+5000,detail:'footprint'}),bars=response.candles.map((b,i)=>executionFootprint(b,response,i+1));p.footprintBars=[bars[0]];const original=structuredClone(p.footprintBars);
 for(const bad of [{...bars[0]!,aggregationId:'other'},{...bars[1]!,aggregationId:bars[0]!.aggregationId},{...bars[1]!,aggregationOrdinal:undefined}]){expect(()=>p.mergeFootprints([bars[1],bad],bars[0]!.time,0)).toThrow();expect(p.footprintBars).toEqual(original);}
});
it('replays panel-cached Footprints after a TRev candle component expands',()=>{
 const older={...candle(1),aggregationOrderKey:1,aggregationFirstExecution:'binance:perpetual:BTCUSDT:agg:1'},latest={...candle(2),aggregationOrderKey:2,aggregationFirstExecution:'binance:perpetual:BTCUSDT:agg:2'};
 const p=panel(),bars=[{aggregationId:'event:1',aggregationOrderKey:1,cells:[]},{aggregationId:'event:2',aggregationOrderKey:2,cells:[]}];
 p.candles=[older,latest];p.selection={type:'footprint',aggregation:{version:1,kind:'trend-reversal',continuation:'12',reversal:'8',distanceUnit:'ticks'}};
 p.executionCatalogue=null;p.executionMetadataDomain='domain';p.executionRenderedDomain='domain';p.executionFollowing=false;p.executionKeys=new Set([2]);p.executionRuns=[];p.executionSelection={choose:()=>({first:1,last:2,keys:[1,2],ids:['event:1','event:2'],origins:[],active:true,before:'none',after:'none'})};
 p.engine={setExecutionComponentKeys:vi.fn(()=>true),setFootprintBars:vi.fn(),setFootprintAnalysisSummaries:vi.fn()};p.footprintBars=bars;p.footprintAnalysisSummaries=new Map();p.footprintDataWanted=()=>true;
 const rebuild=p.syncExecutionComponent(false,[older],true);expect(rebuild).toBe(false);expect(p.executionComponentFootprintSyncPending).toBe(true);
 p.syncPendingExecutionFootprints();expect(p.engine.setFootprintBars).toHaveBeenCalledWith(bars,true);expect(p.executionComponentFootprintSyncPending).toBe(false);
});
