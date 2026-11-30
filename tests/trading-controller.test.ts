import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_INACTIVITY_MINUTES, MAX_INACTIVITY_MINUTES, MIN_INACTIVITY_MINUTES, TradingController, restoreTradingConfig } from '../src/trading/controller';
import { TRADING_SNAPSHOT_KEY, type OrderAttempt, type TradingSnapshot } from '../src/trading/model';

const PRINCIPAL = `0x${'12'.repeat(20)}`;
const CLOID = `0x${'ab'.repeat(16)}`;

class MemoryStorage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
  entries() { return [...this.values.entries()]; }
}

class MockWorker {
  readonly messages: Record<string, any>[] = [];
  vaultInfoState: Record<string, any> = { address: null, exists: false, unlocked: false, storageAvailable: true, sessionOnlyAvailable: false };
  private listeners = new Map<string, Set<EventListener>>();
  private network: 'mainnet' | 'testnet' = 'mainnet';
  private principal = '';
  terminated = false;
  addEventListener(type: string, listener: EventListener) { const set = this.listeners.get(type) ?? new Set(); set.add(listener); this.listeners.set(type, set); }
  removeEventListener(type: string, listener: EventListener) { this.listeners.get(type)?.delete(listener); }
  terminate() { this.terminated = true; }
  emitVaultInfo() { this.emit({ type: 'vault-state', network: this.network, principal: this.principal, ...this.vaultInfoState }); }
  postMessage(message: Record<string, any>) {
    this.messages.push(message);
    if (message.type === 'activity' || message.type === 'dispose') return;
    if (message.type === 'configure') {
      this.network = message.network; this.principal = message.principal;
      this.emit({ type: 'snapshot', snapshot: emptySnapshot(message.network, message.principal) });
    }
    if (message.type === 'vault-info') this.emitVaultInfo();
    if (message.type === 'vault-remove' || message.type === 'vault-forget') {
      this.vaultInfoState = { ...this.vaultInfoState, address: null, exists: false, unlocked: false, sessionOnly: false };
      this.emitVaultInfo();
    }
    this.emit({ type: 'result', id: message.id, value: message.type === 'configure' ? emptySnapshot(message.network, message.principal) : true });
  }
  emit(data: unknown) { for (const listener of this.listeners.get('message') ?? []) listener({ data } as MessageEvent); }
}

function emptySnapshot(network: 'mainnet' | 'testnet', principal: string): TradingSnapshot {
  return {
    network, principal, feedState: 'disconnected', lastMessageAt: 0, lastSnapshotAt: 0,
    accountValue: null, marginUsed: null, withdrawable: null, totalNotional: null,
    positions: [], orders: [], fills: [], midPrice: null, midPriceUpdatedAt: 0, markPrice: null, markPriceUpdatedAt: 0, szDecimals: null, btcAsset: null,
    agentAddress: null, agentAuthorized: false, agentValidUntil: null, error: null,
  };
}

function attempt(network: 'mainnet' | 'testnet', principal: string): OrderAttempt {
  return {
    cloid: CLOID, network, principal,
    intent: { side: 'buy', size: '0.01', price: '100000', reduceOnly: false, tif: 'Gtc', cloid: CLOID },
    phase: 'unknown', createdAt: 1, updatedAt: 1, exchangeId: null, message: 'unknown',
  };
}

const storage = new MemoryStorage();
const controllers: TradingController[] = [];

function owner() {
  const listeners = new Set<(owned: boolean, otherOwner: boolean) => void>();
  const fake = {
    state: { owned: false, otherOwner: false, supported: true },
    subscribe(listener: (owned: boolean, otherOwner: boolean) => void) { listeners.add(listener); listener(false, false); return () => listeners.delete(listener); },
    acquire: async () => ({ id: 1 }),
    release: async () => {},
    dispose() {},
  };
  return fake;
}

function createController(options: { worker?: MockWorker; workerFactory?: () => Worker; fixtureMode?: boolean } = {}) {
  const worker = options.worker ?? new MockWorker();
  const factory = options.workerFactory ?? (() => worker as unknown as Worker);
  const controller = new TradingController({ workerFactory: factory, owner: owner() as any, fixtureMode: options.fixtureMode });
  controllers.push(controller);
  return { controller, worker };
}

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.dispose();
  storage.clear();
});

Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

describe('Hyperliquid trading controller lifecycle', () => {
  it('blocks key handling and exchange actions when diagnostic fixture mode is selected', async () => {
    const { controller, worker } = createController({ fixtureMode: true });
    expect(controller.state.executionDisabled).toBe(true);
    await expect(controller.generateAgent('a secure test passphrase')).rejects.toThrow(/fixture mode/i);
    await expect(controller.importAgent(`0x${'0'.repeat(63)}1`, 'a secure test passphrase')).rejects.toThrow(/fixture mode/i);
    await expect(controller.unlock('a secure test passphrase')).rejects.toThrow(/fixture mode/i);
    await expect(controller.generateSessionAgent()).rejects.toThrow(/fixture mode/i);
    await expect(controller.importSessionAgent(`0x${'0'.repeat(63)}1`)).rejects.toThrow(/fixture mode/i);
    expect(worker.messages).toHaveLength(0);

    await controller.setConfig('testnet', PRINCIPAL);
    expect(worker.messages.find(message => message.type === 'configure')).toMatchObject({ fixtureMode: true });
    const beforeActions = worker.messages.length;
    await expect(controller.submit({ side: 'buy', size: '0.01', price: '100000', reduceOnly: false, tif: 'Gtc', cloid: CLOID })).rejects.toThrow(/fixture mode/i);
    await expect(controller.modify(1, '100000', '0.01')).rejects.toThrow(/fixture mode/i);
    await expect(controller.cancel(1)).rejects.toThrow(/fixture mode/i);
    await expect(controller.setLeverage(5, true)).rejects.toThrow(/fixture mode/i);
    expect(worker.messages).toHaveLength(beforeActions);
    expect(worker.messages.some(message => ['submit-order', 'modify-order', 'cancel-order', 'set-leverage', 'vault-generate', 'vault-import', 'vault-unlock'].includes(message.type))).toBe(false);
  });

  it('defaults old saved settings to a 15-minute timeout and bounds restored timeout values', () => {
    const legacy = restoreTradingConfig(JSON.stringify({ version: 1, network: 'testnet', principal: PRINCIPAL }));
    expect(legacy.inactivityMinutes).toBe(DEFAULT_INACTIVITY_MINUTES);
    expect(restoreTradingConfig(JSON.stringify({ version: 1, network: 'testnet', principal: PRINCIPAL, inactivityMinutes: MIN_INACTIVITY_MINUTES - 1 })).inactivityMinutes).toBe(DEFAULT_INACTIVITY_MINUTES);
    expect(restoreTradingConfig(JSON.stringify({ version: 1, network: 'testnet', principal: PRINCIPAL, inactivityMinutes: MAX_INACTIVITY_MINUTES + 1 })).inactivityMinutes).toBe(DEFAULT_INACTIVITY_MINUTES);
  });

  it('persists and sends a bounded inactivity timeout to the worker', async () => {
    const { controller, worker } = createController();
    await controller.setConfig('testnet', PRINCIPAL);
    await controller.setInactivityMinutes(37);
    expect(controller.state.config.inactivityMinutes).toBe(37);
    expect(JSON.parse(storage.getItem(TRADING_SNAPSHOT_KEY)!).inactivityMinutes).toBe(37);
    expect(worker.messages.find(message => message.type === 'set-inactivity-timeout')).toMatchObject({ minutes: 37 });
    await expect(controller.setInactivityMinutes(MIN_INACTIVITY_MINUTES - 1)).rejects.toThrow('Lock timeout must be');
    await expect(controller.setInactivityMinutes(MAX_INACTIVITY_MINUTES + 1)).rejects.toThrow('Lock timeout must be');
  });

  it('exposes session-only actions only when secure signing works and IndexedDB is unavailable', async () => {
    const worker = new MockWorker();
    worker.vaultInfoState = { address: null, exists: false, unlocked: false, storageAvailable: false, sessionOnlyAvailable: false, error: 'secure context required' };
    const { controller } = createController({ worker });
    await controller.setConfig('testnet', PRINCIPAL);
    expect(controller.state.vault).toMatchObject({ storageAvailable: false, sessionOnlyAvailable: false });
    await expect(controller.generateSessionAgent()).rejects.toThrow('IndexedDB is unavailable and secure signing is supported');
    expect(worker.messages.some(message => message.type === 'vault-session-generate')).toBe(false);

    worker.vaultInfoState = { address: null, exists: false, unlocked: false, storageAvailable: false, sessionOnlyAvailable: true };
    worker.emitVaultInfo();
    expect(controller.state.vault).toMatchObject({ storageAvailable: false, sessionOnlyAvailable: true });
    await controller.generateSessionAgent();
    expect(worker.messages.some(message => message.type === 'vault-session-generate')).toBe(true);
  });

  it('disconnects public account reads while retaining remembered identity and attempt history', async () => {
    storage.setItem(TRADING_SNAPSHOT_KEY, JSON.stringify({ version: 1, network: 'mainnet', principal: PRINCIPAL, connected: true }));
    const key = `${TRADING_SNAPSHOT_KEY}.attempts:mainnet:${PRINCIPAL.toLowerCase()}`;
    storage.setItem(key, JSON.stringify([attempt('mainnet', PRINCIPAL)]));
    const { controller, worker } = createController();
    await controller.ready;
    await controller.disconnect();
    expect(controller.state.config).toMatchObject({ network: 'mainnet', principal: PRINCIPAL.toLowerCase(), connected: false });
    expect(storage.getItem(key)).not.toBeNull();
    expect(worker.messages.some(message => message.type === 'vault-remove')).toBe(false);
    expect(worker.messages.filter(message => message.type === 'configure').at(-1)).toMatchObject({ principal: '' });
  });

  it('forgets local trading data and deletes the saved encrypted agent', async () => {
    storage.setItem(TRADING_SNAPSHOT_KEY, JSON.stringify({ version: 1, network: 'testnet', principal: PRINCIPAL, connected: true }));
    storage.setItem(`${TRADING_SNAPSHOT_KEY}.attempts:testnet:${PRINCIPAL.toLowerCase()}`, JSON.stringify([attempt('testnet', PRINCIPAL)]));
    const { controller, worker } = createController();
    await controller.ready;
    await controller.forgetDevice();
    expect(worker.messages.some(message => message.type === 'vault-forget')).toBe(true);
    expect(storage.entries()).toEqual([]);
    expect(controller.state.config).toMatchObject({ principal: '', connected: false, network: 'testnet' });
  });

  it('does not create the SDK worker for a fresh workspace until trading is explicitly requested', async () => {
    const factory = vi.fn(() => new MockWorker() as unknown as Worker);
    const { controller } = createController({ workerFactory: factory });
    await controller.ready;
    controller.activity();
    expect(factory).not.toHaveBeenCalled();
    controller.dispose();
    expect(factory).not.toHaveBeenCalled();
  });

  it('restores public account state on startup when a principal was saved', async () => {
    storage.setItem(TRADING_SNAPSHOT_KEY, JSON.stringify({ version: 1, network: 'mainnet', principal: PRINCIPAL }));
    const { controller, worker } = createController();
    await controller.ready;
    expect(worker.messages.map(message => message.type)).toEqual(['configure', 'vault-info']);
    expect(controller.state.snapshot).toMatchObject({ network: 'mainnet', principal: PRINCIPAL.toLowerCase() });
    expect(controller.state.vault.unlocked).toBe(false);
  });

  it('restores cloid attempts only for the saved network and principal', async () => {
    storage.setItem(TRADING_SNAPSHOT_KEY, JSON.stringify({ version: 1, network: 'testnet', principal: PRINCIPAL }));
    storage.setItem(`${TRADING_SNAPSHOT_KEY}.attempts:testnet:${PRINCIPAL.toLowerCase()}`, JSON.stringify([attempt('testnet', PRINCIPAL)]));
    storage.setItem(`${TRADING_SNAPSHOT_KEY}.attempts:mainnet:${PRINCIPAL.toLowerCase()}`, JSON.stringify([attempt('mainnet', PRINCIPAL)]));
    const { controller, worker } = createController();
    await controller.ready;
    expect(controller.state.attempts).toHaveLength(1);
    expect(controller.state.attempts[0]?.network).toBe('testnet');
    expect(worker.messages.find(message => message.type === 'configure')?.attempts).toEqual([expect.objectContaining({ cloid: CLOID, phase: 'unknown' })]);
  });

  it('switches the public worker identity without carrying snapshot rows across accounts', async () => {
    const { controller, worker } = createController();
    await controller.setConfig('testnet', PRINCIPAL);
    await controller.setConfig('mainnet', `0x${'34'.repeat(20)}`);
    expect(worker.messages.filter(message => message.type === 'configure').map(message => [message.network, message.principal])).toEqual([
      ['testnet', PRINCIPAL.toLowerCase()], ['mainnet', `0x${'34'.repeat(20)}`],
    ]);
    expect(controller.state.snapshot).toMatchObject({ network: 'mainnet', principal: `0x${'34'.repeat(20)}`, positions: [], orders: [], fills: [] });
  });

  it('keeps late account snapshots out of the active view and preserves late attempts under their original identity', async () => {
    const oldPrincipal = PRINCIPAL.toLowerCase();
    const newPrincipal = `0x${'34'.repeat(20)}`;
    const { controller, worker } = createController();
    await controller.setConfig('testnet', oldPrincipal);
    await controller.setConfig('mainnet', newPrincipal);
    const currentBefore = controller.state.snapshot;
    worker.emit({ type: 'snapshot', snapshot: { ...emptySnapshot('testnet', oldPrincipal), accountValue: '999', orders: [{ id: 71 }] } });
    worker.emit({ type: 'attempt', attempt: attempt('testnet', oldPrincipal) });

    expect(controller.state.snapshot).toBe(currentBefore);
    expect(controller.state.snapshot).toMatchObject({ network: 'mainnet', principal: newPrincipal, accountValue: null, orders: [] });
    expect(controller.state.attempts).toEqual([]);
    const previousJournal = JSON.parse(storage.getItem(`${TRADING_SNAPSHOT_KEY}.attempts:testnet:${oldPrincipal}`) ?? '[]');
    expect(previousJournal).toEqual([expect.objectContaining({ cloid: CLOID, network: 'testnet', principal: oldPrincipal })]);
  });
});

it('keeps shared execution quotes alive for Positions without keeping the ticket overlay active',()=>{
 const {controller}=createController(),releaseQuote=vi.fn();
 (controller as any).executionQuoteRelease=releaseQuote;
 const ticket=controller.retainTicket(),positions=controller.retainExecutionQuotes();
 expect(controller.ticketActive).toBe(true);ticket();expect(controller.ticketActive).toBe(false);expect(releaseQuote).not.toHaveBeenCalled();
 ticket();expect(releaseQuote).not.toHaveBeenCalled();positions();expect(releaseQuote).toHaveBeenCalledTimes(1);positions();expect(releaseQuote).toHaveBeenCalledTimes(1);
});

import {reviewedOrderTerms} from '../src/trading/order-modification';
import {rehearsalAccounts} from '../src/trading/foundation/simulator';
describe('native modification review ownership',()=>{
 function prepared(){
  const {controller}=createController(),c=controller as any,account=rehearsalAccounts()[2];controller.draft.select(account,'BTC');
  const order={accountId:account.id,orderId:'789',nativeMarketId:1,productKind:'perp',symbol:'BTC',size:'0.04',price:'81900',side:'sell',reduceOnly:true,status:'pending'},position={nativeMarketId:1,productKind:'perp',size:'0.04'};
  c.executionValue={account,base:'BTC',authenticated:true,data:{snapshot:{orders:[order],positions:[position]}}};
  const command={idempotencyKey:'modify-review',orderId:'789',nativeMarketId:1,reviewedOrder:reviewedOrderTerms(order as any),reviewedPositionSize:'0.04',plan:{createdAt:Date.now(),maxDelayMs:30000}};
  c.modificationReview={command,generation:controller.draft.state.generation,session:c.localReadGeneration,revision:controller.draft.state.revision};
  vi.spyOn(controller,'modificationReason').mockReturnValue(null);vi.spyOn(c,'publish').mockImplementation(()=>{});vi.spyOn(controller,'refreshExecution').mockResolvedValue(undefined);
  const send=vi.spyOn(c.localRead,'modifyTestnet').mockResolvedValue({status:'unknown'});return {controller,c,account,order,position,command,send};
 }
 it('rejects account/session changes, expiry and changed order or position before dispatch',async()=>{
  for(const change of [(v:ReturnType<typeof prepared>)=>v.controller.draft.select({...v.account,id:'different'},'BTC'),(v:ReturnType<typeof prepared>)=>v.controller.draft.edit({size:'2'}),(v:ReturnType<typeof prepared>)=>v.c.localReadGeneration++,(v:ReturnType<typeof prepared>)=>v.command.plan.createdAt-=30001,(v:ReturnType<typeof prepared>)=>v.order.size='0.03',(v:ReturnType<typeof prepared>)=>v.position.size='0.03']){
   const v=prepared();change(v);await expect(v.controller.submitModification('modify-review')).rejects.toThrow();expect(v.send).not.toHaveBeenCalled();
  }
 });
 it('consumes a review once so concurrent or repeated clicks cannot dispatch it twice',async()=>{
  const {controller,send}=prepared();const first=controller.submitModification('modify-review');await expect(controller.submitModification('modify-review')).rejects.toThrow(/changed/);await first;expect(send).toHaveBeenCalledTimes(1);
 });
});

it('does not restore an obsolete local connection error after explicit disconnect', async () => {
  const {controller}=createController();
  let reject!: (error:Error)=>void;
  const pending=new Promise<never>((_,fail)=>{reject=fail;});
  (controller as any).localRead.connect=()=>pending;
  const connection=controller.connectLocalRead('fixture-session-token-with-at-least-32-characters');
  const failure=expect(connection).rejects.toThrow('late obsolete connection failure');
  controller.disconnectLocalRead();
  reject(new Error('late obsolete connection failure'));
  await failure;
  expect(controller.state.localReadService.error).toBeNull();
  expect(controller.state.localReadService.connected).toBe(false);
});

it('fences invalidation refresh after selection changes and ignores older snapshots',async()=>{
 const {controller}=createController();const internal=controller as any,local=internal.localRead;
 vi.spyOn(local,'connected','get').mockReturnValue(true);
 let finish!:()=>void;vi.spyOn(local,'refresh').mockImplementation(()=>new Promise<void>(resolve=>{finish=resolve;}));
 const original={account:{identity:{venue:'lighter'},environment:'mainnet'},data:{snapshot:{asOf:200},spec:{marketId:1},quote:{bid:'100'}}};
 internal.executionValue=original;const pending=internal.refreshLocalInvalidation(internal.localReadGeneration);
 const replacement={...original,data:{...original.data,snapshot:{asOf:300}}};internal.executionValue=replacement;finish();await pending;expect(replacement.data.snapshot.asOf).toBe(300);expect(original.data.snapshot.asOf).toBe(200);
 vi.spyOn(local,'find').mockReturnValue({snapshot:{asOf:100}});
 const update=vi.spyOn(controller.draft,'updateData');const older=internal.refreshLocalInvalidation(internal.localReadGeneration);finish();await older;expect(update).not.toHaveBeenCalled();
 local.find.mockReturnValue({snapshot:{asOf:400}});const staleSession=internal.refreshLocalInvalidation(internal.localReadGeneration);internal.localReadGeneration++;finish();await staleSession;expect(update).not.toHaveBeenCalled();
});

it('targeted invalidation refresh keeps quote/spec and admitted history during partial history failure',async()=>{
 const {controller}=createController();const internal=controller as any,local=internal.localRead;
 vi.spyOn(local,'connected','get').mockReturnValue(true);vi.spyOn(local,'refresh').mockResolvedValue([]);
 const fills=[{id:'retained-fill'}],orders=[{orderId:'retained-history'}],quote={bid:'100'},spec={marketId:1};
 const selected:any={account:{identity:{venue:'lighter'},environment:'mainnet'},authenticated:true,data:{snapshot:{asOf:200,fills,orderHistory:orders},quote,spec}};internal.executionValue=selected;
 vi.spyOn(local,'find').mockReturnValue({snapshot:{asOf:300,fills:[],orderHistory:[],ordersComplete:true,historyCoverage:{error:'history unavailable'}}});
 vi.spyOn(local,'entryControl').mockReturnValue(undefined);vi.spyOn(controller.draft,'updateData').mockReturnValue(true);
 await internal.refreshLocalInvalidation(internal.localReadGeneration);
 expect(selected.data.quote).toBe(quote);expect(selected.data.spec).toBe(spec);expect(selected.data.snapshot.fills).toBe(fills);expect(selected.data.snapshot.orderHistory).toBe(orders);expect(selected.data.snapshot.asOf).toBe(300);expect(selected.authenticated).toBe(true);expect(selected.data.snapshot.ordersComplete).toBe(true);
});
it('reports paired account read failures and recovery even without a selected trading ticket',async()=>{const{controller}=createController(),internal=controller as any,local=internal.localRead;vi.spyOn(local,'connected','get').mockReturnValue(true);const refresh=vi.spyOn(local,'refresh').mockRejectedValue(Error('Account session expired; unlock local accounts'));await internal.refreshLocalInvalidation(internal.localReadGeneration);expect(controller.state.localReadService.error).toContain('session expired');refresh.mockResolvedValue([]);await internal.refreshLocalInvalidation(internal.localReadGeneration);expect(controller.state.localReadService.error).toBeNull();});
it('replaces the terminal account-read owner on selection instead of resurrecting a disposed client',async()=>{const{controller}=createController(),internal=controller as any,previous=internal.executionClient;await controller.selectExecution(null);expect(internal.executionClient).not.toBe(previous);expect(internal.executionClient.dead).toBe(false);await expect(previous.read(null,'BTC')).rejects.toThrow('disposed');});
