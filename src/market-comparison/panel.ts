import { workspacePanelVisible, onWorkspaceVisibilityChange } from '../workspaces/visibility';
import type { ComparisonHandle, CrosshairMoveEvent, SeriesApi, Chart as OpenAlgoChart, SeriesDataItem } from 'openalgo-charts';
import { comparisonController, createChart, epochMsToUtcSeconds } from 'openalgo-charts';
import type { IDockviewPanelProps, IContentRenderer, DockviewGroupPanel } from 'dockview-core';
import type { Scheduler, Drawable } from '../chart/scheduler';
import type { FeedClient } from '../feed/client';
import type { Candle } from '../feed/protocol';
import {
  comparisonMarket, comparisonMarkets, comparisonStepMs, comparisonWindowMs,
  type ComparisonEvent, type ComparisonMarketId, type ComparisonStatus,
} from '../feed/comparison';
import { currentTheme, THEME_EVENT, chartTheme } from '../theme';
import { TYPOGRAPHY_EVENT } from '../typography';
import { getDisplayTimezone, TIMEZONE_EVENT } from '../timezone';
import { ComparisonEndpointGuides, type ComparisonEndpoint } from './endpoint-guides';
import { AxisGrid } from '../chart/axis-grid';
import { indicatorIcon } from '../indicators/icons';
import {
  comparisonRequest, comparisonDirection, defaultMarketComparisonConfig, marketComparisonConfig,
  MARKET_COMPARISON_COLORS, setMarketComparisonColor, setMarketComparisonInterval,
  setMarketComparisonSymbols, setMarketComparisonVisibility,
  type MarketComparisonConfig,
} from './model';

const MIN_LABEL_GAP = 13;
const LABEL_COLUMN_WIDTH = 64;
const dataItems = (candles: readonly Candle[]): SeriesDataItem[] => candles.map(candle => ({
  time: epochMsToUtcSeconds(candle.t), open: candle.o, high: candle.h, low: candle.l, close: candle.c, volume: candle.v,
}));

interface SourceState {
  candles: Candle[];
  status: ComparisonStatus;
  lastEventAt: number;
}

/** Routes OpenAlgo's own canvas frames through the terminal's single visible-chart scheduler. */
class ScheduledComparisonChart implements Drawable {
  visible = false;
  readonly chart: OpenAlgoChart;
  readonly stats = { draws: 0, frameIntervalsMs: [] as number[], lastDrawAt: 0 };
  private callbacks = new Map<number, () => void>();
  private nextHandle = 0;
  private dead = false;
  get pendingFrames() { return this.callbacks.size; }

  constructor(container: HTMLElement, private scheduler: Scheduler, private afterDraw: () => void) {
    this.chart = createChart(container, {
      raf: {
        schedule: callback => { const handle = ++this.nextHandle; this.callbacks.set(handle, callback); this.scheduler.invalidate(this); return handle; },
        cancel: handle => { this.callbacks.delete(handle); if (!this.callbacks.size) this.scheduler.remove(this); },
      },
      renderer: 'canvas2d', theme: chartTheme(currentTheme()), timezone: getDisplayTimezone(),
      branding: false, watermark: false, timeNavigator: false, shortcuts: false, doubleClick: 'none',
      priceAxisWidth: LABEL_COLUMN_WIDTH, timeAxisHeight: 20,
      grid: { vertLines: false, horzLines: false, spacing: 90, vertColor: chartTheme(currentTheme()).grid, horzColor: chartTheme(currentTheme()).grid, lineWidth: 1 },
      timeScale: { barSpacing: 7, minBarSpacing: 0.08, maxBarSpacing: 320, rightOffset: 2 },
      navigation: { panEnabled: true, zoomEnabled: true, mousePan: 'both', defaultVisibleBars: 120, defaultBarSpacing: 7 },
      zoomAnchor: 'cursor', animZoom: false, animAutoscale: false,
      priceFormatter: value => Number(value).toFixed(2),
      ariaLabel: 'Market Comparison. Lines show percent change from their common visible starting candle. Drag to pan; wheel to zoom.',
    });
  }

  draw() {
    if (this.dead || !this.visible || document.hidden) return;
    const now = performance.now();
    if (this.stats.lastDrawAt) {
      this.stats.frameIntervalsMs.push(now - this.stats.lastDrawAt);
      if (this.stats.frameIntervalsMs.length > 1000) this.stats.frameIntervalsMs.shift();
    }
    this.stats.lastDrawAt = now;
    const pending = [...this.callbacks.values()];
    this.callbacks.clear();
    for (const callback of pending) { callback(); this.stats.draws++; }
    this.afterDraw();
  }

  invalidate() { if (!this.dead) this.scheduler.invalidate(this); }

  dispose() {
    if (this.dead) return;
    this.dead = true; this.callbacks.clear(); this.scheduler.remove(this); this.chart.destroy();
  }
}

/** Dockable native DOM workspace with one primary BTC line and managed comparison handles. */
export class MarketComparisonPanel implements IContentRenderer {
  readonly element = document.createElement('section');
  private params!: IDockviewPanelProps;
  private config: MarketComparisonConfig = defaultMarketComparisonConfig();
  private sources = new Map<ComparisonMarketId, SourceState>();
  private handles = new Map<ComparisonMarketId, ComparisonHandle>();
  private currentPrimary: ComparisonMarketId | null = null;
  private chartHost?: ScheduledComparisonChart;
  private controller?: ReturnType<typeof comparisonController>;
  private primarySeries?: SeriesApi;
  private release?: () => void;
  private feedGeneration = 0;
  private disposed = false;
  private applyingViewport = false;
  // Tick guides and end labels share one native percentage-axis column.
  private priceGrid = new AxisGrid(getDisplayTimezone(), { time: false });
  private endpointGuides = new ComparisonEndpointGuides(() => this.currentEndpoints(), () => this.config.showPriceLines);
  private viewportAdjusted = false;
  private compactViewport?: { from: number; to: number };
  private constraintGroup?: DockviewGroupPanel;
  private releaseGroupConstraints?: () => void;
  private lastFollowTime = -Infinity;
  private initialViewSet = false;
  private pendingWindowHistory = false;
  private currentBaseline: number | null = null;
  private displayZone = getDisplayTimezone();
  private pageVisible = !document.hidden;
  private dockVisible = false;
  private listeners: { dispose(): void }[] = [];
  private abort = new AbortController();

  private toolbar = document.createElement('header');
  private marketsButton = document.createElement('button');
  private windowSelect = document.createElement('select');
  private intervalSelect = document.createElement('select');
  private followButton = document.createElement('button');
  private priceLinesButton = document.createElement('button');
  private compactButton = document.createElement('button');
  private retryButton = document.createElement('button');
  private stage = document.createElement('div');
  private chartSurface = document.createElement('div');
  private labelLayer = document.createElement('div');
  private message = document.createElement('div');
  private readout = document.createElement('div');
  private legend = document.createElement('div');
  private status = document.createElement('footer');
  private marketDialog = document.createElement('dialog');
  private dialogList = document.createElement('div');
  private dialogStatus = document.createElement('p');
  private dialogApply = document.createElement('button');
  private draft = new Map<ComparisonMarketId, { selected: boolean; visible: boolean; color: string }>();

  constructor(private feed: FeedClient, private scheduler: Scheduler, private save: () => void,
    private onInstance: (id: string, panel: MarketComparisonPanel | null) => void = () => {}) {
    this.element.className = 'market-comparison-panel';
    this.toolbar.className = 'market-comparison-toolbar';
    this.marketsButton.type = 'button'; this.marketsButton.setAttribute('aria-label', 'Choose comparison markets');
    this.windowSelect.setAttribute('aria-label', 'Comparison window');
    for (const [value, label] of [['1h', '1H'], ['4h', '4H'], ['24h', '24H']]) this.windowSelect.add(new Option(label, value));
    this.intervalSelect.setAttribute('aria-label', 'Candle interval');
    for (const [value, label] of [['1m', '1M'], ['5m', '5M'], ['15m', '15M']]) this.intervalSelect.add(new Option(label, value));
    this.followButton.type = 'button'; this.followButton.className = 'market-comparison-follow chart-latest-button';
    this.followButton.append(indicatorIcon('latest'));
    this.compactButton.type = 'button'; this.compactButton.className = 'market-comparison-compact chart-latest-button';
    this.retryButton.type = 'button'; this.retryButton.textContent = 'RETRY'; this.retryButton.title = 'Retry direct Hyperliquid history and stream'; this.retryButton.hidden = true;
    this.priceLinesButton.type = 'button'; this.priceLinesButton.className = 'market-comparison-price-lines chart-latest-button';
    this.priceLinesButton.append(indicatorIcon('price-line'));
    this.toolbar.append(this.compactButton, this.marketsButton, this.windowSelect, this.intervalSelect, this.priceLinesButton, this.followButton, this.retryButton);
    this.stage.className = 'market-comparison-stage';
    this.chartSurface.className = 'market-comparison-canvas-host';
    this.labelLayer.className = 'market-comparison-labels'; this.labelLayer.setAttribute('aria-hidden', 'true');
    this.labelLayer.setAttribute('role', 'list'); this.labelLayer.setAttribute('aria-label', 'Comparison instrument changes');
    this.message.className = 'market-comparison-message'; this.message.hidden = true; this.message.setAttribute('role', 'status');
    this.readout.className = 'market-comparison-readout'; this.readout.setAttribute('aria-live', 'polite');
    this.stage.append(this.chartSurface, this.labelLayer, this.message, this.readout);
    this.legend.className = 'market-comparison-legend'; this.legend.setAttribute('aria-label', 'Comparison line values');
    this.status.className = 'market-comparison-status'; this.status.setAttribute('role', 'status');
    this.element.append(this.toolbar, this.stage, this.legend, this.status);
    this.buildDialog();
    this.element.append(this.marketDialog);
    this.bindEvents();
  }

  init(params: IDockviewPanelProps) {
    this.params = params;
    this.onInstance(params.api.id, this);
    this.config = marketComparisonConfig(params.params);
    params.api.updateParameters(this.config);
    params.api.setTitle('Market Comparison');
    this.chartHost = new ScheduledComparisonChart(this.chartSurface, this.scheduler, () => this.renderRightLabels());
    this.primarySeries = this.chartHost.chart.addSeries('line', { style: { color: MARKET_COMPARISON_COLORS.BTC, precision: 2, priceLineVisible: this.config.showPriceLines, lastValueVisible: false, title: 'BTC' } });
    this.chartHost.chart.addPrimitive(this.priceGrid);
    this.chartHost.chart.addPrimitive(this.endpointGuides);
    this.syncPriceAxisSpace();
    this.controller = comparisonController(this.chartHost.chart, { mode: 'percentage', baseline: 'common' });
    this.controller.setBaseline('common');
    this.listeners.push(...[
      this.chartHost.chart.subscribeCrosshairMove(event => this.updateReadout(event)),
      this.chartHost.chart.on('pan', () => this.onViewportChange()),
      this.chartHost.chart.on('zoom', () => this.onViewportChange()),
      this.chartHost.chart.on('resize', () => {
        this.syncPriceAxisSpace();
        if (this.config.compact && this.compactViewport) this.restoreViewport(this.compactViewport);
        const source = this.currentPrimary ? this.sources.get(this.currentPrimary) : undefined;
        if (!this.config.compact && this.config.follow === 'live' && !this.viewportAdjusted && this.initialViewSet && !this.pendingWindowHistory && source?.status.historyPending !== true) this.followWindow(true);
        this.chartHost?.invalidate();
      }),
    ].map(dispose => ({ dispose })));
    this.listeners.push(onWorkspaceVisibilityChange(params.api, () => this.setDockVisible(workspacePanelVisible(params.api))),
      params.api.onDidGroupChange(() => this.syncMinimumWidth()),
      params.api.onDidDimensionsChange(() => { this.chartHost?.invalidate(); }));
    this.setDockVisible(workspacePanelVisible(params.api));
    this.syncControls();
    this.syncSubscription();
    this.refresh();
  }

  private bindEvents() {
    const options = { signal: this.abort.signal };
    this.marketsButton.addEventListener('click', () => this.openMarketDialog(), options);
    this.windowSelect.addEventListener('change', () => this.applyConfig({ ...this.config, window: this.windowSelect.value as MarketComparisonConfig['window'] }), options);
    this.intervalSelect.addEventListener('change', () => this.changeInterval(this.intervalSelect.value as MarketComparisonConfig['interval']), options);
    this.priceLinesButton.addEventListener('click', () => this.applyConfig({ ...this.config, showPriceLines: !this.config.showPriceLines }), options);
    this.followButton.addEventListener('click', () => this.setFollow(this.viewportAdjusted || this.config.follow !== 'live'), options);
    this.compactButton.addEventListener('click', () => {
      const compact = !this.config.compact;
      const expandedWidth = compact ? Math.max(240, Math.min(32768, Math.round(this.params.api.group.width))) : this.config.expandedWidth;
      if (compact) {
        this.compactViewport = this.captureViewport() ?? undefined;
        this.element.style.setProperty('--comparison-compact-chart-width', `${Math.max(240, this.chartSurface.clientWidth)}px`);
      } else {
        this.element.style.removeProperty('--comparison-compact-chart-width');
        this.compactViewport = undefined;
      }
      this.applyConfig({ ...this.config, compact, expandedWidth });
      this.params.api.setSize({ width: compact ? 112 : expandedWidth ?? 240 });
    }, options);
    this.retryButton.addEventListener('click', () => this.feed.retryComparison(this.params.api.id), options);
    this.marketDialog.addEventListener('click', event => {
      if (event.target === this.marketDialog) this.marketDialog.close();
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-comparison-action]');
      if (!button) return;
      if (button.dataset.comparisonAction === 'cancel') this.marketDialog.close();
      if (button.dataset.comparisonAction === 'apply') this.applyMarketDraft();
    }, options);
    this.marketDialog.addEventListener('change', event => this.onDialogChange(event), options);
    window.addEventListener(THEME_EVENT, () => {
      this.chartHost?.chart.applyOptions({ theme: chartTheme(currentTheme()) });
      this.chartHost?.invalidate();
    }, options);
    window.addEventListener(TYPOGRAPHY_EVENT, () => { this.chartHost?.chart.applyOptions({ theme: chartTheme(currentTheme()) }); this.chartHost?.invalidate(); }, options);
    window.addEventListener(TIMEZONE_EVENT, event => {
      const detail = (event as CustomEvent<{ zone?: string }>).detail;
      this.displayZone = detail?.zone ?? getDisplayTimezone();
      this.syncBaseline(); this.updateReadout(); this.priceGrid.setTimezone(this.displayZone); this.chartHost?.chart.setTimezone(this.displayZone); this.chartHost?.invalidate();
    }, options);
    document.addEventListener('visibilitychange', () => { this.pageVisible = !document.hidden; this.syncVisibleState(); }, options);
  }

  private buildDialog() {
    this.marketDialog.className = 'market-comparison-dialog'; this.marketDialog.setAttribute('aria-label', 'Select comparison markets');
    const header = document.createElement('header'), heading = document.createElement('h2'); heading.textContent = 'Markets'; header.append(heading);
    const help = document.createElement('p'); help.className = 'market-comparison-dialog-help';
    help.textContent = 'Hyperliquid perpetuals · xyz markets are HIP-3 macro proxies.';
    this.dialogList.className = 'market-comparison-dialog-list';
    this.dialogStatus.className = 'market-comparison-dialog-status'; this.dialogStatus.setAttribute('role', 'status');
    const footer = document.createElement('footer'), cancel = document.createElement('button');
    cancel.type = 'button'; cancel.textContent = 'Cancel'; cancel.dataset.comparisonAction = 'cancel';
    this.dialogApply.type = 'button'; this.dialogApply.textContent = 'Apply'; this.dialogApply.dataset.comparisonAction = 'apply'; this.dialogApply.className = 'primary';
    footer.append(cancel, this.dialogApply);
    this.marketDialog.append(header, help, this.dialogList, this.dialogStatus, footer);
  }

  private openMarketDialog() {
    this.draft.clear();
    for (const market of comparisonMarkets) {
      const saved = this.config.instruments.find(item => item.identity.symbol === market.id);
      this.draft.set(market.id, { selected: Boolean(saved), visible: saved?.visible ?? true, color: saved?.color ?? MARKET_COMPARISON_COLORS[market.id] });
    }
    this.dialogStatus.textContent = '';
    this.renderDialog(); this.marketDialog.showModal();
  }

  private renderDialog() {
    const fragment = document.createDocumentFragment();
    const visibleCount = [...this.draft.values()].filter(value => value.selected && value.visible).length;
    for (const market of comparisonMarkets) {
      const value = this.draft.get(market.id)!;
      const row = document.createElement('div'); row.className = 'market-comparison-choice';
      const selected = document.createElement('input'); selected.type = 'checkbox'; selected.dataset.marketSelected = market.id; selected.checked = value.selected;
      selected.setAttribute('aria-label', `Include ${market.label}`);
      const copy = document.createElement('span'); copy.className = 'market-comparison-choice-copy';
      const title = document.createElement('strong'); title.textContent = market.label; title.title = market.description;
      const detail = document.createElement('small'); detail.textContent = `${market.symbol} · Hyperliquid ${market.dex || 'perpetuals'}`;
      const current = this.sources.get(market.id)?.status;
      const state = document.createElement('small'); state.className = 'market-comparison-choice-state'; state.textContent = current?.state === 'unavailable' ? 'Unavailable' : current?.state === 'failed' ? 'History failed' : '';
      copy.append(title, detail); if (state.textContent) copy.append(state);
      const visible = document.createElement('input'); visible.type = 'checkbox'; visible.dataset.marketVisible = market.id;
      visible.checked = value.selected && value.visible;
      visible.disabled = !value.selected || (value.visible && visibleCount === 1);
      visible.setAttribute('aria-label', `Show ${market.label}`); visible.title = 'Show or hide this line';
      const color = document.createElement('input'); color.type = 'color'; color.value = value.color; color.dataset.marketColor = market.id; color.disabled = !value.selected;
      color.setAttribute('aria-label', `${market.label} line color`);
      row.append(selected, copy, visible, color); fragment.append(row);
    }
    this.dialogList.replaceChildren(fragment);
    const anyVisible = [...this.draft.values()].some(value => value.selected && value.visible);
    this.dialogApply.disabled = !anyVisible;
    if (!anyVisible && this.dialogStatus.textContent !== 'Keep at least one selected line visible.') this.dialogStatus.textContent = 'Keep at least one selected line visible.';
  }

  private onDialogChange(event: Event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const symbol = (input.dataset.marketSelected ?? input.dataset.marketVisible ?? input.dataset.marketColor) as ComparisonMarketId | undefined;
    if (!symbol) return;
    const draft = this.draft.get(symbol); if (!draft) return;
    if (input.dataset.marketSelected) draft.selected = input.checked;
    else if (input.dataset.marketVisible) draft.visible = input.checked;
    else draft.color = input.value;
    if (input.dataset.marketSelected) this.dialogStatus.textContent = '';
    this.renderDialog();
  }

  private applyMarketDraft() {
    const symbols = comparisonMarkets.filter(market => this.draft.get(market.id)?.selected).map(market => market.id);
    if (!symbols.length || !symbols.some(symbol => this.draft.get(symbol)?.visible)) {
      this.dialogStatus.textContent = 'Keep at least one selected line visible.'; return;
    }
    let next = setMarketComparisonSymbols(this.config, symbols);
    for (const symbol of symbols) {
      next = setMarketComparisonVisibility(next, symbol, this.draft.get(symbol)!.visible);
      next = setMarketComparisonColor(next, symbol, this.draft.get(symbol)!.color);
    }
    this.marketDialog.close();
    this.applyConfig(next);
  }

  private changeInterval(interval: MarketComparisonConfig['interval']) {
    if (interval === this.config.interval) return;
    this.sources.clear(); this.initialViewSet = false; this.lastFollowTime = -Infinity; this.currentBaseline = null;
    this.applyConfig(setMarketComparisonInterval(this.config, interval), true);
  }

  private applyConfig(value: MarketComparisonConfig, forceFeed = false) {
    const previousWindow = this.config.window;
    const previousRequest = JSON.stringify(comparisonRequest(this.config));
    const next = marketComparisonConfig(value);
    this.config = next;
    const resetLiveWindow = next.follow === 'live' && (forceFeed || next.window !== previousWindow);
    if (resetLiveWindow) {
      this.viewportAdjusted = false;
      this.initialViewSet = false; this.lastFollowTime = -Infinity;
      this.pendingWindowHistory = next.window !== previousWindow;
    }
    this.params.api.updateParameters(next); this.save(); this.syncControls();
    if (forceFeed || previousRequest !== JSON.stringify(comparisonRequest(next))) this.syncSubscription();
    this.syncChartData(); this.refresh();
  }

  private syncControls() {
    this.priceLinesButton.title = this.config.showPriceLines ? 'Hide price lines' : 'Show price lines';
    this.priceLinesButton.setAttribute('aria-label', this.priceLinesButton.title);
    this.priceLinesButton.setAttribute('aria-pressed', String(this.config.showPriceLines));
    this.element.dataset.compact = String(this.config.compact);
    this.labelLayer.setAttribute('aria-hidden', String(!this.config.compact));
    this.syncMinimumWidth();
    this.compactButton.title = this.config.compact ? 'Show comparison chart' : 'Compact mode';
    this.compactButton.setAttribute('aria-label', this.compactButton.title);
    this.compactButton.setAttribute('aria-pressed', String(this.config.compact));
    const compactIcon = this.config.compact ? 'pane-expand' : 'pane-collapse';
    if (this.compactButton.dataset.icon !== compactIcon) {
      this.compactButton.replaceChildren(indicatorIcon(compactIcon)); this.compactButton.dataset.icon = compactIcon;
    }
    this.windowSelect.value = this.config.window; this.intervalSelect.value = this.config.interval;
    const selected = this.config.instruments.length;
    this.marketsButton.textContent = `Markets · ${selected}`;
    this.marketsButton.title = this.config.instruments.map(item => comparisonMarket(item.identity.symbol)?.symbol).join(' · ');
    const live = this.config.follow === 'live';
    this.followButton.setAttribute('aria-label', live && !this.viewportAdjusted ? 'Pause following latest candles' : 'Return to latest candles');
    this.followButton.setAttribute('aria-pressed', String(live));
    this.followButton.title = live
      ? this.viewportAdjusted ? 'Live data · adjusted view · click to return to the live window' : 'Following the newest shared candle · click to pause'
      : 'Viewport is paused · click to return to the live window';
    this.followButton.dataset.state = live ? 'live' : 'paused';
  }

  private syncSubscription() {
    this.release?.(); this.release = undefined;
    const generation = ++this.feedGeneration;
    const request = comparisonRequest(this.config);
    this.release = this.feed.subscribeComparison(this.params.api.id, request, event => {
      if (this.disposed || generation !== this.feedGeneration) return;
      this.onFeedEvent(event);
    });
  }

  private restoreGroupMinimum() {
    const group = this.constraintGroup;
    if (!group) return;
    const active = group.activePanel?.id === this.params.api.id
      ? group.panels.find(panel => panel.id !== this.params.api.id) : group.activePanel;
    if (active) group.api.setConstraints({ minimumWidth: active.minimumWidth ?? 100 });
  }

  private syncMinimumWidth() {
    const group = this.params.api.group;
    if (this.constraintGroup !== group) {
      this.releaseGroupConstraints?.(); this.restoreGroupMinimum();
      this.constraintGroup = group;
      const listener = group.api.onDidActivePanelChange(() => this.syncMinimumWidth());
      this.releaseGroupConstraints = () => listener.dispose();
    }
    const active = group.activePanel;
    const minimumWidth = active?.id === this.params.api.id && this.config.compact ? 104 : active?.minimumWidth ?? 240;
    if (group.minimumWidth !== minimumWidth) group.api.setConstraints({ minimumWidth });
  }

  private onFeedEvent(event: ComparisonEvent) {
    const symbol = event.identity.symbol;
    const instrument = this.config.instruments.find(item => item.identity.symbol === symbol);
    if (!instrument || event.identity.interval !== this.config.interval) return;
    if (this.pendingWindowHistory && event.type === 'comparison-snapshot' && event.status.historyPending !== true) this.pendingWindowHistory = false;
    let source = this.sources.get(symbol);
    if (!source) {
      source = { candles: [], status: event.status, lastEventAt: Date.now() };
      this.sources.set(symbol, source);
    }
    source.status = event.status; source.lastEventAt = Date.now();
    if (event.type === 'comparison-snapshot') source.candles = event.candles.slice(-5000);
    else if (event.type === 'comparison-patch') {
      const byTime = new Map(source.candles.map(candle => [candle.t, candle]));
      for (const candle of event.candles) byTime.set(candle.t, candle);
      source.candles = [...byTime.values()].sort((a, b) => a.t - b.t).slice(-5000);
    }
    this.syncChartData(); this.refresh(); this.chartHost?.invalidate();
  }

  private usableVisible() {
    return comparisonMarkets.map(market => {
      const configured = this.config.instruments.find(item => item.identity.symbol === market.id);
      const source = this.sources.get(market.id);
      if (!configured?.visible || !source?.candles.length || source.status.state === 'unavailable' || source.status.state === 'failed') return null;
      return { market, configured, source };
    }).filter((item): item is NonNullable<typeof item> => item !== null);
  }

  private syncPriceAxisSpace() {
    const chart = this.chartHost?.chart;
    if (!chart) return;
    // Keep one compact native scale; end labels share it with percentage ticks.
    const side = this.chartSurface.clientWidth < LABEL_COLUMN_WIDTH + 136 ? 'hidden' : 'right';
    const pane = chart.primaryPaneIndex();
    const placement = chart.priceAxisPlacement(pane, 'right');
    if (placement?.side === side && placement.order === 0) return;
    const applying = this.applyingViewport;
    this.applyingViewport = true;
    try { chart.setPriceAxisPlacement(pane, 'right', side, 0); }
    finally { this.applyingViewport = applying; }
  }

  private syncChartData() {
    if (!this.chartHost || !this.controller || !this.primarySeries) return;
    const usable = this.usableVisible();
    const nextPrimary = usable[0]?.market.id ?? null;
    const viewport = this.captureViewport();
    if (nextPrimary !== this.currentPrimary) {
      this.controller.clear(); this.handles.clear();
      this.currentPrimary = nextPrimary;
      if (nextPrimary) {
        const first = usable[0]!;
        this.primarySeries.applyOptions({ color: first.configured.color, title: first.market.shortLabel, visible: true, priceLineVisible: this.config.showPriceLines });
        this.primarySeries.setData(dataItems(first.source.candles));
      } else this.primarySeries.setData([]);
    } else if (nextPrimary) {
      const primary = usable[0]!;
      this.primarySeries.applyOptions({ color: primary.configured.color, title: primary.market.shortLabel, visible: true, priceLineVisible: this.config.showPriceLines });
      this.primarySeries.setData(dataItems(primary.source.candles));
    }
    const targetSymbols = new Set(usable.slice(1).map(item => item.market.id));
    for (const [symbol, handle] of [...this.handles]) if (!targetSymbols.has(symbol)) {
      this.controller.remove(handle); this.handles.delete(symbol);
    }
    for (const item of usable.slice(1)) {
      const bars = dataItems(item.source.candles);
      const handle = this.handles.get(item.market.id);
      if (handle) {
        handle.series.applyOptions({ color: item.configured.color, priceLineVisible: this.config.showPriceLines });
        handle.setBars(bars);
      }
      else this.handles.set(item.market.id, this.controller.add({ symbol: item.market.shortLabel, bars, color: item.configured.color,
        style: { color: item.configured.color, precision: 2, priceLineVisible: this.config.showPriceLines, lastValueVisible: false, title: item.market.shortLabel } }));
    }
    this.controller.setBaseline('common');
    if (this.config.follow === 'live' && !this.viewportAdjusted && nextPrimary) {
      const latest = usable[0]!.source.candles.at(-1)?.t ?? -Infinity;
      if (!this.pendingWindowHistory && usable[0]!.source.status.historyPending !== true
        && (!this.initialViewSet || latest > this.lastFollowTime)) this.followWindow(!this.initialViewSet);
      this.lastFollowTime = latest;
    } else if (viewport) this.restoreViewport(viewport);
    if (this.handles.size === 0 && nextPrimary) this.applySingleSeriesPercentScale(usable[0]!.source.candles);
    this.refreshBaseline();
    this.refreshLineReadout();
    if (this.config.compact) this.compactViewport = this.captureViewport() ?? undefined;
  }

  private applySingleSeriesPercentScale(candles: readonly Candle[]) {
    const chart = this.chartHost?.chart;
    const pane = chart?.panes()[chart.primaryPaneIndex()];
    if (!chart || !pane) return;
    pane.priceScale.setOptions({ mode: 'percentage' });
    const baseline = this.singleBaselineCandle(candles);
    pane.priceScale.setBaseline(baseline?.c ?? null);
  }

  private singleBaselineCandle(candles: readonly Candle[] = this.currentPrimary ? this.sources.get(this.currentPrimary)?.candles ?? [] : []) {
    const chart = this.chartHost?.chart;
    const range = chart?.getVisibleLogicalRange();
    if (!chart || !candles.length) return undefined;
    const time = range ? chart.dataLayer.indexToTimeFloat(range.from) : epochMsToUtcSeconds(candles[0]!.t);
    return candles.find(candle => epochMsToUtcSeconds(candle.t) >= time) ?? candles[0];
  }

  private captureViewport() {
    const chart = this.chartHost?.chart;
    const range = chart?.getVisibleLogicalRange();
    if (!chart || !range || !chart.dataLayer.length) return null;
    const from = chart.dataLayer.indexToTimeFloat(range.from), to = chart.dataLayer.indexToTimeFloat(range.to);
    return Number.isFinite(from) && Number.isFinite(to) ? { from, to } : null;
  }

  private restoreViewport(viewport: { from: number; to: number }) {
    const chart = this.chartHost?.chart;
    if (!chart || !chart.dataLayer.length) return;
    const from = chart.dataLayer.timeToIndexFloat(viewport.from), to = chart.dataLayer.timeToIndexFloat(viewport.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return;
    this.applyingViewport = true; chart.setVisibleLogicalRange({ from, to }); this.applyingViewport = false;
  }

  private followWindow(reset = false) {
    const chart = this.chartHost?.chart;
    if (!chart || !this.primarySeries) return;
    const bars = this.primarySeries.getData();
    if (!bars.length) return;
    const intervalMs = comparisonStepMs[this.config.interval];
    const count = Math.max(1, Math.ceil(comparisonWindowMs[this.config.window] / intervalMs));
    const last = bars.length - 1;
    const current = chart.getVisibleLogicalRange();
    if (!reset && current && current.to >= last && current.to - current.from >= count * .75) return;
    this.applyingViewport = true;
    // Keep the forming endpoint visibly inside the plot, including narrow docks.
    const plotWidth = chart.plotRect(chart.primaryPaneIndex())?.width ?? 240;
    const tail = Math.max(1.5, 8 * count / Math.max(136, plotWidth));
    chart.setVisibleLogicalRange({ from: Math.max(0, last - count + 1), to: last + tail });
    this.applyingViewport = false;
    this.initialViewSet = true;
    this.refreshBaseline();
  }

  private setFollow(live: boolean) {
    if (this.config.follow === (live ? 'live' : 'paused') && !this.viewportAdjusted) return;
    this.viewportAdjusted = false;
    this.config = { ...this.config, follow: live ? 'live' : 'paused' };
    this.params.api.updateParameters(this.config); this.save(); this.syncControls();
    if (live) this.followWindow(true);
  }

  private setDockVisible(visible: boolean) {
    this.dockVisible = visible;
    this.syncVisibleState();
  }

  private syncVisibleState() {
    const visible = this.dockVisible && this.pageVisible && !this.disposed;
    if (this.chartHost) this.chartHost.visible = visible;
    if (visible) { this.chartHost?.invalidate(); this.refresh(); }
    else this.readout.textContent = '';
  }

  private refresh() {
    this.renderLegend(); this.renderStatus(); this.syncBaseline(); this.updateMessage();
    this.chartHost?.invalidate();
  }

  private renderLegend() {
    const fragment = document.createDocumentFragment();
    for (const item of this.config.instruments) {
      const market = comparisonMarket(item.identity.symbol)!;
      const source = this.sources.get(market.id);
      const row = document.createElement('span'); row.className = 'market-comparison-legend-item';
      row.dataset.visible = String(item.visible); row.dataset.state = source?.status.state ?? 'loading';
      const swatch = document.createElement('i'); swatch.style.backgroundColor = item.color; swatch.setAttribute('aria-hidden', 'true');
      const name = document.createElement('strong'); name.textContent = market.shortLabel;
      const value = document.createElement('span'); value.textContent = this.latestPercent(item.identity.symbol);
      row.title = `${market.symbol} · Hyperliquid perpetual · native candle close`;
      row.append(swatch, name, value); fragment.append(row);
    }
    this.legend.replaceChildren(fragment);
  }

  private renderStatus() {
    const active = this.config.instruments.filter(item => item.visible);
    const issues = active.map(item => {
      const state = this.sources.get(item.identity.symbol)?.status;
      if (!state || state.state === 'live') return null;
      const market = comparisonMarket(item.identity.symbol)!;
      return `${market.shortLabel}: ${state.message}`;
    }).filter((value): value is string => value !== null);
    const activeStatus = active.map(item => this.sources.get(item.identity.symbol)?.status).filter((value): value is ComparisonStatus => Boolean(value));
    const connected = activeStatus.filter(item => item.connection === 'connected').length;
    const bars = activeStatus.reduce((sum, item) => sum + item.retainedBars, 0);
    const quiet = activeStatus.map(item => item.quietMs).filter((value): value is number => value !== null).sort((a, b) => b - a)[0];
    const quietText = quiet === undefined ? 'waiting for first candle update' : `quiet ${Math.floor(quiet / 1000)}s`;
    this.status.textContent = `${connected}/${active.length} connected · ${bars.toLocaleString()} candles retained · ${quietText}${issues.length ? ` · ${issues.join(' · ')}` : ''}`;
    this.status.title = this.status.textContent;
    const failed = activeStatus.some(item => item.state === 'failed' || item.state === 'unavailable');
    this.retryButton.hidden = !failed;
  }

  private updateMessage() {
    const visible = this.config.instruments.filter(item => item.visible);
    const requested = visible.map(item => this.sources.get(item.identity.symbol));
    const allSettled = requested.length > 0 && requested.every(source => source && source.status.state !== 'loading');
    const hasBars = requested.some(source => Boolean(source?.candles.length));
    const common = this.currentBaselineTime();
    if (this.handles.size > 0 && common === null && allSettled && hasBars) {
      const unavailable = requested.some(source => source?.status.state === 'unavailable');
      const failed = requested.some(source => source?.status.state === 'failed');
      this.message.textContent = unavailable ? 'No common history · a market is unavailable' : failed ? 'No common history · retry failed markets' : 'No overlapping history';
      this.message.hidden = false; this.stage.dataset.state = 'no-overlap'; return;
    }
    if (!hasBars) {
      const unavailable = requested.some(source => source?.status.state === 'unavailable');
      const failed = requested.some(source => source?.status.state === 'failed');
      this.message.textContent = unavailable ? 'A selected market is unavailable on Hyperliquid' : failed ? 'History unavailable · use Retry' : 'Loading Hyperliquid candles…';
      this.message.hidden = false; this.stage.dataset.state = failed || unavailable ? 'failed' : 'loading'; return;
    }
    this.message.hidden = true; this.stage.dataset.state = 'ready';
  }

  private syncBaseline() {
    this.currentBaseline = this.currentBaselineTime();
  }

  private latestPercent(symbol: ComparisonMarketId) {
    const percent = this.percentAtLatest(symbol);
    if (percent === null) return '—';
    return `${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%`;
  }

  private percentAtLatest(symbol: ComparisonMarketId) {
    const source = this.sources.get(symbol), baseline = this.baselineClose(symbol);
    const latest = source?.candles.at(-1)?.c;
    return latest !== undefined && baseline && baseline > 0 ? (latest / baseline - 1) * 100 : null;
  }

  private baselineClose(symbol: ComparisonMarketId) {
    if (this.currentBaseline === null) return null;
    const handle = this.handles.get(symbol);
    if (handle) return handle.barAt(this.currentBaseline)?.close ?? null;
    const time = this.currentBaseline * 1000;
    return this.sources.get(symbol)?.candles.find(candle => candle.t === time)?.c ?? null;
  }

  private currentEndpoints(): ComparisonEndpoint[] {
    const chart = this.chartHost?.chart;
    if (!chart) return [];
    return this.config.instruments.filter(item => item.visible).flatMap(item => {
      const symbol = item.identity.symbol, series = this.handles.get(symbol)?.series ?? (symbol === this.currentPrimary ? this.primarySeries : undefined);
      const latest = this.sources.get(symbol)?.candles.at(-1), scale = series?.priceScale();
      if (!latest || !scale?.scaled) return [];
      const index = chart.dataLayer.timeToIndex(latest.t / 1000);
      return index === undefined ? [] : [{symbol,x:chart.timeScale.indexToX(index),y:scale.priceToY(latest.c),color:item.color,primary:symbol===this.currentPrimary}];
    });
  }

  private renderRightLabels() {
    const chart = this.chartHost?.chart;
    if (!chart || !this.chartHost?.visible) return;
    const gutter = chart.priceAxisLayout().find(slot => slot.scaleId === 'right');
    if (gutter && !this.config.compact) {
      this.labelLayer.style.left = `${gutter.x}px`;
      this.labelLayer.style.width = `${gutter.width}px`;
    }
    const primary = this.currentPrimary;
    if (!primary) { this.labelLayer.replaceChildren(); return; }
    const baselineTime = this.currentBaselineTime();
    if (baselineTime === null) { this.labelLayer.replaceChildren(); return; }
    this.currentBaseline = baselineTime;
    const paneIndex = chart.primaryPaneIndex();
    const plot = chart.plotRect(paneIndex);
    if (!plot) { this.labelLayer.replaceChildren(); return; }
    const primaryBase = this.baselineClose(primary);
    if (!primaryBase || primaryBase <= 0) { this.labelLayer.replaceChildren(); return; }
    const candidates = this.config.instruments.filter(item => item.visible).map(item => {
      const source = this.sources.get(item.identity.symbol);
      const baseline = this.baselineClose(item.identity.symbol);
      const latest = source?.candles.at(-1)?.c;
      if (!source?.candles.length || source.status.state === 'failed' || source.status.state === 'unavailable'
        || !baseline || baseline <= 0 || latest === undefined) return null;
      const percent = (latest / baseline - 1) * 100;
      const endpoint = this.currentEndpoints().find(point => point.symbol === item.identity.symbol);
      const y = endpoint ? endpoint.y + plot.top : null;
      return y === null || !Number.isFinite(y) ? null : { symbol: item.identity.symbol, color: item.color, label: comparisonMarket(item.identity.symbol)!.shortLabel, percent, y };
    }).filter((item): item is NonNullable<typeof item> => item !== null).sort((a, b) => a.y - b.y);
    if (!candidates.length) { this.labelLayer.replaceChildren(); return; }
    const height = Math.max(1, plot.height), labelHeight = 13;
    const gap = Math.min(MIN_LABEL_GAP, Math.max(labelHeight, (height - labelHeight) / Math.max(1, candidates.length - 1)));
    let previous = plot.top - gap;
    for (const candidate of candidates) {
      candidate.y = Math.max(plot.top + labelHeight / 2, Math.min(plot.top + height - labelHeight / 2, candidate.y));
      candidate.y = Math.max(candidate.y, previous + gap);
      previous = candidate.y;
    }
    if (candidates.at(-1)!.y > plot.top + height - labelHeight / 2) {
      const shift = candidates.at(-1)!.y - (plot.top + height - labelHeight / 2);
      for (const candidate of candidates) candidate.y -= shift;
    }
    const fragment = document.createDocumentFragment();
    for (const candidate of candidates) {
      const label = document.createElement('span'); label.className = 'market-comparison-right-label';
      label.dataset.symbol = candidate.symbol;
      label.style.color = candidate.color; label.style.top = `${candidate.y - labelHeight / 2}px`;
      label.style.right = '1px';
      label.style.maxWidth = `${Math.max(1, this.labelLayer.clientWidth - 2)}px`;
      label.title = `${candidate.label} · ${candidate.percent >= 0 ? '+' : ''}${candidate.percent.toFixed(2)}% from ${new Date(baselineTime * 1000).toISOString()}`;
      const direction = comparisonDirection(candidate.percent);
      label.dataset.direction = direction;
      label.setAttribute('role', 'listitem');
      label.setAttribute('aria-label', `${candidate.label} ${candidate.percent.toFixed(2)}%, ${direction === 'equal' ? 'unchanged' : direction}`);
      if (this.config.compact) label.append(indicatorIcon(`change-${direction}`));
      const name = document.createElement('span'); name.className = 'market-comparison-label-symbol'; name.textContent = `${candidate.label} `;
      const value = document.createElement('span'); value.className = 'market-comparison-label-value'; value.textContent = `${candidate.percent >= 0 ? '+' : ''}${candidate.percent.toFixed(2)}%`;
      label.append(name, value);
      fragment.append(label);
    }
    this.labelLayer.replaceChildren(fragment);
  }

  private singleBaselineTime() {
    const baseline = this.singleBaselineCandle();
    return baseline ? epochMsToUtcSeconds(baseline.t) : null;
  }

  private currentBaselineTime() {
    if (!this.currentPrimary) return null;
    return this.handles.size > 0 ? this.controller?.baselineTime() ?? null : this.singleBaselineTime();
  }

  private refreshBaseline() {
    this.currentBaseline = this.currentBaselineTime();
    this.syncBaseline();
    this.renderLegend();
    this.updateMessage();
    this.chartHost?.invalidate();
  }

  private refreshLineReadout() {
    this.renderLegend(); this.syncBaseline(); this.updateMessage();
  }

  private updateReadout(event?: CrosshairMoveEvent) {
    if (!event?.time || !this.chartHost?.visible) { this.readout.textContent = ''; return; }
    const time = event.time;
    const values = this.config.instruments.filter(item => item.visible).map(item => {
      const handle = this.handles.get(item.identity.symbol);
      const bar = item.identity.symbol === this.currentPrimary ? (event.bar?.time === time ? event.bar : null) : handle?.barAt(time);
      const close = bar?.close ?? null;
      const baseline = this.baselineClose(item.identity.symbol);
      const pct = close !== null && baseline ? (close / baseline - 1) * 100 : null;
      return `${comparisonMarket(item.identity.symbol)!.shortLabel} ${close === null ? '—' : close.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${pct === null ? '—' : `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`}`;
    });
    const stamp = new Intl.DateTimeFormat('en-GB', { timeZone: this.displayZone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(time * 1000);
    this.readout.textContent = `${stamp} · ${values.join(' · ')}`;
    this.readout.title = `${new Date(time * 1000).toISOString()} · native candle close and change from common baseline`;
  }

  private onViewportGesture() {
    if (this.applyingViewport || this.config.follow !== 'live') return;
    this.viewportAdjusted = true;
    this.syncControls();
  }

  private onViewportChange() {
    if (this.applyingViewport) return;
    if (this.handles.size === 0 && this.currentPrimary) this.applySingleSeriesPercentScale(this.sources.get(this.currentPrimary)?.candles ?? []);
    this.onViewportGesture();
    this.refreshBaseline();
  }

  diagnostics() {
    const chart = this.chartHost?.chart;
    const plot = chart ? chart.plotRect(chart.primaryPaneIndex()) : null;
    return { settings: this.config, visible: Boolean(this.chartHost?.visible), primary: this.currentPrimary,
      sources: [...this.sources].map(([symbol, source]) => ({ symbol, bars: source.candles.length, state: source.status.state, connection: source.status.connection })),
      handles: this.handles.size, baselineTime: this.currentBaselineTime(),
      drawStats: this.chartHost?.stats.draws ?? 0, pendingChartFrames: this.chartHost?.pendingFrames ?? 0,
      drawIntervalsMs: this.chartHost?.stats.frameIntervalsMs.slice() ?? [],
      labels: this.labelLayer.childElementCount, viewport: chart?.getVisibleLogicalRange() ?? null,
      plot, baselinePrice: this.currentPrimary ? this.baselineClose(this.currentPrimary) : null };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.feedGeneration++; this.release?.(); this.release = undefined;
    this.releaseGroupConstraints?.(); this.restoreGroupMinimum();
    if (this.marketDialog.open) this.marketDialog.close();
    this.abort.abort(); this.listeners.forEach(listener => listener.dispose());
    this.controller?.destroy(); this.handles.clear(); this.chartHost?.dispose(); this.chartHost = undefined;
    this.sources.clear(); this.labelLayer.replaceChildren(); this.readout.textContent = '';
    this.onInstance(this.params?.api.id ?? '', null);
  }
}
