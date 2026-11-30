import { RAW_OPEN_INTEREST_VENUES, type RawOpenInterestVenue } from '../feed/raw-open-interest';
import { openInterestSettings, openInterestVenueLabel, type OpenInterestFrame, type OpenInterestSettings } from './open-interest-data';
import {instrumentOf,marketOf,type Series} from '../feed/protocol';
import {nativeTickerEligible} from '../ticker/model';
import {lighterStatsProfileKey} from '../feed/lighter-market-stats';

export class OpenInterestControls {
  readonly dialog = document.createElement('dialog');
  private form = document.createElement('form');
  private disposed = false;
  constructor(private readonly apply: (settings: OpenInterestSettings) => void, private readonly signal?: AbortSignal) {
    this.dialog.className = 'open-interest-settings'; this.dialog.setAttribute('aria-label','Open Interest settings'); this.dialog.append(this.form);
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'wheel', 'keydown'])
      this.dialog.addEventListener(type, event => event.stopPropagation(), { signal });
  }
  open(raw: unknown, frame?: OpenInterestFrame,current?:Series) {
    const settings = openInterestSettings(raw); this.form.replaceChildren();
    const header = document.createElement('header'), title = document.createElement('h2'), status = document.createElement('div');
    title.textContent = 'Open Interest sources'; const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close';
    close.setAttribute('aria-label', 'Close Open Interest settings'); close.addEventListener('click', () => this.dialog.close(), { signal: this.signal }); header.append(title, close);
    const fields = document.createElement('div'); fields.className = 'indicator-settings-fields';
    const native=Object.hasOwn(settings,'instrument'),instrument=settings.instrument;
    const fieldset = document.createElement('fieldset'), legend = document.createElement('legend'); legend.textContent = native?'Fixed native perpetual source':'Verified BTC perpetual venues'; fieldset.append(legend);
    if(native){const description=document.createElement('p');description.textContent=instrument?`Lighter · ${instrument.base} Perpetual · market ${instrument.native} · USD notional · ${instrument.settlement} settlement`:'Native source unavailable. Choose a supported perpetual market.';fieldset.append(description);}
    for (const venue of native?[]:RAW_OPEN_INTEREST_VENUES) {
      const label = document.createElement('label'), input = document.createElement('input'), text = document.createElement('span');
      input.type = 'checkbox'; input.name = 'venue'; input.value = venue; input.checked = settings.venues.includes(venue); text.textContent = openInterestVenueLabel(venue);
      label.append(input, text); fieldset.append(label);
    }
    const help = document.createElement('p'); help.textContent = native?'Venue-reported OI notional in USD; its value also moves with the mark price. This source stays fixed when changing charts. Observations begin when connected.':'Total requires fresh, verified BTC observations from every selected venue. Missing or stale samples leave a gap in Total; individual venue levels remain visible.';
    const target=current?.instrument;
    if(target&&nativeTickerEligible(target)&&target.product==='perpetual'&&(!instrument||lighterStatsProfileKey(target)!==lighterStatsProfileKey(instrument))){const use=document.createElement('button');use.type='button';use.textContent=`Use chart market · Lighter ${target.base}`;use.onclick=()=>{this.apply(openInterestSettings({...settings,instrument:{...target}}));this.dialog.close();};fields.append(use);}
    if(native&&current&&marketOf(current)==='perpetual'&&instrumentOf(current).base==='BTC'){const use=document.createElement('button');use.type='button';use.textContent='Use verified BTC venue sources';use.onclick=()=>{const {instrument:_,...legacy}=settings;this.apply(openInterestSettings({...legacy,venues:[...RAW_OPEN_INTEREST_VENUES]}));this.dialog.close();};fields.append(use);}
    const provenance = document.createElement('details'); provenance.className = 'open-interest-source-details';
    const provenanceSummary = document.createElement('summary'); provenanceSummary.textContent = 'Source and coverage details'; provenance.append(provenanceSummary);
    const provenanceBody = document.createElement('div');
    for (const venue of native?[]:settings.venues) {
      const feed = frame?.feeds[venue], item = document.createElement('div');
      item.textContent = `${openInterestVenueLabel(venue)} · ${feed?.source ?? 'source pending'} · ${feed?.unitVerification?.status ?? 'unit unknown'} ${feed?.unitVerification?.units ?? ''} · ${feed?.lastError ?? frame?.history ?? 'No source detail is available.'}`;
      provenanceBody.append(item);
    }
    if(native){const feed=frame?.feeds.lighter;provenanceBody.textContent=`Lighter · ${feed?.source??'market_stats.open_interest_usd'} · reported USD notional · API frame-generation timestamp (ms) · ${feed?.lastError??frame?.history??'Waiting for observations.'}`;}
    else if (!settings.venues.length) provenanceBody.textContent = 'No venues are selected.';
    provenance.append(provenanceBody);
    fields.append(fieldset, help, provenance); status.className = 'dialog-status'; status.setAttribute('role', 'status');
    const footer = document.createElement('footer'), cancel = document.createElement('button'), save = document.createElement('button');
    cancel.type = 'button'; cancel.textContent = 'Cancel'; cancel.addEventListener('click', () => this.dialog.close(), { signal: this.signal });
    save.type = 'submit'; save.textContent = 'Apply'; save.className = 'primary'; footer.append(cancel, save);
    this.form.append(header, fields, status, footer);
    this.form.onsubmit = event => {
      event.preventDefault();
      if(native){this.apply(openInterestSettings(settings));this.dialog.close();return;}
      const venues = [...fieldset.querySelectorAll<HTMLInputElement>('input[name="venue"]:checked')].map(input => input.value as RawOpenInterestVenue);
      if (!venues.length) { status.textContent = 'Select at least one verified venue.'; return; }
      this.apply(openInterestSettings({ ...settings, venues })); this.dialog.close();
    };
    this.dialog.showModal();
  }
  dispose() { if (this.disposed) return; this.disposed = true; this.dialog.close(); this.dialog.remove(); }
}
