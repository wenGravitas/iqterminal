import {describe,it,expect,vi} from 'vitest';
import {normalizeLighterOrders,normalizeLighterFills,nativeId} from '../src/trading/foundation/lighter-normalization';
import {LighterAuthenticatedReadAdapter} from '../src/trading/foundation/testnet-adapters';
import {PublicTradingAdapter,ReadBudget} from '../src/trading/foundation/public-adapters';
import {rehearsalAccounts} from '../src/trading/foundation/simulator';
const account={...rehearsalAccounts()[2],mode:'read-only' as const,environment:'mainnet' as const};
const markets=[{market_id:1,symbol:'BTC',market_type:'perp'},{market_id:2,symbol:'BTC',market_type:'spot'}];
const order={order_index:'18446744073709551615',client_order_index:'123',owner_account_index:1,market_index:1,market_kind:'perps',market_symbol:'BTC',is_ask:false,reduce_only:false,remaining_base_amount:'0',price:'100',initial_base_amount:'2',filled_base_amount:'2',updated_at:1000,status:'filled'};
const trade={trade_id_str:'18446744073709551615',market_id:1,market_symbol:'BTC',market_kind:'perps',size:'2',price:'100',timestamp:1000,ask_account_id:2,bid_account_id:1,ask_id_str:'4',bid_id_str:'18446744073709551615'};
describe('Lighter native account activity',()=>{
 it('preserves uint64 order/fill identities and does not invent a fee amount',()=>{
  const orders=normalizeLighterOrders(account,[order],markets,true);expect(orders[0]).toMatchObject({orderId:'18446744073709551615',nativeMarketId:1,productKind:'perp',filledSize:'2'});
  const fills=normalizeLighterFills(account,[trade],markets);expect(fills[0]).toMatchObject({id:'18446744073709551615:buy',orderId:'18446744073709551615',fee:null,side:'buy'});
  expect(()=>nativeId(Number.MAX_SAFE_INTEGER+1)).toThrow('Inexact');
 });
 it('refuses native market substitution, another account, duplicates and rounded IDs',()=>{
  expect(()=>normalizeLighterOrders(account,[{...order,market_index:2}],markets)).toThrow('identity');
  expect(()=>normalizeLighterFills(account,[{...trade,bid_account_id:3}],markets)).toThrow('different account');
  expect(()=>normalizeLighterFills(account,[trade,trade],markets)).toThrow('Duplicate');
  expect(()=>normalizeLighterOrders(account,[{...order,order_index:2**64}],markets)).toThrow('Inexact');
 });
 it.each(['stop-loss','take-profit','stop-loss-limit','take-profit-limit'])('preserves %s trigger prices separately from execution limits',type=>{
  const value=normalizeLighterOrders(account,[{...order,type,price:'0',trigger_price:'95'}],markets);expect(value[0].triggerPrice).toBe('95');
  expect(()=>normalizeLighterOrders(account,[{...order,type,trigger_price:'0'}],markets)).toThrow('amount');
 });
 it('represents both sides of a self-match with distinct IDs',()=>{
  const fills=normalizeLighterFills(account,[{...trade,ask_account_id:1}],markets);expect(fills.map(f=>f.side)).toEqual(['sell','buy']);expect(new Set(fills.map(f=>f.id)).size).toBe(2);
 });
 it('bounds recent activity to one native page and caches repeated consumers',async()=>{
  const transport=vi.fn(async()=>({code:200,orders:[order],trades:[trade],nextCursor:'more-orders',fillsCursor:'more-fills'}));
  const adapter=new LighterAuthenticatedReadAdapter(account,transport,async()=>new Response(JSON.stringify({code:200,order_books:markets})),new ReadBudget());
  const result=await adapter.readRecentActivity();expect(result.coverage).toMatchObject({fillsMore:true,ordersMore:true});expect(result.fills).toHaveLength(1);await adapter.readRecentActivity();expect(transport).toHaveBeenCalledTimes(1);adapter.dispose();
 });
 it('does not retry a failed history read on every account refresh',async()=>{
  const transport=vi.fn(async()=>{throw Error('network unavailable');});const adapter=new LighterAuthenticatedReadAdapter(account,transport,fetch,new ReadBudget());
  await expect(adapter.readRecentActivity()).rejects.toThrow('network');await expect(adapter.readRecentActivity()).rejects.toThrow('once per minute');expect(transport).toHaveBeenCalledTimes(1);adapter.dispose();
 });
 it('validates position market IDs, sign and duplicate identities against venue metadata',async()=>{
  const position={market_id:1,symbol:'BTC',sign:-1,position:'2',avg_entry_price:'100',position_value:'200',unrealized_pnl:'-1'};
  const read=async(change:any,duplicate=false)=>{const adapter=new PublicTradingAdapter(account,async url=>new Response(JSON.stringify(String(url).includes('orderBooks')?{code:200,order_books:markets}:{code:200,accounts:[{account_index:1,l1_address:(account.identity as any).owner,total_asset_value:'1000',available_balance:'800',positions:duplicate?[{...position,...change},{...position,...change}]:[{...position,...change}],account_trading_mode:0}]})),new ReadBudget());try{return await adapter.readAccount();}finally{adapter.dispose();}};
  expect((await read({})).positions[0]).toMatchObject({nativeMarketId:1,productKind:'perp',size:'-2'});
  await expect(read({market_id:2})).rejects.toThrow('native market');await expect(read({sign:0})).rejects.toThrow('sign');await expect(read({},true)).rejects.toThrow('Duplicate');
 });
});

it('carries native activation and expiry proof through order normalization',()=>{
 const value=normalizeLighterOrders(account,[{...order,type:'stop-loss-limit',trigger_price:'95',trigger_status:'parent-order',order_expiry:-1}],markets,true)[0];
 expect(value).toMatchObject({triggerStatus:'parent-order',nativeExpirySeconds:-1});
 for(const patch of [{trigger_status:123},{order_expiry:-2},{order_expiry:Number.MAX_SAFE_INTEGER+1}])expect(()=>normalizeLighterOrders(account,[{...order,...patch}],markets,true)).toThrow();
});

it('retains active-order fill quantities and exact native modification version',()=>{
 const value=normalizeLighterOrders(account,[{...order,status:'open',initial_base_amount:'2',filled_base_amount:'0.5',remaining_base_amount:'1.5',order_version:7}],markets)[0];
 expect(value).toMatchObject({initialSize:'2',filledSize:'0.5',size:'1.5',nativeVersion:7});
 expect(()=>normalizeLighterOrders(account,[{...order,order_version:281474976710656}],markets,true)).toThrow(/version/);
});
