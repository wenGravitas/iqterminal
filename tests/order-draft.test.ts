import {TradingDraftPrimitive} from '../src/trading/draft-overlay';
import {preparePositionReduction} from '../src/trading/position-close';
import {prepareDraftExecution} from '../src/trading/draft-execution';
import {describe,it,expect} from 'vitest';
import {OrderDraftStore,projectDraft,type DraftData} from '../src/trading/order-draft';
import {accountScope,type ExecutionAccount} from '../src/trading/foundation/domain';
const account:ExecutionAccount={id:'lighter-a',name:'Lighter',environment:'mainnet',mode:'read-only',identity:{venue:'lighter',owner:`0x${'1'.repeat(40)}`,accountIndex:123,apiKeyIndex:2},policy:{maxRiskCash:'100',maxGrossNotional:'100000',maxLeverage:'1'}};
function setup(){const store=new OrderDraftStore(),generation=store.select(account,'BTC'),now=Date.now();const data:DraftData={snapshot:{accountId:account.id,scope:accountScope(account),environment:'mainnet',venue:'lighter',asOf:now,equity:'10000',availableMargin:'10000',grossNotional:'0',positions:[],orders:[],fills:[],ordersComplete:true,tier:'standard',marginMode:'cross',imposedDelayMs:300,permission:'read-only'},spec:{venue:'lighter',environment:'mainnet',base:'BTC',quote:'USDC',payoff:'linear',marketId:1,sizeDecimals:3,priceDecimals:1,significantFigures:null,minSize:'0.001',minNotional:'1',maxLeverage:'10',makerFeeBps:'0',takerFeeBps:'0',capabilities:{limit:true,protectedIoc:true,postOnly:true,modify:true,reduceOnly:true,conditionalExits:true,nativeTwap:false,signing:'none'}},quote:{venue:'lighter',environment:'mainnet',base:'BTC',bid:'99',ask:'101',mark:'100',asOf:now,triggerSource:'mark'}};store.updateData(generation,data);store.edit({size:'2',slippageBps:'0'});return {store,data,generation,now};}
describe('shared execution draft',()=>{
 it('follows midpoint until explicit edit or drag, clearing resumes following',()=>{
  const {store,data,generation}=setup();expect(store.preview.entry).toBe('100');expect(store.state.price).toBe('');
  store.drag('entry',102.04);expect(store.state.price).toBe('102');
  store.updateData(generation,{...data,quote:{...data.quote,bid:'104',ask:'106'}});expect(store.preview.entry).toBe('102');
  store.edit({price:''});expect(store.preview.entry).toBe('105');
 });
 it('market uses destination ask/bid and cannot be dragged',()=>{
  const {store}=setup();store.edit({kind:'market'});expect(store.preview.entry).toBe('101');expect(store.drag('entry',80)).toBe(false);
  store.edit({side:'sell'});expect(store.preview.entry).toBe('99');
 });
 it('preserves selected protection unit through size changes and chart dragging',()=>{
  const {store}=setup();store.edit({stop:{enabled:true,unit:'cash',value:'10'},target:{enabled:true,unit:'percent',value:'10'}});
  expect(store.preview).toMatchObject({stop:'95',target:'110',loss:'10'});
  store.edit({size:'4'});expect(store.preview.stop).toBe('97.5');
  store.drag('stop',96);expect(store.state.stop.value).toBe('16');expect(store.preview.loss).toBe('16');
  store.edit({stop:{enabled:true,unit:'price',value:'95'},size:'2'});expect(store.preview.stop).toBe('95');
  store.edit({stop:{...store.state.stop,enabled:false}});expect(store.preview.stop).toBeNull();
 });
 it('uses incumbent risk allocation and rejects circular cash-risk sizing',()=>{
  const {store}=setup();store.edit({sizing:'fixed-cash',size:'50',stop:{enabled:true,unit:'price',value:'95'}});
  expect(store.preview.size).toBe('10');expect(store.preview.errors).toEqual([]);
  store.edit({stop:{enabled:true,unit:'cash',value:'50'}});expect(store.preview.errors.join()).toContain('independent stop');
 });
 it('rejects stale quotes, wrong-direction stops, missing account coverage and undersized orders',()=>{
  const {store,data,now}=setup();expect(projectDraft(store.state,data,now+5001).errors.join()).toContain('stale');
  store.edit({stop:{enabled:true,unit:'price',value:'101'}});expect(store.preview.errors.join()).toContain('loss side');
  store.edit({stop:{...store.state.stop,enabled:false},size:'0.0001'});expect(store.preview.errors.length).toBeGreaterThan(0);
  store.edit({size:'2'});expect(projectDraft(store.state,{...data,snapshot:{...data.snapshot,ordersComplete:false}},now).errors.join()).toContain('Authenticated');
 });
 it('updates streaming quotes without changing account history and fences old generations',()=>{
  const {store,data,generation}=setup();const snapshot=store.data!.snapshot;
  expect(store.updateQuote(generation,1,{...data.quote,bid:'103',ask:'105'})).toBe(true);expect(store.preview.entry).toBe('104');expect(store.data!.snapshot).toBe(snapshot);
  store.updateQuote(generation,1,{...data.quote,asOf:0});expect(store.preview.quoteFresh).toBe(false);
  expect(store.updateQuote(generation,0,data.quote)).toBe(false);store.select(null);expect(store.updateQuote(generation,1,data.quote)).toBe(false);
 });
 it('binds the draft to a native perpetual identity and rejects substituted data',()=>{
  const {store,data,generation,now}=setup();
  expect(store.state.instrument).toMatchObject({venue:'lighter',environment:'mainnet',marketId:1,product:'perpetual',quote:'USDC'});
  expect(projectDraft(store.state,{...data,spec:{...data.spec,marketId:0}},now).errors.join()).toContain('native instrument');
  expect(()=>store.updateData(generation,{...data,quote:{...data.quote,base:'ETH'}})).toThrow('quote identity');
  expect(store.preview.entry).toBe('100');
  store.select(null);expect(store.state.instrument).toBeNull();
 });
 it('fences late account reads and rejects native market changes',()=>{
  const {store,data,generation}=setup();expect(()=>store.updateData(generation,{...data,snapshot:{...data.snapshot,environment:'testnet'}})).toThrow('identity mismatch');expect(()=>store.updateData(generation,{...data,spec:{...data.spec,marketId:99}})).toThrow('Native execution market changed');
  store.select({...account,id:'other',identity:{...account.identity,accountIndex:124} as ExecutionAccount['identity']},'ETH');
  expect(store.updateData(generation,data)).toBe(false);expect(store.preview.entry).toBeNull();expect(store.state.size).toBe('');
 });
});

function executable(){const {store,data}=setup();const a={...account,environment:'testnet' as const};const generation=store.select(a);const d={...data,snapshot:{...data.snapshot,scope:accountScope(a),environment:'testnet' as const,permission:'testnet-authorized' as const},spec:{...data.spec,environment:'testnet' as const},quote:{...data.quote,environment:'testnet' as const}};store.updateData(generation,d);store.edit({kind:'market',size:'2',slippageBps:'50',stop:{enabled:true,unit:'price',value:'95'},target:{enabled:true,unit:'price',value:'110'}});return {store,d};}
it('freezes the shared draft into a native testnet IOC review without changing its inputs',()=>{
 const {store,d}=executable(),before=store.state,review=prepareDraftExecution(before,d,'ticket-one');
 expect(review.command).toMatchObject({kind:'ioc',size:'2',nativeMarketId:1,confirmation:'TESTNET',plan:{entry:'101.5',stop:'95'},protection:{stop:{triggerPrice:'95',price:'94.6'},target:{triggerPrice:'110',price:'109.5'}}});
 expect(store.state).toEqual(before);store.edit({size:'3'});expect(review.command.size).toBe('2');expect(review.revision).not.toBe(store.state.revision);
});
it('refuses mainnet, unprotected, stale and unsupported-native reviews',()=>{
 const {store,d}=executable();for(const patch of [{stop:{enabled:false,unit:'price' as const,value:'95'}},{account:{...account}},{instrument:{...store.state.instrument!,marketId:99}}])expect(()=>prepareDraftExecution({...store.state,...patch},d,'ticket-reject')).toThrow();
 expect(()=>prepareDraftExecution(store.state,{...d,quote:{...d.quote,asOf:Date.now()-6000}},'ticket-stale')).toThrow();
});

it('prepares exact native percentage and custom reductions without inventing protection',()=>{
 const {store,d}=executable(),a=store.state.account!;
 const position={symbol:'BTC',nativeMarketId:1,productKind:'perp' as const,size:'2.013',entryPrice:'100',notional:'201.3',unrealizedPnl:'0'};d.snapshot.positions=[position];
 for(const [percent,size] of [[25,'0.503'],[50,'1.006'],[75,'1.509'],[100,'2.013']] as const){
  expect(preparePositionReduction(a,d,position,{percent},'50','close-one')).toMatchObject({reduceOnly:true,kind:'ioc',size,reviewedPositionSize:'2.013',nativeMarketId:1,plan:{side:'sell',entry:'98.6',stop:'0',stopPercent:'0'}});
 }
 expect(preparePositionReduction(a,d,position,{size:'0.1239'},'50','close-custom').size).toBe('0.123');
 position.size='-2.013';expect(preparePositionReduction(a,d,position,{percent:75},'50','close-short').plan).toMatchObject({side:'buy',entry:'101.5'});
});
it('rejects changed positions, stale prices, wrong native identity and oversized custom reductions',()=>{
 const {store,d}=executable(),a=store.state.account!,p={symbol:'BTC',nativeMarketId:1,productKind:'perp' as const,size:'2',entryPrice:'100',notional:'200',unrealizedPnl:'0'};d.snapshot.positions=[p];
 for(const size of ['0','2.00001','1e2','-1'])expect(()=>preparePositionReduction(a,d,p,{size},'50','close-bad')).toThrow();
 expect(()=>preparePositionReduction(a,d,{...p,size:'3'},{percent:25},'50','close-bad')).toThrow(/changed/);
 expect(()=>preparePositionReduction(a,d,{...p,nativeMarketId:0},{percent:25},'50','close-bad')).toThrow(/native/);
 expect(()=>preparePositionReduction(a,{...d,quote:{...d.quote,asOf:Date.now()-6000}},p,{percent:25},'50','close-bad')).toThrow();
 expect(()=>preparePositionReduction({...a,environment:'mainnet'},d,p,{percent:25},'50','close-bad')).toThrow();
});

import {prepareOrderModification} from '../src/trading/order-modification';
describe('reviewed native exit edits',()=>{
 function editable(){const {data}=setup(),a={...account,environment:'testnet' as const};Object.assign(data.snapshot,{accountId:a.id,scope:accountScope(a),environment:'testnet',permission:'testnet-authorized'});data.spec.environment='testnet';data.quote.environment='testnet';const order={accountId:a.id,orderId:'789',clientOrderId:'1',symbol:'BTC',nativeMarketId:1,productKind:'perp' as const,side:'sell' as const,reduceOnly:true,nativeType:'stop-loss-limit',nativeVersion:8,size:'2',initialSize:'3',filledSize:'1',price:'89',triggerPrice:'90',triggerStatus:'mark-price',status:'pending'};data.snapshot.orders=[order];data.snapshot.positions=[{symbol:'BTC',nativeMarketId:1,productKind:'perp',size:'2',entryPrice:'100',notional:'200',unrealizedPnl:'0'}];return {a,data,order};}
 it('reviews remaining quantity and preserves native kind, position and original order terms',()=>{
  const {a,data,order}=editable(),command=prepareOrderModification(a,data,order,{size:'1.5',price:'88',triggerPrice:'89'},'modify-test');
  expect(command).toMatchObject({operation:'modify',reduceOnly:true,kind:'stop-loss',size:'1.5',triggerPrice:'89',reviewedPositionSize:'2',reviewedOrder:{nativeVersion:8,initialSize:'3',filledSize:'1',size:'2'},plan:{entry:'88',risk:{value:'0'}}});expect(order.price).toBe('89');
 });
 it('shares live exit proposals, preserves original terms and fences cancellation against later input',()=>{
  const {a,data,order}=editable(),store=new OrderDraftStore(),generation=store.select(a,'BTC');store.updateData(generation,data);
  store.editOrder(order,{price:'88'});const previous=store.state.orderEdit;
  expect(store.dragOrder(order,91.26)).toBe(true);expect(store.state.orderEdit).toMatchObject({order:{price:'89',triggerPrice:'90'},values:{price:'88',triggerPrice:'91.3'}});expect(store.data!.snapshot.orders[0].triggerPrice).toBe('90');
  const revision=store.state.revision;expect(store.restoreOrderEdit(previous,generation,revision)).toBe(true);expect(store.state.orderEdit!.values.triggerPrice).toBe('90');
  store.editOrder(order,{size:'1'});expect(store.restoreOrderEdit(previous,generation,revision)).toBe(false);expect(store.state.orderEdit!.values.size).toBe('1');
  const changed=structuredClone(data);changed.snapshot.orders[0].nativeVersion=9;store.updateData(generation,changed);expect(store.dragOrder(order,92)).toBe(false);expect(()=>store.editOrder(order,{price:'87'})).toThrow(/changed/);expect(store.state.orderEdit!.values.price).toBe('88');
  store.select({...a,id:'different'},'BTC');expect(store.state.orderEdit).toBeNull();expect(store.restoreOrderEdit(previous,generation,store.state.revision)).toBe(false);
 });
 it('shows solid authoritative and separate proposed lines without replacing native prices',()=>{
  const {a,data,order}=editable(),store=new OrderDraftStore(),generation=store.select(a,'BTC');store.updateData(generation,data);store.dragOrder(order,92);
  const primitive=new TradingDraftPrimitive(store,()=>true),lines=(primitive as any).lines();expect(lines.filter((line:any)=>line.id==='order:789')).toMatchObject([{price:90,draft:false,editable:false},{price:92,draft:true,editable:true}]);
  const rc:any={plotWidth:500,plotHeight:200,priceScale:{priceToY:(p:number)=>p}};expect(primitive.hitTest(50,92,rc)?.externalId).toBe('execution-order:789');store.discardOrderEdit();expect((primitive as any).lines().filter((line:any)=>line.id==='order:789')).toHaveLength(1);
 });
 it('rejects stale or changed identity, incomplete proofs, activation and unsupported entry edits',()=>{
  for(const patch of [{reduceOnly:false},{nativeVersion:undefined},{filledSize:'2'},{status:'filled'},{triggerStatus:'parent-order'},{productKind:'spot' as const},{nativeMarketId:0}]){const {a,data,order}=editable();Object.assign(order,patch);expect(()=>prepareOrderModification(a,data,order,{size:'1',price:'88',triggerPrice:'89'},'modify-test')).toThrow();}
  const {a,data,order}=editable();expect(()=>prepareOrderModification({...a,environment:'mainnet'},data,order,{size:'1',price:'88',triggerPrice:'89'},'modify-test')).toThrow();
  expect(()=>prepareOrderModification(a,data,{...order,price:'87'},{size:'1',price:'88',triggerPrice:'89'},'modify-test')).toThrow(/changed/);
  data.snapshot.asOf-=15001;expect(()=>prepareOrderModification(a,data,order,{size:'1',price:'88',triggerPrice:'89'},'modify-test')).toThrow(/Fresh/);
 });
 it('allows reducing an oversized exit after a partial position close',()=>{const {a,data,order}=editable();data.snapshot.positions[0].size='1';expect(prepareOrderModification(a,data,order,{size:'1',price:'88',triggerPrice:'89'},'modify-test')).toMatchObject({size:'1',reviewedPositionSize:'1'});});
 it('rejects oversized, imprecise and missing trigger edits without rounding the review',()=>{
  const {a,data,order}=editable();for(const edit of [{size:'3',price:'88',triggerPrice:'89'},{size:'1.0001',price:'88',triggerPrice:'89'},{size:'1',price:'88.01',triggerPrice:'89'},{size:'1',price:'88'}])expect(()=>prepareOrderModification(a,data,order,edit,'modify-test')).toThrow();
 });
});

it.each([false,true])('freezes a resting entry and attached protection (post-only=%s)',postOnly=>{
 const {store,d}=executable();store.edit({kind:'limit',price:'',postOnly});
 const review=prepareDraftExecution(store.state,d,'ticket-resting');
 expect(review.command).toMatchObject({kind:postOnly?'post-only':'limit',plan:{entry:'100',stop:'95'},protection:{stop:{triggerPrice:'95'}}});
 store.edit({price:'99'});const explicit=prepareDraftExecution(store.state,d,'ticket-explicit');
 expect(explicit.command.plan.entry).toBe('99');expect(review.command.plan.entry).toBe('100');
 store.edit({price:'98'});expect(explicit.command.plan.entry).toBe('99');
 expect(()=>prepareDraftExecution({...store.state,kind:'market',postOnly:true},d,'ticket-invalid')).toThrow();
});

it('retires draft levels when authenticated native exposure appears and requires a deliberate new draft',()=>{
 const {store,data,generation}=setup();store.edit({stop:{enabled:true,unit:'price',value:'95'},target:{enabled:true,unit:'price',value:'110'}});
 const primitive=new TradingDraftPrimitive(store),levels=()=> (primitive as any).lines();
 expect(levels().filter((l:any)=>l.draft)).toHaveLength(3);
 const live=structuredClone(data);live.snapshot.positions=[{symbol:'BTC',nativeMarketId:1,productKind:'perp',size:'0.5',entryPrice:'100',notional:'50',unrealizedPnl:'1'}];
 const revision=store.state.revision;store.updateData(generation,live);
 expect(levels().filter((l:any)=>l.draft)).toHaveLength(0);expect(levels()).toMatchObject([{id:'position',draft:false,editable:false}]);
 expect(store.state.revision).toBeGreaterThan(revision);expect(store.drag('stop',96)).toBe(false);
 expect(store.state.stop.value).toBe('95');store.edit({slippageBps:'25'});expect(store.state.slippageBps).toBe('25');
 store.startNewEntry();expect(store.state.size).toBe('');expect(store.state.stop.enabled).toBe(false);
 store.edit({size:'1',price:'99'});store.updateData(generation,live);
 expect(levels().some((l:any)=>l.id==='entry'&&l.draft)).toBe(true);
 store.updateData(generation,data);expect(store.state.price).toBe('99');
});
it('does not retire a draft for stale, incomplete, unrelated or reduce-only observations',()=>{
 const {store,data,generation}=setup();const order:any={accountId:account.id,symbol:'BTC',nativeMarketId:1,productKind:'perp',orderId:'22',clientOrderId:'3',size:'1',price:'100',side:'buy',reduceOnly:false,status:'open'};
 for(const snapshot of [{...data.snapshot,orders:[order],ordersComplete:false},{...data.snapshot,orders:[order],asOf:Date.now()-15001},{...data.snapshot,orders:[{...order,nativeMarketId:2}]},{...data.snapshot,orders:[{...order,accountId:'other'}]},{...data.snapshot,orders:[{...order,reduceOnly:true}]},{...data.snapshot,orders:[{...order,status:'filled'}]}]){
  store.updateData(generation,{...data,snapshot});expect((new TradingDraftPrimitive(store) as any).lines().some((l:any)=>l.id==='entry')).toBe(true);
 }
 store.updateData(generation,{...data,snapshot:{...data.snapshot,orders:[order]}});expect((new TradingDraftPrimitive(store) as any).lines().some((l:any)=>l.id==='entry')).toBe(false);
 store.updateData(generation,data);expect(store.state.entryMode).toBe('manage');
 store.select(account);expect(store.state.entryMode).toBe('draft');
});

it('reviews unfilled native entry edits using the original plan and observed attached children',()=>{
 const {store,d}=executable(),account=store.state.account!;
 const entry:any={accountId:account.id,symbol:'BTC',nativeMarketId:1,productKind:'perp',orderId:'55',clientOrderId:'111',side:'buy',size:'1',initialSize:'1',filledSize:'0',nativeVersion:8,price:'100',reduceOnly:false,status:'open',nativeType:'limit',nativeTimeInForce:'good-till-time'};
 const child:any={...entry,orderId:'56',clientOrderId:'222',side:'sell',size:'0',initialSize:'0',price:'94.6',triggerPrice:'95',reduceOnly:true,status:'pending',nativeType:'stop-loss-limit',triggerStatus:'parent-order'};
 const plan=prepareDraftExecution({...store.state,kind:'limit',price:'100'},d,'ticket-original').command.plan;
 d.entryControl={accountId:account.id,scope:accountScope(account),nativeMarketId:1,clientOrderId:'111',kind:'limit',plan,authorizedRisk:'100',protection:{stop:{clientOrderId:'222',triggerPrice:'95',price:'94.6'}}};d.snapshot.orders=[entry,child];
 const command=prepareOrderModification(account,d,entry,{size:'1',price:'101'},'modify-entry');
 expect(command).toMatchObject({reduceOnly:false,reviewedPositionSize:'0',plan:{id:plan.id,entry:'101',stop:'95'},size:'1',orderId:'55'});
 expect(command.plan.targets).toEqual(plan.targets);expect(d.entryControl.plan.entry).toBe('100');
 store.updateData(store.state.generation,d);expect(store.dragOrder(entry,101)).toBe(true);expect(store.state.orderEdit?.values.price).toBe('101');
 for(const change of [{filledSize:'0.1',size:'0.9'},{clientOrderId:'333'},{nativeTimeInForce:'post-only'}]){
  const changed={...entry,...change};expect(()=>prepareOrderModification(account,{...d,snapshot:{...d.snapshot,orders:[changed,child]}},changed,{size:'1',price:'101'},'modify-entry')).toThrow();
 }
 expect(()=>prepareOrderModification(account,{...d,entryControl:undefined},entry,{size:'1',price:'101'},'modify-entry')).toThrow(/original/);
 expect(()=>prepareOrderModification(account,{...d,snapshot:{...d.snapshot,orders:[entry]}},entry,{size:'1',price:'101'},'modify-entry')).toThrow(/protection/);
 for(const change of [{triggerStatus:'mark-price'},{price:'94.5'},{triggerPrice:'94'},{reduceOnly:false},{size:'1'},{nativeMarketId:2}])expect(()=>prepareOrderModification(account,{...d,snapshot:{...d.snapshot,orders:[entry,{...child,...change}]}},entry,{size:'1',price:'101'},'modify-entry')).toThrow(/protection/);
 expect(()=>prepareOrderModification(account,{...d,snapshot:{...d.snapshot,orders:[entry,child,{...child,orderId:'57'}]}},entry,{size:'1',price:'101'},'modify-entry')).toThrow(/protection/);
 const lines=(new TradingDraftPrimitive(store,()=>true) as any).lines();expect(lines.filter((l:any)=>l.id==='order:55')).toMatchObject([{price:100,draft:false,editable:false},{price:101,draft:true,editable:true}]);
 expect(()=>prepareOrderModification(account,d,entry,{size:'100',price:'101'},'modify-entry')).toThrow();
});

it('prepares explicit plain and TP-only reviews with unknown loss and requires policy/independent size',async()=>{
 const {prepareUnprotectedDraftExecution}=await import('../src/trading/draft-execution');const {store,d}=executable();
 const draft={...store.state,stop:{...store.state.stop,enabled:false}};
 for(const enabled of [false,true]){
  const review=prepareUnprotectedDraftExecution({...draft,target:{enabled,unit:'price',value:'110'}},d,'ticket-unprotected',true);
  expect(review.estimatedRisk).toBeNull();expect(review.command).not.toHaveProperty('plan');expect(review.command.entryAuthorization).not.toHaveProperty('stop');expect(Boolean(review.command.protection?.target)).toBe(enabled);
 }
 expect(()=>prepareUnprotectedDraftExecution(draft,d,'ticket-unprotected',false)).toThrow(/policy/);
 expect(()=>prepareUnprotectedDraftExecution({...draft,sizing:'fixed-cash'},d,'ticket-risk',true)).toThrow(/requires a stop/);
});
