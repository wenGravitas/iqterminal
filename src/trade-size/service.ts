import { historyScheduler } from '../feed/history-scheduler';
import type { ExecutionFeed } from '../feed/bybit-service';
import type { Series } from '../feed/protocol';
import type { Listing } from '../market-identity';
import { TSIZE_MAX_MINUTES, TSIZE_MINUTE, tsizeBoundaries, tsizeDecimal, tsizeTotals, type TSizeCoverage, type TSizeExecution, type TSizeGap, type TSizeMinute, type TSizePage } from './core';
import type { TSizeBatch, TSizeCommand, TSizeInfo, TSizeRequest } from './protocol';
import { TSizeSession } from './session';
import { tsizeListing, tsizeSource } from './source';
const PAGE_MS = 3_600_000, CACHE_BYTES = 16 * 1024 * 1024, MAX_PROFILES = 4;
interface Page { from: number; to: number; revision: string; rows: Map<number, TSizeMinute>; coverage: TSizeCoverage; fetchedAt: number; bytes: number }
interface Subscriber { id: string; profile: Profile; generation: number; inFlight?: number; snapshot: boolean; pages: Set<number>; minutes: Set<number>; dirty: boolean; viewport: { from: number; to: number } }
interface Profile {
  key: string; series: Series; instrument: Listing; boundaries: string[]; source: ReturnType<typeof tsizeSource>;
  subscribers: Set<string>; pages: Map<number, Page>; session?: TSizeSession; release?: () => void;
  busy?: { abort: AbortController; from: number }; nextRead: number; lastUsed: number;
  status: TSizeInfo['state']; message: string; lastObserved: number; interrupted: number; blocked: boolean;
  failures: number; failedPages: Map<number, number>;
}
export interface TSizeTransport {
  now(): number;
  read(instrument: Listing, boundaries: readonly string[], from: number, to: number, revision: string | undefined, signal: AbortSignal): Promise<TSizePage | null>;
  native(instrument: Listing, series: Series): ExecutionFeed | undefined;
}
export async function readTSizePage(instrument: Listing, boundaries: readonly string[], from: number, to: number, revision: string | undefined, signal: AbortSignal): Promise<TSizePage | null> {
  const params = new URLSearchParams({ venue: instrument.venue, market: instrument.product, native: instrument.native, boundaries: boundaries.join(','), from: String(from), to: String(to) });
  const key = `trade-size:${instrument.id}:${boundaries.join(',')}:${from}:${to}:${revision ?? ''}`;
  return historyScheduler.read(key, 'trade-size', signal, async caller => {
    const response = await fetch(`/market-data/v1/trade-size?${params}`, { signal: AbortSignal.any([caller, AbortSignal.timeout(12000)]), headers: revision ? { 'If-None-Match': `"${revision}"` } : {} });
    if (response.status === 304) return null;
    if (!response.ok) throw Error(response.status === 400 ? 'Trade Size history is unavailable for this market or classification.' : 'Trade Size history is temporarily unavailable. Retry or narrow the view.');
    const chunks: Uint8Array[] = []; let size = 0;
    for await (const chunk of response.body as any) { size += chunk.length; if (size > 2 * 1024 * 1024) throw Error('Trade Size history response capacity exceeded.'); chunks.push(chunk); }
    const joined = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(joined)) as TSizePage;
  }, from <= Date.now() && to > Date.now() ? 0 : 1);
}
/** Worker-owned shared matrices, one bounded historical task per classification.
 * Rendering controls never enter this owner or its cache identity. */
export class TSizeService {
  private profiles = new Map<string, Profile>(); private subscribers = new Map<string, Subscriber>();
  private sequence = 0; private batch = 0; private timer?: ReturnType<typeof setInterval>; private fixture = false; private online = true; private dead = false;
  readonly metrics = { requests: 0, notModified: 0, pages: 0, emitted: 0, evictedPages: 0, failures: 0 };
  constructor(private emit: (event: TSizeBatch) => void, private transport: TSizeTransport) {}
  command(command: TSizeCommand) {
    if (command.type === 'trade-size-subscribe') this.subscribe(command.id, command.request);
    else if (command.type === 'trade-size-unsubscribe') this.unsubscribe(command.id);
    else if (command.type === 'trade-size-viewport') this.viewport(command.id, command.from, command.to);
    else if (command.type === 'trade-size-ack') { const s = this.subscribers.get(command.id); if (s?.generation === command.generation && s.inFlight === command.batchId) { s.inFlight = undefined; this.flush(s); } }
    else if (command.type === 'trade-size-retry') { const p = this.subscribers.get(command.id)?.profile; if (p) { if (p.blocked && p.source.kind !== 'unsupported' && (this.profiles.has(p.key) || this.profiles.size < MAX_PROFILES)) { p.blocked = false; this.profiles.set(p.key, p); if (p.source.kind === 'session' && !p.release) this.bind(p, p.series); } if (p.source.kind === 'session' && !this.fixture) this.transport.native(p.instrument, p.series)?.retry?.(); p.nextRead = 0; p.failures = 0; p.failedPages.clear(); p.message = p.source.reason; this.changed(p); void this.tick(); } }
    else if (command.type === 'trade-size-fixture' && this.fixture) for (const p of this.profiles.values()) if (p.instrument.id === command.instrument.id && p.subscribers.size) this.ingest(p, command.records);
  }
  subscribe(id: string, request: TSizeRequest) {
    this.unsubscribe(id);
    if (this.subscribers.size >= 64) return;
    let instrument: Listing, boundaries: string[];
    try { instrument = tsizeListing(request.series); boundaries = tsizeBoundaries(request.boundaries); }
    catch { return; }
    const key = JSON.stringify([instrument.id, instrument.base, instrument.quote, instrument.quantityUnit ?? 'base', boundaries]);
    let p = this.profiles.get(key);
    if (!p) {
      if (this.profiles.size >= MAX_PROFILES) { const idle = [...this.profiles].filter(([, p]) => !p.subscribers.size).sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0]; if (idle) this.profiles.delete(idle[0]); }
      const source = tsizeSource(instrument), now = this.transport.now();
      p = { key, series: request.series, instrument, boundaries, source, subscribers: new Set(), pages: new Map(), nextRead: 0, lastUsed: now, status: source.kind === 'unsupported' || this.profiles.size >= MAX_PROFILES ? 'unavailable' : 'loading', message: this.profiles.size >= MAX_PROFILES ? 'Trade Size classification capacity reached. Remove another Trade Size source, then Retry.' : source.reason, lastObserved: 0, interrupted: now, blocked: this.profiles.size >= MAX_PROFILES || source.kind === 'unsupported', failures: 0, failedPages: new Map() };
      // A rejected subscriber gets its own bounded unavailable holder; it is
      // never inserted into the shared profile cache or allowed to connect.
      if (!p.blocked || this.profiles.size < MAX_PROFILES) this.profiles.set(key, p);
    }
    const now = this.transport.now(), s: Subscriber = { id, profile: p, generation: ++this.sequence, snapshot: true, pages: new Set(p.pages.keys()), minutes: new Set(p.session?.minutes.keys()), dirty: true, viewport: { from: now - 2 * 3_600_000, to: now + TSIZE_MINUTE } };
    p.subscribers.add(id); p.lastUsed = now; this.subscribers.set(id, s);
    if (!p.release && p.source.kind === 'session' && !p.blocked && !this.fixture) this.bind(p, request.series);
    if (this.fixture) { p.session ??= new TSizeSession(boundaries, now - 7 * 86_400_000); p.status = 'loading'; p.message = 'Explicit Trade Size fixture selected.'; }
    if (!this.timer) this.timer = setInterval(() => { void this.tick(); }, 100);
    this.flush(s); void this.tick();
  }
  unsubscribe(id: string) {
    const s = this.subscribers.get(id); if (!s) return; this.subscribers.delete(id); const p = s.profile; p.subscribers.delete(id); p.lastUsed = this.transport.now();
    if (!p.subscribers.size) { p.busy?.abort.abort(); p.busy = undefined; p.release?.(); p.release = undefined; p.interrupted = this.transport.now(); }
    if (!this.subscribers.size) { clearInterval(this.timer); this.timer = undefined; }
  }
  viewport(id: string, from: number, to: number) {
    const s = this.subscribers.get(id); if (!s || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;
    const now = this.transport.now(), start = Math.max(now - TSIZE_MAX_MINUTES * TSIZE_MINUTE, Math.floor(from / TSIZE_MINUTE) * TSIZE_MINUTE), end = Math.min(Math.ceil((now + 1) / TSIZE_MINUTE) * TSIZE_MINUTE, Math.ceil(to / TSIZE_MINUTE) * TSIZE_MINUTE);
    if (s.viewport.from === start && s.viewport.to === end) return;
    s.viewport = { from: start, to: Math.max(start + TSIZE_MINUTE, end) }; s.profile.nextRead = 0; s.dirty = true; this.flush(s); void this.tick();
  }
  private bind(p: Profile, series: Series) {
    const feed = this.transport.native(p.instrument, series);
    if (!feed) { p.status = 'unavailable'; p.message = 'No shared normalized execution source is available for this market.'; p.blocked = true; return; }
    p.session ??= new TSizeSession(p.boundaries, this.transport.now());
    try { p.release = feed.subscribeExecutions(`trade-size:${p.key}`, (trades, status) => {
      if (this.dead || !p.subscribers.size || p.blocked) return;
      const now = this.transport.now();
      if (status.state !== 'live' && p.status === 'live' && !p.interrupted) p.interrupted = now;
      if (status.state === 'live' && p.interrupted) { p.session!.markGap(p.interrupted, now, 'Session execution stream interrupted; no historical backfill.'); p.interrupted = 0; }
      p.status = status.state === 'live' ? 'live' : status.state === 'failed' ? 'unavailable' : 'stale'; p.message = `${status.message} · ${p.source.reason}`;
      if (trades.some(t => t.venue !== p.instrument.venue || t.market !== p.instrument.product || t.nativeSymbol !== p.instrument.native || t.instrumentId !== undefined && t.instrumentId !== p.instrument.id || t.quote !== undefined && t.quote !== p.instrument.quote || t.base !== undefined && t.base !== p.instrument.base)) { p.blocked = true; p.status = 'unavailable'; p.message = 'Trade Size execution identity or units changed; reselect this market.'; p.release?.(); p.release = undefined; this.changed(p); return; }
      this.ingest(p, trades);
    }); } catch (error) { p.blocked = true; p.status = 'unavailable'; p.message = (error as Error).message; }
  }
  private ingest(p: Profile, trades: readonly TSizeExecution[]) {
    const now = this.transport.now(); p.session ??= new TSizeSession(p.boundaries, now);
    try {
      const changed = p.session.ingest(trades, now); p.lastObserved = now;
      if (this.fixture) { p.status = 'live'; p.message = 'Explicit synthetic Trade Size observations · not a live exchange.'; }
      for (const id of p.subscribers) { const s = this.subscribers.get(id)!; for (const minute of changed) s.minutes.add(minute.time); s.dirty = true; this.flush(s); }
    } catch (error) { p.blocked = true; p.status = 'unavailable'; p.message = (error as Error).message; p.release?.(); p.release = undefined; this.changed(p); }
  }
  private wanted(p: Profile) {
    const now = this.transport.now(), oldest = Math.floor((now - TSIZE_MAX_MINUTES * TSIZE_MINUTE) / TSIZE_MINUTE) * TSIZE_MINUTE;
    const pages = new Set<number>();
    for (const id of p.subscribers) { const s = this.subscribers.get(id)!; const from = Math.max(oldest, s.viewport.from), to = Math.min(now + TSIZE_MINUTE, s.viewport.to); for (let start = Math.floor(from / PAGE_MS) * PAGE_MS; start < to; start += PAGE_MS) pages.add(start); }
    // Keep the developing candle current even while a chart is inspecting a
    // cached historical viewport. This is one shared page per classification.
    pages.add(Math.floor(now / PAGE_MS) * PAGE_MS);
    return [...pages].sort((a, b) => b - a);
  }
  private async tick() {
    if (this.dead) return;
    const now = this.transport.now();
    for (const p of this.profiles.values()) {
      if (!p.subscribers.size || p.source.kind !== 'recorded' || p.blocked || this.fixture || !this.online || p.busy || now < p.nextRead) continue;
      const wanted = this.wanted(p), current = Math.floor(now / PAGE_MS) * PAGE_MS;
      const missing = wanted.find(start => !p.pages.has(start) && now >= (p.failedPages.get(start) ?? 0));
      const incomplete = wanted.find(start => { const page = p.pages.get(start); return page && page.coverage.to < Math.min(page.to, now - 2 * TSIZE_MINUTE) && now - page.fetchedAt > 1000; });
      // Retained sources can backfill or revise a closed candle. Revalidate only
      // wanted cached pages on a bounded cadence; conditional server revisions
      // return no data or replacement minutes rather than reloading all history.
      const refresh = wanted.find(start => start !== current && p.pages.has(start) && now - p.pages.get(start)!.fetchedAt >= 30000);
      const from = missing ?? incomplete ?? refresh ?? (now - (p.pages.get(current)?.fetchedAt ?? 0) >= 1000 ? current : undefined);
      if (from === undefined) continue;
      const begin = Math.max(from, Math.ceil((now - TSIZE_MAX_MINUTES * TSIZE_MINUTE) / TSIZE_MINUTE) * TSIZE_MINUTE), to = from + PAGE_MS;
      const abort = new AbortController(), task = { abort, from }; p.busy = task; this.changed(p);
      void this.read(p, begin, to, task).finally(() => { if (p.busy === task) p.busy = undefined; this.changed(p); });
    }
    for (const s of this.subscribers.values()) this.flush(s);
  }
  private async read(p: Profile, from: number, to: number, task: { abort: AbortController; from: number }) {
    const old = p.pages.get(task.from); this.metrics.requests++;
    try {
      const page = await this.transport.read(p.instrument, p.boundaries, from, to, old?.revision, task.abort.signal);
      if (this.dead || task.abort.signal.aborted || !p.subscribers.size || p.busy !== task) return;
      const now = this.transport.now(); p.nextRead = now + 50; p.failures = 0; p.failedPages.delete(task.from);
      if (!page) { if (!old) throw Error('Trade Size returned a cache acknowledgement without a local page.'); old.fetchedAt = now; this.metrics.notModified++; return; }
      validatePage(page, p, from, to);
      if (page.replaceFrom !== undefined && !old) throw Error('Trade Size patch has no matching local baseline.');
      const rows = new Map(page.replaceFrom === undefined ? [] : old!.rows);
      for (const time of rows.keys()) if (time >= (page.replaceFrom ?? from)) rows.delete(time);
      for (const minute of page.minutes) rows.set(minute.time, structuredClone(minute));
      const stored: Page = { from, to, revision: page.revision, rows, coverage: structuredClone(page.coverage), fetchedAt: now, bytes: JSON.stringify([...rows.values()]).length * 2 };
      p.pages.delete(task.from); p.pages.set(task.from, stored); p.status = page.status; p.message = p.source.reason; p.lastObserved = page.asOf; this.metrics.pages++;
      for (const id of p.subscribers) { const s = this.subscribers.get(id)!; s.pages.add(task.from); s.dirty = true; }
      this.trim(); this.changed(p);
    } catch (error) {
      if (task.abort.signal.aborted || this.dead || p.busy !== task) return;
      this.metrics.failures++; p.failures = Math.min(p.failures + 1, 6); p.nextRead = this.transport.now() + Math.min(30000, 500 * 2 ** p.failures); p.failedPages.set(task.from, p.nextRead);
      p.status = p.pages.size ? 'stale' : 'unavailable'; p.message = `${(error as Error).message} Existing observed values retained; gaps remain unknown.`; this.changed(p);
    }
  }
  private trim() {
    const entries = [...this.profiles.values()].flatMap(p => [...p.pages].map(([key, page]) => ({ p, key, page }))).sort((a, b) => a.page.fetchedAt - b.page.fetchedAt);
    let bytes = entries.reduce((sum, e) => sum + e.page.bytes, 0);
    while (entries.length && (bytes > CACHE_BYTES || entries.length > 192)) {
      const entry = entries.shift()!; entry.p.pages.delete(entry.key); bytes -= entry.page.bytes; this.metrics.evictedPages++;
      entry.p.failedPages.set(entry.key, this.transport.now() + 30000); entry.p.message = 'Trade Size cache capacity reached; zoom in or close another classification.';
      this.changed(entry.p);
    }
  }
  private info(p: Profile): TSizeInfo {
    const now = this.transport.now(), wanted = this.wanted(p), loaded = [...p.pages.values()].sort((a, b) => a.from - b.from);
    let coverage: TSizeCoverage;
    if (p.session) coverage = { from: p.session.startedAt, to: now, gaps: [...p.session.gaps.map(g => ({ ...g })), ...(p.interrupted && now > p.interrupted ? [{ from: p.interrupted, to: now, reason: 'Session stream is not continuously observed.' }] : [])], kind: 'session' };
    else {
      const gaps: TSizeGap[] = []; let from = loaded.length ? Infinity : now, to = loaded.length ? 0 : now, previous: number | undefined;
      for (const page of loaded) { if (previous !== undefined && page.coverage.from > previous) gaps.push({ from: previous, to: page.coverage.from, reason: 'Trade Size interval is not loaded or not recorded.' }); from = Math.min(from, page.coverage.from); to = Math.max(to, page.coverage.to); previous = Math.max(previous ?? 0, page.coverage.to); gaps.push(...page.coverage.gaps); }
      // The coverage end is the last confirmed execution, never wall-clock now.
      coverage = { from, to: Math.max(from, to), gaps, kind: 'recorded' };
    }
    return { instrument: { ...p.instrument }, boundaries: [...p.boundaries], state: p.status, message: p.message, semantics: p.source.semantics, coverage,
      loadingPages: p.source.kind === 'recorded' && !this.fixture && !p.blocked ? wanted.filter(start => !p.pages.has(start)).length : 0, loadedPages: p.pages.size };
  }
  private changed(p: Profile) { for (const id of p.subscribers) { const s = this.subscribers.get(id); if (s) { s.dirty = true; this.flush(s); } } }
  private flush(s: Subscriber) {
    if (!s.dirty || s.inFlight !== undefined || this.dead) return;
    const p = s.profile, minutes: TSizeMinute[] = [], removeRanges: Array<{ from: number; to: number }> = [];
    for (const start of [...s.pages].slice(0, 2)) { s.pages.delete(start); const page = p.pages.get(start); if (page) { removeRanges.push({ from: page.from, to: page.to }); minutes.push(...page.rows.values()); } }
    for (const time of [...s.minutes].slice(0, Math.max(0, 1000 - minutes.length))) { s.minutes.delete(time); const minute = p.session?.minutes.get(time); if (minute) minutes.push(minute); }
    const batchId = ++this.batch; s.inFlight = batchId;
    const event: TSizeBatch = { type: 'trade-size-batch', ids: [s.id], generation: s.generation, batchId, snapshot: s.snapshot, minutes: structuredClone(minutes), removeBefore: this.transport.now() - TSIZE_MAX_MINUTES * TSIZE_MINUTE, removeRanges, info: this.info(p) };
    s.snapshot = false; s.dirty = s.pages.size > 0 || s.minutes.size > 0; this.metrics.emitted++; this.emit(event);
  }
  setFixture(enabled: boolean) { this.fixture = enabled; for (const id of [...this.subscribers.keys()]) this.unsubscribe(id); this.profiles.clear(); }
  setOnline(online: boolean) { this.online = online; for (const p of this.profiles.values()) if (p.subscribers.size) { if (!online) { if (p.session && !p.interrupted) p.interrupted = this.transport.now(); p.busy?.abort.abort(); p.status = 'stale'; p.message = 'Offline; retained Trade Size observations remain available.'; } else p.nextRead = 0; this.changed(p); } }
  diagnostics() { return { ...this.metrics, profiles: this.profiles.size, subscribers: this.subscribers.size, cacheBytes: [...this.profiles.values()].reduce((sum, p) => sum + [...p.pages.values()].reduce((sum, page) => sum + page.bytes, 0), 0), sources: [...this.profiles.values()].map(p => ({ instrument: p.instrument.id, kind: p.source.kind, pages: p.pages.size, session: p.session?.diagnostics() })) }; }
  dispose() { this.dead = true; clearInterval(this.timer); for (const p of this.profiles.values()) { p.busy?.abort.abort(); p.release?.(); } this.subscribers.clear(); this.profiles.clear(); }
}
function validatePage(page: TSizePage, p: Pick<Profile, 'instrument' | 'boundaries'>, from: number, to: number) {
  if (page?.version !== 1 || page.instrument?.id !== p.instrument.id || page.instrument.venue !== p.instrument.venue || page.instrument.product !== p.instrument.product || page.instrument.native !== p.instrument.native || page.instrument.base !== p.instrument.base || page.instrument.quote !== p.instrument.quote || page.from !== from || page.to !== to || JSON.stringify(page.boundaries) !== JSON.stringify(p.boundaries)
    || !/^[a-f0-9]{64}$/.test(page.revision) || !/^\d{1,20}$/.test(page.watermark) || !Array.isArray(page.minutes) || page.minutes.length > 360
    || !['live', 'stale', 'loading', 'unavailable'].includes(page.status) || !Number.isSafeInteger(page.asOf)) throw Error('Trade Size source response identity is unavailable.');
  if (page.replaceFrom !== undefined && (!Number.isSafeInteger(page.replaceFrom) || page.replaceFrom % TSIZE_MINUTE || page.replaceFrom < from || page.replaceFrom > to)) throw Error('Invalid Trade Size replacement range.');
  if (!page.coverage || page.coverage.kind !== 'recorded' || !Number.isFinite(page.coverage.from) || !Number.isFinite(page.coverage.to) || page.coverage.from > page.coverage.to || !Array.isArray(page.coverage.gaps) || page.coverage.gaps.length > 1024
    || page.coverage.gaps.some(g => !Number.isSafeInteger(g.from) || !Number.isSafeInteger(g.to) || g.to <= g.from || typeof g.reason !== 'string' || g.reason.length > 1000)) throw Error('Trade Size coverage is unavailable.');
  let previous = -1;
  for (const minute of page.minutes) {
    if (!Number.isSafeInteger(minute.time) || minute.time % TSIZE_MINUTE || minute.time < (page.replaceFrom ?? from) || minute.time >= to || minute.time <= previous || minute.cells.length !== 7) throw Error('Invalid Trade Size candle coordinates.');
    previous = minute.time;
    for (const cell of minute.cells) { tsizeDecimal(cell.buy); tsizeDecimal(cell.sell); if (![cell.buyCount, cell.sellCount].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid Trade Size event counts.'); }
    tsizeTotals(minute.cells);
  }
}
