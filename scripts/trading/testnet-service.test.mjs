import {reviewedOrderTerms} from '../../src/trading/order-modification.ts';
import {accountScope,credentialScope} from '../../src/trading/foundation/domain.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestnetService, createLighterReadOnlyService, authorizeRequest, clientOrderId, validateConfiguration, lighterChildEnvironment, atomicWriteLedger, validateLedger } from './testnet-service.mjs';
import { rehearsalAccounts, simulatedSnapshot } from '../../src/trading/foundation/simulator.ts';

const account = { ...rehearsalAccounts()[0], mode: 'read-only' };
const configuration = { accounts: [account], credentialEnvs: { [account.id]: 'IQ_TEST_DEDICATED_AGENT' } };
const token = 'test-only-random-token-never-a-wallet-secret';
const origin = 'http://127.0.0.1:4173';
let port = 19850;
function testPlan() { return { id: 'plan-1', version: 1, base: 'BTC', side: 'buy', entry: '100000', stop: '99000', risk: { mode: 'equity-percent', value: '0.5' }, stopMode: 'absolute', targets: [], stopPercent: '100', slippageBps: '0', maxDriftBps: '50', maxDelayMs: 30_000, createdAt: Date.now() }; }
async function harness(options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'iq-testnet-service-')), ledgerPath = join(directory, 'ledger.json');
  let submitted = 0, canceled = 0, modified = 0, lastModified;
  let activeConfiguration = options.configuration ?? configuration;
  const snapshot = { ...simulatedSnapshot(account, Date.now()), permission: 'testnet-authorized', orders: options.orders ?? [] };
  const adapter = {
    readAccount: async () => ({ ...snapshot, asOf: Date.now() }),
    readMarket: async () => ({ spec: { venue: 'hyperliquid', environment: 'testnet', base: 'BTC', quote: 'USDC', payoff: 'linear', marketId: 0, sizeDecimals: 5, priceDecimals: 1, significantFigures: null, minSize: '0.00001', minNotional: '10', maxLeverage: '5', makerFeeBps: '0', takerFeeBps: '0' }, quote: { venue: 'hyperliquid', environment: 'testnet', base: 'BTC', bid: '100000', ask: '100000', mark: '100000', triggerSource: 'Fixture', asOf: Date.now() } }),
    submit: async intent => { options.onSubmit?.(intent); submitted++; if (options.uncertain) throw Error('Accepted at venue, ACK lost'); return { intentId: intent.id, status: 'acknowledged', orderId: '123', transactionId: null, message: 'Fixture acknowledgment' }; },
    cancel: async (_order, id) => { canceled++; return { intentId: id, status: 'acknowledged', orderId: '123', transactionId: null, message: 'Fixture cancel acknowledgment' }; },
    modify: async (intent, order) => { modified++; lastModified = intent; return { intentId: intent.id, status: 'acknowledged', orderId: order.orderId, transactionId: null, message: 'Fixture native modify' }; },
    reconcile: async () => { options.onTerminal?.(snapshot); return options.terminal ? 'terminal' : 'unknown'; }, dispose() {},
  };
  const selectedPort = port++;
  let service = await createTestnetService({ configuration: activeConfiguration, token, origin, port: selectedPort, ledgerPath, ownershipDirectory:join(directory,'owners'), adapterFactory: () => adapter });
  const request = (path, body, overrides = {}) => fetch(`http://127.0.0.1:${selectedPort}${path}`, { method: body ? 'POST' : 'GET', headers: { Origin: origin, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...overrides }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { request, ledgerPath, submitted: () => submitted, canceled: () => canceled, modified: () => modified, lastModified: () => lastModified, snapshot,
    restart: async (nextConfiguration = activeConfiguration) => { await service.close(); activeConfiguration = nextConfiguration; service = await createTestnetService({ configuration: activeConfiguration, token, origin, port: selectedPort, ledgerPath, ownershipDirectory:join(directory,'owners'), adapterFactory: () => adapter }); },
    close: async () => { await service.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('service configuration refuses mainnet, simulation and missing credential scope', () => {
  for (const change of [{ environment: 'mainnet' }, { mode: 'simulated' }]) assert.throws(() => validateConfiguration({ ...configuration, accounts: [{ ...account, ...change }] }));
  assert.throws(() => validateConfiguration({ accounts: [account] }));
});
test('exact Host + Origin + bearer authentication rejects foreign origins and DNS rebinding', () => {
  const request = { headers: { host: '127.0.0.1:8789', origin, authorization: `Bearer ${token}` } };
  assert.equal(authorizeRequest(request, token, origin, '127.0.0.1:8789'), true);
  for (const change of [{ host: 'evil.example:8789' }, { origin: 'https://evil.example' }, { authorization: 'Bearer wrong' }, { origin: undefined }]) assert.equal(authorizeRequest({ headers: { ...request.headers, ...change } }, token, origin, '127.0.0.1:8789'), false);
});
test('venue client IDs use independent 128-bit hex and 48-bit integer representations', () => {
  assert.match(clientOrderId('hyperliquid', 'same-intent'), /^0x[\da-f]{32}$/);
  assert.ok(BigInt(clientOrderId('lighter', 'same-intent')) <= 281474976710655n);
  assert.equal(clientOrderId('lighter', 'same-intent'), clientOrderId('lighter', 'same-intent'));
});
test('signer process receives exactly its key and public indices, never another account credential', () => {
  const lighter = { ...rehearsalAccounts()[2], mode: 'read-only' };
  const env = lighterChildEnvironment(lighter, 'fixture-dedicated-key', { PATH: '/usr/bin', OTHER_PRIVATE_KEY: 'excluded', IQ_TRADING_TESTNET_TOKEN: 'excluded', IQ_TEST_DEDICATED_AGENT: 'excluded' });
  assert.equal(env.IQ_LIGHTER_API_KEY_INDEX, '2'); assert.equal(env.IQ_LIGHTER_ACCOUNT_INDEX, '1'); assert.equal(env.IQ_LIGHTER_API_PRIVATE_KEY, 'fixture-dedicated-key');
  assert.equal(env.OTHER_PRIVATE_KEY, undefined); assert.equal(env.IQ_TRADING_TESTNET_TOKEN, undefined);
  assert.equal(env.IQ_TEST_DEDICATED_AGENT, undefined);
});
test('requests reject missing auth, unknown accounts, mainnet confirmation and unsupported routes', async () => {
  const h = await harness();
  try {
    assert.equal((await h.request('/v1/accounts', undefined, { Authorization: 'Bearer wrong' })).status, 403);
    for (const body of [{ accountId: 'other', confirmation: 'TESTNET' }, { accountId: account.id, confirmation: 'MAINNET' }]) assert.equal((await h.request('/v1/commands', { operation: 'place', idempotencyKey: 'one', plan: testPlan(), ...body })).status, 400);
    assert.equal((await h.request('/withdraw', {})).status, 400); assert.equal(h.submitted(), 0);
  } finally { await h.close(); }
});
test('persisted idempotency survives reload; credentials never enter ledger', async () => {
  const h = await harness(), body = { operation: 'place', accountId: account.id, confirmation: 'TESTNET', idempotencyKey: 'once', plan: testPlan() };
  try {
    const first = await (await h.request('/v1/commands', body)).json(); assert.equal(first.status, 'acknowledged');
    await h.restart(); const second = await (await h.request('/v1/commands', body)).json(); assert.equal(second.intentId, 'once'); assert.equal(h.submitted(), 1);
    assert.equal((await h.request('/v1/commands', { ...body, kind: 'post-only' })).status, 400);
    const disk = await readFile(h.ledgerPath, 'utf8'); assert.ok(!disk.includes(token)); assert.ok(!disk.includes('IQ_TEST_DEDICATED_AGENT')); assert.ok(!disk.includes('privateKey'));
  } finally { await h.close(); }
});
test('lost ACK is unknown after restart and a new id cannot spend its reservation', async () => {
  const h = await harness({ uncertain: true }), body = { operation: 'place', accountId: account.id, confirmation: 'TESTNET', idempotencyKey: 'unknown', plan: testPlan() };
  try {
    assert.equal((await (await h.request('/v1/commands', body)).json()).status, 'unknown'); await h.restart();
    assert.equal((await (await h.request('/v1/commands', body)).json()).status, 'unknown'); assert.equal(h.submitted(), 1);
    assert.equal((await h.request('/v1/commands', { ...body, idempotencyKey: 'same-plan-retry' })).status, 400);
    assert.equal((await h.request('/v1/commands', { ...body, idempotencyKey: 'retry', plan: { ...body.plan, id: 'plan-2' } })).status, 400); assert.equal(h.submitted(), 1);
  } finally { await h.close(); }
});
test('emergency cancel needs known account order but no fresh chart or quote', async () => {
  const order = { accountId: account.id, symbol: 'BTC', orderId: '123', clientOrderId: '0x11111111111111111111111111111111', size: '0.01', price: '100000', side: 'buy', reduceOnly: false, status: 'open' };
  const h = await harness({ orders: [order] });
  try {
    const body = { operation: 'cancel', accountId: account.id, orderId: '123', confirmation: 'TESTNET', idempotencyKey: 'cancel' };
    assert.equal((await (await h.request('/v1/commands', body)).json()).status, 'acknowledged'); assert.equal(h.canceled(), 1);
    assert.equal((await h.request('/v1/commands', { ...body, idempotencyKey: 'wrong', orderId: '999' })).status, 400);
  } finally { await h.close(); }
});
test('only authoritative terminal order AND flat account release a reservation', async () => {
  const h = await harness({ terminal: true });
  try {
    await h.request('/v1/commands', { operation: 'place', accountId: account.id, confirmation: 'TESTNET', idempotencyKey: 'entry', plan: testPlan() });
    h.snapshot.positions = [{ symbol: 'BTC', size: '0.01' }];
    const open = await (await h.request('/v1/reconcile', { accountId: account.id, intentId: 'entry' })).json(); assert.ok(open.risk);
    h.snapshot.positions = [];
    const flat = await (await h.request('/v1/reconcile', { accountId: account.id, intentId: 'entry' })).json(); assert.equal(flat.risk, null); assert.equal(flat.reconciledFlat, true);
  } finally { await h.close(); }
});
test('renaming an execution account across restart cannot bypass a lost-ACK reservation', async () => {
  const h = await harness({ uncertain: true }), p = testPlan();
  try {
    await h.request('/v1/commands', { operation: 'place', accountId: account.id, confirmation: 'TESTNET', idempotencyKey: 'uncertain', plan: p });
    const renamed = { ...account, id: 'renamed-account', name: 'Recreated account' };
    h.snapshot.accountId = renamed.id;
    await h.restart({ accounts: [renamed], credentialEnvs: { [renamed.id]: 'IQ_TEST_DEDICATED_AGENT' } });
    const result = await h.request('/v1/commands', { operation: 'place', accountId: renamed.id, confirmation: 'TESTNET', idempotencyKey: 'renamed-retry', plan: p });
    assert.equal(result.status, 400); assert.match((await result.json()).error, /unresolved entry reservation/); assert.equal(h.submitted(), 1);
  } finally { await h.close(); }
});
test('native modification preserves client ID and reserves max original/replacement instead of double spending', async () => {
  const limited = { ...account, policy: { ...account.policy, maxRiskCash: '10' } }, h = await harness({ configuration: { accounts: [limited], credentialEnvs: configuration.credentialEnvs } }), p = testPlan();
  try {
    const entry = await (await h.request('/v1/commands', { operation: 'place', accountId: account.id, confirmation: 'TESTNET', idempotencyKey: 'entry', plan: p })).json();
    h.snapshot.orders = [{ accountId: account.id, orderId: '123', clientOrderId: entry.clientOrderId, symbol: 'BTC', size: '0.01', price: '100000', side: 'buy', reduceOnly: false }];
    const result = await (await h.request('/v1/commands', { operation: 'modify', accountId: account.id, orderId: '123', confirmation: 'TESTNET', idempotencyKey: 'modify', plan: { ...p, stop: '98000' } })).json();
    assert.equal(result.status, 'acknowledged'); assert.equal(h.modified(), 1); assert.equal(h.lastModified().clientOrderId, entry.clientOrderId);
    const disk = JSON.parse(await readFile(h.ledgerPath, 'utf8')); assert.equal(disk.intents.entry.risk, '10'); assert.equal(disk.intents.modify.risk, null); assert.equal(disk.intents.modify.reservationRootId, 'entry');
  } finally { await h.close(); }
});
test('terminal observation must precede the fresh snapshot used for flat release', async () => {
  const h = await harness({ terminal: true, onTerminal: snapshot => { snapshot.positions = [{ symbol: 'BTC', size: '0.01' }]; } });
  try {
    await h.request('/v1/commands', { operation: 'place', accountId: account.id, confirmation: 'TESTNET', idempotencyKey: 'entry', plan: testPlan() });
    const result = await (await h.request('/v1/reconcile', { accountId: account.id, intentId: 'entry' })).json();
    assert.equal(result.accountFlat, false); assert.ok(result.risk); assert.notEqual(result.reconciledFlat, true);
  } finally { await h.close(); }
});
test('atomic ledger durability syncs the file and renamed parent directory before dispatch can proceed', async () => {
  const events = [];
  await atomicWriteLedger('/private/ledger.json', { version: 1, intents: {} }, {
    open: async path => ({ writeFile: async () => events.push('write-file'), sync: async () => events.push(path.endsWith('.tmp') ? 'sync-file' : 'sync-directory'), close: async () => {} }),
    rename: async () => events.push('rename'),
  });
  assert.deepEqual(events, ['write-file', 'sync-file', 'rename', 'sync-directory']);
});
test('malformed ledgers fail closed and initialization releases the local writer lock', async () => {
  for (const intents of [[], null, { broken: null }, { broken: [] }, { broken: { scope: 'missing-fields' } }]) assert.throws(() => validateLedger({ version: 1, intents }, [account]));
  const directory = await mkdtemp(join(tmpdir(), 'iq-ledger-malformed-')), ledgerPath = join(directory, 'ledger.json');
  try {
    await writeFile(ledgerPath, JSON.stringify({ version: 1, intents: [] }));
    await assert.rejects(createTestnetService({ configuration, token, origin, port: port++, ledgerPath, adapterFactory: () => { throw Error('must not initialize'); } }), /Invalid durable/);
    await assert.rejects(access(`${ledgerPath}.lock`));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
test('account ID cannot be repointed to another native execution scope with unresolved history', async () => {
  const h = await harness({ uncertain: true });
  try {
    await h.request('/v1/commands', { operation: 'place', accountId: account.id, confirmation: 'TESTNET', idempotencyKey: 'entry', plan: testPlan() });
    const disk = JSON.parse(await readFile(h.ledgerPath, 'utf8'));
    assert.throws(() => validateLedger(disk, [{ ...account, identity: { ...account.identity, executionAddress: `0x${'9'.repeat(40)}` } }]), /repointed/);
  } finally { await h.close(); }
});

test('a second ledger cannot create another execution owner and close is idempotent',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-service-owner-')),ownershipDirectory=join(directory,'owners');
 const adapter={dispose(){}};let first,second;
 try{
  first=await createTestnetService({configuration,token,origin,port:port++,ledgerPath:join(directory,'first.json'),ownershipDirectory,adapterFactory:()=>adapter});
  await assert.rejects(async()=>{second=await createTestnetService({configuration,token,origin,port:port++,ledgerPath:join(directory,'second.json'),ownershipDirectory,adapterFactory:()=>adapter});},/already owned/);
  await Promise.all([first.close(),first.close()]);first=null;
 }finally{await second?.close();await first?.close();await rm(directory,{recursive:true,force:true});}
});

test('configuration rejects aliases that would create multiple signer adapters for one identity',()=>{
 const alias={...account,id:'second-display-name',name:'Second display name'};
 assert.throws(()=>validateConfiguration({accounts:[account,alias],credentialEnvs:{[account.id]:'KEY_ONE',[alias.id]:'KEY_TWO'}}),/cannot be registered twice/);
 const sharedKey={...alias,identity:{...account.identity,executionAddress:`0x${'b'.repeat(40)}`}};
 assert.throws(()=>validateConfiguration({accounts:[account,sharedKey],credentialEnvs:{[account.id]:'KEY_ONE',[alias.id]:'KEY_TWO'}}),/Duplicate native/);
});

test('ownership remains held until an admitted uncertain command drains during concurrent close',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-service-drain-')),ownershipDirectory=join(directory,'owners'),ledgerPath=join(directory,'ledger.json');
 let releaseSubmit,entered;const submitted=new Promise(resolve=>entered=resolve),barrier=new Promise(resolve=>releaseSubmit=resolve);let disposed=false;
 const snapshot={...simulatedSnapshot(account,Date.now()),permission:'testnet-authorized'};
 const adapter={readAccount:async()=>({...snapshot,asOf:Date.now()}),readMarket:async()=>({spec:{venue:'hyperliquid',environment:'testnet',base:'BTC',quote:'USDC',payoff:'linear',marketId:0,sizeDecimals:5,priceDecimals:1,significantFigures:null,minSize:'0.00001',minNotional:'10',maxLeverage:'5',makerFeeBps:'0',takerFeeBps:'0'},quote:{venue:'hyperliquid',environment:'testnet',base:'BTC',bid:'100000',ask:'100000',mark:'100000',triggerSource:'Fixture',asOf:Date.now()}}),submit:async()=>{entered();await barrier;throw Error('Uncertain after dispatch');},dispose(){disposed=true;}};
 let service,closing;
 try{
  const selectedPort=port++;service=await createTestnetService({configuration,token,origin,port:selectedPort,ledgerPath,ownershipDirectory,adapterFactory:()=>adapter});
  const request=fetch(`http://127.0.0.1:${selectedPort}/v1/commands`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({operation:'place',accountId:account.id,confirmation:'TESTNET',idempotencyKey:'drain',plan:testPlan()})});
  await submitted;closing=service.close();assert.equal(service.close(),closing);assert.equal(disposed,false);
  await assert.rejects(createTestnetService({configuration,token,origin,port:port++,ledgerPath:join(directory,'other.json'),ownershipDirectory,adapterFactory:()=>adapter}),/already owned/);
  releaseSubmit();assert.equal((await (await request).json()).status,'unknown');await closing;assert.equal(disposed,true);
  const ledger=JSON.parse(await readFile(ledgerPath,'utf8'));assert.equal(ledger.intents.drain.status,'unknown');assert.ok(ledger.intents.drain.risk);
 }finally{releaseSubmit?.();await closing;await service?.close();await rm(directory,{recursive:true,force:true});}
});


test('mainnet read-only service verifies credentials and exposes no mutation routes',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-read-only-')),a={...rehearsalAccounts()[2],mode:'read-only',environment:'mainnet'};
 let service;let verified=0,read=0,mutations=0;
 const adapter={verifyCredential:async()=>{verified++;return {accountIndex:a.identity.accountIndex,apiKeyIndex:a.identity.apiKeyIndex,verifiedAt:Date.now(),validUntil:0,marketIds:[0,1],series:[],allowedIps:[]};},readAccount:async()=>{read++;return {...simulatedSnapshot(a,Date.now()),permission:'read-only',fillsComplete:false};},submit:async()=>{mutations++;},dispose(){}};
 try{
  const selectedPort=port++;service=await createLighterReadOnlyService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath:join(directory,'mainnet.json'),ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
  const request=(path,method='GET')=>fetch(`http://127.0.0.1:${selectedPort}${path}`,{method,headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})});
  const result=await (await request('/v1/accounts')).json();assert.equal(result.environment,'mainnet');assert.equal(result.executionEnabled,false);assert.equal(result.accounts[0].verification.accountIndex,a.identity.accountIndex);assert.equal(result.accounts[0].snapshot.permission,'read-only');assert.equal(verified,1);assert.equal(read,1);
  const events=await (await request('/v1/account-events?cursor=')).json();assert.equal(events.changed,true);assert.equal(typeof events.cursor,'string');assert.equal(read,1);
  for(const path of ['/v1/commands','/v1/reconcile','/withdraw','/transfer','/keys'])assert.equal((await request(path,'POST')).status,403);
  assert.equal(mutations,0);
  adapter.verifyCredential=async()=>{throw Error('Key restrictions unavailable');};assert.equal((await request('/v1/accounts')).status,400);assert.equal(read,1);
  const admitted=new Promise(resolve=>service.server.once('request',resolve));
  const waiting=request(`/v1/account-events?cursor=${encodeURIComponent(events.cursor)}`);await admitted;
  const closing=service.close();assert.equal(service.close(),closing);const drained=await waiting;assert.equal(drained.status,400);assert.match((await drained.json()).error,/closed/);await closing;assert.equal(service.server.listening,false);assert.equal(read,1);
 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});

test('Lighter reduction uses exact native position identity rather than a matching display symbol',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-native-reduce-')),a={...rehearsalAccounts()[2],mode:'read-only'};
 let service,marketId=99,mutations=0;
 const adapter={readAccount:async()=>({...simulatedSnapshot(a,Date.now()),permission:'testnet-authorized',ordersComplete:true,positions:[{symbol:'BTC',nativeMarketId:marketId,productKind:'perp',size:'0.01'}]}),readMarket:async()=>({spec:{marketId:1,venue:'lighter',environment:'testnet',base:'BTC',priceDecimals:1,significantFigures:null},quote:{venue:'lighter',environment:'testnet',base:'BTC',bid:'100000',ask:'100001',asOf:Date.now()}}),submit:async intent=>{mutations++;return {intentId:intent.id,status:'acknowledged',orderId:'1',transactionId:null,message:'Fixture'};},dispose(){}};
 try{
  const selectedPort=port++;service=await createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath:join(directory,'ledger.json'),ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
  const request=(id,scope={nativeMarketId:1,productKind:'perp'})=>fetch(`http://127.0.0.1:${selectedPort}/v1/commands`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({operation:'place',accountId:a.id,scope:accountScope(a),credentialScope:credentialScope(a),idempotencyKey:id,confirmation:'TESTNET',...scope,reduceOnly:true,size:'0.005',plan:{...testPlan(),side:'sell'}})});
  const wrong=await request('wrong-market');assert.equal(wrong.status,400);assert.equal(mutations,0);
  marketId=1;
  for(const scope of [{},{nativeMarketId:99,productKind:'perp'},{nativeMarketId:1,productKind:'spot'}])assert.equal((await request('invalid-review',scope)).status,400);
  assert.equal(mutations,0);assert.equal((await request('correct-market')).status,200);assert.equal(mutations,1);
  assert.equal((await request('correct-market',{nativeMarketId:99,productKind:'perp'})).status,400);assert.equal(mutations,1);
  const ledger=JSON.parse(await readFile(join(directory,'ledger.json'),'utf8'));assert.equal(ledger.intents['correct-market'].nativeMarketId,1);assert.equal(ledger.intents['correct-market'].productKind,'perp');
  validateLedger(ledger,[a]);delete ledger.intents['correct-market'].nativeMarketId;delete ledger.intents['correct-market'].productKind;validateLedger(ledger,[a]);
  ledger.intents['correct-market'].nativeMarketId=99;assert.throws(()=>validateLedger(ledger,[a]),/native instrument/);
  delete ledger.intents['correct-market'].nativeMarketId;
  for(const field of ['risk','margin','notional'])ledger.intents['correct-market'][field]='1';
  await service.close();await writeFile(join(directory,'ledger.json'),JSON.stringify(ledger));
  service=await createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath:join(directory,'ledger.json'),ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
  const recovered=await (await fetch(`http://127.0.0.1:${selectedPort}/v1/reconcile`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({accountId:a.id,intentId:'correct-market'})})).json();
  assert.equal(recovered.reconciliation,'unknown');assert.equal(recovered.accountFlat,false);assert.equal(recovered.risk,'1');assert.equal(mutations,1);

 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});


test('fixed-size protected IOC entry keeps its reviewed price and size through persistence and dispatch',async()=>{
 let sent;const h=await harness({onSubmit:intent=>sent=intent});
 try{
  const body={operation:'place',accountId:account.id,confirmation:'TESTNET',idempotencyKey:'fixed-ioc',kind:'ioc',size:'0.001',plan:{...testPlan(),entry:'100010',slippageBps:'10'}};
  const result=await h.request('/v1/commands',body);assert.equal(result.status,200);assert.equal((await result.json()).status,'acknowledged');
  assert.equal(sent.size,'0.001');assert.equal(sent.price,'100010');assert.equal(sent.kind,'ioc');assert.equal(sent.slippageBps,'10');
  const ledger=JSON.parse(await readFile(h.ledgerPath,'utf8'));assert.deepEqual(ledger.intents['fixed-ioc'].execution,{side:'buy',size:'0.001',price:'100010',kind:'ioc',reduceOnly:false,slippageBps:'10',expiresAt:body.plan.createdAt+body.plan.maxDelayMs});validateLedger(ledger,[account]);
  await h.restart();
  assert.equal((await h.request('/v1/commands',body)).status,200);assert.equal(h.submitted(),1);
 }finally{await h.close();}
});
test('protected IOC rejects unbounded or unreachable prices before mutation',async()=>{
 const h=await harness();
 try{
  for(const entry of ['99999','100101','999999999']){
   const response=await h.request('/v1/commands',{operation:'place',accountId:account.id,confirmation:'TESTNET',idempotencyKey:'bad-ioc',kind:'ioc',size:'0.001',plan:{...testPlan(),entry,slippageBps:'10'}});
   assert.equal(response.status,400);assert.match((await response.json()).error,/slippage bound/);
  }
  assert.equal(h.submitted(),0);
  const relative=await h.request('/v1/commands',{operation:'place',accountId:account.id,confirmation:'TESTNET',idempotencyKey:'relative-ioc',kind:'ioc',plan:{...testPlan(),stopMode:'relative-distance'}});assert.equal(relative.status,400);assert.match((await relative.json()).error,/fixed reviewed price/);
 }finally{await h.close();}
});

for(const kind of ['ioc','limit','post-only'])test(`attached Lighter ${kind} persists every native child and requires their terminal proof before releasing risk`,async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-attached-entry-')),a={...rehearsalAccounts()[2],mode:'read-only'},ledgerPath=join(directory,'ledger.json');
 let service,sent,childrenTerminal=false;const reconciled=[];
 const adapter={
  readAccount:async()=>({...simulatedSnapshot(a,Date.now()),permission:'testnet-authorized',ordersComplete:true,tier:'Standard'}),
  readMarket:async()=>({spec:{venue:'lighter',environment:'testnet',base:'BTC',quote:'USDC',payoff:'linear',marketId:1,sizeDecimals:5,priceDecimals:1,significantFigures:null,minSize:'0.00001',minNotional:'10',maxLeverage:'5',makerFeeBps:'0',takerFeeBps:'0'},quote:{venue:'lighter',environment:'testnet',base:'BTC',bid:'100000',ask:'100001',mark:'100000',asOf:Date.now()}}),
  submit:async intent=>{sent=intent;const disk=JSON.parse(await readFile(ledgerPath,'utf8'));assert.deepEqual(disk.intents[intent.id].execution.protection,intent.protection);return {intentId:intent.id,status:'acknowledged',orderId:null,transactionId:'fixture-group',message:'Transaction submitted'};},
  reconcile:async id=>{reconciled.push(id);return id===sent.clientOrderId||childrenTerminal?'terminal':'unknown';},dispose(){}
 };
 try{
  const selectedPort=port++;service=await createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath,ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
  const request=(path,body)=>fetch(`http://127.0.0.1:${selectedPort}${path}`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const body={operation:'place',accountId:a.id,scope:accountScope(a),credentialScope:credentialScope(a),idempotencyKey:'attached',confirmation:'TESTNET',nativeMarketId:1,productKind:'perp',kind,size:'0.001',plan:{...testPlan(),entry:'100010',slippageBps:'50',targets:[{price:'102000',percent:'100'}]},protection:{stop:{triggerPrice:'99000',price:'98505'},target:{triggerPrice:'102000',price:'101490'}}};
  for(const wrong of [{scope:'lighter:testnet:999'},{credentialScope:'lighter:testnet:1:key:3'}]){const rejected=await request('/v1/commands',{...body,...wrong});assert.equal(rejected.status,400);assert.equal((await rejected.json()).admission,'not-recorded');assert.equal(sent,undefined);}
  const response=await request('/v1/commands',body);assert.equal(response.status,200);assert.equal((await response.json()).status,'acknowledged');
  assert.equal(sent.kind,kind);await service.close();
  service=await createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath,ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
  const ids=[sent.clientOrderId,sent.protection.stop.clientOrderId,sent.protection.target.clientOrderId];assert.equal(new Set(ids).size,3);
  const unresolved=await (await request('/v1/reconcile',{accountId:a.id,intentId:'attached'})).json();assert.equal(unresolved.reconciliation,'unknown');assert.ok(unresolved.risk);
  childrenTerminal=true;const terminal=await (await request('/v1/reconcile',{accountId:a.id,intentId:'attached'})).json();assert.equal(terminal.reconciliation,'terminal');assert.equal(terminal.risk,null);assert.ok(ids.every(id=>reconciled.includes(id)));
  const invalid=await request('/v1/commands',{...body,idempotencyKey:'wrong-stop',protection:{stop:{triggerPrice:'98000',price:'97510'}}});assert.equal(invalid.status,400);assert.match((await invalid.json()).error,/risk-plan stop/);
 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});

test('testnet account connection verifies Lighter key identity before exposing an authenticated snapshot',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-testnet-connect-')),a={...rehearsalAccounts()[2],mode:'read-only'};let service,verified=0,reads=0;
 const adapter={verifyCredential:async()=>{verified++;return {accountIndex:a.identity.accountIndex,apiKeyIndex:a.identity.apiKeyIndex,verifiedAt:Date.now(),validUntil:0,marketIds:[1],series:[],allowedIps:[]};},readAccount:async()=>{reads++;return {...simulatedSnapshot(a,Date.now()),permission:'testnet-authorized',fillsComplete:false};},dispose(){}};
 try{
  const selectedPort=port++;service=await createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath:join(directory,'ledger.json'),ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
  const request=()=>fetch(`http://127.0.0.1:${selectedPort}/v1/accounts`,{headers:{Origin:origin,Authorization:`Bearer ${token}`}});
  const response=await request();assert.equal(response.status,200);const value=await response.json();assert.equal(value.environment,'testnet');assert.equal(value.executionEnabled,true);assert.equal(value.accounts[0].snapshot.permission,'testnet-authorized');assert.equal(value.accounts[0].verification.apiKeyIndex,2);assert.equal(verified,1);assert.equal(reads,1);
  adapter.verifyCredential=async()=>{throw Error('Wrong key slot');};assert.equal((await request()).status,400);assert.equal(reads,1);
 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});

test('native Lighter cancellation uses no quote and terminal observation does not retire a live position',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-native-cancel-')),a={...rehearsalAccounts()[2],mode:'read-only'},ledgerPath=join(directory,'ledger.json');let service,cancels=0;
 const order={accountId:a.id,symbol:'BTC',nativeMarketId:1,productKind:'perp',orderId:'456',clientOrderId:'123',size:'0.01',price:'100000',side:'buy',reduceOnly:false,status:'open'};
 const adapter={readAccount:async()=>({...simulatedSnapshot(a,Date.now()),ordersComplete:true,orders:[order],positions:[{symbol:'BTC',nativeMarketId:1,productKind:'perp',size:'0.01'}]}),readMarket:async()=>{throw Error('Quote must not be requested');},cancel:async(known,id)=>{assert.equal(known,order);cancels++;return {intentId:id,status:'unknown',orderId:order.orderId,transactionId:null,message:'ACK lost'};},reconcile:async()=> 'terminal',dispose(){}};
 try{
  const selectedPort=port++;service=await createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath,ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
  const request=(path,body)=>fetch(`http://127.0.0.1:${selectedPort}${path}`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const body={operation:'cancel',accountId:a.id,scope:accountScope(a),credentialScope:credentialScope(a),confirmation:'TESTNET',idempotencyKey:'cancel-one',nativeMarketId:1,productKind:'perp',orderId:'456'};
  assert.equal((await request('/v1/commands',{...body,nativeMarketId:99})).status,400);assert.equal(cancels,0);
  assert.equal((await request('/v1/commands',body)).status,200);assert.equal((await request('/v1/commands',body)).status,200);assert.equal(cancels,1);
  const result=await (await request('/v1/reconcile',{accountId:a.id,intentId:'cancel-one'})).json();assert.equal(result.orderTerminal,true);assert.equal(result.accountFlat,false);assert.equal(result.reconciledFlat,undefined);assert.equal(JSON.parse(await readFile(ledgerPath,'utf8')).intents['cancel-one'].orderTerminal,true);
  const liveRead=adapter.readAccount;adapter.readAccount=async()=>({...await liveRead(),asOf:Date.now()-15001});assert.equal((await request('/v1/reconcile',{accountId:a.id,intentId:'cancel-one'})).status,400);assert.equal(JSON.parse(await readFile(ledgerPath,'utf8')).intents['cancel-one'].reconciledFlat,undefined);
 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});

test('Lighter reductions retain single-flight ownership through restart and release only terminal close proof',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-native-reduction-')),a={...rehearsalAccounts()[2],mode:'read-only'},ledgerPath=join(directory,'ledger.json');let service,submissions=0,terminal=false,positionSize='0.04';
 const adapter={readAccount:async()=>({...simulatedSnapshot(a,Date.now()),ordersComplete:true,orders:[],positions:[{symbol:'BTC',nativeMarketId:1,productKind:'perp',size:positionSize}]}),readMarket:async()=>({spec:{venue:'lighter',environment:'testnet',base:'BTC',quote:'USDC',payoff:'linear',marketId:1,sizeDecimals:5,priceDecimals:1,significantFigures:null,minSize:'0.00001',minNotional:'10',maxLeverage:'5',makerFeeBps:'0',takerFeeBps:'0'},quote:{venue:'lighter',environment:'testnet',base:'BTC',bid:'100000',ask:'100001',asOf:Date.now()}}),submit:async intent=>{submissions++;assert.equal(intent.reduceOnly,true);assert.equal(intent.size,'0.01');throw Error('ACK lost');},reconcile:async()=>terminal?'terminal':'unknown',dispose(){}};
 const selectedPort=port++,start=()=>createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath,ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
 try{
  service=await start();const request=(path,body)=>fetch(`http://127.0.0.1:${selectedPort}${path}`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const body={operation:'place',accountId:a.id,scope:accountScope(a),credentialScope:credentialScope(a),confirmation:'TESTNET',idempotencyKey:'close-one',nativeMarketId:1,productKind:'perp',kind:'ioc',reduceOnly:true,size:'0.01',reviewedPositionSize:'0.04',plan:{...testPlan(),side:'sell'}};
  assert.equal((await request('/v1/commands',{...body,reviewedPositionSize:'0.05'})).status,400);assert.equal(submissions,0);
  assert.equal((await (await request('/v1/commands',body)).json()).status,'unknown');await service.close();service=await start();
  assert.equal((await request('/v1/commands',{...body,idempotencyKey:'close-two'})).status,400);assert.equal(submissions,1);
  assert.equal((await request('/v1/commands',{...body,idempotencyKey:'entry-during-close',reduceOnly:false})).status,400);assert.equal(submissions,1);
  let result=await (await request('/v1/reconcile',{accountId:a.id,intentId:'close-one'})).json();assert.equal(result.orderTerminal,undefined);
  terminal=true;positionSize='0.03';result=await (await request('/v1/reconcile',{accountId:a.id,intentId:'close-one'})).json();assert.equal(result.orderTerminal,true);assert.equal(result.accountFlat,false);assert.equal(result.reconciledFlat,undefined);
  assert.equal((await request('/v1/commands',{...body,idempotencyKey:'close-two'})).status,400);assert.equal(submissions,1);
  assert.equal((await request('/v1/commands',{...body,idempotencyKey:'close-two',reviewedPositionSize:'0.03'})).status,200);assert.equal(submissions,2);
 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});

test('Lighter modification persists total-size and version terms before dispatch and survives restart',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-native-modify-')),a={...rehearsalAccounts()[2],mode:'read-only'},ledgerPath=join(directory,'ledger.json');let service,modifies=0,terminal=false;
 const order={accountId:a.id,symbol:'BTC',nativeMarketId:1,productKind:'perp',orderId:'456',clientOrderId:'123',size:'0.04',initialSize:'0.05',filledSize:'0.01',nativeVersion:8,price:'98000',triggerPrice:'99000',nativeType:'stop-loss-limit',side:'sell',reduceOnly:true,status:'pending'};
 const adapter={readAccount:async()=>({...simulatedSnapshot(a,Date.now()),ordersComplete:true,orders:[order],positions:[{symbol:'BTC',nativeMarketId:1,productKind:'perp',size:'0.04'}]}),readMarket:async()=>({spec:{venue:'lighter',environment:'testnet',base:'BTC',quote:'USDC',payoff:'linear',marketId:1,sizeDecimals:5,priceDecimals:1,significantFigures:null,minSize:'0.00001',minNotional:'10',maxLeverage:'5',makerFeeBps:'0',takerFeeBps:'0'},quote:{venue:'lighter',environment:'testnet',base:'BTC',bid:'100000',ask:'100001',asOf:Date.now()}}),modify:async intent=>{
  const record=JSON.parse(await readFile(ledgerPath,'utf8')).intents[intent.id];assert.equal(record.status,'unknown');assert.deepEqual(record.execution.nativeModification,{baseAmount:modifies===0?'3000':'3500',orderVersion:modifies===0?9:10,totalSize:modifies===0?'0.03':'0.035',nativeType:'stop-loss-limit'});assert.deepEqual(intent.nativeModification,record.execution.nativeModification);modifies++;throw Error('ACK lost');
 },reconcile:async(_client,_base,_market,_product,id)=>{assert.equal(id,'456');return terminal?'terminal':'unknown';},dispose(){}};
 const selectedPort=port++,start=()=>createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath,ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});
 try{
  service=await start();const request=body=>fetch(`http://127.0.0.1:${selectedPort}/v1/commands`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const body={operation:'modify',accountId:a.id,scope:accountScope(a),credentialScope:credentialScope(a),confirmation:'TESTNET',idempotencyKey:'modify-one',reviewedOrder:reviewedOrderTerms(order),nativeMarketId:1,productKind:'perp',orderId:'456',kind:'stop-loss',triggerPrice:'99000',reduceOnly:true,size:'0.02',plan:{...testPlan(),side:'sell',entry:'98000'}};
  assert.equal((await (await request(body)).json()).status,'unknown');assert.equal(modifies,1);await service.close();service=await start();assert.equal((await (await request(body)).json()).status,'unknown');assert.equal(modifies,1);
  const reconcile=async(intentId='modify-one')=> (await fetch(`http://127.0.0.1:${selectedPort}/v1/reconcile`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({accountId:a.id,intentId})})).json();
  assert.equal((await request({...body,idempotencyKey:'overlap'})).status,400);assert.equal(modifies,1);
  assert.notEqual((await reconcile()).modificationObserved,true);
  Object.assign(order,{nativeVersion:9,initialSize:'0.03',size:'0.015',filledSize:'0.015'});
  const observed=await reconcile();assert.equal(observed.modificationObserved,true);assert.equal(observed.accountFlat,false);assert.notEqual(observed.reconciledFlat,true);assert.notEqual(observed.orderTerminal,true);
  await service.close();service=await start();assert.equal((await reconcile()).modificationObserved,true);
  assert.equal((await request({...body,idempotencyKey:'stale-review'})).status,400);assert.equal(modifies,1);
  order.filledSize='0.02';assert.equal((await request({...body,idempotencyKey:'invalid-proof',reviewedOrder:reviewedOrderTerms(order)})).status,400);assert.equal(modifies,1);assert.equal(JSON.parse(await readFile(ledgerPath,'utf8')).intents['invalid-proof'],undefined);
  order.filledSize='0.015';
  // A second review can now enter the command lane. The adapter deliberately loses its ACK again.
  assert.equal((await (await request({...body,idempotencyKey:'modify-two',reviewedOrder:reviewedOrderTerms(order)})).json()).status,'unknown');assert.equal(modifies,2);
  terminal=true;const ended=await reconcile('modify-two');assert.equal(ended.orderTerminal,true);assert.equal(ended.accountFlat,false);assert.notEqual(ended.reconciledFlat,true);
 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});

test('Lighter entry edits cannot replace the original stop risk plan across restart',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-entry-plan-')),a={...rehearsalAccounts()[2],mode:'read-only'},ledgerPath=join(directory,'ledger.json'),selectedPort=port++;
 let service,entry,order,child,modified=0;
 const adapter={readAccount:async()=>({...simulatedSnapshot(a,Date.now()),permission:'testnet-authorized',ordersComplete:true,tier:'Standard',orders:order?[order,...(child?[child]:[])]:[]}),
  readMarket:async()=>({spec:{venue:'lighter',environment:'testnet',base:'BTC',quote:'USDC',payoff:'linear',marketId:1,sizeDecimals:5,priceDecimals:1,significantFigures:null,minSize:'0.00001',minNotional:'10',maxLeverage:'5',makerFeeBps:'0',takerFeeBps:'0'},quote:{venue:'lighter',environment:'testnet',base:'BTC',bid:'100000',ask:'100001',mark:'100000',asOf:Date.now()}}),
  submit:async intent=>{entry=intent;return {intentId:intent.id,status:'acknowledged',orderId:'55',transactionId:'fixture-entry',message:'Submitted'};},
  modify:async intent=>{modified++;return {intentId:intent.id,status:'acknowledged',orderId:'55',transactionId:'fixture-edit',message:'Submitted'};},dispose(){}};
 const options={configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'}},token,origin,port:selectedPort,ledgerPath,ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter};
 const request=body=>fetch(`http://127.0.0.1:${selectedPort}/v1/commands`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
 try{
  service=await createTestnetService(options);const plan={...testPlan(),slippageBps:'50'};
  const body={operation:'place',accountId:a.id,scope:accountScope(a),credentialScope:credentialScope(a),confirmation:'TESTNET',idempotencyKey:'entry',nativeMarketId:1,productKind:'perp',kind:'limit',size:'0.001',plan,protection:{stop:{triggerPrice:'99000',price:'98505'}}};
  assert.equal((await request(body)).status,200);
  order={accountId:a.id,symbol:'BTC',nativeMarketId:1,productKind:'perp',orderId:'55',clientOrderId:entry.clientOrderId,side:'buy',size:'0.001',initialSize:'0.001',filledSize:'0',nativeVersion:1,price:'100000',reduceOnly:false,status:'open',nativeType:'limit',nativeTimeInForce:'good-till-time'};
  child={accountId:a.id,symbol:'BTC',nativeMarketId:1,productKind:'perp',orderId:'56',clientOrderId:entry.protection.stop.clientOrderId,side:'sell',size:'0',price:'98505',triggerPrice:'99000',reduceOnly:true,status:'pending',nativeType:'stop-loss-limit',triggerStatus:'parent-order'};
  await service.close();service=await createTestnetService(options);
  const modify={...body,operation:'modify',protection:undefined,orderId:'55',reviewedOrder:reviewedOrderTerms(order),idempotencyKey:'edit',plan:{...plan,entry:'100010',createdAt:Date.now()}};
  const rejected=await request({...modify,plan:{...modify.plan,stop:'99900'}});assert.equal(rejected.status,400);assert.equal(modified,0);
  assert.match((await rejected.json()).error,/original.*plan/i);
  for(const change of [{side:'sell'},{stopPercent:'50'},{slippageBps:'25'},{risk:{mode:'fixed-cash',value:'1'}},{targets:[{price:'102000',percent:'100'}]}]){
    assert.equal((await request({...modify,plan:{...modify.plan,...change}})).status,400);assert.equal(modified,0);
  }
  const saved=JSON.parse(await readFile(ledgerPath,'utf8'));assert.deepEqual(saved.intents.entry.entryPlan,plan);
  for(const change of [{stop:'NaN'},{stop:'99900'},{stopPercent:'50'},{base:'ETH'},{side:'sell'},{entry:'100001'}]){
    const broken=structuredClone(saved);Object.assign(broken.intents.entry.entryPlan,change);assert.throws(()=>validateLedger(broken,[a]));
  }
  const legacy=structuredClone(saved);delete legacy.intents.entry.entryPlan;assert.doesNotThrow(()=>validateLedger(legacy,[a]));
  await service.close();await writeFile(ledgerPath,JSON.stringify(legacy));service=await createTestnetService(options);
  const legacyEdit=await request(modify);assert.equal(legacyEdit.status,400);assert.match((await legacyEdit.json()).error,/original.*plan/i);assert.equal(modified,0);
  await service.close();await writeFile(ledgerPath,JSON.stringify(saved));service=await createTestnetService(options);
  const originalChild=child;child=null;assert.equal((await request(modify)).status,400);assert.equal(modified,0);child=originalChild;
  assert.equal((await request(modify)).status,200);assert.equal(modified,1);
 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});

 test('unprotected entry policy is explicit and defaults off',()=>{
 assert.equal(validateConfiguration(configuration).allowUnprotectedEntries,false);
 assert.equal(validateConfiguration({...configuration,allowUnprotectedEntries:true}).allowUnprotectedEntries,true);
 for(const value of ['true',1,null,{},[]])assert.throws(()=>validateConfiguration({...configuration,allowUnprotectedEntries:value}),/explicit boolean/);
 });

test('exclusive ledger restart retains unknown loss and rejects mixed authority',()=>{
 const a={...rehearsalAccounts()[2],mode:'read-only'},scope=accountScope(a);
 const authorization={authorizationKind:'unprotected-exclusive',acknowledgedUnknownLoss:true,id:'ticket-exclusive',version:0,base:'BTC',side:'buy',entry:'100000',size:'0.001',targets:[],slippageBps:'10',maxDriftBps:'50',maxDelayMs:30000,createdAt:1000};
 const root={intentId:'exclusive',accountId:a.id,signature:'a'.repeat(64),operation:'place',scope,environment:'testnet',planId:authorization.id,base:'BTC',nativeMarketId:1,productKind:'perp',clientOrderId:'123',reservationRootId:null,status:'unknown',createdAt:1000,risk:null,authorizedRisk:null,margin:'100',notional:'100',reservationKind:'unprotected-exclusive',entryAuthorization:authorization,execution:{side:'buy',size:'0.001',price:'100000',kind:'ioc',reduceOnly:false,slippageBps:'10',expiresAt:31000}};
 const ledger=r=>({version:1,intents:{exclusive:r}});
 assert.equal(validateLedger(ledger(root),[a]).intents.exclusive.risk,null);
 const targetOnly={...root,entryAuthorization:{...authorization,targets:[{price:'102000',percent:'100'}]},execution:{...root.execution,protection:{target:{clientOrderId:'456',price:'101900',triggerPrice:'102000'}}}};
 assert.doesNotThrow(()=>validateLedger(ledger(targetOnly),[a]));
 assert.throws(()=>validateLedger(ledger({...targetOnly,execution:root.execution}),[a]),/target/);
 assert.doesNotThrow(()=>validateLedger(ledger({...root,reconciledFlat:true,margin:null,notional:null}),[a]));
 for(const patch of [{risk:'0'},{authorizedRisk:'100'},{margin:null},{reservationKind:'other'},{entryPlan:testPlan()},{entryAuthorization:{...authorization,size:'0.002'}},{execution:{...root.execution,reduceOnly:true}},{execution:{...root.execution,protection:{stop:{clientOrderId:'456',price:'99000',triggerPrice:'99000'}}}}])assert.throws(()=>validateLedger(ledger({...root,...patch}),[a]));
 const second={...root,intentId:'second',clientOrderId:'124'};
 assert.throws(()=>validateLedger({version:1,intents:{exclusive:root,second}},[a]),/conflicts/);
});

for(const targetOnly of [false,true])test(`exclusive ${targetOnly?'target-only':'plain'} admission retains ownership through restart and terminal/flat proof`,async()=>{
 const directory=await mkdtemp(join(tmpdir(),'iq-exclusive-admit-')),a={...rehearsalAccounts()[2],mode:'read-only'},ledgerPath=join(directory,'ledger.json');let service,calls=0,childTerminal=false,foreignExposure=true,parentId;
 const snapshot={...simulatedSnapshot(a,Date.now()),permission:'testnet-authorized',tier:'standard'};
 const adapter={readAccount:async()=>({...snapshot,asOf:Date.now(),positions:calls&&foreignExposure?[{symbol:'ETH',nativeMarketId:0,productKind:'perp',size:'1'}]:[]}),readMarket:async()=>({spec:{venue:'lighter',environment:'testnet',base:'BTC',quote:'USDC',payoff:'linear',marketId:1,sizeDecimals:5,priceDecimals:1,significantFigures:null,minSize:'0.00001',minNotional:'10',maxLeverage:'1',takerFeeBps:'0'},quote:{venue:'lighter',environment:'testnet',base:'BTC',bid:'100000',ask:'100000',asOf:Date.now()}}),reconcile:async id=>id===parentId?'terminal':childTerminal?'terminal':'unknown',submit:async intent=>{parentId=intent.clientOrderId;calls++;const saved=JSON.parse(await readFile(ledgerPath,'utf8')).intents.exclusive;assert.equal(saved.reservationKind,'unprotected-exclusive');assert.equal(saved.risk,null);throw Error('uncertain');},dispose(){}};
 const authorization={authorizationKind:'unprotected-exclusive',acknowledgedUnknownLoss:true,id:'ticket-exclusive',version:0,base:'BTC',side:'buy',entry:'100000',size:'0.001',targets:targetOnly?[{price:'102000',percent:'100'}]:[],slippageBps:'10',maxDriftBps:'50',maxDelayMs:30000,createdAt:Date.now()};
 const body={operation:'place',confirmation:'TESTNET',accountId:a.id,scope:accountScope(a),credentialScope:credentialScope(a),idempotencyKey:'exclusive',entryAuthorization:authorization,nativeMarketId:1,productKind:'perp',kind:'limit',...(targetOnly?{protection:{target:{triggerPrice:'102000',price:'101898'}}}:{})};
 const start=async allow=>{const selectedPort=port++;service=await createTestnetService({configuration:{accounts:[a],credentialEnvs:{[a.id]:'FIXTURE_KEY'},allowUnprotectedEntries:allow},token,origin,port:selectedPort,ledgerPath,ownershipDirectory:join(directory,'owners'),adapterFactory:()=>adapter});return async (data,path='/v1/commands')=>{const response=await fetch(`http://127.0.0.1:${selectedPort}${path}`,{method:'POST',headers:{Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(data)});return {status:response.status,data:await response.json()};};};
 try{
  let request=await start(false);assert.equal((await request(body)).status,400);assert.equal(calls,0);
  const rejectBypasses=async()=>{
   const bypass={...body,idempotencyKey:'bypass',entryAuthorization:undefined,plan:testPlan(),protection:undefined,size:'0.001'};
   for(const patch of [{},{protection:{target:{triggerPrice:'102000',price:'101898'}}},{protection:{stop:{price:'98000',triggerPrice:'98000'}}},{plan:{...testPlan(),stopPercent:'50'},protection:{stop:{price:'98505',triggerPrice:'99000'}}}]){
    const rejected=await request({...bypass,...patch});assert.equal(rejected.status,400);assert.equal(rejected.data.admission,'not-recorded');assert.equal(calls,0);
   }
   try{assert.equal(JSON.parse(await readFile(ledgerPath,'utf8')).intents.bypass,undefined);}catch(error){if(error.code!=='ENOENT')throw error;}
  };await rejectBypasses();await service.close();
  request=await start(true);await rejectBypasses();assert.equal((await request(body)).data.status,'unknown');assert.equal(calls,1);await service.close();
  request=await start(false);assert.equal((await request(body)).data.status,'unknown');assert.equal(calls,1);
  assert.equal((await request({...body,idempotencyKey:'second'})).status,400);assert.equal(calls,1);
  const reconcile=()=>request({intentId:'exclusive',accountId:a.id},'/v1/reconcile');
  if(targetOnly){foreignExposure=false;await reconcile();assert.notEqual(JSON.parse(await readFile(ledgerPath,'utf8')).intents.exclusive.reconciledFlat,true);foreignExposure=true;}
  childTerminal=true;await reconcile();assert.notEqual(JSON.parse(await readFile(ledgerPath,'utf8')).intents.exclusive.reconciledFlat,true);
  foreignExposure=false;await reconcile();const released=JSON.parse(await readFile(ledgerPath,'utf8')).intents.exclusive;assert.equal(released.reconciledFlat,true);assert.equal(released.margin,null);assert.equal(released.risk,null);assert.equal(calls,1);
 }finally{await service?.close();await rm(directory,{recursive:true,force:true});}
});
test('watch-only Lighter identities cannot initialize authenticated mainnet or testnet owners',async()=>{
 const watch={id:'watch-only',name:'Watch',environment:'testnet',mode:'read-only',identity:{venue:'lighter',owner:`0x${'1'.repeat(40)}`,accountIndex:123,apiKeyIndex:null,authorization:'watch'},policy:{maxRiskCash:'100',maxGrossNotional:'10000',maxLeverage:'1'}};
 const config={accounts:[watch],credentialEnvs:{[watch.id]:'IQ_TEST_WATCH_MUST_NOT_BE_READ'}};
 assert.throws(()=>validateConfiguration(config),/explicitly allowlisted/);
 await assert.rejects(createLighterReadOnlyService({configuration:{...config,accounts:[{...watch,environment:'mainnet'}]}}),/explicitly allowlisted/);
});
test('encrypted credential references preserve native identity and require the trusted vault owner before startup',async()=>{
 const lighter={...account,id:'encrypted-lighter',identity:{venue:'lighter',owner:`0x${'1'.repeat(40)}`,accountIndex:123,apiKeyIndex:4}};
 const config={accounts:[lighter],credentialRefs:{[lighter.id]:'vault-credential-reference'}};
 assert.equal(validateConfiguration(config).accounts[0].identity.apiKeyIndex,4);
 assert.throws(()=>validateConfiguration({...config,credentialEnvs:{[lighter.id]:'IQ_AMBIGUOUS_KEY'}}),/unambiguous/);
 assert.throws(()=>validateConfiguration({...config,accounts:[{...lighter,identity:account.identity}]}),/unambiguous/);
 await assert.rejects(createTestnetService({configuration:config,token,origin,ledgerPath:'/unused/never-opened-ledger.json'}),/vault owner/);
 let observed;
 await assert.rejects(createTestnetService({configuration:config,token,origin,ledgerPath:'/unused/never-opened-ledger.json',credentialReader:async(ref,a)=>{observed={ref,account:a};return '0x'+'a'.repeat(64);}}),/unavailable/);
 assert.equal(observed.ref,'vault-credential-reference');assert.deepEqual(observed.account.identity,lighter.identity);
});
