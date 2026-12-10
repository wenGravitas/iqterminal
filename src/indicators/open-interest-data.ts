import { plotLineStyle, type PlotLineStyle } from '../chart/line-style';
import {validListing,type Listing} from '../market-identity';
import {nativeTickerEligible} from '../ticker/model';
import {lighterStatsProfileKey,type LighterOpenInterestObservation} from '../feed/lighter-market-stats';
import type {NativeOiEvent} from '../feed/native-open-interest-service';
import { candleAxisPosition, duration, instrumentOf, marketOf, seriesAggregation, type Candle, type Series } from '../feed/protocol';
import { aggregationKey, timeBucket } from '../aggregation/spec';
import type { FeedClient } from '../feed/client';
import {OI_HISTORY_CLIENT_LIMITS,oiHistoryKey,type OiHistoryRange} from '../feed/raw-open-interest-history';
import {
  RAW_OPEN_INTEREST_MAX_AGE_MS,
  RAW_OPEN_INTEREST_VENUES,
  RawOpenInterestHistory,
  compatibleRawOpenInterestVenues,
  type RawOpenInterestEvent,
  type RawOpenInterestFeedStatus,
  type RawOpenInterestObservation,
  type RawOpenInterestPayload,
  type RawOpenInterestVenue,
  type RawOpenInterestHistoryOptions,
  type OpenInterestMetricObservation,
  type RawOpenInterestUnitVerification,
} from '../feed/raw-open-interest';
import { numericOutputContextId, numericOutputId, numericOutputSchemaId } from '../scripts/composition';
import type { ChartNumericOutput, ChartNumericOutputRegistry, NumericResetSegment } from '../scripts/output-registry';

export const OPEN_INTEREST_ID = 'native.raw-open-interest';
export const OPEN_INTEREST_TOTAL_KEY = 'openInterestTotalBtc';
export type OpenInterestDisplayVenue=RawOpenInterestVenue|'lighter';
export type OpenInterestSettings = { lineStyle: PlotLineStyle; lineWidth: number; colors?:Record<string,string>;lineWidths?:Record<string,number>;lineStyles?:Record<string,PlotLineStyle>; instrument?:Listing|null;venues: RawOpenInterestVenue[]; hidden: string[]; paneWeight: number };
export interface OpenInterestPoint {
  time: number;
  /** Renderer coordinate in milliseconds: native UTC time, or the event-candle ordinal axis. */
  axis: number;
  value: number | null;
  sourceTimeMs: number | null;
  observedAtMs: number | null;
  ageMs: number | null;
  epoch: number | null;
  unit: string | null;
  quality: 'complete' | 'partial' | 'stale' | 'unavailable';
  reset: boolean;
  source: string | null;
  sourceTimeQuality: string | null;
}
export interface OpenInterestLine { id: string; name: string; points: OpenInterestPoint[] }
export interface OpenInterestFrame {
  lines: Map<string, OpenInterestLine>;
  quality: 'complete' | 'partial' | 'stale' | 'unavailable';
  truncated: boolean;
  feeds: Partial<Record<OpenInterestDisplayVenue, RawOpenInterestFeedStatus>>;
  asOfMs: number;
  history: string;
}
interface Projection { plotKey: string; title: string; unit: string; sourceScope: string; values: (number | null)[]; resets: NumericResetSegment[]; quality: ChartNumericOutput['quality']; available: boolean }

export function openInterestSettings(value: unknown): OpenInterestSettings {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const venues = compatibleRawOpenInterestVenues(raw.venues);
  const hidden = Array.isArray(raw.hidden) ? [...new Set(raw.hidden.filter((value): value is string => typeof value === 'string' && value.length <= 80))].slice(0, 8) : [];
  const paneWeight = typeof raw.paneWeight === 'number' && Number.isFinite(raw.paneWeight) ? Math.max(.08, Math.min(3, raw.paneWeight)) : .2;
  const native=Object.hasOwn(raw,'instrument'),instrument=validListing(raw.instrument)&&nativeTickerEligible({...raw.instrument,status:'active'})&&raw.instrument.product==='perpetual'?{...raw.instrument}:null;
  const colors=Object.fromEntries(Object.entries(raw.colors&&typeof raw.colors==='object'?raw.colors:{}).filter(([k,c])=>k.length<100&&typeof c==='string'&&/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(c)).slice(0,8)) as Record<string,string>;
  const lineWidths=Object.fromEntries(Object.entries(raw.lineWidths&&typeof raw.lineWidths==='object'?raw.lineWidths:{}).filter(([k,w])=>k.length<100&&typeof w==='number'&&Number.isFinite(w)&&w>=1&&w<=4).slice(0,8)) as Record<string,number>;
  const lineStyles=Object.fromEntries(Object.entries(raw.lineStyles&&typeof raw.lineStyles==='object'?raw.lineStyles:{}).filter(([k])=>k.length<100).slice(0,8).map(([k,s])=>[k,plotLineStyle(s)]));
  return {...(Object.keys(colors).length?{colors}:{}),...(Object.keys(lineWidths).length?{lineWidths}:{}),...(Object.keys(lineStyles).length?{lineStyles}:{}),lineStyle:plotLineStyle(raw.lineStyle),lineWidth:typeof raw.lineWidth==='number'&&Number.isFinite(raw.lineWidth)?Math.max(1,Math.min(4,raw.lineWidth)):1.8,...(native?{instrument}:{}),venues:native?[]:venues.length ? venues : [...RAW_OPEN_INTEREST_VENUES], hidden, paneWeight };
}
export const openInterestSources=(s:OpenInterestSettings):OpenInterestDisplayVenue[]=>Object.hasOwn(s,'instrument')?s.instrument?['lighter']:[]:s.venues;
export const openInterestUnit=(s:OpenInterestSettings)=>Object.hasOwn(s,'instrument')?'USD':'BTC';
function oiSourceKey(s:OpenInterestSettings){return Object.hasOwn(s,'instrument')?s.instrument?lighterStatsProfileKey(s.instrument):'native-unavailable':'legacy-btc';
}

/** Project as-of source states onto the host candle timeline without interpolation or synthetic bars. */
export function projectOpenInterest(history: RawOpenInterestHistory, payload: RawOpenInterestPayload | undefined,
  venues: readonly RawOpenInterestVenue[], times: readonly number[], intervalMs: number, now: number, coverage:readonly {from:number;to:number;partial:boolean}[] = [], ends?:readonly number[], axes?:readonly number[]) {
  const selected = compatibleRawOpenInterestVenues(venues);
  const targetEnds=ends?.length===times.length?ends:undefined;
  const payloadFrom = Math.max(1, (times[0] ?? now) - RAW_OPEN_INTEREST_MAX_AGE_MS);
  const payloadTo = Math.min(now, targetEnds?.at(-1) ?? (times.at(-1) ?? now) + intervalMs);
  const rows = history.observations(selected, payloadFrom, payloadTo);
  const conflicts = history.conflicts(selected, payloadFrom, payloadTo).sort((a, b) => a.sourceTimeMs - b.sourceTimeMs);
  return projectOiLevels(rows,conflicts,payload,selected,times,intervalMs,now,coverage,'BTC',undefined,targetEnds,axes);
}
interface OiProjectionMetadata{truncated:boolean;invalidRows:number;feeds:Partial<Record<OpenInterestDisplayVenue,RawOpenInterestFeedStatus>>;unitVerification:Partial<Record<OpenInterestDisplayVenue,RawOpenInterestUnitVerification>>;asOfMs:number;history:string}
function projectOiLevels(rows:readonly OpenInterestMetricObservation[],conflicts:readonly Pick<OpenInterestMetricObservation,'venue'|'sourceTimeMs'>[],payload:OiProjectionMetadata|undefined,selected:readonly OpenInterestDisplayVenue[],times:readonly number[],intervalMs:number,now:number,coverage:readonly {from:number;to:number;partial:boolean}[],unit:'BTC'|'USD',nativeLabel?:string,ends?:readonly number[],axes?:readonly number[]){
  const targetAxes=axes?.length===times.length?axes:undefined;
  const lines=new Map<string,OpenInterestLine>();
  const perVenue = new Map<OpenInterestDisplayVenue, OpenInterestPoint[]>();
  let anyStale = false, anyPartial = Boolean(payload?.truncated || payload?.invalidRows), anyAvailable = false;
  const feeds = payload?.feeds ?? {};
  for (const venue of selected) {
    const samples = rows.filter(row => row.venue === venue);
    const barriers = conflicts.filter(row => row.venue === venue);
    const verification = payload?.unitVerification[venue];
    const points: OpenInterestPoint[] = [];
    let sampleIndex = 0, previousKey = '', previousSample: OpenInterestMetricObservation | undefined;
    let lastConsumedSample: OpenInterestMetricObservation | undefined, sawUsableSample = false;
    let barrierIndex = 0, barrierTime = -1;
    let previousPartialHistory = false;
    for (let index = 0; index < times.length; index++) {
      const time = times[index]!, intervalEnd = ends?.[index] ?? time + intervalMs;
      const partialHistory = coverage.length > 0 && coverage.some(c => c.partial && time < c.to && intervalEnd > c.from);
      const asOf = Math.min(now, intervalEnd - 1);
      let sourceReset = false;
      while (sampleIndex < samples.length && samples[sampleIndex]!.sourceTimeMs <= asOf) {
        const observed = samples[sampleIndex++]!;
        sourceReset ||= observed.gapBefore || Boolean(lastConsumedSample && (observed.epoch !== lastConsumedSample.epoch
          || observed.sourceTimeMs - lastConsumedSample.sourceTimeMs > RAW_OPEN_INTEREST_MAX_AGE_MS));
        lastConsumedSample = observed;
      }
      const sample = sampleIndex ? samples[sampleIndex - 1] : undefined;
      while (barrierIndex < barriers.length && barriers[barrierIndex]!.sourceTimeMs <= asOf) {
        barrierTime = barriers[barrierIndex++]!.sourceTimeMs; sourceReset = true;
      }
      const blocked = barrierTime >= (sample?.sourceTimeMs ?? Infinity);
      const ageMs = sample ? Math.max(0, asOf - sample.sourceTimeMs) : null;
      const verified = verification?.status === 'verified' && verification.units === unit;
      const currentKey = sample ? `${sample.epoch}:${sample.sourceTimeMs}` : '';
      const changedSample = Boolean(sample && currentKey !== previousKey);
      const usable = Boolean(sample && !blocked && sample.units === unit && verified && sample.quality === 'valid'
        && ageMs !== null && ageMs <= RAW_OPEN_INTEREST_MAX_AGE_MS && sample.sourceTimeMs <= now);
      const historyReset = Boolean(usable && !sawUsableSample && (payload?.truncated || (payload?.invalidRows ?? 0) > 0));
      const reset = Boolean(sourceReset || historyReset || partialHistory && !previousPartialHistory || sample && changedSample && (sample.gapBefore || previousSample && (previousSample.epoch !== sample.epoch
        || sample.sourceTimeMs - previousSample.sourceTimeMs > RAW_OPEN_INTEREST_MAX_AGE_MS)));
      const stale = Boolean(sample && ageMs !== null && ageMs > RAW_OPEN_INTEREST_MAX_AGE_MS);
      const quality: OpenInterestPoint['quality'] = usable ? (reset || payload?.truncated || partialHistory ? 'partial' : 'complete')
        : blocked ? 'partial' : stale ? 'stale' : sample && (!verified || sample.units !== unit || sample.quality !== 'valid') ? 'partial' : 'unavailable';
      points.push({ time, axis: targetAxes?.[index] ?? time, value: usable ? sample!.value : null, sourceTimeMs: sample?.sourceTimeMs ?? null,
        observedAtMs: sample?.observedAtMs ?? null, ageMs, epoch: sample?.epoch ?? null, unit: sample?.units ?? null,
        quality, reset, source: sample?.source ?? null, sourceTimeQuality: sample?.sourceTimeQuality ?? null });
      if (usable) { anyAvailable = true; anyPartial ||= reset || Boolean(payload?.truncated || payload?.invalidRows); sawUsableSample = true; }
      else { anyPartial = true; if (stale) anyStale = true; }
      if (changedSample && sample) { previousKey = currentKey; previousSample = sample; }
      previousPartialHistory = partialHistory;
    }
    perVenue.set(venue, points);
    lines.set(venue, { id: venue, name: venue==='lighter'?nativeLabel??'Lighter':venueLabel(venue), points });
  }
  const totalPoints: OpenInterestPoint[] = [];
  const resets: NumericResetSegment[] = [];
  let previousPartial = false, firstHistoryReset = false;
  for (let index = 0; index < times.length; index++) {
    const points = selected.map(venue => perVenue.get(venue)![index]!);
    const used = points.filter(point => point.value !== null && point.unit === unit);
    const missing = used.length !== selected.length;
    // A total must keep the same venue membership. Drawing a subtotal when a
    // source goes stale turns a coverage loss into an apparent market move.
    const value = !missing && used.length ? used.reduce((sum, point) => sum + point.value!, 0) : null;
    const reset = points.some(point => point.reset);
    const partial = missing || points.some(point => point.quality === 'partial') || Boolean(payload?.truncated || payload?.invalidRows);
    const point: OpenInterestPoint = { time: times[index]!, axis: targetAxes?.[index] ?? times[index]!, value, sourceTimeMs: maxNullable(used.map(p => p.sourceTimeMs)),
      observedAtMs: maxNullable(used.map(p => p.observedAtMs)), ageMs: maxNullable(used.map(p => p.ageMs)),
      epoch: null, unit: used.length ? unit : null,
      quality: value === null ? used.length ? 'partial' : points.some(p => p.quality === 'stale') ? 'stale' : 'unavailable' : partial ? 'partial' : 'complete',
      reset, source: used.length ? unit==='USD'?'lighter:market_stats:open_interest_usd':'verified perpetual venues' : null,
      sourceTimeQuality: unit==='USD'&&used.length?'api-frame-generation-ms':used.some(p => p.sourceTimeQuality === 'collector-sampled') ? 'collector-sampled' : used.length ? 'exchange-event' : null };
    totalPoints.push(point);
    if (reset) pushReset(resets, point.time, 'Open interest source epoch or observation gap');
    if ((payload?.truncated || (payload?.invalidRows ?? 0) > 0) && !firstHistoryReset && value !== null) {
      pushReset(resets, point.time, payload?.truncated ? 'Raw open-interest history was truncated' : 'Invalid raw open-interest rows were omitted');
      firstHistoryReset = true;
    }
    if (partial && !previousPartial && value !== null) pushReset(resets, point.time, 'Partial or interrupted venue coverage');
    previousPartial = partial;
  }
  lines.set('total', { id: 'total', name: unit==='USD'?'Total · reported USD notional':'Total · selected verified venues', points: totalPoints });
  const quality = !anyAvailable ? anyStale ? 'stale' : 'unavailable' : anyPartial ? 'partial' : 'complete';
  return { lines, quality, truncated: Boolean(payload?.truncated), feeds, asOfMs: payload?.asOfMs ?? now,
    history: payload?.history ?? 'Waiting for persisted raw open-interest observations.' } satisfies OpenInterestFrame;
}

export function projectNativeOpenInterest(history:RawOpenInterestHistory<LighterOpenInterestObservation>,event:NativeOiEvent|undefined,instrument:Listing|null,times:readonly number[],intervalMs:number,now:number,ends?:readonly number[],axes?:readonly number[]){
  const targetEnds=ends?.length===times.length?ends:undefined;
  const key=instrument?lighterStatsProfileKey(instrument):'',from=Math.max(1,(times[0]??now)-RAW_OPEN_INTEREST_MAX_AGE_MS),to=Math.min(now+1,targetEnds?.at(-1)??(times.at(-1)??now)+intervalMs);
  const rows=history.observations(['lighter'],from,to).filter(r=>r.profileKey===key),conflicts=history.conflicts(['lighter'],from,to).filter(r=>r.profileKey===key).sort((a,b)=>a.sourceTimeMs-b.sourceTimeMs);
  const verification:RawOpenInterestUnitVerification={status:'verified',units:'USD',evidence:'Venue-reported market_stats.open_interest_usd; no base or counting-convention conversion.'};
  const metadata:OiProjectionMetadata={truncated:event?.truncated??false,invalidRows:0,unitVerification:{lighter:verification},feeds:{lighter:{state:event?.status.state??'loading',source:'lighter:market_stats:open_interest_usd',lastError:event?.status.state==='live'?null:event?.status.message,lastObservedAt:event?.status.lastUpdate??null,expectedIntervalMs:1000,stale:event?.status.state!=='live',unitVerification:verification}},asOfMs:event?.to?event.to-1:now,history:'Venue-reported OI notional (USD), affected by mark price. Session observations only; no archive/backfill.'};
  const frame=projectOiLevels(rows,conflicts,metadata,instrument?['lighter']:[],times,intervalMs,now,[],'USD',instrument?`Lighter · ${instrument.base} · reported notional`:'Lighter',targetEnds,axes);
  if(event&&event.status.state!=='live'&&rows.length)frame.quality='stale';return frame;
}

/** Data ownership and scalar outputs live independently of the optional pane view. */
export class OpenInterestDataController {
  readonly history: RawOpenInterestHistory;
  private settings: OpenInterestSettings;
  private series: Series;
  private hostCandles: readonly Candle[] = [];
  private hostTimes: number[] = [];
  private hostEnds: number[] = [];
  private hostAxes: number[] = [];
  private hostKey = '';
  private contextId: string;
  private contextRevision = 0;
  private release?: () => void;
  private listeners = new Set<(event: RawOpenInterestEvent) => void>();
  private dataDemand = false;
  private hostVisible = true;
  private generation = 0;
  private subscribed = false;private subscribedKey='';
  private nativeHistory?:RawOpenInterestHistory<LighterOpenInterestObservation>;private nativeEvent?:NativeOiEvent;private nativeGeneration=0;
  private payload?: RawOpenInterestPayload;
  private rawContext?: 'fixture' | 'recorder';
  private historyCoverage = new Map<string,{from:number;to:number;partial:boolean;retryable:boolean;publication?:{checkpoint:string;generation:number};hotAsOfMs?:number}>();
  private historyStatuses = new Map<string,{range:OiHistoryRange;state:string;reason?:string}>();
  private viewport?: {from:number;to:number};
  private viewportRequestKey = '';
  private feedError = '';
  private publishedIds = new Set<string>();
  private dataRevision = 0;
  private outputPublications = 0;
  private subscriptionStarts = 0;
  private subscriptionStops = 0;
  private dead = false;
  private frameCache?: OpenInterestFrame;
  private readonly visibilityListener = () => this.syncSubscription();

  constructor(private readonly chartId: string, private readonly instanceId: string, private readonly feed: FeedClient,
    private readonly registry: ChartNumericOutputRegistry, settings: unknown, series: Series, private readonly now = Date.now, historyOptions: RawOpenInterestHistoryOptions = {}, private readonly historyEnabled = import.meta.env.VITE_OI_HISTORY === '1') {
    this.history = new RawOpenInterestHistory({...(historyEnabled?{maxObservations:32_000,maxWindows:OI_HISTORY_CLIENT_LIMITS.windows}:{}),...historyOptions});
    this.settings = openInterestSettings(settings);if(Object.hasOwn(this.settings,'instrument'))this.nativeHistory=new RawOpenInterestHistory<LighterOpenInterestObservation>(); this.series = series; this.contextId = numericOutputContextId(series);
    document.addEventListener('visibilitychange', this.visibilityListener);
    this.publishOutputs(true);
  }

  configure(value: unknown, series: Series) {
    if (this.dead) return;
    const nextSettings = openInterestSettings(value), nextContext = numericOutputContextId(series);
    const previousSeries = this.series,sourceChanged=oiSourceKey(this.settings)!==oiSourceKey(nextSettings);
    const settingsChanged = JSON.stringify(this.settings) !== JSON.stringify(nextSettings), contextChanged = this.contextId !== nextContext;
    const selectionChanged = JSON.stringify(previousSeries) !== JSON.stringify(series);
    const intervalChanged = previousSeries.interval !== series.interval;
    const aggregationChanged=aggregationKey(seriesAggregation(previousSeries))!==aggregationKey(seriesAggregation(series));
    const timeframeChanged=intervalChanged||aggregationChanged;
    const venuesChanged = this.settings.venues.length !== nextSettings.venues.length
      || this.settings.venues.some((venue, index) => venue !== nextSettings.venues[index]);
    if (!settingsChanged && !selectionChanged) return;
    this.settings = nextSettings; this.series = series;
    if(sourceChanged){this.history.clear();this.nativeHistory=Object.hasOwn(nextSettings,'instrument')?new RawOpenInterestHistory<LighterOpenInterestObservation>():undefined;this.nativeEvent=undefined;this.nativeGeneration=0;this.payload=undefined;this.rawContext=undefined;this.historyCoverage.clear();this.historyStatuses.clear();this.viewportRequestKey='';this.frameCache=undefined;this.contextRevision++;}
    if (contextChanged) {
      this.contextId = nextContext; this.contextRevision++;
      const canRetainPerpetualHistory = !sourceChanged&&!!nextSettings.instrument||marketOf(previousSeries) === 'perpetual' && marketOf(series) === 'perpetual'
        && instrumentOf(previousSeries).base === 'BTC' && instrumentOf(series).base === 'BTC';
      if (!canRetainPerpetualHistory) { this.history.clear(); this.payload = undefined; this.historyCoverage.clear(); this.historyStatuses.clear(); this.viewport = undefined; this.viewportRequestKey = ''; }
      this.frameCache = undefined; this.hostKey = '';
    } else if (venuesChanged || timeframeChanged || sourceChanged) { this.contextRevision++; this.frameCache = undefined; }
    if (timeframeChanged) { this.hostKey = ''; this.hostTimes = []; this.hostEnds=[]; this.hostAxes=[]; }
    // The panel supplies the new timeframe's candle timeline immediately after
    // configure. Publish from that timeline in setHostCandles; the raw OI feed
    // itself is timeframe-independent and remains subscribed.
    if ((contextChanged || venuesChanged || sourceChanged) && !timeframeChanged) this.publishOutputs(true);
    this.syncSubscription();
  }

  setHostCandles(candles: readonly Candle[]) {
    if (this.dead) return;
    const last = candles.at(-1), first = candles[0];
    const aggregation=seriesAggregation(this.series),aggregationId=aggregationKey(aggregation),eventMode=aggregation.kind==='trend-reversal',lastEnd=last?hostCandleEndMs(this.series,last):'';
    const key = `${candles.length}:${first?.t ?? ''}:${last?.t ?? ''}:${last?.aggregationId ?? last?.aggregationOrdinal ?? ''}:${last?.closed ?? ''}:${lastEnd}:${this.contextId}:${aggregationId}`;
    // This is the hot path: panel candle patches mutate the forming OHLCV
    // object in place. Return before slicing/copying the 5,000-bar timeline.
    if (candles === this.hostCandles && key === this.hostKey) return;
    const previousLength = this.hostCandles.length, previousCandles = this.hostCandles.slice(-5_000);
    const nextCandles = candles.slice(-5_000), nextTimes = nextCandles.map(candle => candle.t),nextEnds=nextCandles.map(candle=>hostCandleEndMs(this.series,candle));
    const nextAxes=nextCandles.map(candle=>eventMode?candleAxisPosition(candle)*1000:candle.t);
    const timesChanged = nextTimes.length !== this.hostTimes.length || nextTimes.some((time, index) => time !== this.hostTimes[index]);
    const endsChanged=nextEnds.length!==this.hostEnds.length||nextEnds.some((time,index)=>time!==this.hostEnds[index]);
    const axesChanged=nextAxes.length!==this.hostAxes.length||nextAxes.some((axis,index)=>axis!==this.hostAxes[index]);
    const closedChanged = previousCandles.length !== nextCandles.length
      || nextCandles.some((candle, index) => previousCandles[index]?.t === candle.t
        && previousCandles[index]?.closed !== candle.closed);
    if (key === this.hostKey && !timesChanged && !endsChanged && !axesChanged && !closedChanged) {
      // Snapshots may replace the array while retaining the same candle grid.
      this.hostCandles = candles;
      return;
    }
    this.hostCandles = candles; this.hostTimes = nextTimes;this.hostEnds=nextEnds;this.hostAxes=nextAxes; this.hostKey = key; this.frameCache = undefined;
    this.publishOutputs(previousLength !== candles.length || !previousLength || timesChanged || endsChanged || axesChanged || closedChanged);
  }

  get historicalEnabled(){return this.historyEnabled;}
  setDataDemand(demanded: boolean) { if (this.dead || this.dataDemand === demanded) return; this.dataDemand = demanded; this.syncSubscription(); }
  setViewport(from:number,to:number) {
    if(Object.hasOwn(this.settings,'instrument')||!this.historyEnabled||this.dead||!Number.isFinite(from)||!Number.isFinite(to)||from>=to)return;
    from=Math.max(1,Math.floor(from));to=Math.ceil(to);if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to))return;
    if(this.viewport?.from!==from||this.viewport.to!==to){this.historyStatuses.clear();this.retryPending=false;}this.viewport={from,to};
    if(!this.subscribed)return;
    const resident=new Set(this.history.retainedWindows().filter(w=>w.resident).map(w=>w.key));
    const known=[...this.historyCoverage].filter(([key,c])=>resident.has(key)&&!c.retryable).map(([key])=>key).sort().slice(0,OI_HISTORY_CLIENT_LIMITS.windows);
    const key=JSON.stringify([from,to,known]);if(key===this.viewportRequestKey)return;this.viewportRequestKey=key;
    this.feed.updateRawOpenInterestViewport(`raw-open-interest:${this.chartId}:${this.instanceId}`,Math.max(1,from-RAW_OPEN_INTEREST_MAX_AGE_MS),to,known);
  }
  setHostVisible(visible: boolean) { if (this.dead || this.hostVisible === visible) return; this.hostVisible = visible; this.syncSubscription(); }
  subscribe(listener: (event: RawOpenInterestEvent) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  settingsSnapshot() { return { ...this.settings,...(this.settings.instrument?{instrument:{...this.settings.instrument}}:{}), venues: [...this.settings.venues], hidden: [...this.settings.hidden] }; }
  readoutAt(time: number) {
    const frame = this.viewFrame();
    return { frame, lines: [...frame.lines.values()].map(line => {
      const point = pointAtAxis(line.points, time);
      return { id: line.id, name: line.name, value: point?.value ?? null, ageMs: point?.ageMs ?? null,
        quality: point?.quality ?? 'unavailable', sourceTimeMs: point?.sourceTimeMs ?? null,
        hidden: this.settings.hidden.includes(line.id), unit: point?.unit ?? openInterestUnit(this.settings) };
    }) };
  }
  viewFrame() { return this.frameCache ?? this.buildFrame(); }

  private retryPending=false;private lastRetry=-Infinity;
  historyRecovery(){
    if(Object.hasOwn(this.settings,'instrument')){
      if(this.dead||!this.subscribed)return;const status=this.nativeEvent?.status,message=this.feedError||status?.message||'Connecting native OI';
      if(status?.state==='live'&&!this.feedError)return;
      const limited=/capacity|conflict|identity|clock|profile|fixture|unsupported|invalid/i.test(message),loading=this.retryPending||!status&&!this.feedError||status?.state==='loading'||status?.state==='reconnecting',generation=this.generation,key=this.subscribedKey;
      return {label:'Retry OI',loading,message:loading?'Connecting native OI; known observations are retained.':message,run:limited||loading?undefined:()=>{if(this.dead||!this.subscribed||generation!==this.generation||key!==this.subscribedKey||this.retryPending||this.now()-this.lastRetry<1000)return;this.lastRetry=this.now();this.retryPending=true;this.feed.retryRawOpenInterestHistory(`raw-open-interest:${this.chartId}:${this.instanceId}`);}};
    }
    if(this.dead||!this.subscribed||!this.historyEnabled||!this.viewport)return;
    const range=this.viewport,statuses=[...this.historyStatuses.values()].filter(s=>s.range.from<range.to&&s.range.to>range.from);
    const limited=this.history.conflicts(this.settings.venues,range.from,range.to).length>0||statuses.some(s=>/capacity|limit|conflict|integrity|invalid/i.test(s.reason??''));
    const loading=this.retryPending||statuses.some(s=>s.state==='loading');
    const partial=statuses.some(s=>s.state!=='ready')||[...this.historyCoverage.values()].some(c=>c.partial&&c.from<range.to&&c.to>range.from);
    if(!loading&&!partial)return;
    const generation=this.generation,viewportKey=this.viewportRequestKey;
    return {label:'Retry OI history',loading,message:limited?'OI history is limited or conflicted. Narrow the range or inspect source coverage.':loading?'OI history is loading; displayed observations are retained.':'Some OI history is unavailable or partial. Retry checks the supported range.',
      run:limited||loading?undefined:()=>{if(this.dead||generation!==this.generation||viewportKey!==this.viewportRequestKey||!this.subscribed||this.retryPending||this.now()-this.lastRetry<1000)return;
       this.lastRetry=this.now();this.retryPending=true;this.feed.retryRawOpenInterestHistory(`raw-open-interest:${this.chartId}:${this.instanceId}`);}};
  }

  diagnostics() {
    return { demanded: this.dataDemand, hostVisible: this.hostVisible, subscribed: this.subscribed, feedError: this.feedError,
      retainedObservations: (this.nativeHistory??this.history).diagnostics().retained, contextRevision: this.contextRevision, dataRevision: this.dataRevision,
      outputPublications: this.outputPublications, subscriptionStarts: this.subscriptionStarts, subscriptionStops: this.subscriptionStops,
      historyEnabled:this.historyEnabled&&!Object.hasOwn(this.settings,'instrument'),history:this.history.diagnostics(),...(Object.hasOwn(this.settings,'instrument')?{native:{instrument:this.settings.instrument,status:this.nativeEvent?.status,history:this.nativeHistory?.diagnostics()}}:{}),historyCoverage:[...this.historyCoverage].map(([key,value])=>({key,...value})),historyStatuses:[...this.historyStatuses.values()],
      outputRevisions: Object.fromEntries([...this.publishedIds].map(id => [id, this.registry.get(id)?.revision ?? 0])) };
  }

  dispose() {
    if (this.dead) return; this.dead = true; document.removeEventListener('visibilitychange', this.visibilityListener);
    this.release?.(); this.release = undefined; this.listeners.clear(); this.registry.releaseOwner(this.instanceId, 'Open Interest was removed.'); this.history.clear();this.nativeHistory?.clear();this.historyCoverage.clear();this.historyStatuses.clear(); this.frameCache = undefined;
  }

  private syncSubscription() {
    const native=Object.hasOwn(this.settings,'instrument'),sourceKey=oiSourceKey(this.settings);
    const supported = native||marketOf(this.series) === 'perpetual' && instrumentOf(this.series).base === 'BTC';
    const desired = this.dataDemand && this.hostVisible && !document.hidden && supported;
    if (desired === this.subscribed&&(!desired||this.subscribedKey===sourceKey)) return;
    if (this.release) { this.subscriptionStops++; this.release(); }
    this.release = undefined; this.subscribed = desired;this.subscribedKey=desired?sourceKey:'';this.nativeGeneration=0; const generation = ++this.generation;this.retryPending=false;
    if (!desired) { this.feedError = ''; this.registry.markUnavailable(this.instanceId, 'Open Interest data demand is paused.'); this.frameCache = undefined; return; }
    this.subscriptionStarts++;
    this.release = this.feed.subscribeRawOpenInterest(`raw-open-interest:${this.chartId}:${this.instanceId}`, { venues: native?[]:[...RAW_OPEN_INTEREST_VENUES],...(native?{instrument:this.settings.instrument?{...this.settings.instrument}:null}:{}) }, event => {
      if (this.dead || generation !== this.generation) return;
      this.receive(event);
    });
    this.viewportRequestKey='';if(this.viewport)this.setViewport(this.viewport.from,this.viewport.to);
  }

  private receive(event: RawOpenInterestEvent) {
    if(event.type==='raw-open-interest-native'){this.receiveNative(event);return;}
    if(Object.hasOwn(this.settings,'instrument')&&event.type!=='raw-open-interest-error')return;
    if(event.type==='raw-open-interest-history'||event.type==='raw-open-interest-history-status'&&event.state!=='loading')this.retryPending=false;
    if(event.type==='raw-open-interest-history-status') {
      if(!this.historyEnabled)return;this.historyStatuses.set(oiHistoryKey(event.range),{range:event.range,state:event.state,reason:event.reason});
      while(this.historyStatuses.size>16)this.historyStatuses.delete(this.historyStatuses.keys().next().value!);
      this.frameCache=undefined;this.notify(event);return;
    }
    if(event.type==='raw-open-interest-history') {
      if(!this.historyEnabled)return;const p=event.payload;
      this.history.merge({to:p.to,observations:p.observations,conflicts:p.conflicts},{window:{key:event.key,from:p.from,to:p.to}});
      const retryable=p.hot.state==='unavailable'||p.warm.state==='unavailable'||p.warm.state==='publication-asof'&&p.warm.venues.some(v=>v.failures.some(f=>f.reason==='origin'));
      this.historyCoverage.delete(event.key);this.historyCoverage.set(event.key,{from:p.from,to:p.to,partial:p.partial,retryable,...p.hot.state==='read'?{hotAsOfMs:p.hot.asOfMs}:{},...p.warm.state==='publication-asof'?{publication:{checkpoint:p.warm.venues[0]!.publication.checkpoint,generation:p.warm.venues[0]!.publication.generation}}:{}});
      const retained=new Set(this.history.retainedWindows().map(w=>w.key));for(const key of this.historyCoverage.keys())if(!retained.has(key))this.historyCoverage.delete(key);
      this.historyStatuses.delete(event.key);this.frameCache=undefined;this.dataRevision++;this.publishOutputs(true);if(this.viewport)this.setViewport(this.viewport.from,this.viewport.to);this.notify(event);return;
    }
    if (event.type === 'raw-open-interest-error') { this.feedError = event.message; this.dataRevision++; this.registry.markUnavailable(this.instanceId, event.message, 'stale'); this.frameCache = undefined; this.notify(event); return; }
    this.feedError = '';
    if (event.type === 'raw-open-interest-snapshot') {
      if (event.reset || event.context && this.rawContext && event.context !== this.rawContext) { this.history.clear();this.historyCoverage.clear();this.historyStatuses.clear();this.viewportRequestKey=''; }
      if (event.context) this.rawContext = event.context;
    }
    this.history.merge({ ...event.payload, observations: event.payload.observations });
    this.payload = { ...event.payload, observations: this.history.observations(RAW_OPEN_INTEREST_VENUES, event.payload.from, event.payload.to) };
    this.frameCache = undefined; this.dataRevision++;
    this.publishOutputs(event.type === 'raw-open-interest-snapshot'); this.notify(event);
  }

  private receiveNative(event:NativeOiEvent){
    const instrument=this.settings.instrument;if(!instrument||!this.nativeHistory||event.generation<this.nativeGeneration)return;
    const key=lighterStatsProfileKey(instrument),now=this.now();
    if(lighterStatsProfileKey(event.instrument)!==key||!Number.isSafeInteger(event.to)||event.to<1||event.to>now+5000||event.observations.length>2000||event.conflicts.length>2000||event.observations.some(r=>r.profileKey!==key||r.instrumentId!==instrument.id||r.units!=='USD'||r.measurement!=='reported-usd-notional')||event.conflicts.some(r=>r.profileKey!==key||r.nativeSymbol!==instrument.native)){
      this.feedError='Native OI response identity mismatch; known observations retained.';this.frameCache=undefined;this.registry.markUnavailable(this.instanceId,this.feedError,'stale');this.notify(event);return;
    }
    this.nativeGeneration=event.generation;this.retryPending=false;if(event.reset)this.nativeHistory.clear();
    this.nativeHistory.merge({to:event.to,observations:event.observations,conflicts:event.conflicts});this.nativeEvent={...event,instrument:{...event.instrument},status:{...event.status},observations:[],conflicts:[]};this.feedError='';this.frameCache=undefined;this.dataRevision++;this.publishOutputs(event.snapshot);this.notify(event);
  }

  private notify(event: RawOpenInterestEvent) { for (const listener of [...this.listeners]) listener(event); }

  private buildFrame(): OpenInterestFrame {
    const axes=this.hostAxes.length===this.hostTimes.length?this.hostAxes:undefined;
    if(Object.hasOwn(this.settings,'instrument')){const frame=projectNativeOpenInterest(this.nativeHistory??new RawOpenInterestHistory<LighterOpenInterestObservation>(),this.nativeEvent,this.settings.instrument??null,this.hostTimes,duration[this.series.interval],this.now(),this.hostEnds,axes);if(this.feedError)frame.quality='stale';this.frameCache=frame;return frame;}
    const frame = projectOpenInterest(this.history, this.payload, this.settings.venues, this.hostTimes, duration[this.series.interval], this.now(),[...this.historyCoverage.values()],this.hostEnds,axes);
    const range=this.viewport,concerns=[...this.historyStatuses.values()].filter(s=>range&&s.range.from<range.to&&s.range.to>range.from&&s.state!=='ready');
    if(concerns.length){if(frame.quality==='complete')frame.quality='partial';frame.history=concerns.some(s=>s.state==='loading')?'Historical observations are loading.':'Historical observations are unavailable for part of this view.';}
    else if(range&&[...this.historyCoverage.values()].some(c=>c.partial&&c.from<range.to&&c.to>range.from))frame.history='Historical observations are partial.';
    if (this.feedError) frame.quality = 'stale';
    this.frameCache = frame; return frame;
  }

  private publishOutputs(full: boolean) {
    if (this.dead) return;
    if (seriesAggregation(this.series).kind === 'trend-reversal') {
      // chart-candles-v1 requires strictly increasing native candle-open times.
      // Event candles share real timestamps, so their numeric outputs stay
      // explicitly unavailable until the event-domain contract exists. The pane
      // itself renders from actual close-time samples on the ordinal axis.
      this.publishedIds.clear();
      this.registry.markUnavailable(this.instanceId, 'Open Interest chart-candle numeric outputs are unavailable on event candles.');
      return;
    }
    const frame = this.buildFrame(), outputs: ChartNumericOutput[] = [];
    if(this.settings.instrument){for(const id of ['lighter','total'] as const){const line=frame.lines.get(id);if(line)outputs.push(this.toOutput(openInterestNumericPlotKey(id,this.settings.instrument),line.name,`open-interest:native:${lighterStatsProfileKey(this.settings.instrument)}:reported-usd-notional`,line.points.map(p=>p.value),line.points,full,'USD'));}}
    for (const venue of this.settings.venues) {
      const line = frame.lines.get(venue); if (!line) continue;
      outputs.push(this.toOutput(venueOutputKey(venue), line.name, `open-interest:venue:${venue}`, line.points.map(point => point.value), line.points, full));
    }
    const total = frame.lines.get('total');
    if (total&&!Object.hasOwn(this.settings,'instrument')) outputs.push(this.toOutput(OPEN_INTEREST_TOTAL_KEY, total.name, 'open-interest:verified-perpetual-btc-venues', total.points.map(point => point.value), total.points, full));
    const nextIds = new Set(outputs.map(output => output.outputId));
    for (const outputId of this.publishedIds) if (!nextIds.has(outputId)) this.registry.releaseOutput(this.instanceId, outputId, 'The selected Open Interest venue was removed.');
    const changed = outputs.filter(output => !samePublishedOutput(this.registry.get(output.outputId), output));
    try {
      if (changed.length) { this.registry.publishMany(changed); this.outputPublications++; }
      this.publishedIds = nextIds;
    } catch (error) { this.registry.markUnavailable(this.instanceId, `Open Interest output publication failed: ${error instanceof Error ? error.message : String(error)}`); }
  }

  private toOutput(plotKey: string, title: string, sourceScope: string, values: (number | null)[], points: OpenInterestPoint[], full: boolean,unit:'BTC'|'USD'='BTC'): ChartNumericOutput {
    const outputId = numericOutputId(this.instanceId, plotKey), previous = this.registry.get(outputId);
    const resets: NumericResetSegment[] = [];
    for (const point of points) if (point.reset) pushReset(resets, point.time, 'Open Interest source epoch or observation gap');
    const firstAvailablePoint = points.find(point => point.value !== null);
    if (firstAvailablePoint && this.payload?.truncated) pushReset(resets, firstAvailablePoint.time, 'Raw open-interest history was truncated');
    if (firstAvailablePoint && (this.payload?.invalidRows ?? 0) > 0) pushReset(resets, firstAvailablePoint.time, 'Invalid raw open-interest rows were omitted');
    const available = values.some(value => value !== null);
    const quality = frameQuality(points);
    const timesChanged = Boolean(previous && (previous.times.length !== this.hostTimes.length || this.hostTimes.some((time, index) => previous.times[index] !== time)));
    const changedRange = { from: full || !previous || timesChanged || previous.values.length !== values.length ? 0 : firstChangedIndex(previous.values, values), to: values.length };
    return { kind: 'indicator-output', version: 1, instanceId: this.instanceId, outputId, plotKey,
      schemaId: numericOutputSchemaId(plotKey, unit), domain: 'chart-candles-v1', contextId: this.contextId, unit, title,
      revision: (previous?.revision ?? 0) + 1, contextRevision: this.contextRevision, available,
      times: this.hostTimes, values, quantity: 'level', marketScope: this.contextId, sourceScope,
      timestampConvention: 'candle-open', quality, resets, changedRange };
  }
}

function hostCandleEndMs(series:Series,candle:Candle){
 const aggregation=seriesAggregation(series);
 if(aggregation.kind==='time')return candle.aggregationEndMs??timeBucket(aggregation,candle.t).to;
 return candle.aggregationCloseMs??candle.t+duration[series.interval];
}

export function openInterestNumericPlotKey(id:'total'|OpenInterestDisplayVenue,instrument?:Listing|null){return instrument&&(id==='total'||id==='lighter')?`openInterestLighterMarket${instrument.native}${id==='total'?'Total':'Venue'}ReportedUsd`:id==='total'?OPEN_INTEREST_TOTAL_KEY:id==='lighter'?'openInterestLighterUnavailable':venueOutputKey(id);}
export function openInterestVenueLabel(venue: RawOpenInterestVenue) { return venueLabel(venue); }

function venueOutputKey(venue: RawOpenInterestVenue) {
  return venue === 'binance' ? 'openInterestBinancePerpetualBtc' : venue === 'hyperliquid' ? 'openInterestHyperliquidPerpetualBtc' : 'openInterestBybitPerpetualBtc';
}
function venueLabel(venue: RawOpenInterestVenue) { return venue === 'binance' ? 'Binance USD-M Perp' : venue === 'hyperliquid' ? 'Hyperliquid Perp' : 'Bybit Perp'; }
function maxNullable(values: (number | null)[]) { const usable = values.filter((value): value is number => value !== null); return usable.length ? Math.max(...usable) : null; }
function pushReset(resets: NumericResetSegment[], fromTime: number, reason: string) { if (!resets.some(reset => reset.fromTime === fromTime)) resets.push({ fromTime, reason }); }
function frameQuality(points: readonly OpenInterestPoint[]): ChartNumericOutput['quality'] {
  const available = points.some(point => point.value !== null);
  if (!available) return points.some(point => point.quality === 'stale') ? 'stale' : 'unavailable';
  return points.some(point => point.quality === 'partial' || point.quality === 'unavailable' || point.quality === 'stale') ? 'partial' : 'complete';
}
function firstChangedIndex(previous: readonly (number | null)[], next: readonly (number | null)[]) {
  for (let index = 0; index < next.length; index++) if (previous[index] !== next[index]) return index;
  return next.length;
}
function pointAtAxis(points: readonly OpenInterestPoint[], coordinate: number) {
  let low = 0, high = points.length;
  while (low < high) { const middle = (low + high) >>> 1; if (points[middle]!.axis < coordinate) low = middle + 1; else high = middle; }
  if (points[low]?.axis === coordinate) return points[low];
  return points[low - 1];
}
function samePublishedOutput(previous: ChartNumericOutput | undefined, next: ChartNumericOutput) {
  if (!previous || previous.title !== next.title || previous.contextId !== next.contextId || previous.contextRevision !== next.contextRevision
    || previous.unit !== next.unit || previous.available !== next.available || previous.quantity !== next.quantity || previous.marketScope !== next.marketScope
    || previous.sourceScope !== next.sourceScope || previous.timestampConvention !== next.timestampConvention || previous.quality !== next.quality
    || JSON.stringify(previous.resets) !== JSON.stringify(next.resets) || previous.times.length !== next.times.length || previous.values.length !== next.values.length) return false;
  for (let index = 0; index < next.times.length; index++) if (previous.times[index] !== next.times[index] || previous.values[index] !== next.values[index]) return false;
  return true;
}
