import {readHistoryJson,HISTORY_JSON_MAX_BYTES} from './history-json';
import {historyScheduler} from './history-scheduler';
import {indicatorPage,readIndicatorPage,readIndicatorPoll} from '../history/indicator-page';
import {positioningChartRow} from './net-positioning';
import type { NetPositioningEvent, NetPositioningFeedStatus, NetPositioningMethod, NetPositioningObservation, NetPositioningPayload, NetPositioningRequest, NetPositioningVenue } from './net-positioning';

const MAX_RANGE_MS = 4 * 60 * 60_000;
const REFRESH_MS = 5_000;
const OVERLAP_MS = 90_000;
const MAX_INTERVALS = 2_000;
type PositioningMethod = NetPositioningMethod;
type Venue = NetPositioningVenue;

interface Subscription { id: string; request: NetPositioningRequest }
interface CachedMethod {
  rows: Map<string, NetPositioningObservation>;
  feeds: Partial<Record<Venue, NetPositioningFeedStatus>>;
  unitVerification: NetPositioningPayload['unitVerification'];
  history: string;
  semantics: string;
  pendingIntervals: number;
  truncated: boolean;
  loaded: Set<Venue>;
  cursor: Partial<Record<Venue, number>>;
  lastFrom: number;
  lastTo: number;
}

/** One staging poller in the shared data worker. Identical chart requirements join one API read. */
export class StagingNetPositioningService {
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly cache = new Map<PositioningMethod, CachedMethod>();
  private readonly signatures = new Map<PositioningMethod, Map<string, string>>();
  private timer?: ReturnType<typeof setInterval>;
  private polling = false;
  private viewports=new Map<string,{from:number;to:number}>();
  private pages=new Map<string,NetPositioningPayload>();
  private completed=new Set<string>();
  private pageBytes=0;
  private pageSizes=new Map<string,number>();
  private historyTimer?:ReturnType<typeof setTimeout>;
  private activeAbort?:AbortController;
  private activeRange?:{method:PositioningMethod;venues:Venue[];from:number;to:number};
  private releaseUnusedHistory(){const job=this.activeRange;if(!job)return;const useful=[...this.viewports].some(([id,r])=>{const sub=this.subscriptions.get(id);return sub?.request.methods.includes(job.method)&&JSON.stringify(sub.request.venues)===JSON.stringify(job.venues)&&r.from<job.to&&r.to>job.from;});if(!useful)this.activeAbort?.abort();}
  private liveAbort?:AbortController;
  private lastLive=-Infinity;
  private retryAt=0;
  viewport(id:string,from:number,to:number){
    if(this.dead||!this.enabled||!this.subscriptions.has(id)||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from>=to)return;
    const step=3*60*60_000,end=Math.ceil(Math.min(to,this.now())/step)*step,start=Math.floor(Math.max(from,this.now()-7*86400000)/step)*step;
    if(start>=end){this.viewports.delete(id);this.releaseUnusedHistory();this.errorFor(id,this.subscriptions.get(id)!.request.methods,'Positioning history is limited to the last seven days of collected observations.');return;}
    const prior=this.viewports.get(id);if(prior?.from===start&&prior.to===end)return;
    this.completed.clear();
    this.viewports.set(id,{from:start,to:end});this.releaseUnusedHistory();
    const wanted=this.subscriptions.get(id)!.request;
    for(const payload of this.pages.values())if(wanted.methods.includes(payload.method)&&JSON.stringify(wanted.venues)===JSON.stringify(payload.venues)&&payload.from<end&&payload.to>start)this.emit({type:'net-positioning-patch',ids:[id],payload,intervals:payload.intervals});
    this.queuePoll();
  }
  private async historyPage(){
    const step=3*60*60_000;
    const now=this.now();
    const jobs=new Map<string,{id:string;sub:Subscription;method:PositioningMethod;from:number;to:number;key:string}>();
    for(const [id,view]of this.viewports){const sub=this.subscriptions.get(id);if(!sub)continue;
      for(const method of sub.request.methods){
        for(let to=Math.ceil(view.to/step)*step;to>view.from;to-=step){
          const from=to-step;if(to>now||from>=now-MAX_RANGE_MS)continue;
          const key=JSON.stringify([method,sub.request.venues,from,to]);
          if(this.pages.has(key)||this.completed.has(key)||jobs.has(key))continue;
          jobs.set(key,{id,sub,method,from,to,key});
        }
      }
    }
    const job=[...jobs.values()].sort((a,b)=>b.to-a.to||b.from-a.from||a.method.localeCompare(b.method)||a.sub.request.venues.join(',').localeCompare(b.sub.request.venues.join(','))||a.id.localeCompare(b.id))[0];
    if(!job)return false;
    const {sub,method,from,to,key}=job;
    this.activeRange={method,venues:sub.request.venues,from,to};let expired=false;
    const abort=this.activeAbort=new AbortController(),timer=setTimeout(()=>{expired=true;abort.abort();},12000);
    try{
      const params=new URLSearchParams({from:String(from),to:String(to),method,venues:sub.request.venues.join(',')});this.stats.requests++;
      const url=`/market-data/v1/net-positioning?${params}`;
      const {payload:body}=await historyScheduler.read(url,'positioning',abort.signal,async signal=>{
        const response=await readIndicatorPage(()=>this.request(url,{signal}),signal);
        return readHistoryJson(response,signal,HISTORY_JSON_MAX_BYTES,value=>value);
      });
      if(abort.signal.aborted){if(expired)throw Error('Positioning history request timed out; retaining data and retrying.');return true;}
      const payload=parsePayload(body,method,sub.request.venues,from,to);
      if(!isRecord(body)||!Array.isArray(body.intervals)||body.intervals.length!==payload.intervals.length||payload.intervals.length>MAX_INTERVALS)throw Error('Positioning history contains invalid observations or exceeds its page limit.');
      if(payload.intervals.some(row=>!sub.request.venues.includes(row.venue)||row.endTimeMs<from||row.endTimeMs>=to||row.market!=='perpetual'))throw Error('Positioning history returned a mismatched interval or source.');
      if(payload.truncated)throw Error('Positioning history page exceeded coverage capacity; retained data is incomplete.');
      if(this.dead||!this.enabled)return;
      for(const venue of sub.request.venues){
        const page=indicatorPage({product:'positioning',venue,method,assurance:'inferred',clock:'observed'},
          {from,to},payload.intervals.filter(row=>row.venue===venue),row=>row.endTimeMs,undefined);
        if(page.rows.some(row=>row.nativeSymbol!==page.source.instrument||row.attributionTimeMs!==row.endTimeMs))
          throw Error('Positioning history source or attribution mismatch');
      }
      payload.intervals=payload.intervals.map(positioningChartRow);
      this.stats.rowsReceived+=payload.intervals.length;
      this.completed.add(key);while(this.completed.size>256)this.completed.delete(this.completed.values().next().value!);
      const size=JSON.stringify(payload).length*2;this.pageBytes+=size-(this.pageSizes.get(key)??0);this.pageSizes.set(key,size);this.pages.set(key,payload);
      while(this.pages.size>128||this.pageBytes>32*1024*1024){const first=this.pages.keys().next().value!;this.pageBytes-=this.pageSizes.get(first)!;this.pageSizes.delete(first);this.pages.delete(first);}
      for(const [consumer,range]of this.viewports){const wanted=this.subscriptions.get(consumer);if(wanted?.request.methods.includes(method)&&JSON.stringify(wanted.request.venues)===JSON.stringify(sub.request.venues)&&range.from<to&&range.to>from)this.emit({type:'net-positioning-patch',ids:[consumer],payload,intervals:payload.intervals});}
      return true;
    }catch(error){if(abort.signal.aborted&&!expired)return true;throw error;}finally{clearTimeout(timer);if(this.activeAbort===abort){this.activeAbort=undefined;this.activeRange=undefined;}}
  }
  private pollQueued = false;
  private dead = false;
  private enabled: boolean;
  readonly stats = { requests: 0, rowsReceived: 0, rowsChanged: 0, snapshots: 0, patches: 0, errors: 0, subscribers: 0, cachedIntervals: 0, lastPollMs: 0 };

  constructor(
    private readonly emit: (event: NetPositioningEvent) => void,
    enabled: boolean,
    private readonly request: typeof fetch = (...args) => fetch(...args),
    private readonly now: () => number = Date.now,
  ) {
    this.enabled = enabled;
  }

  subscribe(id: string, request: NetPositioningRequest) {
    if(!this.subscriptions.has(id)&&this.subscriptions.size>=8){this.errorFor(id,request.methods,'Positioning chart capacity reached; close an unused chart.');return;}
    this.subscriptions.set(id, { id, request: normalizeRequest(request) });
    this.stats.subscribers = this.subscriptions.size;
    if (!this.enabled) {
      this.errorFor(id, request.methods, 'Net positioning is available from the staging recorder; no fixture or exchange-data fallback is used.');
      return;
    }
    this.sendSnapshots(id);
    this.ensurePolling();
    this.queuePoll();
  }

  unsubscribe(id: string) {
    this.viewports.delete(id);
    this.subscriptions.delete(id);this.releaseUnusedHistory();
    this.stats.subscribers = this.subscriptions.size;
    if (!this.subscriptions.size) {
      this.liveAbort?.abort();this.activeAbort?.abort();clearTimeout(this.historyTimer);
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) {
      this.liveAbort?.abort();this.activeAbort?.abort();clearTimeout(this.historyTimer);
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined;
      for (const sub of this.subscriptions.values()) this.errorFor(sub.id, sub.request.methods, 'Development fixtures are selected; net-positioning history remains disabled.');
    } else if (this.subscriptions.size) {
      this.ensurePolling(); this.queuePoll();
    }
  }

  private ensurePolling() {
    if (!this.enabled || this.dead || !this.subscriptions.size || this.timer) return;
    this.timer = setInterval(() => { void this.poll(); }, REFRESH_MS);
  }

  private queuePoll() {
    if (!this.enabled || this.dead || this.pollQueued || !this.subscriptions.size) return;
    this.pollQueued = true;
    queueMicrotask(() => { this.pollQueued = false; void this.poll(); });
  }

  private async poll() {
    if (!this.enabled || this.dead || this.polling || !this.subscriptions.size) return;
    this.polling = true;
    let moreHistory=false;
    const started = this.now();
    const pollTo = this.now();
    if(pollTo<this.retryAt){this.polling=false;return;}
    try {
      if(pollTo-this.lastLive>=REFRESH_MS){
      const live=this.liveAbort=new AbortController();
      this.lastLive=pollTo;
      const wanted = new Map<PositioningMethod, Set<Venue>>();
      for (const sub of this.subscriptions.values()) for (const method of sub.request.methods) {
        let venues = wanted.get(method); if (!venues) wanted.set(method, venues = new Set());
        for (const venue of sub.request.venues) venues.add(venue);
      }
      for (const [method, requestedVenues] of wanted) {
        if (!requestedVenues.size) continue;
        const cache = this.methodCache(method), groups = new Map<number, Venue[]>();
        for (const venue of requestedVenues) {
          const from = cache.loaded.has(venue)
            ? Math.max(pollTo - MAX_RANGE_MS, (cache.cursor[venue] ?? pollTo) - OVERLAP_MS)
            : pollTo - MAX_RANGE_MS;
          const group = groups.get(from) ?? []; group.push(venue); groups.set(from, group);
        }
        for (const [from, venues] of groups) {
          try { await this.read(method, venues, from, pollTo,live.signal);
            if(live.signal.aborted)return; }
          catch (error) { if(live.signal.aborted||this.dead||!this.enabled)return;this.stats.errors++; this.retryAt=this.now()+30000;this.errorForMethod(method, 'Positioning data is busy or unavailable; retaining observations and retrying.');return; }
        }
      }
      }
      moreHistory=await this.historyPage()??false;
    } catch(error){this.retryAt=this.now()+30000;for(const sub of this.subscriptions.values())this.errorFor(sub.id,sub.request.methods,errorText(error));
    } finally {
      const cancelled=this.liveAbort?.signal.aborted;
      this.liveAbort=undefined;
      if(cancelled){this.lastLive=-Infinity;this.queuePoll();}
      clearTimeout(this.historyTimer);if(!this.dead&&this.enabled&&this.viewports.size&&moreHistory)this.historyTimer=setTimeout(()=>this.queuePoll(),50);
      this.stats.lastPollMs = Math.max(0, this.now() - started);
      this.stats.cachedIntervals = [...this.cache.values()].reduce((total, item) => total + item.rows.size, 0);
      this.polling = false;
    }
  }

  private async read(method: PositioningMethod, venues: Venue[], from: number, to: number, owner:AbortSignal) {
    const params = new URLSearchParams({ from: String(from), to: String(to), method, venues: venues.join(',') });
    const signal=AbortSignal.any([owner,AbortSignal.timeout(12_000)]);
    const response=await readIndicatorPoll(()=>{
      this.stats.requests++;
      return this.request(`/market-data/v1/net-positioning?${params}`,{signal});
    },signal,'direct');
    let body: unknown;
    try { body = await response.json(); } catch { throw new Error(`Net-positioning HTTP ${response.status} returned invalid JSON`); }
    if (!response.ok) throw new Error(isRecord(body) && typeof body.error === 'string' ? body.error : `Net-positioning HTTP ${response.status}`);
    if(owner.aborted||this.dead||!this.enabled)return;
    const payload = parsePayload(body, method, venues, from, to);
    const changed = this.merge(method, payload, from, to);
    this.stats.rowsReceived += payload.intervals.length;
    this.stats.rowsChanged += changed.length;
    const listeners = [...this.subscriptions.values()].filter(sub => sub.request.methods.includes(method) && sub.request.venues.some(venue => venues.includes(venue)));
    const groups = new Map<string, Subscription[]>();
    for (const sub of listeners) {
      // Every client callback sees the full method/venue union it requested,
      // even when a first load or cursor groups those venues into separate HTTP ranges.
      const key = sub.request.venues.join(','); const group = groups.get(key) ?? [];
      group.push(sub); groups.set(key, group);
    }
    for (const [venueKey, group] of groups) {
      const selectedVenues = venueKey.split(',') as Venue[];
      const unionPayload = this.snapshotPayload(method, selectedVenues, from, to);
      const filteredPayload = filterPayload(unionPayload, selectedVenues);
      const selectedChanged = changed.filter(row => selectedVenues.includes(row.venue));
      this.emit({ type: 'net-positioning-patch', ids: group.map(sub => sub.id), payload: filteredPayload, intervals: selectedChanged });
      this.stats.patches++;
    }
  }

  private merge(method: PositioningMethod, payload: NetPositioningPayload, from: number, to: number) {
    const cache = this.methodCache(method), signatures = this.signatures.get(method)!;
    const changed: NetPositioningObservation[] = [];
    for (const row of payload.intervals) {
      if (!payload.venues.includes(row.venue) || row.method !== method || !Number.isSafeInteger(row.endTimeMs)) continue;
      const key = `${row.venue}:${row.endTimeMs}`, signature = rowSignature(row);
      const previous = cache.rows.get(key);
      if (previous && row.version < previous.version) continue;
      if (signatures.get(key) === signature) continue;
      signatures.set(key, signature); cache.rows.set(key, row); changed.push(row);
    }
    const cutoff = to - MAX_RANGE_MS;
    for (const [key, row] of cache.rows) if (row.endTimeMs < cutoff) { cache.rows.delete(key); signatures.delete(key); }
    while (cache.rows.size > MAX_INTERVALS) {
      const first = cache.rows.keys().next().value as string | undefined;
      if (!first) break;
      cache.rows.delete(first); signatures.delete(first);
    }
    cache.feeds = { ...cache.feeds, ...payload.feeds };
    cache.unitVerification = { ...cache.unitVerification, ...payload.unitVerification };
    cache.history = payload.history; cache.semantics = payload.semantics; cache.pendingIntervals = payload.pendingIntervals;
    cache.truncated = payload.truncated; cache.lastFrom = Math.min(cache.lastFrom || from, from); cache.lastTo = to;
    for (const venue of payload.venues) { cache.loaded.add(venue); cache.cursor[venue] = to; }
    return changed;
  }

  private methodCache(method: PositioningMethod): CachedMethod {
    let value = this.cache.get(method);
    if (!value) {
      value = { rows: new Map(), feeds: {}, unitVerification: {}, history: 'Observed intervals only; no pre-collection interpolation.', semantics: 'estimated-side-activity-from-observed-open-interest', pendingIntervals: 0, truncated: false, loaded: new Set(), cursor: {}, lastFrom: 0, lastTo: 0 };
      this.cache.set(method, value); this.signatures.set(method, new Map());
    }
    return value;
  }

  private snapshotPayload(method: PositioningMethod, venues: Venue[], from: number, to: number): NetPositioningPayload {
    const cache = this.methodCache(method);
    return { version: 1, method, market: 'perpetual', nativeSymbol: 'BTC', units: 'BTC', unitVerification: cache.unitVerification,
      from: Math.max(from, to - MAX_RANGE_MS), to, venues, intervals: [...cache.rows.values()].sort((a, b) => a.endTimeMs - b.endTimeMs || venueOrder(a.venue) - venueOrder(b.venue)),
      truncated: cache.truncated, feeds: cache.feeds, pendingIntervals: cache.pendingIntervals, history: cache.history, semantics: cache.semantics };
  }

  private sendSnapshots(id: string) {
    const sub = this.subscriptions.get(id); if (!sub) return;
    const now = this.now();
    for (const method of sub.request.methods) {
      const cache = this.cache.get(method); if (!cache) continue;
      const payload = filterPayload(this.snapshotPayload(method, sub.request.venues, now - MAX_RANGE_MS, now), sub.request.venues);
      this.emit({ type: 'net-positioning-snapshot', ids: [id], payload }); this.stats.snapshots++;
    }
  }

  private errorFor(id: string, methods: readonly PositioningMethod[], message: string) {
    for (const method of methods) this.emit({ type: 'net-positioning-error', ids: [id], method, message, at: this.now() });
  }

  private errorForMethod(method: PositioningMethod, message: string) {
    for (const sub of this.subscriptions.values()) if (sub.request.methods.includes(method)) {
      this.emit({ type: 'net-positioning-error', ids: [sub.id], method, message, at: this.now() });
    }
  }

  diagnostics() { return { ...this.stats, historyPages:this.pages.size,historyBytes:this.pageBytes,viewports:this.viewports.size,activeHistory:Boolean(this.activeAbort),retryAt:this.retryAt, cache: [...this.cache].map(([method, item]) => ({ method, intervals: item.rows.size, venues: [...item.loaded] })) }; }
  dispose() { this.dead = true;this.liveAbort?.abort();this.activeAbort?.abort();clearTimeout(this.historyTimer);this.pages.clear();this.pageSizes.clear();this.pageBytes=0;this.completed.clear();this.viewports.clear(); if (this.timer) clearInterval(this.timer); this.timer = undefined; this.subscriptions.clear(); this.cache.clear(); this.signatures.clear(); }
}

function normalizeRequest(request: NetPositioningRequest): NetPositioningRequest {
  const methods = [...new Set((Array.isArray(request.methods) ? request.methods : []).filter(isMethod))].slice(0, 2);
  const venues = [...new Set((Array.isArray(request.venues) ? request.venues : []).filter(isVenue))].slice(0, 3);
  return { methods:methods.sort(), venues:venues.sort((a,b)=>venueOrder(a)-venueOrder(b)) };
}

function isMethod(value: unknown): value is PositioningMethod { return value === 'price-oi' || value === 'aggressor-flow-oi'; }
function isVenue(value: unknown): value is Venue { return value === 'binance' || value === 'hyperliquid' || value === 'bybit'; }
function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === 'object' && !Array.isArray(value)); }
function errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
function venueOrder(venue: Venue) { return venue === 'binance' ? 0 : venue === 'hyperliquid' ? 1 : 2; }
function rowSignature(row: NetPositioningObservation) {
  return [row.version, row.status, row.reason ?? '', row.oiDeltaBtcDecimal ?? '', row.netLongsBtcDecimal ?? '', row.netShortsBtcDecimal ?? '', row.unclassifiedBtcDecimal ?? '', row.direction ?? '', row.resolutionMs ?? '', row.qualityFlags.join(','), JSON.stringify(row.provenance)].join('|');
}

function parsePayload(value: unknown, method: PositioningMethod, venues: Venue[], from: number, to: number): NetPositioningPayload {
  if (!isRecord(value) || value.version !== 1 || value.method !== method || !Array.isArray(value.intervals) || !isRecord(value.feeds)) throw new Error('Net-positioning response did not match version 1');
  const validRows = value.intervals.filter((row): row is NetPositioningObservation => isRecord(row) && row.method === method && isVenue(row.venue)
    && (row.status === 'available' || row.status === 'unavailable') && Number.isSafeInteger(row.startTimeMs) && Number.isSafeInteger(row.endTimeMs)
    && Number.isSafeInteger(row.attributionTimeMs) && isRecord(row.provenance) && row.units === 'BTC');
  const unitVerification = isRecord(value.unitVerification) ? value.unitVerification as NetPositioningPayload['unitVerification'] : {};
  const feeds: NetPositioningPayload['feeds'] = {};
  for (const venue of venues) if (isRecord(value.feeds[venue])) feeds[venue] = value.feeds[venue] as NetPositioningFeedStatus;
  return { version: 1, method, market: 'perpetual', nativeSymbol: 'BTC', units: 'BTC', unitVerification,
    from: Number.isSafeInteger(value.from) ? value.from as number : from, to: Number.isSafeInteger(value.to) ? value.to as number : to,
    venues, intervals: validRows, truncated: value.truncated === true, feeds,
    pendingIntervals: Number.isSafeInteger(value.pendingIntervals) ? value.pendingIntervals as number : 0,
    history: typeof value.history === 'string' ? value.history : 'Observed intervals only; no pre-collection interpolation.',
    semantics: typeof value.semantics === 'string' ? value.semantics : 'estimated-side-activity-from-observed-open-interest' };
}

function filterPayload(payload: NetPositioningPayload, venues: readonly Venue[]): NetPositioningPayload {
  const allowed = new Set(venues);
  return { ...payload, venues: payload.venues.filter(venue => allowed.has(venue)), intervals: payload.intervals.filter(row => allowed.has(row.venue)),
    feeds: Object.fromEntries(Object.entries(payload.feeds).filter(([venue]) => allowed.has(venue as Venue))),
    unitVerification: Object.fromEntries(Object.entries(payload.unitVerification).filter(([venue]) => allowed.has(venue as Venue))) };
}
