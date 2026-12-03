import type { IDockviewPanelProps } from 'dockview-core';
import type { Scheduler } from '../chart/scheduler';
import { alertDescription } from './view-model';
import { formatDateTime, getDisplayTimezone, TIMEZONE_EVENT } from '../timezone';
import type { AlertsController } from './controller';
import { alertInstrumentKey, alertTitle, type AlertJournalEvent, type AlertRecord } from './model';
import { iconButton, node } from './ui';
export class AlertsWidget {
  readonly element = node('div', 'alerts-widget'); visible = true; private visibilityRelease?: { dispose(): void }; private next?: HTMLButtonElement; private previous?: HTMLButtonElement; private status = node('p', 'alerts-status'); private list = node('div'); private search = node('input'); private view = node('select'); private filter = node('select'); private offset = 0; private historyPaging = false; private history: AlertJournalEvent[] = []; private before?: number; private loading = false; private dead = false; private release: () => void; private abort = new AbortController();
  constructor(private controller: AlertsController, private scheduler: Scheduler) {
    const toolbar = node('div', 'alerts-toolbar'), create = node('button', '', 'Create alert'), more = node('button', '', 'Next page'), previous = node('button','','Previous / latest'); previous.onclick=()=>{this.offset=Math.max(0,this.offset-100);if(this.view.value==='history')void this.loadHistory(true);else this.paint();};
    this.next = more; this.previous = previous;
    create.onclick = () => controller.create(); this.search.type = 'search'; this.search.placeholder = 'Search alerts'; this.search.setAttribute('aria-label', 'Search alerts');
    this.view.value = 'alerts'; this.view.add(new Option('Alerts','alerts')); this.view.add(new Option('History','history')); this.view.value = 'alerts';
    const tabs = node('div','alerts-tabs'); tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label','Alerts and history');
    for (const [value,label] of [['alerts','Alerts'],['history','History']]) { const tab=node('button','',label); tab.setAttribute('role','tab'); tab.setAttribute('aria-selected',String(value==='alerts')); tab.onclick=()=>{this.view.value=value; for(const button of tabs.querySelectorAll('button'))button.setAttribute('aria-selected',String(button===tab)); if(value==='history')void this.loadHistory(true);this.paint();};tabs.append(tab); }
    for (const [value, label] of [['all', 'All instruments'], ['current', 'Current instrument'], ['active', 'Active'], ['paused', 'Paused'], ['triggered', 'Triggered'], ['expired', 'Expired']]) this.filter.add(new Option(label, value)); this.filter.setAttribute('aria-label', 'Filter alerts');
    const lines = node('button'); const updateLines = () => { lines.textContent = controller.linesVisible() ? 'Hide chart lines' : 'Show chart lines'; }; updateLines(); lines.onclick = () => { controller.setLinesVisible(!controller.linesVisible()); updateLines(); };
    this.search.hidden = this.filter.hidden = true; const search = iconButton('Search alerts','search',()=>{this.search.hidden=!this.search.hidden;if(!this.search.hidden)this.search.focus();}), filter = iconButton('Filter alerts','more',()=>this.filter.hidden=!this.filter.hidden); toolbar.append(create, search, filter, lines, this.search, this.filter); this.status.setAttribute('role', 'status');
    more.onclick = () => { if (this.view.value === 'history') void this.loadHistory(); else { this.offset = Math.min(9900, this.offset + 100); this.paint(); } };
    this.search.oninput = this.filter.onchange = () => { this.offset = 0; this.paint(); }; this.view.onchange = () => { this.offset = 0; if (this.view.value === 'history') void this.loadHistory(true); this.paint(); };
    const pagination=node('div','alerts-pagination');pagination.append(previous,more);this.element.append(toolbar, tabs, this.status, this.list, pagination); this.release = controller.subscribe(() => this.scheduler.invalidate(this)); window.addEventListener(TIMEZONE_EVENT,()=>this.scheduler.invalidate(this),{signal:this.abort.signal}); this.paint();
  }
  init(params: IDockviewPanelProps) { this.visible = params.api.isVisible; this.visibilityRelease = params.api.onDidVisibilityChange(({isVisible}) => { this.visible = isVisible; if (isVisible) this.scheduler.invalidate(this); }); }
  draw() { this.paint(); }
  private async loadHistory(reset = false) {
    if (this.loading) return; this.loading = true;
    try { const page = await this.controller.client.history(reset ? undefined : this.before); if (this.dead) return; this.historyPaging = !reset; this.history = page.events; this.before = page.events.at(-1)?.cursor; this.paint(); }
    catch (error) { if (!this.dead) this.status.textContent = (error as Error).message; } finally { this.loading = false; }
  }
  private paint() {
    if (this.dead) return; const controller = this.controller, client = controller.client;
    this.status.textContent = controller.lastError || (client.connection === 'online' ? `${client.records.size} saved alerts · server connected` : client.message);
    const fragment = document.createDocumentFragment(); if (this.next) this.next.disabled = true; if (this.previous) this.previous.disabled = this.view.value === 'history' ? !this.historyPaging : this.offset === 0;
    if (this.view.value === 'history') {
      const events = new Map([...this.history, ...(this.historyPaging ? [] : client.recent)].map(event => [event.cursor, event]));
      let rendered = 0; for (const event of [...events.values()].sort((a,b) => b.cursor-a.cursor)) {
        if (event.kind !== 'trigger' && !(event.kind === 'source' && event.gap)) continue;
        const row = node('div', 'alerts-row');
        if (event.kind === 'trigger') { const trigger = event.trigger, title = alertTitle(trigger.definition), context = controller.currentContext(); if (!`${title} ${trigger.definition.source.instrument.label} ${trigger.definition.source.instrument.venue}`.toLowerCase().includes(this.search.value.toLowerCase())) continue; if (this.filter.value === 'current' && (!context || alertInstrumentKey(trigger.definition.source.instrument) !== alertInstrumentKey(context.instrument))) continue;
          const button = node('button', '', `${trigger.recovered ? 'Recovered · ' : ''}${title}`); button.onclick = () => controller.navigate({ definition: trigger.definition, runtime: { version: 1, occurrence: trigger.occurrence, lastTriggeredAt: trigger.at, activationSequence: null, baselineValue: null, evaluator: {} }, cursor: event.cursor }, trigger.at);
          const info = node('div'); info.append(button, node('small', '', `${formatDateTime(trigger.at,getDisplayTimezone(),true)} · ${trigger.definition.source.instrument.label} · ${alertDescription(trigger.definition)} · traded ${trigger.price}`)); row.append(info);
        } else row.append(node('span', '', `Source gap · ${formatDateTime(event.at,getDisplayTimezone(),true)} · ${event.health.reason}`));
        if (rendered++ >= 100) break; fragment.append(row);
      }
      if (this.next) this.next.disabled = this.history.length < 100;
      if (!fragment.childNodes.length) fragment.append(node('p', 'alerts-status', 'No trigger history.'));
    } else {
      const context = controller.currentContext(), currentKey = context ? alertInstrumentKey(context.instrument) : null; let count = 0;
      for (const record of [...client.records.values()].sort((a,b) => b.definition.createdAt-a.definition.createdAt)) {
        const d = record.definition;
        if (this.filter.value === 'current' && (!context || client.sourceKey(record) !== currentKey)) continue;
        if (!['all', 'current'].includes(this.filter.value) && d.status !== this.filter.value) continue;
        if (!`${alertTitle(d)} ${d.source.instrument.label} ${d.source.instrument.venue}`.toLowerCase().includes(this.search.value.toLowerCase())) continue;
        if (count++ < this.offset) continue; if (count > this.offset + 100) { if (this.next) this.next.disabled = false; break; }
        fragment.append(this.row(record));
      }
      if (!fragment.childNodes.length) fragment.append(node('p', 'alerts-status', 'No matching alerts. Create an alert from a chart, or press Alt+A.'));
    }
    this.list.replaceChildren(fragment);
  }
  private row(record: AlertRecord) {
    const d = record.definition, row = node('div', 'alerts-row'), content = node('div'), title = node('button', '', alertTitle(d)), status = this.controller.status(record);
    title.onclick = () => this.controller.navigate(record); content.append(title, node('small', '', `${d.source.instrument.label} · ${d.source.instrument.venue} · ${d.source.instrument.product}`), node('small', '', `${alertDescription(record)} · ${status.label} · ${d.frequency === 'once' ? 'Once only' : 'Repeating'}`)); content.title = status.detail;
    const actions = node('div', 'alerts-row-actions'), edit = node('button', '', 'Edit'), select = node('select'); edit.onclick = () => this.controller.edit(record); select.setAttribute('aria-label', `Actions for ${alertTitle(d)}`); select.add(new Option('Actions', ''));
    const action = d.status === 'active' ? 'pause' : d.status === 'paused' ? 'resume' : 'restart'; select.add(new Option(action[0].toUpperCase() + action.slice(1), action)); select.add(new Option('Delete', 'delete'));
    select.onchange = () => { const value = select.value as 'pause'|'resume'|'restart'|'delete'; select.value = ''; if(value) void this.controller.action(record, value).catch(() => {}); };
    actions.append(edit, select); row.append(content, actions); return row;
  }
  dispose() { this.scheduler.remove(this); this.visibilityRelease?.dispose(); this.dead = true; this.abort.abort(); this.release(); this.element.remove(); }
}
