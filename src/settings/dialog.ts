import './settings.css';
import { makeSettingControl } from './controls';
import { SETTINGS_TABS, assertSettingsSchema, changedSettings, settingsImpact, validateSettingsFields, type ChartSettingField, type SettingsControl, type SettingsImpact, type SettingsTab, type SettingsValues } from './schema';
export interface SettingsAction { id: string; label: string; close?: boolean; run(values: SettingsValues): SettingsValues | void | Promise<SettingsValues | void> }
export interface ChartSettingsSession {
  title: string; ariaLabel?: string; className?: string;
  /** Primary action label; defaults to OK. */
  confirmLabel?: string;
  fields: readonly ChartSettingField[]; values: SettingsValues;
  defaults: () => SettingsValues;
  /** A preview is transient; it must not save, publish history, or change feeds. */
  preview?: (values: SettingsValues) => void;
  cancel?: () => void;
  commit: (values: SettingsValues, impact: SettingsImpact, changed: readonly string[]) => void | Promise<void>;
  actions?: readonly SettingsAction[];
  help?: string;
}
let dialogSequence = 0;
/** Compact terminal settings: native modal focus, horizontal tabs, scoped scrolling,
 * transient render previews, one validated commit. No runtime or storage ownership. */
export class ChartSettingsDialog {
  readonly dialog = document.createElement('dialog');
  private readonly form = document.createElement('form');
  private readonly title = document.createElement('h2');
  private readonly tabs = document.createElement('div');
  private readonly body = document.createElement('div');
  private readonly status = document.createElement('p');
  private readonly help = document.createElement('p');
  private readonly templates = document.createElement('select');
  private readonly confirm = document.createElement('button');
  private readonly cancelButton = document.createElement('button');
  private readonly closeButton = document.createElement('button');
  private readonly fields = new Map<string, { field: ChartSettingField; control: SettingsControl; row: HTMLElement }>();
  private readonly panels = new Map<SettingsTab, { panel: HTMLElement; button: HTMLButtonElement }>();
  private session?: ChartSettingsSession;
  private baseline: SettingsValues = {};
  private draft: SettingsValues = {};
  private activeTab?: SettingsTab;
  private opener?: HTMLElement;
  private busy = false;
  private generation = 0;
  private readonly id = `chart-settings-${++dialogSequence}`;
  constructor(parent: HTMLElement) {
    this.form.className = 'chart-settings-form'; this.form.noValidate = true;
    const header = document.createElement('header'); this.closeButton.type = 'button'; this.closeButton.textContent = 'Close';
    header.append(this.title, this.closeButton);
    this.tabs.className = 'chart-settings-tabs'; this.tabs.setAttribute('role', 'tablist'); this.tabs.setAttribute('aria-label', 'Settings sections');
    this.body.className = 'chart-settings-body';
    this.status.className = 'dialog-status'; this.status.setAttribute('role', 'status'); this.status.setAttribute('aria-live', 'polite');
    this.help.className = 'chart-settings-help';
    const footer = document.createElement('footer'); this.templates.setAttribute('aria-label', 'Template');
    this.cancelButton.type = 'button'; this.cancelButton.textContent = 'Cancel'; this.confirm.type = 'submit'; this.confirm.textContent = 'OK'; this.confirm.className = 'primary';
    footer.append(this.templates, this.cancelButton, this.confirm);
    this.form.append(header, this.tabs, this.body, this.help, this.status, footer); this.dialog.append(this.form); parent.append(this.dialog);
    this.closeButton.addEventListener('click', () => this.cancel()); this.cancelButton.addEventListener('click', () => this.cancel());
    this.dialog.addEventListener('cancel', event => { event.preventDefault(); this.cancel(); });
    this.dialog.addEventListener('close', () => { if (this.session && !this.dialog.open) this.finish(false); });
    this.dialog.addEventListener('click', event => { if (event.target === this.dialog) this.cancel(); });
    this.form.addEventListener('submit', event => { event.preventDefault(); void this.apply(); });
    this.templates.addEventListener('change', () => { void this.action(this.templates.value); this.templates.value = ''; });
  }
  open(session: ChartSettingsSession) {
    if (this.busy) throw Error('Wait for the current settings operation to finish.');
    this.cancel(); assertSettingsSchema(session.fields); this.generation++;
    this.session = session; this.baseline = structuredClone(session.values); this.draft = structuredClone(session.values);
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    for (const { control } of this.fields.values()) control.dispose?.(); this.fields.clear(); this.panels.clear();
    this.tabs.replaceChildren(); this.body.replaceChildren(); this.status.textContent = '';
    this.title.className = session.className?.includes('drawing-settings-dialog') ? 'drawing-settings-title' : '';
    this.title.textContent = session.title; this.dialog.className = `indicator-settings chart-object-settings ${session.className ?? ''}`;
    this.dialog.setAttribute('aria-label', session.ariaLabel ?? `${session.title} settings`);
    this.confirm.textContent = session.confirmLabel ?? 'OK';
    this.help.textContent = session.help ?? ''; this.help.hidden = !session.help;
    this.templates.replaceChildren(new Option('Template', ''), new Option('Reset to factory defaults', '@factory'));
    for (const action of session.actions ?? []) this.templates.add(new Option(action.label, action.id));
    for (const tab of SETTINGS_TABS) {
      const fields = session.fields.filter(field => field.tab === tab); if (!fields.length) continue;
      const button = document.createElement('button'), panel = document.createElement('section'); button.type = 'button'; button.textContent = tab;
      button.id = `${this.id}-${tab}-tab`; button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', `${this.id}-${tab}`);
      panel.id = `${this.id}-${tab}`; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', button.id); panel.tabIndex = 0;
      button.addEventListener('click', () => this.selectTab(tab));
      button.addEventListener('keydown', event => {
        const visible = [...this.panels].filter(([, item]) => !item.button.hidden).map(([key]) => key), index = visible.indexOf(tab);
        const next = event.key === 'ArrowRight' ? (index + 1) % visible.length : event.key === 'ArrowLeft' ? (index + visible.length - 1) % visible.length : event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1 : -1;
        if (next >= 0) { event.preventDefault(); this.selectTab(visible[next]!); this.panels.get(visible[next]!)?.button.focus(); }
      });
      const sections = new Map<string, HTMLElement>();
      for (const field of fields) {
        let section: HTMLElement = panel;
        if (field.section) {
          section = sections.get(field.section)!;
          if (!section) { const group = document.createElement('fieldset'), legend = document.createElement('legend'); legend.textContent = field.section; group.append(legend); group.dataset.section = field.section; panel.append(group); sections.set(field.section, group); section = group; }
        }
        const row = document.createElement('div'); row.className = 'indicator-setting-field chart-setting-row';
        const label = document.createElement('label'); label.textContent = field.label; if (field.tooltip) label.title = field.tooltip;
        const control = makeSettingControl(field, this.draft[field.key] ?? field.defaultValue, () => this.changed(field.key));
        (field.kind === 'color' ? control.element.querySelector<HTMLElement>('input[type=text]')! : control.element).dataset.settingPath = field.key;
        const input = control.element.matches('input,select,textarea') ? control.element : control.element.querySelector('input,select,textarea');
        if (input) { input.id = `${this.id}-field-${this.fields.size}`; label.htmlFor = input.id; }
        row.append(label, control.element); section.append(row); this.fields.set(field.key, { field, control, row });
      }
      for (const [name, group] of sections) {
        const lineFields = fields.filter(field => field.section === name);
        if (!lineFields.some(field => /lineWidth$/i.test(field.key))) continue;
        group.classList.add('chart-line-controls');
        const preview = document.createElement('span'); preview.className = 'chart-line-preview'; preview.setAttribute('role', 'img'); preview.setAttribute('aria-label', `${name} preview`); group.append(preview);
      }
      this.tabs.append(button); this.body.append(panel); this.panels.set(tab, { panel, button });
    }
    this.activeTab = undefined; this.syncConditions();
    this.dialog.showModal(); this.panels.get(this.activeTab!)?.button.focus();
  }
  setHelp(value: string) { this.help.textContent = value; this.help.hidden = !value; }
  private selectTab(tab: SettingsTab) {
    this.activeTab = tab;
    for (const [key, { panel, button }] of this.panels) { const selected = key === tab; panel.hidden = !selected; button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1; }
  }
  private syncConditions() {
    for (const { field, control, row } of this.fields.values()) { row.hidden = field.visible?.(this.draft) === false; control.disable(this.busy || field.enabled?.(this.draft) === false); }
    for (const [tab, { panel, button }] of this.panels) { button.hidden = ![...this.fields.values()].some(item => item.field.tab === tab && !item.row.hidden); for (const group of panel.querySelectorAll<HTMLFieldSetElement>('fieldset[data-section]')) group.hidden = ![...group.querySelectorAll<HTMLElement>('.chart-setting-row')].some(row => !row.hidden); }
    for (const group of this.body.querySelectorAll<HTMLElement>('.chart-line-controls')) {
      const fields = [...this.fields.values()].filter(item => item.field.section === group.dataset.section).map(item => item.field);
      const color = fields.find(field => field.kind === 'color'), width = fields.find(field => /lineWidth$/i.test(field.key)), style = fields.find(field => /lineStyle$/i.test(field.key));
      const preview = group.querySelector<HTMLElement>('.chart-line-preview')!;
      preview.style.borderTopColor = color ? String(this.draft[color.key]) : 'currentColor';
      preview.style.borderTopWidth = `${Math.max(1, Math.min(12, Number(width && this.draft[width.key]) || 1))}px`;
      preview.style.borderTopStyle = style ? String(this.draft[style.key]) : 'solid';
    }
    if (!this.activeTab || this.panels.get(this.activeTab)?.button.hidden) { const tab = [...this.panels].find(([, item]) => !item.button.hidden)?.[0]; if (tab) this.selectTab(tab); }
  }
  private read() { for (const [key, { control }] of this.fields) this.draft[key] = control.read(); return this.draft; }
  private changed(key: string) {
    if (!this.session || this.busy) return;
    try {
      this.read(); this.syncConditions(); const errors = validateSettingsFields(this.session.fields, this.draft);
      this.status.textContent = errors.get(key) ?? ''; if (errors.size) return;
      const preview = structuredClone(this.baseline);
      for (const field of this.session.fields) if (field.impact === 'render') preview[field.key] = this.draft[field.key];
      this.session.preview?.(preview);
    } catch (error) { this.status.textContent = (error as Error).message; }
  }
  replaceDraft(values: SettingsValues) {
    this.draft = structuredClone(values); for (const [key, { field, control }] of this.fields) control.write(this.draft[key] ?? field.defaultValue);
    this.changed('');
  }
  private setBusy(busy: boolean) { this.busy = busy; this.confirm.disabled = this.cancelButton.disabled = this.closeButton.disabled = this.templates.disabled = busy; this.syncConditions(); }
  private async action(id: string) {
    const session = this.session; if (!session || this.busy || !id) return;
    try {
      if (id === '@factory') { this.replaceDraft(session.defaults()); return; }
      const values = this.read(), errors = validateSettingsFields(session.fields, values); if (errors.size) throw Error(errors.values().next().value);
      const action = session.actions?.find(action => action.id === id);
      if (action?.close) { this.finish(false); await action.run(structuredClone(values)); return; }
      const generation = this.generation;
      this.setBusy(true); const next = await action?.run(structuredClone(values));
      if (generation !== this.generation) return;
      if (next) this.replaceDraft(next); else this.status.textContent = 'Saved.';
    } catch (error) { this.status.textContent = (error as Error).message; }
    finally { this.setBusy(false); if (this.session) this.changed(''); }
  }
  private async apply() {
    const session = this.session; if (!session || this.busy) return;
    try {
      const values = this.read(), errors = validateSettingsFields(session.fields, values);
      if (errors.size) { const [key, message] = errors.entries().next().value!; this.status.textContent = message; const item = this.fields.get(key)!; this.selectTab(item.field.tab); (item.control.element.matches('input,select,textarea') ? item.control.element : item.control.element.querySelector<HTMLElement>('input,select,textarea'))?.focus(); return; }
      const changed = changedSettings(this.baseline, values), generation = this.generation; this.setBusy(true);
      await session.commit(structuredClone(values), settingsImpact(session.fields, changed), changed);
      if (generation === this.generation) this.finish(true);
    } catch (error) { this.status.textContent = (error as Error).message; }
    finally { this.setBusy(false); }
  }
  private finish(committed: boolean) {
    const session = this.session; this.session = undefined; this.generation++;
    if (!committed) session?.cancel?.();
    if (this.dialog.open) this.dialog.close();
    if (this.opener?.isConnected) this.opener.focus(); this.opener = undefined;
  }
  cancel() { if (this.busy) return; this.finish(false); }
  dispose() { this.finish(false); for (const { control } of this.fields.values()) control.dispose?.(); this.fields.clear(); this.dialog.remove(); }
}
