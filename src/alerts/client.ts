import { ALERT_LIMITS, alertInstrumentKey, type AlertInput, type AlertRecord, type AlertJournalEvent, type AlertSourceCapability, type AlertTrigger } from './model';
export type AlertsConnection = 'connecting' | 'online' | 'offline' | 'unavailable';
export interface AlertsHistoryPage { events: AlertJournalEvent[]; serverAt: number }
const API = '/market-data/v1/alerts';
/** One installation client per app, independent of charts and workspaces. */
export class AlertsClient {
  readonly records = new Map<string, AlertRecord>();
  readonly sources = new Map<string, AlertSourceCapability>();
  readonly recent: AlertJournalEvent[] = [];
  recordsRevision = 0; private recordSources = new Map<string,string>(); private metadataPending = new Set<string>(); private metadataWork?: Promise<void>;
  connection: AlertsConnection = 'connecting'; message = 'Connecting to server alerts…';
  serverOffset = 0; mode = 'live';
  private clockKnown = false; private token?: string; private owner?: string; private cursor = 0;
  private listeners = new Set<() => void>(); private triggers = new Set<(event: AlertTrigger) => void>();
  private deleted = new Map<string, number>(); private abort = new AbortController(); private stream?: AbortController;
  private retry?: ReturnType<typeof setTimeout>; private started = false; private loading = false; private failures = 0; private activeRequests = 0;
  constructor(private enabled = true, private request: typeof fetch = (input, init) => fetch(input, init)) {
    if (!enabled) { this.connection = 'unavailable'; this.message = 'Server alerts are unavailable on this connection. Local-only monitoring is not enabled.'; }
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  onTrigger(listener: (trigger: AlertTrigger) => void) { this.triggers.add(listener); return () => this.triggers.delete(listener); }
  private changed() { this.listeners.forEach(listener => listener()); }
  start() { if (this.started || !this.enabled || this.abort.signal.aborted) return; this.started = true; void this.connect(); }
  private updateClock(serverAt: number) { if (!Number.isFinite(serverAt)) return; const offset = Date.now() - serverAt; if (!this.clockKnown || offset < this.serverOffset) { this.serverOffset = offset; this.clockKnown = true; } }
  private capabilities(sources: AlertSourceCapability[]) {
    if (!Array.isArray(sources) || sources.length > 64) throw Error('Invalid server alert sources');
    const previous = new Map(this.sources); this.sources.clear(); for (const source of sources) { this.sources.set(source.id, source); this.metadataChanged(source.id, previous.get(source.id)?.tickSize, source.tickSize); }
    this.refreshMetadataRecords();
  }
  private accept(record: AlertRecord) {
    const d = record?.definition;
    if (!d || d.version !== 1 || typeof d.id !== 'string' || d.owner !== this.owner || !Number.isSafeInteger(record.cursor) || !Number.isSafeInteger(d.revision) || d.revision < 1) throw Error('Invalid server alert record');
    if ((this.deleted.get(d.id) ?? -1) >= record.cursor || (this.records.get(d.id)?.cursor ?? -1) > record.cursor) return;
    if (this.records.size >= ALERT_LIMITS.definitions && !this.records.has(d.id)) throw Error('Alert definition capacity exceeded');
    this.records.set(d.id, record); this.sourceKey(record); this.recordsRevision++;
  }
  private async json<T = any>(path: string, init: RequestInit = {}, authenticated = true): Promise<T> {
    if (this.activeRequests >= 4) throw Error('Alerts are busy. Try again shortly.');
    this.activeRequests++;
    const timeout = new AbortController(), timer = setTimeout(() => timeout.abort(), 10000);
    const cancel = () => timeout.abort(); this.abort.signal.addEventListener('abort', cancel, { once: true });
    try {
      const response = await this.request(API + path, { ...init, headers: { ...(authenticated ? { Authorization: `Bearer ${this.token ?? ''}` } : {}), ...init.headers }, signal: timeout.signal });
      const text = await response.text(); if (text.length > 4 * 1024 ** 2) throw Error('Alert response exceeds its limit');
      let value: any; try { value = JSON.parse(text); } catch { throw Error('The server alerts API is unavailable on this connection.'); }
      if (!response.ok) { if (response.status === 401) this.token = undefined; throw Error(value.error ?? `Alerts request failed (${response.status})`); }
      return value;
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw Error(init.method && init.method !== 'GET' ? 'Could not confirm this change. Refresh alerts before retrying.' : 'Server alerts request timed out.');
      throw error;
    } finally { clearTimeout(timer); this.abort.signal.removeEventListener('abort', cancel); this.activeRequests--; }
  }
  private async connect() {
    if (this.loading || this.abort.signal.aborted || !this.enabled) return;
    this.loading = true; this.connection = 'connecting'; this.changed();
    try {
      const session = await this.json('/session', { headers: { 'X-IQ-Alerts-Client': '1' } }, false);
      if (session.version !== 1 || !/^[a-f0-9]{64}$/.test(session.token) || typeof session.owner !== 'string') throw Error('Incompatible alerts service');
      if (this.owner && this.owner !== session.owner) { this.records.clear(); this.recordSources.clear(); this.metadataPending.clear(); this.recordsRevision++; this.deleted.clear(); this.recent.length = 0; this.cursor = 0; }
      this.owner = session.owner; this.token = session.token; this.mode = session.mode ?? 'live'; this.clockKnown = false; this.updateClock(session.serverAt); this.capabilities(session.sources);
      // Open at a captured head while paging; newer record cursors win every race.
      if (!this.cursor) this.cursor = session.head;
      this.stream?.abort(); const stream = new AbortController(); this.stream = stream;
      let readyTimer: ReturnType<typeof setTimeout>;
      const ready = new Promise<void>((resolve, reject) => {
        readyTimer = setTimeout(() => { stream.abort(); reject(Error('Server alert event stream timed out')); }, 10000);
        void this.readStream(stream, () => { clearTimeout(readyTimer); resolve(); }, error => { clearTimeout(readyTimer); reject(error); });
      });
      await Promise.all([this.loadRecords(session.head), ready]);
      if (stream.signal.aborted) throw Error('Server alert event stream disconnected');
      const capabilities = await this.json('/sources'); this.capabilities(capabilities.sources); this.updateClock(capabilities.serverAt);
      this.connection = 'online'; this.message = 'Server alerts · supported markets continue monitoring when the app is closed'; this.failures = 0; this.refreshMetadataRecords(); this.changed();
    } catch (error) { const stream = this.stream; this.stream = undefined; stream?.abort(); this.disconnected(error); }
    finally { this.loading = false; this.refreshMetadataRecords(); }
  }
  private async loadRecords(snapshotHead = this.cursor) {
    const seen = new Set<string>(); let after: string | null = '', pages = 0;
    while (after !== null) {
      if (++pages > 21) throw Error('Alert page capacity exceeded');
      const page: { version: number; records: AlertRecord[]; next: string | null; serverAt: number } = await this.json(`?limit=500${after ? `&after=${encodeURIComponent(after)}` : ''}`);
      if (page.version !== 1 || !Array.isArray(page.records) || page.records.length > 500) throw Error('Invalid alert page');
      for (const record of page.records as AlertRecord[]) { seen.add(record.definition.id); this.accept(record); }
      after = page.next; this.updateClock(page.serverAt);
    }
    // Entries deleted while disconnected cannot linger after a complete snapshot.
    for (const [id, record] of this.records) if (!seen.has(id) && record.cursor <= snapshotHead) { this.records.delete(id); this.recordSources.delete(id); this.recordsRevision++; }
  }
  async refresh() { if (!this.token) { await this.connect(); return; } await this.loadRecords(); this.changed(); }
  async refreshSources(instrument?: string) { if (!this.token) throw Error(this.message); const value = await this.json('/sources' + (instrument ? '?instrument=' + encodeURIComponent(instrument) : '')); this.capabilities(value.sources); this.changed(); }
  private async readStream(controller: AbortController, ready: () => void, failed: (error: unknown) => void) {
    let initial = true;
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    const alive = () => { clearTimeout(heartbeat); heartbeat = setTimeout(() => controller.abort(), 40000); };
    try {
      alive();
      const response = await this.request(`${API}/stream?after=${this.cursor}`, { headers: { Authorization: `Bearer ${this.token}`, Accept: 'text/event-stream' }, signal: controller.signal });
      if (!response.ok || !response.body) throw Error('Server alert event stream unavailable');
      const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = ''; alive();
      while (!controller.signal.aborted && !this.abort.signal.aborted) {
        const chunk = await reader.read(); if (chunk.done) break;
        alive(); buffer += decoder.decode(chunk.value, { stream: true }); if (buffer.length > 2 * 1024 ** 2) throw Error('Alert stream frame limit');
        let end: number;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
          const name = frame.split('\n').find(line => line.startsWith('event:'))?.slice(6).trim();
          const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
          if (!data) continue;
          const value = JSON.parse(data);
          if (name === 'reset') { this.cursor = 0; throw Error(value.reason ?? 'Refreshing retained alert state'); }
          this.updateClock(value.serverAt);
          if (name === 'health') {
            if (value.version !== 1) throw Error('Incompatible alert stream'); this.capabilities(value.sources);
            if (!value.ok) throw Error('Server alert persistence is unavailable. Monitoring is suspended.');
            if (initial) { initial = false; ready(); }
          } else if (name === 'alerts') {
            if (value.version !== 1 || !Array.isArray(value.events) || value.events.length > 128 || !Number.isSafeInteger(value.cursor)) throw Error('Invalid alert event batch');
            for (const event of value.events as AlertJournalEvent[]) {
              if (!Number.isSafeInteger(event.cursor) || event.cursor <= this.cursor) continue;
              if (event.kind === 'alert' || event.kind === 'trigger') {
                if (event.record) this.accept(event.record);
                else if (event.kind === 'alert') { this.records.delete(event.alertId); this.recordSources.delete(event.alertId); this.recordsRevision++; this.deleted.set(event.alertId, event.cursor); while (this.deleted.size > ALERT_LIMITS.definitions) this.deleted.delete(this.deleted.keys().next().value!); }
              }
              if (event.kind === 'source') { const source = this.sources.get(event.health.id); if (source && event.health.serverAt >= source.health.serverAt) { const tick = event.health.tickSize ?? source.tickSize; this.sources.set(source.id, { ...source, tickSize: tick, health: event.health }); this.metadataChanged(source.id, source.tickSize, tick); this.refreshMetadataRecords(); } }
              if (event.kind === 'trigger' || event.kind === 'source' && event.gap) {
                this.recent.unshift(event); if (this.recent.length > 1000) this.recent.length = 1000;
              }
              this.cursor = event.cursor;
              if (event.kind === 'trigger') this.triggers.forEach(listener => listener(event.trigger));
            }
            this.cursor = Math.max(this.cursor, value.cursor);
          }
          this.changed();
        }
      }
      if (!controller.signal.aborted) throw Error('Server alert stream disconnected');
    } catch (error) { if (!this.abort.signal.aborted && this.stream === controller) { if (!controller.signal.aborted) controller.abort(); if (initial) failed(error); if (!this.loading) this.disconnected(error); } }
    finally { clearTimeout(heartbeat); }
  }
  private disconnected(error: unknown) {
    if (this.abort.signal.aborted) return;
    this.connection = 'offline'; this.message = `${(error as Error).message || 'Server alerts disconnected'}. Saved alerts are retained; current server monitoring status is unavailable.`; this.changed();
    clearTimeout(this.retry); this.retry = setTimeout(() => { this.retry = undefined; void this.connect(); }, Math.min(30000, 1000 * 2 ** Math.min(this.failures++, 5)));
  }
  async create(input: AlertInput, requestKey = crypto.randomUUID()) {
    if (this.connection !== 'online') throw Error(this.message);
    const record = await this.json<AlertRecord>('', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': requestKey }, body: JSON.stringify(input) }); this.accept(record); this.changed(); return record;
  }
  async change(record: AlertRecord, action: 'edit' | 'pause' | 'resume' | 'restart' | 'delete' | 'retarget', input?: AlertInput | { target: string }, requestKey = crypto.randomUUID()) {
    if (this.connection !== 'online') throw Error(this.message);
    const path = `/${record.definition.id}${['edit', 'delete'].includes(action) ? '' : '/' + action}`;
    const result = await this.json(path, { method: action === 'edit' ? 'PATCH' : action === 'delete' ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': requestKey, 'If-Match': String(record.definition.revision) }, ...(action === 'delete' ? {} : { body: JSON.stringify(input ?? {}) }) });
    if (action === 'delete') { this.records.delete(record.definition.id); this.recordSources.delete(record.definition.id); if (Number.isSafeInteger(result.cursor)) { this.deleted.set(record.definition.id,result.cursor); while (this.deleted.size > ALERT_LIMITS.definitions) this.deleted.delete(this.deleted.keys().next().value!); } this.recordsRevision++; } else this.accept(result); this.changed(); return result;
  }
  history(before?: number, limit = 100) { return this.json<AlertsHistoryPage>(`/history?limit=${limit}${before ? `&before=${before}` : ''}`); }
  claim(event: AlertTrigger, clientId: string) { return this.json<{ claimed: boolean }>('/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId: event.id, clientId }) }); }
  sourceKey(record: AlertRecord) { let key = this.recordSources.get(record.definition.id); if (!key) { key = alertInstrumentKey(record.definition.source.instrument); this.recordSources.set(record.definition.id,key); } return key; }
  source(record: AlertRecord) { return this.sources.get(this.sourceKey(record)); }
  metadataRefreshing(record: AlertRecord) { return this.metadataPending.has(this.sourceKey(record)); }
  private metadataChanged(id: string, previous: string | null | undefined, next: string | null) {
    if (!next || previous === next || this.metadataPending.has(id)) return;
    let affected = Boolean(previous); if (!affected) for (const record of this.records.values()) if (this.sourceKey(record) === id && record.definition.condition.tickSize !== next) { affected = true; break; }
    if (affected) { this.metadataPending.add(id); this.recordsRevision++; }
  }
  private refreshMetadataRecords() {
    if (this.loading || this.metadataWork || this.connection !== 'online' || !this.token || !this.metadataPending.size || this.abort.signal.aborted) return;
    const pending = new Map([...this.metadataPending].map(id => [id,this.sources.get(id)?.tickSize]));
    this.metadataWork = this.loadRecords().then(() => { for (const [id,tick] of pending) if (this.sources.get(id)?.tickSize === tick) this.metadataPending.delete(id); this.recordsRevision++; this.changed(); })
      .catch(error => this.disconnected(error)).finally(() => { this.metadataWork = undefined; this.refreshMetadataRecords(); });
  }
  dispose() { this.abort.abort(); this.stream?.abort(); clearTimeout(this.retry); this.listeners.clear(); this.triggers.clear(); this.recordSources.clear(); this.metadataPending.clear(); this.records.clear(); this.sources.clear(); this.deleted.clear(); this.recent.length = 0; this.token = undefined; this.owner = undefined; }
}
