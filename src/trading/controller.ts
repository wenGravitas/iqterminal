import Decimal from 'decimal.js';
import {LocalAccountClient} from './foundation/local-account-client';
import {prepareOrderModification,matchesReviewedOrder,validateOrderEditSource,type OrderEdit,type OrderModificationCommand} from './order-modification';
import {preparePositionReduction,type CloseAmount,type PositionCloseCommand} from './position-close';
import {prepareDraftExecution,prepareUnprotectedDraftExecution,type DraftExecutionReview,type UnprotectedDraftExecutionReview} from './draft-execution';
import {LocalReadClient,type LocalServiceProfile,type LocalIntent} from './foundation/local-read-client';
import {validateAccount} from './foundation/accounts';
import {OrderDraftStore, type DraftData} from './order-draft';
import {FoundationAccountClient} from './foundation/client';
import type {ExecutionAccount, BaseAsset, VenueOrder, Exposure} from './foundation/domain';
import {
  isEvmAddress, normalizeAddress, TRADING_DEFAULTS, TRADING_SNAPSHOT_KEY,
  type OrderAttempt, type OrderIntent, type TradingNetwork, type TradingSnapshot,
} from './model';
import type { TradingWorkerEvent, TradingWorkerRequest } from './protocol';
import { SigningOwner, type SigningLease } from './owner';

export interface TradingConfig {
  version: 1;
  network: TradingNetwork;
  principal: string;
  connected: boolean;
  inactivityMinutes: number;
}

export interface VaultState {
  address: string | null;
  unlocked: boolean;
  exists: boolean;
  legacyNeedsBinding: boolean;
  storageAvailable: boolean | null;
  sessionOnly: boolean;
  sessionOnlyAvailable: boolean;
  error: string | null;
}

export interface SigningOwnerState { owned: boolean; otherOwner: boolean; supported: boolean }

export interface TradingControllerState {
  localExecution:{submitting:boolean;reason:string|null;attempt:LocalIntent|null};
  localReadService:{allowUnprotectedEntries:boolean;profile:LocalServiceProfile;connected:boolean;loading:boolean;error:string|null};
  execution?: {authenticated?:boolean;account:ExecutionAccount;base:BaseAsset;loading:boolean;error:string|null;data:DraftData|null};
  config: TradingConfig;
  snapshot: TradingSnapshot;
  vault: VaultState;
  owner: SigningOwnerState;
  attempts: OrderAttempt[];
  busy: number;
  executionDisabled: boolean;
}

const ATTEMPT_LIMIT = 100;
const REQUEST_TIMEOUT_MS = 45_000;
export const FIXTURE_EXECUTION_DISABLED = 'Agent key handling and exchange actions are disabled while diagnostic fixture mode is selected';
const FIXTURE_BLOCKED_REQUESTS = new Set<TradingWorkerRequest['type']>([
  'vault-generate', 'vault-import', 'vault-session-generate', 'vault-session-import', 'vault-unlock',
  'submit-order', 'modify-order', 'cancel-order', 'set-leverage',
]);
export const DEFAULT_INACTIVITY_MINUTES = 15;
export const MIN_INACTIVITY_MINUTES = 1;
export const MAX_INACTIVITY_MINUTES = 120;
const EMPTY_SNAPSHOT = (network: TradingNetwork, principal: string): TradingSnapshot => ({
  network, principal, feedState: 'disconnected', lastMessageAt: 0, lastSnapshotAt: 0,
  accountValue: null, marginUsed: null, withdrawable: null, totalNotional: null,
  positions: [], orders: [], fills: [], midPrice: null, midPriceUpdatedAt: 0, markPrice: null, markPriceUpdatedAt: 0, szDecimals: null, btcAsset: null,
  agentAddress: null, agentAuthorized: false, agentValidUntil: null, error: null,
});

export function restoreTradingConfig(raw: string | null): TradingConfig {
  if (raw && raw.length <= 4_096) {
    try {
      const value = JSON.parse(raw) as Partial<TradingConfig>;
      if (value.version === 1 && (value.network === 'testnet' || value.network === 'mainnet')
        && typeof value.principal === 'string' && value.principal.length <= 64) {
        const principal = isEvmAddress(value.principal) ? normalizeAddress(value.principal) : '';
        const inactivityMinutes = Number.isInteger(value.inactivityMinutes)
          && value.inactivityMinutes! >= MIN_INACTIVITY_MINUTES && value.inactivityMinutes! <= MAX_INACTIVITY_MINUTES
          ? value.inactivityMinutes! : DEFAULT_INACTIVITY_MINUTES;
        return {
          version: 1, network: value.network, principal,
          connected: typeof value.connected === 'boolean' ? value.connected && !!principal : !!principal,
          inactivityMinutes,
        };
      }
    } catch { /* use safe defaults */ }
  }
  return { version: 1, network: TRADING_DEFAULTS.network, principal: '', connected: false, inactivityMinutes: DEFAULT_INACTIVITY_MINUTES };
}

function attemptStorageKey(network: TradingNetwork, principal: string) {
  return `${TRADING_SNAPSHOT_KEY}.attempts:${network}:${normalizeAddress(principal)}`;
}

function validAttempt(value: unknown, network: TradingNetwork, principal: string): value is OrderAttempt {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<OrderAttempt>;
  return item.network === network && typeof item.principal === 'string' && normalizeAddress(item.principal) === normalizeAddress(principal)
    && typeof item.cloid === 'string' && /^0x[0-9a-f]{32}$/.test(item.cloid)
    && item.intent !== undefined && ['buy', 'sell'].includes(item.intent.side)
    && typeof item.intent.size === 'string' && typeof item.intent.price === 'string'
    && typeof item.intent.reduceOnly === 'boolean' && ['Gtc', 'Ioc'].includes(item.intent.tif)
    && ['submitting', 'resting', 'partiallyFilled', 'filled', 'triggering', 'canceled', 'rejected', 'unknown'].includes(item.phase ?? '')
    && (item.filledSize === undefined || typeof item.filledSize === 'string' && item.filledSize.length <= 64)
    && (item.remainingSize === undefined || typeof item.remainingSize === 'string' && item.remainingSize.length <= 64)
    && typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
    && typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
    && typeof item.message === 'string' && item.message.length <= 300;
}

function restoreAttempts(network: TradingNetwork, principal: string): OrderAttempt[] {
  if (!principal) return [];
  try {
    const raw = localStorage.getItem(attemptStorageKey(network, principal));
    if (!raw || raw.length > 120_000) return [];
    const data: unknown = JSON.parse(raw);
    return Array.isArray(data) ? data.filter(item => validAttempt(item, network, principal)).slice(-ATTEMPT_LIMIT)
      .map(item => ({ ...item, filledSize: item.filledSize ?? '0', remainingSize: item.remainingSize ?? item.intent.size })) : [];
  } catch { return []; }
}

function safeOwnerState(owner: SigningOwner): SigningOwnerState { return owner.state; }

/** Owns the public account worker and serializes access to its in-memory signer. */
export class TradingController {
  readonly draft = new OrderDraftStore();
  private localRead=new LocalReadClient();
  private localReadGeneration=0;
  private localReadLoading=false;private localReadError:string|null=null;
  get localReadAccounts(){return this.localRead.accounts;}
  private installedAccountClient?:LocalAccountClient;
  get installedAccounts(){return this.installedAccountClient??=new LocalAccountClient();}
  connectInstalledAccounts(){return this.connectReadTransport(()=>this.localRead.connectPaired(this.installedAccounts));}
  connectLocalRead(token:string,profile:LocalServiceProfile='mainnet-read-only'){return this.connectReadTransport(()=>this.localRead.connect(token,profile));}
  private async connectReadTransport(connect:()=>ReturnType<LocalReadClient['connect']>){
    if(this.localReadLoading)throw Error('Local connection already in progress');
    this.disconnectLocalRead();
    const generation=++this.localReadGeneration;this.localReadLoading=true;this.localReadError=null;this.publish();
    try{const accounts=await connect();if(this.dead||generation!==this.localReadGeneration)throw Error('Local account connection changed');if(this.executionValue)await this.refreshExecution();if(generation!==this.localReadGeneration)throw Error('Local account connection changed');this.localRead.watchInvalidations(()=>{void this.refreshLocalInvalidation(generation);});return accounts;}
    catch(error){if(!this.dead&&generation===this.localReadGeneration)this.localReadError=error instanceof Error?error.message:'Local service unavailable';throw error;}
    finally{this.localReadLoading=false;this.publish();}
  }
  private async refreshLocalInvalidation(session:number){
    if(this.dead||session!==this.localReadGeneration||!this.localRead.connected)return;
    const selected=this.executionValue,generation=this.draft.state.generation;
    try{
      await this.localRead.refresh();
      if(this.dead||session!==this.localReadGeneration||selected!==this.executionValue)return;
      this.localReadError=null;
      if(selected?.data){
        const entry=this.localRead.find(selected.account);if(!entry)throw Error('Selected local account is unavailable');
        if(entry.snapshot.asOf<selected.data.snapshot.asOf)return;
        const snapshot=structuredClone(entry.snapshot);
        if(snapshot.historyCoverage?.error){snapshot.fills=selected.data.snapshot.fills;snapshot.orderHistory=selected.data.snapshot.orderHistory;}
        const data={...selected.data,snapshot,entryControl:this.localRead.entryControl(selected.account,selected.data.spec.marketId)};
        if(this.draft.updateData(generation,data)){selected.data=data;selected.authenticated=true;selected.error=null;}
      }
      this.publish();
    }catch(error){if(!this.dead&&session===this.localReadGeneration&&selected===this.executionValue){this.localReadError=error instanceof Error?error.message:'Account stream reconciliation unavailable';if(selected?.data){selected.authenticated=false;selected.error=this.localReadError;selected.data={...selected.data,snapshot:{...selected.data.snapshot,ordersComplete:false}};this.draft.updateData(generation,selected.data);}this.publish();}}
  }
  disconnectLocalRead(){this.localReadGeneration++;this.localRead.disconnect();this.localReadError=null;const selected=this.executionValue;if(selected?.authenticated&&selected.data){selected.authenticated=false;selected.error='Local authenticated reads disconnected; showing last observed state';selected.data={...selected.data,snapshot:{...selected.data.snapshot,ordersComplete:false}};this.draft.updateData(this.draft.state.generation,selected.data);}this.publish();}

  private executionReview?:{value:DraftExecutionReview|UnprotectedDraftExecutionReview;session:number};
  get localEntryReason():string|null {
    const selected=this.executionValue,draft=this.draft.state;
    if(this.fixtureMode)return 'Signing is disabled in diagnostic fixture mode';
    if(!selected||selected.account.identity.venue!=='lighter'||selected.account.environment!=='testnet')return 'Mainnet execution remains locked';
    if(!selected.authenticated||!this.localRead.connected||this.localRead.profile!=='testnet')return 'Connect the authenticated Lighter testnet service';
    if(this.localRead.submitting)return 'An execution request is in progress';
    if(this.localRead.activeIntent(selected.account,selected.base))return 'An entry attempt exists; reconcile it before another entry';
    const entry=this.localRead.find(selected.account),market=draft.instrument?.marketId;
    if(!entry||Date.now()-entry.verification.verifiedAt>30_000||entry.verification.verifiedAt>Date.now()||entry.verification.validUntil!==0&&entry.verification.validUntil*1000<=Date.now())return 'Refresh authenticated key verification';
    if(market===undefined||(entry.verification.marketIds.length||entry.verification.series.length)&&!entry.verification.marketIds.includes(market))return 'Native market permission is not verified';
    if(!draft.stop.enabled&&!this.localRead.allowUnprotectedEntries)return 'This testnet service requires a native stop; unprotected policy is disabled';
    try{this.prepareEntry('ticket-preview');return null;}catch(error){return error instanceof Error?error.message:'Execution preview unavailable';}
  }
  private prepareEntry(id:string){return this.draft.state.stop.enabled?prepareDraftExecution(this.draft.state,this.draft.data,id):prepareUnprotectedDraftExecution(this.draft.state,this.draft.data,id,this.localRead.allowUnprotectedEntries);}
  prepareExecutionReview(){
    const reason=this.localEntryReason;if(reason)throw Error(reason);
    const value=this.prepareEntry(`ticket-${crypto.randomUUID()}`);
    this.executionReview={value:structuredClone(value),session:this.localReadGeneration};return structuredClone(value);
  }
  async submitExecutionReview(id:string){
    const prepared=this.executionReview,draft=this.draft.state;
    if(!prepared||prepared.value.command.idempotencyKey!==id||prepared.session!==this.localReadGeneration||prepared.value.generation!==draft.generation||prepared.value.revision!==draft.revision)throw Error('Draft or account changed; review again');
    const reason=this.localEntryReason;if(reason)throw Error(reason);
    const terms='entryAuthorization' in prepared.value.command?prepared.value.command.entryAuthorization:prepared.value.command.plan;
    if(terms.createdAt+terms.maxDelayMs<=Date.now())throw Error('Order review expired; review again');
    this.executionReview=undefined;
    const request=this.localRead.submitTestnet(prepared.value.command);this.publish();
    try{return await request;}finally{this.publish();void this.refreshExecution();}
  }
  async reconcileExecutionAttempt(){
    const selected=this.executionValue;if(this.fixtureMode||!selected)throw Error('Reconciliation is unavailable');
    const attempt=this.localRead.activeIntent(selected.account,selected.base);if(!attempt)throw Error('No unresolved entry attempt');
    const request=this.localRead.reconcileTestnet(attempt);this.publish();try{return await request;}finally{this.publish();void this.refreshExecution();}
  }
  private closeReview?:{command:PositionCloseCommand;generation:number;session:number};
  reductionAttempt(position:Exposure){return this.executionValue&&position.nativeMarketId!==undefined?this.localRead.reductionAttempt(this.executionValue.account,position.nativeMarketId):undefined;}
  reductionReason(position:Exposure):string|null {
    const selected=this.executionValue,entry=selected&&this.localRead.find(selected.account),now=Date.now();
    if(this.fixtureMode)return 'Signing is disabled in diagnostic fixture mode';
    if(!selected?.authenticated||selected.account.environment!=='testnet'||this.localRead.profile!=='testnet'||!entry)return 'Connect this Lighter testnet account';
    if(this.localRead.submitting)return 'An execution request is in progress';
    if(now<entry.verification.verifiedAt||now-entry.verification.verifiedAt>30000||entry.verification.validUntil!==0&&entry.verification.validUntil*1000<=now)return 'Refresh authenticated key verification';
    if(position.nativeMarketId!==selected.data?.spec.marketId||position.symbol!==selected.base)return 'Select this native perpetual in the trading panel';
    if((entry.verification.marketIds.length||entry.verification.series.length)&&!entry.verification.marketIds.includes(position.nativeMarketId!))return 'Native market permission is not verified';
    if(this.reductionAttempt(position))return 'A close attempt exists; check its status';
    try{preparePositionReduction(selected.account,this.draft.data!,position,{percent:100},this.draft.state.slippageBps,'close-preview');return null;}catch(error){return error instanceof Error?error.message:'Close unavailable';}
  }
  prepareReduction(position:Exposure,amount:CloseAmount){
    const reason=this.reductionReason(position);if(reason)throw Error(reason);
    const command=preparePositionReduction(this.executionValue!.account,this.draft.data!,position,amount,this.draft.state.slippageBps,`close-${crypto.randomUUID()}`);
    this.closeReview={command:structuredClone(command),generation:this.draft.state.generation,session:this.localReadGeneration};return structuredClone(command);
  }
  async submitReduction(id:string){
    const review=this.closeReview;this.closeReview=undefined;
    if(!review||review.command.idempotencyKey!==id||review.generation!==this.draft.state.generation||review.session!==this.localReadGeneration)throw Error('Execution account or session changed; review again');
    const position=this.draft.data?.snapshot.positions.find(p=>p.nativeMarketId===review.command.nativeMarketId&&p.productKind==='perp');
    if(!position||position.size!==review.command.reviewedPositionSize)throw Error('Position changed; review again');
    const reason=this.reductionReason(position);if(reason)throw Error(reason);
    if(review.command.plan.createdAt+review.command.plan.maxDelayMs<=Date.now())throw Error('Close review expired');
    const request=this.localRead.closeTestnet(review.command);this.publish();try{return await request;}finally{this.publish();void this.refreshExecution();}
  }
  async reconcileReduction(position:Exposure){
    if(this.fixtureMode)throw Error('Diagnostic execution is disabled');
    const attempt=this.reductionAttempt(position);if(!attempt)throw Error('No unresolved close attempt');
    const request=this.localRead.reconcileTestnet(attempt);this.publish();try{return await request;}finally{this.publish();void this.refreshExecution();}
  }
  private modificationReview?:{command:OrderModificationCommand;generation:number;session:number;revision:number};
  modificationAttempt(order:VenueOrder){return this.executionValue?this.localRead.modificationAttempt(this.executionValue.account,order.orderId):undefined;}
  orderEditReason(order:VenueOrder):string|null {
    const selected=this.executionValue;
    if(!selected?.authenticated||!selected.data)return 'Connect authenticated working-order reads to preview edits';
    if(this.localRead.submitting||this.modificationAttempt(order)||this.cancellationAttempt(order))return 'An order action is unresolved; check its status';
    const draft=this.draft.state.orderEdit,original=draft?.order.orderId===order.orderId&&draft.order.nativeMarketId===order.nativeMarketId?draft.order:order;
    try{validateOrderEditSource(selected.account,selected.data,original);return null;}catch(error){return error instanceof Error?error.message:'Edit preview unavailable';}
  }
  modificationReason(order:VenueOrder):string|null {
    const reason=this.cancellationReason(order);if(reason)return reason;
    if(this.modificationAttempt(order))return 'An edit is unresolved; check its status';
    const selected=this.executionValue!,entry=this.localRead.find(selected.account)!;
    if((entry.verification.marketIds.length||entry.verification.series.length)&&!entry.verification.marketIds.includes(order.nativeMarketId!))return 'Native market permission is not verified';
    try{const position=selected.data?.snapshot.positions.find(p=>p.nativeMarketId===order.nativeMarketId&&p.productKind==='perp');const size=new Decimal(position?.size??order.size).abs().toFixed();prepareOrderModification(selected.account,selected.data!,order,{size,price:order.price,triggerPrice:order.triggerPrice},'modify-preview');return null;}catch(error){return error instanceof Error?error.message:'Edit unavailable';}
  }
  prepareModification(order:VenueOrder,edit:OrderEdit){
    const reason=this.modificationReason(order);if(reason)throw Error(reason);
    const draft=this.draft.state.orderEdit,original=draft?.order.orderId===order.orderId&&draft.order.nativeMarketId===order.nativeMarketId?draft.order:order;
    const command=prepareOrderModification(this.executionValue!.account,this.executionValue!.data!,original,edit,`modify-${crypto.randomUUID()}`);
    this.modificationReview={command:structuredClone(command),generation:this.draft.state.generation,session:this.localReadGeneration,revision:this.draft.state.revision};return structuredClone(command);
  }
  async submitModification(id:string){
    const review=this.modificationReview;this.modificationReview=undefined;
    if(!review||review.command.idempotencyKey!==id||review.generation!==this.draft.state.generation||review.session!==this.localReadGeneration||review.revision!==this.draft.state.revision)throw Error('Execution account, edit or session changed; review again');
    const order=this.executionValue?.data?.snapshot.orders.find(o=>o.orderId===review.command.orderId&&o.nativeMarketId===review.command.nativeMarketId);
    if(!order||!matchesReviewedOrder(review.command.reviewedOrder,order))throw Error('Order changed; review again');
    const reason=this.modificationReason(order);if(reason)throw Error(reason);
    if(review.command.plan.createdAt+review.command.plan.maxDelayMs<=Date.now())throw Error('Edit review expired');
    const position=this.executionValue!.data!.snapshot.positions.find(p=>p.nativeMarketId===order.nativeMarketId&&p.productKind==='perp');
    if((position?.size??'0')!==review.command.reviewedPositionSize)throw Error('Position changed; review again');
    const request=this.localRead.modifyTestnet(review.command);this.publish();try{return await request;}finally{this.publish();void this.refreshExecution();}
  }
  async reconcileModification(order:VenueOrder){
    if(this.fixtureMode)throw Error('Diagnostic execution is disabled');
    const attempt=this.modificationAttempt(order);if(!attempt)throw Error('No unresolved edit');
    const generation=this.draft.state.generation,request=this.localRead.reconcileTestnet(attempt);this.publish();try{const result=await request;const edit=this.draft.state.orderEdit;if((result.modificationObserved||result.orderTerminal)&&generation===this.draft.state.generation&&edit?.order.orderId===order.orderId&&edit.order.nativeMarketId===order.nativeMarketId)this.draft.discardOrderEdit();return result;}finally{this.publish();void this.refreshExecution();}
  }
  cancellationReason(order:VenueOrder):string|null {
    const selected=this.executionValue;
    if(this.fixtureMode)return 'Signing is disabled in diagnostic fixture mode';
    if(!selected||selected.account.environment!=='testnet'||selected.account.identity.venue!=='lighter'||!selected.authenticated||!this.localRead.connected||this.localRead.profile!=='testnet')return 'Connect this Lighter testnet account';
    if(this.localRead.submitting)return 'An execution request is in progress';
    const snapshot=selected.data?.snapshot,now=Date.now();
    const verification=this.localRead.find(selected.account)?.verification;if(!verification||verification.verifiedAt>now||now-verification.verifiedAt>30000||verification.validUntil!==0&&verification.validUntil*1000<=now)return 'Refresh authenticated key verification';
    if(!snapshot?.ordersComplete||now<snapshot.asOf||now-snapshot.asOf>15000)return 'Refresh authenticated working orders';
    if(order.accountId!==selected.account.id||order.productKind!=='perp'||!['BTC','ETH'].includes(order.symbol)||!Number.isSafeInteger(order.nativeMarketId)||!/^\d{1,19}$/.test(order.orderId)||BigInt(order.orderId)>9223372036854775807n)return 'Unsupported native cancellation identity';
    if(!snapshot.orders.some(o=>o.orderId===order.orderId&&o.nativeMarketId===order.nativeMarketId&&o.productKind===order.productKind))return 'Order is no longer in the authenticated snapshot';
    return this.localRead.orderAttempt(selected.account,order.orderId)?'Cancellation already attempted; check its status':null;
  }
  cancellationAttempt(order:VenueOrder){return this.executionValue?this.localRead.orderAttempt(this.executionValue.account,order.orderId):undefined;}
  prepareCancellation(order:VenueOrder){
    const reason=this.cancellationReason(order);if(reason)throw Error(reason);
    return {account:structuredClone(this.executionValue!.account),order:structuredClone(order),generation:this.draft.state.generation,session:this.localReadGeneration,id:`cancel-${crypto.randomUUID()}`};
  }
  async cancelReviewedOrder(review:ReturnType<TradingController['prepareCancellation']>){
    if(review.generation!==this.draft.state.generation||review.session!==this.localReadGeneration)throw Error('Execution account or session changed; review cancellation again');
    const reason=this.cancellationReason(review.order);if(reason)throw Error(reason);
    const request=this.localRead.cancelTestnet(this.executionValue!.account,review.order,review.id);this.publish();try{return await request;}finally{this.publish();void this.refreshExecution();}
  }
  async reconcileCancellation(order:VenueOrder){
    if(this.fixtureMode)throw Error('Reconciliation is disabled in diagnostic fixture mode');
    const attempt=this.cancellationAttempt(order);if(!attempt)throw Error('No cancellation attempt');
    const request=this.localRead.reconcileTestnet(attempt);this.publish();try{return await request;}finally{this.publish();void this.refreshExecution();}
  }
  private executionClient = new FoundationAccountClient();
  private executionValue: TradingControllerState['execution'];
  private executionFreshness?:ReturnType<typeof setInterval>;
  private executionTimer?: ReturnType<typeof setTimeout>;
  private executionRead = false;
  private executionQuoteRelease:(()=>void)|undefined;
  private ticketConsumers = 0;
  get ticketActive(){return this.ticketConsumers > 0;}
  private quoteConsumers=0;
  retainExecutionQuotes(){
    this.quoteConsumers++;if(this.executionValue)void this.refreshExecution();let released=false;
    return()=>{if(released)return;released=true;this.quoteConsumers=Math.max(0,this.quoteConsumers-1);
      if(!this.quoteConsumers){this.executionQuoteRelease?.();this.executionQuoteRelease=undefined;const data=this.draft.data;if(data)this.draft.updateQuote(this.draft.state.generation,data.spec.marketId,{...data.quote,asOf:0});}
    };
  }
  retainTicket(){
    this.ticketConsumers++;const release=this.retainExecutionQuotes();this.publish();let released=false;
    return()=>{if(released)return;released=true;this.ticketConsumers=Math.max(0,this.ticketConsumers-1);release();this.publish();};
  }
  async selectExecution(account:ExecutionAccount|null,base:BaseAsset='BTC'){
    if(this.dead)throw Error('Trading controller is disposed');
    if(!['BTC','ETH'].includes(base))throw Error('Select a supported execution perpetual');
    if(account){validateAccount(account);if(account.mode!=='read-only')throw Error('Practice accounts cannot become live execution accounts');}
    clearTimeout(this.executionTimer);clearInterval(this.executionFreshness);this.executionQuoteRelease?.();this.executionQuoteRelease=undefined;this.executionClient.dispose();this.executionClient=new FoundationAccountClient();this.executionRead=false;
    const generation=this.draft.select(account,base);
    this.executionValue=account?{account:structuredClone(account),base,loading:true,error:null,data:null}:undefined;
    this.publish();
    if(!account)return;
    this.executionFreshness=setInterval(()=>this.draft.refresh(),1000);
    // Lock the incumbent signer before a different execution identity is shown.
    await this.lock();
    if(this.dead||this.draft.state.generation!==generation)return;
    await this.refreshExecution();
  }
  private async refreshExecution(){
    if(!this.executionValue||this.executionRead||this.dead)return;
    clearTimeout(this.executionTimer);
    const selected=this.executionValue,generation=this.draft.state.generation;
    this.executionRead=true;selected.loading=true;this.publish();
    try{
      const useLocal=this.localRead.connected&&Boolean(this.localRead.find(selected.account));
      const [read]=await Promise.all([this.executionClient.read(selected.account,selected.base),useLocal?this.localRead.refresh():Promise.resolve()]);
      const data:DraftData=read;
      if(useLocal){const entry=this.localRead.find(selected.account);if(!entry)throw Error('Selected account is no longer verified by the local service');data.snapshot=structuredClone(entry.snapshot);if(data.snapshot.historyCoverage?.error&&selected.data){data.snapshot.fills=selected.data.snapshot.fills;data.snapshot.orderHistory=selected.data.snapshot.orderHistory;}}
      else if(selected.data){data.snapshot.orders=selected.data.snapshot.orders;data.snapshot.fills=selected.data.snapshot.fills;data.snapshot.orderHistory=selected.data.snapshot.orderHistory;data.snapshot.historyCoverage={fillsMore:true,ordersMore:true,asOf:selected.data.snapshot.historyCoverage?.asOf??0,error:'Authenticated history is disconnected; showing last observed rows'};}
      data.entryControl=useLocal?this.localRead.entryControl(selected.account,data.spec.marketId):undefined;
      selected.authenticated=useLocal;
      if(this.dead||this.executionValue!==selected)return;
      // Once streaming owns BBO, an older REST read cannot refresh or overwrite it.
      if(this.executionQuoteRelease&&this.draft.data)data.quote=this.draft.data.quote;
      if(!this.draft.updateData(generation,data))return;
      selected.data=data;selected.error=null;
      if(selected.account.identity.venue==='lighter'&&this.quoteConsumers>0&&!this.executionQuoteRelease){
        this.draft.updateQuote(generation,data.spec.marketId,{...data.quote,asOf:0});
        this.executionQuoteRelease=this.executionClient.watchLighterQuote(selected.account.environment,data.spec.marketId,update=>{
          if(this.dead||this.executionValue!==selected||!this.draft.data)return;
          if(update.terminal){this.executionQuoteRelease?.();this.executionQuoteRelease=undefined;}
          const prior=this.draft.data.quote;
          const quote=update.quote?{...prior,bid:update.quote.bid,ask:update.quote.ask,asOf:update.quote.asOf}:{...prior,asOf:0};
          if(this.draft.updateQuote(generation,update.marketId,quote))selected.data=this.draft.data;
        });
      }
    }catch(error){if(this.executionValue===selected){selected.error=error instanceof Error?error.message:'Execution account unavailable';selected.authenticated=false;if(selected.data){selected.data={...selected.data,snapshot:{...selected.data.snapshot,ordersComplete:false}};this.draft.updateData(generation,selected.data);}}}
    finally{
      if(this.executionValue===selected&&!this.dead){selected.loading=false;this.executionRead=false;this.publish();this.executionTimer=setTimeout(()=>void this.refreshExecution(),12_000);}
    }
  }
  private worker: Worker | null = null;
  private readonly workerFactory: () => Worker;
  private readonly owner: SigningOwner;
  private readonly fixtureMode: boolean;
  private readonly listeners = new Set<(state: TradingControllerState) => void>();
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private nextId = 0;
  private dead = false;
  private configValue: TradingConfig;
  private snapshotValue: TradingSnapshot;
  private vaultValue: VaultState = { address: null, unlocked: false, exists: false, legacyNeedsBinding: false, storageAvailable: null, sessionOnly: false, sessionOnlyAvailable: false, error: null };
  private ownerValue: SigningOwnerState;
  private attemptsValue: OrderAttempt[];
  private busyValue = 0;
  private ownerLease: SigningLease | null = null;
  private ownerActionGeneration = 0;
  private ownerTransitionBusy = false;
  private pendingLegacyBinding: { token: string; network: TradingNetwork; principal: string; address: string; generation: number } | null = null;
  readonly ready: Promise<unknown>;

  constructor(options: { workerFactory?: () => Worker; owner?: SigningOwner; fixtureMode?: boolean } = {}) {
    this.fixtureMode = options.fixtureMode === true;
    let savedConfig: string | null = null;
    try { savedConfig = localStorage.getItem(TRADING_SNAPSHOT_KEY); } catch { /* Denied browser storage starts disconnected; never infer an account. */ }
    this.configValue = restoreTradingConfig(savedConfig);
    this.snapshotValue = EMPTY_SNAPSHOT(this.configValue.network, this.configValue.principal);
    this.attemptsValue = restoreAttempts(this.configValue.network, this.configValue.principal);
    this.owner = options.owner ?? new SigningOwner();
    this.ownerValue = safeOwnerState(this.owner);
    this.workerFactory = options.workerFactory ?? (() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'hyperliquid-trading' }));
    this.owner.subscribe((owned, otherOwner) => {
      this.ownerValue = { ...safeOwnerState(this.owner), owned, otherOwner };
      this.publish();
    });
    // A remembered principal needs public state restored immediately. A fresh
    // workspace does not need to download the trading SDK worker until the
    // user connects or opens a vault action.
    this.ready = this.configValue.connected && this.configValue.principal ? this.configureWorker() : Promise.resolve(undefined);
  }

  get state(): TradingControllerState {
    return {
      localExecution:{submitting:this.localRead.submitting,reason:this.localEntryReason,attempt:this.executionValue?this.localRead.activeIntent(this.executionValue.account,this.executionValue.base)??null:null},localReadService:{allowUnprotectedEntries:this.localRead.allowUnprotectedEntries,profile:this.localRead.profile,connected:this.localRead.connected,loading:this.localReadLoading,error:this.localReadError},execution: this.executionValue, config: { ...this.configValue }, snapshot: this.snapshotValue, vault: { ...this.vaultValue },
      owner: { ...this.ownerValue }, attempts: [...this.attemptsValue], busy: this.busyValue + Number(this.ownerTransitionBusy),
      executionDisabled: this.fixtureMode,
    };
  }

  subscribe(listener: (state: TradingControllerState) => void, signal?: AbortSignal) {
    this.listeners.add(listener); listener(this.state);
    signal?.addEventListener('abort', () => this.listeners.delete(listener), { once: true });
    return () => this.listeners.delete(listener);
  }

  async setConfig(network: TradingNetwork, principal: string) {
    const normalized = isEvmAddress(principal) ? normalizeAddress(principal) : '';
    if (network === this.configValue.network && normalized === this.configValue.principal && this.configValue.connected) return;
    await this.lock().catch(() => {});
    this.configValue = { ...this.configValue, version: 1, network, principal: normalized, connected: Boolean(normalized) };
    this.snapshotValue = EMPTY_SNAPSHOT(network, normalized);
    this.vaultValue = { ...this.vaultValue, address: null, unlocked: false, exists: false, legacyNeedsBinding: false,
      sessionOnly: false, error: null };
    this.attemptsValue = restoreAttempts(network, normalized);
    try { localStorage.setItem(TRADING_SNAPSHOT_KEY, JSON.stringify(this.configValue)); }
    catch { this.vaultValue = { ...this.vaultValue, error: 'Account settings are session-only because browser storage is unavailable' }; }
    this.publish();
    await this.configureWorker();
  }

  async disconnect() {
    if (!this.configValue.connected) return;
    await this.lock().catch(() => {});
    this.configValue = { ...this.configValue, connected: false };
    this.snapshotValue = EMPTY_SNAPSHOT(this.configValue.network, '');
    this.vaultValue = { ...this.vaultValue, address: null, unlocked: false, exists: false, legacyNeedsBinding: false,
      sessionOnly: false, error: null };
    try { localStorage.setItem(TRADING_SNAPSHOT_KEY, JSON.stringify(this.configValue)); }
    catch { this.vaultValue = { ...this.vaultValue, error: 'Disconnect is session-only because browser storage is unavailable' }; }
    this.publish();
    await this.configureWorker();
  }

  async forgetDevice() {
    await this.lock().catch(() => {});
    await this.request('vault-forget');
    const prefix = `${TRADING_SNAPSHOT_KEY}.attempts:`;
    try {
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index);
        if (key === TRADING_SNAPSHOT_KEY || key?.startsWith(prefix)) localStorage.removeItem(key);
      }
    } catch { /* an unavailable browser store is already session-only */ }
    this.configValue = { version: 1, network: TRADING_DEFAULTS.network, principal: '', connected: false, inactivityMinutes: DEFAULT_INACTIVITY_MINUTES };
    this.snapshotValue = EMPTY_SNAPSHOT(this.configValue.network, '');
    this.attemptsValue = [];
    this.vaultValue = {
      address: null, exists: false, unlocked: false, sessionOnly: false,
      legacyNeedsBinding: false,
      storageAvailable: this.vaultValue.storageAvailable,
      sessionOnlyAvailable: this.vaultValue.sessionOnlyAvailable,
      error: this.vaultValue.storageAvailable === false ? 'Encrypted key was session-only and has been discarded' : null,
    };
    this.publish();
    if (this.worker) await this.configureWorker();
  }

  async setInactivityMinutes(value: number) {
    if (!Number.isInteger(value) || value < MIN_INACTIVITY_MINUTES || value > MAX_INACTIVITY_MINUTES) {
      throw new RangeError(`Lock timeout must be ${MIN_INACTIVITY_MINUTES}–${MAX_INACTIVITY_MINUTES} minutes`);
    }
    if (this.configValue.inactivityMinutes === value) return;
    this.configValue = { ...this.configValue, inactivityMinutes: value };
    try { localStorage.setItem(TRADING_SNAPSHOT_KEY, JSON.stringify(this.configValue)); }
    catch { this.vaultValue = { ...this.vaultValue, error: 'Lock timeout is session-only because browser storage is unavailable' }; }
    this.publish(); this.activity();
    if (this.worker) await this.request('set-inactivity-timeout', { minutes: value });
  }

  refresh() { return this.executionValue ? this.refreshExecution() : this.request('refresh'); }
  generateAgent(passphrase: string) { return this.request('vault-generate', { passphrase }); }
  importAgent(privateKey: string, passphrase: string) { return this.request('vault-import', { privateKey, passphrase }); }
  async removeAgent() { await this.lock(); return this.request('vault-remove'); }

  async generateSessionAgent() { return this.sessionAgentRequest('vault-session-generate'); }
  async importSessionAgent(privateKey: string) { return this.sessionAgentRequest('vault-session-import', { privateKey }); }

  private beginOwnerTransition() {
    if (this.ownerTransitionBusy) throw new Error('Another agent vault action is already in progress');
    this.ownerTransitionBusy = true;
    const generation = ++this.ownerActionGeneration;
    this.publish();
    return generation;
  }

  private assertOwnerTransitionCurrent(generation: number) {
    if (this.dead || generation !== this.ownerActionGeneration) throw new Error('Agent action was canceled because the selected account or lock state changed');
  }

  private finishOwnerTransition(generation: number) {
    if (generation !== this.ownerActionGeneration) return;
    this.ownerTransitionBusy = false;
    this.publish();
  }

  private async releaseOwnerLease(lease: SigningLease | null | undefined) {
    if (!lease) { await this.owner.release(); return; }
    if (this.ownerLease?.id === lease.id) this.ownerLease = null;
    await this.owner.release(lease);
  }

  private async sessionAgentRequest(type: 'vault-session-generate' | 'vault-session-import', fields: Record<string, unknown> = {}) {
    if (this.fixtureMode) throw new Error(FIXTURE_EXECUTION_DISABLED);
    if (!this.configValue.connected || !this.configValue.principal) throw new Error('Connect an account before creating a session-only agent');
    if (this.vaultValue.storageAvailable !== false || !this.vaultValue.sessionOnlyAvailable) throw new Error('Session-only mode is available only when IndexedDB is unavailable and secure signing is supported');
    const generation = this.beginOwnerTransition();
    let lease: SigningLease | null = null;
    try {
      lease = await this.owner.acquire();
      this.assertOwnerTransitionCurrent(generation);
      if (!lease) throw new Error('Another tab owns the signing session; lock it there before continuing');
      this.ownerLease = lease;
      const value = await this.request(type, fields);
      this.assertOwnerTransitionCurrent(generation);
      return value;
    } catch (error) {
      if (lease) await this.releaseOwnerLease(lease);
      throw error;
    } finally { this.finishOwnerTransition(generation); }
  }

  async unlock(passphrase: string) {
    if (this.fixtureMode) throw new Error(FIXTURE_EXECUTION_DISABLED);
    if (!this.configValue.connected || !this.configValue.principal) throw new Error('Connect a principal address before unlocking the agent');
    const generation = this.beginOwnerTransition();
    let lease: SigningLease | null = null;
    try {
      lease = await this.owner.acquire();
      this.assertOwnerTransitionCurrent(generation);
      if (!lease) throw new Error('Another tab owns the signing session; lock it there before unlocking here');
      this.ownerLease = lease;
      const value = await this.request('vault-unlock', { passphrase });
      this.assertOwnerTransitionCurrent(generation);
      if (value && typeof value === 'object' && (value as Record<string, unknown>).legacyBindingRequired === true) {
        const prompt = value as Record<string, unknown>;
        const network = prompt.network, principal = prompt.principal, address = prompt.address, token = prompt.token;
        if ((network !== 'mainnet' && network !== 'testnet') || typeof principal !== 'string' || typeof address !== 'string'
          || typeof token !== 'string' || normalizeAddress(principal) !== normalizeAddress(this.configValue.principal)
          || network !== this.configValue.network) throw new Error('Legacy key binding response does not match the selected account');
        this.pendingLegacyBinding = { token, network, principal: normalizeAddress(principal), address, generation };
        this.publish();
      }
      return value;
    } catch (error) {
      if (lease) await this.releaseOwnerLease(lease);
      throw error;
    } finally { this.finishOwnerTransition(generation); }
  }

  async bindLegacyAgent(token: string) {
    const pending = this.pendingLegacyBinding;
    if (!pending || pending.token !== token) throw new Error('Legacy key binding expired; unlock it again');
    if (pending.network !== this.configValue.network || pending.principal !== normalizeAddress(this.configValue.principal)) {
      throw new Error('Selected account changed before legacy key binding; no key was moved');
    }
    if (pending.generation !== this.ownerActionGeneration || !this.ownerLease || !this.owner.state.owned) {
      throw new Error('Signing ownership changed before legacy key binding; unlock again');
    }
    if (this.ownerTransitionBusy) throw new Error('Another agent vault action is already in progress');
    const generation = pending.generation;
    this.ownerTransitionBusy = true; this.publish();
    try {
      const value = await this.request('vault-bind-legacy', { token, network: pending.network, principal: pending.principal });
      this.assertOwnerTransitionCurrent(generation);
      this.pendingLegacyBinding = null;
      return value;
    } catch (error) {
      if (generation === this.ownerActionGeneration) {
        this.pendingLegacyBinding = null;
        const lease = this.ownerLease; this.ownerLease = null;
        if (lease) await this.owner.release(lease);
      }
      throw error;
    } finally { this.finishOwnerTransition(generation); }
  }

  async cancelLegacyBinding(token: string) {
    const pending = this.pendingLegacyBinding;
    if (!pending) return;
    if (pending.token !== token) throw new Error('Legacy key binding token does not match the pending confirmation');
    if (this.ownerTransitionBusy) throw new Error('Another agent vault action is already in progress');
    const generation = ++this.ownerActionGeneration;
    this.ownerTransitionBusy = true; this.pendingLegacyBinding = null; this.publish();
    const lease = this.ownerLease; this.ownerLease = null;
    try { await this.request('vault-cancel-legacy-binding', { token }); }
    finally {
      if (lease) await this.owner.release(lease); else await this.owner.release();
      this.finishOwnerTransition(generation);
    }
  }

  async lock() {
    const generation = ++this.ownerActionGeneration;
    this.ownerTransitionBusy = true; this.pendingLegacyBinding = null; this.publish();
    const lease = this.ownerLease; this.ownerLease = null;
    if (this.dead) {
      if (lease) await this.owner.release(lease); else await this.owner.release();
      this.finishOwnerTransition(generation); return;
    }
    try { await this.request('vault-lock'); }
    finally {
      if (lease) await this.owner.release(lease); else await this.owner.release();
      this.finishOwnerTransition(generation);
    }
  }

  async submit(intent: OrderIntent, options: { kind?: 'limit' | 'market' | 'takeProfit' | 'stopLoss'; triggerPrice?: string; slippageBps?: number } = {}) {
    return this.request('submit-order', { intent, ...options });
  }
  modify(orderId: number, price: string, size: string) { return this.request('modify-order', { orderId, price, size }); }
  cancel(orderId: number) { return this.request('cancel-order', { orderId }); }
  setLeverage(leverage: number, isCross: boolean) { return this.request('set-leverage', { leverage, isCross }); }
  reconcileAttempt(attempt: OrderAttempt) { return this.request('order-status', { cloid: attempt.cloid, attempt }); }
  activity() { this.worker?.postMessage({ type: 'activity' } satisfies TradingWorkerRequest); }

  dispose() {
    clearTimeout(this.executionTimer);clearInterval(this.executionFreshness);this.executionQuoteRelease?.();this.executionQuoteRelease=undefined;this.executionClient.dispose();this.localRead.disconnect();this.installedAccountClient?.dispose();this.draft.select(null);
    if (this.dead) return;
    this.dead = true;
    if (this.worker) {
      this.worker.removeEventListener('message', this.onMessage as EventListener);
      this.worker.removeEventListener('error', this.onWorkerError as EventListener);
      this.worker.postMessage({ type: 'dispose' } satisfies TradingWorkerRequest);
      this.worker.terminate();
      this.worker = null;
    }
    this.owner.dispose();
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer); pending.reject(new Error('Trading worker was closed')); this.pending.delete(id);
    }
    this.listeners.clear();
  }

  private async configureWorker() {
    const restoredAttempts = this.attemptsValue.map(attempt => attempt.phase === 'submitting'
      ? { ...attempt, phase: 'unknown' as const, updatedAt: Date.now(), message: 'The previous browser session ended during submission. Check this client order ID; do not resubmit.' }
      : attempt);
    const result = await this.request('configure', {
      network: this.configValue.network, principal: this.configValue.connected ? this.configValue.principal : '',
      inactivityMinutes: this.configValue.inactivityMinutes, fixtureMode: this.fixtureMode, attempts: restoredAttempts,
    });
    await this.request('vault-info');
    if (!this.configValue.connected) return result;
    for (const attempt of [...this.attemptsValue]) {
      const restored = attempt.phase === 'submitting'
        ? { ...attempt, phase: 'unknown' as const, updatedAt: Date.now(), message: 'The previous browser session ended during submission. Check this client order ID; do not resubmit.' }
        : attempt;
      if (restored !== attempt) this.saveAttempt(restored);
      if (['unknown', 'submitting', 'resting', 'partiallyFilled', 'triggering'].includes(restored.phase)) {
        void this.reconcileAttempt(restored).catch(() => {});
      }
    }
    return result;
  }

  private request(type: TradingWorkerRequest['type'], fields: Record<string, unknown> = {}): Promise<unknown> {
    if(this.executionValue&&FIXTURE_BLOCKED_REQUESTS.has(type))return Promise.reject(Error('Selected execution account requires the local signing service; no Hyperliquid action was sent'));
    if (this.dead) return Promise.reject(new Error('Trading controller is closed'));
    if (this.fixtureMode && FIXTURE_BLOCKED_REQUESTS.has(type)) return Promise.reject(new Error(FIXTURE_EXECUTION_DISABLED));
    const worker = this.ensureWorker();
    const id = ++this.nextId;
    const message = { type, id, ...fields } as TradingWorkerRequest;
    this.busyValue++;
    this.publish();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id); this.busyValue = Math.max(0, this.busyValue - 1); this.publish();
        reject(new Error('Hyperliquid request timed out. Refresh status before trying the action again.'));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      worker.postMessage(message);
    });
  }

  private ensureWorker() {
    if (this.dead) throw new Error('Trading controller is closed');
    if (!this.worker) {
      this.worker = this.workerFactory();
      this.worker.addEventListener('message', this.onMessage as EventListener);
      this.worker.addEventListener('error', this.onWorkerError as EventListener);
    }
    return this.worker;
  }

  private onMessage = (event: MessageEvent<TradingWorkerEvent>) => {
    const message = event.data;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'snapshot') {
      const expectedPrincipal = this.configValue.connected ? this.configValue.principal : '';
      if (message.snapshot.network !== this.configValue.network || normalizeAddress(message.snapshot.principal) !== normalizeAddress(expectedPrincipal)) return;
      this.snapshotValue = message.snapshot; this.publish(); return;
    }
    if (message.type === 'attempt') { this.saveAttempt(message.attempt); return; }
    if (message.type === 'vault-state') {
      const expectedPrincipal = this.configValue.connected ? this.configValue.principal : '';
      if (message.network !== this.configValue.network || normalizeAddress(message.principal) !== normalizeAddress(expectedPrincipal)) return;
      this.vaultValue = {
        address: message.address, exists: message.exists, unlocked: message.unlocked,
        legacyNeedsBinding: message.legacyNeedsBinding ?? false,
        storageAvailable: message.storageAvailable === undefined ? this.vaultValue.storageAvailable : message.storageAvailable,
        sessionOnly: message.sessionOnly ?? false,
        sessionOnlyAvailable: message.sessionOnlyAvailable ?? this.vaultValue.sessionOnlyAvailable,
        error: message.error ?? null,
      };
      this.publish();
      if (message.releaseOwner) {
        this.ownerActionGeneration++;
        this.ownerTransitionBusy = false;
        this.pendingLegacyBinding = null;
        const lease = this.ownerLease; this.ownerLease = null;
        void (lease ? this.owner.release(lease) : this.owner.release());
      }
      return;
    }
    if (message.type !== 'result') return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timer); this.pending.delete(message.id);
    this.busyValue = Math.max(0, this.busyValue - 1); this.publish();
    if (message.error) pending.reject(new Error(message.error));
    else pending.resolve(message.value);
  };

  private onWorkerError = (event: ErrorEvent) => {
    const error = new Error(event.message || 'Hyperliquid trading worker failed');
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer); pending.reject(error); this.pending.delete(id);
    }
    this.busyValue = 0;
    this.snapshotValue = { ...this.snapshotValue, feedState: 'failed', error: error.message };
    this.publish();
  };

  private saveAttempt(attempt: OrderAttempt) {
    if (!validAttempt(attempt, attempt.network, attempt.principal)) return;
    const key = attempt.cloid.toLowerCase();
    const currentPrincipal = this.configValue.connected ? this.configValue.principal : '';
    if (attempt.network !== this.configValue.network || normalizeAddress(attempt.principal) !== normalizeAddress(currentPrincipal)) {
      const accountAttempts = restoreAttempts(attempt.network, attempt.principal);
      const merged = [...accountAttempts.filter(item => item.cloid.toLowerCase() !== key), { ...attempt }].slice(-ATTEMPT_LIMIT);
      try { localStorage.setItem(attemptStorageKey(attempt.network, attempt.principal), JSON.stringify(merged)); }
      catch { /* retain the active account view when another account's late event arrives */ }
      return;
    }
    this.attemptsValue = [...this.attemptsValue.filter(item => item.cloid.toLowerCase() !== key), { ...attempt }].slice(-ATTEMPT_LIMIT);
    try { localStorage.setItem(attemptStorageKey(attempt.network, attempt.principal), JSON.stringify(this.attemptsValue.filter(item => item.network === attempt.network && normalizeAddress(item.principal) === normalizeAddress(attempt.principal)))); }
    catch { /* attempts stay available for this session */ }
    this.publish();
  }

  private publish() { const state = this.state; for (const listener of this.listeners) listener(state); }
}
