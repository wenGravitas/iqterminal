import {chartModelBudget,type ResidentReservation} from '../chart/resident-budget';
import {acceptsSuffix,type DataChange} from '../chart/data-revision';
import { ownPlotValue } from '../chart/line-style';
import { candleAxisPosition, duration, instrumentOf, seriesAggregation, type Candle, type Series } from '../feed/protocol';
import { aggregationKey, timeBucket } from '../aggregation/spec';
import { CVD_STEP, cvdAnchorAt, cvdDefaultColor, cvdSettings, cvdIncluded, cvdUnit, type CvdEvent, type CvdRequest, type CvdSettings } from '../feed/cvd';
import type { FeedClient } from '../feed/client';
import { numericOutputContextId, numericOutputId, numericOutputSchemaId } from '../scripts/composition';
import type { ChartNumericOutputRegistry, ChartNumericOutput } from '../scripts/output-registry';
import { CvdPlotModel, cvdLowerBound, cvdNumericPlotKey } from '../chart/cvd-model';
import { effectiveCurrency } from '../currency-display';

/** Owns CVD requests and candle-aligned numeric outputs independently of the optional chart view. */
export class CvdDataController {
  readonly model = new CvdPlotModel();
  private settings: CvdSettings;
  private series: Series;
  private hostCandles: readonly Candle[] = [];
  private hostTimes: number[] = [];
  private hostEnds: number[] = [];
  private hostAxes: number[] = [];
  private hostKey = '';
  private timelineLease?:ResidentReservation;
  private hostRevision = -1;
  private hostDomain = -1;
  private hostClosed:boolean[]=[];
  readonly timelineWork={visited:0,rebases:0};
  private contextId = '';
  private contextRevision = 0;
  private desiredKey = '';
  private requestKey = '';
  private release?: () => void;
  private listeners = new Set<(event: CvdEvent) => void>();
  private dataDemand = false;
  private hostVisible = true;
  private generation = 0;
  private publishedIds = new Set<string>();
  private dataRevision = 0;
  private outputPublications = 0;
  private subscriptionStarts = 0;
  private subscriptionStops = 0;
  private dead = false;
  private historyViewportKey='';private hostAggregationKey='';

  constructor(private readonly chartId: string, private readonly instanceId: string, private readonly feed: FeedClient,
    private readonly registry: ChartNumericOutputRegistry, settings: unknown, series: Series, private readonly now = Date.now) {
    this.settings = cvdSettings(settings);
    this.series = series;
    this.contextId = numericOutputContextId(series);
    this.configure(settings, series);
    this.publishOutputs(true);
  }

  configure(value: unknown, series: Series) {
    if (this.dead) return;
    const previousSettings = this.settings, previousSeries = this.series;
    const nextSettings = cvdSettings(value), nextContext = numericOutputContextId(series);
    const settingsChanged = JSON.stringify(previousSettings) !== JSON.stringify(nextSettings);
    const selectionChanged = JSON.stringify(previousSeries) !== JSON.stringify(series);
    if (!settingsChanged && !selectionChanged) return;
    const intervalChanged = previousSeries.interval !== series.interval;
    const aggregationChanged=aggregationKey(seriesAggregation(previousSeries))!==aggregationKey(seriesAggregation(series));
    const timeframeChanged=intervalChanged||aggregationChanged;
    const contextChanged = this.contextId !== nextContext;
    const requestChanged = requestKey(previousSettings) !== requestKey(nextSettings);
    const groupsChanged = JSON.stringify(previousSettings.groups) !== JSON.stringify(nextSettings.groups);
    const groupMembershipChanged = groupMembershipSignature(previousSettings.groups) !== groupMembershipSignature(nextSettings.groups);
    this.settings = nextSettings;
    this.series = series;
    this.contextId = nextContext;
    if (timeframeChanged || contextChanged || groupMembershipChanged) this.contextRevision++;
    if (requestChanged) this.contextRevision++;
    const canRetainSourceHistory = contextChanged && !requestChanged
      && (!!nextSettings.nativeInstruments?.length||instrumentOf(previousSeries).base==='BTC'&&instrumentOf(series).base==='BTC');
    if (requestChanged || contextChanged && !canRetainSourceHistory) this.model.clear();
    if(contextChanged||timeframeChanged){this.timelineLease?.release();this.timelineLease=undefined;this.hostRevision=-1;}
    if(timeframeChanged){this.hostKey='';this.hostAxes=[];}
    if(this.eventMode())this.refreshEventLines();
    else if (requestChanged || contextChanged || intervalChanged || groupsChanged || previousSettings.mode !== nextSettings.mode || previousSettings.units !== nextSettings.units) this.model.derive(this.settings, this.settings.units);
    if(requestChanged||contextChanged||timeframeChanged||groupsChanged)this.publishOutputs(true);
    this.syncSubscription();
  }

  setHostCandles(candles: readonly Candle[], change?:DataChange) {
    if (this.dead) return;
    const last = candles.at(-1), first = candles[0];
    const aggregation=seriesAggregation(this.series),aggregationId=aggregationKey(aggregation),eventMode=aggregation.kind==='trend-reversal',lastEnd=last?hostCandleEndMs(this.series,last):'';
    const key = `${candles.length}:${first?.t ?? ''}:${last?.t ?? ''}:${last?.aggregationId ?? last?.aggregationOrdinal ?? ''}:${last?.closed ?? ''}:${lastEnd}:${this.contextId}:${aggregationId}`;
    if(eventMode&&change)this.timelineLease??=chartModelBudget.reserve(5000*64,'model','cvd-host');
    const previousLength=this.hostTimes.length;
    const suffix=this.timelineLease&&change&&eventMode&&aggregationId===this.hostAggregationKey&&this.hostKey!==''&&
      acceptsSuffix(change,this.hostDomain,this.hostRevision,previousLength,candles.length);
    this.hostRevision=change?.toRevision??-1;
    this.hostDomain=change?.domain??-1;
    if(suffix){
      let first=candles.length;
      for(let i=change.firstChangedIndex;i<candles.length;i++){
        this.timelineWork.visited++;
        const c=candles[i]!,end=hostCandleEndMs(this.series,c),axis=candleAxisPosition(c)*1000;
        if(c.t!==this.hostTimes[i]||end!==this.hostEnds[i]||c.closed!==this.hostClosed[i]||axis!==this.hostAxes[i]){
          first=Math.min(first,i);
          this.hostTimes[i]=c.t;this.hostEnds[i]=end;this.hostAxes[i]=axis;this.hostClosed[i]=c.closed;
        }
      }
      this.hostCandles=candles;this.hostKey=key;
      if(first===candles.length)return;
      this.refreshEventLines(-Infinity,first);
      this.publishOutputs(true);this.syncHistoryViewport();return;
    }
    // A missed revision, rollover or domain change must rebase even when
    // endpoints and array identity match. Time bars ignore OHLC-only patches.
    if(candles===this.hostCandles&&key===this.hostKey&&!eventMode&&(!change||change.kind==='replace'))return;
    this.timelineWork.rebases++;
    const nextCandles = candles.slice(-5_000);
    this.timelineWork.visited+=nextCandles.length;
    const timesChanged = nextCandles.length !== this.hostTimes.length
      || nextCandles.some((candle, index) => candle.t !== this.hostTimes[index]);
    const nextEnds=nextCandles.map(candle=>hostCandleEndMs(this.series,candle));
    const nextAxes=nextCandles.map(candle=>eventMode?candleAxisPosition(candle)*1000:candle.t);
    const endsChanged=nextEnds.length!==this.hostEnds.length||nextEnds.some((time,index)=>time!==this.hostEnds[index]);
    const axesChanged=nextAxes.length!==this.hostAxes.length||nextAxes.some((axis,index)=>axis!==this.hostAxes[index]);
    const closedChanged = nextCandles.some((candle,index)=>this.hostClosed[index]!==candle.closed);
    if (key === this.hostKey && !timesChanged && !endsChanged && !axesChanged && !closedChanged) {
      // Snapshots can replace the array without changing its timeline.
      this.hostCandles = candles;
      return;
    }
    this.hostCandles = candles;
    this.hostTimes = nextCandles.map(candle => candle.t);
    this.hostClosed=nextCandles.map(c=>c.closed);
    this.hostEnds=nextEnds;this.hostAxes=nextAxes;
    this.hostKey = key;
    this.hostAggregationKey=aggregationId;
    this.refreshEventLines();
    this.publishOutputs(previousLength !== candles.length || !previousLength || timesChanged || closedChanged || axesChanged);
    this.syncHistoryViewport();
  }

  setDataDemand(demanded: boolean) {
    if (this.dead || this.dataDemand === demanded) return;
    this.dataDemand = demanded;
    this.syncSubscription();
  }

  /** Visibility gates painting in CvdView/Scheduler, never the bounded data stream. */
  setHostVisible(visible: boolean) {
    if (this.dead || this.hostVisible === visible) return;
    this.hostVisible = visible;
  }

  subscribe(listener: (event: CvdEvent) => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Read-only settings snapshot for shared pane chrome; data ownership stays in this controller. */
  settingsSnapshot() { return { ...this.settings, sources: [...this.settings.sources], ...(this.settings.nativeInstruments?{nativeInstruments:this.settings.nativeInstruments.map(m=>({...m}))}:{}), groups: this.settings.groups.map(group => ({ ...group, markets: [...group.markets] })), hidden: [...this.settings.hidden], colors: { ...this.settings.colors } }; }

  /** Current candle/execution projection for the shared Order Flow legend and crosshair. */
  readoutAt(time: number) {
    const unit = effectiveCurrency(this.settings.units), period = cvdAnchorAt(time - 1, this.settings);
    if (!this.eventMode()) this.model.derive(this.settings, unit);
    return [...this.model.lines.values()].map(line => {
      const point = this.model.value(line.id, time), current = this.eventMode() || point?.period === period;
      return { id: line.id, name: line.name, value: current ? point?.value ?? null : null,
        partial: current ? point?.partial ?? false : false, hidden: this.settings.hidden.includes(line.id),
        filtered: line.filtered, unit: cvdUnit(this.settings,unit)??'incompatible units', color: ownPlotValue(this.settings.colors,line.id) ?? (line.id === 'total' ? '' : cvdDefaultColor(line.id)) };
    });
  }

  coverageSummary() {
    if (!cvdIncluded(this.settings).length) return 'Choose at least one exchange.';
    if(!cvdUnit(this.settings,effectiveCurrency(this.settings.units)))return 'Selected sources use different units. Choose matching assets/currencies; no conversion is applied.';
    if (this.settings.mode === 'aggregations' && !this.settings.groups.length) return 'Choose an exchange group in Sources.';
    const sources = cvdIncluded(this.settings).map(source => this.model.sources.get(source));
    if (sources.every(source => !source?.points.at(-1)?.available)) {
      return sources.some(source => source?.status === 'unavailable') ? 'Data unavailable.' : 'Waiting for data…';
    }
    if (sources.some(source => source?.status === 'stale')) return 'Some exchange data is delayed.';
    if (sources.some(source => source?.status === 'unavailable' || !source)) return 'Some data is missing.';
    if(sources.some(source=>source?.points.at(-1)?.partial))return this.settings.nativeInstruments?.length?'Session observations only · no historical backfill.':'Some data is missing.';
    return '';
  }

  private recoveryListeners=new Set<()=>void>();
  subscribeRecovery(listener:()=>void){this.recoveryListeners.add(listener);return ()=>this.recoveryListeners.delete(listener);}
  private notifyRecovery(){for(const listener of this.recoveryListeners)listener();}
  private retryPending=false;private lastRetry=-Infinity;
  private get subscriptionId(){return `cvd:${this.chartId}:${this.instanceId}`;}
  historyRecovery(){
    if(this.dead||!this.release||!this.feed.tieredCvdEnabled?.(this.subscriptionId)&&!this.settings.nativeInstruments?.length)return;
    const sources=cvdIncluded(this.settings).map(id=>this.model.sources.get(id));
    if(this.settings.nativeInstruments?.length&&!this.feed.tieredCvdEnabled?.(this.subscriptionId)&&sources.every(s=>s?.status==='live'))return;
    const message=sources.map(s=>s?.message??'').filter(Boolean).join(' ');
    const limited=/capacity|limit|conflict|integrity|anchor is after/i.test(message);
    const loading=this.retryPending||sources.some(s=>!s||s.status==='awaiting');
    if(!loading&&!limited&&!this.coverageSummary())return;
    const generation=this.generation,viewportKey=this.historyViewportKey;
    return {label:'Retry CVD',loading,message:limited?'CVD history is limited or conflicted. Narrow the range or inspect source coverage.':loading?'CVD history is loading; displayed observations are retained.':this.coverageSummary(),
      run:limited||loading?undefined:()=>{if(this.dead||generation!==this.generation||viewportKey!==this.historyViewportKey||!this.release||this.retryPending||this.now()-this.lastRetry<1000)return;
       this.lastRetry=this.now();this.retryPending=true;this.feed.retryCvd(this.subscriptionId);}};
  }

  demandDiagnostics() {
    return { demanded: this.dataDemand, hostVisible: this.hostVisible, subscribed: Boolean(this.release), requestKey: this.requestKey,
      sourceCount: this.model.sources.size, outputCount: this.publishedIds.size, contextRevision: this.contextRevision,
      dataRevision:this.dataRevision,outputPublications:this.outputPublications,subscriptionStarts:this.subscriptionStarts,subscriptionStops:this.subscriptionStops,
      outputRevisions:Object.fromEntries([...this.publishedIds].map(id=>[id,this.registry.get(id)?.revision??0])) };
  }

  dispose() {
    if (this.dead) return;
    this.dead = true;
    this.timelineLease?.release();this.timelineLease=undefined;
    this.hostTimes=[];this.hostEnds=[];this.hostAxes=[];this.hostCandles=[];this.hostClosed=[];
    this.release?.(); this.release = undefined; this.listeners.clear();this.recoveryListeners.clear();
    this.registry.releaseOwner(this.instanceId, 'Multi-Venue CVD was removed.');
    this.model.clear();
  }

  private syncSubscription() {
    // Explicit native source profiles remain fixed across chart changes. Preserve
    // the incumbent legacy BTC capability gate for configurations without one.
    const supported=!!this.settings.nativeInstruments?.length||instrumentOf(this.series).base==='BTC';
    const key = this.dataDemand && supported && cvdIncluded(this.settings).length
      ? requestKey(this.settings) : '';
    if (key === this.requestKey) return;
    if(this.release)this.subscriptionStops++;
    this.release?.(); this.release = undefined;
    this.requestKey = key; const generation = ++this.generation;this.retryPending=false;
    this.historyViewportKey='';
    this.model.clear();
    if (!key) {
      this.registry.markUnavailable(this.instanceId, 'CVD data demand is paused.');
      return;
    }
    const request: CvdRequest = { sources: [...this.settings.sources], anchor: this.settings.anchor,
      origin: this.settings.origin, custom: this.settings.custom,...(this.settings.nativeInstruments?{nativeInstruments:this.settings.nativeInstruments.map(m=>({...m}))}:{}) };
    this.subscriptionStarts++;
    this.release = this.feed.subscribeCvd(this.subscriptionId, request, event => {
      if (this.dead || generation !== this.generation || this.requestKey !== key) return;
      this.receive(event);
    });
    this.syncHistoryViewport();
  }
  private syncHistoryViewport(){
    if(!this.release||!this.hostTimes.length||this.hostAggregationKey!==aggregationKey(seriesAggregation(this.series))||!this.feed.tieredCvdEnabled?.(this.subscriptionId))return;
    const stepMs=cvdHistoryStepMs(this.series),from=Math.floor(this.hostTimes[0]!/stepMs)*stepMs,to=Math.ceil((this.hostEnds.at(-1)??(this.hostTimes.at(-1)!+stepMs))/stepMs)*stepMs,key=JSON.stringify([from,to,stepMs]);
    if(key===this.historyViewportKey)return;this.historyViewportKey=key;this.retryPending=false;this.feed.setCvdViewport(this.subscriptionId,{from,to,stepMs});
  }

  private receive(event: CvdEvent) {
    const retryFinished=this.retryPending&&event.series.some(s=>s.status!=='awaiting');if(retryFinished)this.retryPending=false;
    let full = false, changedFrom = Infinity, changed = false, recoveryChanged=retryFinished;
    for (const series of event.series) {
      const previous = this.model.sources.get(series.source);
      const stateChanged=!previous||previous.status!==series.status||!sameCvdCoverage(previous.coverage,series.coverage)
        ||previous.removeBefore!==series.removeBefore||previous.stepMs!==series.stepMs;
      const pointsChanged=!previous||changedCvdPoints(previous.points,series.points,series.snapshot);
      recoveryChanged ||= previous?.message!==series.message;
      if(!stateChanged&&!pointsChanged){
        // Keep source diagnostics current without making an as-of-only or
        // repeated failure poll redraw/project the chart.
        if(previous)this.model.sources.set(series.source,{...previous,snapshot:series.snapshot,removeBefore:series.removeBefore,
          coverage:series.coverage,status:series.status,message:series.message,asOf:series.asOf});
        continue;
      }
      changed=true;
      if(stateChanged||series.snapshot)full=true;
      if(pointsChanged&&!series.snapshot)changedFrom=Math.min(changedFrom,changedCvdPointStart(previous?.points??[],series.points));
      this.model.update(series);
    }
    if(!changed){if(recoveryChanged)this.notifyRecovery();return;}
    this.dataRevision++;
    if(this.eventMode())this.refreshEventLines(!full&&import.meta.env.VITE_INCREMENTAL_CHARTS==='1'?changedFrom:-Infinity);
    else this.model.derive(this.settings, this.settings.units);
    this.publishOutputs(full || changedFrom === Infinity, changedFrom);
    this.notifyRecovery();
    for (const listener of [...this.listeners]) listener(event);
  }

  private eventMode() { return seriesAggregation(this.series).kind === 'trend-reversal'; }

  private refreshEventLines(changedFrom=-Infinity,hostFrom?:number) {
    if (!this.eventMode()) return;
    const axes = this.hostAxes.length === Math.min(this.hostCandles.length, 5_000) ? this.hostAxes : undefined;
    this.model.deriveEvent(this.settings, effectiveCurrency(this.settings.units), this.hostCandles,
      duration[this.series.interval], this.now(), this.hostEnds, axes, changedFrom,hostFrom);
  }

  private publishOutputs(full: boolean, changedFrom = Infinity) {
    if (this.dead) return;
    if (this.eventMode()) {
      // chart-candles-v1 requires strictly increasing native candle-open times.
      // Event candles share real timestamps, so their numeric outputs stay
      // explicitly unavailable; the supervised pane renders from actual closes.
      this.publishedIds.clear();
      this.registry.markUnavailable(this.instanceId, 'Multi-Venue CVD chart-candle numeric outputs are unavailable on event candles.');
      return;
    }
    const projections = this.model.projectNumericOutputs(this.settings, this.hostCandles, duration[this.series.interval], this.now(),this.hostEnds);
    const outputs: ChartNumericOutput[] = projections.map(projection => {
      const outputId = numericOutputId(this.instanceId, projection.plotKey), previous = this.registry.get(outputId);
      const changedIndex = full || !previous || previous.values.length !== projection.values.length ? 0 : this.hostChangeIndex(changedFrom);
      let changedTo = projection.values.length;
      if (previous && changedIndex < projection.values.length && changedIndex > 0) {
        // Corrections return the cumulative suffix. An anchor change is published as a full range above.
        changedTo = projection.values.length;
      }
      return {
        kind: 'indicator-output', version: 1, instanceId: this.instanceId, outputId, plotKey: projection.plotKey,
        schemaId: numericOutputSchemaId(projection.plotKey, projection.unit), domain: 'chart-candles-v1',
        contextId: this.contextId, unit: projection.unit, title: projection.title,
        revision: (previous?.revision ?? 0) + 1, contextRevision: this.contextRevision, available: projection.available,
        times: this.hostTimes, values: projection.values, quantity: 'cumulative', marketScope: this.contextId,
        sourceScope: projection.sourceScope, timestampConvention: 'candle-open', quality: projection.quality,
        resets: projection.resets, changedRange: { from: changedIndex, to: changedTo },
      };
    });
    const nextIds = new Set(outputs.map(output => output.outputId));
    for (const outputId of this.publishedIds) if (!nextIds.has(outputId)) this.registry.releaseOutput(this.instanceId, outputId, 'CVD source or aggregation was removed.');
    const changedOutputs=outputs.filter(output=>!samePublishedOutput(this.registry.get(output.outputId),output));
    try { if(changedOutputs.length){this.registry.publishMany(changedOutputs);this.outputPublications++;} this.publishedIds = nextIds; }
    catch (error) {
      this.registry.markUnavailable(this.instanceId, `CVD output publication failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private hostChangeIndex(time: number) {
    if (!Number.isFinite(time) || !this.hostTimes.length) return 0;
    const at = lowerBound(this.hostTimes, time);
    return Math.max(0, Math.min(this.hostTimes.length, at - 1));
  }

}

function hostCandleEndMs(series:Series,candle:Candle){
 const aggregation=seriesAggregation(series);
 if(aggregation.kind==='time')return candle.aggregationEndMs??timeBucket(aggregation,candle.t).to;
 return candle.aggregationCloseMs??candle.t+duration[series.interval];
}
function cvdHistoryStepMs(series:Series){
 const aggregation=seriesAggregation(series);if(aggregation.kind!=='time')return CVD_STEP;
 if(aggregation.unit==='month')return 86_400_000;
 const unitMs={second:1_000,minute:60_000,hour:3_600_000,day:86_400_000,week:604_800_000} as const;
 const width=aggregation.period*unitMs[aggregation.unit],step=gcd(width,86_400_000);
 return step>=CVD_STEP&&step%CVD_STEP===0?step:CVD_STEP;
}
function gcd(a:number,b:number){while(b){const remainder=a%b;a=b;b=remainder;}return a;}
function requestKey(settings: CvdSettings) { return JSON.stringify([settings.sources, settings.nativeInstruments?.map(m=>[m.id,m.base,m.quote,m.settlement,m.quantityUnit??'base',m.deployer])??[], settings.anchor, settings.origin, settings.custom]); }
function groupMembershipSignature(groups: CvdSettings['groups']) {
  const entries = groups.map(group => [group.id, [...group.markets].sort()] as const);
  return JSON.stringify(entries.sort((left, right) => left[0].localeCompare(right[0])));
}
function outputKeys(settings: CvdSettings) {
  const entities=['total',...settings.sources,...settings.groups.map(group=>`group:${group.id}`)];
  return ['BTC','USDT'].flatMap(unit=>entities.map(id=>cvdNumericPlotKey(id,unit as 'BTC'|'USDT')));
}
function lowerBound(values:readonly number[],value:number){let low=0,high=values.length;while(low<high){const mid=(low+high)>>>1;if(values[mid]!<value)low=mid+1;else high=mid;}return low;}
type CvdPoint=CvdEvent['series'][number]['points'][number];
type CvdSeries=CvdEvent['series'][number];
function sameCvdPoint(a:CvdPoint|undefined,b:CvdPoint){
  return !!a&&a.time===b.time&&a.period===b.period&&a.base===b.base&&a.quote===b.quote
    &&a.observed===b.observed&&a.available===b.available&&a.partial===b.partial&&a.reset===b.reset&&a.baseText===b.baseText&&a.quoteText===b.quoteText;
}
function changedCvdPointStart(previous:readonly CvdPoint[],next:readonly CvdPoint[]){
  let first=Infinity;
  for(const point of next){const index=cvdLowerBound(previous,point.time,row=>row.time);if(!sameCvdPoint(previous[index],point))first=Math.min(first,point.time);}
  return first;
}
function sameCvdCoverage(a:CvdSeries['coverage'],b:CvdSeries['coverage']){
  return a.from===b.from&&a.to===b.to&&JSON.stringify(a.gaps)===JSON.stringify(b.gaps);
}
function changedCvdPoints(previous:readonly CvdPoint[],next:readonly CvdPoint[],snapshot:boolean){
  if(snapshot){
    if(previous.length!==next.length)return true;
    return next.some((point,index)=>!sameCvdPoint(previous[index],point));
  }
  if(next.some(point=>{const index=cvdLowerBound(previous,point.time,row=>row.time);return !sameCvdPoint(previous[index],point);}))return true;
  return false;
}
function samePublishedOutput(previous:ChartNumericOutput|undefined,next:ChartNumericOutput){
  if(!previous||previous.title!==next.title||previous.contextId!==next.contextId||previous.contextRevision!==next.contextRevision
    ||previous.unit!==next.unit||previous.available!==next.available||previous.quantity!==next.quantity||previous.marketScope!==next.marketScope
    ||previous.sourceScope!==next.sourceScope||previous.timestampConvention!==next.timestampConvention||previous.quality!==next.quality
    ||JSON.stringify(previous.resets)!==JSON.stringify(next.resets)||previous.times.length!==next.times.length||previous.values.length!==next.values.length)return false;
  for(let index=0;index<next.times.length;index++)if(previous.times[index]!==next.times[index]||previous.values[index]!==next.values[index])return false;
  return true;
}
