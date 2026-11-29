import {describe, expect, it, vi} from 'vitest';
import {discoverLighterAccounts} from '../src/trading/foundation/lighter-discovery';
const owner='0x1111111111111111111111111111111111111111';
const account={index:7,l1_address:owner,account_type:0,status:1};
const response=(sub_accounts:unknown[],next_cursor?:string)=>new Response(JSON.stringify({code:200,l1_address:owner,sub_accounts,next_cursor}));
describe('Lighter account discovery',()=>{
 it('uses exact environment and verifies each paginated native account',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(response([account],'next')).mockResolvedValueOnce(response([{...account,index:8}]));
  expect(await discoverLighterAccounts(owner,'testnet',new AbortController().signal,fetcher)).toEqual([
   {accountIndex:7,accountType:0,owner,status:1},{accountIndex:8,accountType:0,owner,status:1},
  ]);
  expect(fetcher.mock.calls[0][0]).toBe(`https://api.testnet.lighter.xyz/api/v1/accountsByL1Address?l1_address=${owner}`);
  expect(fetcher.mock.calls[1][0]).toContain('&cursor=next');
 });
 it('rejects wrong owner and conflicting duplicate identities without returning partial results',async()=>{
  for(const rows of [[{...account,l1_address:'0x2222222222222222222222222222222222222222'}],[account,{...account,status:2}]]){
   await expect(discoverLighterAccounts(owner,'mainnet',new AbortController().signal,vi.fn().mockResolvedValue(response(rows)))).rejects.toThrow(/unverified|conflicting/);
  }
 });
 it('bounds repeated cursors and cancels before network admission',async()=>{
  const fetcher=vi.fn().mockImplementation(async()=>response([account],'repeat'));
  await expect(discoverLighterAccounts(owner,'mainnet',new AbortController().signal,fetcher)).rejects.toThrow('pagination');
  expect(fetcher).toHaveBeenCalledTimes(2);
  const abort=new AbortController();abort.abort();fetcher.mockClear();
  await expect(discoverLighterAccounts(owner,'mainnet',abort.signal,fetcher)).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
 });
 it('rejects malformed wallets before network admission',async()=>{
  const fetcher=vi.fn();
  await expect(discoverLighterAccounts('secret-not-an-address','mainnet',new AbortController().signal,fetcher)).rejects.toThrow('public L1');
  expect(fetcher).not.toHaveBeenCalled();
 });
});
