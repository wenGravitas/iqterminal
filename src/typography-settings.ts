import {
  TYPOGRAPHY_DEFAULT, TYPOGRAPHY_FONTS, TYPOGRAPHY_STORAGE_KEY,
  applyTypography, ensureTypographyFonts, getTypographyPreference, interfaceFontFamily,
  marketFontFamily, setTypographyPreference, type TypographyFontId, type TypographyPreference,
} from './typography';

const SIZE_MIN = 10;
const SIZE_MAX = 18;

function fontOptions(select: HTMLSelectElement): void {
  for (const font of TYPOGRAPHY_FONTS) {
    const option = new Option(font.label, font.id);
    option.style.fontFamily = font.stack;
    select.add(option);
  }
}
function sizeValue(input: HTMLInputElement): number {
  const value = Number(input.value);
  return Number.isFinite(value) ? Math.max(SIZE_MIN, Math.min(SIZE_MAX, Math.round(value))) : TYPOGRAPHY_DEFAULT.interfaceSize;
}

/** Compact live typography editor. Applying only writes typography tokens and
 * dispatches an invalidation event; it never touches feeds, studies or layouts. */
export class TypographySettings {
  private abort = new AbortController();
  private dialog = document.createElement('dialog');
  private interfaceFont = document.createElement('select');
  private interfaceSize = document.createElement('input');
  private marketFont = document.createElement('select');
  private marketSize = document.createElement('input');
  private follows = document.createElement('input');
  private status = document.createElement('p');
  private preview = document.createElement('div');
  private title = document.createElement('div');
  private market = document.createElement('div');
  private generation = 0;

  constructor(button: HTMLButtonElement) {
    this.dialog.className = 'indicator-settings typography-settings';
    this.dialog.setAttribute('aria-label', 'Typography settings');
    const form = document.createElement('form'); form.className = 'indicator-settings-form';
    const header = document.createElement('header');
    const heading = document.createElement('h2'); heading.textContent = 'Typography';
    const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close';
    header.append(heading, close);
    const fields = document.createElement('div'); fields.className = 'indicator-settings-fields';

    const section = (label: string) => { const node = document.createElement('h3'); node.textContent = label; fields.append(node); };
    const selectRow = (label: string, select: HTMLSelectElement) => {
      fontOptions(select); select.className = 'typography-font-select';
      const row = document.createElement('label'); row.className = 'indicator-setting-field';
      row.append(document.createTextNode(label), select); fields.append(row); return select;
    };
    const sizeRow = (label: string, input: HTMLInputElement) => {
      input.type = 'number'; input.min = String(SIZE_MIN); input.max = String(SIZE_MAX); input.step = '1'; input.className = 'typography-size-input';
      const row = document.createElement('label'); row.className = 'indicator-setting-field';
      row.append(document.createTextNode(label), input); fields.append(row); return input;
    };

    section('Interface');
    this.interfaceFont.setAttribute('aria-label', 'Interface font');
    this.interfaceSize.setAttribute('aria-label', 'Interface font size');
    selectRow('Font', this.interfaceFont);
    sizeRow('Size (px)', this.interfaceSize);
    section('Market data');
    this.marketFont.setAttribute('aria-label', 'Market data font');
    this.marketSize.setAttribute('aria-label', 'Market data font size');
    selectRow('Font', this.marketFont);
    sizeRow('Size (px)', this.marketSize);
    const followRow = document.createElement('label'); followRow.className = 'indicator-setting-field typography-follow';
    this.follows.type = 'checkbox'; this.follows.setAttribute('aria-label', 'Use interface font settings for market data');
    followRow.append(this.follows, document.createTextNode('Use interface font settings for market data'));
    fields.append(followRow);

    this.preview.className = 'typography-preview';
    this.preview.setAttribute('aria-label', 'Typography preview');
    this.title.className = 'typography-preview-title';
    this.title.append(Object.assign(document.createElement('span'), { textContent: 'BTCUSDT · Binance USD-M' }), Object.assign(document.createElement('span'), { textContent: '12:34:56.789 UTC' }));
    this.market.className = 'typography-preview-market';
    for (const [text, tone] of [['+1,234.56', 'up'], ['−987.65', 'down'], ['48,245.10 / 48,245.89', ''], ['0.042 BTC', ''], ['LONG 1,234', 'up'], ['short 987', 'down'], ['$ € £ ¥ ₿', ''], ['0123456789', '']] as const) {
      const value = document.createElement('span'); value.textContent = text; if (tone) value.dataset.tone = tone; this.market.append(value);
    }
    this.preview.append(this.title, this.market); fields.append(this.preview);

    const actions = document.createElement('div'); actions.className = 'typography-actions';
    for (const [label, target] of [['Reset interface', 'interface'], ['Reset market data', 'market'], ['Reset all typography', 'all']] as const) {
      const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = label; reset.dataset.reset = target; actions.append(reset);
    }
    fields.append(actions);
    this.status.className = 'dialog-status'; this.status.setAttribute('role', 'status'); fields.append(this.status);
    const footer = document.createElement('footer'); const done = document.createElement('button'); done.type = 'button'; done.textContent = 'Done'; footer.append(done);
    form.append(header, fields, footer); this.dialog.append(form); document.body.append(this.dialog);

    const options = { signal: this.abort.signal };
    button.addEventListener('click', () => this.open(), options);
    close.addEventListener('click', () => this.dialog.close(), options);
    done.addEventListener('click', () => this.dialog.close(), options);
    this.dialog.addEventListener('click', event => { if (event.target === this.dialog) this.dialog.close(); }, options);
    for (const input of [this.interfaceFont, this.interfaceSize, this.marketFont, this.marketSize, this.follows]) {
      input.addEventListener('input', () => this.change(), options);
      input.addEventListener('change', () => this.change(), options);
    }
    for (const reset of actions.querySelectorAll<HTMLButtonElement>('[data-reset]')) reset.addEventListener('click', () => this.reset(reset.dataset.reset as 'interface' | 'market' | 'all'), options);
    window.addEventListener('storage', event => {
      if ((event.key === TYPOGRAPHY_STORAGE_KEY || event.key === null) && this.dialog.open) this.read();
    }, options);
  }

  private read(): TypographyPreference {
    return {
      interfaceFont: this.interfaceFont.value as TypographyFontId,
      interfaceSize: sizeValue(this.interfaceSize),
      marketFont: this.marketFont.value as TypographyFontId,
      marketSize: sizeValue(this.marketSize),
      marketFollowsInterface: this.follows.checked,
    };
  }
  private write(preference: TypographyPreference): void {
    this.interfaceFont.value = preference.interfaceFont; this.interfaceSize.value = String(preference.interfaceSize);
    this.marketFont.value = preference.marketFont; this.marketSize.value = String(preference.marketSize);
    this.follows.checked = preference.marketFollowsInterface;
    this.syncEnabled();
    this.renderPreview(preference);
  }
  private syncEnabled(): void {
    const follows = this.follows.checked;
    this.marketFont.disabled = follows; this.marketSize.disabled = follows;
  }
  private renderPreview(preference: TypographyPreference): void {
    this.preview.style.setProperty('--preview-interface', interfaceFontFamily(preference));
    this.preview.style.setProperty('--preview-market', marketFontFamily(preference));
    this.preview.style.setProperty('--preview-interface-size', `${preference.interfaceSize}px`);
    this.preview.style.setProperty('--preview-market-size', `${preference.marketFollowsInterface ? preference.interfaceSize : preference.marketSize}px`);
  }
  private change(): void {
    const preference = this.read();
    this.syncEnabled();
    this.renderPreview(preference);
    const saved = setTypographyPreference(preference);
    this.status.textContent = saved ? '' : 'Applied for this session. Browser storage is unavailable.';
    const generation = ++this.generation;
    void ensureTypographyFonts(preference).then(() => {
      if (generation !== this.generation || !this.dialog.open) return;
      applyTypography(preference);
    });
  }
  private reset(target: 'interface' | 'market' | 'all'): void {
    const current = getTypographyPreference();
    const next = target === 'all' ? { ...TYPOGRAPHY_DEFAULT }
      : target === 'interface' ? { ...current, interfaceFont: TYPOGRAPHY_DEFAULT.interfaceFont, interfaceSize: TYPOGRAPHY_DEFAULT.interfaceSize }
        : { ...current, marketFont: TYPOGRAPHY_DEFAULT.marketFont, marketSize: TYPOGRAPHY_DEFAULT.marketSize, marketFollowsInterface: false };
    this.write(next);
    this.change();
  }
  private open(): void {
    this.write(getTypographyPreference());
    this.status.textContent = '';
    this.dialog.showModal();
  }
  dispose(): void { this.abort.abort(); this.dialog.close(); this.dialog.remove(); }
}
