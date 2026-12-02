import { heatmapSettings, type HeatmapSettings, type HeatmapStatus } from './feed/heatmap-model';
import type { OrderBookHeatmap } from './chart/orderbook-heatmap';
/** Status and hover readout only. Settings are owned by the shared dialog. */
export class HeatmapControls {
  readonly notice = document.createElement('div'); readonly readout = document.createElement('div');
  private current = heatmapSettings(null); private supported = true; private status?: HeatmapStatus;
  private externalTooltip = '';
  constructor() { this.notice.className = 'heatmap-notice'; this.notice.setAttribute('role', 'status'); this.readout.className = 'heatmap-readout'; }
  setUnits(_units: 'btc' | 'usdt') { this.readout.textContent = ''; this.renderStatus(); }
  sync(settings: HeatmapSettings, supported: boolean, _footprint = false) {
    this.current = settings; this.supported = supported; this.externalTooltip = '';
    this.notice.hidden = !settings.enabled; this.readout.hidden = !settings.enabled; this.renderStatus();
  }
  setStatus(status?: HeatmapStatus) { this.status = status; this.renderStatus(); }
  private renderStatus() {
    const s = this.status;
    this.notice.dataset.state = !this.supported ? 'unavailable' : s?.state ?? 'loading';
    if (!this.current.enabled) { this.notice.hidden = true; return; }
    const message = !this.supported ? 'Heatmap unavailable for this market. Use Binance BTCUSDT.'
      : !s || s.state === 'syncing' ? 'Waiting for order-book data…'
        : s.state === 'failed' ? 'Heatmap data unavailable.'
          : s.state === 'stale' ? 'Updates paused.'
            : s.capacityLimited ? 'Some older heatmap data may be missing.' : '';
    this.notice.textContent = message;
    this.notice.hidden = !this.current.enabled || !message;
    this.notice.title = message;
  }
  hover(hit: ReturnType<OrderBookHeatmap['hoverAt']>) {
    this.externalTooltip = '';
    if (!hit || !this.current.enabled) { this.readout.textContent = ''; this.readout.hidden = !this.current.enabled; return; }
    this.readout.hidden = false;
    const b = hit.bin;
    const other = hit.units === 'btc' ? b[hit.side === 'bid' ? 'bidQuote' : 'askQuote'] : b[hit.side];
    const otherText = ` · ${other.toLocaleString('en-US', { maximumFractionDigits: hit.units === 'btc' ? 2 : 4 })} ${hit.units === 'btc' ? 'USDT' : 'BTC'}`;
    this.readout.textContent = `Resting ${hit.side} · ${hit.quantity.toLocaleString('en-US', { maximumFractionDigits: hit.units === 'btc' ? 4 : 2 })} ${hit.units.toUpperCase()}${otherText} · ${hit.mode === 'peak' ? 'observed peak' : 'time-weighted average'}\n${utc(b.start)}–${utc(b.end)} UTC · $${b.low.toFixed(2)}–$${b.high.toFixed(2)} · ${b.incomplete ? 'incomplete / unknown subtotal' : 'covered observations'}${b.partial ? ' · partial interval' : ''}`;
  }
  showSharedTooltip(text: string | null) {
    this.externalTooltip = text ?? '';
    if (!this.externalTooltip) { this.hover(null); return; }
    this.readout.textContent = this.externalTooltip; this.readout.hidden = false;
  }
  dispose() { this.notice.remove(); this.readout.remove(); }
}
function utc(ms: number) { return new Date(ms).toISOString().slice(11, 23); }
