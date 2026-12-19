import {unpackCvd,type CvdPacket} from './cvd-wire';
import {unpackSnapshot,type PackedSnapshot} from './candle-wire';
import {cvdHistoryMode,usesTieredCvd} from './cvd-selection';
import {withTraceContext,historyTrace} from '../history/trace';
import {aggregationLabel} from '../aggregation/spec';
import{HeatmapTileReceiver}from'../liquidation-map/tile-wire';

import {tickerMarketLabel} from '../ticker/model';
import { updateCatalogue } from '../market-catalogue';
import {unpackMap} from '../liquidation-map/wire';
import type {WatchMessage,WatchSnapshot} from '../level-watch/types';
import { heatmapKey, type HeatmapResolution } from './heatmap-model';
import { type Command, type Event, type FootprintAnalysisDemand, type Market, type Series, connectionKey, instrumentOf, footprintKeyOf, seriesAggregation, keyOf, marketOf, validDepthBand, validFootprintRowPrice } from './protocol';
import type { OrderWallRequest, OrderWallsSettings } from './order-walls';
import type { NetPositioningEvent, NetPositioningRequest } from './net-positioning';
import type { DepthMatrixSettings, DepthMatrixViewport } from './depth-matrix';
import type { TpoIndicatorSettings } from '../indicators/tpo-settings';
import type { ComparisonEvent, ComparisonRequest } from './comparison';
import type { MonitoredFeedMode, MonitoredFeedStatus } from './observed-status';
const feedDiagnosticsEnabled = import.meta.env.DEV || import.meta.env.VITE_DIAGNOSTICS === '1';
type FeedStatusMeta = Pick<MonitoredFeedStatus, 'key' | 'kind' | 'source' | 'label' | 'mode'>;
export class FeedClient {
  private capabilityListeners=new Map<string,(event:import('./aggregation-capability').CapabilityEvent)=>void>();
  subscribeAggregationCapabilities(series:Series,callback:(event:import('./aggregation-capability').CapabilityEvent)=>void){const id=`aggregation-capabilities:${++this.sequence}`;this.capabilityListeners.set(id,callback);this.send({type:'aggregation-capabilities-subscribe',id,series});return()=>{this.capabilityListeners.delete(id);this.send({type:'aggregation-capabilities-unsubscribe',id});};}

  private currentSessionVwap=new Map<string,string>();
  private sessionVwapListeners=new Map<string,(event:import('./execution-vwap').SessionVwapBatch)=>void>();
  subscribeSessionVwap(id:string,series:Series,callback:(event:import('./execution-vwap').SessionVwapBatch)=>void){
    const old=this.currentSessionVwap.get(id);if(old){this.sessionVwapListeners.delete(old);this.send({type:'session-vwap-unsubscribe',id:old});}
    const token=`session-vwap:${id}:${++this.sequence}`;this.currentSessionVwap.set(id,token);this.sessionVwapListeners.set(token,callback);this.send({type:'session-vwap-subscribe',id:token,series});
    return()=>{this.sessionVwapListeners.delete(token);if(this.currentSessionVwap.get(id)===token)this.currentSessionVwap.delete(id);this.send({type:'session-vwap-unsubscribe',id:token});};
  }
  setSessionVwapViewport(id:string,from:number,to:number,beforeOrdinal?:number,beforeFirstExecution?:string){const token=this.currentSessionVwap.get(id);if(token)this.send({type:'session-vwap-viewport',id:token,from,to,...(beforeOrdinal!==undefined?{beforeOrdinal}:{}),...(beforeFirstExecution!==undefined?{beforeFirstExecution}:{})});}
  retrySessionVwap(id:string){const token=this.currentSessionVwap.get(id);if(token)this.send({type:'session-vwap-retry',id:token});}
  private currentTSize = new Map<string,string>();
  private tsizeListeners = new Map<string,(event:import('../trade-size/protocol').TSizeBatch)=>void>();
  subscribeTSize(id:string,request:import('../trade-size/protocol').TSizeRequest,callback:(event:import('../trade-size/protocol').TSizeBatch)=>void){
    const token=`trade-size:${id}:${++this.sequence}`;this.currentTSize.set(id,token);this.tsizeListeners.set(token,callback);this.send({type:'trade-size-subscribe',id:token,request});
    return()=>{this.tsizeListeners.delete(token);if(this.currentTSize.get(id)===token)this.currentTSize.delete(id);this.send({type:'trade-size-unsubscribe',id:token});};
  }
  setTSizeViewport(id:string,from:number,to:number,beforeOrdinal?:number,beforeFirstExecution?:string){const token=this.currentTSize.get(id);if(token)this.send({type:'trade-size-viewport',id:token,from,to,...(beforeOrdinal!==undefined?{beforeOrdinal}:{}),...(beforeFirstExecution!==undefined?{beforeFirstExecution}:{})});}
  retryTSize(id:string){const token=this.currentTSize.get(id);if(token)this.send({type:'trade-size-retry',id:token});}

  loadCatalogue(){this.send({type:'catalogue-load'});}
  private cvdMode(){return cvdHistoryMode(!this.fixtureMode&&import.meta.env.VITE_DATA_MODE==='staging',import.meta.env.VITE_CVD_TIERED_HISTORY);}
  tieredCvdEnabled(id?:string){
    const token=id===undefined?undefined:this.currentCvd.get(id);
    return token?this.tieredCvdTokens.has(token):this.cvdMode()==='all';
  }
  setCvdViewport(id:string,viewport:import('./cvd-tiered-service').CvdViewport){const token=this.currentCvd.get(id);if(token&&this.tieredCvdEnabled(id))this.send({type:'cvd-viewport',id:token,...viewport});}
  retryCvd(id:string){const token=this.currentCvd.get(id);if(token&&(this.tieredCvdEnabled(id)||!this.fixtureMode&&this.nativeCvdTokens.has(token)))this.send({type:'cvd-retry',id:token});}
  private cvdHistoryReads=new Map<string,{finish:(event:import('./cvd-history-owner').CvdHistoryEvent)=>void;cancel:()=>void}>();
  private cvdHistoryDisposed=false;
  /** Explicit opt-in acquisition; cancelling a caller never deletes worker history. */
  readCvdHistory(request:import('./cvd-history-owner').CvdHistoryRead,signal:AbortSignal):Promise<import('./cvd-history-owner').CvdHistoryReceipt>{
    return this.cvdHistoryCall(id=>({type:'cvd-history-read',id,request}),event=>event.receipt,signal);
  }
  /** Exact worker-resident inputs; never initiates a network request. */
  projectCvdHistory(request:import('./cvd-projection-cache').CvdProjectionRequest,signal:AbortSignal):Promise<import('./cvd-projection-cache').CvdExactProjection>{
    return this.cvdHistoryCall(id=>({type:'cvd-history-project',id,request}),event=>event.projection,signal);
  }
  restoreCvdHistoryPage(request:import('./cvd-history-owner').CvdRestorePage,signal:AbortSignal):Promise<import('./cvd-history-owner').CvdRestoreReceipt>{
    return this.cvdHistoryCall(id=>({type:'cvd-history-restore',id,request}),event=>event.restoration,signal);
  }
  acquireCvdHistoryWindow(request:import('./cvd-history-window').CvdWindowRequest,signal:AbortSignal):Promise<import('./cvd-history-window').CvdWindowResult>{
    return this.cvdHistoryCall(id=>({type:'cvd-history-window',id,request}),event=>event.window,signal);
  }
  private cvdHistoryCall<T>(command:(id:string)=>Command,decode:(event:import('./cvd-history-owner').CvdHistoryEvent)=>T|undefined,signal:AbortSignal):Promise<T>{
    if(signal.aborted||this.cvdHistoryDisposed)return Promise.reject(new Error('CVD history cancelled'));
    if(this.cvdHistoryReads.size>=24)return Promise.reject(new Error('CVD history capacity'));
    const id=`cvd-history:${++this.sequence}`;
    return new Promise((resolve,reject)=>{
      const clean=()=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);this.cvdHistoryReads.delete(id);};
      const cancel=()=>{clean();this.send({type:'cvd-history-cancel',id});reject(new Error('CVD history cancelled'));};
      const timer=setTimeout(cancel,20000);
      this.cvdHistoryReads.set(id,{cancel,finish:event=>{clean();const value=decode(event);if(value!==undefined)resolve(value);else reject(Object.assign(new Error('CVD history unavailable'),{reason:event.reason}));}});
      signal.addEventListener('abort',cancel,{once:true});this.send(command(id));
    });
  }
  private effortClaims=new Map<string,{resolve:(value:boolean)=>void;timer:ReturnType<typeof setTimeout>}>();
  claimEffort(key:string,eventId:string,state:import('../effort-result/engine').EventState){if(this.effortClaims.size>=8)return Promise.resolve(false);const id=`effort-claim:${++this.sequence}`;return new Promise<boolean>(resolve=>{const timer=setTimeout(()=>{this.effortClaims.delete(id);resolve(false);},8000);this.effortClaims.set(id,{resolve,timer});this.send({type:'effort-claim',id,key,eventId,state});});}
  private effortExports=new Map<string,{resolve:(value:import('../effort-result/engine').SavedEffort)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
  exportEffort(key:string){if(this.effortExports.size>=4)return Promise.reject(new Error('Export capacity reached'));const id=`effort-export:${++this.sequence}`;return new Promise<import('../effort-result/engine').SavedEffort>((resolve,reject)=>{const timer=setTimeout(()=>{this.effortExports.delete(id);reject(new Error('Evidence export timed out'));},5000);this.effortExports.set(id,{resolve,reject,timer});this.send({type:'effort-export',id,key});});}
  private effortListeners=new Map<string,(event:import('../effort-result/service').EffortUpdate)=>void>();
  subscribeEffort(id:string,series:Series,settings:import('../effort-result/settings').EffortSettings,callback:(event:import('../effort-result/service').EffortUpdate)=>void){const token=`effort:${id}:${++this.sequence}`;this.effortListeners.set(token,callback);this.send({type:'effort-subscribe',id:token,series,settings});return ()=>{this.effortListeners.delete(token);this.send({type:'effort-unsubscribe',id:token});};}
  private sequence=0;private current=new Map<string,string>();private currentDepth=new Map<string,string>();private currentFootprint=new Map<string,string>();private worker:Worker;private listeners=new Map<string,{key:string;callback:(e:Event)=>void;status:FeedStatusMeta}>();private depthListeners=new Map<string,(e:Event)=>void>();private footprintListeners=new Map<string,{key:string;callback:(e:Event)=>void;series:Series;rowPrice:number}>();
  private tickerListeners = new Map<string,{revision:number;callback:(e: import('../ticker/model').TickerBatch) => void}>();
  private currentTicker = new Map<string,string>();
  private tickerStatusMeta = new Map<string,FeedStatusMeta>();
  private tradeBubbleListeners = new Map<string,{revision:number;callback:(e:import('../trade-bubbles/model').TradeBubbleBatch)=>void}>();
  private currentTradeBubbles = new Map<string,string>();
  private heatmapListeners = new Map<string,{key:string;callback:(e:Event)=>void}>();
  private currentHeatmap = new Map<string,string>();
  private orderWallListeners = new Map<string,(e:Extract<Event,{type:'order-wall-batch'}>)=>void>();
  private currentOrderWalls = new Map<string,string>();
  private netPositioningListeners = new Map<string,(event:NetPositioningEvent)=>void>();
  private currentNetPositioning = new Map<string,string>();
  private rawOpenInterestListeners = new Map<string,(event:import('./raw-open-interest').RawOpenInterestEvent)=>void>();
  private currentRawOpenInterest = new Map<string,string>();
  private nativeOiStatusMeta=new Map<string,FeedStatusMeta>();
  private depthMatrixListeners = new Map<string,(event:Extract<Event,{type:'depth-matrix-batch'}>)=>void>();
  private currentDepthMatrix = new Map<string,string>();
  private tpoListeners = new Map<string,{key:string;callback:(event:Extract<Event,{type:'tpo-snapshot'|'tpo-patch'|'tpo-status'}>)=>void}>();
  private cvdListeners=new Map<string,(event:import('./cvd').CvdEvent)=>void>();
  private currentCvd=new Map<string,string>();
  private tieredCvdTokens=new Set<string>();
  private nativeCvdTokens=new Set<string>();
  private cvdStatusMeta=new Map<string,Map<string,FeedStatusMeta>>();
  private heatmapTileReceiver=new HeatmapTileReceiver();
  private mapListeners=new Map<string,(e:import('../liquidation-map/model').MapBatch)=>void>();
  private liquidationListeners=new Map<string,(e:import('../liquidations/protocol').LiquidationBatch)=>void>();
  private liquidationTokens=new Map<string,string>();
  private currentTpo = new Map<string,string>();
  private comparisonListeners = new Map<string,(event:ComparisonEvent)=>void>();
  private currentComparison = new Map<string,string>();
  private comparisonStatusMeta=new Map<string,Map<string,FeedStatusMeta>>();
  private observedFeedStatuses=new Map<string,MonitoredFeedStatus>();
  private observedFeedNotifiedAt=new Map<string,number>();
  private observedFeedStatusListeners=new Set<(statuses:readonly MonitoredFeedStatus[])=>void>();
  private readonly fixtureMode:boolean;
  private executionFixtureSelected=false;
  private watchListeners=new Set<(snapshot:WatchSnapshot|undefined,error?:string)=>void>();
  private watchSnapshot?:WatchSnapshot;private watchError?:string;private watchStarted=false;
  private watchRequests=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
  watchRequest<T=unknown>(path:string,body?:unknown,key:string=crypto.randomUUID()):Promise<T>{if(this.watchRequests.size>=8)return Promise.reject(new Error('Watch request capacity; retry'));const id=++this.sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.watchRequests.delete(id);reject(new Error('Watch request timed out; refresh before retrying a mutation'));},15000);this.watchRequests.set(id,{resolve:value=>resolve(value as T),reject,timer});this.worker.postMessage({type:'watch-rpc',id,path,body,key});});}
  subscribeWatches(listener:(snapshot:WatchSnapshot|undefined,error?:string)=>void){this.watchListeners.add(listener);if(this.watchSnapshot||this.watchError)listener(this.watchSnapshot,this.watchError);if(!this.watchStarted){this.watchStarted=true;this.worker.postMessage({type:'watch-start'});}return ()=>{this.watchListeners.delete(listener);};}
  readonly historyApply={footprintMs:0,heatmapMs:0,orderWallsMs:0,footprintBatches:0,heatmapBatches:0,orderWallsBatches:0};
  diagnostics:Record<string,unknown>={};
  private protocolStats={commands:0,events:0,commandTypes:{} as Record<string,number>,eventTypes:{} as Record<string,number>};
  constructor(fixture=false, alignFixtureToNow=false) {
    this.fixtureMode=fixture;
    // Explicit diagnostic build mode only, never automatic fallback.
    this.worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
    if(historyTrace.enabled){const selected=historyTrace.snapshot();this.worker.postMessage({type:'history-trace-configure',runId:selected.runId,sampleEvery:selected.sampleEvery});}
    // Vite worker URL query isn't preserved consistently; fixture selected by command initialization below.
    if(fixture)this.worker.postMessage({type:'initFixture',alignToNow:alignFixtureToNow});
    this.worker.onmessage=(message:MessageEvent<Event|PackedSnapshot|(CvdPacket&Pick<Event,'historyTrace'>)>)=>withTraceContext(message.data.historyTrace,()=>{
      const wm=message.data as unknown as WatchMessage;
      if(wm.type==='watch-result'){const request=this.watchRequests.get(wm.id);if(request){clearTimeout(request.timer);this.watchRequests.delete(wm.id);if(wm.error)request.reject(new Error(wm.error));else request.resolve(wm.value);}return;}
      if(wm.type==='watch-state'){if(wm.snapshot)this.watchSnapshot=wm.snapshot;this.watchError=wm.error;try{for(const listener of this.watchListeners){try{listener(this.watchSnapshot,this.watchError);}catch(error){console.error('Watch subscriber failed',error);}}}finally{if(wm.snapshot&&wm.delivery)this.worker.postMessage({type:'watch-ack',...wm.delivery});}return;}
      const e=message.data.type==='snapshot'?unpackSnapshot(message.data):message.data.type==='cvd-batch'?unpackCvd(message.data):message.data;
      if(e.type==='catalogue-update'){updateCatalogue(e.update);return;}
      if(e.type==='cvd-history-result'){this.cvdHistoryReads.get(e.ids[0]!)?.finish(e);return;}
      if(e.type==='liquidation-map-batch'&&e.payload&&e.wire){try{e.payload=unpackMap(e.payload,e.wire);delete e.wire;}catch{e.payload=undefined;e.error='Invalid Liquidation Map worker payload';}}
      if(e.type==='liquidation-map-batch'&&e.tileWire&&!this.mapListeners.has(e.ids[0]))delete e.tileWire;
      if(e.type==='liquidation-map-batch'&&e.tileWire){try{e.tileView=this.heatmapTileReceiver.unpack(e.ids[0],e.tileWire);delete e.tileWire;}catch{e.tileView=undefined;e.error='Invalid prepared heatmap worker payload';}}
      if(feedDiagnosticsEnabled){this.protocolStats.events++;this.protocolStats.eventTypes[e.type]=(this.protocolStats.eventTypes[e.type]??0)+1;}
      if(e.type==='effort-claim'){const pending=this.effortClaims.get(e.ids[0]);if(pending){clearTimeout(pending.timer);this.effortClaims.delete(e.ids[0]);pending.resolve(e.accepted);}return;}
      if(e.type==='effort-export'){const pending=this.effortExports.get(e.ids[0]);if(pending){clearTimeout(pending.timer);this.effortExports.delete(e.ids[0]);if(e.snapshot)pending.resolve(e.snapshot);else pending.reject(new Error(e.error));}return;}
      if(e.type==='diagnostics'){this.diagnostics={...e.data,historyApply:{...this.historyApply}};return;}
      try {
        for(const id of e.ids){
          try {
            if (e.type === 'status') {
              const listener = this.listeners.get(id);
              if (listener && listener.key === e.key) this.updateObservedFeed(listener.status, e.status.state, e.status.message, e.status.lastUpdate);
            }
            if ((e.type === 'patch' || e.type === 'snapshot')&&!e.aggregationDomain&&e.nativeVersion?.request===undefined) {
              const listener = this.listeners.get(id);
              const current = listener && this.observedFeedStatuses.get(listener.status.key);
              if (listener && listener.key === e.key && current?.state === 'live') this.updateObservedFeed(listener.status, current.state, current.message, Date.now());
            }
            if(e.type==='liquidation-map-batch')this.mapListeners.get(id)?.(e);
            if(e.type==='liquidation-batch')this.liquidationListeners.get(id)?.(e);
            if(e.type==='cvd-batch'){
              const metas = this.cvdStatusMeta.get(id);
              for (const series of e.series) {
                const meta = metas?.get(series.source);
                if (meta) this.updateObservedFeed(meta, series.status, series.message, series.asOf);
              }
              this.cvdListeners.get(id)?.(e);
            }
            if(e.type==='effort-result')this.effortListeners.get(id)?.(e);
            if(e.type==='ticker-batch'){
              const ticker=this.tickerListeners.get(id);
              if(ticker?.revision===e.configRevision){const meta=this.tickerStatusMeta.get(id);if(meta)this.updateObservedFeed(meta,e.status.state,e.status.message,e.status.lastUpdate);ticker.callback(e);}
            }
            if(e.type==='trade-bubbles-batch'){const bubbles=this.tradeBubbleListeners.get(id);if(bubbles?.revision===e.configRevision)bubbles.callback(e);}
            const l=this.listeners.get(id);if(l&&'key'in e&&l.key===e.key)l.callback(e);
            const heatmap=this.heatmapListeners.get(id);if(heatmap&&e.type==='heatmap-batch'&&heatmap.key===e.key){const start=performance.now();heatmap.callback(e);this.historyApply.heatmapMs+=performance.now()-start;this.historyApply.heatmapBatches++;}
            if(e.type==='trade-size-batch')this.tsizeListeners.get(id)?.(e);
            if(e.type==='aggregation-capabilities')this.capabilityListeners.get(id)?.(e);
            if(e.type==='session-vwap-batch')this.sessionVwapListeners.get(id)?.(e);
            const orderWalls=this.orderWallListeners.get(id);if(orderWalls&&e.type==='order-wall-batch'){const start=performance.now();orderWalls(e);this.historyApply.orderWallsMs+=performance.now()-start;this.historyApply.orderWallsBatches++;}
            const netPositioning=this.netPositioningListeners.get(id);if(netPositioning&&e.type.startsWith('net-positioning-'))netPositioning(e as NetPositioningEvent);
            const rawOpenInterest=this.rawOpenInterestListeners.get(id);if(rawOpenInterest&&e.type.startsWith('raw-open-interest-')){const meta=this.nativeOiStatusMeta.get(id);if(meta&&e.type==='raw-open-interest-native')this.updateObservedFeed(meta,e.status.state,e.status.message,e.status.lastUpdate);else if(meta&&e.type==='raw-open-interest-error')this.updateObservedFeed(meta,'failed',e.message,e.at);rawOpenInterest(e as import('./raw-open-interest').RawOpenInterestEvent);}
            const depthMatrix=this.depthMatrixListeners.get(id);if(depthMatrix&&e.type==='depth-matrix-batch')depthMatrix(e);
            const tpo=this.tpoListeners.get(id);if(tpo&&'key'in e&&tpo.key===e.key&&e.type.startsWith('tpo-'))tpo.callback(e as Extract<Event,{type:'tpo-snapshot'|'tpo-patch'|'tpo-status'}>);
            if(e.type.startsWith('comparison-')){
              const event = e as ComparisonEvent;
              const meta = this.comparisonStatusMeta.get(id)?.get(event.identity.symbol);
              if (meta) this.updateObservedFeed(meta, event.status.state, event.status.message, event.status.lastCandleAt ?? 0);
              this.comparisonListeners.get(id)?.(event);
            }
            const depth=this.depthListeners.get(id);depth?.(e);
            const footprint=this.footprintListeners.get(id);if(footprint&&'key'in e&&footprint.key===e.key&&e.type.startsWith('footprint-')){const start=performance.now();footprint.callback(e);this.historyApply.footprintMs+=performance.now()-start;this.historyApply.footprintBatches++;}
          } catch(error) { console.error('Market data subscriber callback failed',error); }
        }
      } finally {
        if(e.type==='liquidation-map-batch')this.send({type:'liquidation-map-ack',id:e.ids[0]});
        if(e.type==='liquidation-batch')this.send({type:'liquidation-ack',id:e.ids[0],generation:e.generation,batchId:e.batchId});
        if(e.type==='raw-open-interest-native')this.send({type:'raw-open-interest-native-ack',id:e.ids[0],generation:e.generation,batchId:e.batchId});
        if(e.type==='session-vwap-batch')this.send({type:'session-vwap-ack',id:e.ids[0]!,generation:e.generation,batchId:e.batchId});
        if(e.type==='trade-size-batch')this.send({type:'trade-size-ack',id:e.ids[0]!,generation:e.generation,batchId:e.batchId});
        if(e.type==='cvd-batch')this.send({type:'cvd-ack',id:e.ids[0],generation:e.generation,batchId:e.batchId});
        if(e.type==='ticker-batch')this.send({type:'ticker-ack',id:e.ids[0],generation:e.generation,batchId:e.batchId});
        if(e.type==='trade-bubbles-batch')this.send({type:'trade-bubbles-ack',id:e.ids[0],generation:e.generation,batchId:e.batchId});
        if(e.type==='heatmap-batch')this.send({type:'heatmap-ack',key:e.key,generation:e.generation,batchId:e.batchId});
        if(isFootprintBatch(e)) this.send({type:'footprint-ack',key:e.key,generation:e.generation,batchId:e.batchId});
      }
    });
  }
  private chartStatusActions=new Map<string,Map<string,()=>void>>();
  reportChartStatus(id:string,source:string,message:string,state:string,lastUpdate:number,actions:Array<{label:string;run:()=>void}>=[],label='Chart history & indicators'){
    const key=`chart:${id}`;
    if(!message){this.clearChartStatus(id);return;}
    this.chartStatusActions.set(key,new Map(actions.map((action,index)=>[String(index),action.run])));
    this.setObservedFeed({key,kind:'chart',source,label,mode:this.feedMode('candles',source),message,state,lastUpdate,observed:true,
      actions:actions.map((action,index)=>({id:String(index),label:action.label}))});
  }
  runStatusAction(key:string,id:string){this.chartStatusActions.get(key)?.get(id)?.();}
  clearChartStatus(id:string){const key=`chart:${id}`;this.chartStatusActions.delete(key);this.removeObservedFeed(key);}
  feedStatusSnapshot(){return [...this.observedFeedStatuses.values()].map(status=>({...status}));}
  subscribeFeedStatuses(listener:(statuses:readonly MonitoredFeedStatus[])=>void){this.observedFeedStatusListeners.add(listener);listener(this.feedStatusSnapshot());return()=>{this.observedFeedStatusListeners.delete(listener);};}
  private feedMode(kind:MonitoredFeedStatus['kind'],source=''):MonitoredFeedMode{
    if(this.fixtureMode)return 'fixture';
    const staging=import.meta.env.VITE_DATA_MODE==='staging';
    if(kind==='cvd'&&staging)return 'recorded';
    if(kind==='candles'&&staging&&source.startsWith('binance:'))return 'recorded';
    return 'direct';
  }
  private startObservedFeed(meta:FeedStatusMeta){this.setObservedFeed({...meta,state:'starting',message:'Waiting for source status',lastUpdate:0,observed:false});}
  private updateObservedFeed(meta:FeedStatusMeta,state:string,message:string,lastUpdate:number,observed=true){this.setObservedFeed({...meta,state,message,lastUpdate,observed});}
  private setObservedFeed(status:MonitoredFeedStatus){
    const previous=this.observedFeedStatuses.get(status.key);
    this.observedFeedStatuses.set(status.key,status);
    const contentUnchanged=previous&&previous.kind===status.kind&&previous.source===status.source&&previous.label===status.label&&previous.mode===status.mode
      &&JSON.stringify(previous.actions)===JSON.stringify(status.actions)&&previous.state===status.state&&previous.message===status.message&&previous.observed===status.observed;
    const lastNotified=this.observedFeedNotifiedAt.get(status.key)??previous?.lastUpdate??0;
    if(previous&&contentUnchanged&&status.lastUpdate-lastNotified<1000)return;
    this.observedFeedNotifiedAt.set(status.key,status.lastUpdate);
    const snapshot=this.feedStatusSnapshot();
    for(const listener of this.observedFeedStatusListeners){try{listener(snapshot);}catch(error){console.error('Feed status subscriber failed',error);}}
  }
  private removeObservedFeed(key:string){if(!this.observedFeedStatuses.delete(key))return;this.observedFeedNotifiedAt.delete(key);const snapshot=this.feedStatusSnapshot();for(const listener of this.observedFeedStatusListeners){try{listener(snapshot);}catch(error){console.error('Feed status subscriber failed',error);}}}
  send(c:Command){if(c.type==='execution-aggregation-fixture')this.executionFixtureSelected=this.fixtureMode;else if(c.type==='fixture')this.executionFixtureSelected=false;if(feedDiagnosticsEnabled){this.protocolStats.commands++;this.protocolStats.commandTypes[c.type]=(this.protocolStats.commandTypes[c.type]??0)+1;}this.worker.postMessage(c);}
  protocolDiagnostics(){return {...this.protocolStats,commandTypes:{...this.protocolStats.commandTypes},eventTypes:{...this.protocolStats.eventTypes},subscriptions:{candles:this.listeners.size,cvd:this.cvdListeners.size,netPositioning:this.netPositioningListeners.size,rawOpenInterest:this.rawOpenInterestListeners.size,depth:this.depthListeners.size,footprint:this.footprintListeners.size}};}
  resetProtocolDiagnostics(){this.protocolStats={commands:0,events:0,commandTypes:{},eventTypes:{}};this.historyApply.footprintMs=0;this.historyApply.heatmapMs=0;this.historyApply.orderWallsMs=0;this.historyApply.footprintBatches=0;this.historyApply.heatmapBatches=0;this.historyApply.orderWallsBatches=0;}
  retry(id:string){const token=this.current.get(id);if(token)this.send({type:'retry',id:token});}
  subscribe(id:string,s:Series,callback:(e:Event)=>void) {
    const previous=this.current.get(id);if(previous){this.removeObservedFeed(this.listeners.get(previous)?.status.key??'');this.listeners.delete(previous);this.send({type:'unsubscribe',id:previous});}
    const token=`${id}:${++this.sequence}`;
    const source=connectionKey(s), instrument=instrumentOf(s);
    const meta:FeedStatusMeta={key:`candles:${token}`,kind:'candles',source,label:`${instrument.native} · ${aggregationLabel(seriesAggregation(s))} candles`,mode:this.feedMode('candles',source)};
    this.current.set(id,token);this.listeners.set(token,{key:keyOf(s),callback,status:meta});this.startObservedFeed(meta);this.send({type:'subscribe',id:token,series:s});
    return ()=>{if(this.current.get(id)!==token)return;this.listeners.delete(token);this.current.delete(id);this.removeObservedFeed(meta.key);this.send({type:'unsubscribe',id:token});};
  }
  subscribeDepth(id:string,bandPercent:number,callback:(e:Event)=>void) {
    if(!validDepthBand(bandPercent))throw new RangeError('Depth band must be from 0.01% through 0.25% in 0.01% steps');
    const previous=this.currentDepth.get(id);if(previous){this.depthListeners.delete(previous);this.send({type:'depth-unsubscribe',id:previous});}
    const token=`depth:${id}:${++this.sequence}`;this.currentDepth.set(id,token);this.depthListeners.set(token,callback);this.send({type:'depth-subscribe',id:token,bandPercent});
    return ()=>{this.depthListeners.delete(token);if(this.currentDepth.get(id)===token)this.currentDepth.delete(id);this.send({type:'depth-unsubscribe',id:token});};
  }
  subscribeHeatmap(id:string,resolution:HeatmapResolution,callback:(e:Event)=>void,market:Market='perpetual') {
    const previous=this.currentHeatmap.get(id);if(previous){this.heatmapListeners.delete(previous);this.send({type:'heatmap-unsubscribe',id:previous});}
    const token=`heatmap:${id}:${++this.sequence}`;this.currentHeatmap.set(id,token);this.heatmapListeners.set(token,{key:heatmapKey(resolution),callback});
    this.send({type:'heatmap-subscribe',id:token,resolution,...(market==='spot'?{market:'spot'}:{})});
    return ()=>{this.heatmapListeners.delete(token);if(this.currentHeatmap.get(id)===token)this.currentHeatmap.delete(id);this.send({type:'heatmap-unsubscribe',id:token});};
  }
  requestHeatmapViewport(id:string,viewport:import('./staging-heatmap').HeatmapViewport){if(import.meta.env.VITE_DATA_MODE!=='staging')return;const token=this.currentHeatmap.get(id);if(token)this.send({type:'heatmap-viewport',id:token,viewport});}
  subscribeOrderWalls(id:string,request:OrderWallRequest,callback:(e:Extract<Event,{type:'order-wall-batch'}>)=>void){const previous=this.currentOrderWalls.get(id);if(previous){this.orderWallListeners.delete(previous);this.send({type:'order-wall-unsubscribe',id:previous});}const token=`order-walls:${id}:${++this.sequence}`;this.currentOrderWalls.set(id,token);this.orderWallListeners.set(token,callback);this.send({type:'order-wall-subscribe',id:token,request});return ()=>{this.orderWallListeners.delete(token);if(this.currentOrderWalls.get(id)===token)this.currentOrderWalls.delete(id);this.send({type:'order-wall-unsubscribe',id:token});};}
  updateOrderWalls(id:string,settings:OrderWallsSettings){const token=this.currentOrderWalls.get(id);if(token)this.send({type:'order-wall-settings',id:token,settings});}
  updateOrderWallsViewport(id:string,from:number,to:number,autoPriceWidth?:number){const token=this.currentOrderWalls.get(id);if(token&&Number.isFinite(from)&&Number.isFinite(to)&&from<to)this.send({type:'order-wall-viewport',id:token,from,to,...(Number.isFinite(autoPriceWidth)?{autoPriceWidth}:{})});}
  retryOrderWallsHistory(id:string){const token=this.currentOrderWalls.get(id);if(token)this.send({type:'order-wall-retry',id:token});}
  updateNetPositioningViewport(id:string,from:number,to:number){const token=this.currentNetPositioning.get(id);if(token)this.send({type:'net-positioning-viewport',id:token,from,to});}
  subscribeNetPositioning(id:string,request:NetPositioningRequest,callback:(event:NetPositioningEvent)=>void){
    const previous=this.currentNetPositioning.get(id);if(previous){this.netPositioningListeners.delete(previous);this.send({type:'net-positioning-unsubscribe',id:previous});}
    const token=`net-positioning:${id}:${++this.sequence}`;this.currentNetPositioning.set(id,token);this.netPositioningListeners.set(token,callback);
    this.send({type:'net-positioning-subscribe',id:token,request});
    return ()=>{this.netPositioningListeners.delete(token);if(this.currentNetPositioning.get(id)===token)this.currentNetPositioning.delete(id);this.send({type:'net-positioning-unsubscribe',id:token});};
  }
  subscribeRawOpenInterest(id:string,request:import('./raw-open-interest').RawOpenInterestRequest,callback:(event:import('./raw-open-interest').RawOpenInterestEvent)=>void){
    const previous=this.currentRawOpenInterest.get(id);if(previous){const meta=this.nativeOiStatusMeta.get(previous);if(meta)this.removeObservedFeed(meta.key);this.nativeOiStatusMeta.delete(previous);this.rawOpenInterestListeners.delete(previous);this.send({type:'raw-open-interest-unsubscribe',id:previous});}
    const token=`raw-open-interest:${id}:${++this.sequence}`;this.currentRawOpenInterest.set(id,token);this.rawOpenInterestListeners.set(token,callback);
    if(request.instrument){const m=request.instrument,meta:FeedStatusMeta={key:`oi:${token}`,kind:'open-interest',source:m.id,label:`OI · Lighter ${m.base} Perpetual`,mode:this.fixtureMode?'fixture':'direct'};this.nativeOiStatusMeta.set(token,meta);this.startObservedFeed(meta);}
    this.send({type:'raw-open-interest-subscribe',id:token,request});
    return ()=>{const meta=this.nativeOiStatusMeta.get(token);if(meta)this.removeObservedFeed(meta.key);this.nativeOiStatusMeta.delete(token);this.rawOpenInterestListeners.delete(token);if(this.currentRawOpenInterest.get(id)===token)this.currentRawOpenInterest.delete(id);this.send({type:'raw-open-interest-unsubscribe',id:token});};
  }
  updateRawOpenInterestViewport(id:string,from:number,to:number,known:string[]=[]){const token=this.currentRawOpenInterest.get(id);if(token&&Number.isSafeInteger(from)&&from>0&&Number.isSafeInteger(to)&&from<to&&known.length<=15)this.send({type:'raw-open-interest-history-viewport',id:token,from,to,known});}
  retryRawOpenInterestHistory(id:string){const token=this.currentRawOpenInterest.get(id);if(token)this.send({type:'raw-open-interest-history-retry',id:token});}
  subscribeDepthMatrix(id:string,settings:DepthMatrixSettings,callback:(event:Extract<Event,{type:'depth-matrix-batch'}>)=>void){
    const previous=this.currentDepthMatrix.get(id);if(previous){this.depthMatrixListeners.delete(previous);this.send({type:'depth-matrix-unsubscribe',id:previous});}
    const token=`depth-matrix:${id}:${++this.sequence}`;this.currentDepthMatrix.set(id,token);this.depthMatrixListeners.set(token,callback);
    this.send({type:'depth-matrix-subscribe',id:token,settings});
    return ()=>{this.depthMatrixListeners.delete(token);if(this.currentDepthMatrix.get(id)===token)this.currentDepthMatrix.delete(id);this.send({type:'depth-matrix-unsubscribe',id:token});};
  }
  updateDepthMatrixSettings(id:string,settings:DepthMatrixSettings,viewport?:DepthMatrixViewport){const token=this.currentDepthMatrix.get(id);if(token)this.send({type:'depth-matrix-settings',id:token,settings,...(viewport?{viewport}:{})});}
  updateDepthMatrixViewport(id:string,viewport:DepthMatrixViewport){const token=this.currentDepthMatrix.get(id);if(token)this.send({type:'depth-matrix-viewport',id:token,viewport});}
  retryDepthMatrix(id?:string,settings?:DepthMatrixSettings,viewport?:DepthMatrixViewport){const token=id?this.currentDepthMatrix.get(id):'depth-matrix-retry';if(token)this.send({type:'depth-matrix-retry',id:token,...(settings?.instrument?.venue==='lighter'?{settings,...(viewport?{viewport}:{})}:{})});}
  subscribeTpo(id:string,series:Series,settings:TpoIndicatorSettings,callback:(event:Extract<Event,{type:'tpo-snapshot'|'tpo-patch'|'tpo-status'}>)=>void){
    const previous=this.currentTpo.get(id);if(previous){this.tpoListeners.delete(previous);this.send({type:'tpo-unsubscribe',id:previous});}
    const token=`tpo:${id}:${++this.sequence}`;const key=`${connectionKey(series)}:${instrumentOf(series).native}:tpo:1m`;this.currentTpo.set(id,token);this.tpoListeners.set(token,{key,callback});
    this.send({type:'tpo-subscribe',id:token,series,settings});
    return ()=>{this.tpoListeners.delete(token);if(this.currentTpo.get(id)===token)this.currentTpo.delete(id);this.send({type:'tpo-unsubscribe',id:token});};
  }
  updateTpo(id:string,settings:TpoIndicatorSettings){const token=this.currentTpo.get(id);if(token)this.send({type:'tpo-settings',id:token,settings});}
  retryTpo(id:string){const token=this.currentTpo.get(id);if(token)this.send({type:'tpo-retry',id:token});}
  subscribeComparison(id:string,request:ComparisonRequest,callback:(event:ComparisonEvent)=>void){
    const previous=this.currentComparison.get(id);if(previous){this.comparisonListeners.delete(previous);for(const meta of this.comparisonStatusMeta.get(previous)?.values()??[])this.removeObservedFeed(meta.key);this.comparisonStatusMeta.delete(previous);this.send({type:'comparison-unsubscribe',id:previous});}
    const token=`comparison:${id}:${++this.sequence}`;this.currentComparison.set(id,token);this.comparisonListeners.set(token,callback);
    const statuses=new Map<string,FeedStatusMeta>();
    for(const symbol of request.symbols){const meta:FeedStatusMeta={key:`comparison:${token}:${symbol}`,kind:'comparison',source:'hyperliquid:perpetual',label:`${symbol} comparison · ${request.interval}`,mode:this.feedMode('comparison','hyperliquid:perpetual')};statuses.set(symbol,meta);this.startObservedFeed(meta);}
    this.comparisonStatusMeta.set(token,statuses);
    this.send({type:'comparison-subscribe',id:token,request});
    return ()=>{this.comparisonListeners.delete(token);if(this.currentComparison.get(id)===token)this.currentComparison.delete(id);for(const meta of statuses.values())this.removeObservedFeed(meta.key);this.comparisonStatusMeta.delete(token);this.send({type:'comparison-unsubscribe',id:token});};
  }
  retryComparison(id:string){const token=this.currentComparison.get(id);if(token)this.send({type:'comparison-retry',id:token});}
  private executionPresentationKeys=new Map<string,string>();
  private sendExecutionPresentation(token:string|undefined,domain:string,window:import('../aggregation/execution-retention').ExecutionRetentionWindow|null){
    if(!token)return;const signature=JSON.stringify([domain,window]);if(this.executionPresentationKeys.get(token)===signature)return;
    this.executionPresentationKeys.set(token,signature);while(this.executionPresentationKeys.size>128)this.executionPresentationKeys.delete(this.executionPresentationKeys.keys().next().value!);
    this.send({type:'execution-presentation',id:token,domain,window});
  }
  setExecutionPresentation(id:string,domain:string,window:import('../aggregation/execution-retention').ExecutionRetentionWindow|null){this.sendExecutionPresentation(this.current.get(id),domain,window);this.sendExecutionPresentation(this.currentFootprint.get(id),domain,window);}
  setTSizeExecutionPresentation(id:string,domain:string,window:import('../aggregation/execution-retention').ExecutionRetentionWindow|null){this.sendExecutionPresentation(this.currentTSize.get(id),domain,window);}
  retryExecutionHistory(id:string,domain:string,beforeFirstExecution:string){const token=this.current.get(id);if(token)this.send({type:'execution-history-retry',id:token,domain,beforeFirstExecution});}
  requestCandleViewport(id:string,from:number,to:number,known:number[],beforeOrdinal?:number,beforeFirstExecution?:string,edgePan=false,liveEdge=false){if(this.fixtureMode&&!this.executionFixtureSelected&&beforeOrdinal===undefined&&beforeFirstExecution===undefined)return;const token=this.current.get(id);if(token)this.send({type:'candle-viewport',id:token,from,to,known,...(edgePan?{edgePan:true}:{}),...(liveEdge?{liveEdge:true}:{}),...(beforeOrdinal!==undefined?{beforeOrdinal}:{}),...(beforeFirstExecution!==undefined?{beforeFirstExecution}:{})});}
  requestFootprintViewport(id:string,from:number,to:number,analysis:FootprintAnalysisDemand={enabled:false,lookback:50},beforeOrdinal?:number,beforeFirstExecution?:string){if(import.meta.env.VITE_DATA_MODE!=='staging'&&!this.executionFixtureSelected&&beforeOrdinal===undefined&&beforeFirstExecution===undefined)return;const token=this.currentFootprint.get(id);if(token)this.send({type:'footprint-viewport',id:token,from,to,analysis,...(beforeOrdinal!==undefined?{beforeOrdinal}:{}),...(beforeFirstExecution!==undefined?{beforeFirstExecution}:{})});}
  retryDepth(){this.send({type:'depth-retry'});}
  subscribeFootprint(id:string,series:Series,rowPrice:number,callback:(e:Event)=>void) {
    if(series.venue!=='binance'&&(series.venue!=='lighter'||!series.instrument))return ()=>{};
    if(!validFootprintRowPrice(rowPrice))throw new RangeError(`Price level must be greater than $0 and no more than $10,000 ${instrumentOf(series).quote}`);
    const previous=this.currentFootprint.get(id);if(previous){this.footprintListeners.delete(previous);this.send({type:'footprint-unsubscribe',id:previous});}
    const token=`${series.venue==='lighter'?'native-footprint':'footprint'}:${id}:${++this.sequence}`;const key=footprintKeyOf(series,rowPrice);this.currentFootprint.set(id,token);this.footprintListeners.set(token,{key,callback,series:structuredClone(series),rowPrice});this.send({type:'footprint-subscribe',id:token,series,rowPrice});
    return ()=>{this.footprintListeners.delete(token);if(this.currentFootprint.get(id)===token)this.currentFootprint.delete(id);this.send({type:'footprint-unsubscribe',id:token});};
  }
  subscribeLiquidationMap(id:string,from:number,to:number,settings:import('../liquidation-map/model').MapSettings,callback:(e:import('../liquidation-map/model').MapBatch)=>void,viewport?:Omit<import('../liquidation-map/tile-client').HeatmapViewport,'from'|'to'>,instrument?:string){const token=`map:${id}:${++this.sequence}`;this.mapListeners.set(token,callback);this.send({type:'liquidation-map-subscribe',id:token,from,to,settings,viewport,instrument});return{update:(from:number,to:number,settings:import('../liquidation-map/model').MapSettings,viewport?:Omit<import('../liquidation-map/tile-client').HeatmapViewport,'from'|'to'>,instrument?:string)=>this.send({type:'liquidation-map-update',id:token,from,to,settings,viewport,instrument}),dispose:()=>{this.heatmapTileReceiver.release(token);this.mapListeners.delete(token);this.send({type:'liquidation-map-unsubscribe',id:token});}};}
  subscribeLiquidations(id:string,request:import('../liquidations/protocol').LiquidationRequest,callback:(e:import('../liquidations/protocol').LiquidationBatch)=>void){
    const old=this.liquidationTokens.get(id);if(old){this.liquidationListeners.delete(old);this.send({type:'liquidation-unsubscribe',id:old});}
    const token=`liquidation:${id}:${++this.sequence}`;this.liquidationTokens.set(id,token);this.liquidationListeners.set(token,callback);this.send({type:'liquidation-subscribe',id:token,request});
    return ()=>{this.liquidationListeners.delete(token);if(this.liquidationTokens.get(id)===token)this.liquidationTokens.delete(id);this.send({type:'liquidation-unsubscribe',id:token});};
  }
  updateLiquidations(id:string,request:import('../liquidations/protocol').LiquidationRequest){const token=this.liquidationTokens.get(id);if(token)this.send({type:'liquidation-update',id:token,request});}
  subscribeCvd(id:string,request:import('./cvd').CvdRequest,callback:(event:import('./cvd').CvdEvent)=>void){
    const old=this.currentCvd.get(id);if(old){this.nativeCvdTokens.delete(old);this.tieredCvdTokens.delete(old);this.cvdListeners.delete(old);for(const meta of this.cvdStatusMeta.get(old)?.values()??[])this.removeObservedFeed(meta.key);this.cvdStatusMeta.delete(old);this.send({type:'cvd-unsubscribe',id:old});}
    const token=`cvd:${id}:${++this.sequence}`;this.currentCvd.set(id,token);this.cvdListeners.set(token,callback);
    const statuses=new Map<string,FeedStatusMeta>();
    for(const source of request.sources){const connection=source;const venue=source.startsWith('binance:spot')?'Binance Spot':source.startsWith('binance:')?'Binance USD-M Perpetual':'Bybit Perpetual';const meta:FeedStatusMeta={key:`cvd:${token}:${source}`,kind:'cvd',source:connection,label:`CVD · ${venue}`,mode:this.feedMode('cvd',source)};statuses.set(source,meta);this.startObservedFeed(meta);}
    for(const m of request.nativeInstruments??[]){this.nativeCvdTokens.add(token);const meta:FeedStatusMeta={key:`cvd:${token}:${m.id}`,kind:'cvd',source:m.id,label:`CVD · Lighter ${m.base}/${m.quote} ${m.product==='spot'?'Spot':'Perpetual'}`,mode:this.fixtureMode?'fixture':'direct'};statuses.set(m.id,meta);this.startObservedFeed(meta);}
    if(usesTieredCvd(this.cvdMode(),request))this.tieredCvdTokens.add(token);
    this.cvdStatusMeta.set(token,statuses);this.send({type:'cvd-subscribe',id:token,request});
    return ()=>{this.nativeCvdTokens.delete(token);this.tieredCvdTokens.delete(token);this.cvdListeners.delete(token);if(this.currentCvd.get(id)===token)this.currentCvd.delete(id);for(const meta of statuses.values())this.removeObservedFeed(meta.key);this.cvdStatusMeta.delete(token);this.send({type:'cvd-unsubscribe',id:token});};
  }
  subscribeTicker(id:string,config:import('../ticker/model').TickerConfig,callback:(e:import('../ticker/model').TickerBatch)=>void) {
    const previous=this.currentTicker.get(id);if(previous){this.tickerListeners.delete(previous);const oldMeta=this.tickerStatusMeta.get(previous);if(oldMeta)this.removeObservedFeed(oldMeta.key);this.tickerStatusMeta.delete(previous);this.send({type:'ticker-unsubscribe',id:previous});}
    const token=`ticker:${id}:${++this.sequence}`;const markets=config.markets.map(source=>config.instrument?tickerMarketLabel(config,source):source==='binance:spot'?'Binance Spot':source==='binance:perpetual'?'Binance USD-M Perpetual':source==='hyperliquid:perpetual'?'Hyperliquid Perpetual':'Bybit Perpetual');
    const meta:FeedStatusMeta={key:`ticker:${token}`,kind:'ticker',source:markets.join(' + ')||'Execution feeds',label:`Trade ticker · ${markets.length||'no'} market${markets.length===1?'':'s'}`,mode:this.fixtureMode?'fixture':'direct'};
    this.currentTicker.set(id,token);this.tickerListeners.set(token,{revision:0,callback});this.tickerStatusMeta.set(token,meta);this.startObservedFeed(meta);this.send({type:'ticker-subscribe',id:token,configRevision:0,config});
    return ()=>{this.tickerListeners.delete(token);if(this.currentTicker.get(id)===token)this.currentTicker.delete(id);this.removeObservedFeed(meta.key);this.tickerStatusMeta.delete(token);this.send({type:'ticker-unsubscribe',id:token});};
  }
  updateTicker(id:string,config:import('../ticker/model').TickerConfig) {const token=this.currentTicker.get(id);const listener=token&&this.tickerListeners.get(token);if(token&&listener){listener.revision++;const meta=this.tickerStatusMeta.get(token);if(meta){const markets=config.markets.map(source=>config.instrument?tickerMarketLabel(config,source):source==='binance:spot'?'Binance Spot':source==='binance:perpetual'?'Binance USD-M Perpetual':source==='hyperliquid:perpetual'?'Hyperliquid Perpetual':'Bybit Perpetual');const source=markets.join(' + ')||'Execution feeds';if(source!==meta.source){const next:FeedStatusMeta={...meta,source,label:`Trade ticker · ${markets.length||'no'} market${markets.length===1?'':'s'}`,mode:this.fixtureMode?'fixture':'direct'};this.tickerStatusMeta.set(token,next);this.startObservedFeed(next);}}this.send({type:'ticker-update',id:token,configRevision:listener.revision,config});}}
  retryTicker(id:string){const token=this.currentTicker.get(id);if(token&&this.tickerListeners.has(token))this.send({type:'ticker-retry',id:token});}
  subscribeTradeBubbles(id:string,request:import('./trade-bubbles-service').TradeBubbleRequest,callback:(event:import('../trade-bubbles/model').TradeBubbleBatch)=>void){
    const previous=this.currentTradeBubbles.get(id);if(previous){this.tradeBubbleListeners.delete(previous);this.send({type:'trade-bubbles-unsubscribe',id:previous});}
    const token=`trade-bubbles:${id}:${++this.sequence}`;this.currentTradeBubbles.set(id,token);this.tradeBubbleListeners.set(token,{revision:0,callback});
    this.send({type:'trade-bubbles-subscribe',id:token,configRevision:0,request});
    return ()=>{this.tradeBubbleListeners.delete(token);if(this.currentTradeBubbles.get(id)===token)this.currentTradeBubbles.delete(id);this.send({type:'trade-bubbles-unsubscribe',id:token});};
  }
  updateTradeBubbles(id:string,request:import('./trade-bubbles-service').TradeBubbleRequest){const token=this.currentTradeBubbles.get(id),listener=token&&this.tradeBubbleListeners.get(token);if(token&&listener){listener.revision++;this.send({type:'trade-bubbles-update',id:token,configRevision:listener.revision,request});}}
  retryTradeBubbles(){this.send({type:'trade-bubbles-retry',id:'trade-bubbles-retry'});}
  retryFootprint(id?:string){const token=id?this.currentFootprint.get(id):undefined;if(id&&!token)return;const listener=token?this.footprintListeners.get(token):undefined;this.send({type:'footprint-retry',...(token?{id:token}:{}),...(listener?.series.venue==='lighter'?{series:listener.series,rowPrice:listener.rowPrice}:{})});}
  dispose(){this.executionPresentationKeys.clear();this.capabilityListeners.clear();this.cvdHistoryDisposed=true;for(const r of this.cvdHistoryReads.values())r.cancel();this.cvdHistoryReads.clear();for(const r of this.effortClaims.values()){clearTimeout(r.timer);r.resolve(false);}this.effortClaims.clear();for(const r of this.effortExports.values()){clearTimeout(r.timer);r.reject(new Error('Feed disposed'));}this.effortExports.clear();this.effortListeners.clear();for(const r of this.watchRequests.values()){clearTimeout(r.timer);r.reject(new Error('Feed disposed'));}this.watchRequests.clear();this.watchListeners.clear();this.worker.onmessage=null;this.heatmapTileReceiver.clear();this.mapListeners.clear();this.liquidationListeners.clear();this.liquidationTokens.clear();this.tickerListeners.clear();this.currentTicker.clear();this.tickerStatusMeta.clear();this.tradeBubbleListeners.clear();this.currentTradeBubbles.clear();this.comparisonListeners.clear();this.currentComparison.clear();this.comparisonStatusMeta.clear();this.listeners.clear();this.current.clear();this.chartStatusActions.clear();this.observedFeedStatuses.clear();this.observedFeedNotifiedAt.clear();this.observedFeedStatusListeners.clear();this.depthListeners.clear();this.currentDepth.clear();this.footprintListeners.clear();this.currentFootprint.clear();this.heatmapListeners.clear();this.currentHeatmap.clear();this.orderWallListeners.clear();this.currentOrderWalls.clear();this.netPositioningListeners.clear();this.currentNetPositioning.clear();this.depthMatrixListeners.clear();this.currentDepthMatrix.clear();this.cvdListeners.clear();this.currentCvd.clear();this.nativeCvdTokens.clear();this.tieredCvdTokens.clear();this.cvdStatusMeta.clear();this.rawOpenInterestListeners.clear();this.currentRawOpenInterest.clear();this.nativeOiStatusMeta.clear();this.tpoListeners.clear();this.currentTpo.clear();this.tsizeListeners.clear();this.currentTSize.clear();this.sessionVwapListeners.clear();this.currentSessionVwap.clear();this.worker.terminate();}
}

function isFootprintBatch(event:Event):event is Extract<Event,{type:'footprint-status'|'footprint-snapshot'|'footprint-patch'}> {
  return event.type==='footprint-status'||event.type==='footprint-snapshot'||event.type==='footprint-patch';
}
