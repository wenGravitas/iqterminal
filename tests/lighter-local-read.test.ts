import {afterEach,describe,expect,it,vi} from 'vitest';
import {LocalReadClient,validateLocalAccounts} from '../src/trading/foundation/local-read-client';
import {rehearsalAccounts,simulatedSnapshot} from '../src/trading/foundation/simulator';
const account={...rehearsalAccounts()[2],environment:'mainnet' as const,mode:'read-only' as const};
const token='fixture-session-token-without-any-signing-key';
function response(){return {intents:[],environment:'mainnet',executionEnabled:false,accounts:[{account,snapshot:{...simulatedSnapshot(account,Date.now()),permission:'read-only',orders:[],fills:[],ordersComplete:true,fillsComplete:false},verification:{accountIndex:1,apiKeyIndex:2,verifiedAt:Date.now(),validUntil:0,marketIds:[0,1],series:[],allowedIps:[]}}]};}
afterEach(()=>vi.useRealTimers());
describe('local authenticated read session',()=>{
 it('validates exact identity and refuses enabled execution, stale snapshots and forged orders',()=>{
  expect(validateLocalAccounts(response())[0].account.identity).toEqual(account.identity);
  for(const mutate of [(v:any)=>v.executionEnabled=true,(v:any)=>v.accounts[0].snapshot.scope='lighter:mainnet:99',(v:any)=>v.accounts[0].snapshot.asOf-=15001,(v:any)=>v.accounts[0].verification.apiKeyIndex=3,(v:any)=>v.accounts[0].snapshot.orders=[{orderId:'1'}]]){const value=response();mutate(value);expect(()=>validateLocalAccounts(value)).toThrow();}
 });
 it('sends a session token only to fixed loopback and clears it on disconnect',async()=>{
  const fetcher=vi.fn(async()=>new Response(JSON.stringify(response()))),client=new LocalReadClient(fetcher as typeof fetch);
  await client.connect(token);expect(client.connected).toBe(true);expect(client.find(account)?.snapshot.ordersComplete).toBe(true);
  expect(fetcher.mock.calls[0]).toMatchObject(['http://127.0.0.1:8790/v1/accounts',{headers:{Authorization:`Bearer ${token}`},redirect:'error',credentials:'omit'}]);
  expect(JSON.stringify(client.accounts)).not.toContain(token);client.disconnect();expect(client.accounts).toEqual([]);await expect(client.refresh()).rejects.toThrow('disconnected');expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('coalesces concurrent refreshes and fences a late session response after disconnect',async()=>{
  let finish!:(value:Response)=>void;const fetcher=vi.fn(()=>new Promise<Response>(resolve=>finish=resolve)),client=new LocalReadClient(fetcher as typeof fetch);
  const connecting=client.connect(token),read=client.refresh();expect(client.refresh()).toBe(read);expect(fetcher).toHaveBeenCalledTimes(1);
  client.disconnect();finish(new Response(JSON.stringify(response())));await expect(connecting).rejects.toThrow('unavailable');await expect(read).rejects.toThrow('unavailable');expect(client.accounts).toEqual([]);
 });
 it('an old failed connection cannot disconnect its replacement',async()=>{
  const resolvers:((value:Response)=>void)[]=[];const client=new LocalReadClient(()=>new Promise<Response>(resolve=>resolvers.push(resolve)));
  const first=client.connect(token),second=client.connect(token+'-replacement');
  resolvers[0](new Response(JSON.stringify(response())));await expect(first).rejects.toThrow('unavailable');
  resolvers[1](new Response(JSON.stringify(response())));await second;expect(client.connected).toBe(true);expect(client.find(account)).toBeDefined();client.disconnect();
 });
 it('cancels a stalled body on disconnect and rejects oversized data without exposing the token',async()=>{
  const cancel=vi.fn();const client=new LocalReadClient(async()=>new Response(new ReadableStream({cancel})));
  const connecting=client.connect(token);await Promise.resolve();client.disconnect();await expect(connecting).rejects.toThrow('unavailable');expect(cancel).toHaveBeenCalledTimes(1);
  const oversized=new LocalReadClient(async()=>new Response('not consumed',{headers:{'content-length':String(3*1024**2)}}));await expect(oversized.connect(token)).rejects.toThrow('unavailable');expect(oversized.connected).toBe(false);
 });
});

function testnetResponse(){const value=response();value.environment='testnet';value.executionEnabled=true;value.accounts[0].account={...account,environment:'testnet'} as any;Object.assign(value.accounts[0].snapshot,{environment:'testnet',scope:'lighter:testnet:1',permission:'testnet-authorized'});return value;}
it('requires explicitly selected testnet profile and keeps the endpoint and snapshot environment separate',async()=>{
 const fetcher=vi.fn(async()=>new Response(JSON.stringify(testnetResponse()))),client=new LocalReadClient(fetcher as typeof fetch);
 expect(()=>validateLocalAccounts(testnetResponse())).toThrow();expect(()=>validateLocalAccounts(response(),Date.now(),'testnet')).toThrow();
 await client.connect(token,'testnet');expect(client.profile).toBe('testnet');expect(client.accounts[0].snapshot.permission).toBe('testnet-authorized');
 expect(fetcher.mock.calls[0]).toMatchObject(['http://127.0.0.1:8789/v1/accounts',{headers:{Authorization:`Bearer ${token}`},redirect:'error'}]);
 client.disconnect();expect(client.accounts).toEqual([]);expect(client.connected).toBe(false);
 const forged=testnetResponse();forged.accounts[0].snapshot.permission='read-only';expect(()=>validateLocalAccounts(forged,Date.now(),'testnet')).toThrow();
});
it('does not import legacy Hyperliquid service entries into the named Lighter session',()=>{
 const value=testnetResponse();const hl={...rehearsalAccounts()[0],mode:'read-only'};value.accounts.unshift({account:hl} as any);
 expect(validateLocalAccounts(value,Date.now(),'testnet')).toHaveLength(1);
 value.accounts[0].account.environment='mainnet';expect(()=>validateLocalAccounts(value,Date.now(),'testnet')).toThrow(/environment/);
});
it('fences a late mainnet response when replacing it with a testnet session',async()=>{
 const pending:((response:Response)=>void)[]=[];const client=new LocalReadClient(()=>new Promise<Response>(resolve=>pending.push(resolve)));
 const old=client.connect(token),current=client.connect(token+'-testnet','testnet');
 pending[0](new Response(JSON.stringify(response())));await expect(old).rejects.toThrow();
 pending[1](new Response(JSON.stringify(testnetResponse())));await current;
 expect(client.profile).toBe('testnet');expect(client.accounts[0].account.environment).toBe('testnet');client.disconnect();
});

function command(id='ticket-once'){return {operation:'place',confirmation:'TESTNET',accountId:account.id,idempotencyKey:id,nativeMarketId:1,productKind:'perp',kind:'ioc',size:'0.01',plan:{base:'BTC'},protection:{stop:{price:'99',triggerPrice:'100'}}} as any;}
function intentResult(status='acknowledged'){return {intentId:'ticket-once',accountId:account.id,scope:'lighter:testnet:1',base:'BTC',nativeMarketId:1,environment:'testnet',status,risk:'10'};}
it('submits one testnet attempt, restores its ownership from the service and never retries an uncertain transport',async()=>{
 let commands=0;const fetcher=vi.fn(async(_url:any,init:any)=>{if(init?.method==='POST'){commands++;throw Error('ACK lost');}return new Response(JSON.stringify(testnetResponse()));});const client=new LocalReadClient(fetcher as typeof fetch);
 await client.connect(token,'testnet');expect((await client.submitTestnet(command())).status).toBe('unknown');await expect(client.submitTestnet(command('ticket-other'))).rejects.toThrow(/exists/);expect(commands).toBe(1);
 client.disconnect();await client.connect(token,'testnet');expect(client.activeIntent(client.accounts[0].account,'BTC')?.status).toBe('unknown');
 const restored=testnetResponse();(restored.intents as any[]).push(intentResult());const other=new LocalReadClient(async()=>new Response(JSON.stringify(restored)));await other.connect(token,'testnet');await expect(other.submitTestnet(command('ticket-new'))).rejects.toThrow(/exists/);
 client.disconnect();other.disconnect();
});
it('accepts only a scoped proof of non-admission as a correctable rejection',async()=>{
 for(const proven of [true,false]){
  const client=new LocalReadClient(async(_url:any,init:any)=>init?.method==='POST'?new Response(JSON.stringify(proven?{admission:'not-recorded',intentId:'ticket-once',accountId:account.id}:{error:'Bad request'}),{status:400}):new Response(JSON.stringify(testnetResponse())));
  await client.connect(token,'testnet');expect((await client.submitTestnet(command())).status).toBe(proven?'rejected':'unknown');expect(Boolean(client.activeIntent(client.accounts[0].account,'BTC'))).toBe(!proven);client.disconnect();
 }
});
it('mainnet session cannot reach the command transport',async()=>{
 const fetcher=vi.fn(async()=>new Response(JSON.stringify(response()))),client=new LocalReadClient(fetcher as typeof fetch);await client.connect(token);
 await expect(client.submitTestnet(command())).rejects.toThrow(/unavailable/);expect(fetcher).toHaveBeenCalledTimes(1);client.disconnect();
});

it('explicit authoritative flat proof releases a previously unknown local attempt',async()=>{
 let posts=0;const client=new LocalReadClient(async(url:any,init:any)=>{
  if(init?.method!=='POST')return new Response(JSON.stringify(testnetResponse()));
  posts++;if(String(url).endsWith('/v1/commands'))throw Error('ACK lost');
  return new Response(JSON.stringify({...intentResult('unknown'),risk:null,reconciledFlat:true}));
 });
 await client.connect(token,'testnet');await client.submitTestnet(command());const a=client.accounts[0].account,attempt=client.activeIntent(a,'BTC')!;
 expect((await client.reconcileTestnet(attempt)).reconciledFlat).toBe(true);expect(client.activeIntent(a,'BTC')).toBeUndefined();expect(posts).toBe(2);client.disconnect();
});

it('bounds concurrent commands and retains unknown ownership after a session changes during submission',async()=>{
 let finish!:(r:Response)=>void,posts=0;const client=new LocalReadClient(async(_url:any,init:any)=>{
  if(init?.method==='POST'){posts++;return new Promise<Response>(resolve=>finish=resolve);}return new Response(JSON.stringify(testnetResponse()));
 });
 await client.connect(token,'testnet');const pending=client.submitTestnet(command());await expect(client.submitTestnet(command('ticket-two'))).rejects.toThrow(/busy/);
 client.disconnect();await client.connect(token+'-replacement','testnet');finish(new Response(JSON.stringify(intentResult())));expect((await pending).status).toBe('unknown');
 expect(client.activeIntent(client.accounts[0].account,'BTC')?.status).toBe('unknown');expect(posts).toBe(1);client.disconnect();
});
function cancelOrder(){return {accountId:account.id,symbol:'BTC',orderId:'456',clientOrderId:'123',nativeMarketId:1,productKind:'perp' as const,side:'buy' as const,size:'0.01',price:'100000',reduceOnly:false,status:'open'};}
it('cancels only an authenticated native order, bounds repeat clicks and preserves an uncertain cancellation',async()=>{
 const state=testnetResponse();state.accounts[0].snapshot.orders=[cancelOrder()] as any;let posts=0;
 const client=new LocalReadClient(async(_url:any,init:any)=>{if(init?.method==='POST'){posts++;const body=JSON.parse(init.body);expect(body).toMatchObject({operation:'cancel',orderId:'456',nativeMarketId:1,scope:'lighter:testnet:1',credentialScope:'lighter:testnet:1:key:2'});throw Error('ACK lost');}return new Response(JSON.stringify(state));});
 await client.connect(token,'testnet');const a=client.accounts[0].account;
 await expect(client.cancelTestnet(a,{...cancelOrder(),nativeMarketId:99},'cancel-wrong')).rejects.toThrow(/safely/);expect(posts).toBe(0);
 expect((await client.cancelTestnet(a,cancelOrder(),'cancel-one')).status).toBe('unknown');await expect(client.cancelTestnet(a,cancelOrder(),'cancel-again')).rejects.toThrow(/already exists/);expect(posts).toBe(1);client.disconnect();
});
it('observing a terminal cancellation does not claim the position is flat or release other entry reservations',async()=>{
 const state=testnetResponse();state.accounts[0].snapshot.orders=[cancelOrder()] as any;
 (state.intents as any[]).push({...intentResult('unknown'),intentId:'entry-open'});
 const client=new LocalReadClient(async(url:any,init:any)=>init?.method==='POST'?new Response(JSON.stringify({...intentResult('unknown'),intentId:'cancel-one',operation:'cancel',orderId:'456',risk:null,orderTerminal:String(url).endsWith('/v1/reconcile')})):new Response(JSON.stringify(state)));
 await client.connect(token,'testnet');const a=client.accounts[0].account;await client.cancelTestnet(a,cancelOrder(),'cancel-one');
 const result=await client.reconcileTestnet(client.orderAttempt(a,'456')!);expect(result.orderTerminal).toBe(true);expect(result.reconciledFlat).toBeUndefined();expect(client.activeIntent(a,'BTC')?.intentId).toBe('entry-open');client.disconnect();
});
it('retains unknown reductions across reconnect and permits another only after terminal observation',async()=>{
 const state=testnetResponse(),position={symbol:'BTC',nativeMarketId:1,productKind:'perp',size:'0.04',entryPrice:'100000',notional:'4000',unrealizedPnl:'0'};state.accounts[0].snapshot.positions=[position] as any;
 let posts=0,record:any;
 const command:any={operation:'place',confirmation:'TESTNET',accountId:account.id,scope:'lighter:testnet:1',credentialScope:'lighter:testnet:1:key:2',idempotencyKey:'close-one',nativeMarketId:1,productKind:'perp',kind:'ioc',reduceOnly:true,size:'0.01',reviewedPositionSize:'0.04',plan:{base:'BTC'}};
 const client=new LocalReadClient(async(url:any,init:any)=>{
  if(init?.method==='POST'){posts++;if(String(url).endsWith('/v1/reconcile')){record={...record,orderTerminal:true};return new Response(JSON.stringify(record));}
   record={...intentResult('unknown'),intentId:'close-one',operation:'place',risk:null,execution:{reduceOnly:true,kind:'ioc'}};(state.intents as any[]).push(record);throw Error('ACK lost');}
  return new Response(JSON.stringify(state));
 });
 await client.connect(token,'testnet');const a=client.accounts[0].account;
 expect((await client.closeTestnet(command)).status).toBe('unknown');client.disconnect();await client.connect(token,'testnet');
 await expect(client.closeTestnet({...command,idempotencyKey:'close-two'})).rejects.toThrow(/exists/);expect(posts).toBe(1);
 const result=await client.reconcileTestnet(client.reductionAttempt(a,1)!);expect(result.orderTerminal).toBe(true);expect(client.reductionAttempt(a,1)).toBeUndefined();expect(result.reconciledFlat).toBeUndefined();client.disconnect();
});

it('an acknowledged reduction still blocks a new entry until native terminal proof',async()=>{
 const state=testnetResponse();(state.intents as any[]).push({...intentResult('acknowledged'),intentId:'close-pending',operation:'place',execution:{reduceOnly:true,kind:'ioc'},risk:null});
 const client=new LocalReadClient(async()=>new Response(JSON.stringify(state)));await client.connect(token,'testnet');
 expect(client.activeIntent(client.accounts[0].account,'BTC')?.intentId).toBe('close-pending');await expect(client.submitTestnet(command())).rejects.toThrow(/already exists/);client.disconnect();
});

it('restores pending modifications and retains observed edits without releasing entry reservations',async()=>{
 const state=testnetResponse();const modification={...intentResult('unknown'),intentId:'modify-pending',operation:'modify',orderId:'456',risk:null};
 (state.intents as any[]).push(modification,{...intentResult('unknown'),intentId:'entry-open'});
 const client=new LocalReadClient(async(_url:any,init:any)=>new Response(JSON.stringify(init?.method==='POST'?{...modification,modificationObserved:true}:state)));
 await client.connect(token,'testnet');const a=client.accounts[0].account;
 expect(client.modificationAttempt(a,'456')?.intentId).toBe('modify-pending');expect(client.modificationAttempt(a,'457')).toBeUndefined();
 const result=await client.reconcileTestnet(client.modificationAttempt(a,'456')!);
 expect(result.modificationObserved).toBe(true);expect(result.reconciledFlat).toBeUndefined();expect(client.modificationAttempt(a,'456')).toBeUndefined();
 // A read already in flight may still contain the older unknown ledger record.
 await client.refresh();expect(client.modificationAttempt(a,'456')).toBeUndefined();expect(client.activeIntent(a,'BTC')?.intentId).toBe('entry-open');client.disconnect();
});

import {reviewedOrderTerms} from '../src/trading/order-modification';
it('fences native edit submissions, keeps a lost ACK across reconnect and blocks repeated edits',async()=>{
 const state=testnetResponse(),order={...cancelOrder(),nativeVersion:8,initialSize:'0.01',filledSize:'0'};state.accounts[0].snapshot.orders=[order] as any;let posts=0,record:any;
 const client=new LocalReadClient(async(_url:any,init:any)=>{if(init?.method==='POST'){posts++;record={...intentResult('unknown'),intentId:'modify-one',operation:'modify',orderId:'456',risk:null};(state.intents as any[]).push(record);throw Error('ACK lost');}return new Response(JSON.stringify(state));});
 await client.connect(token,'testnet');const a=client.accounts[0].account;
 const command:any={operation:'modify',confirmation:'TESTNET',accountId:a.id,scope:'lighter:testnet:1',credentialScope:'lighter:testnet:1:key:2',orderId:'456',nativeMarketId:1,productKind:'perp',idempotencyKey:'modify-one',reviewedOrder:reviewedOrderTerms(order),plan:{base:'BTC'}};
 await expect(client.modifyTestnet({...command,reviewedOrder:{...command.reviewedOrder,nativeVersion:7}})).rejects.toThrow(/changed/);expect(posts).toBe(0);
 expect((await client.modifyTestnet(command)).status).toBe('unknown');client.disconnect();await client.connect(token,'testnet');
 await expect(client.modifyTestnet({...command,idempotencyKey:'modify-two'})).rejects.toThrow(/exists/);expect(posts).toBe(1);client.disconnect();
 await expect(client.modifyTestnet(command)).rejects.toThrow(/authenticated/);expect(posts).toBe(1);
});

it('imports one exact durable entry control and refuses changed or ambiguous original plans',async()=>{
 const state=testnetResponse(),a=state.accounts[0].account;
 const plan={id:'ticket-entry',version:1,base:'BTC',side:'buy',entry:'100000',stop:'99000',risk:{mode:'fixed-cash',value:'100'},stopMode:'absolute',targets:[],stopPercent:'100',slippageBps:'50',maxDriftBps:'1000',maxDelayMs:30000,createdAt:Date.now()};
 const record:any={intentId:'ticket-entry',accountId:a.id,scope:'lighter:testnet:1',environment:'testnet',base:'BTC',nativeMarketId:1,productKind:'perp',operation:'place',status:'acknowledged',risk:'10',authorizedRisk:'100',clientOrderId:'111',planId:plan.id,entryPlan:plan,execution:{reduceOnly:false,kind:'limit',side:'buy',price:plan.entry,slippageBps:'50',protection:{stop:{clientOrderId:'222',triggerPrice:'99000',price:'98505'}}}};
 state.intents=[record] as any;const client=new LocalReadClient(async()=>new Response(JSON.stringify(state)));
 await client.connect(token,'testnet');expect(client.entryControl(a,1)).toMatchObject({clientOrderId:'111',plan:{stop:'99000'},authorizedRisk:'100'});expect(client.entryControl(a,0)).toBeUndefined();
 const copy=client.entryControl(a,1)!;copy.plan.stop='99900';expect(client.entryControl(a,1)?.plan.stop).toBe('99000');
 state.intents=[{...record,entryPlan:{...plan,slippageBps:'25'},execution:{...record.execution,slippageBps:'25'}}] as any;await expect(client.refresh()).rejects.toThrow();expect(client.entryControl(a,1)?.plan.slippageBps).toBe('50');
 state.intents=[record,{...record,intentId:'duplicate'}] as any;await client.refresh();expect(client.entryControl(a,1)).toBeUndefined();client.disconnect();
 const forged=new LocalReadClient(async()=>new Response(JSON.stringify({...state,intents:[{...record,entryPlan:{...plan,stop:'99900'}}]})));await expect(forged.connect(token,'testnet')).rejects.toThrow();
});

it('retains exclusive unknown-loss ownership across bases and rejects changed authorization',async()=>{
 const state=testnetResponse(),a=state.accounts[0].account;
 const authorization={authorizationKind:'unprotected-exclusive',acknowledgedUnknownLoss:true,id:'ticket-exclusive',version:0,base:'BTC',side:'buy',entry:'100000',size:'0.001',targets:[],slippageBps:'10',maxDriftBps:'50',maxDelayMs:30000,createdAt:Date.now()};
 const record:any={...intentResult(),intentId:'exclusive',operation:'place',risk:null,reservationKind:'unprotected-exclusive',entryAuthorization:authorization,planId:authorization.id,execution:{side:'buy',price:'100000',size:'0.001',reduceOnly:false}};
 state.intents=[record] as any;const client=new LocalReadClient(async()=>new Response(JSON.stringify(state)));
 await client.connect(token,'testnet');expect(client.activeIntent(a,'ETH')).toMatchObject({intentId:'exclusive',risk:null});expect(client.entryControl(a,1)).toBeUndefined();
 state.intents=[{...record,entryAuthorization:{...authorization,size:'0.002'},execution:{...record.execution,size:'0.002'}}] as any;await expect(client.refresh()).rejects.toThrow();expect(client.activeIntent(a,'ETH')).toBeDefined();
 state.intents=[{...record,reconciledFlat:true}] as any;await client.refresh();expect(client.activeIntent(a,'ETH')).toBeUndefined();client.disconnect();
});

it('accepts only current authenticated testnet policy and clears it on failure or disconnect',async()=>{
 const state:any=testnetResponse();const client=new LocalReadClient(async()=>new Response(JSON.stringify(state)));
 await client.connect(token,'testnet');expect(client.allowUnprotectedEntries).toBe(false);
 state.allowUnprotectedEntries=true;await client.refresh();expect(client.allowUnprotectedEntries).toBe(true);
 state.allowUnprotectedEntries='true';await expect(client.refresh()).rejects.toThrow();expect(client.allowUnprotectedEntries).toBe(false);
 state.allowUnprotectedEntries=true;await client.refresh();client.disconnect();expect(client.allowUnprotectedEntries).toBe(false);
 const mainnet:any=response();mainnet.allowUnprotectedEntries=true;const forged=new LocalReadClient(async()=>new Response(JSON.stringify(mainnet)));await expect(forged.connect(token)).rejects.toThrow();expect(forged.allowUnprotectedEntries).toBe(false);
});

it('retains an exclusive dispatch with lost acknowledgment and blocks another instrument',async()=>{
 const state:any=testnetResponse();state.allowUnprotectedEntries=true;let posts=0;
 const client=new LocalReadClient(async(_url:any,init:any)=>{if(init?.method==='POST'){posts++;throw Error('ACK lost');}return new Response(JSON.stringify(state));});
 await client.connect(token,'testnet');const a=client.accounts[0].account;
 const entryAuthorization={authorizationKind:'unprotected-exclusive',acknowledgedUnknownLoss:true,id:'ticket-exclusive',version:0,base:'BTC',side:'buy',entry:'100000',size:'0.001',targets:[],slippageBps:'10',maxDriftBps:'50',maxDelayMs:30000,createdAt:Date.now()};
 const command:any={operation:'place',confirmation:'TESTNET',accountId:a.id,idempotencyKey:'exclusive',nativeMarketId:1,productKind:'perp',kind:'limit',size:'0.001',entryAuthorization};
 expect((await client.submitTestnet(command)).risk).toBeNull();expect(client.activeIntent(a,'ETH')).toMatchObject({reservationKind:'unprotected-exclusive'});
 await expect(client.submitTestnet({...command,idempotencyKey:'second'})).rejects.toThrow(/exists/);expect(posts).toBe(1);client.disconnect();
});

it('cancels a pending event wait without leaking a token or invoking an obsolete callback',async()=>{
 let eventSignal:AbortSignal|undefined;let notifications=0;
 const fetcher=vi.fn(async(url:any,options:any)=>{if(String(url).includes('account-events')){eventSignal=options.signal;return await new Promise<Response>((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));}return new Response(JSON.stringify(response()));});
 const client=new LocalReadClient(fetcher as any);await client.connect(token);const release=client.watchInvalidations(()=>notifications++);
 expect(eventSignal?.aborted).toBe(false);client.disconnect();await Promise.resolve();expect(eventSignal?.aborted).toBe(true);expect(notifications).toBe(0);release();
 expect(String(fetcher.mock.calls.at(-1)?.[0])).toMatch(/^http:\/\/127.0.0.1:8790\/v1\/account-events\?cursor=/);
});

it('coalesces changed cursors and cancels notification timers on disconnect',async()=>{
 vi.useFakeTimers();let events=0,notifications=0;
 const client=new LocalReadClient(async(url:any,options:any)=>{
  if(!String(url).includes('account-events'))return new Response(JSON.stringify(response()));
  events++;if(events<=2)return new Response(JSON.stringify({cursor:events===1?'epoch:0':'epoch:1',changed:true}));
  return await new Promise<Response>((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
 });
 await client.connect(token);client.watchInvalidations(()=>notifications++);
 await vi.advanceTimersByTimeAsync(1000);expect(events).toBe(2);expect(notifications).toBe(0);
 await vi.advanceTimersByTimeAsync(5999);expect(notifications).toBe(0);
 await vi.advanceTimersByTimeAsync(1);expect(notifications).toBe(1);expect(events).toBe(3);
 client.disconnect();await vi.advanceTimersByTimeAsync(30000);expect(notifications).toBe(1);expect(events).toBe(3);
});
it('uses paired same-origin reads without a browser bearer and keeps execution locked',async()=>{const readAccounts=vi.fn(async()=>response()),fetcher=vi.fn(),client=new LocalReadClient(fetcher);await client.connectPaired({readAccounts});expect(client.connected).toBe(true);expect(client.profile).toBe('mainnet-read-only');expect(client.accounts).toHaveLength(1);expect(fetcher).not.toHaveBeenCalled();await expect(client.submitTestnet(command())).rejects.toThrow(/unavailable/);const release=client.watchInvalidations(()=>{});release();client.disconnect();await expect(client.refresh()).rejects.toThrow(/disconnected/);});
it('cancels only the paired read interest and fences its late response on disconnect',async()=>{let resolve!:(value:unknown)=>void,signal!:AbortSignal;const client=new LocalReadClient();const connecting=client.connectPaired({readAccounts:s=>{signal=s;return new Promise(r=>resolve=r);}});client.disconnect();expect(signal.aborted).toBe(true);resolve(response());await expect(connecting).rejects.toThrow();expect(client.accounts).toEqual([]);});
it('paired account events reuse native invalidation debounce without polling quiet account REST data',async()=>{vi.useFakeTimers();let next!:(value:{cursor:string;changed:boolean})=>void,eventSignal!:AbortSignal;const readAccounts=vi.fn(async()=>response()),readEvents=vi.fn((cursor:string,signal:AbortSignal)=>{eventSignal=signal;if(!cursor)return Promise.resolve({cursor:'epoch:0',changed:true});return new Promise<{cursor:string;changed:boolean}>(resolve=>next=resolve);}),listener=vi.fn(),client=new LocalReadClient();await client.connectPaired({readAccounts,readEvents});const release=client.watchInvalidations(listener);await vi.advanceTimersByTimeAsync(1000);expect(readEvents).toHaveBeenCalledTimes(2);expect(readAccounts).toHaveBeenCalledTimes(1);expect(listener).not.toHaveBeenCalled();next({cursor:'epoch:1',changed:true});await vi.advanceTimersByTimeAsync(5999);expect(listener).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(1);expect(listener).toHaveBeenCalledTimes(1);release();expect(eventSignal.aborted).toBe(true);client.disconnect();expect(vi.getTimerCount()).toBe(0);});
