import {positionProtection,type PositionProtection} from './position-protection';
import {executionIdentityDescription} from './foundation/confirmation';
import {TicketDraftControls} from './draft-controls';
import Decimal from 'decimal.js';
import type { IContentRenderer, IDockviewPanelProps } from 'dockview-core';
import { closePositionSize, isFreshPrice, marketIocLimit, orderFilledSize, orderIntent, positiveDecimal, validateLeverage, validateOrderNotional, validatePrice, validateSize, type OrderAttempt, type TradingOrder, type TradingPosition, type TradingNetwork } from './model';
import { DEFAULT_INACTIVITY_MINUTES, MAX_INACTIVITY_MINUTES, MIN_INACTIVITY_MINUTES, type TradingController, type TradingControllerState } from './controller';

function renderProtection(element:HTMLDetailsElement,result:PositionProtection){
  element.className='hl-position-protection';element.dataset.state=result.state;
  if(!element.firstChild){element.append(document.createElement('summary'),document.createElement('p'));}
  const summary=element.firstElementChild!,detail=element.lastElementChild!;
  if(summary.textContent!==result.label)summary.textContent=result.label;
  if(detail.textContent!==result.detail)detail.textContent=result.detail;
}

function button(label: string, title = label, className = '') {
  const value = document.createElement('button'); value.type = 'button'; value.textContent = label; value.title = title;
  if (className) value.className = className;
  return value;
}

function field(label: string, control: HTMLElement, className = '') {
  const node = document.createElement('label'); node.className = `hl-field${className ? ` ${className}` : ''}`;
  const caption = document.createElement('span'); caption.textContent = label; node.append(caption, control); return node;
}

function input(label: string, type: 'text' | 'password' = 'text') {
  const node = document.createElement('input'); node.type = type; node.autocomplete = 'off'; node.spellcheck = false;
  node.setAttribute('aria-label', label); return node;
}

export function format(value: string | null, digits = 2) {
  if (value === null) return '—';
  try{const parsed=new Decimal(value);return parsed.isFinite()?parsed.toNumber().toLocaleString('en-US',{maximumFractionDigits:digits}):'—';}catch{return '—';}
}

function option(select: HTMLSelectElement, label: string, value: string) { select.add(new Option(label, value)); }

interface OrderRow {
  root: HTMLElement;
  title: HTMLDivElement;
  detail: HTMLDivElement;
  operation: HTMLDivElement;
  price: HTMLInputElement;
  size: HTMLInputElement;
  modify: HTMLButtonElement;
  cancel: HTMLButtonElement;
}
interface ActionIdentity { network: TradingNetwork; principal: string }
let orderPanelSequence = 0;

export type TradingPanelView = 'trade' | 'account' | 'positions' | 'open-orders' | 'order-history' | 'trade-history';

interface TradingPanelOptions {
  view?: TradingPanelView;
  openWidget?: (view: Exclude<TradingPanelView, 'trade'>) => void;
  openTrade?: () => void;
  openSettings?: () => void;
  openAccounts?: () => void;
}

/** Compact native DOM Hyperliquid BTC perpetual panel. */
export class TradingPanel implements IContentRenderer {
  readonly element = document.createElement('section');
  private readonly abort = new AbortController();
  private legacyTitle='';
  private renderedExecutionGeneration=-1;
  private localReconcile?:HTMLButtonElement;
  private draftControls?:TicketDraftControls;
  private releaseDraft?:()=>void;
  private releaseTicket?:()=>void;
  private readonly status = document.createElement('div');
  private readonly accountValues = document.createElement('tbody');
  private readonly positions = document.createElement('tbody');
  private readonly orders = document.createElement('tbody');
  private readonly fills = document.createElement('tbody');
  private readonly attempts = document.createElement('tbody');
  private readonly agentStatus = document.createElement('p');
  private readonly vaultAddress = document.createElement('span');
  private readonly ownerStatus = document.createElement('span');
  private readonly persistentVaultActions = document.createElement('div');
  private readonly sessionVaultActions = document.createElement('div');
  private principal!: HTMLInputElement;
  private inactivityMinutes!: HTMLInputElement;
  private network!: HTMLSelectElement;
  private passphrase!: HTMLInputElement;
  private privateKey!: HTMLInputElement;
  private orderKind: 'limit' | 'market' | 'takeProfit' | 'stopLoss' = 'limit';
  private orderSide: 'buy' | 'sell' = 'buy';
  private nonTriggerReduceOnly = false;
  private triggerMode = false;
  private proKind!: HTMLSelectElement;
  private orderTabs!: HTMLDivElement;
  private orderTabButtons: HTMLButtonElement[] = [];
  private orderPanel?: HTMLFormElement;
  private sideButtons!: HTMLButtonElement[];
  private priceField!: HTMLElement;
  private marketReference!: HTMLElement;
  private marketPrice!: HTMLElement;
  private triggerField!: HTMLElement;
  private slippageField!: HTMLElement;
  private tifField!: HTMLElement;
  private marketTif!: HTMLElement;
  private orderValue!: HTMLElement;
  private orderMark!: HTMLElement;
  private withdrawableValue!: HTMLElement;
  private positionValue!: HTMLElement;
  private leverageReadout!: HTMLButtonElement;
  private marginReadout!: HTMLButtonElement;
  private leverageDialog?: HTMLDialogElement;
  private connectButton?: HTMLButtonElement;
  private networkReadout!: HTMLButtonElement;
  private orderMetrics!: HTMLElement;
  private proNote!: HTMLElement;
  private proFields!: HTMLElement;
  private readonly size = input('BTC order size');
  private readonly price = input('BTC order limit price');
  private readonly triggerPrice = input('BTC trigger price');
  private readonly slippage = input('Market slippage basis points');
  private readonly tif = document.createElement('select');
  private readonly reduceOnly = document.createElement('input');
  private leverage!: HTMLInputElement;
  private leverageMode!: HTMLSelectElement;
  private readonly protectionNotice=document.createElement('details');
  private readonly message = document.createElement('p');
  private readonly confirmDialog = document.createElement('dialog');
  private readonly confirmTitle = document.createElement('h2');
  private readonly confirmText = document.createElement('p');
  private confirmationWord='';
  private readonly confirmGuard = input('Type MAINNET to confirm a mainnet action');
  private readonly confirmLabel = document.createElement('label');
  private readonly confirmAccept = button('Confirm action');
  private readonly orderRows = new Map<number, OrderRow>();
  private state!: TradingControllerState;
  private params!: IDockviewPanelProps;
  private release?: () => void;
  private dead = false;
  private ordersKey = '\u0000';
  private initialGuidanceChecked = false;
  private readonly view: TradingPanelView;
  private settingsDialog?: HTMLDialogElement;
  private settingsTrigger?: HTMLButtonElement;
  private settingsReturnFocus?: HTMLElement;
  private readonly openWidget: NonNullable<TradingPanelOptions['openWidget']>;
  private readonly openTrade: NonNullable<TradingPanelOptions['openTrade']>;
  private readonly openSettingsCallback: NonNullable<TradingPanelOptions['openSettings']>;

  constructor(private readonly controller: TradingController, options: TradingPanelOptions = {}) {
    this.view = options.view ?? 'trade';
    this.openWidget = options.openWidget ?? (() => {});
    this.openTrade = options.openTrade ?? (() => {});
    this.openSettingsCallback = options.openSettings ?? (() => {});
    this.element.className = 'hyperliquid-trading';
    this.element.dataset.view = this.view;
    const header = document.createElement('header'); header.className = 'hl-toolbar';
    const titles: Record<TradingPanelView, string> = {
      trade: 'Hyperliquid · BTC Perpetual', account: 'Balances · Hyperliquid', positions: 'Positions · HL BTC', 'open-orders': 'Open Orders · HL BTC',
      'order-history': 'Order History · local', 'trade-history': 'Trade History · recent fills',
    };
    const title = document.createElement('strong'); title.textContent = titles[this.view];this.legacyTitle=titles[this.view];
    const refresh = button('↻', 'Refresh public account snapshot', 'hl-icon-button'); refresh.setAttribute('aria-label', 'Refresh account');
    const toolbarActions = document.createElement('div'); toolbarActions.className = 'hl-toolbar-actions';
    if (this.view !== 'trade') {
      const trade = button('Order entry', 'Open the BTC order entry panel', 'hl-toolbar-link');
      trade.addEventListener('click', () => this.openTrade(), { signal: this.abort.signal });
      toolbarActions.append(trade);
    }
    const settings = button('⚙', 'Trading settings', 'hl-icon-button'); settings.setAttribute('aria-label', 'Trading settings');
    settings.textContent = '';
    const settingsIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    settingsIcon.setAttribute('viewBox', '0 0 16 16'); settingsIcon.setAttribute('aria-hidden', 'true');
    const settingsPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    settingsPath.setAttribute('d', 'M6.4 1.5h3.2l.4 1.6 1.4.8 1.6-.5 1.6 2.8-1.2 1.1v1.6l1.2 1.1-1.6 2.8-1.6-.5-1.4.8-.4 1.6H6.4L6 13.1l-1.4-.8-1.6.5-1.6-2.8 1.2-1.1V7.3L1.4 6.2 3 3.4l1.6.5L6 3.1z M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z');
    settingsPath.setAttribute('fill', 'none'); settingsPath.setAttribute('stroke', 'currentColor'); settingsPath.setAttribute('stroke-width', '1.15'); settingsPath.setAttribute('stroke-linejoin', 'round');
    settingsIcon.append(settingsPath); settings.append(settingsIcon);
    if (this.view === 'trade') this.settingsTrigger = settings;
    settings.addEventListener('click', () => this.state?.execution ? options.openAccounts?.() : this.view === 'trade' ? this.openSettings() : this.openSettingsCallback(), { signal: this.abort.signal });
    toolbarActions.append(refresh, settings); header.append(title, toolbarActions);

    this.status.className = 'hl-status'; this.status.setAttribute('role', 'status'); this.status.setAttribute('aria-live', 'polite');
    this.accountValues.className = 'hl-account-values';
    const account = this.section('ACCOUNT', this.table(['Balance','USD'], this.accountValues));
    this.positions.className = 'hl-position-list';
    const positions = this.section('BTC POSITION', this.table(['Market','Side / size','Entry','Liq. price','Leverage','Unrealized PnL','Close'],this.positions));
    let identity: HTMLElement | undefined, agent: HTMLElement | undefined, vaultButtons: HTMLElement | undefined;
    let orderForm: HTMLFormElement | undefined, order: HTMLElement | undefined;
    let leverageForm: HTMLElement | undefined;
    let settingsDialog: HTMLDialogElement | undefined;

    if (this.view === 'trade') {
      this.network = document.createElement('select'); option(this.network, 'Testnet', 'testnet'); option(this.network, 'Mainnet', 'mainnet');
      this.principal = input('Hyperliquid principal address'); this.principal.maxLength = 42; this.principal.placeholder = 'Wallet or sub-account address · 0x…'; this.principal.autocapitalize = 'off';
      const applyIdentity = button('Connect'); applyIdentity.dataset.action = 'configure';
      const disconnect = button('Disconnect'); disconnect.dataset.action = 'disconnect';
      identity = document.createElement('div'); identity.className = 'hl-identity';
      identity.append(field('Network', this.network), field('Principal account', this.principal), applyIdentity, disconnect);

      this.passphrase = input('Agent vault passphrase', 'password'); this.privateKey = input('Agent private key to import', 'password');
      this.inactivityMinutes = input('Agent inactivity timeout in minutes');
      const vaultHead = document.createElement('div'); vaultHead.className = 'hl-agent-heading';
      const vaultTitle = document.createElement('strong'); vaultTitle.textContent = 'LOCAL AGENT VAULT';
      this.vaultAddress.className = 'hl-agent-address'; this.ownerStatus.className = 'hl-owner-state'; vaultHead.append(vaultTitle, this.ownerStatus);
      const vaultInfo = document.createElement('div'); vaultInfo.className = 'hl-vault-info'; vaultInfo.append(this.vaultAddress);
      const vaultFields = document.createElement('div'); vaultFields.className = 'hl-vault-fields';
      this.passphrase.placeholder = 'Vault passphrase · 12+ characters'; this.passphrase.maxLength = 1024;
      this.privateKey.placeholder = 'Import key · 0x…'; this.privateKey.maxLength = 66;
      this.inactivityMinutes.type = 'number'; this.inactivityMinutes.min = String(MIN_INACTIVITY_MINUTES); this.inactivityMinutes.max = String(MAX_INACTIVITY_MINUTES); this.inactivityMinutes.step = '1'; this.inactivityMinutes.inputMode = 'numeric';
      vaultButtons = document.createElement('div'); vaultButtons.className = 'hl-vault-buttons';
      const generate = button('Generate agent'); generate.dataset.action = 'generate';
      const importAgent = button('Import agent'); importAgent.dataset.action = 'import';
      const unlock = button('Unlock'); unlock.dataset.action = 'unlock';
      const lock = button('Lock'); lock.dataset.action = 'lock';
      const remove = button('Remove encrypted key'); remove.dataset.action = 'remove';
      const forget = button('Forget this device'); forget.dataset.action = 'forget';
      this.persistentVaultActions.className = 'hl-vault-actions'; this.persistentVaultActions.append(generate, importAgent, unlock, lock, remove);
      const sessionGenerate = button('Generate session-only agent'); sessionGenerate.dataset.action = 'session-generate';
      const sessionImport = button('Import session-only agent'); sessionImport.dataset.action = 'session-import';
      const sessionLock = button('Lock session-only agent'); sessionLock.dataset.action = 'lock';
      this.sessionVaultActions.className = 'hl-vault-actions'; this.sessionVaultActions.hidden = true; this.sessionVaultActions.append(sessionGenerate, sessionImport, sessionLock);
      const keyOptions=document.createElement('details');keyOptions.className='hl-key-options';const keySummary=document.createElement('summary');keySummary.textContent='Import key & security settings';keyOptions.append(keySummary,field('Agent private key',this.privateKey),field('Lock after inactivity · minutes',this.inactivityMinutes));
      vaultFields.append(field('Passphrase', this.passphrase),keyOptions);
      const advancedActions=document.createElement('div');advancedActions.className='hl-vault-actions hl-persistent-more';advancedActions.append(generate,importAgent,remove);keyOptions.append(advancedActions,forget);vaultButtons.append(this.persistentVaultActions,this.sessionVaultActions);
      this.agentStatus.className = 'hl-agent-status'; this.agentStatus.setAttribute('role', 'status'); this.agentStatus.setAttribute('aria-live', 'polite');
      agent = document.createElement('div'); agent.className = 'hl-agent'; agent.append(vaultHead, vaultInfo, vaultFields, vaultButtons, this.agentStatus);

      const connectionSettings = this.section('CONNECTIONS', identity);
      const agentSettings=document.createElement('details');agentSettings.className='hl-agent-setup';const agentSummary=document.createElement('summary');agentSummary.textContent='Trading agent · unlock or manage';agentSettings.append(agentSummary,agent);agentSettings.open=true;
      const settingsHeader = document.createElement('header'); settingsHeader.className = 'hl-settings-heading';
      const settingsTitle = document.createElement('h2'); settingsTitle.textContent = 'Connect Hyperliquid account';
      const settingsClose = button('Close', 'Close trading settings'); settingsClose.dataset.settingsClose = 'true';
      settingsHeader.append(settingsTitle, settingsClose);
      const settingsBody = document.createElement('div'); settingsBody.className = 'hl-settings-body'; settingsBody.append(connectionSettings, agentSettings);
      settingsDialog = document.createElement('dialog'); settingsDialog.className = 'hl-settings'; settingsDialog.setAttribute('aria-label', 'Hyperliquid trading settings');
      settingsDialog.append(settingsHeader, settingsBody); this.settingsDialog = settingsDialog;
    }

    let orderNav: HTMLElement | undefined;
    if (this.view === 'trade') {
      this.orderTabs = document.createElement('div'); this.orderTabs.className = 'hl-order-tabs'; this.orderTabs.setAttribute('role', 'tablist'); this.orderTabs.setAttribute('aria-label', 'Order type');
      const orderPanelId = `hl-order-panel-${++orderPanelSequence}`;
      for (const [kind, label] of [['market', 'Market'], ['limit', 'Limit'], ['takeProfit', 'TP / SL']] as const) {
        const tab = button(label, `${label} order`); tab.dataset.orderKind = kind; tab.setAttribute('role', 'tab');
        tab.id = `${orderPanelId}-tab-${kind}`; tab.setAttribute('aria-controls', orderPanelId); tab.tabIndex = -1;
        tab.addEventListener('click', () => this.setOrderKind(kind === 'takeProfit' ? this.orderKind === 'takeProfit' || this.orderKind === 'stopLoss' ? this.orderKind : this.proKind.value as 'takeProfit' | 'stopLoss' : kind), { signal: this.abort.signal });
        this.orderTabs.append(tab); this.orderTabButtons.push(tab);
      }
      this.orderTabs.addEventListener('keydown', event => {
        const activeTab = (event.target as HTMLElement).closest<HTMLButtonElement>('[role="tab"]');
        const current = this.orderTabButtons.indexOf(activeTab!);
        if (current < 0) return;
        let next = current;
        if (event.key === 'ArrowRight') next = (current + 1) % this.orderTabButtons.length;
        else if (event.key === 'ArrowLeft') next = (current + this.orderTabButtons.length - 1) % this.orderTabButtons.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = this.orderTabButtons.length - 1;
        else return;
        event.preventDefault();
        const tab = this.orderTabButtons[next]!;
        const kind = tab.dataset.orderKind;
        this.setOrderKind(kind === 'takeProfit' ? this.proKind.value as 'takeProfit' | 'stopLoss' : kind as 'market' | 'limit');
        tab.focus();
      }, { signal: this.abort.signal });
      this.proKind = document.createElement('select'); this.proKind.setAttribute('aria-label', 'Pro order type');
      option(this.proKind, 'Take profit trigger', 'takeProfit'); option(this.proKind, 'Stop loss trigger', 'stopLoss');
      const proKindField = field('Advanced trigger', this.proKind, 'hl-pro-kind');
      this.proKind.addEventListener('change', () => this.setOrderKind(this.proKind.value as 'takeProfit' | 'stopLoss'), { signal: this.abort.signal });
      option(this.tif, 'GTC', 'Gtc'); option(this.tif, 'IOC', 'Ioc');
      this.size.inputMode = 'decimal'; this.size.placeholder = 'BTC size';
      this.price.inputMode = 'decimal'; this.price.placeholder = 'Limit price';
      this.triggerPrice.inputMode = 'decimal'; this.triggerPrice.placeholder = 'Trigger price';
      this.slippage.inputMode = 'numeric'; this.slippage.value = '50'; this.slippage.maxLength = 3;
      this.reduceOnly.type = 'checkbox'; this.reduceOnly.checked = false;
      const reduceLabel = field('Reduce only', this.reduceOnly, 'hl-checkbox');
      orderForm = document.createElement('form'); orderForm.className = 'hl-order-form';
      const contextControls = document.createElement('div'); contextControls.className = 'hl-order-context-controls';
      const marginLink = button('Cross / Isolated', 'Change BTC margin mode', 'hl-context-control');this.marginReadout=marginLink;
      marginLink.addEventListener('click', () => this.openLeverage('margin'), { signal: this.abort.signal });
      this.leverageReadout = button('Leverage · —', 'Change BTC leverage', 'hl-context-control');
      this.leverageReadout.addEventListener('click', () => this.openLeverage(), { signal: this.abort.signal });
      const networkLink = button('Network · TESTNET', 'Open Hyperliquid connection settings', 'hl-context-control');
      this.networkReadout = networkLink;
      networkLink.addEventListener('click', () => this.openSettings(), { signal: this.abort.signal });
      contextControls.append(marginLink, this.leverageReadout, networkLink);

      const sideGroup = document.createElement('div'); sideGroup.className = 'hl-side-group'; sideGroup.setAttribute('role', 'radiogroup'); sideGroup.setAttribute('aria-label', 'Order side');
      this.sideButtons = [];
      for (const [side, label] of [['buy', 'Buy / Long'], ['sell', 'Sell / Short']] as const) {
        const sideButton = button(label); sideButton.dataset.side = side; sideButton.setAttribute('role', 'radio');
        sideButton.addEventListener('click', () => this.setOrderSide(side), { signal: this.abort.signal });
        sideGroup.append(sideButton); this.sideButtons.push(sideButton);
      }
      sideGroup.addEventListener('keydown', event => {
        const activeRadio = (event.target as HTMLElement).closest<HTMLButtonElement>('[role="radio"]');
        const current = this.sideButtons.indexOf(activeRadio!);
        if (current < 0) return;
        let next = current;
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % this.sideButtons.length;
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current + this.sideButtons.length - 1) % this.sideButtons.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = this.sideButtons.length - 1;
        else return;
        event.preventDefault();
        this.setOrderSide(this.sideButtons[next]!.dataset.side as 'buy' | 'sell');
        this.sideButtons[next]!.focus();
      }, { signal: this.abort.signal });

      this.withdrawableValue = document.createElement('strong'); this.positionValue = document.createElement('strong');
      const accountContext = document.createElement('div'); accountContext.className = 'hl-order-account-context';
      accountContext.append(this.metric('Withdrawable · USD', null), this.metric('Current position', null));
      accountContext.querySelectorAll('.hl-metric strong')[0]?.replaceWith(this.withdrawableValue);
      accountContext.querySelectorAll('.hl-metric strong')[1]?.replaceWith(this.positionValue);

      const priceCaption = document.createElement('div'); priceCaption.className = 'hl-order-field-caption';
      const priceName = document.createElement('span'); priceName.textContent = 'Price · USD';
      const midpoint = button('Mid', 'Use a fresh BTC midpoint as the limit price', 'hl-mid-button');
      midpoint.addEventListener('click', () => this.useMidPrice(), { signal: this.abort.signal });
      priceCaption.append(priceName, midpoint);
      const priceInput = document.createElement('div'); priceInput.className = 'hl-order-price-input'; priceInput.append(this.price);
      this.priceField = document.createElement('div'); this.priceField.className = 'hl-field hl-price-field'; this.priceField.append(priceCaption, priceInput);
      this.marketPrice = document.createElement('strong');
      this.marketReference = document.createElement('div'); this.marketReference.className = 'hl-market-reference';
      const marketCaption = document.createElement('span'); marketCaption.textContent = 'BTC mid · USD'; this.marketReference.append(marketCaption, this.marketPrice);
      const sizeField = field('Size · BTC', this.size, 'hl-size-field');
      this.triggerField = field('Trigger price · USD', this.triggerPrice, 'hl-trigger-field');
      this.slippageField = field('Slippage · bps', this.slippage, 'hl-slippage-field');
      this.tifField = field('Time in force', this.tif, 'hl-tif-field');
      this.marketTif = document.createElement('div'); this.marketTif.className = 'hl-market-tif'; this.marketTif.textContent = 'Time in force · IOC';
      const orderControls = document.createElement('div'); orderControls.className = 'hl-order-controls'; orderControls.append(reduceLabel, this.tifField, this.marketTif);
      this.proFields = document.createElement('div'); this.proFields.className = 'hl-pro-fields'; this.proFields.append(proKindField, this.triggerField);
      this.connectButton=button('Connect account', 'Connect an account or unlock its trading agent', 'hl-connect-account');this.connectButton.addEventListener('click',()=>this.openSettings(),{signal:this.abort.signal});
      const submit = document.createElement('button'); submit.type = 'submit'; submit.className = 'hl-submit'; submit.textContent = 'Review order';
      this.proNote = document.createElement('small'); this.proNote.className = 'hl-bracket-note hl-pro-note'; this.proNote.textContent = 'Standalone reduce-only trigger order. It is not linked or atomic with an entry order.';
      this.orderValue = document.createElement('strong'); this.orderMark = document.createElement('strong');
      this.orderMetrics = document.createElement('div'); this.orderMetrics.className = 'hl-order-metrics';
      this.orderMetrics.append(this.metric('Estimated notional · USD', null), this.metric('BTC mark · USD', null));
      this.orderMetrics.querySelectorAll('.hl-metric strong')[0]?.replaceWith(this.orderValue);
      this.orderMetrics.querySelectorAll('.hl-metric strong')[1]?.replaceWith(this.orderMark);
      order = this.section('ORDER ENTRY', orderForm);
      this.localReconcile=button('Reconcile attempt');this.localReconcile.hidden=true;this.localReconcile.addEventListener('click',()=>{void this.controller.reconcileExecutionAttempt().then(result=>this.setMessage(result.message),error=>this.setMessage(error instanceof Error?error.message:'Reconciliation failed'));},{signal:this.abort.signal});
      this.draftControls=new TicketDraftControls(this.controller);
      orderForm.append(this.draftControls.element,contextControls, this.orderTabs, sideGroup, accountContext, this.priceField, this.marketReference, sizeField, this.slippageField, this.proFields, orderControls, this.proNote, this.draftControls.protections,this.connectButton, submit, this.localReconcile, this.orderMetrics);
      orderForm.id = orderPanelId; orderForm.setAttribute('role', 'tabpanel'); this.orderPanel = orderForm;

      orderNav = document.createElement('nav');orderNav.hidden=true; orderNav.className = 'hl-widget-links'; orderNav.setAttribute('aria-label', 'Trading activity');
      const widgetLabels: Array<[Exclude<TradingPanelView, 'trade'>, string]> = [
        ['positions', 'Positions'], ['open-orders', 'Open orders'], ['order-history', 'Order history'], ['trade-history', 'Trade history'],
      ];
      for (const [view, label] of widgetLabels) {
        const link = button(label, `Open ${label.toLowerCase()} widget`, 'hl-widget-link');
        link.dataset.widget = view; link.addEventListener('click', () => this.openWidget(view), { signal: this.abort.signal }); orderNav.append(link);
      }
    }

    if (this.view === 'trade' || this.view === 'positions') {
      this.leverage = input('BTC leverage'); this.leverage.inputMode = 'numeric'; this.leverage.value = '5'; this.leverage.maxLength = 3;
      this.leverageMode = document.createElement('select'); option(this.leverageMode, 'Choose margin mode', ''); option(this.leverageMode, 'Cross', 'cross'); option(this.leverageMode, 'Isolated', 'isolated');
      const setLeverage = button('Set leverage'); setLeverage.dataset.action = 'leverage';
      leverageForm = document.createElement('div'); leverageForm.className = 'hl-leverage-form';
      leverageForm.append(field('Leverage', this.leverage), field('Margin mode', this.leverageMode), setLeverage);
      this.slippage.inputMode = 'numeric'; this.slippage.value = '50'; this.slippage.maxLength = 3;
      if(this.view==='positions'){this.slippage.setAttribute('aria-label','Close slippage · bps');leverageForm.append(field('Close slippage · bps', this.slippage));}
      if(this.view==='trade'){
        const dialog=document.createElement('dialog');dialog.className='hl-settings hl-leverage-dialog';dialog.setAttribute('aria-label','BTC margin and leverage');
        const heading=document.createElement('h2');heading.textContent='BTC margin & leverage';
        const close=button('Close');close.addEventListener('click',()=>dialog.close(),{signal:this.abort.signal});
        const note=document.createElement('p');note.className='hl-leverage-note';note.setAttribute('role','status');dialog.append(heading,leverageForm,note,close);this.leverageDialog=dialog;
        dialog.addEventListener('close',()=>this.leverageReadout.focus(),{signal:this.abort.signal});
      }
    }

    const orderList = document.createElement('div'); orderList.className = 'hl-data-section';
    this.orders.className = 'hl-order-list';
    orderList.append(this.section('OPEN ORDERS', this.table(['Order / remaining size','Status','Pending action','Amend / cancel'],this.orders)));
    this.attempts.className = 'hl-attempt-list';
    this.fills.className = 'hl-fill-list';

    this.message.className = 'hl-message'; this.message.setAttribute('role', 'status'); this.message.setAttribute('aria-live', 'polite');
    this.confirmDialog.className = 'hl-confirm'; this.confirmDialog.setAttribute('aria-label', 'Confirm Hyperliquid action');
    this.confirmTitle.textContent = 'Confirm action'; this.confirmText.className = 'hl-confirm-copy';
    this.confirmGuard.type = 'text'; this.confirmGuard.autocomplete = 'off'; this.confirmGuard.maxLength = 8;
    this.confirmGuard.placeholder = 'MAINNET'; this.confirmLabel.className = 'hl-mainnet-guard';
    this.confirmLabel.append(document.createTextNode('Type MAINNET to approve this mainnet action'), this.confirmGuard);
    const confirmCancel = button('Back'); confirmCancel.dataset.confirm = 'cancel';
    this.confirmAccept.dataset.confirm = 'accept';
    const confirmActions = document.createElement('footer'); confirmActions.append(confirmCancel, this.confirmAccept);
    this.confirmDialog.append(this.confirmTitle, this.confirmText, this.confirmLabel, confirmActions);
    this.attempts.className = 'hl-attempt-list';
    const attemptsSection = this.section('LOCAL ORDER ATTEMPTS', this.table(['Local order attempt','Reconcile'],this.attempts));
    const fillsSection = this.section('RECENT FILLS', this.table(['Side','Size / price / fee','Time'],this.fills));
    const body = document.createElement('div'); body.className = 'hl-scroll-body';
    if (this.view === 'trade') body.append(order!,this.protectionNotice,this.message);
    else if (this.view === 'account') body.append(account, this.message);
    else if (this.view === 'positions') body.append(positions, field('Close slippage · bps',this.slippage), this.message);
    else if (this.view === 'open-orders') body.append(orderList, this.message);
    else if (this.view === 'order-history') body.append(attemptsSection, this.message);
    else body.append(fillsSection, this.message);
    this.element.append(header, this.status, body);
    if (settingsDialog) this.element.append(settingsDialog);
    if(this.leverageDialog)this.element.append(this.leverageDialog);
    this.element.append(this.confirmDialog);

    const signal = this.abort.signal;
    refresh.addEventListener('click', () => void this.perform(() => this.controller.refresh(), 'Account refresh requested'), { signal });
    if(this.view==='trade'||this.view==='positions')this.slippage.addEventListener('input',()=>{if(this.state?.execution)this.controller.draft.edit({slippageBps:this.slippage.value});},{signal});
    if (this.view === 'trade') {
      identity!.querySelector<HTMLButtonElement>('[data-action="configure"]')!.addEventListener('click', () => void this.applyIdentity(), { signal });
      identity!.querySelector<HTMLButtonElement>('[data-action="disconnect"]')!.addEventListener('click', () => void this.perform(() => this.controller.disconnect(), 'Disconnected · account, attempt history and encrypted agent remain on this device'), { signal });
      this.inactivityMinutes.addEventListener('change', () => void this.changeInactivityTimeout(), { signal });
      orderForm!.addEventListener('submit', event => { event.preventDefault(); void this.reviewOrder(); }, { signal });
      this.reduceOnly.addEventListener('change', () => { if (!this.triggerMode) this.nonTriggerReduceOnly = this.reduceOnly.checked; }, { signal });
      for (const control of [this.size, this.price]) control.addEventListener('input', () => {if(this.state.execution)this.controller.draft.edit({size:this.size.value,price:this.price.value});this.updateOrderReadouts(this.state);}, { signal });
      agent!.addEventListener('click', event => { const action = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-action]')?.dataset.action; if (action) void this.vaultAction(action); }, { signal });
      settingsDialog!.querySelector<HTMLButtonElement>('[data-settings-close]')!.addEventListener('click', () => settingsDialog!.close('close'), { signal });
      settingsDialog!.addEventListener('click', event => { if (event.target === settingsDialog) settingsDialog!.close('backdrop'); }, { signal });
      settingsDialog!.addEventListener('close', () => {
        this.passphrase.value = ''; this.privateKey.value = '';
        const target = this.settingsReturnFocus ?? this.settingsTrigger;
        this.settingsReturnFocus = undefined;
        queueMicrotask(() => { if (!this.dead && target?.isConnected) target.focus({ preventScroll: true }); });
      }, { signal });
    }
    if (this.view === 'positions' || this.view === 'trade') leverageForm!.querySelector<HTMLButtonElement>('[data-action="leverage"]')!.addEventListener('click', () => void this.reviewLeverage(), { signal });
    this.positions.addEventListener('click',event=>{
      const action=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-local-close]');if(!action)return;
      const position=this.state.execution?.data?.snapshot.positions.find(p=>String(p.nativeMarketId)===action.dataset.market);if(!position)return;
      const value=action.dataset.localClose!;
      const size=action.closest('tr')?.querySelector<HTMLInputElement>('[data-close-size]')?.value??'';
      void this.localPositionAction(position,value==='check'?'check':value==='custom'?{size}:{percent:Number(value) as 25|50|75|100});
    },{signal});
    this.orders.addEventListener('click', event => {
      const local=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-local-order-action]');
      if(local){const order=this.state.execution?.data?.snapshot.orders.find(o=>o.orderId===local.dataset.orderId);if(order){const action=local.dataset.localOrderAction;if(action==='discard-edit'){this.controller.draft.discardOrderEdit();return;}if(action==='modify'||action==='check-edit')void this.localModificationAction(order,local.closest('tr')!,action==='check-edit');else void this.localOrderAction(order,action==='reconcile');}return;}
      const target=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-order-action]');if(target)void this.orderAction(target);
    },{signal});
    this.orders.addEventListener('input', event => {
      this.controller.activity();const control=(event.target as HTMLElement).closest<HTMLInputElement>('[data-edit-field]');if(!control)return;
      const id=control.closest<HTMLTableRowElement>('tr')?.dataset.nativeOrderEdit,order=this.state.execution?.data?.snapshot.orders.find(o=>o.orderId===id);if(!order)return;
      try{this.controller.draft.editOrder(order,{[control.dataset.editField!]:control.value});}catch(error){this.setMessage(error instanceof Error?error.message:'Edit unavailable');}
    }, { signal });
    this.attempts.addEventListener('click', event => { const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-attempt]'); if (target) { const attempt = this.state.attempts.find(item => item.cloid === target.dataset.attempt); if (attempt) void this.perform(() => this.controller.reconcileAttempt(attempt), 'Order status checked'); } }, { signal });
    this.confirmDialog.addEventListener('click', event => { const action = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-confirm]')?.dataset.confirm; if (action === 'cancel') this.confirmDialog.close('cancel'); else if (action === 'accept' && this.confirmAllowed()) this.confirmDialog.close('accept'); }, { signal });
    this.confirmGuard.addEventListener('input', () => this.syncConfirm(), { signal });
    this.element.addEventListener('pointerdown', () => this.controller.activity(), { signal });
    this.element.addEventListener('keydown', () => this.controller.activity(), { signal });
    if(this.view==='trade'){this.setOrderKind('limit');this.setOrderSide('buy');this.releaseTicket=this.controller.retainTicket();}
    else if(this.view==='positions')this.releaseTicket=this.controller.retainExecutionQuotes();
    if(this.view==='trade'||this.view==='positions'||this.view==='open-orders')this.releaseDraft=this.controller.draft.subscribe(()=>{if(this.state?.execution)this.render(this.controller.state);});
  }

  init(params: IDockviewPanelProps) {
    this.params = params;
    const titles: Record<TradingPanelView, string> = {
      trade: 'Trading · HL BTC', account: 'Balances · Hyperliquid', positions: 'Positions · HL BTC', 'open-orders': 'Open Orders · HL BTC',
      'order-history': 'Order History · local', 'trade-history': 'Trade History · recent fills',
    };
    params.api.setTitle(titles[this.view]);
    this.release = this.controller.subscribe(state => this.render(state), this.abort.signal);
  }

  openSettings() {
    if (this.view !== 'trade' || !this.settingsDialog) { this.openSettingsCallback(); return; }
    if (this.settingsDialog.open) return;
    const active = document.activeElement;
    this.settingsReturnFocus = active instanceof HTMLElement && active !== document.body ? active : this.settingsTrigger;
    if (this.settingsDialog.isConnected) this.settingsDialog.showModal();
    else queueMicrotask(() => { if (!this.dead && this.settingsDialog?.isConnected && !this.settingsDialog.open) this.settingsDialog.showModal(); });
  }

  private openLeverage(focus:'margin'|'leverage'='leverage') {
    if(!this.leverageDialog||!this.state)return;
    this.leverageMode.value='';
    this.leverageDialog.showModal();if(focus==='margin')this.leverageMode.focus();else this.leverage.focus();
  }

  private actionIdentity(): ActionIdentity {
    return { network: this.state.config.network, principal: this.state.config.principal };
  }

  private actionIdentityLabel(identity: ActionIdentity) {
    return `${identity.network.toUpperCase()} · account ${identity.principal || 'not connected'} · Hyperliquid BTC perpetual`;
  }

  private requireSameActionIdentity(identity: ActionIdentity) {
    if (this.state.config.network === identity.network && this.state.config.principal === identity.principal) return true;
    this.setMessage('Selected account changed while this review was open. No action was sent; review it again.');
    return false;
  }

  private table(headers:string[],body:HTMLTableSectionElement) {
    const wrapper=document.createElement('div');wrapper.className='hl-table-scroll';
    const table=document.createElement('table');table.className='hl-table';
    const row=table.createTHead().insertRow();for(const name of headers){const th=document.createElement('th');th.scope='col';th.textContent=name;row.append(th);}
    table.append(body);wrapper.append(table);return wrapper;
  }
  private balanceRow(name:string,value:string|null) {
    const row=document.createElement('tr');for(const text of [name,format(value,name.includes('BTC')?5:2)]){const cell=document.createElement('td');cell.textContent=text;row.append(cell);}return row;
  }
  private emptyRow(text:string,columns:number) {const row=document.createElement('tr');const cell=document.createElement('td');cell.colSpan=columns;cell.className='hl-empty';cell.textContent=text;row.append(cell);return row;}

  private section(title: string, body: HTMLElement) {
    const section = document.createElement('section'); section.className = 'hl-section';
    const heading = document.createElement('h2'); heading.textContent = title;
    section.append(heading, body); return section;
  }

  private setOrderKind(kind: 'limit' | 'market' | 'takeProfit' | 'stopLoss') {
    const isTrigger = kind === 'takeProfit' || kind === 'stopLoss';
    if (!this.triggerMode && isTrigger) this.nonTriggerReduceOnly = this.reduceOnly.checked;
    if (this.triggerMode && !isTrigger) this.reduceOnly.checked = this.nonTriggerReduceOnly;
    if(this.state?.execution&&(kind==='market'||kind==='limit'))this.controller.draft.edit({kind,...(kind==='market'?{postOnly:false}:{})});
    this.orderKind = kind; this.triggerMode = isTrigger;
    if (isTrigger) this.proKind.value = kind;
    const activeTab = isTrigger ? 'takeProfit' : kind;
    const activeButton = this.orderTabButtons.find(tab => tab.dataset.orderKind === activeTab);
    for (const tab of this.orderTabButtons) {
      const selected = tab === activeButton;
      tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1;
    }
    if (activeButton) this.orderPanel?.setAttribute('aria-labelledby', activeButton.id);
    this.syncEntryFields();
    if (this.state) this.updateOrderReadouts(this.state);
  }

  private setOrderSide(side: 'buy' | 'sell') {
    if(this.state?.execution)this.controller.draft.edit({side});
    this.orderSide = side;
    for (const control of this.sideButtons) {
      const selected = control.dataset.side === side;
      control.setAttribute('aria-checked', String(selected)); control.tabIndex = selected ? 0 : -1;
    }
  }

  private syncEntryFields() {
    const market = this.orderKind === 'market', trigger = this.orderKind === 'takeProfit' || this.orderKind === 'stopLoss';
    this.price.disabled = market; this.price.required = !market && !this.state?.execution; this.priceField.hidden = market;
    this.marketReference.hidden = !market;
    this.triggerPrice.disabled = !trigger; this.triggerPrice.required = trigger; this.triggerField.hidden = !trigger;
    this.proFields.hidden = !trigger; this.proNote.hidden = !trigger;
    this.slippage.disabled = !market; this.slippage.required = market; this.slippageField.hidden = !market;
    this.tif.disabled = market; this.tifField.hidden = market; this.marketTif.hidden = !market;
    this.reduceOnly.disabled = trigger; this.reduceOnly.checked = trigger || this.nonTriggerReduceOnly;
  }

  private updateOrderReadouts(state: TradingControllerState) {
    if (this.view !== 'trade') return;
    if(state.execution){this.renderExecution(state);return;}
    const snapshot = state.snapshot;
    const caption=this.marketReference.querySelector('span');if(caption)caption.textContent='BTC mid · USD';
    const sizeCaption=this.element.querySelector('.hl-size-field > span');if(sizeCaption)sizeCaption.textContent='Size · BTC';
    this.marketPrice.textContent = format(snapshot.midPrice);
    this.orderMark.textContent = format(snapshot.markPrice);
    this.withdrawableValue.textContent = format(snapshot.withdrawable);
    const position = snapshot.positions.find(item => item.coin === 'BTC');
    const authoritative = state.config.connected && snapshot.lastSnapshotAt > 0 && snapshot.principal === state.config.principal;
    this.positionValue.textContent = authoritative ? position ? `${position.side.toUpperCase()} ${format(position.size, 5)} BTC` : 'FLAT' : '—';
    this.leverageReadout.textContent = snapshot.btcLeverage ? `${snapshot.btcLeverage}x leverage` : 'Set leverage';
    this.marginReadout.textContent = 'Margin settings';
    this.networkReadout.textContent = state.config.network.toUpperCase();
    const size = positiveDecimal(this.size.value), price = positiveDecimal(this.orderKind === 'market' ? snapshot.midPrice ?? '' : this.price.value);
    this.orderValue.textContent = size && price ? format(size.mul(price).toString()) : '—';
  }

  private useMidPrice() {
    if(this.state.execution){this.controller.draft.edit({price:''});return;}
    if (!isFreshPrice(this.state.snapshot)) { this.setMessage('A fresh live BTC midpoint is required to fill the limit price'); return; }
    this.price.value = this.state.snapshot.midPrice!; this.price.setCustomValidity(''); this.updateOrderReadouts(this.state);
  }

  private renderExecution(state:TradingControllerState){
    const selected=state.execution;if(!selected)return;
    const {account,base,data}=selected,venue=account.identity.venue==='lighter'?'Lighter':'Hyperliquid';
    this.element.dataset.executionVenue=account.identity.venue;
    const viewLabel={trade:'Trading',account:'Balances',positions:'Positions','open-orders':'Open orders','order-history':'Order history','trade-history':'Trade history'}[this.view];
    const heading=this.element.querySelector('.hl-toolbar strong');if(heading)heading.textContent=`${viewLabel} · ${venue} ${base} · ${account.name}`;
    const title=`${viewLabel} · ${venue} ${base}`;if(this.params?.api.title!==title)this.params?.api.setTitle(title);
    const generation=this.controller.draft.state.generation;
    if(this.renderedExecutionGeneration!==generation){this.renderedExecutionGeneration=generation;if(this.confirmDialog.open)this.confirmDialog.close('cancel');if(this.settingsDialog?.open)this.settingsDialog.close();if(this.leverageDialog?.open)this.leverageDialog.close();}
    this.status.dataset.state=selected.error?'failed':selected.loading?'loading':'live';
    this.status.textContent=`${account.environment.toUpperCase()} · ${account.name} · ${selected.authenticated?(account.environment==='testnet'?'TESTNET SERVICE CONNECTED':'AUTHENTICATED READ-ONLY'):'PUBLIC READ-ONLY'}${selected.loading?' · Refreshing…':''}${selected.error?` · ${selected.error}`:''}`;
    const snapshot=data?.snapshot;
    const protectedPosition=snapshot?.positions.find(p=>p.nativeMarketId===data?.spec.marketId&&p.productKind==='perp');
    this.protectionNotice.hidden=account.identity.venue!=='lighter'||!protectedPosition;
    if(protectedPosition&&account.identity.venue==='lighter')renderProtection(this.protectionNotice,positionProtection(account,snapshot!,protectedPosition,Boolean(selected.authenticated)));
    if(this.view==='trade'){
      const draft=this.controller.draft.state,p=this.controller.draft.preview;
      this.orderKind=draft.kind;this.orderSide=draft.side;this.triggerMode=false;this.syncEntryFields();
      for(const tab of this.orderTabButtons){const active=tab.dataset.orderKind===draft.kind;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}
      for(const side of this.sideButtons){const active=side.dataset.side===draft.side;side.setAttribute('aria-checked',String(active));side.tabIndex=active?0:-1;}
      const marketCaption=this.marketReference.querySelector('span');if(marketCaption)marketCaption.textContent=`${venue} ${draft.side==='buy'?'ask':'bid'} · USDC`;
      const sizeCaption=this.element.querySelector('.hl-size-field > span');if(sizeCaption)sizeCaption.textContent=draft.sizing==='base'?`Size · ${base}`:draft.sizing==='notional'?'Size · USDC':draft.sizing==='fixed-cash'?'Risk · USDC':'Risk · equity %';
      this.networkReadout.disabled=true;
      if(document.activeElement!==this.price)this.price.value=draft.price;
      if(document.activeElement!==this.size)this.size.value=draft.size;
      if(document.activeElement!==this.slippage)this.slippage.value=draft.slippageBps;
      const managing=draft.entryMode==='manage';this.element.dataset.entryMode=draft.entryMode;
      if(managing){this.price.value='';this.size.value='';}
      this.price.disabled=managing||draft.kind==='market';this.size.disabled=managing;this.slippage.disabled=managing||draft.kind!=='market';
      for(const control of [...this.orderTabButtons,...this.sideButtons])control.disabled=managing;
      this.price.placeholder='Live midpoint';this.price.required=false;
      this.price.setAttribute('aria-label',`${base} order limit price`);this.size.setAttribute('aria-label',`${base} order size`);
      const priceCaption=this.priceField.querySelector('span');if(priceCaption)priceCaption.textContent='Price · USDC';
      const collateralCaption=this.withdrawableValue.previousElementSibling;if(collateralCaption)collateralCaption.textContent='Available collateral · USDC';
      this.marketPrice.textContent=format(p.entry);this.orderMark.textContent=format(data?.quote.mark??null);
      this.orderValue.textContent=managing?'—':format(p.notional);this.withdrawableValue.textContent=format(snapshot?.availableMargin??null);
      const position=snapshot?.positions.find(p=>p.symbol===base&&(account.identity.venue!=='lighter'||p.nativeMarketId===data?.spec.marketId&&p.productKind==='perp'));this.positionValue.textContent=position?`${position.size} ${base}`:snapshot?'FLAT':'—';
      this.leverageReadout.disabled=true;this.marginReadout.disabled=true;this.leverageReadout.textContent=snapshot?.leverageByInstrument?.[base]?`${snapshot.leverageByInstrument[base]}x leverage`:'Leverage unavailable';this.marginReadout.textContent=snapshot?.marginMode==='cross'?'Cross':snapshot?.marginMode==='unified'?'Unified':'Margin unavailable';this.networkReadout.textContent=account.environment.toUpperCase();
      this.connectButton!.hidden=true;this.size.placeholder='Amount';this.element.querySelector<HTMLElement>('.hl-order-controls')!.hidden=true;
      const markCaption=this.orderMark.previousElementSibling;if(markCaption)markCaption.textContent=`${base} mark · USDC`;
      const notionalCaption=this.orderValue.previousElementSibling;if(notionalCaption)notionalCaption.textContent='Estimated notional · USDC';
      for(const b of this.orderTabButtons)b.hidden=b.dataset.orderKind==='takeProfit';
      const execution=state.localExecution,submit=this.element.querySelector<HTMLButtonElement>('.hl-submit')!;
      submit.disabled=execution.reason!==null;submit.textContent=account.environment==='testnet'&&!state.executionDisabled?(execution.submitting?'Submitting…':'Review testnet order'):'Execution locked';
      if(this.localReconcile){this.localReconcile.hidden=!execution.attempt;this.localReconcile.disabled=execution.submitting||state.executionDisabled||!selected.authenticated;}
      this.message.textContent=execution.attempt?.message??execution.reason??'Review the exact testnet entry and attached protection before submitting.';
    }else if(this.view==='account'){
      this.accountValues.replaceChildren(this.balanceRow('Equity',snapshot?.equity??null),this.balanceRow('Available collateral',snapshot?.availableMargin??null));
    }else if(this.view==='positions'){
      if(document.activeElement!==this.slippage)this.slippage.value=this.controller.draft.state.slippageBps;
      const scope=JSON.stringify([account.id,account.environment,account.identity]);
      if(this.positions.dataset.executionScope!==scope){this.positions.replaceChildren();this.positions.dataset.executionScope=scope;}
      const liveRows=new Set<string>();
      for(const p of snapshot?.positions??[]){
        const key=String(p.nativeMarketId);liveRows.add(key);
        let row=this.positions.querySelector<HTMLTableRowElement>(`tr[data-native-market="${key}"]`);
        if(!row){row=document.createElement('tr');row.dataset.nativeMarket=key;for(let i=0;i<7;i++)row.append(document.createElement('td'));this.positions.append(row);}
        [p.symbol,p.size,p.entryPrice,'—','—',p.unrealizedPnl].forEach((v,i)=>row!.children[i].textContent=v);
        let protectionRow=this.positions.querySelector<HTMLTableRowElement>(`tr[data-protection-market="${key}"]`);
        if(account.identity.venue==='lighter'){
          if(!protectionRow){protectionRow=document.createElement('tr');protectionRow.dataset.protectionMarket=key;protectionRow.className='hl-protection-row';const cell=document.createElement('td');cell.colSpan=7;cell.append(document.createElement('details'));protectionRow.append(cell);}
          if(row.nextElementSibling!==protectionRow)row.after(protectionRow);
          renderProtection(protectionRow.querySelector('details')!,positionProtection(account,snapshot!,p,Boolean(selected.authenticated)));
        }else protectionRow?.remove();
        const actions=row.children[6] as HTMLElement;actions.className='hl-native-position-actions';
        if(account.environment==='testnet'&&account.identity.venue==='lighter'){
          if(!actions.querySelector('[data-local-close]')){
            actions.replaceChildren();const controls=document.createElement('div');controls.className='hl-position-close-actions';
            for(const preset of ['25','50','75','100','custom','check']){const b=button(preset==='custom'?'Close size':preset==='check'?'Check close':`Close ${preset}%`);b.dataset.localClose=preset;b.dataset.market=key;controls.append(b);}
            const input=document.createElement('input');input.inputMode='decimal';input.maxLength=64;input.placeholder=`Size · ${p.symbol}`;input.setAttribute('aria-label',`${p.symbol} custom close size`);input.dataset.closeSize='';input.style.width='90px';controls.insertBefore(input,controls.querySelector('[data-local-close="custom"]'));actions.append(controls,document.createElement('small'));
          }
          const attempt=this.controller.reductionAttempt(p),reason=this.controller.reductionReason(p);
          for(const b of actions.querySelectorAll<HTMLButtonElement>('[data-local-close]')){const check=b.dataset.localClose==='check';b.hidden=check&&!attempt;b.disabled=check?state.executionDisabled||state.localExecution.submitting||!selected.authenticated:Boolean(reason);b.title=check?'Check the existing close without resending':reason??'Review a reduce-only IOC close';}
          actions.querySelector('small')!.textContent=attempt?.message??'IQ does not change protective orders. Verify remaining coverage after closing.';
        }else actions.textContent='Read-only';
      }
      for(const row of this.positions.querySelectorAll('tr'))if(!liveRows.has((row as HTMLElement).dataset.nativeMarket??(row as HTMLElement).dataset.protectionMarket??''))row.remove();
      this.message.textContent=snapshot?(snapshot.positions.length?(selected.authenticated?'Positions from authenticated account state':'Last observed positions'):'No open positions'):'Waiting for account state';
    }else if(this.view==='open-orders'){
      const scope=JSON.stringify([account.id,account.environment,account.identity]);
      if(this.orders.dataset.executionScope!==scope){this.orders.replaceChildren();this.orders.dataset.executionScope=scope;}
      this.orderRows.clear();this.ordersKey='\0';const live=new Set<string>();
      for(const order of snapshot?.orders??[]){
        const key=order.orderId;live.add(key);let row=this.orders.querySelector<HTMLTableRowElement>(`tr[data-native-order="${key}"]`);
        if(!row){row=document.createElement('tr');row.dataset.nativeOrder=key;for(let i=0;i<4;i++)row.append(document.createElement('td'));this.orders.append(row);}
        const attempt=this.controller.cancellationAttempt(order),editAttempt=this.controller.modificationAttempt(order);
        [`${order.symbol} · ${order.productKind} · ${order.side} ${order.size} · ${order.nativeType??'order'} ${order.triggerPrice?`trigger ${order.triggerPrice} · limit ${order.price}`:`@ ${order.price}`} · #${order.orderId}`,order.status,editAttempt?.message??attempt?.message??(snapshot?.ordersComplete?'Verified':'Last observed · unverified')].forEach((text,i)=>row!.children[i].textContent=text);
        const actions=row.children[3] as HTMLElement;
        if(account.identity.venue==='lighter'){
          if(!actions.querySelector('[data-local-order-action]')){
            actions.replaceChildren();actions.className='hl-native-order-actions';
            const cancel=button('Cancel order');cancel.dataset.localOrderAction='cancel';cancel.dataset.orderId=key;
            const check=button('Check edit');check.dataset.localOrderAction='check-edit';check.dataset.orderId=key;
            const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Edit order';details.append(summary);
            const fields=document.createElement('div');fields.className='hl-native-order-edit';
            for(const [field,label,value] of [['price','Limit price',order.price],['size','Remaining size',order.size],['triggerPrice','Trigger price',order.triggerPrice??'']]){
              const wrapper=document.createElement('label');wrapper.textContent=label;
              const control=input(`${label} for order ${key}`);control.inputMode='decimal';control.maxLength=64;control.value=value;control.dataset.editField=field;wrapper.append(control);fields.append(wrapper);
            }
            const review=button('Review edit');review.dataset.localOrderAction='modify';review.dataset.orderId=key;const discard=button('Discard edit');discard.dataset.localOrderAction='discard-edit';discard.dataset.orderId=key;fields.append(review,discard);details.append(fields);actions.append(cancel,check,document.createElement('small'));
            const editRow=document.createElement('tr');editRow.dataset.nativeOrderEdit=key;const cell=document.createElement('td');cell.colSpan=4;cell.append(details);editRow.append(cell);row.after(editRow);
          }
          const cancel=actions.querySelector<HTMLButtonElement>('[data-local-order-action="cancel"],[data-local-order-action="reconcile"]')!;
          cancel.textContent=attempt?'Check cancellation':'Cancel order';cancel.dataset.localOrderAction=attempt?'reconcile':'cancel';
          const reason=attempt?(state.executionDisabled||state.localExecution.submitting||!selected.authenticated?'Authenticated testnet session required':null):this.controller.cancellationReason(order);
          cancel.disabled=Boolean(reason);cancel.title=reason??`Lighter ${order.symbol} perpetual #${order.nativeMarketId} · order ${key}`;
          const editReason=this.controller.modificationReason(order),details=row.nextElementSibling!.querySelector('details')!,check=actions.querySelector<HTMLButtonElement>('[data-local-order-action="check-edit"]')!;
          check.hidden=!editAttempt;check.disabled=state.executionDisabled||state.localExecution.submitting||!selected.authenticated;
          const previewReason=this.controller.orderEditReason(order);
          for(const control of details.querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button')){const reason=control.dataset.localOrderAction==='discard-edit'?null:control.tagName==='INPUT'?previewReason:editReason;control.disabled=Boolean(reason);control.title=reason??'Draft only; review before submitting';}
          const trigger=details.querySelector<HTMLInputElement>('[data-edit-field="triggerPrice"]')!;trigger.parentElement!.hidden=order.triggerPrice===undefined;
          // Quotes/account refreshes must not replace text being edited. Reopen to start from current terms.
          const activeEdit=this.controller.draft.state.orderEdit,values=activeEdit?.order.orderId===key&&activeEdit.order.nativeMarketId===order.nativeMarketId?activeEdit.values:null;if(values)details.open=true;
          for(const control of details.querySelectorAll<HTMLInputElement>('[data-edit-field]')){const value=String((values??order)[control.dataset.editField as 'price'|'size'|'triggerPrice']??'');if(control.value!==value)control.value=value;}
          actions.querySelector('small')!.textContent=previewReason??editReason??'Changes require review; the current order stays active.';
        }else actions.textContent='Read-only';
      }
      for(const row of this.orders.querySelectorAll('tr'))if(!live.has(row.dataset.nativeOrder??row.dataset.nativeOrderEdit??''))row.remove();
      this.message.textContent=snapshot?.ordersComplete?(snapshot.orders.length?'Authenticated working orders':'No working orders in the authenticated snapshot'):'Authenticated working-order coverage unavailable; retained rows are last observed';
    }else{
      const coverage=snapshot?.historyCoverage;
      this.orders.replaceChildren();this.fills.replaceChildren();this.attempts.replaceChildren();this.orderRows.clear();this.ordersKey='\0';
      if(this.view==='trade-history')for(const fill of snapshot?.fills??[]){const row=document.createElement('tr');for(const text of [`${fill.symbol} · ${fill.productKind} · ${fill.side}`,`${fill.size} @ ${fill.price} · fee ${fill.fee??'unavailable'} · #${fill.orderId}`,new Date(fill.time).toLocaleString()]){const cell=document.createElement('td');cell.textContent=text;row.append(cell);}this.fills.append(row);}
      else for(const order of snapshot?.orderHistory??[]){const row=document.createElement('tr');for(const text of [`${order.symbol} · ${order.productKind} · ${order.side} · #${order.orderId} · filled ${order.filledSize} / ${order.initialSize} @ ${order.price}`,`${order.status} · Read-only`]){const cell=document.createElement('td');cell.textContent=text;row.append(cell);}this.attempts.append(row);}
      this.message.textContent=coverage?.error??(coverage?`Recent ${this.view==='trade-history'?'fills':'orders'} · up to 100 venue rows · ${(this.view==='trade-history'?coverage.fillsMore:coverage.ordersMore)?'older history exists':'no continuation returned'} · refreshed ${new Date(coverage.asOf).toLocaleTimeString()}. This is not a complete historical ledger.`:'Authenticated recent history is unavailable; connect the local service.');

    }
  }

  private render(state: TradingControllerState) {
    if (this.dead) return;
    const wasExecution=Boolean(this.state?.execution);
    this.state = state;
    if(!state.execution)this.protectionNotice.hidden=true;
    if(state.execution){this.renderExecution(state);return;}
    this.element.dataset.executionVenue="hyperliquid";delete this.element.dataset.entryMode;
    if(wasExecution){
      this.renderedExecutionGeneration=-1;
      this.params?.api.setTitle(this.view==='trade'?'Trading · HL BTC':this.legacyTitle);
      const title=this.element.querySelector('.hl-toolbar strong');if(title)title.textContent=this.legacyTitle;
      if(this.view==='trade'){
        this.price.value='';this.size.value='';this.price.placeholder='';this.price.setAttribute('aria-label','BTC order limit price');this.size.setAttribute('aria-label','BTC order size');
        this.leverageReadout.disabled=false;this.marginReadout.disabled=false;this.networkReadout.disabled=false;
        this.size.disabled=false;for(const control of [...this.orderTabButtons,...this.sideButtons])control.disabled=false;
        for(const tab of this.orderTabButtons)tab.hidden=false;
        this.element.querySelector<HTMLButtonElement>('.hl-submit')!.textContent='Review order';if(this.localReconcile)this.localReconcile.hidden=true;
        this.setOrderKind('limit');this.setOrderSide('buy');this.message.textContent='';this.element.querySelector<HTMLElement>('.hl-order-controls')!.hidden=false;
      }
    }
    if (this.view === 'trade' && !this.initialGuidanceChecked) {
      this.initialGuidanceChecked = true;
      // Account setup is opened explicitly from Connect account.
    }
    if (this.view === 'trade' && document.activeElement !== this.principal) this.principal.value = state.config.principal;
    if (this.view === 'trade') this.network.value = state.config.network;
    this.status.dataset.state = state.snapshot.feedState;
    const freshness = state.snapshot.lastMessageAt ? ` · update ${Math.max(0, Math.floor((Date.now() - state.snapshot.lastMessageAt) / 1000))}s ago` : '';
    const account = state.config.principal ? ` · ${state.config.principal.slice(0, 6)}…${state.config.principal.slice(-4)}` : ' · no account';
    this.status.textContent = `${state.config.network.toUpperCase()} · ${state.snapshot.feedState.toUpperCase()}${account}${freshness}${state.executionDisabled ? ' · FIXTURE MODE · SIGNING DISABLED' : ''}${state.snapshot.error ? ` · ${state.snapshot.error}` : ''}`;
    this.element.dataset.fixtureMode = String(state.executionDisabled);
    if (this.view === 'trade') this.updateOrderReadouts(state);
    const configured = Boolean(state.config.principal);
    const unlocked = state.vault.unlocked && state.owner.owned && state.snapshot.agentAuthorized;
    if (this.view === 'account') {
      this.accountValues.replaceChildren(
        this.balanceRow('Account value', state.snapshot.accountValue), this.balanceRow('Margin used', state.snapshot.marginUsed),
        this.balanceRow('Withdrawable', state.snapshot.withdrawable), this.balanceRow('BTC notional', state.snapshot.totalNotional),
        this.balanceRow('BTC mark', state.snapshot.markPrice), this.balanceRow('BTC mid', state.snapshot.midPrice),
      );
    }
    if (this.view === 'positions') this.renderPositions(state);
    if (this.view === 'positions' || this.view === 'trade') {
      const note=this.leverageDialog?.querySelector<HTMLElement>('.hl-leverage-note');if(note)note.textContent=unlocked&&!state.executionDisabled?'Choose margin mode and leverage, then review the change.':'Connect and unlock an authorized account to change leverage.';
      if (document.activeElement !== this.leverage && state.snapshot.btcLeverage !== null && state.snapshot.btcLeverage !== undefined) this.leverage.value = String(state.snapshot.btcLeverage);
      this.leverage.max = state.snapshot.btcMaxLeverage ? String(state.snapshot.btcMaxLeverage) : '';
      for (const control of this.element.querySelectorAll<HTMLButtonElement>('[data-action="leverage"]')) control.disabled = state.executionDisabled || !unlocked || state.busy > 0;
    } else if (this.view === 'open-orders') this.renderOrders(state.snapshot.orders, state);
    else if (this.view === 'order-history') this.renderAttempts(state.attempts);
    else if (this.view === 'trade-history') this.renderFills(state);

    if (this.view === 'trade') {
      this.connectButton!.hidden=configured&&unlocked;
      this.connectButton!.textContent=!configured?'Connect account':'Unlock trading';
      this.vaultAddress.textContent = state.vault.legacyNeedsBinding
        ? 'Unscoped legacy encrypted key · explicit account binding required'
        : state.vault.address ? `Agent ${state.vault.address}` : state.vault.exists ? 'Encrypted key exists · address unavailable' : 'No encrypted agent stored';
      this.ownerStatus.textContent = state.owner.owned ? 'SIGNING TAB' : state.owner.otherOwner ? 'SIGNING IN OTHER TAB' : state.owner.supported ? 'LOCKED' : 'WEB LOCKS REQUIRED';
      this.ownerStatus.dataset.state = state.owner.owned ? 'owned' : state.owner.otherOwner ? 'other' : 'locked';
      this.agentStatus.textContent = state.executionDisabled
        ? 'DIAGNOSTIC FIXTURE MODE · agent keys and real exchange actions are disabled'
        : state.vault.sessionOnly
        ? (state.snapshot.agentAuthorized ? 'SESSION-ONLY · agent key is in this tab only and will be discarded on lock, timeout or close' : 'SESSION-ONLY · agent key remains in this tab only; authorize it on Hyperliquid before signing')
        : state.vault.error ?? (state.vault.legacyNeedsBinding
        ? 'Legacy key has no saved network or principal. Review and confirm the exact account binding after passphrase and authorization checks.'
        : state.vault.unlocked
        ? (state.snapshot.agentAuthorized ? `Agent authorized by principal${state.snapshot.agentValidUntil ? ` until ${new Date(state.snapshot.agentValidUntil).toLocaleString()}` : ''}` : 'Agent unlocked · authorization missing or expired')
        : state.snapshot.agentAddress ? 'Agent locked · key remains encrypted at rest' : 'Create or import a dedicated agent key');
      if (document.activeElement !== this.inactivityMinutes) this.inactivityMinutes.value = String(state.config.inactivityMinutes ?? DEFAULT_INACTIVITY_MINUTES);
      for (const control of this.element.querySelectorAll<HTMLButtonElement>('.hl-submit')) control.disabled = state.executionDisabled || !unlocked || state.busy > 0;
      for (const actionButton of this.element.querySelectorAll<HTMLButtonElement>('[data-action="unlock"]')) actionButton.disabled = state.executionDisabled || !configured || !state.vault.exists || state.owner.otherOwner || !state.owner.supported || state.busy > 0;
      for (const actionButton of this.element.querySelectorAll<HTMLButtonElement>('[data-action="unlock"]')) actionButton.textContent = state.vault.legacyNeedsBinding ? 'Review legacy binding' : 'Unlock';
      for (const actionButton of this.element.querySelectorAll<HTMLButtonElement>('[data-action="lock"]')) actionButton.disabled = !state.vault.unlocked || !state.owner.owned || state.busy > 0;
      for (const actionButton of this.element.querySelectorAll<HTMLButtonElement>('[data-action="generate"],[data-action="import"],[data-action="remove"]')) {
        actionButton.disabled = (state.executionDisabled && actionButton.dataset.action !== 'remove') || state.busy > 0
          || (state.vault.exists && !['remove'].includes(actionButton.dataset.action ?? ''))
          || actionButton.dataset.action === 'remove' && state.vault.legacyNeedsBinding;
      }
      for (const actionButton of this.element.querySelectorAll<HTMLButtonElement>('[data-action="session-generate"],[data-action="session-import"]')) actionButton.disabled = state.executionDisabled || !state.config.connected || !state.vault.sessionOnlyAvailable || !state.owner.supported || state.owner.otherOwner || state.busy > 0;
      for (const actionButton of this.element.querySelectorAll<HTMLButtonElement>('[data-action="forget"]')) actionButton.disabled = state.busy > 0;
      for (const actionButton of this.element.querySelectorAll<HTMLButtonElement>('[data-action="disconnect"]')) actionButton.disabled = !state.config.connected || state.busy > 0;
      this.persistentVaultActions.hidden = state.vault.storageAvailable !== true;
      this.element.querySelector<HTMLElement>('.hl-persistent-more')!.hidden=state.vault.storageAvailable!==true;
      this.sessionVaultActions.hidden = !state.vault.sessionOnlyAvailable;
    }
    if (state.busy > 0) this.element.dataset.busy = 'true'; else delete this.element.dataset.busy;
  }

  private metric(name: string, value: string | null) {
    const item = document.createElement('div'); item.className = 'hl-metric';
    const label = document.createElement('span'); label.textContent = name;
    const amount = document.createElement('strong'); amount.textContent = format(value, name.includes('BTC') ? 5 : 2);
    item.append(label, amount); return item;
  }

  private renderPositions(state: TradingControllerState) {
    if (!state.snapshot.positions.length) {
      const empty = document.createElement('p'); empty.className = 'hl-empty'; empty.textContent = state.snapshot.lastSnapshotAt ? 'No open BTC position' : 'Waiting for account snapshot';
      this.positions.replaceChildren(this.emptyRow(empty.textContent!,7)); return;
    }
    this.positions.replaceChildren(...state.snapshot.positions.map(position => {
      const row = document.createElement('tr'); row.className = `hl-position hl-${position.side}`;
      const title = document.createElement('strong'); title.textContent = `${position.side.toUpperCase()} · ${format(position.size, 5)} BTC`;
      const pnl = document.createElement('span'); pnl.textContent = `uPnL ${format(position.unrealizedPnl)} USD`;
      const details = document.createElement('small'); details.textContent = `Entry ${format(position.entryPrice)} · Liq ${format(position.liquidationPrice)} · ${position.leverage ?? '—'}x`;
      const closeActions = document.createElement('div'); closeActions.className = 'hl-position-close-actions';
      for (const percent of [25, 50, 75, 100] as const) {
        const close = button(`Close ${percent}%`, `Reduce-only protected IOC close for ${percent}% of the current BTC position`, 'hl-position-close-button');
        close.dataset.closePercent = String(percent);
        close.disabled = !!this.positionCloseReason(state, position, percent);
        close.title = this.positionCloseReason(state, position, percent) ?? close.title;
        close.addEventListener('click', () => void this.closePosition(position, percent), { signal: this.abort.signal });
        closeActions.append(close);
      }
      for(const text of ['BTC',`${position.side.toUpperCase()} · ${format(position.size,5)} BTC`,format(position.entryPrice),format(position.liquidationPrice),`${position.leverage??'—'}x`,format(position.unrealizedPnl)]){const cell=document.createElement('td');cell.textContent=text;row.append(cell);}const actions=document.createElement('td');actions.append(closeActions);row.append(actions);return row;
    }));
  }

  private positionCloseReason(state: TradingControllerState, position: TradingPosition, percent: 25 | 50 | 75 | 100): string | null {
    if (state.executionDisabled) return 'Real signing and exchange actions are disabled while diagnostic fixture mode is selected';
    if (state.busy > 0) return 'Wait for the current trading action to finish';
    if (!state.vault.unlocked || !state.owner.owned || !state.snapshot.agentAuthorized) return 'Unlock an authorized agent in the signing-owner tab first';
    try { this.preparePositionClose(position, percent, state); return null; }
    catch (error) { return error instanceof Error ? error.message : 'Position close is unavailable'; }
  }

  private preparePositionClose(position: TradingPosition, percent: 25 | 50 | 75 | 100, state = this.state) {
    const snapshot = state.snapshot;
    if (snapshot.feedState !== 'live' || !isFreshPrice(snapshot)) throw new Error('A fresh live BTC midpoint is required for a protected close');
    if (!snapshot.lastSnapshotAt || Date.now() - snapshot.lastSnapshotAt > 30_000) throw new Error('Refresh the account before closing this position');
    if (snapshot.szDecimals === null) throw new Error('BTC size precision is not available yet');
    const current = snapshot.positions.find(item => item.coin === 'BTC' && item.side === position.side);
    if (!current || current.size !== position.size) throw new Error('The BTC position changed; refresh and review the close again');
    const size = closePositionSize(current.size, percent, snapshot.szDecimals);
    const side = current.side === 'long' ? 'sell' : 'buy';
    const slippageBps = Number(this.slippage.value);
    if (!Number.isInteger(slippageBps) || slippageBps < 10 || slippageBps > 500) throw new Error('Close slippage must be between 10 and 500 basis points');
    const limitPrice = marketIocLimit(snapshot.midPrice!, side, slippageBps, snapshot.szDecimals);
    const notionalError = validateOrderNotional(size, limitPrice); if (notionalError) throw new Error(notionalError);
    const intent = orderIntent({ side, size, price: snapshot.midPrice!, reduceOnly: true, tif: 'Ioc' });
    return { network: state.config.network, principal: state.config.principal, positionSize: current.size, positionSide: current.side, percent, size, side, midPrice: snapshot.midPrice!, limitPrice, slippageBps, szDecimals: snapshot.szDecimals, intent };
  }

  private async closePosition(position: TradingPosition, percent: 25 | 50 | 75 | 100) {
    const before = this.state;
    let plan: ReturnType<typeof this.preparePositionClose>;
    try { plan = this.preparePositionClose(position, percent, before); }
    catch (error) { this.setMessage(error instanceof Error ? error.message : 'Position close is unavailable'); return; }
    const summary = `${plan.network.toUpperCase()} · account ${plan.principal} · Hyperliquid BTC perpetual · close ${percent}% of ${plan.positionSide.toUpperCase()} ${plan.positionSize} BTC · submit reduce-only ${plan.side.toUpperCase()} ${plan.size} BTC protected IOC · midpoint ${plan.midPrice}, limit bound ${plan.limitPrice}, max slippage ${plan.slippageBps} bps. Existing TP/SL orders stay in place unless a fresh account snapshot confirms the position is flat and you separately approve their cancellation.`;
    if (!await this.confirm('Close BTC position', summary)) return;
    if (this.state.config.network !== plan.network || this.state.config.principal !== plan.principal) { this.setMessage('Selected account changed during confirmation; close was not submitted'); return; }
    let reviewed: ReturnType<typeof this.preparePositionClose>;
    try { reviewed = this.preparePositionClose(position, percent, this.state); }
    catch (error) { this.setMessage(error instanceof Error ? error.message : 'Position changed during confirmation; close was not submitted'); return; }
    if (reviewed.size !== plan.size || reviewed.limitPrice !== plan.limitPrice || reviewed.positionSize !== plan.positionSize || reviewed.positionSide !== plan.positionSide || reviewed.midPrice !== plan.midPrice || reviewed.szDecimals !== plan.szDecimals) {
      this.setMessage('Position or protected price changed during confirmation; review the close again'); return;
    }
    this.setMessage(`Submitting ${percent}% reduce-only IOC close once; waiting for an authoritative account snapshot…`);
    let attempt: OrderAttempt;
    try { attempt = await this.controller.submit(plan.intent, { kind: 'market', slippageBps: plan.slippageBps }) as OrderAttempt; }
    catch (error) { this.setMessage(error instanceof Error ? error.message : 'Close submission failed'); return; }
    if (attempt.phase === 'rejected') { this.setMessage(`Close rejected: ${attempt.message}`); return; }
    const baseline = this.state.snapshot.lastSnapshotAt;
    const refreshed = this.waitForSnapshotAfter(baseline, plan.network, plan.principal);
    try { await this.controller.refresh(); } catch { /* snapshot timeout below reports the unresolved state */ }
    const reconciled = await refreshed;
    if (!reconciled) { this.setMessage(`Close request is ${attempt.phase}; no fresh account snapshot arrived. Protective orders were left unchanged. Check the order status before retrying.`); return; }
    const remaining = reconciled.snapshot.positions.find(item => item.coin === 'BTC');
    if (remaining) {
      this.setMessage(`${percent}% close reconciled · ${remaining.side.toUpperCase()} ${remaining.size} BTC remains. Existing reduce-only TP/SL orders were left in place; review them individually.`);
      return;
    }
    const protective = reconciled.snapshot.orders.filter(order => order.coin === 'BTC' && order.reduceOnly && order.trigger && (order.kind === 'takeProfit' || order.kind === 'stopLoss'));
    if (!protective.length) { this.setMessage(`BTC position is flat in the refreshed account snapshot · close attempt ${attempt.phase.toUpperCase()}`); return; }
    await this.reviewProtectiveOrderCleanup(plan.network, plan.principal, protective);
  }

  private waitForSnapshotAfter(after: number, network: TradingNetwork, principal: string) {
    return new Promise<TradingControllerState | null>(resolve => {
      let settled = false;
      let release = () => {};
      let timer: ReturnType<typeof setTimeout>;
      const onAbort = () => finish(null);
      const finish = (state: TradingControllerState | null) => {
        if (settled) return; settled = true; clearTimeout(timer); release(); this.abort.signal.removeEventListener('abort', onAbort); resolve(state);
      };
      if (this.abort.signal.aborted) { resolve(null); return; }
      timer = setTimeout(() => finish(null), 25_000);
      this.abort.signal.addEventListener('abort', onAbort, { once: true });
      release = this.controller.subscribe(state => {
        if (state.config.network === network && state.config.principal === principal && state.snapshot.lastSnapshotAt > after) finish(state);
      });
      if (settled) release();
    });
  }

  private async reviewProtectiveOrderCleanup(network: TradingNetwork, principal: string, orders: TradingOrder[]) {
    const ids = orders.map(order => order.id);
    const summary = `${network.toUpperCase()} · account ${principal} · Hyperliquid BTC perpetual · the authoritative BTC snapshot is flat. Cancel only these remaining reduce-only TP/SL orders: ${orders.map(order => `#${order.id} ${order.kind} ${order.side} ${order.size} BTC`).join('; ')}. No other orders will be canceled.`;
    if (!await this.confirm('Cancel remaining BTC protective orders', summary)) {
      this.setMessage(`BTC position is flat; ${ids.length} reduce-only TP/SL order(s) remain for individual review`); return;
    }
    if (this.state.config.network !== network || this.state.config.principal !== principal || this.state.snapshot.positions.some(item => item.coin === 'BTC')) {
      this.setMessage('Account or BTC position changed during cancellation confirmation; protective orders were not canceled'); return;
    }
    const current = this.state.snapshot.orders.filter(order => ids.includes(order.id) && order.coin === 'BTC' && order.reduceOnly && order.trigger && (order.kind === 'takeProfit' || order.kind === 'stopLoss'));
    if (current.length !== ids.length) { this.setMessage('Protective orders changed during confirmation; refresh and review them again'); return; }
    try {
      for (const order of current) await this.controller.cancel(order.id);
    } catch (error) { this.setMessage(error instanceof Error ? error.message : 'Protective-order cancellation outcome is uncertain'); return; }
    const baseline = this.state.snapshot.lastSnapshotAt;
    const refreshed = this.waitForSnapshotAfter(baseline, network, principal);
    try { await this.controller.refresh(); } catch { /* snapshot timeout below reports the unresolved state */ }
    const reconciled = await refreshed;
    this.setMessage(reconciled ? `BTC position is flat; cancellation of ${current.length} protective order(s) is reflected in the refreshed account snapshot` : `BTC position is flat; cancellation requests were sent for ${current.length} protective order(s), but no fresh snapshot arrived`);
  }

  private renderOrders(orders: TradingOrder[], state: TradingControllerState) {
    const key = orders.map(order => `${order.id}:${order.status}`).join('|');
    if (key !== this.ordersKey) {
      this.ordersKey = key;
      const active = new Set(orders.map(order => order.id));
      for (const [id, row] of this.orderRows) if (!active.has(id)) { row.root.remove(); this.orderRows.delete(id); }
      for (const order of orders) {
        let row = this.orderRows.get(order.id);
        if (!row) { row = this.createOrderRow(order); this.orderRows.set(order.id, row); }
        this.updateOrderRow(row, order, state);
      }
      const ordered = orders.map(order => this.orderRows.get(order.id)!.root);
      for (let i = 0; i < ordered.length; i++) if (this.orders.children.item(i) !== ordered[i]) this.orders.insertBefore(ordered[i]!, this.orders.children.item(i));
      while (this.orders.children.length > ordered.length) this.orders.lastElementChild?.remove();
      if (!orders.length) { const empty = document.createElement('p'); empty.className = 'hl-empty'; empty.textContent = 'No open BTC orders'; this.orders.replaceChildren(this.emptyRow(empty.textContent!,4)); }
    } else {
      for (const order of orders) { const row = this.orderRows.get(order.id); if (row) this.updateOrderRow(row, order, state); }
    }
  }

  private createOrderRow(order: TradingOrder): OrderRow {
    const root = document.createElement('tr'); root.className = 'hl-order-row'; root.dataset.orderId = String(order.id);
    const title = document.createElement('div'); title.className = 'hl-order-title';
    const detail = document.createElement('div'); detail.className = 'hl-order-detail';
    const operation = document.createElement('div'); operation.className = 'hl-order-operation'; operation.setAttribute('role', 'status'); operation.hidden = true;
    const edit = document.createElement('div'); edit.className = 'hl-order-edit';
    const price = input(order.trigger ? `New trigger price for order ${order.id}` : `New price for order ${order.id}`); price.inputMode = 'decimal';
    const size = input(`New size for order ${order.id}`); size.inputMode = 'decimal';
    const modify = button('Modify'); modify.dataset.orderAction = 'modify';
    const cancel = button('Cancel'); cancel.dataset.orderAction = 'cancel';
    edit.append(price, size, modify, cancel); for(const node of [title,detail,operation,edit]){const cell=document.createElement('td');cell.append(node);root.append(cell);} return { root, title, detail, operation, price, size, modify, cancel };
  }

  private updateOrderRow(row: OrderRow, order: TradingOrder, state: TradingControllerState) {
    const filled = orderFilledSize(order), isPartial = Boolean(positiveDecimal(filled));
    row.title.textContent = `${order.kind === 'takeProfit' ? 'TAKE PROFIT' : order.kind === 'stopLoss' ? 'STOP LOSS' : order.side.toUpperCase()} ${format(order.size, 5)} BTC remaining${order.reduceOnly ? ' · reduce only' : ''} @ ${format(order.trigger && order.triggerPrice ? order.triggerPrice : order.price)}`;
    row.detail.textContent = `#${order.id} · ${isPartial ? `PARTIAL · ${format(filled, 5)} filled of ${format(order.originalSize, 5)} BTC · ` : ''}${order.status}${order.trigger ? ` · trigger ${format(order.triggerPrice)}` : ''}${order.cloid ? ` · ${order.cloid.slice(0, 10)}…` : ''}`;
    if (document.activeElement !== row.price) row.price.value = order.trigger && order.triggerPrice ? order.triggerPrice : order.price;
    if (document.activeElement !== row.size) row.size.value = order.originalSize;
    const operation = (state.snapshot.orderOperations ?? []).find(item => item.orderId === order.id
      || item.resolvedOrderId === order.id || item.possibleOrderIds?.includes(order.id)
      || Boolean(item.cloid && order.cloid && item.cloid.toLowerCase() === order.cloid.toLowerCase()));
    row.operation.hidden = !operation;
    row.operation.textContent = operation ? `${operation.phase.toUpperCase()} · ${operation.message}` : '';
    row.root.dataset.operation = operation?.phase ?? '';
    const locked = state.executionDisabled || !state.vault.unlocked || !state.owner.owned || !state.snapshot.agentAuthorized;
    const actionReason = state.executionDisabled ? 'Real exchange actions are disabled in diagnostic fixture mode'
      : locked ? 'Unlock an authorized agent in the signing-owner tab first'
        : state.busy > 0 ? 'Wait for the current trading action to finish' : null;
    const operationBlocks = operation && operation.phase !== 'rejected';
    const pendingReason = operationBlocks ? `${operation!.kind === 'cancel' ? 'Cancel' : 'Modify'} is ${operation!.phase}; ${operation!.phase === 'unknown' ? 'refresh and reconcile before retrying' : 'wait for canonical exchange reconciliation'}` : null;
    for (const control of [row.price, row.size, row.modify, row.cancel]) {
      control.disabled = Boolean(actionReason || pendingReason);
      control.title = pendingReason ?? actionReason ?? control.getAttribute('aria-label') ?? control.textContent ?? '';
    }
  }

  private renderFills(state: TradingControllerState) {
    this.fills.replaceChildren(...(state.snapshot.fills.length ? state.snapshot.fills.map(fill => {
      const row = document.createElement('tr'); row.className = `hl-fill hl-${fill.side}`;
      const side = document.createElement('strong'); side.textContent = fill.side.toUpperCase();
      const detail = document.createElement('span'); detail.textContent = `${format(fill.size, 5)} BTC @ ${format(fill.price)} · fee ${format(fill.fee, 5)}`;
      const time = document.createElement('time'); time.dateTime = new Date(fill.time).toISOString(); time.textContent = new Date(fill.time).toLocaleTimeString();
      for(const node of [side,detail,time]){const cell=document.createElement('td');cell.append(node);row.append(cell);}return row;
    }) : [this.emptyRow('No recent BTC fills',3)]));
  }

  private renderAttempts(attempts: OrderAttempt[]) {
    const recent = [...attempts].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12);
    this.attempts.replaceChildren(...(recent.length ? recent.map(attempt => {
      const row = document.createElement('tr'); row.className = `hl-attempt hl-${attempt.phase}`;
      const quantities = positiveDecimal(attempt.filledSize ?? '')
        ? ` · ${format(attempt.filledSize ?? null, 5)} filled · ${format(attempt.remainingSize ?? null, 5)} remaining`
        : '';
      const detail = document.createElement('span'); detail.textContent = `${attempt.intent.side.toUpperCase()} ${format(attempt.intent.size, 5)} · ${attempt.phase.toUpperCase()}${quantities} · ${attempt.message}`;
      const cell=document.createElement('td');cell.append(detail);row.append(cell);const actions=document.createElement('td');row.append(actions);
      if (['unknown', 'submitting', 'resting', 'partiallyFilled', 'triggering'].includes(attempt.phase)) { const check = button('Check'); check.dataset.attempt = attempt.cloid; actions.append(check); }
      return row;
    }) : [this.emptyRow('No local order attempts',2)]));
  }

  private empty(text: string) { const node = document.createElement('p'); node.className = 'hl-empty'; node.textContent = text; return node; }

  private async applyIdentity() {
    const principal = this.principal.value.trim();
    if (principal && !/^0x[0-9a-fA-F]{40}$/.test(principal)) { this.principal.setCustomValidity('Enter a 20-byte EVM principal address'); this.principal.reportValidity(); return; }
    this.principal.setCustomValidity('');
    await this.perform(() => this.controller.setConfig(this.network.value as 'testnet' | 'mainnet', principal), 'Connected to public account data');
  }

  private async localPositionAction(position:import('./foundation/domain').Exposure,amount:import('./position-close').CloseAmount|'check'){
    if(this.confirmDialog.open)return;
    try{
      if(amount==='check'){const result=await this.controller.reconcileReduction(position);this.setMessage(result.message);return;}
      const command=this.controller.prepareReduction(position,amount),account=this.state.execution!.account;
      if(!await this.confirm('Close Lighter TESTNET position',`${executionIdentityDescription(account)} · ${position.symbol} perpetual #${command.nativeMarketId} · current signed position ${command.reviewedPositionSize} · reduce-only ${command.plan.side.toUpperCase()} ${command.size} ${position.symbol} · fixed IOC price bound ${command.plan.entry} USDC · slippage ${command.plan.slippageBps} bps. The order can fill partially or not at all. IQ does not change protective orders; native group rules may affect them. Inspect remaining position and protection after reconciliation.`,false,'TESTNET'))return;
      const result=await this.controller.submitReduction(command.idempotencyKey);this.setMessage(result.message);
    }catch(error){this.setMessage(error instanceof Error?error.message:'Position close unavailable');}
  }
  private async localModificationAction(order:import('./foundation/domain').VenueOrder,row:HTMLTableRowElement,reconcile:boolean){
    if(this.confirmDialog.open)return;
    try{
      if(reconcile){const result=await this.controller.reconcileModification(order);this.setMessage(result.message);return;}
      const value=(field:string)=>row.querySelector<HTMLInputElement>(`[data-edit-field="${field}"]`)!.value.trim();
      const command=this.controller.prepareModification(order,{size:value('size'),price:value('price'),...(order.triggerPrice===undefined?{}:{triggerPrice:value('triggerPrice')})}),account=this.state.execution!.account;
      if(!await this.confirm('Edit Lighter TESTNET order',`${executionIdentityDescription(account)} · ${order.symbol} perpetual #${order.nativeMarketId} · order ${order.orderId} · ${order.nativeType} · ${command.reduceOnly?'reduce-only':'entry'} ${order.side.toUpperCase()}. Remaining size ${order.size} → ${command.size}; limit ${order.price} → ${command.plan.entry}${command.triggerPrice?`; trigger ${order.triggerPrice} → ${command.triggerPrice}`:''}. ${command.reduceOnly?'':`Original stop ${command.plan.stop} and attached exits stay unchanged and pending while the entry is working. `}The current order remains active until the venue accepts the change. Fills can race this edit; inspect the resulting order and protection.`,false,'TESTNET'))return;
      const result=await this.controller.submitModification(command.idempotencyKey);this.setMessage(result.message);
    }catch(error){this.setMessage(error instanceof Error?error.message:'Edit unavailable');}
  }
  private async localOrderAction(order:import('./foundation/domain').VenueOrder,reconcile:boolean){
    if(this.confirmDialog.open)return;
    try{
      if(reconcile){const result=await this.controller.reconcileCancellation(order);this.setMessage(result.message);return;}
      const review=this.controller.prepareCancellation(order);
      if(!await this.confirm('Cancel Lighter TESTNET order',`${executionIdentityDescription(review.account)} · ${order.symbol} perpetual #${order.nativeMarketId} · order ${order.orderId} · ${order.side.toUpperCase()} ${order.size}${order.reduceOnly?' · reduce-only protection':''}. Request cancellation of this known order. Native group rules may affect linked protection. A fill can race cancellation; recheck fills, position and remaining protection.`,false,'TESTNET'))return;
      const result=await this.controller.cancelReviewedOrder(review);this.setMessage(result.message);
    }catch(error){this.setMessage(error instanceof Error?error.message:'Cancellation unavailable');}
  }
  private async reviewLocalOrder(){
    if(this.confirmDialog.open)return;
    try{
      const review=this.controller.prepareExecutionReview(),account=this.controller.draft.state.account!,c=review.command;
      const unprotected='entryAuthorization' in c;
      const summary=unprotected?`${executionIdentityDescription(account)} · Lighter ${c.entryAuthorization.base} perpetual #${c.nativeMarketId} · ${c.entryAuthorization.side.toUpperCase()} ${c.size} · ${c.kind} price ${c.entryAuthorization.entry} USDC. No stop loss: estimated loss and reward/risk are unavailable; account risk-cash limits do not bound this order's loss. Exclusive account ownership remains until terminal orders and a flat account are reconciled.${c.protection?.target?` TP ${c.protection.target.triggerPrice} (limit ${c.protection.target.price}); a target does not protect losses.`:''} Margin ${review.margin} USDC. Native exits may remain unfilled; acknowledgment is not execution.`:`${executionIdentityDescription(account)} · Lighter ${c.plan.base} perpetual #${c.nativeMarketId} · ${c.plan.side.toUpperCase()} ${c.size} · ${c.kind==='ioc'?'IOC price limit':c.kind==='post-only'?'Post-only limit':'Limit'} ${c.plan.entry} USDC · SL ${c.protection.stop.triggerPrice} (limit ${c.protection.stop.price})${c.protection.target?` · TP ${c.protection.target.triggerPrice} (limit ${c.protection.target.price})`:''} · Estimated risk with costs ${review.estimatedRisk} USDC · Margin ${review.margin} USDC. ${c.kind==='ioc'?'':'Parent and exits expire after 28 days. Protection remains pending while the parent is working, including after a partial fill. '}Native attached exits can remain unfilled beyond their price limits. Transaction acknowledgment does not confirm protection.`;
      if(!await this.confirm('Submit Lighter TESTNET order',summary,false,'TESTNET'))return;
      const result=await this.controller.submitExecutionReview(c.idempotencyKey);this.setMessage(result.message);
    }catch(error){this.setMessage(error instanceof Error?error.message:'Testnet order could not be reviewed');}
  }
  private async reviewOrder() {
    if(this.state.execution){await this.reviewLocalOrder();return;}
    const identity = this.actionIdentity();
    const snapshot = this.state.snapshot, kind = this.orderKind;
    const size = this.size.value.trim(), price = this.price.value.trim(), triggerPrice = this.triggerPrice.value.trim();
    if (snapshot.szDecimals === null) { this.setMessage('BTC precision metadata is not available yet'); return; }
    const sizeError = validateSize(size, snapshot.szDecimals); if (sizeError) { this.size.setCustomValidity(sizeError); this.size.reportValidity(); return; }
    this.size.setCustomValidity('');
    if (kind !== 'market') { const priceError = validatePrice(price, snapshot.szDecimals); if (priceError) { this.price.setCustomValidity(priceError); this.price.reportValidity(); return; } this.price.setCustomValidity(''); }
    if ((kind === 'takeProfit' || kind === 'stopLoss')) { const triggerError = validatePrice(triggerPrice, snapshot.szDecimals); if (triggerError) { this.triggerPrice.setCustomValidity(triggerError); this.triggerPrice.reportValidity(); return; } this.triggerPrice.setCustomValidity(''); }
    const slippageBps = Number(this.slippage.value);
    if (kind === 'market' && (!Number.isInteger(slippageBps) || slippageBps < 10 || slippageBps > 500)) { this.slippage.setCustomValidity('Use 10–500 basis points'); this.slippage.reportValidity(); return; }
    this.slippage.setCustomValidity('');
    const intent = orderIntent({ side: this.orderSide, size, price: kind === 'market' ? snapshot.midPrice ?? '0' : price, reduceOnly: this.reduceOnly.checked || kind === 'takeProfit' || kind === 'stopLoss', tif: kind === 'market' ? 'Ioc' : this.tif.value as 'Gtc' | 'Ioc' });
    const previewPrice = kind === 'market' && snapshot.midPrice ? `${snapshot.midPrice} mid · protected limit ±${slippageBps} bps` : (kind === 'takeProfit' || kind === 'stopLoss') ? `${price} limit · trigger ${triggerPrice}` : `${price} · ${intent.tif}`;
    const summary = `${this.actionIdentityLabel(identity)} · ${intent.side.toUpperCase()} ${size} BTC · ${previewPrice}${intent.reduceOnly ? ' · reduce only' : ''} · cloid ${intent.cloid}`;
    if (!await this.confirm('Place Hyperliquid BTC order', summary)) return;
    if (!this.requireSameActionIdentity(identity)) return;
    this.size.value = ''; this.message.textContent = 'Submitting once; uncertain outcomes are reconciled by client order ID and will not be resent.';
    await this.perform(() => this.controller.submit(intent, { kind, triggerPrice: kind === 'takeProfit' || kind === 'stopLoss' ? triggerPrice : undefined, slippageBps }), 'Order attempt recorded');
  }

  private async reviewLeverage() {
    const identity = this.actionIdentity();
    if(!['cross','isolated'].includes(this.leverageMode.value)){this.leverageMode.setCustomValidity('Choose Cross or Isolated margin');this.leverageMode.reportValidity();return;}this.leverageMode.setCustomValidity('');
    const leverage = Number(this.leverage.value), isCross = this.leverageMode.value === 'cross';
    const leverageError = validateLeverage(leverage, this.state.snapshot.btcMaxLeverage);
    if (leverageError) { this.leverage.setCustomValidity(leverageError); this.leverage.reportValidity(); return; }
    this.leverage.setCustomValidity('');
    if (!await this.confirm('Update BTC leverage', `${this.actionIdentityLabel(identity)} · ${leverage}x · ${isCross ? 'cross' : 'isolated'} margin`)) return;
    if (!this.requireSameActionIdentity(identity)) return;
    await this.perform(() => this.controller.setLeverage(leverage, isCross), 'Leverage update submitted');
  }

  private async orderAction(buttonNode: HTMLButtonElement) {
    const identity = this.actionIdentity();
    const root = buttonNode.closest<HTMLElement>('[data-order-id]'), id = Number(root?.dataset.orderId), order = this.state.snapshot.orders.find(item => item.id === id);
    if (!root || !order || !Number.isSafeInteger(id)) { this.setMessage('Order is no longer in the live open-order snapshot. Refresh first.'); return; }
    const action = buttonNode.dataset.orderAction;
    if (action === 'cancel') {
      if (!await this.confirm('Cancel BTC order', `${this.actionIdentityLabel(identity)} · ${order.side.toUpperCase()} ${order.size} BTC @ ${order.price} · order ${order.id}`)) return;
      if (!this.requireSameActionIdentity(identity)) return;
      await this.perform(() => this.controller.cancel(id), 'Cancel submitted; reconciling live order status'); return;
    }
    if (action === 'modify') {
      const price = root.querySelector<HTMLInputElement>('.hl-order-edit input')?.value.trim() ?? '';
      const size = root.querySelector<HTMLInputElement>('input[aria-label^="New size"]')?.value.trim() ?? '';
      if (this.state.snapshot.szDecimals === null) { this.setMessage('BTC precision metadata is not available'); return; }
      const priceError = validatePrice(price, this.state.snapshot.szDecimals); if (priceError) { this.setMessage(priceError); return; }
      const sizeError = validateSize(size, this.state.snapshot.szDecimals); if (sizeError) { this.setMessage(sizeError); return; }
      if (!await this.confirm(order.trigger ? 'Modify BTC trigger order' : 'Modify BTC order', `${this.actionIdentityLabel(identity)} · order ${id} · ${order.side.toUpperCase()} ${size} BTC · ${order.trigger ? 'trigger' : 'limit'} ${price}${order.reduceOnly ? ' · reduce only' : ''}`)) return;
      if (!this.requireSameActionIdentity(identity)) return;
      await this.perform(() => this.controller.modify(id, price, size), 'Modify submitted; reconciling live order status');
    }
  }

  private async vaultAction(action: string) {
    if (action === 'session-generate') {
      if (!await this.confirm('Generate a session-only agent', 'No key will be saved to this device. The agent exists only in this browser tab and is erased by Lock, the inactivity timeout, reload or close.', false)) return;
      await this.perform(() => this.controller.generateSessionAgent(), 'Session-only agent generated in this tab');
      return;
    }
    if (action === 'session-import') {
      const privateKey = this.privateKey.value;
      if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) { this.privateKey.setCustomValidity('Enter a 32-byte 0x-prefixed private key'); this.privateKey.reportValidity(); return; }
      this.privateKey.setCustomValidity('');
      if (!await this.confirm('Import a session-only agent', 'The key will not be encrypted or saved. It remains only in this browser tab and is erased by Lock, the inactivity timeout, reload or close.', false)) return;
      this.privateKey.value = '';
      await this.perform(() => this.controller.importSessionAgent(privateKey), 'Session-only agent imported into this tab');
      return;
    }
    if (action === 'generate' || action === 'import') {
      const passphrase = this.passphrase.value;
      try {
        if (passphrase.length < 12) { this.passphrase.setCustomValidity('Use at least 12 characters'); this.passphrase.reportValidity(); return; }
        this.passphrase.setCustomValidity('');
        if (action === 'import') {
          const privateKey = this.privateKey.value;
          if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) { this.privateKey.setCustomValidity('Enter a 32-byte 0x-prefixed private key'); this.privateKey.reportValidity(); return; }
          this.privateKey.setCustomValidity(''); this.privateKey.value = '';
          await this.perform(() => this.controller.importAgent(privateKey, passphrase), 'Agent key encrypted in this browser');
        } else await this.perform(() => this.controller.generateAgent(passphrase), 'Dedicated agent key generated and encrypted locally');
      } finally { this.passphrase.value = ''; }
      return;
    }
    if (action === 'unlock') {
      const passphrase = this.passphrase.value;
      try {
        const outcome = await this.controller.unlock(passphrase);
        if (outcome && typeof outcome === 'object' && (outcome as Record<string, unknown>).legacyBindingRequired === true) {
          const prompt = outcome as Record<string, unknown>;
          const token = String(prompt.token ?? '');
          const network = prompt.network === 'mainnet' || prompt.network === 'testnet' ? prompt.network : this.state.config.network;
          const principal = typeof prompt.principal === 'string' ? prompt.principal : this.state.config.principal;
          const address = typeof prompt.address === 'string' ? prompt.address : 'unknown agent';
          const accepted = await this.confirm('Bind unscoped legacy agent key',
            `Verified agent ${address} was encrypted without a network or principal. Bind it to ${network.toUpperCase()} principal ${principal}? This will encrypt a scoped p=3 record and remove the unscoped copy in one storage transaction. If the transaction fails, the legacy record remains unchanged.`, false);
          if (!accepted) {
            await this.controller.cancelLegacyBinding(token).catch(() => {});
            this.setMessage('Legacy key binding canceled · the unscoped encrypted record remains unchanged');
            return;
          }
          if (this.state.config.network !== network || this.state.config.principal.toLowerCase() !== principal.toLowerCase()) {
            await this.controller.cancelLegacyBinding(token).catch(() => {});
            this.setMessage('Selected account changed · no legacy key was bound');
            return;
          }
          await this.perform(() => this.controller.bindLegacyAgent(token), 'Legacy agent bound to the selected account and unlocked');
        } else this.setMessage('Agent unlocked for this tab');
      } catch (error) { this.setMessage(error instanceof Error ? error.message : 'Unable to unlock agent'); }
      finally { this.passphrase.value = ''; }
      return;
    }
    if (action === 'lock') { await this.perform(() => this.controller.lock(), 'Agent locked'); return; }
    if (action === 'remove') {
      if (!await this.confirm('Remove encrypted agent key', `${this.state.config.network.toUpperCase()} · remove this browser’s encrypted agent record. This does not revoke authorization on Hyperliquid.`, false)) return;
      await this.perform(() => this.controller.removeAgent(), 'Encrypted agent removed');
      return;
    }
    if (action === 'forget') {
      if (!await this.confirm('Forget this device', 'Remove the encrypted agent key, remembered account/network, local order-attempt journal and session-only signer from this device. This does not cancel exchange orders, close positions or revoke Hyperliquid authorization.', false)) return;
      await this.perform(() => this.controller.forgetDevice(), 'Device trading data forgotten · exchange orders and positions were not changed');
    }
  }

  private async changeInactivityTimeout() {
    const minutes = Number(this.inactivityMinutes.value);
    if (!Number.isInteger(minutes) || minutes < MIN_INACTIVITY_MINUTES || minutes > MAX_INACTIVITY_MINUTES) {
      this.inactivityMinutes.setCustomValidity(`Use a whole number from ${MIN_INACTIVITY_MINUTES} to ${MAX_INACTIVITY_MINUTES} minutes`);
      this.inactivityMinutes.reportValidity(); return;
    }
    this.inactivityMinutes.setCustomValidity('');
    try { await this.controller.setInactivityMinutes(minutes); this.setMessage(`Agent inactivity lock set to ${minutes} minutes`); }
    catch (error) { this.setMessage(error instanceof Error ? error.message : 'Unable to update agent inactivity timeout'); }
  }

  private async confirm(title: string, summary: string, requiresSigning = true, word?:'TESTNET'|'MAINNET') {
    if (requiresSigning && this.state.executionDisabled) { this.setMessage('Real signing and exchange actions are disabled while diagnostic fixture mode is selected'); return false; }
    if (requiresSigning && (!this.state.vault.unlocked || !this.state.owner.owned || !this.state.snapshot.agentAuthorized)) { this.setMessage('Unlock an agent that is authorized by the selected principal before signing'); return false; }
    this.confirmTitle.textContent = title; this.confirmText.textContent = summary;this.confirmDialog.setAttribute('aria-label',title);
    this.confirmationWord=word??(requiresSigning&&this.state.config.network==='mainnet'?'MAINNET':'');
    this.confirmLabel.hidden=!this.confirmationWord;this.confirmGuard.value='';this.confirmGuard.placeholder=this.confirmationWord;
    this.confirmGuard.setAttribute('aria-label',`Type ${this.confirmationWord||'confirmation'} to confirm${this.confirmationWord==='MAINNET'?' a mainnet action':''}`);
    this.confirmLabel.firstChild!.textContent=`Type ${this.confirmationWord} to approve this action`;
    this.confirmGuard.required=Boolean(this.confirmationWord); this.syncConfirm(); this.confirmDialog.showModal();
    return new Promise<boolean>(resolve => {
      const settled = () => resolve(this.confirmDialog.returnValue === 'accept');
      this.confirmDialog.addEventListener('close', settled, { once: true });
    });
  }

  private confirmAllowed() { return !this.confirmationWord||this.confirmGuard.value.trim()===this.confirmationWord; }
  private syncConfirm() { this.confirmAccept.disabled = !this.confirmAllowed(); }
  private async perform<T>(operation: () => Promise<T>, success: string) {
    this.setMessage('Contacting Hyperliquid…');
    try { await operation(); this.setMessage(success); }
    catch (error) { this.setMessage(error instanceof Error ? error.message : 'Hyperliquid action failed'); }
  }
  private setMessage(value: string) { this.message.textContent = value;const note=this.leverageDialog?.querySelector<HTMLElement>('.hl-leverage-note');if(note&&this.leverageDialog?.open)note.textContent=value; }

  dispose() {
    if (this.dead) return; this.dead = true;
    this.releaseDraft?.();this.releaseTicket?.();this.draftControls?.dispose(); this.abort.abort(); this.release?.();
    if (this.confirmDialog.open) this.confirmDialog.close('cancel');
    if(this.settingsDialog?.open)this.settingsDialog.close();if(this.leverageDialog?.open)this.leverageDialog.close();
    this.element.remove();
  }
}
