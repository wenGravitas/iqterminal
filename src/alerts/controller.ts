import type { Drawable, Scheduler } from '../chart/scheduler';
import { AlertsClient } from './client';
import { alertInstrumentKey, alertTitle, type AlertRecord, type AlertTrigger } from './model';
import { seriesForAlert, type AlertCreationContext } from './view-model';
import type { FeedClient } from '../feed/client';
import type { Notifications } from '../notifications';
import type { AlertsDialog } from './dialog';
import './alerts.css';
export interface AlertsChartPort { active(): boolean; context(): AlertCreationContext; navigate(timeMs?: number): void }
export class AlertsController {
  readonly client: AlertsClient;
  lastError = '';
  private dialog?: AlertsDialog; private dialogWork?: Promise<AlertsDialog>;
  private charts = new Map<string, AlertsChartPort>(); private listeners = new Set<() => void>();
  private abort = new AbortController(); private releases: (() => void)[] = [];
  private deliveryQueue = new Map<string, AlertTrigger>(); private deliveryTimer?: ReturnType<typeof setTimeout>; private delivering = false;
  private clientId = crypto.randomUUID(); private sortedVersion = -1; private sorted = new Map<string, AlertRecord[]>();
  private view: Drawable = { visible: true, draw: () => { this.rebuildSorted(); this.emit(); } };
  private linePreference = true; private preparedSources = new Set<string>();
  constructor(private feed: FeedClient, private notifications: Notifications, private openWidget: () => void, private openInstrument: (record: AlertRecord, at?: number) => void, enabled: boolean, private scheduler: Scheduler) {
    this.client = new AlertsClient(enabled);
    try { this.linePreference = localStorage.getItem('basis.alerts.lines.v1') !== 'false'; } catch { /* Session preference remains usable. */ }
    this.releases.push(this.client.subscribe(() => { if (this.client.connection === 'online') for (const chart of this.charts.values()) this.prepareSource(chart.context()); this.scheduler.invalidate(this.view); }), this.client.onTrigger(event => this.queueDelivery(event)));
    window.addEventListener('storage', event => { if (event.key === 'basis.alerts.lines.v1') { this.linePreference = event.newValue !== 'false'; this.emit(); } }, { signal: this.abort.signal });
    window.addEventListener('iqterminal-open-alerts', openWidget, { signal: this.abort.signal });
    window.addEventListener('keydown', event => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.code !== 'KeyA' || (event.target as Element)?.closest('input,textarea,select,[contenteditable=true]') || document.querySelector('dialog[open]')) return;
      event.preventDefault(); event.stopImmediatePropagation(); this.create();
    }, { signal: this.abort.signal, capture: true });
    this.client.start();
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private emit() { this.listeners.forEach(listener => listener()); }
  registerChart(id: string, port: AlertsChartPort) { this.charts.set(id, port); this.prepareSource(port.context()); return () => this.charts.delete(id); }
  prepareSource(context: AlertCreationContext) { const id = alertInstrumentKey(context.instrument); if (this.preparedSources.has(id)) return; this.preparedSources.add(id); void this.client.refreshSources(id).catch(() => this.preparedSources.delete(id)); }
  currentContext() { return [...this.charts.values()].find(port => port.active())?.context() ?? this.charts.values().next().value?.context(); }
  linesVisible() { return this.linePreference; }
  setLinesVisible(visible: boolean) { this.linePreference = visible; try { localStorage.setItem('basis.alerts.lines.v1', String(visible)); } catch { /* Keep session preference. */ } this.emit(); }
  private rebuildSorted() {
    if (this.sortedVersion !== this.client.recordsRevision) {
      this.sorted.clear();
      for (const record of this.client.records.values()) {
        if (record.definition.status !== 'active' || record.availability?.state === 'unavailable' || this.client.metadataRefreshing(record)) continue;
        const key = this.client.sourceKey(record); let rows = this.sorted.get(key); if (!rows) this.sorted.set(key, rows = []); rows.push(record);
      }
      for (const rows of this.sorted.values()) rows.sort((a, b) => Number(a.definition.condition.target) - Number(b.definition.condition.target) || a.definition.id.localeCompare(b.definition.id));
      this.sortedVersion = this.client.recordsRevision;
    }
  }
  activeFor(instrument: string) { return this.sorted.get(instrument) ?? []; }
  status(record: AlertRecord) {
    const d = record.definition;
    if (d.status !== 'active') return { label: ({ paused: 'Paused', triggered: 'Triggered', expired: 'Expired' } as const)[d.status], detail: '', live: false };
    if (record.availability && record.availability.state !== 'available') return { label: 'Source unavailable', detail: record.availability.reason, live: false };
    if (this.client.connection !== 'online') return { label: 'Status unavailable', detail: this.client.message, live: false };
    if (this.client.metadataRefreshing(record)) return { label: 'Checking market precision', detail: 'Refreshing authoritative alert availability after a market metadata change.', live: false };
    const source = this.client.source(record);
    if (!source) return { label: 'Unsupported market', detail: 'No continuous server monitoring. This alert does not monitor locally.', live: false };
    if (d.expiresAt !== null && Date.now() - this.client.serverOffset >= d.expiresAt) return { label: 'Expired · reconciling', detail: 'Finalizing authoritative executions from before expiry.', live: false };
    const state = source.health.state;
    return { label: state === 'live' ? 'Monitoring' : state === 'recovering' ? 'Recovering' : state === 'gap' ? 'Monitoring gap' : state === 'stale' ? 'Price feed stale' : state === 'error' ? 'Monitoring suspended' : state === 'unavailable' ? 'Source unavailable' : 'Waiting for price', detail: source.health.reason, live: state === 'live' };
  }
  private async editor() {
    this.dialogWork ??= import('./dialog').then(({ AlertsDialog }) => this.dialog ??= new AlertsDialog(this.client, this.feed, this.notifications));
    return this.dialogWork;
  }
  create(context = this.currentContext()) {
    if (!context) { const instrument = { venue: 'binance' as const, product: 'perpetual' as const, native: 'BTCUSDT', settlement: 'USDT', base: 'BTC', quote: 'USDT', label: 'BTCUSDT' }; context = { instrument, series: seriesForAlert(instrument), price: '' }; }
    void this.editor().then(dialog => dialog.open(context)).catch(error => this.error((error as Error).message));
  }
  edit(record: AlertRecord) { void this.editor().then(dialog => dialog.open(undefined, record)).catch(error => this.error((error as Error).message)); }
  async action(record: AlertRecord, action: 'pause' | 'resume' | 'restart' | 'delete') {
    if (action === 'delete' && !confirm(`Delete ${alertTitle(record.definition)}? Trigger history will be retained.`)) return;
    try { await this.client.change(record, action); this.lastError = ''; this.emit(); } catch (error) { this.error((error as Error).message); throw error; }
  }
  navigate(record: AlertRecord, at?: number) {
    const id = alertInstrumentKey(record.definition.source.instrument), existing = [...this.charts.values()].find(port => alertInstrumentKey(port.context().instrument) === id);
    if (existing) existing.navigate(at); else this.openInstrument(record, at);
  }
  error(message: string) { this.lastError = message; this.emit(); this.notifications.deliver({ eventId: crypto.randomUUID(), ruleId: 'alerts:error', owner: 'alerts', timeMs: Date.now(), fresh: true, title: 'Alerts', text: message, sound: 'silent', volume: 0, toast: true }); }
  private queueDelivery(event: AlertTrigger) {
    const now = Date.now() - this.client.serverOffset; for (const [id, queued] of this.deliveryQueue) if (now - queued.committedAt > 2500 || queued.committedAt - now > 1000) this.deliveryQueue.delete(id);
    if (this.notifications.isMuted() || !event.definition.delivery.inApp && !event.definition.delivery.desktop && event.definition.delivery.sound === 'silent') return;
    if (this.deliveryQueue.has(event.id)) return;
    if (this.deliveryQueue.size >= 100) return; // History is durable even when immediate notification capacity is exceeded.
    this.deliveryQueue.set(event.id, event); this.scheduleDelivery();
  }
  private scheduleDelivery() { if (this.deliveryTimer || this.delivering || this.abort.signal.aborted || !this.deliveryQueue.size) return; this.deliveryTimer = setTimeout(() => { this.deliveryTimer = undefined; void this.deliver(); }, 50); }
  private async deliver() {
    this.delivering = true;
    try {
      const next = this.deliveryQueue.entries().next().value; if (!next) return;
      const [id, event] = next; this.deliveryQueue.delete(id);
      const delivery = event.definition.delivery, now = Date.now(), at = event.committedAt + this.client.serverOffset;
      const desktop = delivery.desktop && this.notifications.desktopPermission() === 'granted';
      if (this.notifications.isMuted() || document.hidden && !desktop || now - at > 2500 || at - now > 1000 || !delivery.inApp && !desktop && delivery.sound === 'silent') return;
      const claimed = await this.client.claim(event, this.clientId);
      if (!claimed.claimed || this.abort.signal.aborted) return;
      this.notifications.deliver({ eventId: event.id, ruleId: `alerts:${event.alertId}`, owner: 'alerts', timeMs: at, fresh: true,
        title: `${event.recovered ? 'Recovered · ' : ''}${alertTitle(event.definition)}`, text: event.definition.message || `${event.definition.source.instrument.label} · last traded ${event.price}`,
        sound: delivery.sound, volume: 1, toast: delivery.inApp, desktop });
    } catch { /* Immediate delivery may fail; the authoritative event stays in history. */ }
    finally { this.delivering = false; if (this.deliveryQueue.size) this.deliveryTimer = setTimeout(() => { this.deliveryTimer = undefined; void this.deliver(); }, 550); }
  }
  dispose() { this.scheduler.remove(this.view); this.abort.abort(); clearTimeout(this.deliveryTimer); this.releases.forEach(release => release()); this.client.dispose(); this.dialog?.dispose(); this.charts.clear(); this.listeners.clear(); this.deliveryQueue.clear(); this.notifications.release('alerts'); }
}
