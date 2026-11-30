import {nativeModificationKind} from '../order-modification.ts';
import {normalizeLighterOrders,normalizeLighterFills} from './lighter-normalization.ts';
import Decimal from 'decimal.js';
import { ExchangeClient, HttpTransport, InfoClient } from '@nktkas/hyperliquid';
import type { AbstractWallet } from '@nktkas/hyperliquid/signing';
import type { LocalAccount } from 'viem/accounts';
import { accountScope, assertIntentScope, assertOrderScope, type ExecutionAccount, type ExecutionSnapshot, type ExecutionQuote, type InstrumentSpec, type MutationResult, type OrderIntent, type VenueOrder } from './domain.ts';
import { PublicTradingAdapter, ReadBudget, VENUE_ENDPOINTS } from './public-adapters.ts';
import { validateInstrumentOrder, validateProtectedIocPrice } from './risk.ts';

export interface LighterSignerCommand {
  operation: 'place' | 'modify' | 'cancel' | 'orders' | 'history' | 'verify' | 'activity'; accountIndex: number; apiKeyIndex: number;
  orderVersion?:number; marketId?: number; clientOrderIndex?: string; orderIndex?: string;
  baseAmount?: string; price?: string; isAsk?: boolean; kind?: OrderIntent['kind']; reduceOnly?: boolean; triggerPrice?: string;
  expiresAt?: number; protection?: {stop?:{triggerPrice:string;price:string;clientOrderIndex:string};target?:{triggerPrice:string;price:string;clientOrderIndex:string}};
}
export interface LighterKeyVerification {accountIndex:number;apiKeyIndex:number;verifiedAt:number;marketIds:number[];series:{creator_account_index:number;tag:string}[];allowedIps:string[];validUntil:number}
export interface LighterSignerResponse { verification?:LighterKeyVerification; nextCursor?:string|null;trades?:unknown[];fillsCursor?:string|null; code: number; transactionId?: string; orders?: unknown[]; message?: string; limits?: { user_tier_name: string; current_maker_fee_tick: number; current_taker_fee_tick: number } }
export type LighterSignerTransport = (command: LighterSignerCommand) => Promise<LighterSignerResponse>;
export class PreDispatchRejectedError extends Error {}
function assertIoc(intent: OrderIntent, spec: InstrumentSpec, quote: ExecutionQuote) {
  if (intent.kind !== 'ioc') return;
  try { validateProtectedIocPrice(intent.price,intent.side,intent.slippageBps!,spec,quote); }
  catch { throw new PreDispatchRejectedError('Execution quote or IOC price bound changed before dispatch; no order was sent'); }
}
export function assertIntentDeadline(intent: Pick<OrderIntent, 'expiresAt'>) {
  if (!Number.isFinite(intent.expiresAt) || intent.expiresAt <= Date.now()) throw new PreDispatchRejectedError('Plan expired before signing; review a fresh plan');
}
export function lighterInteger(value: string, decimals: number, max: string): string {
  const d = new Decimal(value).mul(new Decimal(10).pow(decimals));
  if (!d.isFinite() || d.lt(0) || !d.isInteger() || d.gt(max)) throw Error('Lighter value cannot be represented exactly at the authoritative instrument scale');
  return d.toFixed(0);
}
/** Native modify base_amount is total size, not remaining size; version is a monotonic write fence. */
export function lighterModificationTerms(order:VenueOrder,intent:OrderIntent,spec:InstrumentSpec){
  if(order.accountId!==intent.accountId||order.nativeMarketId!==spec.marketId||order.productKind!=='perp'||order.symbol!==intent.base||order.side!==intent.side||order.reduceOnly!==intent.reduceOnly)throw new PreDispatchRejectedError('Native modification account, instrument or reduction scope changed');
  const ordinary=(v:unknown)=>typeof v==='string'&&v.length<=64&&/^\d+(?:\.\d+)?$/.test(v);
  if(!ordinary(order.initialSize)||!ordinary(order.filledSize)||!ordinary(order.size)||!Number.isSafeInteger(order.nativeVersion)||order.nativeVersion!<0||order.nativeVersion!>=281474976710655)throw new PreDispatchRejectedError('Native fill quantities and order version are required before modification');
  const initial=new Decimal(order.initialSize!),filled=new Decimal(order.filledSize!),remaining=new Decimal(order.size);
  if(!initial.eq(filled.plus(remaining)))throw new PreDispatchRejectedError('Native fill and remaining quantities disagree; refresh the order');
  if(nativeModificationKind(order)!==intent.kind)throw new PreDispatchRejectedError('Lighter native modification cannot change order kind or time in force');
  const totalSize=filled.plus(intent.size).toFixed();
  const terms={baseAmount:lighterInteger(totalSize,spec.sizeDecimals,'9223372036854775807'),orderVersion:order.nativeVersion!+1,totalSize,nativeType:order.nativeType!,...(order.nativeTimeInForce===undefined?{}:{nativeTimeInForce:order.nativeTimeInForce})};
  if(intent.nativeModification&&(intent.nativeModification.baseAmount!==terms.baseAmount||intent.nativeModification.orderVersion!==terms.orderVersion))throw new PreDispatchRejectedError('Native modification proof changed before signing');
  return terms;
}
export function validateNativeProtection(intent: OrderIntent, spec: InstrumentSpec) {
  if (!intent.protection) return;
  if (intent.venue !== 'lighter' || !['ioc','limit','post-only'].includes(intent.kind) || intent.reduceOnly || !Object.keys(intent.protection).length || Object.keys(intent.protection).some(k=>k!=='stop'&&k!=='target')) throw new PreDispatchRejectedError('Attached protection requires a new Lighter limit, post-only or IOC entry');
  const ids = new Set([intent.clientOrderId]);
  for(const key of ['stop','target'] as const) {
    if(!(key in intent.protection))continue;const child=intent.protection[key];
    if(!child||Object.keys(child).some(k=>!['price','triggerPrice','clientOrderId'].includes(k)))throw new PreDispatchRejectedError('Invalid native protection terms');
    if(!/^\d{1,15}$/.test(child.clientOrderId)||BigInt(child.clientOrderId)>281474976710655n||ids.has(child.clientOrderId))throw new PreDispatchRejectedError('Protection client identities must be distinct native IDs');
    ids.add(child.clientOrderId);validateInstrumentOrder(intent.size,child.triggerPrice,spec);validateInstrumentOrder(intent.size,child.price,spec);
    const entry=new Decimal(intent.price),trigger=new Decimal(child.triggerPrice),price=new Decimal(child.price),sell=intent.side==='buy';
    if(key==='stop'?(sell?trigger.gte(entry):trigger.lte(entry)):(sell?trigger.lte(entry):trigger.gte(entry)))throw new PreDispatchRejectedError('Protection trigger is on the wrong side of entry');
    const slip=new Decimal(intent.slippageBps!);
    if(!slip.isFinite()||slip.lt(0)||slip.gt(1000)||(sell?price.gt(trigger):price.lt(trigger))||price.minus(trigger).abs().div(trigger).mul(10000).gt(slip))throw new PreDispatchRejectedError('Protection execution price exceeds its trigger slippage bound');
  }
}
export function validateTestnetIntent(account: ExecutionAccount, intent: OrderIntent, spec: InstrumentSpec) {
  assertIntentScope(account, intent);
  if (account.environment !== 'testnet' || account.mode !== 'read-only') throw Error('Signed adapters support explicitly configured real testnet accounts only');
  assertIntentDeadline(intent);
  if (account.identity.venue === 'lighter' && (!Number.isSafeInteger(intent.nativeMarketId) || intent.nativeMarketId !== spec.marketId || intent.productKind !== 'perp')) throw Error('Intent native instrument does not match signing metadata');
  if (spec.environment !== 'testnet' || spec.venue !== account.identity.venue || spec.base !== intent.base) throw Error('Signing metadata scope mismatch');
  if (!/^[\w:-]{1,160}$/.test(intent.id) || !/^[\w:-]{1,100}$/.test(intent.planId)) throw Error('Invalid intent identifier');
  if (!['limit', 'ioc', 'post-only', 'stop-loss', 'take-profit'].includes(intent.kind) || !['buy', 'sell'].includes(intent.side) || typeof intent.reduceOnly !== 'boolean') throw Error('Unsupported order command');
  validateInstrumentOrder(intent.size, intent.price, spec);
  validateNativeProtection(intent,spec);
  if (intent.kind === 'stop-loss' || intent.kind === 'take-profit') {
    if (!intent.reduceOnly || !intent.triggerPrice) throw Error('Conditional exits require a trigger and reduce-only scope');
    validateInstrumentOrder(intent.size, intent.triggerPrice, spec);
  }
}

/** Real Hyperliquid SDK signing. The public account is the execution address; agent authorization belongs to the principal. */
export class HyperliquidTestnetAdapter extends PublicTradingAdapter {
  private exchange: ExchangeClient;
  private info: InfoClient;
  constructor(account: ExecutionAccount, private signer: LocalAccount, fetcher: typeof fetch = fetch) {
    super(account, fetcher);
    if (account.environment !== 'testnet' || account.identity.venue !== 'hyperliquid') throw Error('Hyperliquid signer is testnet-only');
    const transport = new HttpTransport({ isTestnet: true, timeout: 12_000 });
    if (transport.apiUrl !== `${VENUE_ENDPOINTS.hyperliquid.testnet}`) throw Error('Unexpected Hyperliquid testnet endpoint');
    this.info = new InfoClient({ transport });
    this.exchange = new ExchangeClient({ transport, wallet: signer as AbstractWallet,
      ...(account.identity.executionAddress ? { defaultVaultAddress: account.identity.executionAddress as `0x${string}` } : {}),
      defaultExpiresAfter: () => Date.now() + 15_000 });
  }
  private async authorize() {
    if (this.account.identity.venue !== 'hyperliquid') throw Error('Identity changed');
    const identity = this.account.identity;
    if (identity.executionAddress) {
      const accounts = await this.info.subAccounts({ user: identity.principal as `0x${string}` });
      if (!accounts?.some(a => a.subAccountUser.toLowerCase() === identity.executionAddress!.toLowerCase())) throw Error('Execution subaccount does not belong to the configured principal');
    }
    const agents = await this.info.extraAgents({ user: identity.principal as `0x${string}` });
    if (!agents.some(a => a.address.toLowerCase() === this.signer.address.toLowerCase() && (a.validUntil === null || a.validUntil > Date.now()))) throw Error('Agent is not currently authorized for this testnet principal');
  }
  override async readAccount(signal?: AbortSignal): Promise<ExecutionSnapshot> {
    const snapshot = await super.readAccount(signal), i = this.account.identity;
    if (i.venue !== 'hyperliquid') throw Error('Wrong account identity');
    const user = (i.executionAddress ?? i.principal) as `0x${string}`;
    const [btc, eth] = await Promise.all([this.info.activeAssetData({ user, coin: 'BTC' }), this.info.activeAssetData({ user, coin: 'ETH' })]);
    snapshot.leverageByInstrument = { BTC: String(btc.leverage.value), ETH: String(eth.leverage.value) };
    snapshot.permission = 'testnet-authorized'; return snapshot;
  }
  private order(intent: OrderIntent, spec: InstrumentSpec) {
    if (!/^0x[\da-f]{32}$/i.test(intent.clientOrderId)) throw Error('Hyperliquid client order ID must be 128-bit hex');
    const trigger = intent.kind === 'stop-loss' || intent.kind === 'take-profit';
    return { a: spec.marketId, b: intent.side === 'buy', p: intent.price, s: intent.size, r: intent.reduceOnly,
      t: trigger ? { trigger: { isMarket: true, triggerPx: intent.triggerPrice!, tpsl: intent.kind === 'stop-loss' ? 'sl' as const : 'tp' as const } }
        : { limit: { tif: intent.kind === 'ioc' ? 'Ioc' as const : intent.kind === 'post-only' ? 'Alo' as const : 'Gtc' as const } }, c: intent.clientOrderId as `0x${string}` };
  }
  override async submit(intent: OrderIntent): Promise<MutationResult> {
    const { spec, quote } = await this.readMarket(intent.base); validateTestnetIntent(this.account, intent, spec);
    assertIoc(intent,spec,quote); await this.authorize();
    assertIntentDeadline(intent);
    assertIoc(intent,spec,quote);
    const response = await this.exchange.order({ orders: [this.order(intent, spec)], grouping: 'na' }, { expiresAfter: Math.min(intent.expiresAt, Date.now() + 15_000) });
    const status = response.response.data.statuses[0];
    const rejected = typeof status === 'object' && 'error' in status;
    const id = typeof status === 'object' && 'resting' in status ? status.resting.oid : typeof status === 'object' && 'filled' in status ? status.filled.oid : null;
    return { intentId: intent.id, status: rejected ? 'rejected' : 'acknowledged', orderId: id === null ? null : String(id), transactionId: null, message: rejected ? 'Hyperliquid rejected the order' : 'Venue acknowledgment received; reconcile orders/fills before claiming protection or flat' };
  }
  override async modify(intent: OrderIntent, order: VenueOrder): Promise<MutationResult> {
    assertOrderScope(this.account, order); const { spec, quote } = await this.readMarket(intent.base);
    validateTestnetIntent(this.account, intent, spec);
    assertIoc(intent,spec,quote);
    if (order.symbol !== intent.base || order.reduceOnly !== intent.reduceOnly || order.side !== intent.side) throw Error('Modification cannot change account, market, direction or reduction scope'); await this.authorize();
    assertIntentDeadline(intent);
    assertIoc(intent,spec,quote);
    await this.exchange.modify({ oid: Number(order.orderId), order: this.order(intent, spec) }, { expiresAfter: Math.min(intent.expiresAt, Date.now() + 15_000) });
    return { intentId: intent.id, status: 'acknowledged', orderId: order.orderId, transactionId: null, message: 'Modification acknowledged; reconcile replacement identity' };
  }
  override async cancel(order: VenueOrder, intentId: string): Promise<MutationResult> {
    assertOrderScope(this.account, order); await this.authorize();
    // Cancellation is independent of chart/quote freshness. Metadata only maps native asset ID.
    const meta = await this.info.meta(), marketId = meta.universe.findIndex(x => x.name === order.symbol);
    if (marketId < 0 || !['BTC', 'ETH'].includes(order.symbol)) throw Error('Uncertified cancellation instrument');
    await this.exchange.cancel({ cancels: [{ a: marketId, o: Number(order.orderId) }] });
    return { intentId, status: 'acknowledged', orderId: order.orderId, transactionId: null, message: 'Cancel acknowledged; authoritative absence still required' };
  }
  async reconcile(clientOrderId: string) {
    const i = this.account.identity;
    if (i.venue !== 'hyperliquid') throw Error('Wrong reconciliation identity');
    const result = await this.info.orderStatus({ user: (i.executionAddress ?? i.principal) as `0x${string}`, oid: clientOrderId as `0x${string}` });
    if (result.status !== 'order') return 'unknown';
    return /cancel|reject|filled/i.test(result.order.status) ? 'terminal' : 'working';
  }
}

/** Official native Lighter signer is injected by the restricted local testnet service. */
export class LighterAuthenticatedReadAdapter extends PublicTradingAdapter {
  constructor(account: ExecutionAccount, private transport: LighterSignerTransport, fetcher: typeof fetch = fetch, budget?: ReadBudget) {
    super(account, fetcher, budget);
    if(account.identity.venue!=='lighter'||account.identity.authorization==='watch'||account.mode!=='read-only')throw Error('Authenticated reads require a real Lighter account');
  }
  protected scope(): Pick<LighterSignerCommand, 'accountIndex' | 'apiKeyIndex'> {
    const i = this.account.identity;
    if (i.venue !== 'lighter'||i.authorization==='watch') throw Error('Account is not Lighter');
    return { accountIndex: i.accountIndex, apiKeyIndex: i.apiKeyIndex };
  }
  protected signed(command: LighterSignerCommand, emergency = false) {
    // Authenticated orders include the tier read; mutations reserve nonce-read + sendTx capacity.
    this.takeBudget(emergency, command.operation === 'history' ? 1 : 2);
    return this.transport(command);
  }
  protected readPublicAccount(signal?:AbortSignal,emergency=false){return super.readAccount(signal,emergency);}
  override async readAccount(signal?: AbortSignal, emergency = false): Promise<ExecutionSnapshot> {
    const snapshot = await super.readAccount(signal, emergency);
    const result = await this.signed({ operation: 'orders', ...this.scope() }, emergency);
    if (result.code !== 200 || !Array.isArray(result.orders) || result.orders.length > 512 || result.nextCursor) throw Error('Authenticated Lighter open-order reconciliation failed');
    snapshot.orders=normalizeLighterOrders(this.account,result.orders,result.orders.length?await this.lighterMarkets(signal,emergency):[]);
    snapshot.ordersComplete = true;snapshot.fillsComplete=false; snapshot.permission = 'read-only';
    snapshot.tier = result.limits?.user_tier_name ?? 'unverified';
    snapshot.imposedDelayMs = /^standard$/i.test(snapshot.tier) ? 300 : null;
    return snapshot;
  }
  private activityAttemptAt:number|null=null;
  private activity?:{at:number;fills:ExecutionSnapshot['fills'];orders:VenueOrder[];coverage:NonNullable<ExecutionSnapshot['historyCoverage']>};
  async readRecentActivity(signal?:AbortSignal){
    if(this.activity&&Date.now()-this.activity.at<60_000)return this.activity;
    if(this.activityAttemptAt!==null&&Date.now()-this.activityAttemptAt<60_000)throw Error('Recent activity retry is bounded to once per minute');
    this.activityAttemptAt=Date.now();
    const result=await this.signed({operation:'activity',...this.scope()});
    if(result.code!==200||!Array.isArray(result.orders)||result.orders.length>100||!Array.isArray(result.trades)||result.trades.length>100)throw Error('Lighter recent activity unavailable');
    for(const cursor of [result.nextCursor,result.fillsCursor])if(cursor!=null&&(typeof cursor!=='string'||cursor.length>4096))throw Error('Invalid Lighter history cursor');
    const markets=result.orders.length||result.trades.length?await this.lighterMarkets(signal):[];
    const at=Date.now();this.activity={at,fills:normalizeLighterFills(this.account,result.trades,markets),orders:normalizeLighterOrders(this.account,result.orders,markets,true),coverage:{fillsMore:Boolean(result.fillsCursor),ordersMore:Boolean(result.nextCursor),asOf:at}};return this.activity;
  }
  async verifyCredential():Promise<LighterKeyVerification>{
    const result=await this.signed({operation:'verify',...this.scope()}),v=result.verification,i=this.account.identity;
    if(result.code!==200||!v||i.venue!=='lighter'||v.accountIndex!==i.accountIndex||v.apiKeyIndex!==i.apiKeyIndex
      ||!Number.isFinite(v.verifiedAt)||v.verifiedAt>Date.now()||Date.now()-v.verifiedAt>15_000
      ||!Number.isSafeInteger(v.validUntil)||v.validUntil<0||(v.validUntil!==0&&v.validUntil*1000<=Date.now())
      ||!Array.isArray(v.marketIds)||v.marketIds.length>4096||v.marketIds.some(id=>!Number.isSafeInteger(id)||id<0)
      ||!Array.isArray(v.series)||v.series.length>256||v.series.some(item=>!item||!Number.isSafeInteger(item.creator_account_index)||item.creator_account_index<0||typeof item.tag!=='string'||item.tag.length>128)
      ||!Array.isArray(v.allowedIps)||v.allowedIps.length>256||v.allowedIps.some(ip=>typeof ip!=='string'||ip.length>128))throw Error('Lighter authenticated key scope or restrictions unavailable');
    return v;
  }
}

/** Mutations retain the incumbent explicit testnet-only gate. */
export class LighterTestnetAdapter extends LighterAuthenticatedReadAdapter {
  constructor(account:ExecutionAccount,transport:LighterSignerTransport,fetcher:typeof fetch=fetch,budget?:ReadBudget){
    super(account,transport,fetcher,budget);
    if(account.environment!=='testnet')throw Error('Lighter signer is testnet-only');
  }
  override async readAccount(signal?:AbortSignal,emergency=false){const snapshot=await super.readAccount(signal,emergency);snapshot.permission='testnet-authorized';return snapshot;}
  private assertOrderIndex(order:VenueOrder){if(!/^\d{1,19}$/.test(order.orderId)||BigInt(order.orderId)>9223372036854775807n)throw new PreDispatchRejectedError('Native order ID exceeds verified signer range');}
  private command(intent: OrderIntent, spec: InstrumentSpec): LighterSignerCommand {
    if (!/^\d{1,15}$/.test(intent.clientOrderId) || new Decimal(intent.clientOrderId).gt('281474976710655')) throw Error('Lighter client index must fit 48 bits');
    return { operation: 'place', ...this.scope(), marketId: spec.marketId, clientOrderIndex: intent.clientOrderId,
      baseAmount: lighterInteger(intent.size, spec.sizeDecimals, '9223372036854775807'), price: lighterInteger(intent.price, spec.priceDecimals, '4294967295'),
      isAsk: intent.side === 'sell', kind: intent.kind, reduceOnly: intent.reduceOnly,
      triggerPrice: intent.triggerPrice ? lighterInteger(intent.triggerPrice, spec.priceDecimals, '4294967295') : '0', expiresAt: intent.expiresAt,
      ...(intent.protection?{protection:Object.fromEntries(Object.entries(intent.protection).map(([key,child])=>[key,{clientOrderIndex:child.clientOrderId,triggerPrice:lighterInteger(child.triggerPrice,spec.priceDecimals,'4294967295'),price:lighterInteger(child.price,spec.priceDecimals,'4294967295')}]))}: {}) };
  }
  private result(intentId: string, response: LighterSignerResponse, orderId: string | null = null): MutationResult {
    return { intentId, status: response.code === 200 ? 'acknowledged' : 'rejected', orderId, transactionId: response.transactionId ?? null,
      message: response.code === 200 ? 'Lighter transaction accepted; not a confirmed fill' : 'Lighter rejected transaction' };
  }
  override async submit(intent: OrderIntent) {
    const { spec, quote } = await this.readMarket(intent.base); validateTestnetIntent(this.account, intent, spec);
    assertIoc(intent,spec,quote);
    await this.readPublicAccount(); // Owner/index check immediately before every mutation.
    assertIntentDeadline(intent);
    assertIoc(intent,spec,quote);
    return this.result(intent.id, await this.signed(this.command(intent, spec)));
  }
  override async modify(intent: OrderIntent, order: VenueOrder) {
    assertOrderScope(this.account, order);this.assertOrderIndex(order);
    if(intent.protection)throw new PreDispatchRejectedError('Attached protection cannot be replaced through an individual order modification');
    const { spec, quote } = await this.readMarket(intent.base); validateTestnetIntent(this.account, intent, spec);
    assertIoc(intent,spec,quote);
    if (order.symbol !== intent.base || order.productKind !== 'perp' || order.nativeMarketId !== spec.marketId || order.reduceOnly !== intent.reduceOnly || order.side !== intent.side) throw Error('Modification cannot change account, native product, market, direction or reduction scope');
    const nativeKind=nativeModificationKind(order);
    if (nativeKind !== intent.kind) throw Error('Lighter native modification cannot change order kind or time in force');
    const terms=lighterModificationTerms(order,intent,spec);
    await this.readPublicAccount();
    assertIntentDeadline(intent);
    assertIoc(intent,spec,quote);
    return this.result(intent.id, await this.signed({ ...this.command(intent, spec), baseAmount:terms.baseAmount,orderVersion:terms.orderVersion, operation: 'modify', orderIndex: order.orderId }), order.orderId);
  }
  override async cancel(order: VenueOrder, intentId: string) {
    assertOrderScope(this.account, order);this.assertOrderIndex(order); await this.readPublicAccount(undefined, true);
    if (!['BTC', 'ETH'].includes(order.symbol) || order.productKind !== 'perp' || !Number.isSafeInteger(order.nativeMarketId)) throw Error('Uncertified cancellation instrument');
    // Do not require healthy quotes to cancel a known native market order.
    const markets=await this.lighterMarkets(undefined,true), market = markets.find((x: any) => x.symbol === order.symbol && x.market_type === 'perp' && x.market_id === order.nativeMarketId);
    if (!market) throw Error('Native cancel market mapping unavailable');
    return this.result(intentId, await this.signed({ operation: 'cancel', ...this.scope(), marketId: market.market_id, orderIndex: order.orderId }, true), order.orderId);
  }
  async reconcile(clientOrderId: string, base?: string, nativeMarketId?: number, productKind?: string, orderId?: string) {
    // Legacy symbol-only intents remain unresolved rather than being rebound to today's catalogue.
    if (!Number.isSafeInteger(nativeMarketId) || productKind !== 'perp') return 'unknown';
    const result = await this.signed({ operation: 'history', ...this.scope() }, true);
    if (result.code !== 200 || !Array.isArray(result.orders) || result.orders.length > 100) return 'unknown';
    const i = this.account.identity;
    const matches = result.orders.filter((o: any) => String(o.client_order_index) === clientOrderId && i.venue === 'lighter' && o.owner_account_index === i.accountIndex && o.market_kind === 'perps' && o.market_index === nativeMarketId && o.market_symbol === base && (orderId === undefined || String(o.order_index) === orderId));
    const terminalStatuses = new Set(['filled','canceled','canceled-post-only','canceled-reduce-only','canceled-position-not-allowed','canceled-margin-not-allowed','canceled-too-much-slippage','canceled-not-enough-liquidity','canceled-self-trade','canceled-expired','canceled-oco','canceled-child','canceled-liquidation','canceled-invalid-balance']);
    const status = (matches[0] as Record<string, unknown> | undefined)?.status;
    return matches.length === 1 && typeof status === 'string' && terminalStatuses.has(status) ? 'terminal' : 'unknown';
  }
}
