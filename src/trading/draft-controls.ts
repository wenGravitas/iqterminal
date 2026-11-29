import {ACCOUNT_REGISTRY_KEY, restoreRegistry} from './foundation/accounts';
import type {BaseAsset} from './foundation/domain';
import type {TradingController} from './controller';
import type {ProtectionUnit} from './order-draft';

/** Common native-DOM controls mounted inside the incumbent order ticket. */
export class TicketDraftControls {
  readonly element=document.createElement('div');
  readonly protections=document.createElement('div');
  readonly summary=document.createElement('p');
  readonly advanced=document.createElement('details');
  private account=document.createElement('select');
  private instrument=document.createElement('select');
  private sizing=document.createElement('select');
  private newEntry=document.createElement('button');
  private entryNotice=document.createElement('p');
  private postOnly=document.createElement('input');
  private stop=this.protection('stop');private target=this.protection('target');
  private abort=new AbortController();private release:()=>void;
  constructor(private controller:TradingController){
    this.element.className='hl-execution-selection';this.protections.className='hl-draft-protections';this.summary.className='hl-draft-summary';this.summary.setAttribute('role','status');
    this.account.setAttribute('aria-label','Trading account');this.instrument.setAttribute('aria-label','Execution instrument');this.sizing.setAttribute('aria-label','Position sizing mode');
    for(const base of ['BTC','ETH'])this.instrument.add(new Option(`${base} / USDC perpetual`,base));
    for(const [value,label] of [['base','Base quantity'],['notional','USDC notional'],['fixed-cash','USDC risk'],['equity-percent','Equity risk %']])this.sizing.add(new Option(label,value));
    const pick=()=>{const account=this.accounts().find(a=>a.id===this.account.value)??null;void controller.selectExecution(account,this.instrument.value as BaseAsset).catch(error=>{this.summary.textContent=error instanceof Error?error.message:'Account selection failed';});};
    this.account.addEventListener('change',pick,{signal:this.abort.signal});this.instrument.addEventListener('change',pick,{signal:this.abort.signal});
    this.account.addEventListener('focus',()=>this.refreshAccounts(),{signal:this.abort.signal});
    this.sizing.addEventListener('change',()=>controller.draft.edit({sizing:this.sizing.value as 'base'|'notional'|'fixed-cash'|'equity-percent',size:''}),{signal:this.abort.signal});
    window.addEventListener('storage',()=>this.refreshAccounts(),{signal:this.abort.signal});
    const advancedLabel=document.createElement('summary');advancedLabel.textContent='Advanced';this.postOnly.type='checkbox';this.postOnly.setAttribute('aria-label','Post-only limit order');
    const postLabel=document.createElement('label');postLabel.append(this.postOnly,document.createTextNode('Post-only'));
    this.postOnly.addEventListener('change',()=>controller.draft.edit({postOnly:this.postOnly.checked}),{signal:this.abort.signal});
    this.advanced.append(advancedLabel,this.sizing,postLabel);
    this.newEntry.type='button';this.newEntry.textContent='New entry';this.newEntry.addEventListener('click',()=>controller.draft.startNewEntry(),{signal:this.abort.signal});
    this.entryNotice.className='hl-draft-summary';this.entryNotice.textContent='Showing observed position and orders. Manage them in Positions or Open orders.';
    this.element.append(this.account,this.instrument);this.protections.append(this.entryNotice,this.newEntry,this.stop.root,this.target.root,this.advanced,this.summary);
    this.refreshAccounts();this.release=controller.draft.subscribe(()=>this.render());
  }
  private accounts(){try{return restoreRegistry(localStorage.getItem(ACCOUNT_REGISTRY_KEY)).accounts.filter(a=>a.mode==='read-only');}catch{return [];}}
  private refreshAccounts(){const current=this.account.value;this.account.replaceChildren(new Option('Hyperliquid · existing connection',''));for(const a of this.accounts())this.account.add(new Option(`${a.name} · ${a.identity.venue==='lighter'?'Lighter':'Hyperliquid'} · ${a.environment.toUpperCase()}`,a.id));this.account.value=current;}
  private protection(key:'stop'|'target'){
    const root=document.createElement('div'),label=document.createElement('label'),enabled=document.createElement('input'),value=document.createElement('input'),unit=document.createElement('select');
    root.className='hl-draft-protection';enabled.type='checkbox';value.inputMode='decimal';value.autocomplete='off';
    const title=key==='stop'?'Stop loss':'Take profit';enabled.setAttribute('aria-label',`${title} enabled`);value.setAttribute('aria-label',`${title} value`);unit.setAttribute('aria-label',`${title} units`);
    label.append(enabled,document.createTextNode(title));for(const [v,text] of [['price','Price'],['cash','USDC P/L'],['percent','Price move %']])unit.add(new Option(text,v));
    const change=()=>this.controller.draft.edit({[key]:{enabled:enabled.checked,unit:unit.value as ProtectionUnit,value:value.value}});
    for(const c of [enabled,value,unit])c.addEventListener(c===value?'input':'change',change);
    root.append(label,value,unit);return {root,enabled,value,unit};
  }
  private render(){const state=this.controller.draft.state;const active=Boolean(state.account);this.instrument.hidden=!active;this.protections.hidden=!active;this.account.value=state.account?.id??'';this.instrument.value=state.base;this.sizing.value=state.sizing;
    const managing=state.entryMode==='manage';this.newEntry.hidden=!active||!managing;this.entryNotice.hidden=!active||!managing;
    this.advanced.hidden=managing;this.summary.hidden=managing;
    for(const key of ['stop','target'] as const){const controls=this[key],p=state[key];controls.root.hidden=managing;controls.enabled.checked=p.enabled;controls.value.disabled=!p.enabled;controls.unit.disabled=!p.enabled;controls.unit.value=p.unit;if(document.activeElement!==controls.value)controls.value.value=p.value;}
    this.postOnly.checked=state.postOnly;this.postOnly.disabled=state.kind!=='limit';
    const p=this.controller.draft.preview;
    this.summary.textContent=[!state.stop.enabled?'No draft stop · loss risk is unbounded by this plan':null,p.margin?`Est. margin ${p.margin} USDC`:null,p.loss?`Price loss ${p.loss} USDC`:null,p.reward?`Price reward ${p.reward} USDC`:null,...p.errors].filter(Boolean).join(' · ');
  }
  dispose(){this.abort.abort();this.release();this.element.remove();this.protections.remove();}
}
