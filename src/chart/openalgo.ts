import {historyTrace,traceProductId,currentTraceContext} from '../history/trace';
import type {RenderCandidate} from '../history/readiness';
import {traceSync} from '../history/trace';
import {ExecutionDailyVwapModel} from '../indicators/execution-daily-vwap';
import type {SessionVwapBatch} from '../feed/execution-vwap';
import {DrawingLifecycle} from './drawing-lifecycle';
import {setDrawingTimeProjection} from 'openalgo-charts/draw';
import {aggregatedFootprintStats,projectFootprintSummaries} from './footprint-aggregation-projection';
import { footprintPalette } from '../theme';
import { drawingTimeframes, timeframeAllowed } from '../settings/timeframe-visibility';
import { instrumentKey, instrumentOf,seriesAggregation,footprintAxisPosition,footprintIdentity } from '../feed/protocol';
import {aggregationLabel,aggregationKey,legacyAggregation,timeBucket,type AggregationSpec} from '../aggregation/spec';
import {timeAtOffset,timeOffsetAt} from '../aggregation/time-domain';
import {CandleDomain,type EventPositionKind} from '../aggregation/candle-domain';
import { invalidateProfiles, registerFixedRangeProfile, setFixedProfileStep } from './fixed-range-volume-profile';
import { workspacePanelStorage } from '../workspaces/panel-storage';
import { RectangleDragPreview } from './rectangle-drag-preview';
import {setVenueLabelIcon,venueLabelIcon,venueIconPath,setLabelCurrencySource,type LabelVenue} from './venue-label';
import {candleGeometry} from 'openalgo-charts';
import { CandleElapsedTimer } from './candle-elapsed-timer';
import {PositioningRangePreview,type PositioningRange} from './positioning-range';
import {paneHeaderSlots,PANE_HEADER_ACTION_SPACE,netPositioningOptionsWidth}from './pane-header';
import { DailyVwapPrimitive } from './daily-vwap';
import type { DailyVwapSettings } from '../indicators/daily-vwap';
import { otherFootprintTotals } from '../footprint-totals-tooltip';
import { anchorTimeAxisToPrimary } from './primary-time-axis';
import { effectiveCurrency } from '../currency-display';
import { WatchZones } from './watch-zones';
import type {LevelWatch} from '../level-watch/types';
import { AxisGrid } from './axis-grid';
import { OrderBookHeatmap } from './orderbook-heatmap';
import type { HeatmapSettings, LiquidityBucket } from '../feed/heatmap-model';
import { OrderWallsPrimitive, orderWallsFitRange } from './order-walls';
import { NetPositioningPane, netPositioningSourceColors } from './net-positioning';
import type { NetPositioningLabels } from './net-positioning';
import type { NetPositioningCandle, NetPositioningFeedStatus, NetPositioningMethod, NetPositioningUnitVerification, NetPositioningVenue } from '../feed/net-positioning';
import { ExecutionHoverRay } from './execution-hover-ray';
import { ORDER_WALL_ARCHIVE_MAX_SEGMENTS, ORDER_WALL_ARCHIVE_MAX_VALUE_RUNS, ORDER_WALL_ARCHIVE_MAX_VALUE_RUNS_PER_SEGMENT,
  ORDER_WALL_MAX_SEGMENTS, ORDER_WALL_MAX_VALUE_RUNS, ORDER_WALL_MAX_VALUE_RUNS_PER_SEGMENT } from '../feed/order-walls';
import type { OrderWallHit, OrderWallPatch, OrderWallSegment, OrderWallsSettings, OrderWallStatus } from '../feed/order-walls';
import {
  createChart,
  formatZonedTimeSeconds,formatZonedCrosshairLabel,
  InvalidationLevel,
  type Bar,
  type Chart as OpenAlgoChart,
  type RendererChoice,
  type SeriesApi,
  type IPrimitive,
} from 'openalgo-charts';
import { ChartObjects } from 'openalgo-charts';
import { DrawingController, InstrumentDrawings, memoryDrawingStore, registerBuiltinDrawingTools, registeredDrawingTools, type Drawing, type DrawingDocumentStore } from 'openalgo-charts/draw';
import { type CanonicalSeries } from '../feed/protocol';
import { DEFAULT_FOOTPRINT_OPTIONS, type FootprintBar as OpenAlgoFootprintBar, type FootprintHover, type FootprintOptions } from 'openalgo-charts/profile';
import type { Candle, FootprintAnalysisDemand, FootprintAnalysisSummary, FootprintBar } from '../feed/protocol';
import { MAX_BARS } from '../feed/reconcile';
import { formatPrice } from './format';
import { DrawingAxisPriceLabels, registerIQDrawingLabelRenderers } from './drawing-labels';
import { TerminalFootprint,footprintColumn } from './terminal-footprint';
import { FootprintTotalsPane, type FootprintDeltaFlipPresentation } from './footprint-totals';
import type { FootprintBarStats, FootprintStatRow } from 'openalgo-charts/profile';
import { FootprintActivity } from './footprint-activity';
import { TpoProfilePrimitive } from './tpo-profile';
import type { TpoNakedLevel, TpoSession } from '../indicators/tpo-engine';
import type { TpoIndicatorSettings } from '../indicators/tpo-settings';
import { footprintForUnits, type FootprintUnits } from './footprint-units';
import type { Scheduler } from './scheduler';

import { CHART_THEMES, THEME_EVENT, chartTheme, currentTheme, type ThemeName } from '../theme';
import { TYPOGRAPHY_EVENT } from '../typography';
import { getDisplayTimezone, TIMEZONE_EVENT } from '../timezone';

function toBar(candle: Candle, time = candle.t/1000): Bar {
  return {
    time,
    open: candle.o,
    high: candle.h,
    low: candle.l,
    close: candle.c,
    volume: candle.v,
  };
}

function toExecutionBar(footprint: FootprintBar): Bar {
  const volume = footprint.cells.reduce((sum, cell) => sum + cell.bidVol + cell.askVol, 0);
  return { time: footprint.time, open: footprint.open, high: footprint.high, low: footprint.low, close: footprint.close, volume };
}

function toFootprintBar(bar: FootprintBar): OpenAlgoFootprintBar {
  return {
    time: bar.time,
    // OpenAlgo draws cells around their centre; canonical cells carry lower bounds.
    cells: bar.cells.map(cell => ({ ...cell, price: cell.price + bar.rowSize / 2 })),
    delta: bar.delta,
    minDelta: bar.minDelta,
    maxDelta: bar.maxDelta,
    rowSize: bar.rowSize,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    // The OpenAlgo `trades` statistic means individual classified records. These
    // rows are exchange aggregate observations and deliberately omit tradeCount.
  };
}

interface ViewAnchor { eventAnchor?:{key:number;fromOffset:number;toOffset:number};fromTime: number; toTime: number;domain?:'time'|'event';context?:string }
const MAX_BAR_SPACING = 320;
const PRESENT_RIGHT_GUTTER_PX = 112;
let drawingToolsRegistered = false;
function isArchiveOrderWall(segment:OrderWallSegment){return segment.presentationKind!=='current-snapshot'&&typeof segment.archiveEntryId==='string'&&segment.archiveEntryId.length>0;}

/** Owns the chart engine while routing its frames through the shared visible-panel scheduler. */
export class OpenAlgoCandleChart {
  visible = false;
  private lastHistoryTrace?:import('../history/trace-contract').TraceContext;
  traceContext(){return this.lastHistoryTrace;}
  private traceGeneration=0;private traceSubmittedGeneration=-1;
  private heatmap: OrderBookHeatmap | null = null;
  private orderWalls: OrderWallsPrimitive | null = null;
  private tpoProfile: TpoProfilePrimitive | null = null;
  private dailyVwap: DailyVwapPrimitive | null = null;
  private dailyVwapInterval = 60;
  private dailyVwapExecution=false;private dailyVwapConfig:DailyVwapSettings|null=null;private executionVwap=new ExecutionDailyVwapModel();private dailyVwapSourceStatus:SessionVwapBatch['status']|undefined;
  private netPositioningPanes = new Map<string, { series: SeriesApi; primitive: NetPositioningPane; paneIndex: number; cumulativeLayout?: boolean }>();
  onNetPositioningVenueToggle?: (id: string, venue: NetPositioningVenue) => void;
  private netPositioningAxes = new Map<string, HTMLElement>();
  private netPositioningLegends = new Map<string, { element: HTMLElement; abort: AbortController; venuesKey: string }>();
  private footprintTotalsPanes = new Map<string, { series: SeriesApi; primitive: FootprintTotalsPane; paneIndex: number; autoHeight: number; autoWeight: number | null }>();
  private executionComponentKeys:Set<number>|null=null;
  private footprintAnalysisSummaries: readonly FootprintAnalysisSummary[] = [];
  private footprintAnalysisNeedsSync = false;
  private readonly netPositioningViewportSubscriptions: (() => void)[] = [];
  private orderWallSegments = new Map<string, OrderWallSegment>();
  private orderWallValueQueue: Array<{ id: string; point: OrderWallSegment['valueRuns'][number] }> = [];
  private orderWallValueQueueStart = 0;
  private orderWallValueCount = 0;
  private orderWallDirectValueCount = 0;
  private orderWallArchiveValueQueue: Array<{ id: string; point: OrderWallSegment['valueRuns'][number] }> = [];
  private orderWallArchiveValueQueueStart = 0;
  private orderWallArchiveValueCount = 0;
  private orderWallDirectSegmentCount = 0;
  private orderWallArchiveSegmentCount = 0;
  private orderWallValuesLimited = false;
  private orderWallEpisodesLimited = false;
  private orderWallStatus: OrderWallStatus = { state: 'loading' };
  readonly chart: OpenAlgoChart;
  readonly drawings: DrawingController;
  readonly objects: ChartObjects;
  readonly scopedDrawings: InstrumentDrawings;
  private drawingLifecycle!:DrawingLifecycle;
  private drawingNotice=document.createElement('div');
  private readonly axisGrid = new AxisGrid(getDisplayTimezone());
  private readonly executionHoverRay = new ExecutionHoverRay();
  private readonly positioningRangePreview = new PositioningRangePreview();
  setPositioningRange(range:PositioningRange|null){this.positioningRangePreview.set(range);}
  positioningRangeDiagnostics(){return this.positioningRangePreview.diagnostics();}
  readonly series: SeriesApi;
  private footprintIndexSeries: SeriesApi | null = null;
  readonly stats = { draws: 0, footprintSets: 0 };
  private readonly callbacks = new Map<number, () => void>();
  private times: number[] = [];
  private nextFrame = 0;
  private disposed = false;
  private venueIconLoads:HTMLImageElement[]=[];
  private readonly inputAbort = new AbortController();
  private readonly drawingAxisLabels: DrawingAxisPriceLabels[] = [];
  private readonly rectangleDragPreview: RectangleDragPreview;
  private readonly drawingPreviews = new Map<string, Drawing>();
  private readonly drawingSubscriptions: (() => void)[] = [];
  private visibleCallbacks = new Map<() => void, () => void>();
  private latestTime = -Infinity;
  private latestBar: Bar | null = null;
  private candleTimerEnabled = true;
  private customAggregation=false;
  private aggregation:AggregationSpec=legacyAggregation('1m');
  private candleDomain=new CandleDomain('time');
  private eventContextKey='';
  private baseContextKey='';private executionDomain='';
  private candleTimerInterval = 60;
  private readonly candleTimer = new CandleElapsedTimer(
    () => this.mode === 'footprint' || this.basePriceVisible ? this.latestBar : null,
    spacing => this.mode === 'footprint' ? footprintColumn(this.footprintOptions, spacing).column / 2 + 8 : spacing * .4,
  );
  setCandleTimerEnabled(enabled: boolean) { this.candleTimerEnabled = enabled;this.refreshAggregationClock(); }
  tickCandleTimer() { if (!this.disposed){this.refreshAggregationClock();this.candleTimer.tick();} }
  candleTimerDiagnostics() { return this.candleTimer.diagnostics(); }
  private refreshAggregationClock(){
    const spec=this.aggregation;
    if(spec.kind!=='time'){this.candleTimerInterval=0;this.candleTimer.configure(false,0);return;}
    const time=Number.isFinite(this.latestTime)?Math.max(0,Math.floor(this.latestTime*1000)):Date.now(),bucket=timeBucket(spec,time);
    this.candleTimerInterval=(bucket.to-bucket.from)/1000;
    this.candleTimer.configure(this.candleTimerEnabled,this.candleTimerInterval);
  }
  private extrapolatedTime(anchor:number,offset:number){
    const spec=this.aggregation;if(spec.kind!=='time')return NaN;
    try{const n=Math.floor(offset),fraction=offset-n,a=timeAtOffset(spec,Math.floor(anchor*1000),n),b=timeAtOffset(spec,Math.floor(anchor*1000),n+1);return (a+(b-a)*fraction)/1000;}catch{return NaN;}
  }
  private logicalIndexAt(time:number){
    const layer=this.chart.dataLayer,first=layer.indexToTimeFloat(0),last=layer.indexToTimeFloat(layer.length-1);
    if(this.candleDomain.kind==='event'||time>=first&&time<=last)return layer.timeToIndexFloat(time);
    const spec=this.aggregation;if(spec.kind!=='time')return NaN;
    const before=time<first,anchor=before?first:last;
    try{return (before?0:layer.length-1)+timeOffsetAt(spec,Math.floor(anchor*1000),time*1000);}catch{return NaN;}
  }
  private candleTimes: number[] = [];
  private footprintTimes: number[] = [];
  private footprintBars: FootprintBar[] = [];
  private footprintSliceKey = '';
  private footprintOpacity = .85;
  private footprintUnits: FootprintUnits = 'btc';
  private pendingView: ViewAnchor | null = null;
  private mode: 'candle' | 'footprint' = 'candle';
  private nativeFootprintCandles = false;
  private footprint: TerminalFootprint | null = null;
  private footprintOptions: FootprintOptions = {
    ...DEFAULT_FOOTPRINT_OPTIONS,
    // Keep readable quantities with a wider gutter between footprint columns.
    font: 9, widthFactor: 0.76,
    displayMode: 'bidask', cellStyle: 'ladder',
    statsRows: [], tableRows: [],
    showCandle: true, showPoc: true, showValueArea: true, valueAreaColor: '#ffffff',
    pocStyle: 'outline', radius: 0,
    stackedImbalances: 0, cvdOffset: 0,
  };
  private readonly watchZones = new WatchZones();
  setWatchZones(watches:LevelWatch[]){this.watchZones.set(watches);}
  setExecutionHoverRay(execution:import('../feed/footprint').NormalizedExecution|null){this.executionHoverRay.setExecution(execution);}
  executionHoverDiagnostics(){return this.executionHoverRay.diagnostics();}
  watchPriceAt(x:number,y:number){const paneIndex=this.chart.primaryPaneIndex(),plot=this.chart.plotRect(paneIndex);if(!plot||x<plot.left||x>plot.left+plot.width||y<plot.top||y>plot.top+plot.height)return null;return Math.round(this.chart.panes()[paneIndex]!.yToPrice(y-plot.top)*10)/10;}
  focusWatch(lower:number,upper:number){const scale=this.chart.panes()[this.chart.primaryPaneIndex()]!.readoutScale();this.chart.setAutoScale(false);scale.setPriceRange({min:lower,max:upper});this.chart.invalidate(mask=>mask.invalidateGlobal(InvalidationLevel.Full));}
  fitOrderWalls(){
    const range=orderWallsFitRange([...this.orderWallSegments.values()],this.orderWallStatus.tickSize??.01,this.orderWallStatus.state==='live');
    if(!range)return false;
    const pane=this.chart.panes()[this.chart.primaryPaneIndex()];if(!pane)return false;
    pane.readoutScale().setAutoScale(false);
    pane.readoutScale().setPriceRange(range);
    this.chart.invalidate(mask=>mask.invalidateGlobal(InvalidationLevel.Full));
    return true;
  }
  private readonly footprintRefresh = () => this.refreshVisibleFootprint();
  private readonly reducedMotion = (() => { try { return window.matchMedia('(prefers-reduced-motion: reduce)'); } catch { return { matches: false }; } })();
  private readonly footprintActivity = new FootprintActivity(() => this.footprint?.options() ?? this.footprintOptions, () => this.reducedMotion.matches);
  // A sparse session must not stretch one price row to the entire pane.
  // This contributes only an autoscale extent; manual scaling remains owned by OpenAlgo.
  private readonly footprintScaleFloor: IPrimitive = {
    zOrder: () => 'bottom',
    draw: () => {},
    autoscaleInfo: () => {
      const extent = this.footprint?.autoscaleInfo();
      const scale = this.chart.panes()[this.chart.primaryPaneIndex()]?.priceScale;
      const rowSize = this.footprintBars.at(-1)?.rowSize;
      if (!extent || !scale || !rowSize || scale.height <= 0) return null;
      const usableHeight = scale.height * Math.max(0, 1 - scale.options.marginTop - scale.options.marginBottom);
      const span = Math.max(extent.max - extent.min, rowSize * usableHeight / 16);
      const centre = (extent.min + extent.max) / 2;
      return { min: centre - span / 2, max: centre + span / 2 };
    },
  };
  private readonly viewSubscriptions: (() => void)[] = [];
  private resizeSubscription?: () => void;
  private awaitingInitialSize: boolean;
  private footprintTotalsFitQueued = false;

  private readonly persistentWallRendering:boolean;

  constructor(private readonly container: HTMLElement, private readonly scheduler: Scheduler, renderer: RendererChoice = 'canvas2d', panelId = 'chart', initialSeries?: CanonicalSeries, private readonly deferEmptyPaint = false) {
    this.awaitingInitialSize = deferEmptyPaint;
    this.persistentWallRendering=renderer==='canvas2d';
    this.chart = createChart(container, {
      raf: {
        schedule: callback => {
          const handle = ++this.nextFrame;
          this.callbacks.set(handle, callback);
          this.scheduler.invalidate(this);
          return handle;
        },
        cancel: handle => {
          this.callbacks.delete(handle);
          if (!this.callbacks.size) this.scheduler.remove(this);
        },
      },
      theme: chartTheme(currentTheme()),
      renderer,
      movablePrimaryPane: true,
      timezone: getDisplayTimezone(),
      branding: false,
      watermark: false,
      timeNavigator: false,
      shortcuts: false,
      doubleClick: 'none',
      priceAxisWidth: 80,
      timeAxisHeight: 20,
      priceFormatter: value => this.instrumentPriceFormatter(value),
      grid: { vertLines: false, horzLines: false, spacing: 90, vertColor: chartTheme(currentTheme()).grid, horzColor: chartTheme(currentTheme()).grid, lineWidth: 1 },
      // A seven-day five-minute overview needs 2,016 native candles. Keep the
      // normal spacing while allowing bounded history to fit compact viewports.
      timeScale: { barSpacing: 7, minBarSpacing: .5, maxBarSpacing: MAX_BAR_SPACING, rightOffset: 5 },
      navigation: {
        panEnabled: true,
        zoomEnabled: true,
        mousePan: 'both',
        defaultVisibleBars: 120,
        defaultBarSpacing: 7,
      },
      zoomAnchor: 'cursor',
      animZoom: false,
      animAutoscale: false,
      ariaLabel: 'BTC perpetual candlestick chart. Drag to pan time and price, wheel to zoom.',
    });
    for(const venue of ['binance','hyperliquid','bybit'] as LabelVenue[]){if(venueLabelIcon(venue))continue;const icon=new Image();this.venueIconLoads.push(icon);icon.onload=()=>{setVenueLabelIcon(venue,icon);if(!this.disposed)this.chart.invalidate(mask=>mask.invalidateGlobal(InvalidationLevel.Full));};icon.src=venueIconPath(venue);}
    setLabelCurrencySource(this.chart.dataLayer,local=>effectiveCurrency(local??this.footprintUnits));
    anchorTimeAxisToPrimary(this.chart);
    // The chart library clears its CanvasLayers while processing a container
    // resize, then defers repaint through the injected RAF. The host scheduler
    // may not run until the next frame, so consume this chart's queued resize
    // work after refreshing the viewport-dependent footprint slice.
    this.resizeSubscription = this.chart.on('resize', () => {
      this.awaitingInitialSize = false;
      if (this.mode === 'footprint' || this.footprintTotalsPanes.size) this.enqueueFootprintRefresh();
      this.queueFootprintTotalsFit();
      this.syncNetPositioningViewport();
      // Until the first paint there is no visible bitmap to restore.
      // Keep that work on the existing RAF so queued data can join it.
      if (!this.deferEmptyPaint || this.stats.draws || this.barCount) this.scheduler.flush(this);
    });
    // The native drawing tier shares this chart's renderer and RAF scheduler.
    if (!drawingToolsRegistered) { registerBuiltinDrawingTools(); drawingToolsRegistered = true; }
    registerIQDrawingLabelRenderers();
    registerFixedRangeProfile();
    this.drawings = new DrawingController(this.chart, { magnet: 'weak', coordinateClipboard:{serialize:drawing=>this.drawingLifecycle.serializeClipboard(drawing),project:drawing=>this.drawingLifecycle.projectClipboard(drawing),offsetTime:(time,bars)=>this.drawingLifecycle.offsetTime(time,bars)}, visibilityFilter: (drawing, interval) => {
      if(this.drawingLifecycle&&!this.drawingLifecycle.resolved(drawing))return false;
      if (!drawing.props?.iqterminalTimeframes) return true;
      try { return interval !== null && timeframeAllowed(drawingTimeframes(drawing.props), this.aggregation); } catch { return false; }
    } });
    this.drawingNotice.className='drawing-domain-notice';this.drawingNotice.setAttribute('role','status');this.drawingNotice.hidden=true;container.append(this.drawingNotice);
    this.drawingLifecycle=new DrawingLifecycle(this.drawings,this.chart,safeDrawingStore(),()=>({key:this.candleDomain.kind==='time'?'utc':this.eventContextKey||'event-pending',aggregation:this.aggregation,candles:this.candleDomain,...(this.candleDomain.eventPosition==='execution'?{projectionKey:JSON.stringify([this.eventContextKey,'execution-axis:1']),logicalAxis:{toLogical:(coordinate:number)=>this.chart.dataLayer.timeToIndexFloat(coordinate),toCoordinate:(index:number)=>this.chart.dataLayer.indexToTimeFloat(index)}}:{})}),message=>{this.drawingNotice.textContent=message;this.drawingNotice.hidden=!message;});
    this.drawingSubscriptions.push(setDrawingTimeProjection(this.chart.dataLayer,(drawing,index)=>this.drawingLifecycle.clock(drawing,index)));
    this.rectangleDragPreview = new RectangleDragPreview(this.chart, this.drawings, container);
    this.syncDrawingAxisLabels();
    this.drawingSubscriptions.push(
      this.chart.on('draw:preview', payload => {
        const previews = (payload as { drawings?: Drawing[] } | null)?.drawings;
        if (!previews) return;
        this.drawingPreviews.clear();
        for (const drawing of previews) this.drawingPreviews.set(drawing.id, drawing);
      }),
      this.chart.on('draw:preview-clear', payload => {
        const ids = (payload as { ids?: string[] } | null)?.ids;
        if (!ids) { this.drawingPreviews.clear(); return; }
        for (const id of ids) this.drawingPreviews.delete(id);
      }),
      this.chart.on('paneAdded', payload => { this.shiftNetPositioningPanes('add', payload.paneIndex); this.syncNetPositioningViewport(); this.drawingPreviews.clear(); this.syncDrawingAxisLabels(); this.queueFootprintTotalsFit(); }),
      this.chart.on('paneRemoved', payload => { this.shiftNetPositioningPanes('remove', payload.paneIndex); this.syncNetPositioningViewport(); this.drawingPreviews.clear(); this.syncDrawingAxisLabels(); this.queueFootprintTotalsFit(); }),
      this.chart.on('paneMoved', payload => { this.shiftNetPositioningPanes('move', payload.from, payload.to); this.syncNetPositioningViewport(); this.drawingPreviews.clear(); this.syncDrawingAxisLabels(); this.queueFootprintTotalsFit(); }),
    );
    this.scopedDrawings = new InstrumentDrawings(this.chart, this.drawings, {
      store: this.drawingLifecycle.store,
      key: instrument => {
        if (!instrument.symbol || !instrument.exchange) return null;
        return `iqterminal:drawings:${encodeURIComponent(panelId)}:${encodeURIComponent(instrument.exchange)}:${encodeURIComponent(instrument.symbol)}`;
      },
      onError: error => console.warn(`[drawings] ${error.operation} failed for ${error.key}; keeping this session's drawings in memory`, error.error),
    });
    this.objects = new ChartObjects(this.chart, {
      drawings: this.drawings,
      drawingName: tool => registeredDrawingTools().find(item => item.id === tool)?.name ?? tool,
    });
    this.series = this.chart.addSeries('candlestick', {
      style: {
        priceLineVisible: true,
        lastValueVisible: true,
        colorByPreviousClose: false,
      },
    });
    if (initialSeries) this.setDrawingContext(initialSeries);
    this.chart.addPrimitive(this.watchZones, { anchor: 'primary-pane' });
    this.chart.addPrimitive(this.axisGrid, this.chart.primaryPaneIndex());
    this.chart.addPrimitive(this.executionHoverRay, { anchor: 'primary-pane' });
    this.chart.addPrimitive(this.positioningRangePreview, { anchor: 'primary-pane' });
    this.chart.addPrimitive(this.candleTimer, { anchor: 'primary-pane' });
    this.setTheme(currentTheme());
    window.addEventListener(THEME_EVENT, () => this.setTheme(currentTheme()), { signal: this.inputAbort.signal });
    window.addEventListener(TYPOGRAPHY_EVENT, () => this.setTheme(currentTheme()), { signal: this.inputAbort.signal });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.visible && this.footprintAnalysisNeedsSync) this.scheduler.invalidate(this);
    }, { signal: this.inputAbort.signal });
    window.addEventListener(TIMEZONE_EVENT, event => {
      const detail = (event as CustomEvent<{ zone?: string }>).detail;
      const zone = detail?.zone ?? getDisplayTimezone();
      this.chart.setTimezone(zone);
      this.axisGrid.setTimezone(zone);
    }, { signal: this.inputAbort.signal });
    // Prevent native divider gestures from expanding the content-sized table.
    // The rest of the plot and other dividers retain their native input path.
    container.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !this.fixedFootprintDivider(event.clientY)) return;
      event.preventDefault(); event.stopImmediatePropagation();
    }, { capture: true, signal: this.inputAbort.signal });
    container.addEventListener('pointermove', event => {
      if (this.fixedFootprintDivider(event.clientY)) container.style.cursor = 'default';
    }, { signal: this.inputAbort.signal });
    // Keep native axis zoom, Ctrl/Meta cursor zoom and Shift/trackpad pan.
    // The plot gesture selects right-anchored time zoom or legacy two-axis zoom.
    container.addEventListener('wheel', event => this.handleWheel(event, container), {
      capture: true, passive: false, signal: this.inputAbort.signal,
    });
  }

  setFixedProfileStep(step: number) { setFixedProfileStep(this.chart.dataLayer, step); }

  private instrumentPriceFormatter: (value:number)=>string = formatPrice;
  setDrawingContext(series: CanonicalSeries) {
    const base=JSON.stringify([instrumentKey(series),instrumentOf(series).native,aggregationKey(seriesAggregation(series))]);
    if(base!==this.baseContextKey)this.drawingLifecycle.transition(()=>this.applyDrawingContext(series,true));
    else this.applyDrawingContext(series,false);
  }
  private applyDrawingContext(series:CanonicalSeries,changed:boolean){
    if(changed)this.clearExecutionVwap();
    const info=instrumentOf(series);let decimals:number|null=null;
    if(info.tickSize){decimals=0;while(decimals<12&&Math.abs(info.tickSize*10**decimals-Math.round(info.tickSize*10**decimals))>1e-8)decimals++;}
    const formatter=new Intl.NumberFormat('en-US',decimals===null?{maximumSignificantDigits:8}:{minimumFractionDigits:decimals,maximumFractionDigits:decimals});
    this.instrumentPriceFormatter=value=>formatter.format(value);
    this.series.priceScale().setOptions({minMove:info.tickSize??0,minPrecision:decimals??6});
    this.aggregation=seriesAggregation(series);this.customAggregation=aggregationKey(this.aggregation)!==aggregationKey(legacyAggregation(series.interval));
    for(const view of this.footprintTotalsPanes.values())if(view.primitive.setAggregation(this.customAggregation?this.aggregation:undefined))this.queueFootprintTotalsFit();
    const kind=this.aggregation.kind==='time'?'time':'event';
    const base=JSON.stringify([instrumentKey(series),info.native,aggregationKey(this.aggregation)]);
    if(base!==this.baseContextKey){this.baseContextKey=base;this.executionDomain='';}
    this.eventContextKey=JSON.stringify([base,this.executionDomain]);
    if(this.candleDomain.kind!==kind||changed){
      this.executionComponentKeys=null;this.chart.dataLayer.setTimeFilter(null);
      this.candleDomain=new CandleDomain(kind);
      this.chart.setTimeFormatter(kind==='event'?(coordinate,tick)=>{
        const time=this.candleDomain.realTime(coordinate);if(time===null)return '';
        return tick?formatZonedTimeSeconds(time/1000,this.chart.timezone()):formatZonedCrosshairLabel(time/1000,this.chart.timezone());
      }:undefined);
      this.axisGrid.setTimeProjection(kind==='event'?coordinate=>{const time=this.candleDomain.realTime(coordinate);return time===null?undefined:time/1000;}:undefined);
    }
    this.refreshAggregationClock();
    this.chart.setDataContext({
      exchange: instrumentKey(series),
      symbol: instrumentOf(series).native,
      interval: aggregationLabel(this.aggregation),
    });
  }

  private wheelMode: 'tradingview' | 'both-axes' = 'tradingview';
  setWheelMode(mode: 'tradingview' | 'both-axes') { this.wheelMode = mode; }

  setGridVisible(visible: boolean) { this.axisGrid.setEnabled(visible); }

  private setTheme(name: ThemeName) {
    const palette = chartTheme(name);
    this.chart.setTheme(palette);
    // Explicit series/grid overrides need the same palette; preserve all data and view state.
    this.chart.setGridOptions({ vertColor: palette.grid, horzColor: palette.grid });
    this.series.applyOptions({ upColor: palette.upColor, downColor: palette.downColor,
      borderUpColor: palette.upColor, borderDownColor: palette.downColor,
      wickUpColor: palette.wickUpColor, wickDownColor: palette.wickDownColor });
    const executed = footprintPalette(name);
    this.footprintOptions = { ...this.footprintOptions, buyColor: executed.buy, buyTextColor: executed.buy,
      sellColor: executed.sell, sellTextColor: executed.sell, pocColor: palette.axisText };
    this.footprint?.setOptions({...this.footprintOptions,showCandle:this.nativeFootprintCandles?false:this.footprintOptions.showCandle});
    this.syncFootprintTotalsPresentation();
    for (const [id, view] of this.netPositioningPanes) {
      view.primitive.setThemeColors(netPositioningSourceColors(name, 'longs'), 'longs');
      view.primitive.setThemeColors(netPositioningSourceColors(name, 'shorts'), 'shorts');
      this.syncNetPositioningLegend(id, view.primitive.diagnostics().venues);
    }
    this.chart.invalidate(mask => mask.invalidateGlobal(InvalidationLevel.Full));
  }

  setHeatmap(options: HeatmapSettings, intervalMs: number) {
    if (!options.enabled) { if (this.heatmap) this.chart.removePrimitive(this.heatmap); this.heatmap = null; return; }
    if (!this.heatmap) { this.heatmap = new OrderBookHeatmap(intervalMs); this.heatmap.setUnits(this.footprintUnits); this.chart.addPrimitive(this.heatmap, { anchor: 'primary-pane' }); }
    this.heatmap.setFootprintOcclusion((timeMs, low, high) => {
      if (this.mode !== 'footprint') return false;
      const bar = this.footprintBars[lowerBoundFootprint(this.footprintBars, timeMs / 1000)];
      return bar?.time === timeMs / 1000 && bar.cells.some(cell => cell.price < high && cell.price + bar.rowSize > low);
    });
    this.heatmap.setInterval(intervalMs); this.heatmap.setOptions(options);
  }
  updateHeatmap(buckets: LiquidityBucket[], snapshot: boolean, retentionStart: number | null) { this.heatmap?.update(buckets, snapshot, retentionStart); }
  heatmapAt(x: number, y: number) { return this.heatmap?.hoverAt(x, y) ?? null; }
  heatmapDiagnostics() { return this.heatmap ? { ...this.heatmap.diagnostics(), mounted: true } : { mounted: false }; }

  addNetPositioningPane(id: string, method: NetPositioningMethod, venues: readonly NetPositioningVenue[], intervalMs: number,
    display: import('./net-positioning-layout').NetPositioningDisplay = 'stacked', labels: NetPositioningLabels = 'auto',
    colors?: Partial<Record<NetPositioningVenue, string>>, showLongs = true, showShorts = true, reverseOrder = false, cumulative = true, aggregation?:Extract<AggregationSpec,{kind:'time'}>) {
    let view = this.netPositioningPanes.get(id);
    if (!view) {
      if (!this.netPositioningViewportSubscriptions.length) {
        const sync = () => this.syncNetPositioningViewport();
        this.netPositioningViewportSubscriptions.push(this.chart.on('pan', sync), this.chart.on('zoom', sync), this.chart.on('resize', sync), this.chart.on('paneResized', sync), this.chart.on('data:update', sync));
      }
      const paneIndex = this.chart.panes().length;
      const primitive = new NetPositioningPane(id,(x,spacing,dpr)=>{
        if(this.mode==='footprint'){const width=footprintColumn(this.footprintOptions,spacing).column;return {left:x-width/2,width};}
        const g=candleGeometry(x,spacing,dpr);return {left:g.bodyX/dpr,width:g.bodyW/dpr};
      },this.chart.dataLayer);
      const series = this.chart.addSeries('histogram', { paneIndex, priceScaleId: 'right', style: { visible: false } });
      series.priceScale().setOptions({ minMove: 0, minPrecision: 6 });
      primitive.setPriceScale(series.priceScale());
      series.priceScale().setPriceFormatter(_value => {
        return '';
      });
      series.setData([]);
      this.chart.addPrimitive(primitive, paneIndex);
      const axisLabels = document.createElement('div');
      axisLabels.className = 'net-positioning-axis';
      axisLabels.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden;z-index:2;font:11px ui-monospace,SFMono-Regular,Menlo,monospace';
      this.netPositioningAxes.set(id, axisLabels);
      let axisKey = '';
      primitive.onAxisLabels = (labels, color) => {
        const current = this.netPositioningPanes.get(id);
        if (!current) return;
        const pane = this.chart.panes()[current.paneIndex], plot = this.chart.plotRect(current.paneIndex);
        if (!pane || !plot) { axisLabels.hidden = true; return; }
        if (axisLabels.parentElement !== pane.element) pane.element.append(axisLabels);
        const width = Math.max(0, pane.element.clientWidth - plot.left - plot.width);
        const key = JSON.stringify([labels,color,plot.left,plot.top,plot.width,plot.height,width]);
        if (axisKey === key) return;
        axisKey = key; axisLabels.hidden = !labels.length;
        Object.assign(axisLabels.style, {left:`${plot.left+plot.width}px`,top:`0px`,width:`${width}px`,height:`${plot.height}px`,color});
        axisLabels.replaceChildren(...labels.map(label => {
          const tick = document.createElement('span'); tick.textContent = label.text;
          tick.style.cssText = `position:absolute;left:5px;right:2px;top:${label.y-9}px;line-height:12px;white-space:nowrap;overflow:hidden`;
          return tick;
        }));
      };
      view = { series, primitive, paneIndex };
      this.netPositioningPanes.set(id, view);
      primitive.setHostSnapshot(this.candlesFromSeries());
    }
    const currency = effectiveCurrency('btc'), currencyChanged = view.primitive.displayCurrency !== currency;
    view.primitive.setCurrency(currency);
    view.primitive.setThemeColors(netPositioningSourceColors(currentTheme(), 'longs'), 'longs');
    view.primitive.setThemeColors(netPositioningSourceColors(currentTheme(), 'shorts'), 'shorts');
    view.primitive.setSettings(method, venues, intervalMs, display, labels, showLongs, showShorts, reverseOrder, cumulative,aggregation);
    view.primitive.setColorOverrides(colors);
    if(cumulative&&!view.cumulativeLayout){
      view.cumulativeLayout=true;
      const panes=this.chart.panes(),height=panes.reduce((sum,p)=>sum+p.base.mediaHeight,0),target=Math.min(260,height*.5);
      const other=panes.reduce((sum,_p,i)=>i===view!.paneIndex?sum:sum+this.chart.paneWeight(i),0);
      if(height>target&&other>0)this.chart.setPaneWeight(view.paneIndex,target*other/(height-target));
    }
    if (currencyChanged) {
      view.series.priceScale().setAutoScale(true);
      this.chart.invalidate(mask => mask.invalidatePane(view!.paneIndex, { level: InvalidationLevel.Full, autoScale: true }));
    }
    this.syncNetPositioningLegend(id, venues);
    this.syncNetPositioningViewport();
    return view.paneIndex;
  }

  private syncNetPositioningViewport() {
    if (!this.netPositioningPanes.size) return;
    const range = this.chart.getVisibleLogicalRange();
    if (range) for (const view of this.netPositioningPanes.values()) view.primitive.setVisibleRange(range.from, range.to);
    this.positionNetPositioningLegends();
  }

  private syncNetPositioningLegend(id: string, venues: readonly NetPositioningVenue[]) {
    const view = this.netPositioningPanes.get(id); if (!view) return;
    let legend = this.netPositioningLegends.get(id);
    const venuesKey = 'binance,hyperliquid,bybit';
    if (!legend || legend.venuesKey !== venuesKey) {
      legend?.abort.abort(); legend?.element.remove();
      const abort = new AbortController(), element = document.createElement('div');
      element.className = 'net-positioning-legend'; element.setAttribute('role', 'group');
      // Venue controls must not start the chart's pointer-captured pan gesture.
      for (const type of ['pointerdown', 'mousedown'] as const) element.addEventListener(type, event => event.stopPropagation(), { signal: abort.signal });
      element.setAttribute('aria-label', 'Net Longs & Shorts sources');
      for (const venue of ['binance', 'hyperliquid', 'bybit'] as const) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'net-positioning-source';
        button.dataset.source = venue;
        const icon = document.createElement('img'); icon.src = venue === 'binance' ? '/venues/binance.ico' : venue === 'bybit' ? '/venues/bybit.svg' : '/venues/hyperliquid.png'; icon.alt = ''; icon.width = 12; icon.height = 12;
        const label = document.createElement('span'); label.textContent = venue === 'binance' ? 'BN[P]' : venue === 'bybit' ? 'BY[P]' : 'HL[P]';
        button.append(icon, label);
        button.title = venue === 'binance' ? 'Binance BTCUSDT USD-M Perpetual' : venue === 'bybit' ? 'Bybit BTCUSDT Perpetual' : 'Hyperliquid BTC Perpetual';
        button.setAttribute('aria-label', `Show ${button.title}`);
        const set = () => view.primitive.highlightSource(button.getAttribute('aria-pressed') === 'true' ? venue : null);
        const clear = () => { if (document.activeElement !== button) view.primitive.highlightSource(null); };
        button.addEventListener('pointerenter', set, { signal: abort.signal }); button.addEventListener('pointerleave', clear, { signal: abort.signal });
        button.addEventListener('focus', set, { signal: abort.signal }); button.addEventListener('blur', () => view.primitive.highlightSource(null), { signal: abort.signal });
        button.addEventListener('click', () => { view.primitive.highlightSource(null); this.onNetPositioningVenueToggle?.(id, venue); }, { signal: abort.signal });
        element.append(button);
      }
      this.container.append(element);
      legend = { element, abort, venuesKey }; this.netPositioningLegends.set(id, legend);
    }
    legend.element.setAttribute('aria-label', 'Net Longs & Shorts sources');
    legend.element.dataset.instanceId = id;
    for (const button of legend.element.querySelectorAll<HTMLButtonElement>('.net-positioning-source')) {
      const venue = button.dataset.source as NetPositioningVenue;
      button.setAttribute('aria-pressed', String(venues.includes(venue)));
      button.style.setProperty('--source-color', view.primitive.sourceColor(venue));
    }
    this.positionNetPositioningLegends();
  }

  setNetPositioningLegendHost(id: string, host: HTMLElement | null) {
    const legend = this.netPositioningLegends.get(id);
    if (!legend) return null;
    const element = legend.element;
    if (host) {
      element.dataset.paneHeader = 'true';
      if (element.parentElement !== host) host.append(element);
      for (const property of ['left', 'top', 'right', 'max-width', 'overflow-x', 'overflow-y', 'scrollbar-width']) {
        element.style.removeProperty(property);
      }
    } else if (element.dataset.paneHeader === 'true') {
      delete element.dataset.paneHeader;
      this.container.append(element);
      this.positionNetPositioningLegends();
    }
    return element;
  }

  private positionNetPositioningLegends() {
    for (const [id, legend] of this.netPositioningLegends) {
      const view = this.netPositioningPanes.get(id); if (!view) continue;
      const plot = this.chart.plotRect(view.paneIndex);
      const paneWidth = this.chart.panes()[view.paneIndex]?.element.clientWidth ?? this.container.clientWidth;
      if (!plot && legend.element.dataset.paneHeader !== 'true') { legend.element.hidden = true; continue; }
      legend.element.hidden = false;
      const compact = (plot?.width ?? Math.max(0, paneWidth - 80)) < 400;
      for (const button of legend.element.querySelectorAll<HTMLButtonElement>('.net-positioning-source')) {
        button.dataset.compact = String(compact);
      }
      if (legend.element.dataset.paneHeader === 'true') continue;
      if (!plot) continue;
      legend.element.style.maxWidth = `${paneHeaderSlots(plot.width,netPositioningOptionsWidth(plot.width)).optionsWidth}px`;
      legend.element.style.overflowX = 'auto'; legend.element.style.overflowY = 'hidden'; legend.element.style.scrollbarWidth = 'none';
      const width = legend.element.getBoundingClientRect().width;
      legend.element.style.left = `${Math.max(plot.left + 4, plot.left + plot.width - width - PANE_HEADER_ACTION_SPACE)}px`;
      legend.element.style.top = `${plot.top + 4}px`;
    }
  }

  private candlesFromSeries() {
    return this.series.getData().map(bar => ({ t: bar.time * 1000, closed: bar.time !== (this.latestBar?.time ?? -Infinity) }));
  }

  private shiftNetPositioningPanes(kind: 'add' | 'remove' | 'move', from: number, to?: number) {
    for (const view of [...this.netPositioningPanes.values(), ...this.footprintTotalsPanes.values()]) {
      if (kind === 'add' && from <= view.paneIndex) view.paneIndex++;
      else if (kind === 'remove' && from < view.paneIndex) view.paneIndex--;
      else if (kind === 'move' && to !== undefined) {
        if (view.paneIndex === from) view.paneIndex = to;
        else if (from < to && view.paneIndex > from && view.paneIndex <= to) view.paneIndex--;
        else if (to < from && view.paneIndex >= to && view.paneIndex < from) view.paneIndex++;
      }
    }
  }

  removeNetPositioningPane(id: string) {
    this.netPositioningAxes.get(id)?.remove(); this.netPositioningAxes.delete(id);
    const view = this.netPositioningPanes.get(id); if (!view) return;
    this.netPositioningPanes.delete(id);
    // Removing the series and primitive leaves their explicitly created pane
    // behind. A later show then allocates a new pane at panes().length. Remove
    // the owner pane itself; paneRemoved synchronously shifts the remaining
    // native pane indices, so the removed owner must already be out of the map.
    if (!this.chart.removePane(view.paneIndex)) {
      this.netPositioningPanes.set(id, view);
      console.error(`[chart] Could not remove Net Positioning pane ${id} at index ${view.paneIndex}`);
      return;
    }
    const legend = this.netPositioningLegends.get(id); legend?.abort.abort(); legend?.element.remove(); this.netPositioningLegends.delete(id);
    if (!this.netPositioningPanes.size) { for (const unsubscribe of this.netPositioningViewportSubscriptions) unsubscribe(); this.netPositioningViewportSubscriptions.length = 0; }
    else this.syncNetPositioningViewport();
  }

  addFootprintTotalsPane(id: string, rows: readonly FootprintStatRow[], units: FootprintUnits, highlightHighest = false,
    deltaFlip: FootprintDeltaFlipPresentation = { enabled: false, target: 'delta-cell', lookback: 50, minimumStrength: .25, showLivePreview: true }, highlightUtcDayExtremes = true, showCandleDuration = true) {
    let view = this.footprintTotalsPanes.get(id);
    const previousDemand = view?.primitive.analysisDemand();
    if (!view) {
      this.ensureFootprintStatsModel();
      this.ensureFootprintRefreshSubscriptions();
      const paneIndex = this.chart.panes().length;
      const primitive = new FootprintTotalsPane(id, () => this.reducedMotion.matches);
      const series = this.chart.addSeries('histogram', { paneIndex, priceScaleId: 'right', style: { visible: false } });
      series.priceScale().setPriceFormatter(() => '');
      series.setData([]);
      this.chart.addPrimitive(primitive, paneIndex);
      this.chart.addPrimitive(primitive.highlightOverlay, paneIndex);
      view = { series, primitive, paneIndex, autoHeight: 0, autoWeight: null };
      this.footprintTotalsPanes.set(id, view);
      // A new pane still needs the current shared stats when the visible
      // footprint slice is unchanged and the refresh can skip recalculation.
      primitive.setAggregation(this.customAggregation?this.aggregation:undefined);
      primitive.setStats(aggregatedFootprintStats(this.footprint?.stats()??[],this.footprintBars,this.footprintUnits));
      primitive.setExecutionDays(this.footprintBars);
      primitive.setCandles(this.series.getData());
      primitive.setAnalysisSummaries(projectFootprintSummaries(this.footprintAnalysisSummaries,this.aggregation.kind==='trend-reversal'));
    }
    view.primitive.setSettings(rows, units, highlightHighest, deltaFlip, highlightUtcDayExtremes, showCandleDuration);
    this.syncFootprintTotalsPresentation();
    const demand = view.primitive.analysisDemand();
    if (!previousDemand || previousDemand.enabled !== demand.enabled || previousDemand.lookback !== demand.lookback) this.enqueueFootprintRefresh();
    return view.paneIndex;
  }

  private syncFootprintTotalsPresentation() {
    const options = this.footprint?.options() ?? this.footprintOptions;
    for (const view of this.footprintTotalsPanes.values()) {
      view.primitive.setPresentation({
        font: Math.max(11, options.font),
        rowHeight: Math.max(18, options.statsRowHeight),
        labelWidth: options.tableLabelWidth,
        buyTextColor: options.buyTextColor ?? options.buyColor,
        sellTextColor: options.sellTextColor ?? options.sellColor,
      });
      this.fitFootprintTotalsPane(view);
    }
  }

  private queueFootprintTotalsFit() {
    if (this.footprintTotalsFitQueued || this.disposed) return;
    this.footprintTotalsFitQueued = true;
    queueMicrotask(() => {
      this.footprintTotalsFitQueued = false;
      if (this.disposed) return;
      for (const view of this.footprintTotalsPanes.values()) this.fitFootprintTotalsPane(view);
    });
  }

  private fitFootprintTotalsPane(view: NonNullable<ReturnType<typeof this.footprintTotalsPanes.get>>) {
    const targetHeight = view.primitive.preferredHeight();
    view.autoHeight = targetHeight;
    if (this.chart.paneCollapsed(view.paneIndex) || this.chart.maximizedPane() !== null) return;

    const panes = this.chart.panes();
    if (view.paneIndex < 0 || view.paneIndex >= panes.length || !panes[view.paneIndex]) return;
    if (Math.abs(panes[view.paneIndex]!.base.mediaHeight - targetHeight) <= 1) return;
    const totalHeight = panes.reduce((sum, pane, index) => sum + (this.chart.paneCollapsed(index) ? 0 : pane.base.mediaHeight), 0);
    // There must be room for both Totals and the rest of the native chart.
    if (!Number.isFinite(totalHeight) || totalHeight <= targetHeight + 1) return;
    const otherWeight = panes.reduce((sum, _pane, index) => index === view.paneIndex || this.chart.paneCollapsed(index) ? sum : sum + this.chart.paneWeight(index), 0);
    if (!(otherWeight > 0)) return;
    let weight = targetHeight * otherWeight / (totalHeight - targetHeight);
    if (!Number.isFinite(weight) || weight <= 0) return;
    // Native weights have a .05 floor. Scale the flexible panes together on
    // tall charts so the floor cannot inflate a small statistics table.
    if (weight < .05) {
      const scale = .05 / weight;
      for (let index = 0; index < panes.length; index++) {
        if (index !== view.paneIndex && !this.chart.paneCollapsed(index)) this.chart.setPaneWeight(index, this.chart.paneWeight(index) * scale);
      }
      weight = .05;
    }
    const currentWeight = this.chart.paneWeight(view.paneIndex);
    view.autoWeight = currentWeight;
    if (Math.abs(currentWeight - weight) > Math.max(.001, weight * .002)) {
      // Reassert content height after native layout or saved-weight changes.
      // No manual pane-height override is retained for this table.
      this.chart.setPaneWeight(view.paneIndex, weight);
    }
    view.autoWeight = this.chart.paneWeight(view.paneIndex);
  }

  /** Native 2.6 divider grab is ±4 CSS px and skips collapsed neighbours. */
  private fixedFootprintDivider(clientY: number) {
    if (!this.footprintTotalsPanes.size || this.chart.maximizedPane() !== null) return false;
    const panes = this.chart.panes();
    const fixed = new Set([...this.footprintTotalsPanes.values()].map(view => view.paneIndex));
    for (let index = 0; index < panes.length - 1; index++) {
      if (Math.abs(clientY - panes[index]!.element.getBoundingClientRect().bottom) > 4) continue;
      let before = index, after = index + 1;
      while (before >= 0 && this.chart.paneCollapsed(before)) before--;
      while (after < panes.length && this.chart.paneCollapsed(after)) after++;
      return before >= 0 && after < panes.length && (fixed.has(before) || fixed.has(after));
    }
    return false;
  }

  removeFootprintTotalsPane(id: string) {
    const view = this.footprintTotalsPanes.get(id); if (!view) return;
    this.footprintTotalsPanes.delete(id);
    // removePane disposes the anchor series and custom primitive together and
    // emits the index shift used by both native pane registries.
    if (!this.chart.removePane(view.paneIndex)) {
      this.footprintTotalsPanes.set(id, view);
      console.error(`[chart] Could not remove Footprint Totals pane ${id} at index ${view.paneIndex}`);
      return;
    }
    if (this.mode !== 'footprint' && !this.footprintTotalsPanes.size) {
      this.visibleCallbacks.delete(this.footprintRefresh);
      for (const unsubscribe of this.viewSubscriptions) unsubscribe();
      this.viewSubscriptions.length = 0;
      this.footprint = null;
      this.footprintBars = [];
      this.footprintSliceKey = '';
    }
  }

  restoreFootprintTotalsPaneWeight(id: string, weight: number) {
    const view = this.footprintTotalsPanes.get(id);
    if (!view || !Number.isFinite(weight) || weight <= 0) return;
    // Legacy templates may contain stretched weights. Rows now own the height.
    this.fitFootprintTotalsPane(view);
    this.queueFootprintTotalsFit();
  }

  footprintTotalsPaneIndex(id: string) { return this.footprintTotalsPanes.get(id)?.paneIndex ?? -1; }
  setFootprintAnalysisSummaries(summaries: readonly FootprintAnalysisSummary[]) {
    this.footprintAnalysisSummaries = (this.executionComponentKeys?summaries.filter(summary=>this.executionComponentKeys!.has(summary.aggregation?.orderKey??NaN)):summaries).slice(-512);
    this.footprintAnalysisNeedsSync = true;
    if (!this.visible || document.hidden) { this.footprintAnalysisNeedsSync = true; return; }
    this.applyFootprintAnalysisSummaries();
  }
  private applyFootprintAnalysisSummaries() {
    if (!this.footprintAnalysisNeedsSync) return;
    for (const view of this.footprintTotalsPanes.values()) view.primitive.setAnalysisSummaries(projectFootprintSummaries(this.footprintAnalysisSummaries,this.aggregation.kind==='trend-reversal'));
    this.footprintAnalysisNeedsSync = false;
  }
  footprintTotalsTooltip(id: string, time: number) { return this.footprintTotalsPanes.get(id)?.primitive.tooltip(time) ?? null; }
  footprintTotalsHover(id: string, time: number, x: number, y: number) {
    const hit = this.footprintTotalsPanes.get(id)?.primitive.hoverSummary(time, x, y);
    const bar = this.footprintBars.find(bar => bar.time === time);
    if (!hit || !bar) return null;
    const other = otherFootprintTotals(this.footprintBars, this.footprint?.stats().map(row => row.time) ?? [], time, hit.units === 'btc' ? 'usdt' : 'btc');
    return { ...hit, time:bar.aggregationOpenMs!==undefined?bar.aggregationOpenMs/1000:hit.time, other, coverage: bar.coverage, gapBefore: bar.gapBefore, cvdAnchorMs:bar.aggregationCvdAnchorMs, cvdUnavailable:!!bar.aggregationId&&(bar.aggregationCumulativeDelta===undefined||bar.aggregationCumulativeQuoteDelta===undefined) };
  }
  footprintPaintDiagnostics(){return this.footprint?{...this.footprint.paint,times:[...this.footprint.paint.times]}:null;}
  footprintTotalsDiagnostics() { return [...this.footprintTotalsPanes.entries()].map(([id, view]) => ({ id, paneIndex: view.paneIndex, autoHeight: view.autoHeight, autoWeight: view.autoWeight, manuallyResized: false, fixedHeight: true, paneHeight: this.chart.panes()[view.paneIndex]?.base.mediaHeight ?? 0, ...view.primitive.diagnostics() })); }

  setNetPositioningSnapshot(id: string, candles: readonly NetPositioningCandle[], feeds: Partial<Record<NetPositioningVenue, NetPositioningFeedStatus>>, units: Partial<Record<NetPositioningVenue, NetPositioningUnitVerification>>, pending: number, error = '') {
    const view = this.netPositioningPanes.get(id); if (!view) return;
    view.primitive.setSnapshot(candles); view.primitive.setMetadata(feeds, units, pending, error);
  }
  patchNetPositioning(id: string, candles: readonly NetPositioningCandle[], feeds: Partial<Record<NetPositioningVenue, NetPositioningFeedStatus>>, units: Partial<Record<NetPositioningVenue, NetPositioningUnitVerification>>, pending: number, error = '') {
    const view = this.netPositioningPanes.get(id); if (!view) return;
    view.primitive.patch(candles); view.primitive.setMetadata(feeds, units, pending, error);
  }
  netPositioningPaneIndex(id: string) { return this.netPositioningPanes.get(id)?.paneIndex ?? -1; }
  netPositioningTooltip(id: string, timeMs: number) { return this.netPositioningPanes.get(id)?.primitive.tooltip(timeMs) ?? null; }
  netPositioningHover(id: string, x: number, y: number) { return this.netPositioningPanes.get(id)?.primitive.hoverSummary(x, y) ?? null; }
  netPositioningRangeSummary(id:string,from:number,to:number,side:'longs'|'shorts'){return this.netPositioningPanes.get(id)?.primitive.rangeSummary(from,to,side)??null;}
  netPositioningMeasureTime(id:string,x:number){
    const view=this.netPositioningPanes.get(id);if(!view)return null;
    const plot=this.chart.plotRect(view.paneIndex);if(!plot)return null;const index=Math.max(0,Math.min(this.chart.dataLayer.baseIndex,Math.round(this.chart.timeScale.xToIndex(x-plot.left))));
    const time=this.chart.dataLayer.indexToTime(index);return time===undefined?null:time*1000;
  }
  netPositioningMeasureFrame(id:string,from:number,to:number,side:'longs'|'shorts'){
    const view=this.netPositioningPanes.get(id),band=view?.primitive.measureBand(side);if(!view||!band)return null;
    const plot=this.chart.plotRect(view.paneIndex);if(!plot)return null;const summary=view.primitive.rangeSummary(from,to,side);if(!summary)return null;
    const x=(time:number)=>this.chart.timeScale.indexToX(this.chart.dataLayer.timeToIndexFloat(time/1000));
    const half=this.chart.timeScale.barSpacing/2,left=Math.max(0,Math.min(plot.width,x(Math.min(from,to))-half)),right=Math.max(0,Math.min(plot.width,x(Math.max(from,to))+half));
    if(!Number.isFinite(left)||!Number.isFinite(right))return null;
    return {summary,left:plot.left+left,top:plot.top+band.top,width:Math.max(0,right-left),height:band.bottom-band.top};
  }
  netPositioningDiagnostics() { return [...this.netPositioningPanes.entries()].map(([id, view]) => ({ id, paneIndex: view.paneIndex, ...view.primitive.diagnostics() })); }

  setOrderWalls(settings: OrderWallsSettings, intervalMs: number) {
    if (!settings.enabled) {
      if (this.orderWalls) this.chart.removePrimitive(this.orderWalls);
      this.orderWalls = null;
      return;
    }
    if (!this.orderWalls) {
      this.orderWalls = new OrderWallsPrimitive(settings, intervalMs, true, 6, () => this.visible && !document.hidden && !this.disposed, true, this.persistentWallRendering);
      this.chart.addPrimitive(this.orderWalls, { anchor: 'primary-pane' });
      this.orderWalls.setSnapshot([...this.orderWallSegments.values()], this.orderWallStatus);
    } else {
      this.orderWalls.setSettings(settings);
      this.orderWalls.setInterval(intervalMs);
    }
  }
  setTpo(settings: TpoIndicatorSettings | null) {
    if (!settings) { if (this.tpoProfile) this.chart.removePrimitive(this.tpoProfile); this.tpoProfile = null; return; }
    if (!this.tpoProfile) { this.tpoProfile = new TpoProfilePrimitive(settings); this.chart.addPrimitive(this.tpoProfile, { anchor: 'primary-pane' }); }
    else this.tpoProfile.setSettings(settings);
  }
  setDailyVwap(settings: DailyVwapSettings | null, intervalSeconds: number,execution=false) {
    const modeChanged=this.dailyVwapExecution!==execution;this.dailyVwapExecution=execution;this.dailyVwapConfig=settings;
    if (!settings) { if (this.dailyVwap) this.chart.removePrimitive(this.dailyVwap); this.dailyVwap = null; return; }
    let recompute = modeChanged||!this.dailyVwap || this.dailyVwapInterval !== intervalSeconds;
    this.dailyVwapInterval = intervalSeconds;
    if (!this.dailyVwap) { this.dailyVwap = new DailyVwapPrimitive(settings, () => {
      const range = this.chart.timeScale.visibleRange();
      return { from: this.chart.dataLayer.indexToTimeFloat(range.from - 1), to: this.chart.dataLayer.indexToTimeFloat(range.to + 1) };
    }); this.chart.addPrimitive(this.dailyVwap, { anchor: 'primary-pane' }); }
    else recompute = this.dailyVwap.configure(settings) || recompute;
    if (recompute){if(execution)this.refreshDailyVwap();else this.dailyVwap.setData(intervalSeconds < 86400 ? this.series.getData() : [], intervalSeconds);}
  }
  setExecutionVwap(batch:SessionVwapBatch){this.executionVwap.apply(batch);this.dailyVwapSourceStatus=batch.status;this.refreshDailyVwap();}
  clearExecutionVwap(){this.executionVwap.clear();this.dailyVwapSourceStatus=undefined;this.refreshDailyVwap();}
  private refreshDailyVwap(){if(this.dailyVwap&&this.dailyVwapExecution&&this.dailyVwapConfig)this.dailyVwap.setExecutionData(this.executionVwap.project(this.candleDomain,this.dailyVwapConfig.source,this.executionDomain));}
  dailyVwapDiagnostics() { return { ...(this.dailyVwap?.diagnostics() ?? { mounted: false,latest:null,scope:undefined }), intervalSeconds: this.dailyVwapInterval,execution:this.dailyVwapExecution?{...this.executionVwap.diagnostics(),status:this.dailyVwapSourceStatus}:undefined }; }
  setTpoSnapshot(sessions: TpoSession[], naked: TpoNakedLevel[], asOf = 0) { this.tpoProfile?.setSnapshot(sessions, naked, asOf); }
  patchTpo(sessions: TpoSession[], naked: TpoNakedLevel[], asOf = 0) { this.tpoProfile?.patch(sessions, naked, asOf); }
  tpoDiagnostics() { return this.tpoProfile?.diagnostics() ?? { mounted: false }; }
  setOrderWallSnapshot(segments: OrderWallSegment[], status?: OrderWallStatus) {
    const archives = segments.filter(isArchiveOrderWall), direct = segments.filter(segment => !isArchiveOrderWall(segment));
    const keepArchive = new Set(archives.slice(-ORDER_WALL_ARCHIVE_MAX_SEGMENTS).map(segment => segment.id));
    const keepDirect = new Set(direct.slice(-ORDER_WALL_MAX_SEGMENTS).map(segment => segment.id));
    this.orderWallEpisodesLimited = status?.episodeHistoryLimited === true
      || archives.length > ORDER_WALL_ARCHIVE_MAX_SEGMENTS || direct.length > ORDER_WALL_MAX_SEGMENTS;
    this.orderWallValuesLimited = status?.valueHistoryLimited === true || segments.some(segment => segment.valueRunsTruncated);
    this.orderWallSegments.clear();
    for (const segment of segments) if (isArchiveOrderWall(segment) ? keepArchive.has(segment.id) : keepDirect.has(segment.id)) {
      this.orderWallSegments.set(segment.id, segment);
    }
    this.orderWallArchiveSegmentCount = [...this.orderWallSegments.values()].filter(isArchiveOrderWall).length;
    this.orderWallDirectSegmentCount = this.orderWallSegments.size - this.orderWallArchiveSegmentCount;
    this.rebuildOrderWallValueQueue();
    this.orderWallStatus = this.effectiveOrderWallStatus(status ?? { state: 'loading' });
    this.orderWalls?.setSnapshot([...this.orderWallSegments.values()], this.orderWallStatus);
    return this.orderWallStatus;
  }
  patchOrderWalls(patches: OrderWallPatch[], status: OrderWallStatus) {
    this.orderWallValuesLimited ||= status.valueHistoryLimited === true;
    this.orderWallEpisodesLimited ||= status.episodeHistoryLimited === true;
    const applied: OrderWallPatch[] = [];
    for (const patch of patches) {
      if (!patch.segment) { this.dropOrderWallSegment(patch.id); applied.push(patch); }
      else {
        const previous = this.orderWallSegments.get(patch.id);
        const incoming = patch.segment.valueRuns ?? [];
        const fullRuns = patch.replaceValueRuns === true || incoming.length > 0 && (!previous || incoming.length > previous.valueRuns.length);
        const archived = isArchiveOrderWall(patch.segment);
        const maxRuns = archived ? ORDER_WALL_ARCHIVE_MAX_VALUE_RUNS_PER_SEGMENT : ORDER_WALL_MAX_VALUE_RUNS_PER_SEGMENT;
        if (patch.segment.valueRunsTruncated) this.orderWallValuesLimited = true;
        const segment = { ...patch.segment, valueRuns: fullRuns ? incoming.slice(-maxRuns) : previous?.valueRuns ?? [] };
        if (fullRuns && incoming.length > segment.valueRuns.length) { segment.valueRunsTruncated = true; this.orderWallValuesLimited = true; }
        if (previous && fullRuns) this.adjustOrderWallValueCount(isArchiveOrderWall(previous), -previous.valueRuns.length);
        if (!previous) {
          if (archived) this.orderWallArchiveSegmentCount++;
          else this.orderWallDirectSegmentCount++;
        }
        if (fullRuns) {
          for (const point of segment.valueRuns) this.enqueueOrderWallValue(segment.id, point, archived);
        } else for (const point of patch.valuePoints ?? []) this.appendOrderWallValue(segment, point);
        this.orderWallSegments.set(patch.id, segment);
        applied.push({ ...patch, segment });
      }
    }
    this.trimOrderWallSegments();
    this.trimOrderWallValues();
    this.orderWallStatus = this.effectiveOrderWallStatus(status);
    this.orderWalls?.patch(applied, this.orderWallStatus);
    return this.orderWallStatus;
  }
  private effectiveOrderWallStatus(status:OrderWallStatus):OrderWallStatus {
    return this.orderWallValuesLimited || this.orderWallEpisodesLimited ? {
      ...status,
      ...(this.orderWallValuesLimited ? { valueHistoryLimited: true } : {}),
      ...(this.orderWallEpisodesLimited ? { episodeHistoryLimited: true } : {}),
      ...(status.coverage ? { coverage: { ...status.coverage, complete: false, partial: true } } : {}),
    } : status;
  }
  setOrderWallStatus(status?: OrderWallStatus) { this.orderWallStatus = this.effectiveOrderWallStatus(status ?? { state: 'loading' }); this.orderWalls?.setStatus(this.orderWallStatus); }
  orderWallAt(x: number, y: number): OrderWallHit | null { return this.orderWalls?.orderWallAt(x, y) ?? null; }
  orderWallsDiagnostics() { return { ...(this.orderWalls?.diagnostics() ?? {}), mounted: Boolean(this.orderWalls),
    retainedSegments: this.orderWallSegments.size, archiveSegments: this.orderWallArchiveSegmentCount,
    directSegments: this.orderWallDirectSegmentCount, valueRuns: this.orderWallValueCount,
    archiveValueRuns: this.orderWallArchiveValueCount, directValueRuns: this.orderWallDirectValueCount,
    valueHistoryLimited: this.orderWallStatus.valueHistoryLimited === true,
    episodeHistoryLimited: this.orderWallStatus.episodeHistoryLimited === true }; }

  private dropOrderWallSegment(id: string) {
    const segment=this.orderWallSegments.get(id);
    if(segment){
      const archived=isArchiveOrderWall(segment);
      if(archived)this.orderWallArchiveSegmentCount=Math.max(0,this.orderWallArchiveSegmentCount-1);
      else this.orderWallDirectSegmentCount=Math.max(0,this.orderWallDirectSegmentCount-1);
      this.adjustOrderWallValueCount(archived,-segment.valueRuns.length);
    }
    this.orderWallSegments.delete(id);
  }

  private rebuildOrderWallValueQueue() {
    const direct: Array<{id:string;point:OrderWallSegment['valueRuns'][number]}> = [];
    const archive: Array<{id:string;point:OrderWallSegment['valueRuns'][number]}> = [];
    for (const segment of this.orderWallSegments.values()) {
      const archived=isArchiveOrderWall(segment),maxRuns=archived?ORDER_WALL_ARCHIVE_MAX_VALUE_RUNS_PER_SEGMENT:ORDER_WALL_MAX_VALUE_RUNS_PER_SEGMENT;
      if(segment.valueRuns.length>maxRuns){segment.valueRuns.splice(0,segment.valueRuns.length-maxRuns);segment.valueRunsTruncated=true;this.orderWallValuesLimited=true;}
      const entries=archived?archive:direct;
      for(const point of segment.valueRuns)entries.push({id:segment.id,point});
    }
    direct.sort((a,b)=>a.point.at-b.point.at);archive.sort((a,b)=>a.point.at-b.point.at);
    this.orderWallValueQueue=direct;this.orderWallValueQueueStart=0;this.orderWallDirectValueCount=direct.length;
    this.orderWallArchiveValueQueue=archive;this.orderWallArchiveValueQueueStart=0;this.orderWallArchiveValueCount=archive.length;
    this.orderWallValueCount=direct.length+archive.length;
    this.trimOrderWallValues();
  }
  private appendOrderWallValue(segment: OrderWallSegment, point: OrderWallSegment['valueRuns'][number]) {
    const runs = segment.valueRuns, last = runs.at(-1);
    const archived=isArchiveOrderWall(segment);
    if (last?.at === point.at) {
      if (last.usd === point.usd && last.percentile === point.percentile && last.rank === point.rank && last.quantity === point.quantity) return;
      runs[runs.length - 1] = point;
      this.enqueueOrderWallValue(segment.id,point,archived,false);
    } else if (!last || last.at < point.at) {
      runs.push(point); this.enqueueOrderWallValue(segment.id,point,archived,true);
    }
    const maxRuns=archived?ORDER_WALL_ARCHIVE_MAX_VALUE_RUNS_PER_SEGMENT:ORDER_WALL_MAX_VALUE_RUNS_PER_SEGMENT;
    while (runs.length > maxRuns) { runs.shift(); segment.valueRunsTruncated = true; this.orderWallValuesLimited = true; this.adjustOrderWallValueCount(archived,-1); }
  }
  private trimOrderWallValues() {
    this.trimOrderWallValueQueue(false);
    this.trimOrderWallValueQueue(true);
  }
  private trimOrderWallValueQueue(archived:boolean){
    const queue=archived?this.orderWallArchiveValueQueue:this.orderWallValueQueue;
    let start=archived?this.orderWallArchiveValueQueueStart:this.orderWallValueQueueStart;
    const limit=archived?ORDER_WALL_ARCHIVE_MAX_VALUE_RUNS:ORDER_WALL_MAX_VALUE_RUNS;
    const count=()=>archived?this.orderWallArchiveValueCount:this.orderWallDirectValueCount;
    while(count()>limit&&start<queue.length){
      const oldest=queue[start++];if(!oldest)break;const segment=this.orderWallSegments.get(oldest.id);
      if(segment?.valueRuns[0]===oldest.point&&isArchiveOrderWall(segment)===archived){
        segment.valueRuns.shift();segment.valueRunsTruncated=true;this.orderWallValuesLimited=true;this.adjustOrderWallValueCount(archived,-1);
      }
    }
    if(start>4_096&&start*2>queue.length){
      const compact=queue.slice(start);if(archived){this.orderWallArchiveValueQueue=compact;this.orderWallArchiveValueQueueStart=0;}
      else{this.orderWallValueQueue=compact;this.orderWallValueQueueStart=0;}
    }else if(archived)this.orderWallArchiveValueQueueStart=start;else this.orderWallValueQueueStart=start;
    if(queue.length>Math.max(4096,count()*2+512)){
      const compact:Array<{id:string;point:OrderWallSegment['valueRuns'][number]}>=[];
      for(const segment of this.orderWallSegments.values())if(isArchiveOrderWall(segment)===archived)
        for(const point of segment.valueRuns)compact.push({id:segment.id,point});
      compact.sort((a,b)=>a.point.at-b.point.at);
      if(archived){this.orderWallArchiveValueQueue=compact;this.orderWallArchiveValueQueueStart=0;}
      else{this.orderWallValueQueue=compact;this.orderWallValueQueueStart=0;}
    }
    this.orderWallValueCount=this.orderWallArchiveValueCount+this.orderWallDirectValueCount;
  }
  private enqueueOrderWallValue(id:string,point:OrderWallSegment['valueRuns'][number],archived:boolean,count=true){
    if(archived)this.orderWallArchiveValueQueue.push({id,point});else this.orderWallValueQueue.push({id,point});
    if(count)this.adjustOrderWallValueCount(archived,1);
  }
  private adjustOrderWallValueCount(archived:boolean,delta:number){
    if(archived)this.orderWallArchiveValueCount=Math.max(0,this.orderWallArchiveValueCount+delta);
    else this.orderWallDirectValueCount=Math.max(0,this.orderWallDirectValueCount+delta);
    this.orderWallValueCount=this.orderWallArchiveValueCount+this.orderWallDirectValueCount;
  }
  private trimOrderWallSegments(){
    while(this.orderWallDirectSegmentCount>ORDER_WALL_MAX_SEGMENTS){
      const id=this.oldestSegmentId(false);if(!id)break;this.dropOrderWallSegment(id);this.orderWallEpisodesLimited=true;
    }
    while(this.orderWallArchiveSegmentCount>ORDER_WALL_ARCHIVE_MAX_SEGMENTS){
      const id=this.oldestSegmentId(true);if(!id)break;this.dropOrderWallSegment(id);this.orderWallEpisodesLimited=true;
    }
  }
  private oldestSegmentId(archived:boolean){
    let fallback:string|undefined;
    for(const [id,segment] of this.orderWallSegments){if(isArchiveOrderWall(segment)!==archived)continue;
      fallback??=id;if(segment.end!==null)return id;}
    return fallback;
  }

  private handleWheel(event: WheelEvent, container: HTMLElement) {
    if (this.disposed || !this.visible || !Number.isFinite(event.deltaY) || (event.target instanceof Element && event.target.closest('.active-indicators'))) return;
    const bounds = container.getBoundingClientRect();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1;
    const dy = event.deltaY * unit;
    const dx = event.deltaX * (event.deltaMode === 2 ? bounds.width : event.deltaMode === 1 ? 16 : 1);
    if (!dy || (!event.ctrlKey && !event.metaKey && (event.shiftKey || Math.abs(dx) > Math.abs(dy)))) return;
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    for (let index = 0; index < this.chart.panes().length; index++) {
      const plot = this.chart.plotRect(index);
      if (!plot || x < plot.left || x >= plot.left + plot.width || y < plot.top || y >= plot.top + plot.height) continue;
      // Same normalized, bounded wheel sensitivity as the installed library.
      if (this.wheelMode === 'tradingview') {
        if (event.ctrlKey || event.metaKey) return; // Native cursor-focused time zoom.
        this.chart.timeScale.zoomAtX(this.chart.timeScale.width, Math.exp(Math.max(-2, Math.min(2, -dy * Math.log(1.1) / 100))));
        event.preventDefault();
        event.stopImmediatePropagation(); // Prevent the native cursor zoom running a second time.
        this.chart.invalidate(mask => mask.invalidateGlobal(InvalidationLevel.Full));
        return;
      }
      const factor = Math.exp(Math.max(-2, Math.min(2, dy * Math.log(1.1) / 100)));
      this.chart.panes()[index]!.priceScale.scaleAtY(y - plot.top, factor);
      event.preventDefault();
      this.chart.invalidate(mask => mask.invalidateGlobal(InvalidationLevel.Full));
      break;
    }
  }

  setSnapshot(candles: Candle[], preserveView = true) {return traceSync('main-model',()=>{
    if (!this.disposed && import.meta.env.VITE_INCREMENTAL_CHARTS === '1') invalidateProfiles(this.chart.dataLayer);
    if (this.disposed) return;
    if(this.executionComponentKeys)candles=candles.filter(c=>this.executionComponentKeys!.has(c.aggregationOrderKey??NaN));
    const view = this.pendingView ?? (preserveView ? this.captureView() : null);
    this.pendingView = null;
    const retained = candles.length > MAX_BARS ? candles.slice(-MAX_BARS) : candles;
    this.candleDomain.setSnapshot(retained);if(historyTrace.enabled){this.traceGeneration++;this.lastHistoryTrace=currentTraceContext();}
    const bars = retained.map(candle=>toBar(candle,this.candleDomain.coordinate(candle)));
    if (bars.length) {
      this.series.setData(bars, {
        confirmation: candles.at(-1)?.closed ? 'confirmed' : 'forming',
      });
    } else this.series.setData([]);
    this.candleTimes = bars.map(bar => bar.time);
    for (const view of this.footprintTotalsPanes.values()) view.primitive.setCandles(bars);
    if(this.dailyVwapExecution)this.refreshDailyVwap();else this.dailyVwap?.setData(this.dailyVwapInterval < 86400 ? bars : [], this.dailyVwapInterval);
    for (const view of this.netPositioningPanes.values()) view.primitive.setHostSnapshot(candles.slice(-MAX_BARS));
    if (this.mode === 'candle' || this.nativeFootprintCandles) {
      this.times = this.candleTimes;
      this.latestBar = bars.at(-1) ?? null;
      this.latestTime = this.latestBar?.time ?? -Infinity;
    }
    if (this.mode === 'footprint' && this.nativeFootprintCandles) this.syncNativeFootprintIndex();
    // Event offsets require the rebuilt native logical axis as well as candle IDs.
    this.drawingLifecycle.refresh(true);
    this.refreshAggregationClock();
    this.restoreView(view);

 });}

  /** Session executions never replace authoritative native candle OHLC or time slots. */
  setFootprintNativeCandles(enabled: boolean) {
    if (!this.disposed && import.meta.env.VITE_INCREMENTAL_CHARTS === '1') invalidateProfiles(this.chart.dataLayer);
    if (this.nativeFootprintCandles === enabled) return;
    this.nativeFootprintCandles = enabled;
    this.syncNativeCandleVisibility();
    if (enabled && this.mode === 'footprint') this.syncNativeFootprintIndex();
  }

  private syncNativeFootprintIndex() {
    if (!this.disposed && import.meta.env.VITE_INCREMENTAL_CHARTS === '1') invalidateProfiles(this.chart.dataLayer);
    const bars = this.series.getData();
    this.footprintIndexSeries?.setData(bars, { confirmation: 'forming' });
    this.footprintTimes = this.candleTimes.slice(); this.times = this.footprintTimes;
    this.latestBar = bars.at(-1) ?? null; this.latestTime = this.latestBar?.time ?? -Infinity;
    this.footprintSliceKey = ''; this.enqueueFootprintRefresh();
  }

  private syncNativeCandleVisibility() {
    const visible=this.mode==='candle'?this.basePriceVisible:this.nativeFootprintCandles&&this.footprintOptions.showCandle!==false;
    this.series.applyOptions({visible,priceLineVisible:visible,lastValueVisible:visible});
    this.footprint?.setOptions({showCandle:this.nativeFootprintCandles?false:this.footprintOptions.showCandle});
  }

  private basePriceVisible = true;
  setBasePriceVisible(visible: boolean) { this.basePriceVisible = visible; if (this.mode === 'candle') this.series.applyOptions({ visible, priceLineVisible: visible, lastValueVisible: visible }); }

  setDisplayMode(mode: 'candle' | 'footprint', preserveView = false) {
    if (!this.disposed && import.meta.env.VITE_INCREMENTAL_CHARTS === '1') invalidateProfiles(this.chart.dataLayer);
    if (this.disposed || this.mode === mode) return;
    this.pendingView = preserveView ? this.captureView() : null;
    this.mode = mode;
    for(const view of this.netPositioningPanes.values())view.primitive.refreshColumnGeometry();
    this.syncNativeCandleVisibility();
    if (mode === 'footprint') {
      this.ensureFootprintSurface();
      this.footprintTimes = this.footprintBars.map(bar => bar.time);
      this.footprintIndexSeries?.setData(this.footprintBars.map(toExecutionBar), { confirmation: 'forming' });
      this.times = this.footprintTimes;
      const latest = this.footprintBars.at(-1);
      this.latestBar = latest ? toExecutionBar(latest) : null;
      this.latestTime = this.latestBar?.time ?? -Infinity;
      if (this.nativeFootprintCandles) this.syncNativeFootprintIndex();
    } else {
      this.removeFootprintSurface();
      if (!this.footprintTotalsPanes.size) this.footprintBars = [];
      this.footprintSliceKey = '';
      this.footprintTimes = [];
      this.times = this.candleTimes;
      this.latestBar = this.series.getData().at(-1) ?? null;
      this.latestTime = this.latestBar?.time ?? -Infinity;
    }
    this.syncNativeCandleVisibility();
    this.restoreView(this.pendingView);
    this.pendingView = null;
  }

  setFootprintBars(bars: FootprintBar[], preserveView = true) {
    if (!this.disposed && import.meta.env.VITE_INCREMENTAL_CHARTS === '1') invalidateProfiles(this.chart.dataLayer);
    const indexSeries = this.footprintIndexSeries;
    if (this.disposed || !this.footprint || (this.mode !== 'footprint' && !this.footprintTotalsPanes.size)) return;
    if (!bars.length && !this.executionComponentKeys && this.pendingView && this.mode === 'footprint' && !this.footprintTotalsPanes.size) return;
    const introduced=this.candleDomain.kind==='event'&&bars.some(b=>(!this.executionComponentKeys||this.executionComponentKeys.has(b.aggregationOrderKey??NaN))&&(!this.candleDomain.forIdentity(footprintIdentity(b))||this.chart.dataLayer.timeToIndex(footprintAxisPosition(b))===undefined));
    bars=this.projectExecutionFootprints(bars);
    if (this.mode !== 'footprint' || !indexSeries || this.nativeFootprintCandles) {
      this.footprintBars = bars.slice(-MAX_BARS).sort((a, b) => a.time - b.time);
      this.footprintSliceKey = '';
      this.drawingLifecycle.refresh(introduced);
      this.enqueueFootprintRefresh();
      return;
    }
    const view = this.pendingView ?? (preserveView ? this.captureView() : null);
    this.pendingView = null;
    this.footprintActivity.clear();
    this.footprintBars = bars.slice(-MAX_BARS).sort((a, b) => a.time - b.time);
    const data = this.footprintBars.map(toExecutionBar);
    indexSeries.setData(data, { confirmation: 'forming' });
    this.footprintTimes = data.map(bar => bar.time);
    this.times = this.footprintTimes;
    this.latestBar = data.at(-1) ?? null;
    this.latestTime = this.latestBar?.time ?? -Infinity;
    this.footprintSliceKey = '';
    this.drawingLifecycle.refresh(introduced);
    this.restoreView(view);
    this.enqueueFootprintRefresh();
  }

  applyFootprintPatch(patches: FootprintBar[], retentionStart?: number | null,retentionOrdinal?:number,retentionOrderKey?:number,removedIds:readonly (number|string)[]=[]) {
    if (!this.disposed && import.meta.env.VITE_INCREMENTAL_CHARTS === '1') invalidateProfiles(this.chart.dataLayer);
    const indexSeries = this.footprintIndexSeries;
    if (this.disposed || !patches.length&&!removedIds.length || (this.mode !== 'footprint' && !this.footprintTotalsPanes.size)) return;
    const introduced=this.candleDomain.kind==='event'&&patches.some(b=>(!this.executionComponentKeys||this.executionComponentKeys.has(b.aggregationOrderKey??NaN))&&(!this.candleDomain.forIdentity(footprintIdentity(b))||this.chart.dataLayer.timeToIndex(footprintAxisPosition(b))===undefined));
    patches=this.projectExecutionFootprints(patches);
    if(this.candleDomain.kind==='event')retentionStart=retentionStart===null?null:this.candleDomain.eventPosition==='execution'?retentionOrderKey:retentionOrdinal===undefined?undefined:retentionOrdinal+1;
    const useSeries = this.mode === 'footprint' && indexSeries !== null && !this.nativeFootprintCandles;
    const view=useSeries?this.captureView():null;let remapped=false;
    let trimmed = false;
    if(removedIds.length){const removed=new Set(removedIds),next=this.footprintBars.filter(b=>!removed.has(footprintIdentity(b)));trimmed=next.length!==this.footprintBars.length;this.footprintBars=next;if(useSeries&&trimmed){this.footprintTimes=next.map(b=>b.time);this.times=this.footprintTimes;indexSeries!.setData(next.map(toExecutionBar),{confirmation:'forming'});}}
    if (retentionStart !== undefined) {
      const cutoff = retentionStart ?? Infinity;
      while (this.footprintBars.length && this.footprintBars[0]!.time < cutoff) {
        this.footprintBars.shift();
        if (useSeries) this.footprintTimes.shift();
        trimmed = true;
      }
      if (trimmed) {
        if (useSeries) {
          this.times = this.footprintTimes;
          indexSeries!.setData(this.footprintBars.map(toExecutionBar), { confirmation: 'forming' });
        }
      }
    }
    for (const footprint of patches) {
      if (useSeries && indexSeries) {
        const index = lowerBound(this.footprintTimes, footprint.time);
        const known = this.footprintTimes[index] === footprint.time;
        // A distant current bootstrap can arrive after closed history. Adding
        // its point changes extrapolated whitespace into a compressed gap.
        // Preserve absolute bounds; contiguous rollover keeps normal live-follow.
        if(!known&&(footprint.time<this.latestTime||footprint.time>this.latestTime+this.candleTimerInterval))remapped=true;
        const bar = toExecutionBar(footprint);
        const source = footprint.time < this.latestTime ? 'history' : 'live';
        indexSeries.update(bar, { source, confirmation: footprint.time < this.latestTime ? 'confirmed' : 'forming' });
        if (!known) this.footprintTimes.splice(index, 0, footprint.time);
        if (footprint.time >= this.latestTime) { this.latestTime = footprint.time; this.latestBar = bar; }
      }
      const barIndex = lowerBoundFootprint(this.footprintBars, footprint.time);
      if (this.visible && !document.hidden) this.footprintActivity.observe(this.footprintBars[barIndex]?.time === footprint.time ? this.footprintBars[barIndex] : undefined, footprint);
      if (this.footprintBars[barIndex]?.time === footprint.time) this.footprintBars[barIndex] = footprint;
      else this.footprintBars.splice(barIndex, 0, footprint);
    }
    if (this.footprintBars.length > MAX_BARS) {
      this.footprintBars = this.footprintBars.slice(-MAX_BARS);
      if (useSeries && indexSeries) {
        this.footprintTimes = this.footprintBars.map(bar => bar.time);
        this.times = this.footprintTimes;
        indexSeries.setData(this.footprintBars.map(toExecutionBar), { confirmation: 'forming' });
        this.latestBar = this.footprintBars.length ? toExecutionBar(this.footprintBars.at(-1)!) : null;
        this.latestTime = this.latestBar?.time ?? -Infinity;
      }
    }
    if(useSeries&&trimmed){this.latestBar=this.footprintBars.length?toExecutionBar(this.footprintBars.at(-1)!):null;this.latestTime=this.latestBar?.time??-Infinity;}
    this.drawingLifecycle.refresh(introduced||trimmed||remapped);
    if(remapped||trimmed)this.restoreView(view);
    this.enqueueFootprintRefresh();
  }

  applyPatch(candles: Candle[], preserveTimeView=false) {return traceSync('main-model',()=>{
    if (this.disposed || !candles.length) return;
    if(this.executionComponentKeys)candles=candles.filter(c=>this.executionComponentKeys!.has(c.aggregationOrderKey??NaN));if(!candles.length)return;
    const forcedView=this.pendingView!==null,footprintView=this.pendingView??(this.mode==='footprint'||preserveTimeView?this.captureView():null);this.pendingView=null;
    this.candleDomain.patch(candles);if(historyTrace.enabled){this.traceGeneration++;this.lastHistoryTrace=currentTraceContext();}
    let axisChanged=false,introduced=false,trim = false;
    let lastPatch: Bar | undefined,repair: {bar:Bar;index:number}|undefined;
    for (const candle of candles) {
      const bar = {...toBar(candle),time:this.candleDomain.coordinate(candle)};
      if(this.chart.dataLayer.timeToIndex(bar.time)===undefined)axisChanged=true;
      const at = lowerBound(this.candleTimes, bar.time);
      const isKnown = this.candleTimes[at] === bar.time;
      if (candles.length === 1 && at === this.candleTimes.length - Number(isKnown)) lastPatch = bar;
      else if(candles.length===1&&isKnown)repair={bar,index:at};
      const source = bar.time < (this.candleTimes.at(-1) ?? -Infinity) ? 'history' : 'live';
      if (import.meta.env.VITE_INCREMENTAL_CHARTS === '1') invalidateProfiles(this.chart.dataLayer, isKnown ? bar.time : undefined);
      this.series.update(bar, {
        source,
        confirmation: candle.closed ? 'confirmed' : 'forming',
      });
      if (this.mode === 'footprint' && this.nativeFootprintCandles) this.footprintIndexSeries?.update(bar, { source, confirmation: candle.closed ? 'confirmed' : 'forming' });
      if (!isKnown) {
        introduced=true;this.candleTimes.splice(at, 0, bar.time);
        trim ||= this.candleTimes.length > MAX_BARS;
      }
      if ((this.mode === 'candle' || this.nativeFootprintCandles) && bar.time >= this.latestTime) { this.latestTime = bar.time; this.latestBar = bar; }
    }
    for (const view of this.netPositioningPanes.values()) view.primitive.patchHostCandles(candles);
    if (trim) {
      const bounded = this.series.getData().slice(-MAX_BARS);
      this.series.setData(bounded);
      this.candleTimes = bounded.map(bar => bar.time);
      if (this.mode === 'candle' || this.nativeFootprintCandles) {
        this.times = this.candleTimes;
        this.latestBar = bounded.at(-1) ?? null;
        this.latestTime = this.latestBar?.time ?? -Infinity;
      }
    }
    for (const view of this.footprintTotalsPanes.values()) view.primitive.patchCandles(candles.map(candle=>({...toBar(candle),time:this.candleDomain.coordinate(candle)})), this.candleTimes[0] ?? Infinity);
    if (this.mode === 'footprint' && this.nativeFootprintCandles) {
      if (trim) this.syncNativeFootprintIndex();
      else { this.footprintTimes = this.candleTimes.slice(); this.times = this.footprintTimes; this.footprintSliceKey = ''; this.enqueueFootprintRefresh(); }
    }
    this.drawingLifecycle.refresh(introduced||trim);
    this.refreshAggregationClock();
    if(footprintView&&(forcedView||axisChanged||trim))this.restoreView(footprintView);
    if (this.dailyVwapExecution) this.refreshDailyVwap();
    else if (this.dailyVwap) {
      const intraday = this.dailyVwapInterval < 86400;
      const patched = import.meta.env.VITE_INCREMENTAL_CHARTS === '1' && intraday && !trim &&
        (lastPatch?this.dailyVwap.patchLast(lastPatch, this.candleTimes.length, this.dailyVwapInterval):
          repair&&this.dailyVwap.repair(repair.bar,repair.index,this.candleTimes.length,this.dailyVwapInterval));
      if (!patched) this.dailyVwap.setData(intraday ? this.series.getData() : [], this.dailyVwapInterval);
    }

 });}

  resetView() {
    if (this.mode === 'footprint'||this.candleDomain.kind==='event') {
      const spacing = this.chart.timeScale.barSpacing;
      this.chart.resetScale();
      // Returning to live is navigation; retain the user's footprint zoom.
      this.chart.timeScale.setBarSpacing(Number.isFinite(spacing) && spacing > 0 ? spacing : 112);
      this.applyPresentRightGutter();
    }
    else { this.chart.resetScale(); this.applyPresentRightGutter(); }
  }

  private applyPresentRightGutter() {
    const spacing=this.chart.timeScale.barSpacing,width=this.chart.timeScale.width;
    // A fixed gutter can push the latest bar left of a narrow dock's plot.
    // Keep readable space on normal charts while leaving the live edge visible.
    if(Number.isFinite(spacing)&&spacing>0&&Number.isFinite(width))this.chart.timeScale.setRightOffset(Math.min(PRESENT_RIGHT_GUTTER_PX,Math.max(0,width)/3)/spacing);
  }

  /** Start a newly opened Footprint view at the live edge with readable columns. */
  focusFootprintLatest() {
    if (this.mode !== 'footprint' || !this.footprintIndexSeries || !this.footprintTimes.length) return;
    this.chart.resetScale();
    this.chart.timeScale.setBarSpacing(112);
    this.applyPresentRightGutter();
  }

  setRange(range: { from: number; to: number }) { this.chart.setVisibleLogicalRange(range); this.enqueueFootprintRefresh(); }
  visibleRange() { return this.chart.getVisibleLogicalRange(); }
  restoreHistoryTimeRange(range:{from:number;to:number}) {
    if(!this.chart.dataLayer.length)return false;
    if(this.candleDomain.kind==='event'){
      const from=this.candleDomain.atTime(range.from,'first'),to=this.candleDomain.atTime(range.to-1,'last');if(from===null||to===null)return false;
      const a=this.chart.dataLayer.timeToIndexFloat(from),b=this.chart.dataLayer.timeToIndexFloat(to);this.chart.setVisibleLogicalRange({from:a-.5,to:b+.5});return true;
    }
    if(this.chart.dataLayer.length<2)return false;
    const from=this.logicalIndexAt(range.from/1000),to=this.logicalIndexAt(range.to/1000);
    if(!Number.isFinite(from)||!Number.isFinite(to))return false;
    this.chart.setVisibleLogicalRange({from,to});
    const actual=this.visibleTimeRange(),tolerance=Math.max(1,(range.to-range.from)*1e-6)/1000;
    return Boolean(actual&&Math.abs(actual.from-range.from/1000)<=tolerance&&Math.abs(actual.to-range.to/1000)<=tolerance);
  }
  // At maximum zoom a coarser interval can only fit the saved window
  // with extra history on the left. Keep the requested right edge anchored.
  isFootprintZoomLimited(range:{from:number;to:number}) {
    if(this.mode!=='footprint'||this.candleDomain.kind!=='time'||this.chart.dataLayer.length<2
      ||!Number.isFinite(range.from)||!Number.isFinite(range.to)||range.from>=range.to)return false;
    const scale=this.chart.timeScale;
    if(Math.abs(scale.barSpacing-MAX_BAR_SPACING)>1e-8||!(scale.width>0))return false;
    const actual=this.visibleTimeRange(),tolerance=Math.max(1,(range.to-range.from)*1e-6)/1000;
    return Boolean(actual&&actual.from<range.from/1000-tolerance&&Math.abs(actual.to-range.to/1000)<=tolerance);
  }
  refreshFootprintViewport() {
    // The same geometry may already have emitted demand while restore was pending.
    this.lastFootprintViewportDemandKey='';
    this.enqueueFootprintRefresh();
  }
  visibleTimeRange() {
    const range = this.chart.getVisibleLogicalRange();
    if (!range || !this.chart.dataLayer.length) return null;
    const layer=this.chart.dataLayer;
    if(this.candleDomain.kind==='event'){
      const observed=this.candleDomain.observedRange(layer.indexToTimeFloat(range.from),layer.indexToTimeFloat(range.to));return observed?{from:observed.from/1000,to:observed.to/1000}:null;
    }
    const at=(index:number)=>{
      if(index<0)return this.extrapolatedTime(layer.indexToTimeFloat(0),index);
      if(index>layer.length-1)return this.extrapolatedTime(layer.indexToTimeFloat(layer.length-1),index-layer.length+1);
      return layer.indexToTimeFloat(index);
    };
    const from=at(range.from),to=at(range.to);
    return Number.isFinite(from) && Number.isFinite(to) ? { from, to } : null;
  }
  capturePendingView() { if (!this.disposed) this.pendingView = this.captureView(); }
  zoom(factor: number) { this.chart.timeScale.setBarSpacing(this.chart.timeScale.barSpacing * factor); }

  latestCandle() {return this.latestBar&&this.candleDomain.kind==='event'?this.barAtAxisCoordinate(this.latestBar.time):this.latestBar;}
  /** Public consumers receive actual epoch milliseconds, never event ordinals. */
  actualTimeAtAxis(coordinate:number):number|null {return this.candleDomain.realTime(coordinate);}
  coordinateAtActualTime(timeMs:number):number|null {
    const coordinate=this.candleDomain.atTime(timeMs);if(coordinate===null)return null;
    const x=this.chart.timeToCoordinate(coordinate);return Number.isFinite(x)?x:null;
  }
  barAtAxisCoordinate(coordinate:number):Bar|null {const candle=this.candleDomain.at(coordinate);return candle?toBar(candle):null;}
  setExecutionCandleDomain(identity:string,position:EventPositionKind='ordinal'){
    const mode=this.candleDomain.kind==='event'?position:'ordinal';if(identity===this.executionDomain&&mode===this.candleDomain.eventPosition)return false;const changed=Boolean(this.executionDomain)||mode!==this.candleDomain.eventPosition;
    this.drawingLifecycle.transition(()=>{this.executionDomain=identity;this.eventContextKey=JSON.stringify([this.baseContextKey,identity]);if(changed){this.pendingView=null;this.executionComponentKeys=null;this.chart.dataLayer.setTimeFilter(null);this.candleDomain=new CandleDomain(this.candleDomain.kind,5000,mode);}});this.refreshDailyVwap();return changed;
  }
  /** Configure the shared axis and prune render-only state. The panel retains
   * source caches and supplies the selected source snapshot/patch synchronously. */
  setExecutionComponentKeys(keys:readonly number[]|null,preserveView=true){
    if(keys!==null&&(this.candleDomain.kind!=='event'||this.candleDomain.eventPosition!=='execution'))throw Error('Execution component requires an execution-key domain');
    const view=preserveView?this.captureView():null,changed=this.chart.dataLayer.setTimeFilter(keys);if(!changed)return false;
    this.executionComponentKeys=keys===null?null:new Set(keys);
    const accepted=(key:number|undefined)=>!this.executionComponentKeys||this.executionComponentKeys.has(key??NaN),candles=this.candleDomain.snapshot(),retained=candles.filter(c=>accepted(c.aggregationOrderKey));
    if(retained.length!==candles.length){this.pendingView=null;this.setSnapshot(retained,false);}
    const profiles=this.footprintBars.filter(b=>accepted(b.aggregationOrderKey));if(profiles.length!==this.footprintBars.length){this.footprintBars=profiles;this.footprintTimes=profiles.map(b=>b.time);this.pendingView=null;this.setFootprintBars(profiles,false);}
    this.setFootprintAnalysisSummaries(this.footprintAnalysisSummaries);
    this.pendingView=view;this.drawingLifecycle.refresh(true);this.chart.invalidate(mask=>mask.invalidateGlobal(InvalidationLevel.Full));return true;
  }
  followExecutionLatest(){this.applyPresentRightGutter();this.chart.invalidate(mask=>mask.invalidateGlobal(InvalidationLevel.Full));}
  executionComponentDiagnostics(){return {keys:this.executionComponentKeys?[...this.executionComponentKeys]:null,axis:this.chart.dataLayer.length,candles:this.candleDomain.size,profiles:this.footprintBars.length};}
  drawingSettingsInfo(drawing:Drawing){return {...this.drawingLifecycle.settings(drawing),context:this.eventContextKey};}
  projectDrawingSettings(id:string,patch:import('openalgo-charts/draw').DrawingPatch,changed:readonly string[],values:Record<string,unknown>,context:string){if(context!==this.eventContextKey)throw Error('Chart interval changed; reopen drawing settings.');const drawing=this.drawings.get(id);if(!drawing)throw Error('Drawing no longer exists.');return this.drawingLifecycle.settingsPatch(drawing,patch,changed,values);}
  drawingDocument(){return this.drawingLifecycle.canonicalDocument();}
  restoreDrawingDocument(document:unknown){this.drawingLifecycle.restore(document);}
  drawingDomainDiagnostics(){return this.drawingLifecycle.diagnostics();}
  /** Only renderer-owned copies carry private event coordinates in `time`. */
  private projectExecutionFootprints(bars:readonly FootprintBar[]):FootprintBar[]{
    if(this.executionComponentKeys)bars=bars.filter(b=>this.executionComponentKeys!.has(b.aggregationOrderKey??NaN));
    if(this.candleDomain.kind!=='event')return [...bars];
    this.candleDomain.patch(bars.map(bar=>({t:bar.aggregationOpenMs??bar.time*1000,o:bar.open,h:bar.high,l:bar.low,c:bar.close,v:bar.cells.reduce((sum,cell)=>sum+cell.bidVol+cell.askVol,0),revision:bar.revision,closed:bar.aggregationClosed??false,aggregationId:bar.aggregationId,aggregationOrdinal:bar.aggregationOrdinal,aggregationOrderKey:bar.aggregationOrderKey,aggregationOrigin:bar.aggregationOrigin,aggregationCloseMs:bar.aggregationCloseMs,aggregationFirstExecution:bar.aggregationFirstExecution,aggregationLastExecution:bar.aggregationLastExecution})));
    this.refreshDailyVwap();
    return bars.map(bar=>({...bar,time:footprintAxisPosition(bar)}));
  }
  candleAtAxisCoordinate(coordinate:number):Candle|null{return this.candleDomain.at(coordinate);}
  candleForIdentity(id:number|string):Candle|null{return this.candleDomain.forIdentity(id);}
  candleDomainDiagnostics(){return {kind:this.candleDomain.kind,count:this.candleDomain.size,first:this.candleDomain.first,last:this.candleDomain.at(this.latestBar?.time??NaN)};}
  footprintAt(x: number, y: number): FootprintHover | null {
    const hit = this.mode === 'footprint' ? this.footprint?.hoverAt(x, y) ?? null : null;
    if (!hit || hit.price === null) return hit;
    const bar = this.footprintBars.find(bar => bar.time === hit.time);
    const cell = bar?.cells.find(cell => cell.price + bar.rowSize / 2 === hit.price);
    return cell ? { ...hit, price: cell.price, cell: hit.cell ? { ...hit.cell, price: cell.price } : null } : null;
  }
  latestFootprintStats() { return this.footprint?.stats().at(-1) ?? null; }
  get footprintSurfaceMounted() { return this.footprint !== null && this.footprintIndexSeries !== null; }
  get displayMode() { return this.mode; }
  get barCount() { return this.times.length; }
  get backend() { return this.chart.rendererKind; }

  enqueueVisible(callback: () => void) {
    if (this.disposed) return;
    this.visibleCallbacks.set(callback, callback);
    this.scheduler.invalidate(this);
  }

  private enqueueFootprintRefresh() { this.enqueueVisible(this.footprintRefresh); }

  private refreshVisibleFootprint() {
    if (this.disposed || !this.footprint || (this.mode !== 'footprint' && !this.footprintTotalsPanes.size)) return;
    const range = this.chart.getVisibleLogicalRange();
    if (!range || !this.footprintBars.length) { this.clearFootprintSlice(); return; }
    const fromTime = this.chart.dataLayer.indexToTimeFloat(Math.floor(range.from) - 1);
    const toTime = this.chart.dataLayer.indexToTimeFloat(Math.ceil(range.to) + 2);
    if (!Number.isFinite(fromTime) || !Number.isFinite(toTime)) { this.clearFootprintSlice(); return; }
    const start = lowerBoundFootprint(this.footprintBars, fromTime);
    const end = upperBoundFootprint(this.footprintBars, toTime);
    if (end <= start) { this.clearFootprintSlice(); return; }
    const selected = this.footprintBars.slice(start, end);
    const key = selected.map(bar => `${bar.time}.${bar.revision}`).join(',') || 'empty';
    if (key === this.footprintSliceKey) return;
    this.footprintSliceKey = key;
    // The control's minimum imbalance size remains BTC. OpenAlgo takes one
    // display-unit threshold, so in notional view use its latest-price equivalent.
    const threshold = this.footprintOptions.imbalanceThreshold;
    this.footprint.setOptions({ imbalanceThreshold: this.footprintUnits === 'usdt' && threshold < Number.MAX_VALUE
      ? Math.min(Number.MAX_VALUE, threshold * (this.latestBar?.close ?? 1)) : threshold });
    const nativeCandles = this.nativeFootprintCandles ? new Map(this.series.getData().map(bar => [bar.time, bar])) : null;
    this.footprint.setBars(selected.map(bar => {
      const projected = footprintForUnits(bar, this.footprintUnits);
      if (!projected || !nativeCandles) return projected;
      const candle = nativeCandles.get(bar.time);
      // A footprint can precede its venue candle. Retain its observations but
      // wait for genuine OHLC before painting an execution-derived candle.
      return candle ? {...projected, open:candle.open, high:candle.high, low:candle.low, close:candle.close} : null;
    }).filter(bar => bar !== null).map(toFootprintBar));
    const stats = aggregatedFootprintStats(this.footprint.stats(),this.footprintBars,this.footprintUnits);
    for (const view of this.footprintTotalsPanes.values()){view.primitive.setStats(stats);view.primitive.setExecutionDays(this.footprintBars);}
    this.stats.footprintSets++;
  }

  private captureView(): ViewAnchor | null {
    const range = this.chart.getVisibleLogicalRange();
    if (!range || !this.chart.dataLayer.length) return null;
    if(this.candleDomain.kind==='time'&&this.chart.dataLayer.length<2)return null;
    if(!Number.isFinite(range.from)||!Number.isFinite(range.to)||range.to<=range.from)return null;
    if(this.candleDomain.kind==='event'){
      const layer=this.chart.dataLayer,index=Math.max(0,Math.min(layer.length-1,Math.floor((range.from+range.to)/2))),coordinate=layer.indexToTime(index),known=coordinate===undefined?null:this.candleDomain.at(coordinate),candle=known??this.candleDomain.last,key=candle?this.candleDomain.coordinate(candle):undefined,at=key===undefined?undefined:layer.timeToIndex(key);
      return key===undefined||at===undefined?null:{fromTime:key,toTime:key,domain:'event',context:this.eventContextKey,eventAnchor:{key,fromOffset:range.from-at,toOffset:range.to-at}};
    }
    const visible=this.candleDomain.kind==='time'?this.visibleTimeRange():null;
    const fromTime=visible?.from??this.chart.dataLayer.indexToTimeFloat(range.from);
    const toTime=visible?.to??this.chart.dataLayer.indexToTimeFloat(range.to);
    if(!Number.isFinite(fromTime)||!Number.isFinite(toTime)||fromTime>=toTime)return null;
    return {fromTime,toTime,domain:'time'};
  }

  private restoreView(view: ViewAnchor | null) {
    if (!view || !this.chart.dataLayer.length) return;
    if(view.domain&&view.domain!==this.candleDomain.kind||view.domain==='event'&&view.context!==this.eventContextKey)return;
    if(view.eventAnchor){const index=this.chart.dataLayer.timeToIndex(view.eventAnchor.key);if(index!==undefined)this.chart.setVisibleLogicalRange({from:index+view.eventAnchor.fromOffset,to:index+view.eventAnchor.toOffset});return;}
    const fromIndex = this.logicalIndexAt(view.fromTime);
    const toIndex = this.logicalIndexAt(view.toTime);
    if (!Number.isFinite(fromIndex) || !Number.isFinite(toIndex)||fromIndex>=toIndex) return;
    this.chart.setVisibleLogicalRange({ from: fromIndex, to: toIndex });
  }

  setFootprintOpacity(opacity: number) { this.footprintOpacity = opacity; this.footprint?.setCellOpacity(opacity); }

  setFootprintOptions(options: Partial<FootprintOptions>) {
    this.footprintOptions = { ...this.footprintOptions, ...options };
    for(const view of this.netPositioningPanes.values())view.primitive.refreshColumnGeometry();
    const threshold = this.footprintOptions.imbalanceThreshold;
    this.footprint?.setOptions({ ...options, imbalanceThreshold: this.footprintUnits === 'usdt' && threshold < Number.MAX_VALUE
      ? Math.min(Number.MAX_VALUE, threshold * (this.latestBar?.close ?? 1)) : threshold });
    this.syncNativeCandleVisibility();
  }

  refreshCaptionCurrency(){this.chart.invalidate(mask=>mask.invalidateGlobal(InvalidationLevel.Full));}
  setFootprintUnits(units: FootprintUnits) {
    if (units === this.footprintUnits) return;
    this.footprintUnits = units; this.heatmap?.setUnits(units);
    this.footprintActivity.clear();
    this.footprintSliceKey = '';
    this.enqueueFootprintRefresh();
  }

  private clearFootprintSlice() {
    const footprint = this.footprint;
    if (!footprint) return;
    if (this.footprintSliceKey === 'empty') return;
    this.footprintSliceKey = 'empty';
    footprint.setBars([]);
    for (const view of this.footprintTotalsPanes.values()) view.primitive.setStats([]);
    this.stats.footprintSets++;
  }

  private syncDrawingAxisLabels() {
    for (const primitive of this.drawingAxisLabels) this.chart.removePrimitive(primitive);
    this.drawingAxisLabels.length = 0;
    this.chart.panes().forEach((_, paneIndex) => {
      const primitive = new DrawingAxisPriceLabels(this.drawings, paneIndex, this.drawingPreviews);
      this.drawingAxisLabels.push(primitive);
      this.chart.addPrimitive(primitive, paneIndex);
    });
  }

  private ensureFootprintSurface() {
    if (this.footprint && this.footprintIndexSeries) return;
    // Keep a candle chart on its original single-series path. The execution
    // index and profile primitive only exist while Footprint is selected.
    this.footprintIndexSeries = this.chart.addSeries('candlestick', {
      style: {
        // Footprint primitives have no price autoscale of their own. Keep this
        // OHLC index visible to price scaling while drawing no candle pixels.
        visible: true,
        color: CHART_THEMES[currentTheme()].axisText,
        upColor: 'rgba(0,0,0,0)', downColor: 'rgba(0,0,0,0)',
        borderUpColor: 'rgba(0,0,0,0)', borderDownColor: 'rgba(0,0,0,0)',
        wickUpColor: 'rgba(0,0,0,0)', wickDownColor: 'rgba(0,0,0,0)',
        // The last-price line/tag follows the same executions as the footprint,
        // including moves inside one aggregated row. Candle pixels stay transparent.
        priceLineVisible: true, lastValueVisible: true,
      },
    });
    this.ensureFootprintStatsModel();
    this.chart.addPrimitive(this.footprint!);
    this.chart.addPrimitive(this.footprintScaleFloor);
    this.chart.addPrimitive(this.footprintActivity);
    this.ensureFootprintRefreshSubscriptions();
  }

  private ensureFootprintStatsModel() {
    if (this.footprint) return;
    this.footprint = new TerminalFootprint(this.footprintOptions);
    this.footprint.setCellOpacity(this.footprintOpacity);
  }

  private ensureFootprintRefreshSubscriptions() {
    if (this.viewSubscriptions.length) return;
    this.viewSubscriptions.push(
      this.chart.on('pan', () => this.enqueueFootprintRefresh()),
      this.chart.on('zoom', () => this.enqueueFootprintRefresh()),
      this.chart.on('paneResized', () => this.enqueueFootprintRefresh()),
      this.chart.on('data:update', () => this.enqueueFootprintRefresh()),
    );
  }

  private removeFootprintSurface() {
    this.visibleCallbacks.delete(this.footprintRefresh);
    if (!this.footprintTotalsPanes.size) { for (const unsubscribe of this.viewSubscriptions) unsubscribe(); this.viewSubscriptions.length = 0; }
    if (this.footprint) this.chart.removePrimitive(this.footprint);
    this.chart.removePrimitive(this.footprintScaleFloor);
    this.chart.removePrimitive(this.footprintActivity);
    this.footprintActivity.clear();
    if (!this.footprintTotalsPanes.size) this.footprint = null;
    this.footprintIndexSeries?.remove();
    this.footprintIndexSeries = null;
  }

  onCandleViewport?: (from:number,to:number)=>void;
  onEventCandleViewport?: (demand:{fromOrdinal?:number;toOrdinal?:number;fromFirstExecution?:string;toLastExecution?:string;observedFromMs:number;observedToMs:number})=>void;
  onFootprintViewport?: (from:number,to:number,analysis:FootprintAnalysisDemand)=>void;
  onHeatmapViewport?: (viewport:import('../feed/staging-heatmap').HeatmapViewport)=>void;
  private lastEventViewportDemandKey = '';
  private lastFootprintViewportDemandKey = '';
  captureJournalImage() {
    if (this.drawingPreviews.size || this.rectangleDragPreview.active) throw new Error('Finish or cancel the current drawing before capture.');
    // The installed engine listens to pointerleave on its public container. Clear
    // cursor/hover ink, then consume this chart's queued paint before copying it.
    this.awaitingInitialSize = false;
    this.container.dispatchEvent(new PointerEvent('pointerleave'));
    this.chart.invalidate(mask => mask.invalidateGlobal(InvalidationLevel.Full));
    this.scheduler.invalidate(this); this.scheduler.flush(this);
    return this.chart.takeScreenshot();
  }
  draw() {
    if (!this.visible || document.hidden || this.disposed) return;
    // Dockview attaches a new chart before ResizeObserver delivers its size.
    // Keep callbacks queued for one more frame even if sizing is delayed.
    if (this.awaitingInitialSize) {
      this.awaitingInitialSize = false;
      if (!this.barCount && this.mode === 'candle') {
        this.scheduler.invalidate(this);
        return;
      }
    }
    for (const view of this.footprintTotalsPanes.values()) this.fitFootprintTotalsPane(view);
    this.applyFootprintAnalysisSummaries();
    const visibleCallbacks = [...this.visibleCallbacks.values()];
    this.visibleCallbacks.clear();
    for (const callback of visibleCallbacks) callback();
    if(this.candleDomain.kind==='event'&&this.onEventCandleViewport&&this.candleTimes.length){
      const range=this.chart.getVisibleLogicalRange();if(range){
        const from=this.chart.dataLayer.indexToTimeFloat(range.from),to=this.chart.dataLayer.indexToTimeFloat(range.to),observed=this.candleDomain.observedRange(from,to);
        const fromOrdinal=Math.max(0,Math.floor(from)-1),toOrdinal=Math.max(fromOrdinal+1,Math.ceil(to));
        if(observed){
          const demand=this.candleDomain.eventPosition==='execution'
            ? this.candleDomain.observedExecutions(from,to)?{...this.candleDomain.observedExecutions(from,to)!,observedFromMs:observed.from,observedToMs:observed.to}:undefined
            : Number.isSafeInteger(fromOrdinal)&&Number.isSafeInteger(toOrdinal)?{fromOrdinal,toOrdinal,observedFromMs:observed.from,observedToMs:observed.to}:undefined;
          if(demand){const key=JSON.stringify([this.baseContextKey,this.eventContextKey,this.candleDomain.eventPosition,demand]);if(key!==this.lastEventViewportDemandKey){this.lastEventViewportDemandKey=key;this.onEventCandleViewport(demand);}}
        }
      }
    }else this.lastEventViewportDemandKey='';
    if((this.mode==='candle'||this.nativeFootprintCandles)&&this.candleDomain.kind==='time'&&this.onCandleViewport&&this.candleTimes.length){
      const visible=this.visibleTimeRange(),logical=this.chart.getVisibleLogicalRange();
      // A viewport beyond loaded bars still expresses a real history demand.
      // Extrapolate only outside the native domain; never synthesize candles.
      if(visible)this.onCandleViewport(Math.floor(visible.from*1000),Math.ceil(visible.to*1000));
      else if(logical){const first=this.candleTimes[0]!,last=this.candleTimes.at(-1)!;
        const time=(i:number)=>i<0?this.extrapolatedTime(first,i):i>=this.candleTimes.length?this.extrapolatedTime(last,i-this.candleTimes.length+1):this.chart.dataLayer.indexToTimeFloat(i);
        const from=time(logical.from),to=time(logical.to);if(Number.isFinite(from)&&Number.isFinite(to))this.onCandleViewport(Math.floor(from*1000),Math.ceil(to*1000));}
    }
    if((this.mode==='footprint'||this.footprintTotalsPanes.size)&&this.onFootprintViewport){
      const times=this.visibleTimeRange();
      if(times){
        const demands=[...this.footprintTotalsPanes.values()].map(view=>view.primitive.analysisDemand()).filter(demand=>demand.enabled);
        const analysis:FootprintAnalysisDemand=demands.length?{enabled:true,lookback:Math.max(...demands.map(demand=>demand.lookback))}:{enabled:false,lookback:50};
        if (analysis.enabled) {
          // The eligible viewport defines demand even before any dense bar arrives.
          // Progressive chunks must not repeatedly cancel/rebase their own warmup.
          analysis.candidateFrom = Math.floor(times.from * 1000);
        }
        const from=Math.floor(times.from*1000),to=Math.ceil(times.to*1000);
        const domainData=this.candleDomain.kind==='event'
          ? [this.candleDomain.size,this.candleDomain.first?.aggregationId,this.candleDomain.last?.aggregationId,this.candleDomain.last?.revision]
          : [this.candleTimes.length,this.candleTimes[0],this.candleTimes.at(-1)];
        const key=JSON.stringify([this.baseContextKey,this.eventContextKey,this.mode,domainData,from,to,analysis]);
        if(key!==this.lastFootprintViewportDemandKey){this.lastFootprintViewportDemandKey=key;this.onFootprintViewport(from,to,analysis);}
      }
    }else this.lastFootprintViewportDemandKey='';
    if((this.heatmap||this.orderWalls)&&this.onHeatmapViewport){const times=this.visibleTimeRange(),prices=this.chart.panes()[this.chart.primaryPaneIndex()]?.priceScale.priceRange();if(times&&prices)this.onHeatmapViewport({from:Math.floor(times.from*1000),to:Math.ceil(times.to*1000),low:prices.min,high:prices.max,width:this.container.clientWidth,height:this.container.clientHeight});}
    const pending = [...this.callbacks.values()];
    this.callbacks.clear();
    for (const callback of pending) {
      callback();
      this.stats.draws++;
    }
    // Cursor invalidation repaints only OpenAlgo's overlay, through our existing RAF scheduler.
    const maximized = this.chart.maximizedPane();
    const flipAnimation = [...this.footprintTotalsPanes.values()].some(view => view.primitive.needsAnimationFrame
      && !this.chart.paneCollapsed(view.paneIndex) && (maximized === null || maximized === view.paneIndex));
    if(historyTrace.enabled)this.traceSubmittedGeneration=this.traceGeneration;
    if (this.footprintActivity.needsFrame || flipAnimation) this.chart.invalidate(mask => mask.invalidateGlobal(InvalidationLevel.Cursor));
  }

  historyTraceCandidate(status:import('../feed/protocol').Status):RenderCandidate|null {
    if(!historyTrace.enabled||this.mode!=='candle'||this.disposed||!this.visible||document.hidden||this.traceSubmittedGeneration!==this.traceGeneration)return null;
    const range=this.chart.getVisibleLogicalRange();if(!range)return null;
    const lo=this.chart.dataLayer.indexToTimeFloat(range.from),hi=this.chart.dataLayer.indexToTimeFloat(range.to),candles=this.candleDomain.snapshot().filter(c=>{const x=this.candleDomain.coordinate(c);return x>=lo&&x<=hi;});if(!candles.length)return null;
    const viewport=status.nativeHistory?.viewport;
    // Bar closure alone cannot prove full viewport/source coverage.
    const coverage=viewport?viewport.state==='ready'&&!viewport.capacityLimited&&!viewport.unloaded.length&&!viewport.unloadedTruncated?'complete':'partial':candles.some(c=>c.executionCoverage||c.aggregationCoverage)?'partial':'unknown';
    return {generation:this.traceGeneration,ids:candles.map(c=>String(c.aggregationId??c.t)+':revision:'+c.revision),coverage,stale:status.state==='stale'||status.state==='reconnecting'||status.state==='failed',current:status.state==='live'&&this.candleDomain.last?.closed===false&&candles.some(c=>String(c.aggregationId??c.t)===String(this.candleDomain.last!.aggregationId??this.candleDomain.last!.t)),history:candles.some(c=>c.closed),indicatorReady:null};
  }

  dispose() {
    if (import.meta.env.VITE_INCREMENTAL_CHARTS === '1') invalidateProfiles(this.chart.dataLayer);
    setLabelCurrencySource(this.chart.dataLayer,null);
    for(const icon of this.venueIconLoads){icon.onload=null;icon.onerror=null;}this.venueIconLoads=[];
    if (this.disposed) return;
    this.disposed = true;
    this.inputAbort.abort();
    this.resizeSubscription?.();
    this.resizeSubscription = undefined;
    for (const unsubscribe of this.drawingSubscriptions) unsubscribe();
    this.drawingSubscriptions.length = 0;
    for (const primitive of this.drawingAxisLabels) this.chart.removePrimitive(primitive);
    this.drawingAxisLabels.length = 0;
    this.drawingPreviews.clear();
    this.objects.destroy();
    this.scopedDrawings.destroy();
    this.drawingLifecycle.dispose();this.drawingNotice.remove();
    this.rectangleDragPreview.dispose();
    this.drawings.destroy();
    for (const id of [...this.netPositioningPanes.keys()]) this.removeNetPositioningPane(id);
    this.removeFootprintSurface();
    if (this.heatmap) this.chart.removePrimitive(this.heatmap);
    this.heatmap = null;
    if (this.orderWalls) this.chart.removePrimitive(this.orderWalls);
    this.orderWalls = null;
    if (this.dailyVwap) this.chart.removePrimitive(this.dailyVwap);
    this.dailyVwap = null;this.executionVwap.clear();
    this.chart.removePrimitive(this.watchZones);
    this.chart.removePrimitive(this.axisGrid);
    this.chart.removePrimitive(this.executionHoverRay);
    this.chart.removePrimitive(this.positioningRangePreview);
    this.chart.removePrimitive(this.candleTimer);
    this.chart.destroy();
    this.callbacks.clear();
    this.visibleCallbacks.clear();
    this.times = [];
    this.candleDomain.clear();this.candleTimes=[];this.footprintTimes=[];this.footprintBars=[];this.latestBar=null;this.latestTime=-Infinity;
    this.scheduler.remove(this);
  }
}

/** A corrupt drawing record must never be silently replaced by an empty save. */
function safeDrawingStore(): DrawingDocumentStore {
  const storage = workspacePanelStorage;
  const read = (key: string): unknown => {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    let value: unknown;
    try { value = JSON.parse(raw); }
    catch { throw new Error('Stored drawings are not valid JSON; preserving the original record.'); }
    const legacy = Array.isArray(value);
    const document = value && typeof value === 'object' ? value as Record<string, unknown> : null;
    if (!legacy && (!document || !Array.isArray(document.drawings) || ![1, 2, 3].includes(Number(document.version)))) {
      throw new Error('Stored drawings do not match a supported document; preserving the original record.');
    }
    return value;
  };
  return {
    get: read,
    set(key: string, document: Parameters<DrawingDocumentStore['set']>[1]) {
      read(key);
      storage.setItem(key, JSON.stringify(document));
      return true;
    },
    remove(key: string) { read(key); storage.removeItem(key); },
  };
}

export type { Bar };

function lowerBoundFootprint(values: readonly FootprintBar[], value: number) {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle]!.time < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

function upperBoundFootprint(values: readonly FootprintBar[], value: number) {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle]!.time <= value) low = middle + 1;
    else high = middle;
  }
  return low;
}

function lowerBound(values: readonly number[], value: number) {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}
