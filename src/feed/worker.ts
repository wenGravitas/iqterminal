import {transferCvd} from './cvd-wire';
import {transferSnapshot} from './candle-wire';
import {transferBudget} from '../chart/resident-budget';
import {setHistoryTransferBudget} from './history-json';
import {cvdHistoryMode,usesTieredCvd} from './cvd-selection';
import {historyTrace,diagnosticEvent} from '../history/trace';
import {AggregationCapabilities} from './aggregation-capabilities';
import {AggregationMarketService} from './aggregation-service';
import {ExecutionAggregationService} from './execution-aggregation-service';
import {AggregationNativeReader} from './aggregation-native-reader';
import {historyScheduler} from './history-scheduler';
import {aggregationKey,legacyAggregation} from '../aggregation/spec';
import {TSizeService,readTSizePage} from '../trade-size/service';
import {LiquidationMapRouter} from './liquidation-map-router';
import{HeatmapTileSender}from'../liquidation-map/tile-wire';
import {materializedHeatmapEnabled} from '../liquidation-map/feature';
import {LiquidationHeatmapService} from './liquidation-heatmap-service';
import {NativeFootprintService} from './native-footprint-service';
import {LighterExecutionPool} from './lighter-execution-pool';
import {LighterQuoteStream} from '../trading/foundation/lighter-quote-stream';
import {LighterDepthService} from './lighter-depth-service';
import {LighterDepthRoute} from './lighter-depth-route';
import { CatalogueService } from './catalogue';
import {packMap} from '../liquidation-map/wire';
import {LiquidationMapService} from './liquidation-map-service';
import { collectorReads } from './collector-reads';
import { LiquidationService, defaultLiquidationTransport } from './liquidation-service';
import { BybitExecutionService } from './bybit-service';
import { CvdService } from './cvd-service';
import {NativeCvdSourcePool} from './native-cvd-source';
import {CvdHistoryOwner} from './cvd-history-owner';
import {TieredCvdService} from './cvd-tiered-service';
import { RemoteEffortService } from '../effort-result/remote';
/// <reference lib="webworker" />
import { LevelWatchTransport } from './level-watch';
import type { WatchCommand } from '../level-watch/types';
import { parseLive,history } from './adapters';
import { MarketService } from './service';
import { ComparisonService, createComparisonFixtureTransport } from './comparison-service';
import { StagingHeatmapService } from './staging-heatmap';
import { StagingDepthMatrixService } from './staging-depth-matrix';
import { DepthMatrixFixtureService } from './depth-matrix-fixtures';
import { depthMatrixSourceLabel } from './depth-matrix';
import { BinanceHeatmapService } from './heatmap-service';
import { BinanceDepthService } from './depth-service';
import { DirectOrderWallsService } from './direct-order-walls';
import { StagingOrderWallsService } from './staging-order-walls';
import { OrderWallsArchiveService } from './order-walls-archive-service';
import { StagingNetPositioningService } from './staging-net-positioning';
import { StagingRawOpenInterestService } from './staging-raw-open-interest';
import {StagingOpenInterestHistory} from './staging-open-interest-history';
import {compatibleRawOpenInterestVenues} from './raw-open-interest';
import { TickerService } from './ticker-service';
import { TradeBubbleService } from './trade-bubbles-service';
import { BinanceFootprintService } from './footprint-service';
import { TpoService } from './tpo-service';
import { StagingFeedService, stagingMarket } from './staging-service';
import { heatmapKey } from './heatmap-model';
import { fixtureBars } from './fixtures';
import { duration, marketOf,footprintKeyOf,seriesAggregation,keyOf, type Command, type Event, type Series } from './protocol';
import type { OrderWallRequest } from './order-walls';
import { MINUTE_MS, type TpoMinute } from '../indicators/tpo-engine';
const scope=self as unknown as DedicatedWorkerGlobalScope;
const heatmapTileSender=new HeatmapTileSender();
const liquidationMap=new LiquidationMapRouter(materializedHeatmapEnabled,(event:import('../liquidation-map/model').MapBatch)=>{if(event.tileView){const tileWire=heatmapTileSender.pack(event.ids,event.tileView);scope.postMessage({...event,tileView:undefined,tileWire},tileWire.tiles.map(t=>t.buffer));}else if(event.payload){const wire=packMap(event.payload);scope.postMessage({...event,payload:{...event.payload,columns:[],profile:undefined},wire},[wire.values.buffer]);}else scope.postMessage(event);});
let fixture=false;
let fixtureExecutionResponse:unknown;
const fixtureSessionVwapEnabled=()=>{const value=fixtureExecutionResponse as {version?:number;sessionVwap?:unknown;frame?:{sessionVwap?:unknown}}|undefined;if(!value)return false;const frame=value.version===6?value.frame:value;return !!frame&&'sessionVwap' in frame;};
let alignFixtureToNow=false;
const fixtureOptions = () => ({
  history: async (series: Series) => {
    const bars = fixtureBars(series);
    if (!alignFixtureToNow || !bars.length) return bars;
    const step = duration[series.interval];
    const end = Math.floor(Date.now() / step) * step;
    const shift = end - bars.at(-1)!.t;
    return bars.map(bar => ({ ...bar, t: bar.t + shift }));
  },
  socket: () => ({ readyState: 0, close() {}, send() {} } as unknown as WebSocket),
  now: Date.now,
  random: () => .5,
});
let lighterDepthRoute:LighterDepthRoute;
let tickers:TickerService;
let nativeFootprints:NativeFootprintService;
const lighterStream=new LighterQuoteStream('mainnet');
const catalogue=new CatalogueService(update=>{scope.postMessage({type:'catalogue-update',update});if(update.source==='lighter:all'&&update.state!=='loading')queueMicrotask(()=>{lighterDepthRoute?.catalogueUpdated();lighterExecutions.revalidate();nativeFootprints?.catalogueUpdated();nativeCvdSources?.catalogueUpdated();stagingRawOpenInterest?.catalogueUpdated();tickers?.recoverNative(saved=>Boolean(lighterExecutions.current(saved)));});});
const lighterExecutions=new LighterExecutionPool(catalogue,lighterStream);
const createNativeFootprints=()=>new NativeFootprintService({current:saved=>fixture?null:lighterExecutions.current(saved),get:saved=>fixture?undefined:lighterExecutions.get(saved)},event=>scope.postMessage(event));
nativeFootprints=createNativeFootprints();
lighterDepthRoute=new LighterDepthRoute(catalogue,event=>scope.postMessage(event),(resolve,publish)=>new LighterDepthService(resolve,publish,lighterStream));
const stagingMode = import.meta.env.VITE_DATA_MODE === 'staging';
if(import.meta.env.VITE_INCREMENTAL_CHARTS==='1')setHistoryTransferBudget(transferBudget);
const collectorRequest=stagingMode?collectorReads((...args)=>fetch(...args)):undefined;
const emitDirect = (e: Event) => scope.postMessage(stagingMode && e.type === 'status' ? { ...e, status: { ...e.status, message: `Direct venue · ${e.status.message}` } } : e);
let tpoService: TpoService;
let candleAggregations:AggregationMarketService|undefined;
let stagingHistoryReader:AggregationNativeReader|undefined;
const marketEvent = (incoming: Event,direct=true) => {
  const event=candleAggregations?candleAggregations.consume(incoming):incoming;if(!event)return;
  const sent=import.meta.env.VITE_INCREMENTAL_CHARTS==='1'&&event.type==='snapshot'&&
    transferSnapshot(event,transferBudget,(packet,buffers)=>scope.postMessage(packet,buffers));
  if(!sent){
    if(direct)emitDirect(event);else scope.postMessage(event);
  }
  if (event.type === 'snapshot' || event.type === 'patch') tpoService?.marketEvent(event);
};
let service=new MarketService(marketEvent);
const createCandleAggregations=()=>new AggregationMarketService({
 command:c=>nativeCandleCommand(c),emit:e=>scope.postMessage(diagnosticEvent(e)),historyTimeoutMs:series=>!fixture&&stagedNativeSeries(series)?60000:15000,
 history:(series,signal,from,to)=>{
  if(!fixture&&stagingHistoryReader&&stagedNativeSeries(series)){
   if(import.meta.env.VITE_HISTORY_TILES==='0')return Promise.reject(Error('Native history paging is disabled for this source'));
   return stagingHistoryReader.read(series,signal,from,to);
  }
  return historyScheduler.read(JSON.stringify(['aggregation-native-v1',keyOf(series),from,to]),'candles',signal,async sharedSignal=>fixture?(await fixtureOptions().history(series)).filter(c=>c.t>=from&&c.t<to):history(series,sharedSignal,from,to));
 },
});
candleAggregations=createCandleAggregations();
let executionAggregations=new ExecutionAggregationService({rangesEnabled:series=>fixture?(fixtureExecutionResponse as {version?:number}|undefined)?.version===6:aggregationCapabilities.forSeries(series)?.wireVersions?.some(version=>version===6)===true,certifiedEnabled:series=>fixture?(fixtureExecutionResponse as {version?:number}|undefined)?.version!==undefined&&[5,6].includes((fixtureExecutionResponse as {version:number}).version):aggregationCapabilities.forSeries(series)?.wireVersions?.includes(5)===true,sessionVwapEnabled:series=>fixture?fixtureSessionVwapEnabled():aggregationCapabilities.forSeries(series)?.details?.includes('session-vwap')===true,tickSize:series=>aggregationCapabilities.forSeries(series)?.tickSize,emit:e=>scope.postMessage(diagnosticEvent(e)),enabled:()=>fixture?fixtureExecutionResponse!==undefined:stagingMode,request:async(input,init)=>{
 if(fixture){if(fixtureExecutionResponse===undefined)return new Response(null,{status:404});const {executionAggregationFixture}=await import('./execution-aggregation-fixture');return executionAggregationFixture(fixtureExecutionResponse,input);}
 return fetch(input,init);
}});
const aggregationCapabilities=new AggregationCapabilities({emit:e=>{if(e.type==='aggregation-capabilities')executionAggregations.capabilitiesChanged(e.source,e.state);scope.postMessage(e);},enabled:()=>fixture?fixtureExecutionResponse!==undefined:stagingMode,request:async(input,init)=>{
 if(fixture){const fixtureValue=fixtureExecutionResponse as import('../aggregation/wire').ExecutionAggregationResponse|import('../aggregation/certified-wire').CertifiedAggregationResponse|import('../aggregation/range-wire').RangeAggregationResponse|undefined;if(!fixtureValue)return Response.json({version:1,enabled:false});const value=fixtureValue.version===6?fixtureValue.frame:fixtureValue;if('kind' in value)return Response.json({version:1,enabled:false});return Response.json({version:1,reducerVersion:4,enabled:true,...(fixtureValue.version===6?{wireVersions:[4,5,6]}:value.version===5?{wireVersions:[4,5]}:{}),source:value.source,epoch:value.epoch,tickSize:value.geometry.tickSize,kinds:['time','trend-reversal'],coverage:{from:value.anchorFrom,through:value.coverage.sourceThrough,gaps:0},limits:{requestWindowMs:604800000,candles:500}});}
 return fetch(input,init);
}});
const createTpoService = (fixtureMinutes?: Map<string, TpoMinute[]>) => new TpoService({
  emit: event => scope.postMessage(event),
  marketCommand: command => nativeCandleCommand(command),
  ...(fixtureMinutes ? { transport: { now: Date.now, page: async (series: Series, from: number, to: number) => {
    const key = `${series.venue}:${marketOf(series)}`;
    let bars = fixtureMinutes.get(key);
    if (!bars) {
      const source = { ...series,aggregation:undefined, interval: '1m' as const };
      const raw = fixtureBars(source);
      const shift = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS - raw.at(-1)!.t;
      bars = raw.map(candle => ({ time: candle.t + shift, open: candle.o, high: candle.h, low: candle.l, close: candle.c, revision: candle.revision, closed: candle.closed }));
      fixtureMinutes.set(key, bars);
    }
    return bars.filter(bar => bar.time >= from && bar.time < to);
  } } } : {}),
});
tpoService = createTpoService();
const depth=new BinanceDepthService((e:Event)=>scope.postMessage(e));
const heatmap=new BinanceHeatmapService(depth, e=>scope.postMessage(e));
const footprint=new BinanceFootprintService((e:Event)=>scope.postMessage(e), undefined, {}, import.meta.env.DEV || import.meta.env.VITE_DIAGNOSTICS==='1');
const spotFootprint=new BinanceFootprintService((e:Event)=>scope.postMessage(e), undefined, {}, import.meta.env.DEV || import.meta.env.VITE_DIAGNOSTICS==='1', 'spot');
const efforts = new RemoteEffortService(e=>scope.postMessage(e),stagingMode);
const bybitExecutions = new BybitExecutionService();
tickers = new TickerService({perpetual:footprint,spot:spotFootprint,'bybit:perpetual':bybitExecutions}, e => scope.postMessage(e),Date.now,saved=>fixture?undefined:lighterExecutions.get(saved));
const tradeBubbles = new TradeBubbleService({perpetual:footprint,spot:spotFootprint}, e => scope.postMessage(e));
const liquidations = new LiquidationService(e=>scope.postMessage(e),stagingMode,collectorRequest?{...defaultLiquidationTransport,fetch:collectorRequest}:undefined);
const cvdMode=cvdHistoryMode(stagingMode,import.meta.env.VITE_CVD_TIERED_HISTORY);
const cvdHistory = new CvdHistoryOwner(cvdMode==='binance:perpetual'?{persistedSource:cvdMode}:cvdMode==='all');
const nativeCvdSources=new NativeCvdSourcePool({current:saved=>fixture?null:lighterExecutions.current(saved),get:saved=>fixture?undefined:lighterExecutions.get(saved),refresh:()=>{if(!fixture)catalogue.load('lighter:all',true);}});
const tieredCvd = new TieredCvdService(cvdHistory,e=>scope.postMessage(e),Date.now,()=>performance.now(),nativeCvdSources);
const cvd = new CvdService({perpetual:footprint,spot:spotFootprint,'bybit:perpetual':bybitExecutions}, e=>{
  if(import.meta.env.VITE_INCREMENTAL_CHARTS==='1'&&stagingMode&&!fixture&&
    transferCvd(e,transferBudget,(packet,buffers)=>scope.postMessage(packet,buffers)))return;
  scope.postMessage(e);
}, stagingMode,collectorRequest,Date.now,nativeCvdSources);
if(cvdMode==='binance:perpetual'){cvd.peer=tieredCvd;tieredCvd.peer=cvd;}
const tradeSize = new TSizeService(event=>scope.postMessage(event),{now:Date.now,read:readTSizePage,native:(instrument,series)=>{
  if(fixture)return undefined;
  if(instrument.venue==='bybit'&&instrument.product==='perpetual'&&instrument.native==='BTCUSDT')return bybitExecutions;
  if(instrument.venue==='lighter')return lighterExecutions.get(instrument)?.feed;
  if(instrument.venue==='hyperliquid')return service.executionFeed(series,instrument);
  return undefined;
}});
let comparison = new ComparisonService(e=>scope.postMessage(e));
const staging = stagingMode ? new StagingFeedService(e => {const rest=stagingHistoryReader?stagingHistoryReader.consume(e):e;if(rest)marketEvent(rest,false);},collectorRequest) : undefined;
stagingHistoryReader=staging?new AggregationNativeReader(c=>staging.command(c)):undefined;
const stagingHeatmap = stagingMode ? new StagingHeatmapService(e=>scope.postMessage(e)) : undefined;
const directOrderWalls = new DirectOrderWallsService(depth, emitDirect);
const stagingOrderWalls = stagingHeatmap ? new StagingOrderWallsService(stagingHeatmap, e=>scope.postMessage(e)) : undefined;
const archivedOrderWalls = new OrderWallsArchiveService(e=>scope.postMessage(e));
const orderWallRoutes = new Map<string, 'archive' | 'staging' | 'direct'>();
const orderWallRequests = new Map<string, OrderWallRequest>();
const stagingDepthMatrix = stagingHeatmap ? new StagingDepthMatrixService(stagingHeatmap, e=>scope.postMessage(e)) : undefined;
const depthMatrixFixtures = new DepthMatrixFixtureService(e=>scope.postMessage(e));
const stagingNetPositioning = new StagingNetPositioningService(e => scope.postMessage(e), stagingMode,collectorRequest);
const stagingRawOpenInterest = new StagingRawOpenInterestService(e => scope.postMessage(e), stagingMode,collectorRequest,Date.now,{provider:{current:saved=>fixture?null:lighterExecutions.current(saved),refresh:()=>{if(!fixture)catalogue.load('lighter:all',true);}},stream:lighterStream});
const historicalRawOpenInterest = new StagingOpenInterestHistory(e=>scope.postMessage(e),stagingMode&&import.meta.env.VITE_OI_HISTORY==='1');
const rawOiSubscribers=new Map<string,import('./raw-open-interest').RawOpenInterestVenue[]>();

function archiveOrderWallsEnabled(request: OrderWallRequest) {
  return stagingMode && !fixture && request.settings.mode === 'top-levels';
}

function stopOrderWalls(id: string) {
  const route = orderWallRoutes.get(id);
  if (route === 'archive') archivedOrderWalls.unsubscribe(id);
  else if (route === 'staging') stagingOrderWalls?.command({ type: 'order-wall-unsubscribe', id });
  else if (route === 'direct') directOrderWalls.command({ type: 'order-wall-unsubscribe', id });
  orderWallRoutes.delete(id); orderWallRequests.delete(id);
}

function startOrderWalls(id: string, request: OrderWallRequest) {
  const route = archiveOrderWallsEnabled(request) ? 'archive' : stagingMode && !fixture ? 'staging' : 'direct';
  orderWallRequests.set(id, request); orderWallRoutes.set(id, route);
  const command = { type: 'order-wall-subscribe' as const, id, request };
  if (route === 'archive') archivedOrderWalls.command(command);
  else if (route === 'staging') stagingOrderWalls?.command(command);
  else directOrderWalls.command(command);
}

function handleOrderWallCommand(command: Extract<Command, { type: 'order-wall-subscribe' | 'order-wall-unsubscribe' | 'order-wall-settings' | 'order-wall-viewport' | 'order-wall-retry' }>) {
  if (command.type === 'order-wall-retry') {
    if (orderWallRoutes.get(command.id) === 'archive') archivedOrderWalls.retry(command.id);
    return;
  }
  if (command.type === 'order-wall-subscribe') { stopOrderWalls(command.id); startOrderWalls(command.id, command.request); return; }
  if (command.type === 'order-wall-unsubscribe') { stopOrderWalls(command.id); return; }
  const previous = orderWallRequests.get(command.id);
  if (!previous) return;
  if (command.type === 'order-wall-settings') {
    const next = { ...previous, settings: command.settings };
    if (archiveOrderWallsEnabled(next) !== (orderWallRoutes.get(command.id) === 'archive')) {
      stopOrderWalls(command.id); startOrderWalls(command.id, next); return;
    }
    orderWallRequests.set(command.id, next);
    if (orderWallRoutes.get(command.id) === 'archive') archivedOrderWalls.command(command);
    else if (orderWallRoutes.get(command.id) === 'staging') stagingOrderWalls?.command(command);
    else directOrderWalls.command(command);
    return;
  }
  const next = { ...previous, from: command.from, to: command.to, followLive: command.to >= Date.now() - 60_000,
    ...(command.autoPriceWidth !== undefined ? { autoPriceWidth: command.autoPriceWidth } : {}) };
  orderWallRequests.set(command.id, next);
  if (orderWallRoutes.get(command.id) === 'archive') archivedOrderWalls.command(command);
  else if (orderWallRoutes.get(command.id) === 'staging') stagingOrderWalls?.command(command);
  else directOrderWalls.command(command);
}
const stagingClients = new Set<string>();
function stagedNativeSeries(series:Series){return stagingMode&&stagingMarket(series)&&series.interval!=='30m'&&series.interval!=='1d';}
function nativeCandleCommand(c:Command){
 if(staging&&(c.type==='unsubscribe'||c.type==='retry')&&stagingClients.has(c.id)){staging.command(c);if(c.type!=='retry')stagingClients.delete(c.id);return;}
 if(staging&&!fixture&&c.type==='subscribe'&&stagedNativeSeries(c.series)){stagingClients.add(c.id);staging.command(c);return;}
 service.command(c);
}
const watchTransport=new LevelWatchTransport(message=>scope.postMessage(message),()=>stagingMode&&!fixture);
let burst:ReturnType<typeof setInterval>|undefined;let revision=1;let received=0;
scope.onmessage=(event:MessageEvent<Command>)=>{
  if((import.meta.env.DEV||import.meta.env.VITE_DIAGNOSTICS==='1')&&(event.data as unknown as {type:string}).type==='initFixture'){
    executionAggregations.dispose();fixtureExecutionResponse=undefined;aggregationCapabilities.refresh();
    fixture=true; tradeSize.setFixture(true); nativeFootprints.dispose();nativeFootprints=createNativeFootprints();nativeCvdSources.dispose();tieredCvd.dispose(); void cvdHistory.dispose(); cvd.setFixture(true); liquidations.setFixture(true);
    tradeBubbles.setFixture(true);
    stagingNetPositioning.setEnabled(false);
    stagingRawOpenInterest.setFixtureSelected(true); historicalRawOpenInterest.setEnabled(false);
    directOrderWalls.setFixture(true);
    alignFixtureToNow=Boolean((event.data as unknown as {alignToNow?:boolean}).alignToNow);
    comparison.dispose();
    comparison=new ComparisonService(e=>scope.postMessage(e),createComparisonFixtureTransport(),undefined,'fixture');
    tpoService.dispose();
    stagingHistoryReader?.dispose();
    candleAggregations?.dispose();
    service.dispose();
    service=new MarketService(marketEvent,fixtureOptions());
    candleAggregations=createCandleAggregations();
    executionAggregations=new ExecutionAggregationService({rangesEnabled:()=>fixture&&(fixtureExecutionResponse as {version?:number}|undefined)?.version===6,certifiedEnabled:series=>fixture?(fixtureExecutionResponse as {version?:number}|undefined)?.version!==undefined&&[5,6].includes((fixtureExecutionResponse as {version:number}).version):aggregationCapabilities.forSeries(series)?.wireVersions?.includes(5)===true,sessionVwapEnabled:series=>fixture?fixtureSessionVwapEnabled():aggregationCapabilities.forSeries(series)?.details?.includes('session-vwap')===true,tickSize:series=>aggregationCapabilities.forSeries(series)?.tickSize,emit:e=>scope.postMessage(diagnosticEvent(e)),enabled:()=>fixtureExecutionResponse!==undefined,request:async input=>{
      if(fixtureExecutionResponse===undefined)return new Response(null,{status:404});const {executionAggregationFixture}=await import('./execution-aggregation-fixture');return executionAggregationFixture(fixtureExecutionResponse,input);
    }});
    tpoService=createTpoService(new Map());
    return;
  }
  if(event.data.type.startsWith('watch-')){watchTransport.command(event.data as unknown as WatchCommand);return;}
  const c=event.data;
  if(c.type==='execution-aggregation-fixture'){
    if(fixture&&(import.meta.env.DEV||import.meta.env.VITE_DIAGNOSTICS==='1')){try{const text=JSON.stringify(c.response);if(text&&text.length<=8*1024**2){fixtureExecutionResponse=c.response;aggregationCapabilities.refresh();}}catch{/* Invalid explicit diagnostic input does not change the selected fixture. */}}
    return;
  }
  if(aggregationCapabilities.command(c))return;
  if(executionAggregations.command(c))return;
  if(candleAggregations?.command(c))return;
  if(c.type==='footprint-subscribe'&&c.series.aggregation&&aggregationKey(seriesAggregation(c.series))!==aggregationKey(legacyAggregation(c.series.interval))){
   scope.postMessage({type:'footprint-status',key:footprintKeyOf(c.series,c.rowPrice),ids:[c.id],generation:0,batchId:0,status:{state:'failed',message:'This aggregation requires its ordered execution footprint source',lastUpdate:0,tickSize:null,rowSize:null,collectionStartedAt:null,firstTradeAt:null,lastTradeAt:null,eventTime:null,outages:0,capacityDrops:0,unknownSideRecords:0,unknownSideVolume:0,lateRecords:0,retentionStart:null,coverage:'waiting'}} satisfies Event);return;
  }
  if(c.type==='catalogue-load'){catalogue.load();return;}
  if(c.type==='comparison-subscribe'||c.type==='comparison-unsubscribe'||c.type==='comparison-retry'){comparison.command(c);return;}
  if(c.type==='online')comparison.setOnline(c.online);
  if(c.type==='liquidation-map-subscribe'||c.type==='liquidation-map-update'){liquidationMap.subscribe(c.id,c.from,c.to,c.settings,c.viewport,c.instrument);return;}
  if(c.type==='liquidation-map-unsubscribe'){heatmapTileSender.release(c.id);liquidationMap.unsubscribe(c.id);return;}
  if(c.type==='liquidation-map-ack'){liquidationMap.ack(c.id);return;}
  if(c.type==='liquidation-subscribe'){liquidations.subscribe(c.id,c.request);return;}
  if(c.type==='liquidation-update'){liquidations.update(c.id,c.request);return;}
  if(c.type==='liquidation-unsubscribe'){liquidations.unsubscribe(c.id);return;}
  if(c.type==='liquidation-ack'){liquidations.ack(c.id,c.generation,c.batchId);return;}
  if(c.type==='liquidation-fixture'){if(fixture)liquidations.ingest(c.events,c.live===true);return;}
  if(c.type==='online')liquidations.setOnline(c.online);
  if(c.type==='cvd-history-read'||c.type==='cvd-history-cancel'||c.type==='cvd-history-project'||c.type==='cvd-history-restore'||c.type==='cvd-history-window'){
    if(cvdMode==='binance:perpetual'&&c.type!=='cvd-history-cancel'&&
       (c.type==='cvd-history-window'?c.request.projection.source:c.request.source)!==cvdMode){
      scope.postMessage({type:'cvd-history-result',ids:[c.id],reason:'disabled'});return;
    }
    cvdHistory.command(c,e=>scope.postMessage(e));return;
  }
  if(c.type==='cvd-prime-spot'){
    if(stagingMode&&!fixture&&cvdMode==='off')cvd.primeSpot(c.id);
    return;
  }
  if(c.type==='cvd-subscribe'){
    const selected=!fixture&&usesTieredCvd(cvdMode,c.request);
    if(selected!==tieredCvd.owns(c.id))(selected?cvd:tieredCvd).unsubscribe(c.id);
    (selected?tieredCvd:cvd).subscribe(c.id,c.request);return;
  }
  if(c.type==='cvd-unsubscribe'){cvd.unsubscribe(c.id);tieredCvd.unsubscribe(c.id);return;}
  if(c.type==='cvd-ack'){(tieredCvd.owns(c.id)?tieredCvd:cvd).ack(c.id,c.generation,c.batchId);return;}
  if(c.type==='cvd-viewport'){if(tieredCvd.owns(c.id))tieredCvd.viewport(c.id,c);return;}
  if(c.type==='cvd-retry'){(tieredCvd.owns(c.id)?tieredCvd:cvd).retry(c.id);return;}
  if(c.type==='cvd-fixture'){if(fixture)cvd.ingest(c.source,c.payload);return;}
  if(c.type==='trade-bubbles-subscribe'){tradeBubbles.subscribe(c.id,c.request,c.configRevision);return;}
  if(c.type==='trade-bubbles-update'){tradeBubbles.update(c.id,c.request,c.configRevision);return;}
  if(c.type==='trade-bubbles-unsubscribe'){tradeBubbles.unsubscribe(c.id);return;}
  if(c.type==='trade-bubbles-ack'){tradeBubbles.ack(c.id,c.generation,c.batchId);return;}
  if(c.type==='trade-bubbles-retry'){tradeBubbles.retry();return;}
  if(c.type==='trade-bubbles-fixture'){if(fixture)tradeBubbles.ingestFixture(c.source,c.records);return;}
  if(c.type.startsWith('trade-size-')){tradeSize.command(c as import('../trade-size/protocol').TSizeCommand);return;}
  if(c.type==='online'){tradeSize.setOnline(c.online);cvd.setOnline(c.online);tieredCvd.setOnline(c.online);bybitExecutions.setOnline(c.online);}
  if(c.type==='effort-claim'){void efforts.claim(c.id,c.key,c.eventId,c.state);return;}
  if(c.type==='effort-alerted'){efforts.alerted(c.key,c.eventId,c.state,c.at);return;}
  if(c.type==='effort-export'){efforts.export(c.id,c.key);return;}
  if(c.type==='effort-subscribe'){efforts.subscribe(c.id,c.series,c.settings,fixture);return;}
  if(c.type==='effort-unsubscribe'){efforts.unsubscribe(c.id);return;}
  if(c.type==='tpo-subscribe'){tpoService.subscribe(c.id,c.series,c.settings);return;}
  if(c.type==='tpo-settings'){tpoService.updateSettings(c.id,c.settings);return;}
  if(c.type==='tpo-unsubscribe'){tpoService.unsubscribe(c.id);return;}
  if(c.type==='tpo-retry'){tpoService.retry(c.id);return;}
  if(c.type==='net-positioning-viewport'){stagingNetPositioning.viewport(c.id,c.from,c.to);return;}
  if(c.type==='net-positioning-subscribe'){stagingNetPositioning.subscribe(c.id,c.request);return;}
  if(c.type==='net-positioning-unsubscribe'){stagingNetPositioning.unsubscribe(c.id);return;}
  if(c.type==='raw-open-interest-subscribe'){stagingRawOpenInterest.subscribe(c.id,c.request);if(!Object.hasOwn(c.request,'instrument')&&import.meta.env.VITE_OI_HISTORY==='1'&&rawOiSubscribers.size<32)rawOiSubscribers.set(c.id,compatibleRawOpenInterestVenues(c.request.venues));return;}
  if(c.type==='raw-open-interest-native-ack'){stagingRawOpenInterest.nativeAck(c.id,c.generation,c.batchId);return;}
  if(c.type==='raw-open-interest-unsubscribe'){stagingRawOpenInterest.unsubscribe(c.id);rawOiSubscribers.delete(c.id);historicalRawOpenInterest.unsubscribe(c.id);return;}
  if(c.type==='raw-open-interest-history-viewport'){const venues=rawOiSubscribers.get(c.id);if(venues&&!fixture)try{historicalRawOpenInterest.setViewport(c.id,{from:c.from,to:c.to,venues},c.known);}catch{}return;}
  if(c.type==='raw-open-interest-history-retry'){if(!fixture)stagingRawOpenInterest.retryNative(c.id);if(rawOiSubscribers.has(c.id)&&!fixture)historicalRawOpenInterest.retry(c.id);return;}
  if(c.type==='raw-open-interest-fixture'){if(fixture)stagingRawOpenInterest.setFixture(c.payload);return;}
  if(c.type.startsWith('depth-matrix-')){
    if(fixture){depthMatrixFixtures.command(c as Extract<Command,{type:'depth-matrix-subscribe'|'depth-matrix-settings'|'depth-matrix-viewport'|'depth-matrix-unsubscribe'|'depth-matrix-retry'}>);return;}
    const nativeCommand=c as Extract<Command,{type:'depth-matrix-subscribe'|'depth-matrix-settings'|'depth-matrix-viewport'|'depth-matrix-unsubscribe'|'depth-matrix-retry'}>;
    if(c.type==='depth-matrix-retry'&&c.settings?.instrument?.venue==='lighter'){lighterDepthRoute.command(nativeCommand);return;}
    if(c.type==='depth-matrix-subscribe'||c.type==='depth-matrix-settings'){
      if(c.settings.instrument?.venue==='lighter'||c.settings.sources.some(source=>source.startsWith('lighter:'))){stagingDepthMatrix?.command({type:'depth-matrix-unsubscribe',id:c.id});lighterDepthRoute.command(nativeCommand);return;}
      lighterDepthRoute.unsubscribe(c.id);
    }else if(lighterDepthRoute.has(nativeCommand.id)){lighterDepthRoute.command(nativeCommand);return;}
    if(stagingDepthMatrix){stagingDepthMatrix.command(c as Extract<Command,{type:'depth-matrix-subscribe'|'depth-matrix-settings'|'depth-matrix-viewport'|'depth-matrix-unsubscribe'|'depth-matrix-retry'}>);return;}
    if(c.type==='depth-matrix-subscribe'||c.type==='depth-matrix-settings')scope.postMessage({type:'depth-matrix-batch',ids:[c.id],settings:c.settings,
      columns:c.settings.sources.map(source=>({source,label:depthMatrixSourceLabel(source),
        state:'unavailable',message:fixture?'Depth Matrix does not generate fixture order books.':'Depth Matrix requires the synchronized staging collectors.',rows:[],bestBid:null,bestAsk:null,mid:null,quantityUnit:'BTC',notionalUnit:'USDT',lastAt:0,ageMs:null,cursor:0,epoch:null})),emittedAt:Date.now()});
    return;
  }
  if(c.type==='order-wall-subscribe'||c.type==='order-wall-unsubscribe'||c.type==='order-wall-settings'||c.type==='order-wall-viewport'||c.type==='order-wall-retry'){
    handleOrderWallCommand(c);
    return;
  }
  // Native observations have exclusive ownership in both direct and staging
  // modes. Never pass a native key/viewport into the incumbent BTC collectors.
  if(c.type==='footprint-subscribe'){
    if(c.series.venue==='lighter'){nativeFootprints.subscribe(c.id,c.series,c.rowPrice);return;}
    nativeFootprints.unsubscribe(c.id);
  }
  if(c.type==='footprint-unsubscribe'&&(nativeFootprints.has(c.id)||c.id.startsWith('native-footprint:'))){nativeFootprints.unsubscribe(c.id);return;}
  if(c.type==='footprint-ack'&&(nativeFootprints.hasKey(c.key)||c.key.startsWith('lighter:'))){nativeFootprints.ack(c.key,c.generation,c.batchId);return;}
  if(c.type==='footprint-viewport'&&(nativeFootprints.has(c.id)||c.id.startsWith('native-footprint:')))return; // Session cache only; no backfill.
  if(c.type==='footprint-retry'){
    if(c.id&&(nativeFootprints.has(c.id)||c.id.startsWith('native-footprint:')||c.series?.venue==='lighter')){nativeFootprints.retry(c.id,c.series,c.rowPrice);return;}
    if(!c.id)nativeFootprints.retry();
  }
  if (staging && !fixture) {
    // 30m/1d native candles are explicitly direct venue sources: the private backend contract supports the original five intervals.
    if ((c.type === 'subscribe' || c.type === 'footprint-subscribe') && stagingMarket(c.series) && !(c.type === 'subscribe' && (c.series.interval === '30m' || c.series.interval === '1d'))) { stagingClients.add(c.id); staging.command(c); return; }
    if ((c.type === 'unsubscribe' || c.type === 'footprint-unsubscribe' || c.type === 'retry') && stagingClients.has(c.id)) {
      staging.command(c); if (c.type !== 'retry') stagingClients.delete(c.id); return;
    }
    if (c.type === 'candle-viewport' && !stagingClients.has(c.id)){service.command(c);return;}
    if (c.type === 'candle-viewport' || c.type === 'footprint-viewport' || c.type === 'footprint-ack' || c.type === 'footprint-retry') { staging.command(c); return; }
    if(c.type.startsWith('heatmap-')){stagingHeatmap?.command(c);return;}
    if(c.type==='online'||c.type==='depth-retry')stagingHeatmap?.command(c);
    if(c.type==='online')stagingDepthMatrix?.setOnline(c.online);
    if(c.type==='depth-retry')stagingDepthMatrix?.retry();
    if (c.type === 'online') staging.command(c);
  }
  if(c.type==='ticker-subscribe'){tickers.subscribe(c.id,c.config,c.configRevision);return;}
  if(c.type==='ticker-update'){tickers.update(c.id,c.config,c.configRevision);return;}
  if(c.type==='ticker-unsubscribe'){tickers.unsubscribe(c.id);return;}
  if(c.type==='ticker-retry'){tickers.retry(c.id);return;}
  if(c.type==='ticker-ack'){tickers.ack(c.id,c.generation,c.batchId);return;}
  if(c.type==='fixture'&&fixture){clearInterval(burst);if(c.rate>0)burst=setInterval(()=>{
    const entries=[...service.entries.values()];if(!entries.length)return;
    const lasts=entries.map(e=>e.data.snapshot().at(-1));
    for(let i=0;i<c.rate/20;i++){const index=(received++)%entries.length,e=entries[index],last=lasts[index];if(last){const next={...last,c:last.o+Math.sin(revision*.02)*30,h:last.o+50,l:last.o-50,v:revision,revision:revision++,closed:false};const raw=e.series.venue==='binance'?{e:'kline',E:next.revision,k:{s:'BTCUSDT',i:e.series.interval,t:next.t,o:next.o,h:next.h,l:next.l,c:next.c,v:next.v,x:false}}:{channel:'candle',data:{s:'BTC',i:e.series.interval,t:next.t,T:Date.now()+60000,o:next.o,h:next.h,l:next.l,c:next.c,v:next.v,n:next.revision}};service.ingest(e,parseLive(JSON.parse(JSON.stringify(raw)),e.series));}}
  },50);return;}
  if(c.type==='heatmap-subscribe'){
    if(c.market==='spot'){
      scope.postMessage({type:'heatmap-batch',key:heatmapKey(c.resolution),ids:[c.id],generation:0,batchId:0,snapshot:true,buckets:[],status:{state:'failed',message:'Binance Spot heatmap requires the staged depth service; USD-M depth is never used as a fallback.',tickSize:null,collectionStart:null,retentionStart:null,capacityLimited:false}});
      return;
    }
    heatmap.subscribe(c.id,c.resolution);return;
  }
  if(c.type==='heatmap-unsubscribe'){heatmap.unsubscribe(c.id);return;}
  if(c.type==='heatmap-ack'){heatmap.ack(c.key,c.generation,c.batchId);return;}
  if(c.type==='depth-subscribe'){depth.subscribe(c.id,c.bandPercent);return;}
  if(c.type==='depth-unsubscribe'){depth.unsubscribe(c.id);return;}
  if(c.type==='depth-retry'){depth.retry();heatmap.retry();return;}
  if(c.type==='footprint-subscribe'){(marketOf(c.series)==='spot'?spotFootprint:footprint).command(c);return;}
  if(c.type==='footprint-unsubscribe'){footprint.command(c);spotFootprint.command(c);return;}
  if(c.type==='footprint-retry'){footprint.command(c);spotFootprint.command(c);return;}
  if(c.type==='footprint-ack'){footprint.command(c);spotFootprint.command(c);return;}
  if(c.type==='online'){depth.setOnline(c.online);footprint.setOnline(c.online);spotFootprint.setOnline(c.online);}
  if(c.type==='history-trace-configure'){if(import.meta.env.DEV||import.meta.env.VITE_DIAGNOSTICS==='1')historyTrace.configure(c.runId,c.sampleEvery);return;}
  if(c.type==='diagnostics'){scope.postMessage({type:'diagnostics',data:{historyTrace:historyTrace.snapshot(),...service.diagnostics(),aggregation:candleAggregations?.diagnostics(),executionAggregation:executionAggregations.diagnostics(),comparison:comparison.diagnostics(),tradeSize:tradeSize.diagnostics(),cvd:cvd.diagnostics(),cvdHistory:cvdHistory.diagnostics(),cvdTiered:tieredCvd.diagnostics(),liquidations:liquidations.diagnostics(),tpo:tpoService.diagnostics(),staging:staging?.diagnostics(),depth:depth.diagnostics(),heatmap:stagingMode&&!fixture?stagingHeatmap?.diagnostics():heatmap.diagnostics(),orderWalls:stagingMode&&!fixture?stagingOrderWalls?.diagnostics():directOrderWalls.diagnostics(),orderWallsArchive:archivedOrderWalls.diagnostics(),depthMatrix:fixture?depthMatrixFixtures.diagnostics():stagingDepthMatrix?.diagnostics(),netPositioning:stagingNetPositioning.diagnostics(),rawOpenInterest:stagingRawOpenInterest.diagnostics(),rawOpenInterestHistory:historicalRawOpenInterest.diagnostics(),nativeFootprint:nativeFootprints.diagnostics(),footprint:footprint.diagnostics(),spotFootprint:spotFootprint.diagnostics(),tickers:tickers.diagnostics(),tradeBubbles:tradeBubbles.diagnostics(),effortResult:efforts.diagnostics(),fixture,networkSockets:fixture?0:service.diagnostics().sockets,syntheticMessages:received}});return;}
  service.command(c);
};
