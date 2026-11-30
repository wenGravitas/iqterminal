import {nativePublicKey} from './lighter-authorization-contract.mjs';
import {drainSignerChild} from './signer-shutdown.mjs';
import {AccountInvalidations} from './account-invalidations.mjs';
import {routeSignerMessage} from './signer-messages.mjs';
import {retainedUnprotectedEntry} from '../../src/trading/foundation/unprotected-entry.ts';
import {hasEntryReservation,hasExclusiveReservation} from './reservation-state.mjs';
import {readPrivateConfiguration} from './private-configuration.mjs';
import {retainedEntryPlan,assertOriginalEntryPlan,retainedEntryControl} from '../../src/trading/foundation/entry-plan.ts';
import {matchesReviewedOrder,observesModification,validateEntryEditControl} from '../../src/trading/order-modification.ts';
import {acquireExecutionOwnership} from './execution-ownership.mjs';
/** Local acceptance service only. No production endpoint, custody API or background copier. */
import { createServer } from 'node:http';
import { readFile, writeFile, rename, mkdir, open, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { privateKeyToAccount } from 'viem/accounts';
import Decimal from 'decimal.js';
import { validateRegistry } from '../../src/trading/foundation/accounts.ts';
import { accountScope, credentialScope } from '../../src/trading/foundation/domain.ts';
import { HyperliquidTestnetAdapter, LighterTestnetAdapter, LighterAuthenticatedReadAdapter, PreDispatchRejectedError, lighterModificationTerms, validateNativeProtection } from '../../src/trading/foundation/testnet-adapters.ts';
import { previewAllocation, allocateUnprotectedEntry, validateProtectedIocPrice } from '../../src/trading/foundation/risk.ts';

export function validateConfiguration(configuration){return validateServiceConfiguration(configuration,'testnet');}
function validateServiceConfiguration(configuration,profile) {
  const registry = validateRegistry({ version: 1, accounts: configuration.accounts, groups: [], selectedId: null });
  const readOnly=profile==='mainnet-read-only';
  if(configuration.allowUnprotectedEntries!==undefined&&typeof configuration.allowUnprotectedEntries!=='boolean')throw Error('Unprotected entry policy must be an explicit boolean');
  if(readOnly&&configuration.allowUnprotectedEntries===true)throw Error('Mainnet read-only profile cannot authorize unprotected entries');
  if (!registry.accounts.length || registry.accounts.some(a => a.environment !== (readOnly?'mainnet':'testnet') || a.mode !== 'read-only'||a.identity.venue==='lighter'&&a.identity.authorization==='watch'||readOnly&&a.identity.venue!=='lighter')) throw Error(readOnly?'Only explicitly allowlisted real mainnet Lighter read-only accounts are accepted':'Only explicitly allowlisted real testnet accounts are accepted');
  const identities=new Set();
  for(const account of registry.accounts)for(const identity of [`account:${accountScope(account)}`,`credential:${credentialScope(account)}`]){if(identities.has(identity))throw Error('Duplicate native execution account or credential ownership');identities.add(identity);}
  for(const account of registry.accounts){const ref=configuration.credentialRefs?.[account.id];if(ref!==undefined){if(account.identity.venue!=='lighter'||typeof ref!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(ref)||configuration.credentialEnvs?.[account.id]!==undefined)throw Error('Each account requires one unambiguous credential reference');}else if(!/^[A-Z][A-Z0-9_]{0,100}$/.test(configuration.credentialEnvs?.[account.id]??''))throw Error('Each testnet account requires a credential environment variable name');}
  return { ...configuration, allowUnprotectedEntries:configuration.allowUnprotectedEntries===true, accounts: registry.accounts };
}
export function authorizeRequest(request, token, origin, host) {
  if (request.headers.host !== host || request.headers.origin !== origin) return false;
  const supplied = Buffer.from(request.headers.authorization ?? ''), expected = Buffer.from(`Bearer ${token}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
export function clientOrderId(venue, id) {
  const hash = createHash('sha256').update(id).digest('hex');
  return venue === 'hyperliquid' ? `0x${hash.slice(0, 32)}` : BigInt(`0x${hash.slice(0, 12)}`).toString();
}
export async function atomicWriteLedger(ledgerPath, ledger, io = { open, rename }) {
  const temporary = `${ledgerPath}.tmp`, f = await io.open(temporary, 'w', 0o600);
  try { await f.writeFile(JSON.stringify(ledger)); await f.sync(); } finally { await f.close(); }
  await io.rename(temporary, ledgerPath);
  const directory = await io.open(dirname(ledgerPath), 'r');
  try { await directory.sync(); } finally { await directory.close(); }
}
export function validateLedger(ledger, accounts) {
  if (!ledger || ledger.version !== 1 || !ledger.intents || typeof ledger.intents !== 'object' || Array.isArray(ledger.intents)
    || Object.keys(ledger.intents).length > 10_000) throw Error('Invalid durable intent ledger');
  const identifier = /^[\w:-]{1,100}$/, decimal = /^(?:\d+\.?\d*|\.\d+)$/;
  for (const [id, record] of Object.entries(ledger.intents)) {
    if (!record || typeof record !== 'object' || Array.isArray(record) || !identifier.test(id) || record.intentId !== id
      || typeof record.accountId !== 'string' || !/^[\w-]{1,80}$/.test(record.accountId)
      || typeof record.scope !== 'string' || !/^(?:hyperliquid:testnet:0x[\da-f]{40}|lighter:testnet:\d+)$/.test(record.scope)
      || record.environment !== 'testnet' || !['place', 'modify', 'cancel'].includes(record.operation)
      || !['acknowledged', 'rejected', 'unknown'].includes(record.status) || !/^[\da-f]{64}$/.test(record.signature)
      || !['BTC', 'ETH'].includes(record.base) || !Number.isFinite(record.createdAt) || record.createdAt < 0
      || record.planId !== null && (typeof record.planId !== 'string' || !identifier.test(record.planId))
      || record.clientOrderId !== null && !(record.scope.startsWith('hyperliquid:') ? /^0x[\da-f]{32}$/.test(record.clientOrderId) : /^\d{1,15}$/.test(record.clientOrderId) && BigInt(record.clientOrderId) <= 281474976710655n)) throw Error('Invalid durable intent record');
    const exclusive=record.reservationKind==='unprotected-exclusive';
    if(record.reservationKind!==undefined&&!exclusive)throw Error('Unknown durable reservation kind');
    if(exclusive){
      const p=retainedUnprotectedEntry(record.entryAuthorization),e=record.execution;
      if(record.operation!=='place'||!record.scope.startsWith('lighter:testnet:')||record.reservationRootId!==null||record.entryPlan!==undefined||record.authorizedRisk!==null||record.risk!==null||!e||e.reduceOnly!==false||!['ioc','limit','post-only'].includes(e.kind)||p.id!==record.planId||p.base!==record.base||p.side!==e.side||p.entry!==e.price||p.size!==e.size||p.slippageBps!==e.slippageBps||record.nativeMarketId===undefined||e.protection?.stop)throw Error('Exclusive authorization does not match durable native execution');
      if(p.targets.length?(!e.protection?.target||e.protection.target.triggerPrice!==p.targets[0].price):e.protection!==undefined)throw Error('Exclusive authorization target does not match native child');
      if(record.reconciledFlat===true?(record.margin!==null||record.notional!==null):(record.margin===null||record.notional===null))throw Error('Incomplete exclusive reservation ownership');
    }else if(record.entryAuthorization!==undefined)throw Error('Unknown authorization without exclusive reservation');
    if(record.entryPlan!==undefined){
      const p=retainedEntryPlan(record.entryPlan),e=record.execution;
      if(record.operation!=='place'||!record.scope.startsWith('lighter:')||e?.reduceOnly!==false||p.id!==record.planId||p.base!==record.base||p.side!==e.side||p.entry!==e.price||p.slippageBps!==e.slippageBps)throw Error('Original entry plan identity does not match durable execution');
      if(e.protection?.stop&&(e.protection.stop.triggerPrice!==p.stop||p.stopPercent!=='100')||e.protection?.target&&(p.targets.length!==1||p.targets[0].price!==e.protection.target.triggerPrice||p.targets[0].percent!=='100'))throw Error('Original entry plan does not match durable attached protection');
    }
    if(record.orderTerminal!==undefined&&(typeof record.orderTerminal!=='boolean'||!['cancel','modify'].includes(record.operation)&&!(record.execution?.reduceOnly===true&&record.execution?.kind==='ioc')))throw Error('Invalid durable terminal observation');
    if(record.modificationObserved!==undefined&&(typeof record.modificationObserved!=='boolean'||record.operation!=='modify'))throw Error('Invalid durable modification observation');
    if (record.execution !== undefined) {
      const e=record.execution;
      if (!e || !['buy','sell'].includes(e.side) || !['limit','post-only','ioc','stop-loss','take-profit'].includes(e.kind) || typeof e.reduceOnly !== 'boolean' || !Number.isFinite(e.expiresAt)) throw Error('Invalid persisted execution terms');
      for(const name of ['size','price',...(e.triggerPrice===undefined?[]:['triggerPrice']),...(e.slippageBps===undefined?[]:['slippageBps'])])if(typeof e[name]!=='string'||e[name].length>64||!decimal.test(e[name])||!new Decimal(e[name]).isFinite()||(name==='slippageBps'?new Decimal(e[name]).gt(1000):new Decimal(e[name]).lte(0)))throw Error('Invalid persisted execution amount');
      if(e.kind==='ioc'&&e.slippageBps===undefined)throw Error('Persisted IOC lacks its slippage bound');
      if(e.nativeModification!==undefined){const m=e.nativeModification;if(record.operation!=='modify'||!record.scope.startsWith('lighter:')||!m||typeof m.baseAmount!=='string'||!/^\d{1,19}$/.test(m.baseAmount)||BigInt(m.baseAmount)>9223372036854775807n||!Number.isSafeInteger(m.orderVersion)||m.orderVersion<=0||m.orderVersion>281474976710655)throw Error('Invalid durable native modification');if(m.totalSize!==undefined&&(typeof m.totalSize!=='string'||m.totalSize.length>64||!decimal.test(m.totalSize)||new Decimal(m.totalSize).lte(0)))throw Error('Invalid durable modification total');for(const key of ['nativeType','nativeTimeInForce'])if(m[key]!==undefined&&(typeof m[key]!=='string'||m[key].length>64))throw Error('Invalid durable native order kind');}
      if(e.protection!==undefined){
        if(!record.scope.startsWith('lighter:')||!['ioc','limit','post-only'].includes(e.kind)||e.reduceOnly||!e.protection||!Object.keys(e.protection).length||Object.keys(e.protection).some(k=>!['stop','target'].includes(k)))throw Error('Invalid durable attached protection');
        const ids=new Set([record.clientOrderId]);
        for(const child of Object.values(e.protection)){
          if(!child||typeof child.clientOrderId!=='string'||!/^\d{1,15}$/.test(child.clientOrderId)||BigInt(child.clientOrderId)>281474976710655n||ids.has(child.clientOrderId))throw Error('Invalid durable protection identity');ids.add(child.clientOrderId);
          for(const key of ['price','triggerPrice'])if(typeof child[key]!=='string'||child[key].length>64||!decimal.test(child[key])||!new Decimal(child[key]).isFinite()||new Decimal(child[key]).lte(0))throw Error('Invalid durable protection amount');
        }
      }
    }
    if ((record.nativeMarketId !== undefined || record.productKind !== undefined) && (!Number.isSafeInteger(record.nativeMarketId) || record.nativeMarketId < 0 || record.productKind !== 'perp')) throw Error('Invalid durable native instrument identity');
    for (const name of ['risk', 'margin', 'notional', 'authorizedRisk']) if (record[name] !== null && (typeof record[name] !== 'string' || record[name].length > 64 || !decimal.test(record[name]) || !new Decimal(record[name]).isFinite())) throw Error('Invalid durable risk reservation');
    if (!exclusive&&['risk', 'margin', 'notional'].some(name => record[name] === null) && !['risk', 'margin', 'notional'].every(name => record[name] === null)) throw Error('Incomplete durable risk reservation');
    if (record.reservationRootId !== null) {
      const root = ledger.intents[record.reservationRootId];
      if (!root || root.intentId === id || root.scope !== record.scope || root.base !== record.base || root.reservationRootId !== null || record.scope.startsWith('lighter:') && (root.nativeMarketId !== record.nativeMarketId || root.productKind !== record.productKind)) throw Error('Invalid durable replacement reservation');
    }
    const current = accounts.find(a => a.id === record.accountId);
    if (current && accountScope(current) !== record.scope) throw Error('Stored account ID cannot be repointed to another execution identity');
  }
  const active=Object.values(ledger.intents).filter(hasEntryReservation);
  for(const record of active)if(hasExclusiveReservation(record)&&active.some(other=>other!==record&&other.scope===record.scope))throw Error('Exclusive account reservation conflicts with another controlling entry');
  return ledger;
}
export function lighterChildEnvironment(account, key, source = process.env) {
  const i = account.identity;
  // Only platform configuration is inherited; credential environment names are user-defined.
  const env = Object.fromEntries(['PATH', 'HOME', 'LANG', 'LC_ALL', 'TZ', 'SSL_CERT_FILE', 'SSL_CERT_DIR'].filter(name => typeof source[name] === 'string').map(name => [name, source[name]]));
  Object.assign(env, { IQ_LIGHTER_PROFILE: account.environment==='mainnet'?'mainnet-read-only':'testnet', IQ_LIGHTER_ACCOUNT_INDEX: String(i.accountIndex), IQ_LIGHTER_API_KEY_INDEX: String(i.apiKeyIndex), IQ_LIGHTER_API_PRIVATE_KEY: key });
  return env;
}
function lighterBridge(account, key, python, onInvalidation=()=>{},verificationScope) {
  const env = lighterChildEnvironment(account, key);
  if(verificationScope)Object.assign(env,{IQ_LIGHTER_VERIFY_ONLY:verificationScope.readOnly?'0':'1',IQ_LIGHTER_EXPECTED_OWNER:account.identity.owner,IQ_LIGHTER_EXPECTED_PUBLIC_KEY:verificationScope.publicKey});
  const child = spawn(python, [fileURLToPath(new URL('./lighter-signing-worker.py', import.meta.url))], { env, stdio: ['pipe', 'pipe', 'ignore'] });
  const closed=new Promise(resolve=>child.once('close',resolve));
  let pending = null, dead = false, lane = Promise.resolve(), accountRevision=0, accountStreamStatus='disconnected';
  const lines = createInterface({ input: child.stdout });
  lines.on('line',line=>{try{routeSignerMessage(line,account.identity,event=>{accountRevision++;accountStreamStatus=event.reason==='disconnected'?'disconnected':'connected';onInvalidation();},result=>{const p=pending;if(!p)return;pending=null;clearTimeout(p.timer);if(result.unknown)p.reject(Error('Signer outcome unknown'));else p.resolve(result);});}catch{fail();child.kill();}});
  const fail = () => { dead = true; if (pending) { clearTimeout(pending.timer); pending.reject(Error('Signer disconnected; outcome unknown')); pending = null; } };
  child.on('error', fail); child.on('exit', fail);
  const send = command => {
    const next = lane.catch(() => {}).then(() => new Promise((resolve, reject) => {
      if (dead) { reject(Error('Signer unavailable')); return; }
      if (command.operation !== 'activity' && command.operation !== 'verify' && command.operation !== 'orders' && command.operation !== 'history' && command.operation !== 'cancel' && (!Number.isFinite(command.expiresAt) || command.expiresAt <= Date.now())) { reject(new PreDispatchRejectedError('Plan expired in signer queue')); return; }
      const timer = setTimeout(() => { pending = null; child.kill(); dead = true; reject(Error('Signer timed out; outcome unknown')); }, 20_000);
      pending = { resolve, reject, timer }; child.stdin.write(`${JSON.stringify(command)}\n`);
    })); lane = next; return next;
  };
  return { send, get accountRevision(){return accountRevision;},get accountStreamStatus(){return accountStreamStatus;},close: async () => { await drainSignerChild(child,closed);lines.close(); } };
}
/** Read-only credential proof under the incumbent native owner lease. No stream
 * or command route is exposed, even for a testnet key. */
export async function verifyImportedLighterCredential({account,key,publicKey,python,ledgerPath,ownershipDirectory,fixtureMode=false}){
 if(ownershipDirectory!==undefined&&(!fixtureMode||process.env.IQ_ONBOARDING_OFFLINE_FIXTURE!=='1'))throw Error('Ownership directory override requires explicit offline fixture selection');
 account=validateRegistry({version:1,accounts:[account],groups:[],selectedId:null}).accounts[0];
 if(account.identity.venue!=='lighter'||account.identity.authorization==='watch'||account.identity.apiKeyIndex<4||account.mode!=='read-only'||typeof key!=='string'||!/^(?:0x)?[0-9a-fA-F]{80}$/.test(key)||typeof python!=='string'||!python.startsWith('/')||typeof ledgerPath!=='string'||!ledgerPath.startsWith('/'))throw Error('Imported dedicated credential identity is invalid');
 publicKey=nativePublicKey(publicKey);key='0x'+key.replace(/^0x/i,'').toLowerCase();await mkdir(dirname(ledgerPath),{recursive:true,mode:0o700});
 const release=await acquireExecutionOwnership([account],ledgerPath,ownershipDirectory);let bridge;
 try{bridge=lighterBridge(account,key,python,()=>{},{publicKey});const response=await bridge.send({operation:'verify',accountIndex:account.identity.accountIndex,apiKeyIndex:account.identity.apiKeyIndex}),v=response.verification;
  if(response.code!==200||!v||v.accountIndex!==account.identity.accountIndex||v.apiKeyIndex!==account.identity.apiKeyIndex||v.owner!==account.identity.owner||nativePublicKey(v.publicKey)!==publicKey||!Number.isSafeInteger(v.verifiedAt)||v.verifiedAt>Date.now()||Date.now()-v.verifiedAt>15000)throw Error('Imported credential proof is unavailable or changed');return{...v,environment:account.environment};
 }finally{if(bridge)await bridge.close();await release();}
}
export function createTestnetService(options){return createExecutionService({...options,profile:'testnet'});}
export function createLighterReadOnlyService(options){return createExecutionService({...options,profile:'mainnet-read-only'});}
async function createExecutionService({ profile, configuration, token, origin = 'http://127.0.0.1:4173', port = 8789, ledgerPath, adapterFactory, ownershipDirectory, python = process.env.IQ_LIGHTER_PYTHON ?? 'python3', credentialReader, credentialExpectations }) {
  configuration = validateServiceConfiguration(configuration,profile);
  const invalidations=new AccountInvalidations();
  const readOnly=profile==='mainnet-read-only';
  if (typeof token !== 'string' || token.length < 32 || token.length > 512) throw Error('Use a random service token of at least 32 characters');
  const originURL = new URL(origin);
  if (originURL.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(originURL.hostname) || originURL.origin !== origin) throw Error('Testnet service origin must be one exact loopback HTTP origin');
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw Error('Invalid loopback service port');
  if(ownershipDirectory!==undefined&&!adapterFactory)throw Error('Ownership directory override is only available with explicit fixture adapters');
  if (!ledgerPath) throw Error('A private durable intent ledger path is required');
  const privateCredentials=new Map();
  if(!adapterFactory){try{for(const account of configuration.accounts){const ref=configuration.credentialRefs?.[account.id];if(ref!==undefined&&typeof credentialReader!=='function')throw Error('Encrypted credentials require the installed local vault owner');const key=ref!==undefined?await credentialReader(ref,account):process.env[configuration.credentialEnvs[account.id]];if(typeof key!=='string'||!key.length||key.length>512||ref!==undefined&&!/^(?:0x)?[0-9a-fA-F]{80}$/.test(key))throw Error('Configured account credential is unavailable; unlock the local vault');privateCredentials.set(account.id,key);}}catch(error){privateCredentials.clear();throw error;}}
  await mkdir(dirname(ledgerPath), { recursive: true, mode: 0o700 });
  const lock = await open(`${ledgerPath}.lock`, 'wx', 0o600); await lock.writeFile(String(process.pid));
  let ledger;
  try { ledger = JSON.parse(await readFile(ledgerPath, 'utf8')); } catch (error) { if (error.code === 'ENOENT') ledger = { version: 1, intents: {} }; else { await lock.close(); await unlink(`${ledgerPath}.lock`); throw error; } }
  try { if(readOnly&&Object.keys(ledger?.intents??{}).length)throw Error('Read-only mainnet service cannot load execution intents');validateLedger(ledger, configuration.accounts); }
  catch (error) { await lock.close(); await unlink(`${ledgerPath}.lock`); throw error; }
  let releaseOwnership;
  try{releaseOwnership=await acquireExecutionOwnership(configuration.accounts,ledgerPath,ownershipDirectory);}catch(error){await lock.close();await unlink(`${ledgerPath}.lock`);throw error;}
  const releaseLocks=async()=>{await releaseOwnership();await lock.close();await unlink(`${ledgerPath}.lock`);};
  const persist = () => atomicWriteLedger(ledgerPath, ledger);
  const bridges = [], adapters = new Map();
  try { for (const account of configuration.accounts) {
    if (adapterFactory) { adapters.set(account.id, adapterFactory(account)); continue; }
    const key=privateCredentials.get(account.id);
    if (!key) throw Error(`Missing configured testnet credential for ${account.name}`);
    if (account.identity.venue === 'hyperliquid') adapters.set(account.id, new HyperliquidTestnetAdapter(account, privateKeyToAccount(key)));
    else { const expected=credentialExpectations?.[account.id];if(expected&&(!readOnly||nativePublicKey(expected.publicKey)!==expected.publicKey))throw Error('Managed credential proof requires a canonical read-only public key');const bridge = lighterBridge(account, key, python,()=>invalidations.invalidate(),expected?{publicKey:expected.publicKey,readOnly:true}:undefined); bridges.push(bridge); adapters.set(account.id, readOnly?new LighterAuthenticatedReadAdapter(account,bridge.send):new LighterTestnetAdapter(account, bridge.send)); }
  } } catch (error) { for (const a of adapters.values()) a.dispose(); await Promise.all(bridges.map(b=>b.close())); await releaseLocks(); throw error; }finally{privateCredentials.clear();}
  let commandLane = Promise.resolve();
  const host = `127.0.0.1:${port}`;
  async function command(body) {
    const { operation, accountId, idempotencyKey, orderId } = body;
    const exclusive=body.entryAuthorization!==undefined;
    if(exclusive&&(body.plan!==undefined||operation!=='place'||body.reduceOnly===true))throw Error('Exclusive entry cannot mix protected plans or management commands');
    const plan=exclusive?retainedUnprotectedEntry(body.entryAuthorization):body.plan;
    if (!['place', 'modify', 'cancel'].includes(operation) || body.confirmation !== 'TESTNET'
      || typeof idempotencyKey !== 'string' || !/^[\w:-]{1,100}$/.test(idempotencyKey)) throw Error('A scoped testnet command, confirmation and unique idempotency key are required');
    const account = configuration.accounts.find(a => a.id === accountId), adapter = adapters.get(accountId);
    if (!account || !adapter) throw Error('Account is not in the testnet service allowlist');
    if(account.identity.venue==='lighter'&&(body.scope!==accountScope(account)||body.credentialScope!==credentialScope(account)))throw Error('Reviewed native account or API-key identity does not match the configured signer');
    if (operation !== 'cancel' && (!plan || typeof plan.id !== 'string' || !/^[\w:-]{1,100}$/.test(plan.id) || !['BTC', 'ETH'].includes(plan.base))) throw Error('A valid native instrument plan is required');
    const signature = createHash('sha256').update(JSON.stringify({ operation, accountId, scope:body.scope,credentialScope:body.credentialScope,plan, orderId, nativeMarketId: body.nativeMarketId, productKind: body.productKind, protection: body.protection, kind: body.kind, reduceOnly: body.reduceOnly, size: body.size, reviewedPositionSize:body.reviewedPositionSize, reviewedOrder:body.reviewedOrder, triggerPrice: body.triggerPrice, slippageBps: body.slippageBps })).digest('hex');
    const prior = ledger.intents[idempotencyKey];
    if (prior) { if (prior.signature !== signature) throw Error('Idempotency key reused with a different command'); return prior; }
    if(account.identity.venue==='lighter'&&operation==='place'&&body.reduceOnly!==true&&!exclusive&&(!body.protection?.stop||plan.stopPercent!=='100'||body.protection.stop.triggerPrice!==plan.stop))throw Error('Protected Lighter entry requires its matching full risk-plan stop as a native order; use explicit exclusive authorization for no-stop entries');
    if (Object.keys(ledger.intents).length >= 10_000) throw Error('Intent ledger limit reached; review/archive reconciled testnet history before accepting more commands');
    const scope = accountScope(account), snapshot = await adapter.readAccount(undefined, operation === 'cancel' || body.reduceOnly === true);
    if (snapshot.scope !== scope || !snapshot.ordersComplete || !Number.isFinite(snapshot.asOf) || Date.now() < snapshot.asOf || Date.now() - snapshot.asOf > 15_000) throw Error('Fresh complete account snapshot does not match the configured execution identity');
    if (account.identity.venue === 'lighter' && operation !== 'cancel' && body.reduceOnly !== true && !/^standard$/i.test(snapshot.tier)) throw Error('Foundation Lighter signing requires verified Standard tier; other fee tiers await account-specific fee certification');
    const known = snapshot.orders.find(o => o.orderId === String(orderId));
    if (operation !== 'place' && !known) throw Error('Only an authoritative known order in this account can be changed or canceled');
    if (known && account.identity.venue === 'lighter' && (!Number.isSafeInteger(known.nativeMarketId) || known.nativeMarketId < 0 || known.productKind !== 'perp')) throw Error('Known order has no certified native instrument identity');
    if(operation==='cancel'&&account.identity.venue==='lighter'&&(typeof orderId!=='string'||!/^\d{1,19}$/.test(orderId)))throw Error('Exact native order ID required');
    if(operation==='cancel'&&account.identity.venue==='lighter'&&(body.nativeMarketId!==known.nativeMarketId||body.productKind!==known.productKind))throw Error('Reviewed cancellation native instrument changed');
    if(operation==='modify'&&account.identity.venue==='lighter'){
      if(typeof orderId!=='string'||!matchesReviewedOrder(body.reviewedOrder,known))throw Error('Order changed since review; review the current native terms');
      if(Object.values(ledger.intents).some(r=>r.scope===scope&&r.nativeMarketId===known.nativeMarketId&&r.orderId===known.orderId&&r.operation==='modify'&&r.status!=='rejected'&&!r.modificationObserved&&!r.orderTerminal&&!r.reconciledFlat))throw Error('Prior modification is unresolved; reconcile instead of resending');
    }
    if (known && !['BTC', 'ETH'].includes(known.symbol)) throw Error('Only certified BTC/ETH perpetual orders can be changed');
    if (operation === 'place' && body.reduceOnly !== true && Object.values(ledger.intents).some(x => x.scope === scope && (x.base === plan?.base||hasExclusiveReservation(x)) && hasEntryReservation(x))) throw Error('This account/instrument has an unresolved entry reservation; reconcile it before creating another intent');
    if(account.identity.venue==='lighter'&&operation==='place'&&Object.values(ledger.intents).some(r=>r.scope===scope&&r.nativeMarketId===body.nativeMarketId&&r.execution?.reduceOnly&&r.execution?.kind==='ioc'&&r.status!=='rejected'&&!r.orderTerminal&&!r.reconciledFlat))throw Error('Prior position close is unresolved; reconcile before another order');
    let intent, allocation, reservationRoot;
    if (operation === 'modify' && body.reduceOnly !== true) {
      reservationRoot = Object.values(ledger.intents).find(x => x.scope === scope && hasEntryReservation(x) && !x.reservationRootId
        && x.base === known.symbol && x.clientOrderId === known.clientOrderId);
      if (!reservationRoot || reservationRoot.planId !== plan?.id) throw Error('Modify requires the original controlling plan and its persisted reservation');
      if(account.identity.venue==='lighter'){
        if(hasExclusiveReservation(reservationRoot))throw Error('Unprotected entry editing is not qualified');
        assertOriginalEntryPlan(reservationRoot.entryPlan,plan);
        if(!reservationRoot.execution||known.side!==reservationRoot.execution.side||(body.kind??'limit')!==reservationRoot.execution.kind)throw Error('Entry edit must preserve original native side and kind');
        if(known.filledSize===undefined||!new Decimal(known.filledSize).isZero())throw Error('Partially filled entry editing is not yet qualified; manage remaining exposure at the venue');
      }
      if (Object.values(ledger.intents).some(x => x.reservationRootId === reservationRoot.intentId && x.status === 'unknown'&&!x.modificationObserved&&!x.orderTerminal&&!x.reconciledFlat)) throw Error('Prior modification outcome remains unknown; reconcile before another modification');
    }
    if (operation !== 'cancel') {
      const market = await adapter.readMarket(plan?.base);
      if(reservationRoot&&account.identity.venue==='lighter')validateEntryEditControl(account,{snapshot,...market,entryControl:retainedEntryControl(reservationRoot)},known);
      if (account.identity.venue === 'lighter' && (!Number.isSafeInteger(body.nativeMarketId) || body.nativeMarketId < 0 || body.nativeMarketId !== market.spec.marketId || body.productKind !== 'perp')) throw Error('Reviewed native instrument does not match current market metadata');
      if (account.identity.venue === 'lighter' && reservationRoot && (reservationRoot.nativeMarketId !== body.nativeMarketId || reservationRoot.productKind !== 'perp')) throw Error('Original reservation lacks matching native instrument identity');
      if ((body.kind ?? (body.reduceOnly === true ? 'ioc' : 'limit')) === 'ioc') {
        if (!exclusive&&plan.stopMode !== 'absolute') throw Error('Protected IOC requires a fixed reviewed price and absolute stop plan');
        validateProtectedIocPrice(plan.entry, plan.side, plan.slippageBps, market.spec, market.quote);
      }
      if (body.reduceOnly === true) {
        const position = snapshot.positions.find(p => p.symbol === plan.base && (account.identity.venue !== 'lighter' || p.nativeMarketId === market.spec.marketId && p.productKind === 'perp')), amount = new Decimal(body.size ?? '0');
        if (!position || !amount.gt(0) || amount.gt(new Decimal(position.size).abs()) || (new Decimal(position.size).gt(0) ? plan.side !== 'sell' : plan.side !== 'buy')) throw Error('Reduce-only command exceeds confirmed position or uses wrong side');
        if(body.reviewedPositionSize!==undefined&&(typeof body.reviewedPositionSize!=='string'||position.size!==body.reviewedPositionSize))throw Error('Position changed since review');
        intent = { id: idempotencyKey, planId: plan.id, accountId, scope: accountScope(account), environment: 'testnet', venue: account.identity.venue,
          base: plan.base, nativeMarketId: market.spec.marketId, productKind: 'perp', slippageBps: plan.slippageBps, side: plan.side, size: amount.toFixed(), price: plan.entry, kind: body.kind ?? 'ioc', reduceOnly: true, triggerPrice: body.triggerPrice, clientOrderId: known?.clientOrderId ?? clientOrderId(account.identity.venue, idempotencyKey), expiresAt: plan.createdAt + plan.maxDelayMs };
      } else {
        if (operation === 'modify') snapshot.orders = snapshot.orders.filter(o => o.orderId !== known.orderId);
        // Reserve against all unresolved intents, including timeout/crash before acknowledgment.
        const reservations = Object.values(ledger.intents).filter(x => x.scope === scope && hasEntryReservation(x) && x !== reservationRoot).map(x => ({ id: x.intentId, accountId: x.accountId, scope: x.scope, base: x.base, planId: x.planId, risk: x.risk, margin: x.margin, notional: x.notional, phase: 'unknown' }));
        allocation = exclusive?allocateUnprotectedEntry(account,snapshot,market.spec,market.quote,plan,Object.values(ledger.intents).filter(r=>r.scope===scope&&hasEntryReservation(r)),configuration.allowUnprotectedEntries):previewAllocation(account, snapshot, market.spec, market.quote, plan, reservations, Date.now(), body.size);
        if(exclusive&&body.size!==undefined&&body.size!==plan.size)throw Error('Reviewed size differs from exclusive authorization');
        if (!exclusive&&allocation.status !== 'ready') throw Error(allocation.reasons.join('; '));
        if (reservationRoot && new Decimal(allocation.requestedRisk).gt(reservationRoot.authorizedRisk ?? reservationRoot.risk)) throw Error('Modification exceeds the original authorized risk budget; material increases require a new reviewed plan after reconciliation');
        if (!['limit', 'post-only', 'ioc'].includes(body.kind ?? 'limit')) throw Error('Testnet entries support limit, post-only or protected IOC only');
        intent = { id: idempotencyKey, planId: plan.id, accountId, scope: accountScope(account), environment: 'testnet', venue: account.identity.venue,
          base: plan.base, nativeMarketId: market.spec.marketId, productKind: 'perp', slippageBps: plan.slippageBps, side: plan.side, size: allocation.size, price: allocation.entry, kind: body.kind ?? 'limit', reduceOnly: false, clientOrderId: known?.clientOrderId ?? clientOrderId(account.identity.venue, idempotencyKey), expiresAt: plan.createdAt + plan.maxDelayMs };
      }
      if(operation==='modify'&&account.identity.venue==='lighter')intent.nativeModification=lighterModificationTerms(known,intent,market.spec);
      if(reservationRoot?.execution?.protection)validateNativeProtection({...intent,protection:reservationRoot.execution.protection},market.spec);
      if (body.protection !== undefined) {
        if (operation !== 'place' || account.identity.venue !== 'lighter' || !['ioc','limit','post-only'].includes(intent.kind) || intent.reduceOnly || !body.protection || typeof body.protection !== 'object' || !Object.keys(body.protection).length || Object.keys(body.protection).some(k=>!['stop','target'].includes(k))) throw Error('Attached protection requires a new Lighter limit, post-only or IOC entry');
        intent.protection={};
        for(const key of ['stop','target'])if(key in body.protection){
          const child=body.protection[key];
          if(!child || Object.keys(child).some(k=>!['price','triggerPrice'].includes(k)))throw Error('Invalid reviewed protection');
          if(key==='stop'&&(child.triggerPrice!==plan.stop||plan.stopPercent!=='100'))throw Error('Attached stop must match the full risk-plan stop');
          if(key==='target'&&(plan.targets.length!==1||plan.targets[0].price!==child.triggerPrice||plan.targets[0].percent!=='100'))throw Error('Attached target must match the full risk-plan target');
          intent.protection[key]={price:child.price,triggerPrice:child.triggerPrice,clientOrderId:clientOrderId('lighter',`${idempotencyKey}:${key}`)};
        }
        validateNativeProtection(intent,market.spec);
      }
    }
    if(intent&&account.identity.venue==='lighter'){
      const ids=[intent.clientOrderId,...Object.values(intent.protection??{}).map(c=>c.clientOrderId)];
      const priorIds=Object.values(ledger.intents).filter(r=>r.scope===scope&&r!==reservationRoot).flatMap(r=>[r.clientOrderId,...Object.values(r.execution?.protection??{}).map(c=>c.clientOrderId)]);
      if(operation==='place'&&ids.some(id=>priorIds.includes(id)))throw Error('Native client identity collision; command was not dispatched');
    }
    const record = { intentId: idempotencyKey, accountId, signature, operation, scope: accountScope(account), environment: 'testnet',
      planId: plan?.id ?? null, base: plan?.base ?? known?.symbol, nativeMarketId: intent?.nativeMarketId ?? known?.nativeMarketId, productKind: intent?.productKind ?? known?.productKind, clientOrderId: intent?.clientOrderId ?? known.clientOrderId,
      reservationKind:exclusive?'unprotected-exclusive':undefined,entryAuthorization:exclusive?plan:undefined,
      entryPlan: !exclusive&&operation==='place'&&account.identity.venue==='lighter'&&intent&&!intent.reduceOnly?retainedEntryPlan({...plan,entry:intent.price,stop:allocation.stop}):undefined,
      execution: intent ? {side:intent.side,size:intent.size,price:intent.price,kind:intent.kind,reduceOnly:intent.reduceOnly,triggerPrice:intent.triggerPrice,slippageBps:intent.slippageBps,protection:intent.protection,nativeModification:intent.nativeModification,expiresAt:intent.expiresAt} : undefined,
      status: 'unknown', message: 'Persisted before signing; reconcile after crash/timeout', orderId: known?.orderId ?? null,
      risk: reservationRoot ? null : allocation?.executableRisk ?? null, margin: reservationRoot ? null : allocation?.margin ?? null, notional: reservationRoot ? null : allocation?.notional ?? null,
      authorizedRisk: allocation?.requestedRisk ?? null, reservationRootId: reservationRoot?.intentId ?? null, createdAt: Date.now() };
    // Reject malformed command terms before changing either the ledger or its controlling reservation.
    validateLedger({ ...ledger, intents: { ...ledger.intents, [idempotencyKey]: record } }, configuration.accounts);
    if (reservationRoot) {
      // Replacement and original cannot both consume the full budget, yet either can still be effective until reconciled.
      reservationRoot.risk = Decimal.max(reservationRoot.risk, allocation.executableRisk).toFixed();
      reservationRoot.margin = Decimal.max(reservationRoot.margin, allocation.margin).toFixed();
      reservationRoot.notional = Decimal.max(reservationRoot.notional, allocation.notional).toFixed();
    }
    ledger.intents[idempotencyKey] = record; await persist();
    try { Object.assign(record, operation === 'cancel' ? await adapter.cancel(known, idempotencyKey) : operation === 'modify' ? await adapter.modify(intent, known) : await adapter.submit(intent)); }
    catch (error) { record.status = error instanceof PreDispatchRejectedError ? 'rejected' : 'unknown'; record.message = error instanceof PreDispatchRejectedError ? 'Local execution validation rejected the command before dispatch; no order was sent' : 'Submission outcome unknown; inspect authoritative orders/fills and the venue interface. Do not retry.'; }
    await persist(); return record;
  }
  async function reconcile(body) {
    const record = ledger.intents[body.intentId];
    const account = configuration.accounts.find(a => a.id === body.accountId);
    if (!record || !account || record.scope !== accountScope(account)) throw Error('Reconciliation intent/account mismatch');
    const adapter = adapters.get(account.id);
    if (account.identity.venue === 'lighter' && (!Number.isSafeInteger(record.nativeMarketId) || record.productKind !== 'perp')) return { ...record, reconciliation: 'unknown', accountFlat: false, message: 'Legacy intent has no native instrument proof; reservation retained for manual review' };
    let terminal = await adapter.reconcile(record.clientOrderId, record.base, record.nativeMarketId, record.productKind,['cancel','modify'].includes(record.operation)?record.orderId:undefined);
    if(terminal==='terminal')for(const child of Object.values(record.execution?.protection??{})){
      if(await adapter.reconcile(child.clientOrderId,record.base,record.nativeMarketId,record.productKind)!=='terminal'){terminal='unknown';break;}
    }
    if(record.operation==='cancel'&&terminal==='terminal'){record.orderTerminal=true;record.message='Native order is terminal; cancellation may have raced a fill';await persist();}
    // Observe terminal state first, then obtain a fresh full snapshot; a pre-terminal flat read may predate a racing fill.
    const snapshot = await adapter.readAccount();
    if (snapshot.scope !== record.scope || snapshot.accountId !== account.id || snapshot.venue !== account.identity.venue || snapshot.environment !== account.environment || !Number.isFinite(snapshot.asOf) || snapshot.asOf > Date.now() || Date.now()-snapshot.asOf>15000) throw Error('Reconciliation account identity or freshness changed');
    if(record.operation==='modify'&&snapshot.ordersComplete){
      if(terminal==='terminal'){record.orderTerminal=true;record.message='Native order is terminal; modification may have raced a fill or cancellation';await persist();}
      else if(observesModification(record,snapshot)){record.modificationObserved=true;record.message='Reviewed modification observed in authenticated native order state';await persist();}
    }
    if(record.execution?.reduceOnly&&record.execution?.kind==='ioc'&&terminal==='terminal'&&snapshot.ordersComplete){record.orderTerminal=true;record.message='Reduction order is terminal; inspect remaining position and protection';await persist();}
    const exclusive=hasExclusiveReservation(ledger.intents[record.reservationRootId??record.intentId]);
    const baseFlat = snapshot.ordersComplete && (!exclusive||!snapshot.positions.some(p=>!new Decimal(p.size).isZero())&&!snapshot.orders.length) && !snapshot.positions.some(p => p.symbol === record.base && !new Decimal(p.size).isZero()) && !snapshot.orders.some(o => o.symbol === record.base);
    if (terminal === 'terminal' && baseFlat && snapshot.ordersComplete) {
      const rootId = record.reservationRootId ?? record.intentId;
      for (const related of Object.values(ledger.intents).filter(x => x.scope === record.scope && (x.intentId === rootId || x.reservationRootId === rootId))) {
        related.risk = null; related.margin = null; related.notional = null; related.reconciledFlat = true; related.message = 'Authoritative terminal order and fresh account snapshot confirm flat; reservation released';
      }
      await persist();
    }
    return { ...record, reconciliation: terminal, accountFlat: baseFlat };
  }
  let closing=false,closePromise,accountRead;
  const server = createServer(async (request, response) => {
    if(closing){response.writeHead(503);response.end(JSON.stringify({error:'Execution service is closing'}));return;}
    const cors = request.headers.origin === origin && request.headers.host === host;
    if (cors) { response.setHeader('Access-Control-Allow-Origin', origin); response.setHeader('Vary', 'Origin'); }
    response.setHeader('Cache-Control', 'no-store'); response.setHeader('Content-Type', 'application/json');
    if (request.method === 'OPTIONS' && cors) { response.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type'); response.setHeader('Access-Control-Allow-Methods', 'GET,POST'); response.writeHead(204); response.end(); return; }
    if (!authorizeRequest(request, token, origin, host)) { response.writeHead(403); response.end(JSON.stringify({ error: 'Loopback host, allowed origin and service authentication required' })); return; }
    try {
      if(request.method==='GET'&&request.url.startsWith('/v1/account-events?')){
        const url=new URL(request.url,'http://127.0.0.1'),cursor=url.searchParams.get('cursor');
        if(url.pathname!=='/v1/account-events'||url.searchParams.size!==1||cursor===null||cursor.length>100)throw Error('Invalid account event cursor');
        const abort=new AbortController();const release=()=>abort.abort();response.once('close',release);
        try{const result=await invalidations.wait(cursor,abort.signal);if(!response.destroyed)response.end(JSON.stringify(result));}finally{response.removeListener('close',release);}
        return;
      }
      if (request.method === 'GET' && request.url === '/v1/accounts') {
        if(!accountRead)accountRead=Promise.all(configuration.accounts.map(async account => {const adapter=adapters.get(account.id);const verification=account.identity.venue==='lighter'?await adapter.verifyCredential():undefined;const snapshot=await adapter.readAccount();if(account.identity.venue==='lighter'){try{const activity=await adapter.readRecentActivity();snapshot.fills=activity.fills;snapshot.orderHistory=activity.orders;snapshot.historyCoverage=activity.coverage;}catch{snapshot.historyCoverage={fillsMore:true,ordersMore:true,asOf:0,error:'Recent activity unavailable; account and working orders remain separate'};}}return {account,verification,snapshot};})).finally(()=>{accountRead=undefined;});
        const state=await accountRead;
        response.end(JSON.stringify({ environment: readOnly?'mainnet':'testnet', executionEnabled:!readOnly, allowUnprotectedEntries:!readOnly&&configuration.allowUnprotectedEntries===true, accounts: state, intents: Object.values(ledger.intents) })); return;
      }
      if(readOnly){response.writeHead(403);response.end(JSON.stringify({error:'Mainnet service permits authenticated account reads only'}));return;}
      if (request.method !== 'POST' || !['/v1/commands', '/v1/reconcile'].includes(request.url) || !request.headers['content-type']?.startsWith('application/json')) throw Error('Unsupported testnet service route');
      let data = ''; for await (const chunk of request) { data += chunk; if (data.length > 32_000) throw Error('Command too large'); }
      if(closing)throw Error('Execution service is closing; command not admitted');
      const body = JSON.parse(data);
      const next = commandLane.catch(() => {}).then(() => request.url === '/v1/reconcile' ? reconcile(body) : command(body)); commandLane = next;
      try { response.end(JSON.stringify(await next)); }
      catch(error){
        // Every mutation is durably recorded before dispatch and records are never deleted here.
        // Absence under the command owner proves this new entry was not admitted.
        if(request.url==='/v1/commands'&&['place','modify','cancel'].includes(body.operation)&&typeof body.idempotencyKey==='string'&&!Object.hasOwn(ledger.intents,body.idempotencyKey)){
          response.writeHead(400);response.end(JSON.stringify({admission:'not-recorded',intentId:body.idempotencyKey,accountId:body.accountId,error:String(error.message??'Entry rejected before dispatch').slice(0,300)}));return;
        }
        throw error;
      }
    } catch (error) { response.writeHead(400); response.end(JSON.stringify({ error: String(error.message ?? 'Command rejected').slice(0, 300) })); }
  });
  try { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); }); }
  catch (error) { for (const a of adapters.values()) a.dispose(); await Promise.all(bridges.map(b=>b.close())); await releaseLocks(); throw error; }
  return { server, close: () => {closing=true;invalidations.close();return closePromise??=(async()=>{ await new Promise(resolve => server.close(resolve)); await commandLane.catch(() => {});await accountRead?.catch(()=>{}); for (const a of adapters.values()) a.dispose(); await Promise.all(bridges.map(b=>b.close())); await releaseLocks(); })();} };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const configuration = await readPrivateConfiguration(process.env.IQ_TRADING_TESTNET_CONFIG);
  const service = await createTestnetService({ configuration, token: process.env.IQ_TRADING_TESTNET_TOKEN,
    origin: process.env.IQ_TRADING_TESTNET_ORIGIN, port: Number(process.env.IQ_TRADING_TESTNET_PORT ?? 8789), ledgerPath: process.env.IQ_TRADING_TESTNET_LEDGER });
  process.stdout.write('Testnet signing service listening on loopback. Credentials and bearer token are not logged.\n');
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void service.close().then(() => process.exit(0)); });
}
