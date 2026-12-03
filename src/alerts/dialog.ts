import type { AlertsClient } from './client';
import type { FeedClient } from '../feed/client';
import type { Notifications } from '../notifications';
import { ChartMarketPicker } from '../chart-market-picker';
import { PRICE_OPERATORS, snapAlertPrice, alertInstrumentKey, priceOperatorLabel, validateAlertInput, type AlertInput, type AlertRecord, type PriceOperator } from './model';
import { alertInstrumentFromListing, inputForAlert, type AlertCreationContext } from './view-model';
import { node } from './ui';
export class AlertsDialog {
  private element = node('dialog', 'alerts-dialog'); private form = node('form');
  private heading = node('h2'); private instrument = node('button'); private operator = node('select'); private target = node('input'); private frequency = node('select');
  private cooldown = node('input'); private expiry = node('input'); private name = node('input'); private message = node('textarea'); private sound = node('select');
  private inApp = node('input'); private desktop = node('input'); private status = node('p', 'alerts-status'); private save = node('button', '', 'Create alert');
  private picker: ChartMarketPicker; private context?: AlertCreationContext; private record?: AlertRecord; private busy = false; private generation = 0;
  private pending?: { input: AlertInput; key: ReturnType<typeof crypto.randomUUID> }; private release: () => void;
  constructor(private client: AlertsClient, feed: FeedClient, private notifications: Notifications) {
    this.element.setAttribute('aria-label', 'Price alert'); this.form.method = 'dialog';
    const header = node('header'), close = node('button', '', 'Close'); close.type = 'button'; close.onclick = () => this.element.close(); header.append(this.heading, close);
    this.instrument.type = 'button'; this.instrument.onclick = () => { if (this.context) this.picker.open(this.context.series, listing => { this.context = { ...this.context!, instrument: alertInstrumentFromListing(listing), series: { venue: listing.venue, market: listing.product, interval: '1m', instrument: listing }, price: '' }; this.target.value = ''; this.pending = undefined; void this.source(); }); };
    for (const operator of PRICE_OPERATORS) this.operator.add(new Option(priceOperatorLabel(operator), operator));
    this.target.type = 'text'; this.target.inputMode = 'decimal'; this.target.required = true;
    this.frequency.add(new Option('Once only', 'once')); this.frequency.add(new Option('Repeating', 'repeat'));
    this.cooldown.type = 'number'; this.cooldown.min = '0'; this.cooldown.max = '2592000'; this.cooldown.value = '60'; this.expiry.type = 'datetime-local';
    this.name.maxLength = 120; this.message.maxLength = 2000; this.message.rows = 3;
    for (const sound of ['silent', 'bell', 'chime', 'alarm']) this.sound.add(new Option(sound, sound));
    this.inApp.type = this.desktop.type = 'checkbox';
    const fields = node('div', 'alerts-fields');
    const field = (label: string, control: HTMLElement) => { const row = node('label'); row.append(node('span', '', label), control); return row; };
    fields.append(field('Instrument', this.instrument), field('Last traded price', this.operator), field('Target price', this.target), field('Frequency', this.frequency));
    const advanced = node('details'), summary = node('summary', '', 'More options');
    const preview = node('button', '', 'Preview sound'); preview.type = 'button'; preview.onclick = async () => { this.status.textContent = await this.notifications.test({ eventId: crypto.randomUUID(), ruleId: 'alerts:preview', owner: 'alerts', timeMs: Date.now(), fresh: true, title: 'Alert sound preview', text: '', sound: this.sound.value as AlertInput['delivery']['sound'], volume: 1, toast: false }); };
    const permission = node('button', '', 'Enable desktop notifications'); permission.type = 'button'; permission.onclick = async () => { try { await notifications.enableDesktop(); this.status.textContent = `Desktop permission: ${notifications.desktopPermission()}`; } catch (error) { this.status.textContent = (error as Error).message; } };
    advanced.append(summary, field('Cooldown (seconds)', this.cooldown), field('Expires (local time; blank = never)', this.expiry), field('Name (optional)', this.name), field('Message (optional)', this.message), field('In-app notification', this.inApp), field('Desktop notification', this.desktop), permission, field('Sound', this.sound), preview);
    const footer = node('footer'), cancel = node('button', '', 'Cancel'); cancel.type = 'button'; cancel.onclick = () => this.element.close(); this.save.type = 'submit'; footer.append(cancel, this.save);
    this.status.setAttribute('role', 'status'); this.form.append(header, fields, advanced, this.status, footer); this.element.append(this.form); document.body.append(this.element);
    this.picker = new ChartMarketPicker(document.body, feed, { title: 'Alert instrument' });
    this.form.oninput = () => { this.pending = undefined; this.save.textContent = this.record ? 'Save alert' : 'Create alert'; };
    this.form.onsubmit = event => { event.preventDefault(); void this.submit(); };
    this.element.addEventListener('cancel', event => { if (this.busy) event.preventDefault(); });
    this.release = client.subscribe(() => { if (this.element.open && !this.busy) this.save.disabled = !this.canSave(); });
  }
  private canSave() { const source = this.capability(); return this.client.connection === 'online' && (Boolean(this.record) || Boolean(source?.supported && source.tickSize)); }
  private capability() { return this.context ? this.client.sources.get(alertInstrumentKey(this.context.instrument)) : undefined; }
  open(context?: AlertCreationContext, record?: AlertRecord) {
    if (this.busy) return; this.record = record; this.instrument.disabled = !!record; this.pending = undefined;
    this.context = context ?? (record ? { instrument: record.definition.source.instrument, series: { venue: record.definition.source.instrument.venue, market: record.definition.source.instrument.product, interval: '1m' }, price: record.definition.condition.target } : undefined);
    if (!this.context) return;
    const input = record ? inputForAlert(record) : undefined;
    this.heading.textContent = record ? 'Edit price alert' : 'Create price alert'; this.target.value = input?.condition.target ?? this.context.price;
    this.operator.value = input?.condition.operator ?? 'crossing'; this.frequency.value = input?.frequency ?? 'once'; this.cooldown.value = String((input?.cooldownMs ?? 60000) / 1000);
    this.expiry.value = input?.expiresAt ? new Date(input.expiresAt - new Date(input.expiresAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    this.name.value = input?.name ?? ''; this.message.value = input?.message ?? ''; this.sound.value = input?.delivery.sound ?? 'bell'; this.inApp.checked = input?.delivery.inApp ?? true; this.desktop.checked = input?.delivery.desktop ?? false;
    this.save.textContent = record ? 'Save alert' : 'Create alert'; if (!this.element.open) this.element.showModal(); void this.source(); this.target.focus();
  }
  private async source() {
    const generation = ++this.generation; this.instrument.textContent = `${this.context!.instrument.label} · ${this.context!.instrument.venue} · ${this.context!.instrument.product}`; this.save.disabled = true; this.status.textContent = 'Checking continuous server monitoring…';
    try { await this.client.refreshSources(alertInstrumentKey(this.context!.instrument)); if (generation !== this.generation) return; const source = this.capability(); if (!this.record && source?.tickSize && this.target.value && this.target.value === this.context?.price) this.target.value = snapAlertPrice(this.target.value, source.tickSize); this.status.textContent = source?.supported && source.tickSize ? `${({live:'Monitoring live',idle:'Server monitoring supported',connecting:'Connecting price feed',recovering:'Recovering price feed',stale:'Price feed stale',gap:'Monitoring gap',unavailable:'Price feed unavailable',error:'Price feed unavailable'})[source.health.state]} · last traded price · tick ${source.tickSize}` : 'No continuous server monitoring is available for this instrument.'; this.save.disabled = !this.canSave(); }
    catch (error) { if (generation === this.generation) this.status.textContent = (error as Error).message; }
  }
  private async submit() {
    if (this.busy || !this.context) return;
    try {
      this.pending ??= { key: crypto.randomUUID(), input: validateAlertInput({ source: { kind: 'price', field: 'last', instrument: this.context.instrument }, condition: { kind: 'price.threshold', operator: this.operator.value as PriceOperator, target: this.target.value, tickSize: this.capability()?.tickSize ?? this.record?.definition.condition.tickSize }, frequency: this.frequency.value, cooldownMs: Number(this.cooldown.value) * 1000, expiresAt: this.expiry.value ? new Date(this.expiry.value).getTime() : null, name: this.name.value, message: this.message.value, delivery: { inApp: this.inApp.checked, desktop: this.desktop.checked, sound: this.sound.value } }) };
      this.busy = true; this.save.disabled = true; this.status.textContent = 'Saving…';
      if (this.record) await this.client.change(this.record, 'edit', this.pending.input, this.pending.key); else await this.client.create(this.pending.input, this.pending.key);
      this.pending = undefined; this.element.close();
    } catch (error) { this.status.textContent = `${(error as Error).message} Your draft is retained.`; this.save.textContent = this.pending ? 'Check saved alert' : 'Save alert'; }
    finally { this.busy = false; this.save.disabled = !this.canSave(); }
  }
  dispose() { this.release(); this.picker.dispose(); this.element.remove(); }
}
