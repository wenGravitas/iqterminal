import { THEME_EVENT } from '../theme';
import { TYPOGRAPHY_EVENT } from '../typography';
import { PriceLine, type Chart, type ContextMenuEvent, type IPrimitive, type PrimitiveHost, type PrimitiveRenderContext, type PrimitiveHit } from 'openalgo-charts';
import type { ChartActionMenu } from '../chart/action-menu';
import type { AlertsController } from './controller';
import { ALERT_LIMITS, alertTitle, alertInstrumentKey, snapAlertPrice, type AlertRecord } from './model';
import { type AlertCreationContext } from './view-model';
import { iconButton, node } from './ui';
class AlertLine extends PriceLine {
  autoscaleInfo() { return null; }
  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    super.draw(ctx, rc); const y = (rc.readoutPriceScale ?? rc.priceScale).priceToY(this.price), d = rc.dpr, x = rc.plotWidth - 14;
    ctx.save(); ctx.strokeStyle = this.options().color; ctx.lineWidth = d; ctx.setLineDash([]); ctx.beginPath(); ctx.arc(x*d,y*d,4*d,0,Math.PI*2); ctx.moveTo(x*d,(y-2.5)*d); ctx.lineTo(x*d,y*d); ctx.lineTo((x+2)*d,(y+1)*d); ctx.stroke(); ctx.restore();
  }
}
/** Bounded visible guides, delegated to native PriceLine geometry and hit testing. */
class AlertGuides implements IPrimitive {
  private host?: PrimitiveHost; private rows: AlertRecord[] = []; private lines = new Map<string, AlertLine>(); private visible: AlertLine[] = []; private preview?: { id: string; price: string; original: number }; enabled = true; private color = '#b18c4a';
  setColor(color: string) { if (!color || color === this.color) return; this.color = color; for (const line of this.lines.values()) line.setOptions({color}); this.host?.requestUpdate(); }
  constructor(private capped: (count: number) => void) {}
  zOrder() { return 'top' as const; } autoscaleInfo() { return null; }
  attached(host: PrimitiveHost) { this.host = host; } detached() { this.host = undefined; this.clear(); }
  private clear() { this.lines.forEach(line => line.detached()); this.lines.clear(); this.visible = []; }
  update(rows: AlertRecord[], enabled: boolean) { this.rows = rows; this.enabled = enabled; this.host?.requestUpdate(); }
  setPreview(id?: string, price?: string, original?: number) { this.preview = id && price && original ? { id, price, original } : undefined; for (const [lineId,line] of this.lines) line.setDragGhost(this.preview?.id === lineId ? this.preview.original : null); this.host?.requestUpdate(); }
  draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
    if (!this.enabled) { this.clear(); this.capped(0); return; }
    const scale = rc.readoutPriceScale ?? rc.priceScale, low = Math.min(scale.yToPrice(rc.plotHeight+8), scale.yToPrice(-8)), high = Math.max(scale.yToPrice(rc.plotHeight+8), scale.yToPrice(-8));
    const bound = (value: number) => { let lo = 0, hi = this.rows.length; while (lo < hi) { const mid = (lo+hi)>>>1; if (Number(this.rows[mid].definition.condition.target) < value) lo = mid+1; else hi = mid; } return lo; };
    const start = bound(low), end = bound(high), selected = this.rows.slice(start, Math.min(end, start + ALERT_LIMITS.lineCount));
    if (this.preview && !selected.some(row => row.definition.id === this.preview!.id)) { const row = this.rows.find(row => row.definition.id === this.preview!.id); if (row) { if (selected.length >= ALERT_LIMITS.lineCount) selected.pop(); selected.push(row); } }
    this.capped(Math.max(0, end-start-ALERT_LIMITS.lineCount)); const ids = new Set(selected.map(row => row.definition.id));
    for (const [id,line] of this.lines) if (!ids.has(id)) { line.detached(); this.lines.delete(id); }
    this.visible = selected.map(row => { const d = row.definition; let line = this.lines.get(d.id); if (!line) { line = new AlertLine({ id: 'iq-alert:'+d.id, price: Number(d.condition.target), label: d.condition.target, color: this.color, dashed: true, cursor: 'ns-resize' }); if (this.host) line.attached(this.host); this.lines.set(d.id,line); }
      const price = this.preview?.id === d.id ? this.preview.price : d.condition.target;
      if (line.price !== Number(price)) line.setPrice(Number(price)); if (line.options().label !== price) line.setOptions({ label: price }); line.draw(ctx, rc.readoutPriceScale ? { ...rc, priceScale: rc.readoutPriceScale } : rc); return line; });
  }
  hitTest(x: number, y: number, rc: PrimitiveRenderContext): PrimitiveHit | null { if (!this.enabled) return null; for (const line of this.visible) { const scale = rc.readoutPriceScale ?? rc.priceScale, hit = line.hitTest(x,y,rc.readoutPriceScale ? { ...rc, priceScale: scale } : rc); if (hit) return { ...hit, draggable: true, cancelOnEscape: true, priceScale: scale }; } return null; }
}
export class AlertsChartBridge {
  private abort = new AbortController(); private releases: (()=>void)[] = []; private guides: AlertGuides; private plus: HTMLButtonElement; private cap = node('span','alerts-cap'); private hover: string | null = null; private drag?: AlertRecord; private pointerPrice?: string; private localLines = true;
  constructor(private controller: AlertsController, private chart: Chart, private root: HTMLElement, menu: ChartActionMenu, private context: () => AlertCreationContext, active: () => boolean, id: string, navigate: (time?: number)=>void) {
    this.guides = new AlertGuides(count => { const text = count ? `${count} more alert lines · all remain monitored` : ''; if (this.cap.textContent !== text) this.cap.textContent = text; }); chart.addPrimitive(this.guides, chart.primaryPaneIndex());
    // A workspace can mount many charts without a single alert line.
    // Read the theme lazily when the first line actually needs a colour.
    let initialized = false;
    const color = () => {
      this.guides.setColor(getComputedStyle(document.documentElement).getPropertyValue('--warning').trim());
      initialized = true;
    };
    window.addEventListener(THEME_EVENT,color,{signal:this.abort.signal});window.addEventListener(TYPOGRAPHY_EVENT,color,{signal:this.abort.signal});
    this.plus = iconButton('Add price alert', 'plus', () => { if (this.pointerPrice) menu.invoke('alert:create', this.axisEvent()); }); this.plus.className = 'alerts-axis-plus'; this.plus.hidden = true; root.append(this.plus,this.cap);
    for (const type of ['pointerdown','pointerup','mousedown','mouseup','click','dblclick','contextmenu'] as const) this.plus.addEventListener(type,event=>event.stopPropagation(),{signal:this.abort.signal});
    try { this.localLines = localStorage.getItem('basis.alerts.chart-lines.'+id) !== 'false'; } catch {}
    const repaint = () => {
      const rows = controller.activeFor(alertInstrumentKey(context().instrument));
      if (rows.length && !initialized) color();
      this.guides.update(rows, controller.linesVisible() && this.localLines);
    };
    repaint();
    this.releases.push(controller.subscribe(repaint), controller.registerChart(id, { active, context: () => ({ ...context(), price: this.pointerPrice ?? context().price }), navigate }), menu.register(event => {
      if (event.paneIndex !== chart.primaryPaneIndex() || event.price === null) return [];
      const record = event.target.id?.startsWith('iq-alert:') ? controller.client.records.get(event.target.id.slice(9)) : undefined;
      if (record) return [{ label: 'Edit alert', run: () => controller.edit(record) }, { label: 'Pause alert', run: () => { void controller.action(record,'pause').catch(() => {}); } }, { label: 'Delete alert', run: () => { void controller.action(record,'delete').catch(() => {}); } }];
      const frozen = context(), price = this.snap(event.price); return [{ id: 'alert:create', label: `Add alert at ${price}`, run: () => controller.create({ ...frozen, price }) }, { label: this.localLines ? 'Hide alert lines on this chart' : 'Show alert lines on this chart', run: () => { this.localLines = !this.localLines; try { localStorage.setItem('basis.alerts.chart-lines.'+id,String(this.localLines)); } catch {} repaint(); } }];
    }), chart.on('hover', event => { this.hover = event.id; const row = event.id?.startsWith('iq-alert:') ? controller.client.records.get(event.id.slice(9)) : undefined; if (row) { root.title = `${alertTitle(row.definition)} · ${row.definition.frequency} · ${controller.status(row).label} · Double-click to edit`; } else root.removeAttribute('title'); }), chart.on('data:context', () => { this.pointerPrice = undefined; this.plus.hidden = true; this.drag = undefined; this.guides.setPreview(); controller.prepareSource(context()); repaint(); }), chart.on('drag:start', event => { if (!event.id.startsWith('iq-alert:')) return; this.drag = controller.client.records.get(event.id.slice(9)); }), chart.on('drag', event => { if (!this.drag || event.id !== 'iq-alert:'+this.drag.definition.id) return; try { this.guides.setPreview(this.drag.definition.id, this.snap(event.price), Number(this.drag.definition.condition.target)); } catch {} }), chart.on('drag:end', event => {
      if (!this.drag || event.id !== 'iq-alert:'+this.drag.definition.id) return; const record = this.drag; this.drag = undefined; this.guides.setPreview();
      try { const target = this.snap(event.price); if (target !== record.definition.condition.target) void controller.client.change(record, 'retarget', { target }).catch(error => controller.error((error as Error).message)); } catch (error) { controller.error((error as Error).message); }
    }), chart.on('drag:cancel', event => { if (!event.id.startsWith('iq-alert:')) return; this.drag = undefined; this.guides.setPreview(); }));
    root.addEventListener('pointermove', event => { if (this.drag || this.plus.contains(event.target as Node) || (event.target as Element).closest('button,input,select') || root.hasAttribute('data-drawing-placement')) return; const box = root.getBoundingClientRect(), y = event.clientY-box.top, rect = chart.plotRect(chart.primaryPaneIndex()); if (!rect || y < rect.top || y > rect.top + rect.height) { this.plus.hidden = true; return; } const price = chart.coordinateToPrice(y,chart.primaryPaneIndex()); if (price === null || price <= 0) { this.plus.hidden = true; return; } try { this.pointerPrice = this.snap(price); this.plus.style.left = `${rect.left + rect.width - 22}px`; this.plus.style.top = `${Math.max(0,y-10)}px`; this.plus.hidden = false; } catch { this.plus.hidden = true; } }, { signal: this.abort.signal });
    root.addEventListener('pointerleave', () => { if (!this.plus.matches(':hover')) this.plus.hidden = true; }, { signal: this.abort.signal });
    root.addEventListener('dblclick', event => { if (!this.hover?.startsWith('iq-alert:')) return; const record = controller.client.records.get(this.hover.slice(9)); if (record) { event.preventDefault(); event.stopImmediatePropagation(); controller.edit(record); } }, { capture: true, signal: this.abort.signal });
  }
  private axisEvent(): ContextMenuEvent { const box = this.plus.getBoundingClientRect(), root = this.root.getBoundingClientRect(); return { paneIndex: this.chart.primaryPaneIndex(), point: { x: box.left-root.left, y: box.bottom-root.top }, price: Number(this.pointerPrice), time: null, index: null, target: { kind: 'price-scale', id: null, side: 'right' }, preventDefault() {} }; }
  private snap(price: number) { const context = this.context(), source = this.controller.client.sources.get(alertInstrumentKey(context.instrument)); return snapAlertPrice(price, source?.tickSize ?? context.tickSize ?? '0.01'); }
  dispose() { this.abort.abort(); this.releases.forEach(release => release()); this.chart.removePrimitive(this.guides); this.plus.remove(); this.cap.remove(); }
}
