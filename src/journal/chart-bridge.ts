import type { ChartActionMenu } from '../chart/action-menu';
import { indicatorTimeframeAllowed } from '../indicators/model';
import type { IndicatorInstance } from '../indicators/model';
import type { ContextMenuEvent } from 'openalgo-charts';
import type { OpenAlgoCandleChart } from '../chart/openalgo';
import type { Scheduler } from '../chart/scheduler';
import type { PanelConfig } from '../panel';
import type { JournalController } from './controller';
import { JournalMarkers } from './markers';
import { JOURNAL_INDICATOR_ID, journalMarkerSettings } from './indicator';
import type { SnapshotInput } from './snapshot';
import { canonicalMarket, marketIdentity, type JournalMarket } from './model';
import { seriesAggregation } from '../feed/protocol';
import {fixedTimeDuration} from '../aggregation/time-domain';
import {timeBucket} from '../aggregation/spec';

export interface JournalBridgeHost {
  actions?: ChartActionMenu; id: string; frame: HTMLElement; chartRoot: HTMLElement; toolbar: HTMLElement; engine: OpenAlgoCandleChart; scheduler: Scheduler;
  config(): PanelConfig; snapshotInput(): SnapshotInput; captureImage(): HTMLCanvasElement; currentMarketTime(): number | null;
  enableMarkers(): void; changeSettings(settings: Record<string, unknown>): void; visible(): boolean; active(): boolean;
}

/** Journal records require integer epoch milliseconds, including native
 * whitespace clicks whose chart-axis coordinate may be fractional. */
export function journalTimeAnchor(time:number|null,resolve:(coordinate:number)=>number|null):number|undefined {
  const actual=time===null?null:resolve(time);return actual===null||!Number.isFinite(actual)?undefined:Math.round(actual);
}

type CameraAction = 'copy' | 'add' | 'download';
const ACTIONS: readonly { action: CameraAction; label: string }[] = [
  { action: 'copy', label: 'Copy chart image' },
  { action: 'add', label: 'Add to journal…' },
  { action: 'download', label: 'Download PNG' },
];

export class JournalChartBridge {
  readonly markers: JournalMarkers;
  private menu = document.createElement('div');
  private button = document.createElement('button');
  private abort = new AbortController();
  private release: () => void;
  private anchor?: number;
  private dead = false;

  constructor(private controller: JournalController, private host: JournalBridgeHost) {
    controller.attachChart(host.id);
    this.button.type = 'button';
    this.button.className = 'journal-capture-button';
    this.button.innerHTML = '<svg viewBox="0 0 18 18" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1"><path d="M2.5 4.5h3l1-2h5l1 2h3v11h-13Z"/><circle cx="9" cy="9.5" r="3"/></svg>';
    this.button.setAttribute('aria-label', 'Camera actions');
    this.button.setAttribute('aria-haspopup', 'menu');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.title = 'Copy chart image · Add to journal · Download PNG · Alt+Shift+J to add';
    const latest = host.toolbar.querySelector('.chart-latest-button');
    if (latest) latest.after(this.button); else host.toolbar.append(this.button);
    this.button.addEventListener('click', () => {
      const box = this.button.getBoundingClientRect();
      this.openMenu(box.left, box.bottom + 2);
    }, { signal: this.abort.signal });

    this.menu.className = 'journal-context-menu';
    this.menu.setAttribute('role', 'menu');
    this.menu.setAttribute('aria-label', 'Chart image actions');
    this.menu.hidden = true;
    document.body.append(this.menu);
    this.release = host.actions ? host.actions.register(event => {
      const anchor = journalTimeAnchor(event.time,time=>host.engine.actualTimeAtAxis(time));
      return ACTIONS.map(item => ({ label: item.label, run: () => { this.anchor = anchor; if (item.action === 'add') void this.addToJournal(); else if (item.action === 'copy') void this.copyImage(); else void this.downloadImage(); } }));
    }) : host.engine.chart.on('contextmenu', event => {
      this.anchor = journalTimeAnchor(event.time,time=>host.engine.actualTimeAtAxis(time));
      if (event.target.kind === 'drawing') return;
      event.preventDefault();
      const box = host.chartRoot.getBoundingClientRect();
      this.openMenu(box.left + event.point.x, box.top + event.point.y);
    });

    document.addEventListener('click', event => {
      const item = (event.target as Element).closest<HTMLButtonElement>('[data-journal-mode]');
      if (item?.dataset.journalChart !== host.id) return;
      event.stopPropagation();
      this.closeMenu();
      const mode = item.dataset.journalMode as CameraAction | undefined;
      if (mode === 'add') void this.addToJournal();
      else if (mode === 'copy') void this.copyImage();
      else if (mode === 'download') void this.downloadImage();
    }, { capture: true, signal: this.abort.signal });

    this.menu.addEventListener('keydown', event => {
      const items = [...this.menu.querySelectorAll<HTMLButtonElement>('button')];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'Escape') { this.closeMenu(); this.button.focus(); }
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
        items[next]?.focus();
      }
    }, { signal: this.abort.signal });
    this.button.addEventListener('contextmenu', event => {
      event.preventDefault(); this.anchor = undefined; this.openMenu(event.clientX, event.clientY);
    }, { signal: this.abort.signal });
    document.addEventListener('pointerdown', event => {
      if (!this.menu.contains(event.target as Node) && event.target !== this.button) this.closeMenu();
    }, { capture: true, signal: this.abort.signal });
    host.frame.closest('.candle-panel')?.addEventListener('keydown', event => {
      const key = event as KeyboardEvent;
      if (key.key === 'Escape') this.closeMenu();
      if (key.altKey && key.shiftKey && key.code === 'KeyJ' && !key.ctrlKey && !key.metaKey
        && !(key.target as Element).closest('input,textarea,select,[contenteditable=true]')) {
        key.preventDefault(); key.stopPropagation(); void this.addToJournal();
      }
    }, { signal: this.abort.signal });

    this.markers = new JournalMarkers(host.engine.chart, host.chartRoot, host.scheduler, controller.repository,
      () => canonicalMarket(host.config()), () => fixedTimeDuration(seriesAggregation(host.config())),
      (id, entryAt, attachmentId) => controller.openEntry(id, entryAt, attachmentId),open=>{const spec=seriesAggregation(host.config());return spec.kind==='time'?timeBucket(spec,Math.floor(open*1000)).to/1000:null;},{
        enabled:()=>seriesAggregation(host.config()).kind==='trend-reversal',
        visibleRange:()=>{const range=host.engine.visibleTimeRange();return range?{from:range.from*1000,to:range.to*1000}:null;},
        coordinate:time=>{const x=host.engine.coordinateAtActualTime(time),plot=host.engine.chart.plotRect(host.engine.chart.primaryPaneIndex());return x!==null&&plot?x-plot.left:null;},
      });
    this.configure();
  }

  configure(preview?: { visible: boolean; settings: Record<string, unknown> }) {
    const instance = preview ?? this.host.config().indicators.find(item => item.definitionId === JOURNAL_INDICATOR_ID);
    this.markers.setSettings(journalMarkerSettings(instance?.settings));
    this.markers.configure(Boolean(instance?.visible && indicatorTimeframeAllowed(instance as IndicatorInstance, seriesAggregation(this.host.config()))), this.host.visible());
  }

  private port() {
    return {
      id: this.host.id,
      root: this.host.frame,
      input: () => this.host.snapshotInput(),
      chart: this.host.engine.chart,
      captureImage: () => this.host.captureImage(),
      currentMarketTime: () => this.host.currentMarketTime(),
      onSaved: (market: JournalMarket) => {
        if (!this.dead && marketIdentity(canonicalMarket(this.host.config())) === marketIdentity(market)) this.host.enableMarkers();
      },
    };
  }

  private addToJournal() {
    this.closeMenu();
    return this.controller.addToJournal(this.port(), this.anchor);
  }

  private copyImage() {
    this.closeMenu();
    return this.controller.copyChartImage(this.port());
  }

  private downloadImage() {
    this.closeMenu();
    return this.controller.downloadChartImage(this.port());
  }

  setContextAnchor(event: ContextMenuEvent) { this.anchor = journalTimeAnchor(event.time,time=>this.host.engine.actualTimeAtAxis(time)); }

  appendContextActions(menu: HTMLElement) {
    for (const { label, action } of ACTIONS) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'chart-object-tree-menu-item';
      button.setAttribute('role', 'menuitem'); button.textContent = label;
      button.dataset.journalMode = action; button.dataset.journalChart = this.host.id;
      menu.append(button);
    }
  }

  private openMenu(x: number, y: number) {
    this.menu.replaceChildren();
    this.appendContextActions(this.menu);
    this.menu.style.left = `${Math.max(4, Math.min(innerWidth - 248, x))}px`;
    this.menu.style.top = `${Math.max(4, Math.min(innerHeight - 100, y))}px`;
    this.menu.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    this.menu.querySelector<HTMLButtonElement>('button')?.focus();
  }

  private closeMenu() { this.menu.hidden = true; this.button.setAttribute('aria-expanded', 'false'); }

  dispose() { this.controller.detachChart(this.host.id); this.dead = true; this.release(); this.abort.abort(); this.markers.dispose(); this.menu.remove(); this.button.remove(); }
}
