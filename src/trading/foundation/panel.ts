import {venueIconPath} from '../../chart/venue-label';
import {credentialExpiryWarning,type ImportedAccountRecord} from './imported-account';
import {AccountOnboarding} from './account-onboarding';
import type {TradingController} from '../controller';
import type { IContentRenderer, IDockviewPanelProps } from 'dockview-core';
import './style.css';
import Decimal from 'decimal.js';
import { ACCOUNT_REGISTRY_KEY, groupAccounts, restoreRegistry, validateRegistry } from './accounts.ts';
import { accountScope, credentialScope, type AccountAllocation, type AccountRegistry, type BaseAsset, type ExecutionAccount, type TradePlan } from './domain.ts';
import { FoundationAccountClient, type AccountRead } from './client.ts';
import { previewAllocation } from './risk.ts';
import { executionIdentityDescription } from './confirmation.ts';
import { GroupSimulator, rehearsalAccounts, simulatedSnapshot, type SimEvent } from './simulator.ts';

const SIM_KEY = 'iq.trading.rehearsal.v1';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag); node.textContent = text; node.className = className; return node;
}
function button(text: string, action: () => void, signal: AbortSignal) { const b = el('button', text); b.type = 'button'; b.addEventListener('click', action, { signal }); return b; }
function rowButton(text:string,action:()=>void){const b=el('button',text);b.type='button';b.onclick=action;return b;}
function input(name: string, value = '', type = 'text') { const i = el('input'); i.type = type; i.value = value; i.setAttribute('aria-label', name); i.autocomplete = 'off'; i.spellcheck = false; return i; }
function select(name: string, options: [string, string][]) { const s = el('select'); s.setAttribute('aria-label', name); for (const [value, label] of options) s.add(new Option(label, value)); return s; }
function field(name: string, control: HTMLElement) { const l = el('label', '', 'tf-field'); l.append(el('span', name), control); return l; }

/** Native DOM account planning and explicitly selected deterministic rehearsal. */
export class TradingFoundationPanel implements IContentRenderer {
  readonly element = el('section', '', 'trading-foundation');
  private abort = new AbortController();
  private client = new FoundationAccountClient();
  private registry: AccountRegistry;
  private selection = select('Execution account or group', []);
  private status = el('p', 'Add an account to inspect its native venue, or explicitly load a practice group.', 'tf-status');
  private accountRows = el('div', '', 'tf-accounts');
  private accountDetails = el('div');
  private accountSummary = el('h3', 'Accounts');
  private allocations = el('div', '', 'tf-allocations');
  private outcomes = el('div', '', 'tf-outcomes');
  private quoteReadout = el('p', 'Execution quote unavailable', 'tf-note');
  private groupMembers = el('div', '', 'tf-group-members');
  private base = select('Plan instrument', [['BTC', 'BTC / USDC perpetual'], ['ETH', 'ETH / USDC perpetual']]);
  private side = select('Plan side', [['buy', 'Buy / long'], ['sell', 'Sell / short']]);
  private entry = input('Plan entry price'); private stop = input('Plan stop price');
  private risk = input('Risk amount', '0.5');
  private riskMode = select('Risk mode', [['equity-percent', '% of current equity'], ['fixed-cash', 'Fixed USDC per account']]);
  private stopMode = select('Stop interpretation', [['absolute', 'Absolute stop level'], ['relative-distance', 'Same stop distance on each venue']]);
  private targets = input('Targets price:percent, comma separated'); private stopPercent = input('Stop allocation percent', '100');
  private slippage = input('Slippage provision basis points', '50'); private drift = input('Maximum venue price drift basis points', '50');
  private serviceToken = input('Testnet service token', '', 'password');
  private serviceConnected = false;
  private serviceSnapshots = new Map<string, AccountRead['snapshot']>();
  private serviceIntents: { accountId: string; status: string; message: string }[] = [];
  private data = new Map<string, AccountRead>();
  private errors = new Map<string, string>();
  private generation = 0; private dead = false; private busy = false;
  private draftId = `plan-${crypto.randomUUID()}`;
  private plan?: TradePlan; private preview: AccountAllocation[] = []; private simulation?: GroupSimulator;
  private rehearse: HTMLButtonElement; private submit: HTMLButtonElement;
  private onboarding?:AccountOnboarding;
  private accountInfo?:HTMLDialogElement;
  private importedAccounts=new Map<string,ImportedAccountRecord>();
  private confirm = el('dialog', '', 'tf-confirm');
  constructor(private options: { fixtureMode?: boolean; openLegacy?(): void; controller?:TradingController } = {}) {
    let saved: string | null = null; try { saved = localStorage.getItem(ACCOUNT_REGISTRY_KEY); } catch { /* Session-only registry. */ }
    this.registry = restoreRegistry(saved);
    const signal = this.abort.signal;
    const header = el('header', '', 'tf-toolbar'); header.append(el('strong', 'Trading Accounts'), button('HL BTC ticket', () => this.options.openLegacy?.(), signal));
    this.status.setAttribute('role', 'status'); this.status.setAttribute('aria-live', 'polite');
    const body = el('div', '', 'tf-body');
    const scope = el('section', '', 'tf-section'); this.accountDetails.append(this.accountSummary, this.accountRows); scope.append(field('Execution destination', this.selection), this.accountDetails);
    const refresh = button('Refresh & preview', () => { void this.refresh(); }, signal);
    const practice = button('Load practice accounts', () => this.loadPractice(), signal); scope.append(refresh);
    this.selection.addEventListener('change', () => { this.registry.selectedId = this.selection.value || null; this.persist(); this.invalidate(); this.render(); }, { signal });
    scope.append(button('Add account',()=>this.openOnboarding(),signal));
    const group = el('details'); group.append(el('summary', 'Create account group'));
    const groupForm = el('form', '', 'tf-form'); const groupName = input('Group name');
    const saveGroup = el('button', 'Save group'); saveGroup.type = 'submit'; groupForm.append(field('Group name', groupName), this.groupMembers, saveGroup);
    groupForm.addEventListener('submit', event => {
      event.preventDefault(); this.run(() => {
        const ids = [...this.groupMembers.querySelectorAll<HTMLInputElement>('input:checked')].map(x => x.value);
        const id = `group-${crypto.randomUUID()}`;
        this.registry = validateRegistry({ ...this.registry, groups: [...this.registry.groups, { id, name: groupName.value, accountIds: ids }], selectedId: id });
        this.persist(); this.invalidate(); this.render(); group.open = false;
      });
    }, { signal }); group.append(groupForm); scope.append(group);
    const ticket = el('section', '', 'tf-section'); ticket.append(el('h3', 'Risk plan'), this.quoteReadout);
    const grid = el('div', '', 'tf-grid'); grid.append(field('Instrument', this.base), field('Direction', this.side), field('Entry', this.entry), field('Stop', this.stop),
      field('Risk basis', this.riskMode), field('Risk per account', this.risk), field('Stop interpretation', this.stopMode), field('Stop coverage %', this.stopPercent),
      field('Slippage provision · bp', this.slippage), field('Maximum venue drift · bp', this.drift), field('Targets · price:percent', this.targets));
    ticket.append(grid, button('Use execution quote', () => this.useQuote(), signal), this.allocations,
      el('p', 'Stops describe intended risk; gaps and liquidity can produce larger losses. TP and SL coverage are separate.', 'tf-note'));
    this.rehearse = button('Rehearse group plan', () => this.startSimulation(), signal); ticket.append(this.rehearse);
    for (const control of [this.base, this.side, this.entry, this.stop, this.riskMode, this.risk, this.stopMode, this.stopPercent, this.slippage, this.drift, this.targets]) control.addEventListener('change', () => {
      this.editDraft();
      if (control === this.base) this.data.clear();
      this.calculate(); this.renderAllocations(); this.renderOutcomes();
    }, { signal });
    const sim = el('section', '', 'tf-section'); sim.append(el('h3', 'Group rehearsal'), el('p', 'Simulated execution only. Account balances, fills and delays are synthetic.', 'tf-note'));
    const scenario = select('Rehearsal event', [['fill', 'Partial fill → acknowledge protection'], ['reject', 'Reject one follower'], ['timeout', 'Lose one acknowledgment'], ['manual-close', 'Observe manual follower close'], ['emergency', 'Emergency stop → reconcile flat']]);
    sim.append(scenario, button('Apply event', () => this.scenario(scenario.value), signal), this.outcomes);
    const service = el('details', '', 'tf-service'); service.append(el('summary', 'Testnet signing service'));
    service.append(el('p', 'Connect your locally started service at 127.0.0.1:8789. It holds dedicated testnet keys. Lighter API keys also permit owner withdrawals/transfers; this service only allows scoped trading commands. Session token is never saved.', 'tf-note'), field('Service token · session only', this.serviceToken), button('Connect testnet service', () => { void this.connectService(); }, signal), button('Disconnect service', () => { this.serviceToken.value = ''; this.serviceConnected = false; this.serviceSnapshots.clear(); this.serviceIntents = []; this.preview = []; this.renderAllocations(); this.status.textContent = 'Signing service disconnected from this panel. Venue orders remain authoritative.'; }, signal));
    this.submit = button('Review testnet limit entry', () => this.reviewTestnet(), signal); service.append(this.submit,
      el('p', 'Single-account native limit entry only. This does not arm a copier or an automatic exit manager. Reconcile positions and place protection through your venue before leaving a filled position.', 'tf-note'));
    const localRead=this.localReadControls();
    const planning=el('details','','tf-section');planning.append(el('summary','Risk planning & practice'),ticket,practice,sim);const advancedConnections=el('details','','tf-service');advancedConnections.append(el('summary','Advanced legacy service connections'),localRead,service);body.append(scope,this.installedReadControls(),advancedConnections,planning); this.element.append(header, this.status, body, this.confirm);
    try {
      const saved = localStorage.getItem(SIM_KEY);
      if (saved && saved.length < 300_000) { const value = JSON.parse(saved); const selected = groupAccounts(this.registry); if (selected.length && selected.every(a => a.mode === 'simulated') && value.state.children.every((c: any) => selected.some(a => a.id === c.accountId))) {
        this.plan = value.plan; this.simulation = new GroupSimulator(value.plan, [], selected, value.state); this.draftId = value.plan.id;
        this.base.value = value.plan.base; this.side.value = value.plan.side; this.entry.value = value.plan.entry; this.stop.value = value.plan.stop;
        this.riskMode.value = value.plan.risk.mode; this.risk.value = value.plan.risk.value; this.stopMode.value = value.plan.stopMode;
        this.stopPercent.value = value.plan.stopPercent; this.slippage.value = value.plan.slippageBps; this.drift.value = value.plan.maxDriftBps;
        this.targets.value = value.plan.targets.map((t: { price: string; percent: string }) => `${t.price}:${t.percent}`).join(',');
      } }
    } catch { /* Invalid rehearsal state never restores a signer or real command. */ }
    this.render();
    if(this.options.controller){const release=this.options.controller.subscribe(()=>this.render());this.abort.signal.addEventListener('abort',release,{once:true});}
  }
  private installedReadControls(){
    const root=el('section','','tf-section'),status=el('p','Checking installed local account component…','tf-note'),password=input('Local credential vault passphrase','','password'),unlock=button('Unlock accounts',()=>{void action(async()=>{const local=this.options.controller!.installedAccounts,s=await local.vaultStatus();if(!s.exists)throw Error('Use Add account to create your local encrypted vault.');const value=password.value;password.value='';await local.unlockVault(value);await restore();});},this.abort.signal);
    let busy=false;
    const restore=async()=>{const local=this.options.controller!.installedAccounts,records=await local.savedAccounts();if(this.dead)return;this.importedAccounts=new Map(records.map(r=>[r.id,r]));this.render();if(records.some(r=>['reconnecting','connected','connecting'].includes(r.state)))await this.restoreInstalledAccounts();status.textContent=records.length?'Local vault unlocked · authenticated reads reconnect automatically · trading locked':'Local vault unlocked. Add an account to connect.';};
    const action=async(work:()=>Promise<void>)=>{if(busy||this.dead)return;busy=true;unlock.disabled=true;try{await work();}catch(e){if(!this.dead)status.textContent=e instanceof Error?e.message:'Local account connection unavailable.';}finally{busy=false;if(!this.dead)unlock.disabled=false;}};
    root.append(el('strong','Local account vault'),status,field('Vault passphrase · never saved in the browser',password),unlock,button('Reconnect saved accounts',()=>{void action(restore);},this.abort.signal),button('Lock accounts',()=>{void action(async()=>{this.options.controller?.disconnectLocalRead();await this.options.controller!.installedAccounts.lockVault();password.value='';this.importedAccounts.clear();status.textContent='Local vault locked. Venue orders and positions are unchanged.';this.render();});},this.abort.signal));
    this.abort.signal.addEventListener('abort',()=>{password.value='';},{once:true});
    if(this.options.fixtureMode||!this.options.controller){root.hidden=true;return root;}if(location.hostname!=='127.0.0.1'){const link=el('a','Open installed local IQ');link.href='http://127.0.0.1:4173/';link.target='_blank';link.rel='noopener noreferrer';root.append(link);}
    void action(async()=>{const state=await this.options.controller!.installedAccounts.vaultStatus();if(this.dead)return;if(state.unlocked)await restore();else status.textContent=state.exists?'Unlock your saved accounts. Mainnet trading remains locked.':'Add account creates your encrypted local vault.';});return root;
  }
  private localReadControls(){
    const root=el('details','','tf-service');root.append(el('summary','Lighter authenticated account reads'));
    const token=input('Lighter read-only service token','','password'),status=el('p','Connect the local read-only service on 127.0.0.1:8790. This does not enable trading.','tf-note');status.setAttribute('role','status');
    const profile=select('Lighter local service environment',[['mainnet-read-only','Mainnet · read-only · port 8790'],['testnet','Testnet · port 8789']]);
    const controller=this.options.controller,connect=button('Connect Lighter account reads',()=>{void (async()=>{
      if(!controller)return;connect.disabled=true;status.textContent='Verifying local account access…';
      const value=token.value;token.value='';
      let connected=false;
      try{const entries=await controller.connectLocalRead(value,profile.value as 'mainnet-read-only'|'testnet');connected=true;if(this.dead)return;
        const accounts=[...this.registry.accounts];
        for(const entry of entries){const existing=accounts.find(a=>a.id===entry.account.id||accountScope(a)===accountScope(entry.account));
          if(existing){if(existing.id!==entry.account.id||JSON.stringify(existing.identity)!==JSON.stringify(entry.account.identity))throw Error('Local service account conflicts with a saved identity; reconcile account configuration first');}
          else accounts.push(entry.account);
        }
        this.registry=validateRegistry({...this.registry,accounts,selectedId:this.registry.selectedId??entries[0]?.account.id??null});this.persist();
        for(const entry of entries){const existing=this.data.get(entry.account.id);if(existing)this.data.set(entry.account.id,{...existing,snapshot:entry.snapshot});}
        this.render();status.textContent=controller.state.localReadService.profile==='testnet'?'Authenticated Lighter testnet reads connected · review testnet orders in Trading':'Authenticated Lighter mainnet reads connected · ticket execution remains locked';
      }catch(error){if(connected)controller.disconnectLocalRead();if(!this.dead)status.textContent=error instanceof Error?error.message:'Local service unavailable';}
      finally{if(!this.dead)connect.disabled=false;}
    })();},this.abort.signal);
    profile.addEventListener('change',()=>{controller?.disconnectLocalRead();token.value='';status.textContent=profile.value==='testnet'?'Connect your dedicated testnet service on 127.0.0.1:8789. Mainnet credentials are not accepted.':'Connect the mainnet read-only service on 127.0.0.1:8790. Trading is disabled.';},{signal:this.abort.signal});
    connect.disabled=!controller;
    root.append(status,field('Local service environment',profile),field('Session token · never saved',token),connect,button('Disconnect Lighter account reads',()=>{controller?.disconnectLocalRead();token.value='';status.textContent='Local authenticated reads disconnected. Existing venue orders are unchanged.';},this.abort.signal));
    this.abort.signal.addEventListener('abort',()=>{token.value='';},{once:true});
    return root;
  }
  init(_params: IDockviewPanelProps) {}
  private run(action: () => void) { try { action(); } catch (e) { this.status.textContent = e instanceof Error ? e.message : 'Account action failed'; } }
  private persist() { try { localStorage.setItem(ACCOUNT_REGISTRY_KEY, JSON.stringify(this.registry)); } catch { this.status.textContent = 'Storage unavailable; account names last for this session only'; } }
  private editDraft() { this.simulation = undefined; this.draftId = `plan-${crypto.randomUUID()}`; try { localStorage.removeItem(SIM_KEY); } catch { /* Session-only rehearsal is also invalidated. */ } }
  private invalidate() { this.generation++; this.preview = []; this.data.clear(); this.errors.clear(); this.editDraft(); this.status.textContent = 'Destination changed. Refresh account and execution quote to review allocations.'; }
  private openOnboarding(record?:ImportedAccountRecord){
    this.onboarding?.dispose();
    this.onboarding=new AccountOnboarding({client:this.client,local:()=>{if(this.options.fixtureMode)throw Error('Private account services are unavailable in fixture mode');if(!this.options.controller)throw Error('Trading controller unavailable');return this.options.controller.installedAccounts;},hyperliquidForm:this.accountForm(true),exists:account=>this.registry.accounts.some(a=>accountScope(a)===accountScope(account)),save:account=>{this.registry=validateRegistry({...this.registry,accounts:[...this.registry.accounts,account],selectedId:account.id});this.persist();this.invalidate();this.render();this.status.textContent='Watch-only account saved. Trading remains locked.';},connected:async account=>{await this.restoreInstalledAccounts(account.id);}});
    this.onboarding.show(this.element);if(record)this.onboarding.resume(record);
  }
  private async restoreInstalledAccounts(selectedId?:string){const controller=this.options.controller;if(!controller)return;const entries=await controller.connectInstalledAccounts();this.importedAccounts=new Map((await controller.installedAccounts.savedAccounts()).map(r=>[r.id,r]));const accounts=[...this.registry.accounts];for(const entry of entries){const prior=accounts.find(a=>a.id===entry.account.id||accountScope(a)===accountScope(entry.account));if(prior&&(prior.id!==entry.account.id||JSON.stringify(prior.identity)!==JSON.stringify(entry.account.identity)))throw Error('A saved account already uses this native identity. Review it before connecting another credential.');if(!prior)accounts.push(entry.account);}this.registry=validateRegistry({...this.registry,accounts,selectedId:selectedId??this.registry.selectedId??entries[0]?.account.id??null});this.persist();this.render();this.status.textContent='Authenticated account reads connected. Mainnet trading remains locked.';}
  private accountForm(onlyHyperliquid=false) {
    const f = el('form', '', 'tf-form'), name = input('Account name'), venue = select('Account venue', [['hyperliquid', 'Hyperliquid'], ['lighter', 'Lighter']]),
      network = select('Account environment', [['testnet', 'Testnet · read-only'], ['mainnet', 'Mainnet · read-only']]), principal = input('Principal or L1 owner'), execution = input('Hyperliquid execution subaccount'), index = input('Lighter account index'), key = input('Lighter API-key index', '2');
    if(onlyHyperliquid){venue.value='hyperliquid';network.value='mainnet';venue.setAttribute('aria-label','Hyperliquid venue');network.setAttribute('aria-label','Hyperliquid environment');name.setAttribute('aria-label','Hyperliquid account name');}
    const hl = field('HL subaccount address · optional', execution), li = el('div', '', 'tf-grid'); li.append(field('Lighter account index', index), field('Dedicated API-key index', key)); li.hidden = true;
    venue.addEventListener('change', () => { hl.hidden = venue.value !== 'hyperliquid'; li.hidden = venue.value !== 'lighter'; }, { signal: this.abort.signal });
    const choices = select('Discovered Lighter account', []), discoveryStatus = el('span', '', 'tf-note');
    choices.hidden = true;
    let discoveryGeneration = 0, discovering = false;
    const discover = button('Find my accounts', () => {
      if (discovering) return;
      const owner = principal.value.trim(), environment = network.value as 'testnet' | 'mainnet', generation = ++discoveryGeneration;
      discovering = true; discover.disabled = true; discoveryStatus.textContent = 'Finding accounts…';
      void this.client.discover(owner, environment).then(accounts => {
        if (this.dead || generation !== discoveryGeneration) return;
        choices.replaceChildren(new Option('Choose an account', ''));
        for (const account of accounts) choices.add(new Option(`Account ${account.accountIndex} · type ${account.accountType} · status ${account.status}`, String(account.accountIndex)));
        choices.hidden = accounts.length === 0;
        discoveryStatus.textContent = accounts.length ? 'Owner verified. Select an account; trading stays locked.' : 'No accounts found for this wallet on this network.';
      }).catch(error => {
        if (!this.dead && generation === discoveryGeneration) discoveryStatus.textContent = error instanceof Error ? error.message : 'Account discovery failed';
      }).finally(() => { discovering = false; discover.disabled = false; });
    }, this.abort.signal);
    choices.addEventListener('change', () => { index.value = choices.value; }, {signal: this.abort.signal});
    for (const control of [principal, network, venue]) control.addEventListener('input', () => {
      discoveryGeneration++; choices.hidden = true; choices.replaceChildren(); discoveryStatus.textContent = '';
    }, {signal: this.abort.signal});
    li.append(discover, choices, discoveryStatus);
    const save = el('button', 'Save read-only account'); save.type = 'submit';
    f.append(field('Name', name), field('Venue', venue), field('Environment', network), field('Principal / L1 owner', principal), hl, li, save);
    f.addEventListener('submit', event => { event.preventDefault(); this.run(() => {
      const a: ExecutionAccount = { id: `account-${crypto.randomUUID()}`, name: name.value, environment: network.value as 'testnet' | 'mainnet', mode: 'read-only',
        identity: venue.value === 'hyperliquid' ? { venue: 'hyperliquid', principal: principal.value.trim(), executionAddress: execution.value.trim() || null }
          : { venue: 'lighter', owner: principal.value.trim(), accountIndex: Number(index.value), apiKeyIndex: Number(key.value) },
        policy: { maxRiskCash: '100', maxGrossNotional: '100000', maxLeverage: '1' } };
      this.registry = validateRegistry({ ...this.registry, accounts: [...this.registry.accounts, a], selectedId: a.id }); this.persist(); this.invalidate(); this.render();
      this.onboarding?.dispose();
    }); }, { signal: this.abort.signal });if(onlyHyperliquid){venue.parentElement!.hidden=true;}return f;
  }
  private loadPractice() {
    this.run(() => {
      const accounts = rehearsalAccounts(), ids = accounts.map(a => a.id), id = 'practice-group';
      this.registry = validateRegistry({ ...this.registry, accounts: [...this.registry.accounts.filter(a => !ids.includes(a.id)), ...accounts],
        groups: [...this.registry.groups.filter(g => g.id !== id), { id, name: 'Practice · HL + Lighter', accountIds: ids }], selectedId: id });
      this.entry.value = '100000'; this.stop.value = '99000'; this.targets.value = '102000:50,103000:50'; this.slippage.value = '0';
      this.persist(); this.invalidate(); this.render(); void this.refresh();
    });
  }
  private practiceRead(account: ExecutionAccount, now: number): AccountRead {
    const base = this.base.value as BaseAsset, price = base === 'BTC' ? '100000' : '4000';
    return { snapshot: simulatedSnapshot(account, now), spec: { venue: account.identity.venue, environment: account.environment, base, quote: 'USDC', payoff: 'linear', marketId: base === 'BTC' ? 1 : 0,
      sizeDecimals: base === 'BTC' ? 5 : 4, priceDecimals: base === 'BTC' ? 1 : 2, significantFigures: null, minSize: base === 'BTC' ? '0.00001' : '0.0001', minNotional: '10',
      maxLeverage: '5', makerFeeBps: '0', takerFeeBps: '0', capabilities: { limit: true, protectedIoc: true, postOnly: true, modify: true, reduceOnly: true, conditionalExits: true, nativeTwap: false, signing: 'none' } },
      quote: { venue: account.identity.venue, environment: account.environment, base, bid: price, ask: price, mark: price, triggerSource: 'Simulated mark', asOf: now } };
  }
  private async refresh() {
    if (this.busy) return;
    const accounts = groupAccounts(this.registry), generation = ++this.generation; this.busy = true; this.status.textContent = 'Reading selected execution accounts and native markets…'; this.renderAllocations();
    await Promise.all(accounts.map(async a => { try {
      if (this.options.fixtureMode && a.mode !== 'simulated') throw Error('Real venue reads and signing are disabled in diagnostic fixture mode');
      const read = a.mode === 'simulated' ? this.practiceRead(a, Date.now()) : await this.client.read(a, this.base.value as BaseAsset);
      if (this.dead || generation !== this.generation) return;
      if (this.serviceSnapshots.has(a.id)) read.snapshot = this.serviceSnapshots.get(a.id)!;
      this.data.set(a.id, read); this.errors.delete(a.id);
    } catch (error) { if (!this.dead && generation === this.generation) { this.data.delete(a.id); this.errors.set(a.id, error instanceof Error ? error.message : 'Account unavailable'); } } }));
    this.busy = false; if (this.dead || generation !== this.generation) return;
    this.calculate(); this.render(); this.status.textContent = this.errors.size ? 'Some accounts are unavailable. Each failed account remains blocked.' : `Updated ${accounts.length} ${accounts.every(a => a.mode === 'simulated') ? 'simulated' : 'read-only'} accounts. Review each allocation.`;
  }
  private buildPlan(): TradePlan {
    return { id: this.draftId, version: 1, base: this.base.value as BaseAsset, side: this.side.value as 'buy' | 'sell', entry: this.entry.value, stop: this.stop.value,
      risk: { mode: this.riskMode.value as 'equity-percent' | 'fixed-cash', value: this.risk.value }, stopMode: this.stopMode.value as 'absolute' | 'relative-distance',
      targets: this.targets.value.trim() ? this.targets.value.split(',').map(text => { const [price, percent] = text.trim().split(':'); return { price, percent }; }) : [], stopPercent: this.stopPercent.value,
      slippageBps: this.slippage.value, maxDriftBps: this.drift.value, maxDelayMs: 30_000, createdAt: Date.now() };
  }
  private calculate() {
    this.plan = this.buildPlan(); this.preview = [];
    for (const a of groupAccounts(this.registry)) {
      const read = a.mode === 'simulated' ? this.practiceRead(a, Date.now()) : this.data.get(a.id);
      if (read) { this.data.set(a.id, read); this.preview.push(previewAllocation(a, read.snapshot, read.spec, read.quote, this.plan)); }
    }
  }
  private useQuote() { const first = groupAccounts(this.registry)[0], q = first && this.data.get(first.id)?.quote; if (q) { this.entry.value = this.side.value === 'buy' ? q.ask : q.bid; this.editDraft(); this.calculate(); this.renderAllocations(); this.renderOutcomes(); } else this.status.textContent = 'Refresh the selected execution market first'; }
  private render() {
    this.selection.replaceChildren(new Option('Select account or group', ''));
    for (const a of this.registry.accounts) this.selection.add(new Option(`${a.name} · ${a.identity.venue} · ${a.mode === 'simulated' ? 'SIMULATED' : a.environment.toUpperCase()}`, a.id));
    for (const g of this.registry.groups) this.selection.add(new Option(`${g.name} · ${g.accountIds.length} accounts`, g.id));
    this.selection.value = this.registry.selectedId ?? '';
    this.groupMembers.replaceChildren();
    for (const a of this.registry.accounts) { const check = input(a.name, a.id, 'checkbox'); this.groupMembers.append(field(a.name, check)); }
    this.accountRows.replaceChildren();
    const table=el('table','','tf-account-table'),head=table.createTHead().insertRow();
    for(const title of ['Account','Venue','Network','Access','Equity · USDC','Available margin','Status','Actions']){const cell=el('th',title);cell.scope='col';head.append(cell);}
    const body=table.createTBody();
    this.accountDetails.hidden=false;this.accountSummary.textContent='Accounts';
    const displayed=[...this.registry.accounts];for(const r of this.importedAccounts.values())if(!displayed.some(a=>a.id===r.id))displayed.push({id:r.id,name:r.name,environment:r.environment,mode:'read-only',identity:{venue:'lighter',owner:r.owner,accountIndex:r.accountIndex,apiKeyIndex:r.apiKeyIndex},policy:{maxRiskCash:'100',maxGrossNotional:'100000',maxLeverage:'1'}});
    for(const a of displayed){
      const authenticated=this.options.controller?.localReadAccounts.find(entry=>entry.account.id===a.id&&accountScope(entry.account)===accountScope(a));
      const snapshot=authenticated?.snapshot??this.data.get(a.id)?.snapshot,row=body.insertRow();row.title=accountScope(a);if(authenticated){const v=authenticated.verification;row.title+=` · Key ${v.apiKeyIndex} verified · ${v.marketIds.length||v.series.length?`${v.marketIds.length} native markets / ${v.series.length} series permitted`:'No market whitelist'} · ${v.validUntil?`Expires ${new Date(v.validUntil*1000).toISOString()}`:'No key expiry'} · Trading locked`;}
      for(const text of [a.name,a.identity.venue,a.environment.toUpperCase(),a.mode==='simulated'?'Practice':authenticated&&a.environment==='testnet'?'Testnet service':'Read only',snapshot?.equity??'—',snapshot?.availableMargin??'—',this.errors.get(a.id)??(authenticated?(Date.now()-authenticated.snapshot.asOf>15000?'Authenticated snapshot stale':a.environment==='testnet'?'Authenticated testnet':'Authenticated read-only'):this.importedAccounts.get(a.id)?.state.replaceAll('-',' ')??(a.identity.venue==='lighter'&&a.identity.authorization==='watch'?'Watch only':snapshot?'Public read-only':'Not connected'))])row.insertCell().textContent=text;
      const venueCell=row.cells[1],logo=el('img');logo.src=venueIconPath(a.identity.venue);logo.alt='';logo.width=12;logo.height=12;venueCell.prepend(logo,document.createTextNode(' '));
      const record=this.importedAccounts.get(a.id);if(record&&this.options.controller?.state.localReadService.error)row.cells[6].textContent='Reconnecting · '+this.options.controller.state.localReadService.error;if(record?.permissions){const warning=credentialExpiryWarning(record.permissions.validUntil);if(warning)row.cells[6].append(document.createTextNode(` · ${warning}`));}const menu=el('details'),summary=el('summary','Options');menu.append(summary);
      menu.append(rowButton('Account details',()=>this.showAccountDetails(a,record)));
      if(record)menu.append(rowButton('Reconnect / review permissions',()=>{void (async()=>{try{const review=await this.options.controller!.installedAccounts.reconnectAccount(record.id);if(!this.dead)this.openOnboarding(review);}catch(e){if(!this.dead)this.status.textContent=e instanceof Error?e.message:'Account reconnect unavailable';}})();}),rowButton('Manage key in Lighter',()=>this.showAccountDetails(a,record,'manage')));
      menu.append(rowButton('Rename',()=>this.showAccountDetails(a,record,'rename')),rowButton('Remove from IQ',()=>this.showAccountDetails(a,record,'remove')));
      row.insertCell().append(menu);
    }
    if(!displayed.length){const cell=body.insertRow().insertCell();cell.colSpan=8;cell.textContent='No accounts added. Add a wallet address to connect read-only.';}
    this.accountRows.append(table);
    this.renderAllocations(); this.renderOutcomes();
  }
  private showAccountDetails(account:ExecutionAccount,record?:ImportedAccountRecord,mode:'details'|'manage'|'rename'|'remove'='details'){
    this.accountInfo?.close();this.accountInfo?.remove();const dialog=el('dialog','','tf-confirm');this.accountInfo=dialog;
    const close=()=>{dialog.close();dialog.remove();if(this.accountInfo===dialog)this.accountInfo=undefined;};
    dialog.append(el('h3',mode==='manage'?'Manage venue authorization':mode==='rename'?'Rename account':mode==='remove'?'Remove account from IQ':account.name),el('p',`${account.identity.venue} · ${account.environment.toUpperCase()} · ${executionIdentityDescription(account)}`),el('p',record?.permissions?`Expires ${new Date(record.permissions.validUntil*1000).toLocaleString()} · ${record.markets.map(m=>m.symbol).join(', ')} · Mainnet trading locked`:'Public monitoring only; no verified local credential.'));
    if(mode==='manage'){const link=el('a','Open official Lighter');link.href='https://app.lighter.xyz/';link.target='_blank';link.rel='noopener noreferrer';dialog.append(el('p','Review open positions and working orders before expiration, rotation or revocation. These actions do not cancel orders or close positions. IQ does not replace or revoke venue keys automatically.'),link);}
    if(mode==='rename'||mode==='remove'){
      const name=input('New account name',account.name),message=el('p','','tf-note');if(mode==='rename')dialog.append(field('Account name',name));else dialog.append(el('p','Remove this local connection and its saved credential from IQ only. This will not revoke the venue key, cancel orders or close positions. The durable identity and execution ledgers are retained.'));
      const accept=rowButton(mode==='rename'?'Save name':'Remove local connection',()=>{if(accept.disabled)return;accept.disabled=true;void(async()=>{try{
        if(mode==='rename'){let nextName=name.value.trim();if(!nextName||nextName.length>80)throw Error('Use an account name of 1–80 characters.');if(record){const updated=await this.options.controller!.installedAccounts.renameAccount(record.id,record.revision,nextName);nextName=updated.name;this.importedAccounts.set(updated.id,updated);}this.registry=validateRegistry({...this.registry,accounts:this.registry.accounts.map(a=>a.id===account.id?{...a,name:nextName}:a)});}
        else{const controller=this.options.controller;if(controller?.state.execution&&accountScope(controller.state.execution.account)===accountScope(account)){await controller.selectExecution(null);await controller.lock();}if(record){this.options.controller?.disconnectLocalRead();await this.options.controller!.installedAccounts.removeAccount(record.id,record.revision);this.importedAccounts.delete(record.id);}const accounts=this.registry.accounts.filter(a=>a.id!==account.id),groups=this.registry.groups.map(g=>({...g,accountIds:g.accountIds.filter(id=>id!==account.id)})).filter(g=>g.accountIds.length);const selectedId=accounts.some(a=>a.id===this.registry.selectedId)||groups.some(g=>g.id===this.registry.selectedId)?this.registry.selectedId:null;this.registry=validateRegistry({...this.registry,accounts,groups,selectedId});}
        if(this.dead)return;this.persist();this.render();close();this.status.textContent=mode==='rename'?'Account renamed; native identity is unchanged.':'Local connection removed. Venue keys, orders and positions are unchanged.';
      }catch(e){if(!this.dead)message.textContent=e instanceof Error?e.message:'Account action did not complete. Refresh its saved state.';}finally{accept.disabled=false;}})();});dialog.append(message,accept);
    }
    dialog.append(rowButton('Close',close));dialog.oncancel=close;this.element.append(dialog);dialog.showModal();
  }
  private renderAllocations() {
    this.allocations.replaceChildren(); const accounts = groupAccounts(this.registry);
    const quotes = accounts.map(a => this.data.get(a.id)?.quote).filter(q => q !== undefined);
    this.quoteReadout.textContent = quotes.length ? quotes.map(q => `${q.venue} ${q.base} · bid ${q.bid} / ask ${q.ask} · ${q.triggerSource} ${q.mark}`).join(' | ') : 'Execution quote unavailable';
    for (const a of accounts) {
      const p = this.preview.find(p => p.accountId === a.id), line = el('div', '', 'tf-allocation'); line.dataset.accountId = a.id;
      line.append(el('strong', a.name));
      if (!p || p.status === 'blocked') line.append(el('span', `Blocked · ${p?.reasons.join('; ') ?? this.errors.get(a.id) ?? 'Refresh this account and quote'}`));
      else { line.append(el('span', `${p.size} ${p.base} · requested risk ${p.requestedRisk} / executable ${p.executableRisk} USDC`), el('small', `Margin ${p.margin} · fees estimate ${p.estimatedFees} · planned stop ${p.stopCoveragePercent}%`)); for (const reason of p.reasons) line.append(el('small', reason)); }
      this.allocations.append(line);
    }
    this.rehearse.disabled = this.busy || !accounts.length || accounts.some(a => a.mode !== 'simulated') || !this.preview.some(a => a.status === 'ready');
    this.submit.disabled = Boolean(this.options.fixtureMode) || this.busy || !this.serviceConnected || accounts.length !== 1 || accounts[0]?.environment !== 'testnet' || accounts[0]?.mode !== 'read-only' || this.preview[0]?.status !== 'ready';
  }
  private startSimulation() { this.run(() => { this.calculate(); if (!this.plan) return; this.simulation = new GroupSimulator(this.plan, this.preview, groupAccounts(this.registry)); this.saveSimulation(); this.renderOutcomes(); }); }
  private saveSimulation() { if (this.simulation) try { localStorage.setItem(SIM_KEY, JSON.stringify({ plan: this.plan, state: this.simulation.state })); } catch { this.status.textContent = 'Rehearsal state could not be saved'; } }
  private scenario(kind: string) {
    this.run(() => {
      const sim = this.simulation; if (!sim) throw Error('Rehearse a valid simulated plan first');
      if (kind === 'emergency') {
        sim.emergencyStop(); this.saveSimulation();
        for (const c of sim.state.children.filter(c => c.phase !== 'rejected')) {
          sim.apply({ id: `exit:${c.id}:${c.lastSequence + 1}`, childId: c.id, sequence: c.lastSequence + 1, kind: 'exit', quantity: c.remaining });
          sim.apply({ id: `flat:${c.id}:${c.lastSequence + 2}`, childId: c.id, sequence: c.lastSequence + 2, kind: 'reconcile-flat' });
        }
      } else if (kind === 'fill') {
        for (const c of sim.state.children.filter(c => !c.detached && c.phase !== 'rejected')) {
          const filled = Decimal.max(c.filled, new Decimal(c.quantity).div(2)).toFixed();
          sim.apply({ id: `fill:${c.id}:${c.lastSequence + 1}`, childId: c.id, sequence: c.lastSequence + 1, kind: 'fill', quantity: filled });
          const current = sim.state.children.find(x => x.id === c.id)!;
          sim.apply({ id: `protect:${c.id}:${c.lastSequence + 2}`, childId: c.id, sequence: c.lastSequence + 2, kind: 'protection', quantity: new Decimal(current.remaining).mul(c.stopCoveragePercent).div(100).toFixed() });
        }
      } else {
        const c = sim.state.children.find(c => !c.detached && c.phase !== 'rejected'); if (!c) throw Error('No eligible simulated child');
        sim.apply({ id: `${kind}:${c.id}:${c.lastSequence + 1}`, childId: c.id, sequence: c.lastSequence + 1, kind: kind as SimEvent['kind'] });
      }
      this.saveSimulation(); this.renderOutcomes();
    });
  }
  private renderOutcomes() {
    this.outcomes.replaceChildren();
    if (!this.simulation) { this.outcomes.append(el('p', 'No simulated plan submitted.', 'tf-note')); return; }
    const summary = this.simulation.summary();
    this.outcomes.append(el('p', `SIMULATED · ${summary.protected} protected · ${summary.rejected} rejected · ${summary.unknown} unknown · ${summary.confirmedFlat} confirmed flat${this.simulation.state.emergencyStopped ? ' · emergency stop persisted' : ''}`));
    for (const c of this.simulation.state.children) { const line = el('div', '', 'tf-allocation'); line.append(el('strong', `${this.registry.accounts.find(a => a.id === c.accountId)?.name ?? c.accountId} · ${c.phase}`), el('span', `${c.remaining} open / ${c.stopAcknowledged} stop acknowledged`), el('small', c.reason)); this.outcomes.append(line); }
  }
  private async serviceRequest(path: string, body?: unknown) {
    if (this.options.fixtureMode) throw Error('Testnet service disabled in diagnostic fixture mode');
    const response = await fetch(`http://127.0.0.1:8789${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${this.serviceToken.value}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(45_000)]) });
    const data = await response.json(); if (!response.ok) throw Error(data.error ?? 'Testnet service rejected the command'); return data;
  }
  private async connectService() {
    try {
      const result = await this.serviceRequest('/v1/accounts'); if (this.dead) return;
      if (result.environment !== 'testnet') throw Error('Unexpected service environment');
      const accounts: ExecutionAccount[] = result.accounts.map((a: any) => a.account);
      this.registry = validateRegistry({ ...this.registry, accounts: [...this.registry.accounts.filter(a => !accounts.some(b => b.id === a.id || accountScope(a) === accountScope(b))), ...accounts], selectedId: accounts[0]?.id ?? this.registry.selectedId });
      this.serviceSnapshots.clear(); for (const a of result.accounts) this.serviceSnapshots.set(a.account.id, a.snapshot);
      this.serviceIntents = result.intents; this.serviceConnected = true; this.persist(); this.invalidate(); this.render(); await this.refresh();
      this.status.textContent = 'Authorized local testnet service connected. Review the exact account before signing.';
    } catch (e) { this.serviceConnected = false; this.status.textContent = e instanceof Error ? e.message : 'Testnet service unavailable'; this.renderAllocations(); }
  }
  private reviewTestnet() {
    if (this.submit.disabled || !this.plan) return;
    const account = groupAccounts(this.registry)[0], plan = structuredClone(this.plan), allocation = this.preview[0];
    const spec = this.data.get(account.id)?.spec;
    if (!spec || spec.base !== plan.base || spec.venue !== account.identity.venue || spec.environment !== account.environment) { this.status.textContent = 'Refresh the execution instrument before review.'; return; }
    const nativeMarketId = spec.marketId;
    const heading = el('h3', `TESTNET · ${account.name} · ${account.identity.venue}`), identity = el('p', executionIdentityDescription(account));
    heading.id = `tf-confirm-${crypto.randomUUID()}`; identity.id = `${heading.id}-identity`;
    const description = el('p', `${plan.side.toUpperCase()} ${allocation.size} ${plan.base} perpetual (market ${nativeMarketId}) limit @ ${allocation.entry}. This sends a native entry only; no automatic protection manager is armed.`); description.id = `${heading.id}-description`;
    this.confirm.setAttribute('aria-labelledby', heading.id); this.confirm.setAttribute('aria-describedby', `${identity.id} ${description.id}`);
    this.confirm.replaceChildren(heading, identity, description);
    const guard = input('Type TESTNET to confirm'), accept = button('Send testnet limit', () => { if (guard.value !== 'TESTNET') return; this.confirm.close(); void this.sendTestnet(account, plan, nativeMarketId); }, this.abort.signal);
    this.confirm.append(field('Type TESTNET', guard), button('Cancel', () => this.confirm.close(), this.abort.signal), accept); this.confirm.showModal(); guard.focus();
  }
  private async sendTestnet(account: ExecutionAccount, plan: TradePlan, nativeMarketId: number) {
    this.busy = true; this.renderAllocations();
    try {
      const result = await this.serviceRequest('/v1/commands', { operation: 'place', accountId: account.id, idempotencyKey: `entry-${crypto.randomUUID()}`, confirmation: 'TESTNET', scope:accountScope(account),credentialScope:credentialScope(account),plan, nativeMarketId, productKind: 'perp' });
      this.serviceIntents.push(result); this.status.textContent = `${account.name} · ${result.status}: ${result.message}`;
    } catch { this.status.textContent = 'Testnet command outcome uncertain. Inspect service ledger and authoritative venue orders; do not retry.'; }
    this.busy = false; this.preview = []; this.renderAllocations();
  }
  dispose() { this.dead = true; this.generation++; this.abort.abort(); this.client.dispose(); this.onboarding?.dispose(); this.accountInfo?.close();this.accountInfo?.remove(); this.serviceToken.value = ''; this.serviceSnapshots.clear(); this.confirm.close(); this.confirm.remove(); }
}
