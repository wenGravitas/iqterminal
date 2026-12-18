import {readIndicatorPoll} from '../history/indicator-page';
import {
  RAW_OPEN_INTEREST_MAX_RANGE_MS,
  RAW_OPEN_INTEREST_VENUES,
  RawOpenInterestHistory,
  compatibleRawOpenInterestVenues,
  validateRawOpenInterestPayload,
  type RawOpenInterestEvent,
  type RawOpenInterestPayload,
  type RawOpenInterestRequest,
  type RawOpenInterestVenue,
} from './raw-open-interest';
import {validListing} from '../market-identity';
import {NativeOpenInterestService,type SharedOiObservation} from './native-open-interest-service';

const REFRESH_MS = 10_000;
interface Subscription { id: string; request: RawOpenInterestRequest }

/** One shared worker poller and bounded raw history for all chart-level Open Interest consumers. */
export class StagingRawOpenInterestService {
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly history = new RawOpenInterestHistory<SharedOiObservation>();
  private readonly native?:NativeOpenInterestService;
  private timer?: ReturnType<typeof setInterval>;
  private polling = false;
  private queuedPoll?: ReturnType<typeof setTimeout>;
  private pollAgain = false;
  private inFlight?: AbortController;
  private dead = false;
  private enabled: boolean;
  private fixtureSelected = false;
  private metadata?: RawOpenInterestPayload;
  private readonly sentSnapshots = new Set<string>();
  readonly stats = { requests: 0, rowsReceived: 0, rowsChanged: 0, snapshots: 0, patches: 0, errors: 0, subscribers: 0, lastPollMs: 0 };

  constructor(private readonly emit: (event: RawOpenInterestEvent) => void, enabled: boolean,
    private readonly request: typeof fetch = (...args) => fetch(...args), private readonly now: () => number = Date.now,native?:{provider:ConstructorParameters<typeof NativeOpenInterestService>[0];stream:ConstructorParameters<typeof NativeOpenInterestService>[1]}) {
    this.enabled = enabled;this.native=native?new NativeOpenInterestService(native.provider,native.stream,this.history,event=>this.emit(event),now):undefined;
  }

  subscribe(id: string, request: RawOpenInterestRequest) {
    if(this.dead)return;if(this.subscriptions.has(id))this.unsubscribe(id);
    if(Object.hasOwn(request,'instrument')){
      if(this.subscriptions.size>=32){this.errorFor(id,'Open Interest consumer capacity reached.');return;}
      const instrument=validListing(request.instrument)?{...request.instrument}:null;
      this.subscriptions.set(id,{id,request:{venues:[],instrument}});this.stats.subscribers=this.subscriptions.size;
      if(!instrument)this.errorFor(id,'Native OI instrument identity is invalid; select a supported perpetual market.');
      else if(this.fixtureSelected)this.errorFor(id,'Native OI public data is unavailable in explicit fixtures.');
      else if(!this.native)this.errorFor(id,'Native OI is unsupported by this worker build.');
      else this.native.subscribe(id,instrument);return;
    }
    const venues = compatibleRawOpenInterestVenues(request.venues);
    this.subscriptions.set(id, { id, request: { venues } });
    this.stats.subscribers = this.subscriptions.size;
    if (this.fixtureSelected) {
      if (this.metadata) this.sendSnapshot(id);
      else this.errorFor(id, 'An explicit development Open Interest payload has not been supplied.');
      return;
    }
    if (!this.enabled) {
      this.errorFor(id, 'Raw open interest is available from the verified perpetual recorder; no fixture or exchange-data fallback is used.');
      return;
    }
    this.sendSnapshot(id);
    this.ensurePolling();
    this.queuePoll();
  }

  unsubscribe(id: string) {
    const legacy=this.subscriptions.has(id)&&!Object.hasOwn(this.subscriptions.get(id)!.request,'instrument');
    this.subscriptions.delete(id); this.sentSnapshots.delete(id);this.native?.unsubscribe(id);
    this.stats.subscribers = this.subscriptions.size;
    if (!this.legacy().length) {
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined;
      this.cancelPoll();
      this.pollAgain = false;
    } else if(legacy)this.pollAgain = true;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) {
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined; this.sentSnapshots.clear(); this.history.clear(RAW_OPEN_INTEREST_VENUES); this.metadata = undefined;
      this.pollAgain = false; this.cancelPoll();
      for (const sub of this.legacy()) this.errorFor(sub.id, 'Development fixtures are selected; raw open-interest history remains disabled.');
    } else if (this.legacy().length) { this.ensurePolling(); this.queuePoll(); }
  }

  setFixtureSelected(selected: boolean) {
    this.fixtureSelected = selected;if(selected)this.native?.setEnabled(false);
    if (selected) {
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined; this.cancelPoll(); this.pollAgain = false;
      this.history.clear(); this.metadata = undefined; this.sentSnapshots.clear();
      for (const sub of this.legacy()) this.errorFor(sub.id, 'An explicit development Open Interest payload has not been supplied.');
    } else {
      this.history.clear(); this.metadata = undefined; this.sentSnapshots.clear();
      this.native?.setEnabled(true);
      for(const sub of this.subscriptions.values())if(sub.request.instrument)this.native?.subscribe(sub.id,sub.request.instrument);
      if (this.legacy().length) { this.ensurePolling(); this.queuePoll(); }
    }
  }

  setFixture(payload: RawOpenInterestPayload) {
    if (!this.fixtureSelected || this.dead) return false;
    const venues = compatibleRawOpenInterestVenues(payload.venues);
    const validated = validateRawOpenInterestPayload(payload, venues, payload.from, payload.to);
    this.history.clear(); this.history.merge(validated); this.metadata = validated; this.sentSnapshots.clear();
    for (const sub of this.legacy()) this.sendSnapshot(sub.id);
    return true;
  }

  private legacy(){return [...this.subscriptions.values()].filter(sub=>!Object.hasOwn(sub.request,'instrument'));}
  nativeAck(id:string,generation:number,batch:number){this.native?.ack(id,generation,batch);}
  retryNative(id:string){this.native?.retry(id);}
  catalogueUpdated(){this.native?.catalogueUpdated();}
  private ensurePolling() {
    if (!this.enabled || this.fixtureSelected || this.dead || !this.legacy().length || this.timer) return;
    this.timer = setInterval(() => { void this.poll(); }, REFRESH_MS);
  }

  private cancelPoll() {
    clearTimeout(this.queuedPoll);
    this.queuedPoll=undefined;
    this.inFlight?.abort();
  }

  private queuePoll() {
    if (!this.enabled || this.fixtureSelected || this.dead || this.queuedPoll!==undefined || !this.legacy().length) return;
    if (this.polling) { this.pollAgain = true; return; }
    // Workspace mounting can replace the subscription across several worker
    // messages. Collect the final venue union before starting recorder work.
    this.queuedPoll=setTimeout(()=>{this.queuedPoll=undefined;void this.poll();},16);
  }

  private async poll() {
    if (!this.enabled || this.fixtureSelected || this.dead || this.polling || !this.legacy().length) return;
    this.polling = true; this.pollAgain = false;
    const started = this.now(), to = this.now(), from = Math.max(1, to - RAW_OPEN_INTEREST_MAX_RANGE_MS);
    const controller = new AbortController(); this.inFlight = controller;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 12_000);
    try {
      const venues = compatibleRawOpenInterestVenues([...new Set(this.legacy().flatMap(sub => sub.request.venues))]);
      if (!venues.length) return;
      const params = new URLSearchParams({ from: String(from), to: String(to), venues: venues.join(','), market: 'perpetual' });
      const response=await readIndicatorPoll(()=>{
        this.stats.requests++;
        return this.request(`/market-data/v1/raw-open-interest?${params}`,{signal:controller.signal});
      },controller.signal,'direct');
      if (controller.signal.aborted || this.dead || !this.enabled || this.fixtureSelected || !this.legacy().length) return;
      let body: unknown;
      try { body = await response.json(); } catch { throw new Error(`Raw open-interest HTTP ${response.status} returned invalid JSON`); }
      if (controller.signal.aborted || this.dead || !this.enabled || this.fixtureSelected || !this.legacy().length) return;
      if (!response.ok) throw new Error(isRecord(body) && typeof body.error === 'string' ? body.error : `Raw open-interest HTTP ${response.status}`);
      const payload = validateRawOpenInterestPayload(body, venues, from, to);
      const changed = this.history.merge(payload);
      this.metadata = payload;
      this.stats.rowsReceived += payload.observations.length; this.stats.rowsChanged += changed.length;
      for (const sub of this.legacy()) {
        if (!this.sentSnapshots.has(sub.id)) { this.sendSnapshot(sub.id); continue; }
        const selected = changed.filter((row):row is RawOpenInterestPayload['observations'][number]=>row.venue!=='lighter'&&sub.request.venues.includes(row.venue));
        const next = this.payloadFor(sub.request.venues, from, to, []);
        const event: Extract<RawOpenInterestEvent, { type: 'raw-open-interest-patch' }> = {
          type: 'raw-open-interest-patch', ids: [sub.id], payload: { ...next, observations: selected, removeBefore: from },
        };
        this.emit(event); this.stats.patches++;
      }
    } catch (error) {
      if (controller.signal.aborted && !timedOut || this.dead || !this.enabled || this.fixtureSelected || !this.legacy().length) return;
      this.stats.errors++;
      const message = timedOut ? 'Raw open-interest request timed out.' : errorText(error);
      for (const sub of this.legacy()) this.errorFor(sub.id, message);
    } finally {
      clearTimeout(timeout);
      if (this.inFlight === controller) this.inFlight = undefined;
      this.stats.lastPollMs = Math.max(0, this.now() - started); this.polling = false;
      if (this.pollAgain && this.legacy().length && this.enabled && !this.fixtureSelected && !this.dead) this.queuePoll();
    }
  }

  private payloadFor(venues: readonly RawOpenInterestVenue[], from: number, to: number, observations: RawOpenInterestPayload['observations']): RawOpenInterestPayload {
    const metadata = this.metadata;
    if (!metadata) throw new Error('Raw open-interest metadata is unavailable.');
    const selected = new Set(venues);
    return { ...metadata, from, to, venues: [...venues], observations,
      conflicts: this.history.conflicts(venues, from, to).filter(row=>row.venue!=='lighter'),truncated:metadata.truncated||this.history.diagnostics().evictions>0,
      unitVerification: Object.fromEntries(Object.entries(metadata.unitVerification).filter(([venue]) => selected.has(venue as RawOpenInterestVenue))),
      feeds: Object.fromEntries(Object.entries(metadata.feeds).filter(([venue]) => selected.has(venue as RawOpenInterestVenue))) };
  }

  private sendSnapshot(id: string) {
    const sub = this.subscriptions.get(id), metadata = this.metadata;
    if (!sub || !metadata || this.sentSnapshots.has(id)) return;
    const from = Math.max(1, metadata.to - RAW_OPEN_INTEREST_MAX_RANGE_MS);
    const observations = this.history.snapshot(sub.request.venues, from, metadata.to).filter((row):row is RawOpenInterestPayload['observations'][number]=>row.venue!=='lighter');
    this.emit({ type: 'raw-open-interest-snapshot', ids: [id], payload: this.payloadFor(sub.request.venues, from, metadata.to, observations), context: this.fixtureSelected ? 'fixture' : 'recorder', ...(this.fixtureSelected ? { reset: true as const } : {}) });
    this.sentSnapshots.add(id); this.stats.snapshots++;
  }

  private errorFor(id: string, message: string) {
    this.emit({ type: 'raw-open-interest-error', ids: [id], message, at: this.now() });
  }

  diagnostics() { return { ...this.stats, fixtureSelected: this.fixtureSelected, history: this.history.diagnostics(), cacheVenues: this.metadata?.venues ?? [],native:this.native?.diagnostics() }; }
  dispose() { this.dead = true;this.native?.dispose(); this.cancelPoll(); if (this.timer) clearInterval(this.timer); this.timer = undefined; this.subscriptions.clear(); this.sentSnapshots.clear(); this.history.clear(); }
}

function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === 'object' && !Array.isArray(value)); }
function errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
