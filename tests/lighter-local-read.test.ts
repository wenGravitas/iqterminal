import {afterEach,describe,expect,it,vi} from 'vitest';
import {LocalReadClient,validateLocalAccounts} from '../src/trading/foundation/local-read-client';
import {rehearsalAccounts,simulatedSnapshot} from '../src/trading/foundation/simulator';
const account={...rehearsalAccounts()[2],environment:'mainnet' as const,mode:'read-only' as const};
const token='fixture-session-token-without-any-signing-key';
function response(){return {environment:'mainnet',executionEnabled:false,accounts:[{account,snapshot:{...simulatedSnapshot(account,Date.now()),permission:'read-only',orders:[],fills:[],ordersComplete:true,fillsComplete:false},verification:{accountIndex:1,apiKeyIndex:2,verifiedAt:Date.now(),validUntil:0,marketIds:[0,1],series:[],allowedIps:[]}}]};}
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
