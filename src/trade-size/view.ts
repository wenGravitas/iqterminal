import { TYPOGRAPHY_EVENT } from '../typography';
import {isEventCandle,candleAxisPosition} from '../feed/protocol';
import { InvalidationLevel, type Chart, type SeriesApi } from 'openalgo-charts';
import type { FeedClient } from '../feed/client';
import { duration,seriesAggregation, type Candle, type Series } from '../feed/protocol';
import {aggregationKey,aggregationLabel,legacyAggregation} from '../aggregation/spec';
import { anchorTimeAxisToPrimary } from '../chart/primary-time-axis';
import type { Drawable, Scheduler } from '../chart/scheduler';
import { TooltipDwell } from '../tooltip-dwell';
import { formatDateTime, getDisplayTimezone, TIMEZONE_EVENT } from '../timezone';
import {tsizeDisplayAdd} from './amount';
import { TSizeModel } from './model';
import { tsizeClassification, tsizeSettings, type TSizeSettings } from './settings';
import { tsizeListing } from './source';
import { TSizePrimitive, TSIZE_HEADER_HEIGHT, tsizeCompact, tsizeExact, tsizeRange } from './render';
import './trade-size.css';

const MODE_LABELS = { delta: 'Delta', 'bid-ask': 'Bid / Ask', volume: 'Volume', count: 'Count · events' };
export class TSizeView implements Drawable {
  visible = true;
  onSettings?: () => void;
  readonly model = new TSizeModel(); readonly primitive: TSizePrimitive;
  private settings: TSizeSettings; private series: Series; private anchor: SeriesApi; private pane: HTMLElement;
  private abort = new AbortController(); private listeners: Array<() => void> = []; private release?: () => void;
  private configError = ''; private sourceKey = ''; private viewportKey = ''; private dead = false; private times: number[] = []; private hostCandles: readonly Candle[] = [];
  private paintDirty = true; private lastTooltip = '';
  private controls = document.createElement('div'); private summary = document.createElement('span'); private status = document.createElement('span'); private retry = document.createElement('button');
  private empty = document.createElement('div');
  private ranges = document.createElement('div'); private tooltip = document.createElement('div'); private tooltipHost: HTMLElement;
  private controlHome?: HTMLElement; private lastRanges = ''; private hover?: { time: number; group: number; x: number; y: number }; private dwell = new TooltipDwell();
  private dataId: string;
  constructor(private chart: Chart, private feed: FeedClient, private scheduler: Scheduler, chartId: string, instanceId: string, series: Series, settings: unknown, initialPaneIndex = -1) {
    this.series = series; this.settings = tsizeSettings(settings); this.dataId = `trade-size:${chartId}:${instanceId}`;
    const index = initialPaneIndex >= 0 && initialPaneIndex <= chart.panes().length ? initialPaneIndex : chart.panes().length;
    const newPane = index >= chart.panes().length;
    this.anchor = chart.addSeries('line', { paneIndex: index, priceScaleId: 'right', priceFormat: { type: 'custom', formatter: () => '' }, style: { visible: false } });
    this.anchor.priceScale().setOptions({ marginTop: 0, marginBottom: 0, minMove: 0, mode: 'linear' });
    this.pane = chart.panes()[index]!.element; this.pane.dataset.tradeSize = 'true';
    if (newPane) chart.setPaneWeight(index, .32);
    this.tooltipHost = this.pane.closest<HTMLElement>('.chart-stage') ?? this.pane;
    this.primitive = new TSizePrimitive(this.model, () => this.settings, () => this.times); chart.addPrimitive(this.primitive, index);
    this.controls.className = 'tsize-controls'; this.controls.setAttribute('role', 'group'); this.controls.setAttribute('aria-label', 'Trade Size data status');
    this.summary.className = 'tsize-summary'; this.status.className = 'tsize-status'; this.status.setAttribute('role', 'status');
    this.retry.type = 'button'; this.retry.textContent = 'Retry'; this.retry.addEventListener('click', () => this.feed.retryTSize(this.dataId), { signal: this.abort.signal });
    this.controls.append(this.summary, this.status, this.retry); this.pane.append(this.controls);
    this.empty.className='tsize-empty';this.empty.hidden=true;this.pane.append(this.empty);
    this.ranges.className = 'tsize-ranges'; this.ranges.setAttribute('role', 'list'); this.ranges.setAttribute('aria-label', 'Trade size groups · USD proxy'); this.pane.append(this.ranges);
    for (const type of ['pointerdown', 'mousedown', 'dblclick', 'wheel', 'contextmenu']) this.ranges.addEventListener(type, event => { event.stopPropagation(); if (type === 'wheel' || type === 'contextmenu') event.preventDefault(); }, { capture: true, passive: false, signal: this.abort.signal });
    this.tooltip.className = 'tsize-tooltip'; this.tooltip.setAttribute('role', 'tooltip'); this.tooltip.hidden = true; this.tooltipHost.append(this.tooltip);
    this.listeners.push(chart.subscribeCrosshairMove(event => {
      if (!this.visible || event.paneIndex !== this.paneIndex() || !event.point || event.time === null || event.pressed || event.pointerType === 'touch') { this.cancelTooltip(); return; }
      const plot = this.chart.plotRect(this.paneIndex()), groups = this.groups();
      if (!plot || !groups.length) { this.cancelTooltip(); return; }
      const localY = event.point.y - plot.top, rowHeight = (plot.height - TSIZE_HEADER_HEIGHT - 2) / groups.length, row = Math.floor((localY - TSIZE_HEADER_HEIGHT) / rowHeight);
      if (event.point.x < plot.left || event.point.x >= plot.left + plot.width || row < 0 || row >= groups.length) { this.cancelTooltip(); return; }
      const time = this.model.positionAt(event.time*1000), group = groups[row]!;
      this.hover = { time, group, x: event.point.x, y: event.point.y };
      const ready = this.dwell.request(`${time}:${group}`, () => { if (!this.dead && this.hover?.time === time && this.hover.group === group) { this.tooltip.hidden = false; this.scheduler.invalidate(this); } });
      this.tooltip.hidden = !ready; this.scheduler.invalidate(this);
    }));
    for (const event of ['pan', 'zoom', 'resize', 'paneResized', 'paneMoved', 'paneCollapsed', 'paneMaximized'] as const) this.listeners.push(chart.on(event, () => { this.cancelTooltip(); this.viewport(); this.invalidate(); }));
    for (const event of ['pointerdown', 'pointerleave', 'wheel'] as const) this.pane.addEventListener(event, () => this.cancelTooltip(), { capture: true, passive: true, signal: this.abort.signal });
    window.addEventListener('basis-theme-change', () => this.invalidate(), { signal: this.abort.signal });
    window.addEventListener(TYPOGRAPHY_EVENT, () => this.invalidate(), { signal: this.abort.signal });
    window.addEventListener(TIMEZONE_EVENT, () => this.invalidate(), { signal: this.abort.signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancelTooltip(); else this.invalidate(); }, { signal: this.abort.signal });
    anchorTimeAxisToPrimary(chart); this.configure(settings, series);
  }
  paneIndex() { return this.chart.panes().findIndex(pane => pane.element === this.pane); }
  paneElement() { return this.pane; }
  paneControlElement() { return this.controls; }
  setPaneControlHost(home: HTMLElement | null) { if (home === this.controlHome && this.controls.parentElement === (home ?? this.pane)) return; this.controlHome = home ?? undefined; (home ?? this.pane).append(this.controls); }
  configure(value: unknown, series: Series) {
    const settings = tsizeSettings(value), instrument = tsizeListing(series); this.settings = settings; this.series = series; this.model.setInterval(duration[series.interval]);
    const spec=seriesAggregation(series),custom=aggregationKey(spec)!==aggregationKey(legacyAggregation(series.interval));this.model.setAggregation(custom?spec:undefined);
    let boundaries: string[];
    try { boundaries = tsizeClassification(settings); this.configError = ''; }
    catch (error) { this.configError = (error as Error).message; this.release?.(); this.release = undefined; this.sourceKey = ''; this.model.clear(); this.status.textContent = (error as Error).message; this.pane.dataset.state = 'unavailable'; this.invalidate(); return; }
    const key = JSON.stringify([instrument.id, instrument.base, instrument.quote, instrument.quantityUnit ?? 'base', boundaries,...(custom?[aggregationKey(spec)]:[])]);
    if (key !== this.sourceKey) {
      this.release?.(); this.release = undefined; this.sourceKey = key; this.viewportKey = ''; this.model.clear();
      this.release = this.feed.subscribeTSize(this.dataId, { series, boundaries }, event => { if (this.dead || key !== this.sourceKey) return; this.invalidate(this.model.apply(event)); });
    }
    this.lastRanges = ''; this.viewport(); this.invalidate();
  }
  setHostCandles(candles: readonly Candle[]) {
    this.hostCandles = candles;
    const times = [...new Set(candles.slice(-5000).filter(c=>this.model.executionSpec?.kind!=='trend-reversal'||isEventCandle(c)).map(c => this.model.executionSpec?.kind==='trend-reversal'?candleAxisPosition(c)*1000:this.model.positionAt(c.t)))].sort((a, b) => a - b);
    if (times.length !== this.times.length || times.some((time, index) => time !== this.times[index])) {
      this.times = times; this.anchor.setData(times.map(time => ({ time: time / 1000, open: 0, high: 0, low: 0, close: 0, volume: 0 }))); this.viewport(); this.invalidate();
    }
  }
  setExecutionPresentation(domain:string,window:import('../aggregation/execution-retention').ExecutionRetentionWindow|null){if(!this.dead&&this.sourceKey&&this.model.executionSpec?.kind==='trend-reversal')this.feed.setTSizeExecutionPresentation(this.dataId,domain,window);}
  requestOrdinalHistory(from:number,to:number,beforeOrdinal?:number,beforeFirstExecution?:string){if(!this.dead&&this.sourceKey&&this.model.executionSpec?.kind==='trend-reversal')this.feed.setTSizeViewport(this.dataId,from,to,beforeOrdinal,beforeFirstExecution);}
  private viewport() {
    if (!this.sourceKey || this.dead||this.model.executionSpec?.kind==='trend-reversal') return;
    const range = this.chart.timeScale.visibleRange(), from = this.chart.dataLayer.indexToTimeFloat(range.from - 2) * 1000, to = this.chart.dataLayer.indexToTimeFloat(range.to + 2) * 1000;
    if (Number.isFinite(from) && Number.isFinite(to) && to > from) { const start = Math.floor(from / 60000) * 60000, end = Math.ceil(to / 60000) * 60000, key = `${this.sourceKey}:${start}:${end}`; if (key !== this.viewportKey) { this.viewportKey = key; this.feed.setTSizeViewport(this.dataId, start, end); } }
  }
  setVisible(visible: boolean) { this.visible = visible; this.controls.hidden = !visible; this.ranges.hidden = !visible; if (!visible) this.cancelTooltip(); else this.invalidate(); }
  private groups() { return [6, 5, 4, 3, 2, 1, 0].filter(group => this.settings.groups[group]); }
  private invalidate(paint = true) { if (!this.dead) { if (paint) { this.paintDirty = true; this.primitive.update(); } this.scheduler.invalidate(this); } }
  private cancelTooltip() { this.dwell.clear(); this.hover = undefined; this.tooltip.hidden = true; this.lastTooltip = ''; }
  draw() {
    if (this.dead || !this.visible) return;
    const info = this.model.info, s = this.settings;
    this.summary.textContent = `${MODE_LABELS[s.mode]} · Min ${s.mode === 'count' ? `${s.minimumCount} events` : `$${tsizeCompact(s.minimum)}`}`;
    this.summary.title = 'Trade Size follows this chart instrument and timeframe. Bars use the selected normalization; minimum values hide presentation only.';
    const state = this.configError ? 'unavailable' : info?.state ?? 'loading'; this.pane.dataset.state = state;
    this.status.textContent = state === 'unavailable' ? 'Unavailable' : state === 'stale' ? 'Stale' : info?.loadingPages ? `History ${info.loadedPages}/${info.loadedPages + info.loadingPages}` : info?.coverage.kind === 'session' ? 'Session only' : state === 'loading' ? 'Loading' : info?.coverage.gaps.length ? 'Gapped history' : info?.semantics.includes('aggregate') ? 'Aggregate trades' : '';
    this.status.title = this.configError || info?.message || this.status.textContent; this.status.setAttribute('aria-label', info?.message ?? 'Trade Size loading');
    this.retry.hidden = !['stale', 'unavailable'].includes(state);
    this.empty.hidden = state !== 'unavailable' || this.model.observations > 0 || !this.groups().length;this.empty.textContent = this.configError || info?.message || 'Trade Size data unavailable. Use Retry.';
    const plot = this.chart.plotRect(this.paneIndex()), groups = this.groups();
    if (plot) {
      const axis = this.chart.priceAxisLayout(this.paneIndex()).find(axis => axis.scaleId === 'right' && axis.side === 'right');
      const width = axis?.width ?? 65, rowHeight = Math.max(0, (plot.height - TSIZE_HEADER_HEIGHT - 2) / Math.max(1, groups.length));
      this.ranges.style.left = `${axis?.x ?? plot.width}px`; this.ranges.style.width = `${width}px`; this.ranges.style.top = `${TSIZE_HEADER_HEIGHT}px`; this.ranges.style.height = `${Math.max(0, plot.height - TSIZE_HEADER_HEIGHT - 2)}px`;
      this.ranges.style.backgroundColor = s.backgroundColor; this.ranges.style.borderColor = s.borderColor;
      const bounds = info?.boundaries ?? (() => { try { return tsizeClassification(s); } catch { return []; } })();
      const labelsKey = JSON.stringify([bounds, groups]);
      if (labelsKey !== this.lastRanges) { this.lastRanges = labelsKey; this.ranges.replaceChildren(); if (bounds.length === 6) for (const group of groups) {
        const label = document.createElement('span'); label.setAttribute('role', 'listitem'); label.dataset.group = String(group + 1); label.textContent = tsizeRange(group, bounds); label.title = `Level ${group + 1} · ${tsizeRange(group, bounds, false)} USD proxy`; label.setAttribute('aria-label', label.title); this.ranges.append(label);
      } }
      this.ranges.style.fontSize = `${Math.max(8, Math.min(11, s.fontSize, rowHeight - 2))}px`;
      for (const child of this.ranges.children) (child as HTMLElement).style.height = `${rowHeight}px`;
      if (this.hover && !this.tooltip.hidden) this.drawTooltip(this.hover);
    }
    if (this.paintDirty) { this.paintDirty = false; this.anchor.priceScale().setPriceFormatter(() => ''); this.chart.invalidate(mask => mask.invalidatePane(this.paneIndex(), { level: InvalidationLevel.Light, autoScale: true })); }
  }
  private drawTooltip(hover: NonNullable<TSizeView['hover']>) {
    const info = this.model.info; if (!info) { this.tooltip.hidden = true; return; }
    const tooltipKey = `${hover.time}:${hover.group}:${this.model.revision}:${getDisplayTimezone()}`;
    if (tooltipKey !== this.lastTooltip) {
    this.lastTooltip = tooltipKey;
    const bar = this.model.barAt(hover.time), cell = bar.cells[hover.group]!, quality = this.model.quality(hover.time), title = document.createElement('strong');
    title.textContent = `${formatDateTime(bar.execution?.openTimeMs??hover.time, getDisplayTimezone())}${this.model.executionSpec?` · ${aggregationLabel(this.model.executionSpec)}`:''} · Level ${hover.group + 1}`;
    const range = document.createElement('div'); range.textContent = `${tsizeRange(hover.group, info.boundaries, false)} ${info.instrument.quote} · USD proxy`;
    const table = document.createElement('dl');
    for (const [label, value] of [['Aggressive buy', tsizeExact(cell.buy)], ['Aggressive sell', tsizeExact(cell.sell)], ['Delta', tsizeExact(tsizeDisplayAdd(cell.buy, cell.sell, true))], ['Total notional', tsizeExact(tsizeDisplayAdd(cell.buy, cell.sell))], ['Buy events', String(cell.buyCount)], ['Sell events', String(cell.sellCount)], ['Total events', String(cell.buyCount + cell.sellCount)]] as const) {
      const term = document.createElement('dt'), detail = document.createElement('dd'); term.textContent = label; detail.textContent = quality === 'unknown' ? 'Unavailable' : value; table.append(term, detail);
    }
    const coverage = document.createElement('div'); coverage.className = 'tsize-tooltip-note'; coverage.textContent = quality === 'unknown' ? 'This interval is not loaded or not recorded.' : info.coverage.kind === 'session' ? 'Partial session observations; no historical or reconnect backfill.' : quality === 'partial' ? 'Developing or partially observed candle; gaps are not zero volume.' : 'Complete through the recorded interval.';
    const semantics = document.createElement('div'); semantics.className = 'tsize-tooltip-note'; semantics.textContent = info.semantics.includes('aggregate') ? 'Counts are published aggregate events, not individual fills or parent orders.' : 'Counts are observed published trade IDs; parent orders are not reconstructed.';
    this.tooltip.replaceChildren(title, range, table, coverage, semantics); this.tooltip.dataset.time = String(bar.execution?.openTimeMs??hover.time);this.tooltip.dataset.candle=bar.execution?.id??''; this.tooltip.dataset.group = String(hover.group + 1);
    }
    const width = this.tooltip.offsetWidth, height = this.tooltip.offsetHeight, hostWidth = this.tooltipHost.clientWidth, hostHeight = this.tooltipHost.clientHeight;
    let left = hover.x + 12, top = hover.y + 12; if (left + width > hostWidth - 4) left = hover.x - width - 12; if (top + height > hostHeight - 4) top = hover.y - height - 12;
    this.tooltip.style.left = `${Math.max(4, Math.min(hostWidth - width - 4, left))}px`; this.tooltip.style.top = `${Math.max(4, Math.min(hostHeight - height - 4, top))}px`;
  }
  diagnostics() { return { paneIndex: this.paneIndex(), settings: this.settings, model: this.model.diagnostics(), render: { ...this.primitive.metrics, samples: [...this.primitive.samples] }, geometry: this.primitive.geometry, hostTimes: this.times.slice(-16) }; }
  dispose() {
    if (this.dead) return; this.dead = true; this.release?.(); this.abort.abort(); this.dwell.dispose(); this.listeners.forEach(release => release()); this.scheduler.remove(this);
    this.chart.removePrimitive(this.primitive); this.controls.remove(); this.empty.remove(); this.ranges.remove(); this.tooltip.remove(); this.anchor.remove(); this.pane.removeAttribute('data-trade-size'); anchorTimeAxisToPrimary(this.chart);
  }
}
