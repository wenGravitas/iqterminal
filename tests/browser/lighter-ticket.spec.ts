import {createRequire} from 'node:module';
import {test,expect} from '@playwright/test';
import {twoChartWorkspaceState} from './workspace-state';
test.use({storageState:twoChartWorkspaceState('http://127.0.0.1:5188')});
test('one ticket owns Lighter draft lines and switching back preserves the Hyperliquid ticket',async({page,context})=>{
 test.setTimeout(60000); // Full account invalidation/reconfiguration and both venue tickets on the Pi.
 // Playwright does not route WebSockets created in dedicated workers. Use an
 // isolated loopback server and rewrite only this test's served module endpoint.
 const {WebSocketServer}=createRequire(import.meta.resolve('viem'))('ws');
 const server=new WebSocketServer({host:'127.0.0.1',port:0});
 await new Promise<void>(resolve=>server.once('listening',resolve));
 const address=server.address();let socketSubscriptions=0;let quoteShift=0;
 server.on('connection',(socket:any)=>{
  let timer:ReturnType<typeof setInterval>|undefined;let nonce=10;
  socket.on('message',(raw:any)=>{const message=JSON.parse(String(raw));if(message.type==='subscribe'){
   socketSubscriptions++;socket.send(JSON.stringify({type:'subscribed/order_book',channel:'order_book:1',order_book:{code:0,nonce,begin_nonce:0,bids:[{price:'83499',size:'1'}],asks:[{price:'83501',size:'1'}]}}));
   timer=setInterval(()=>{const previous=nonce++;socket.send(JSON.stringify({type:'update/order_book',channel:'order_book:1',order_book:{code:0,nonce,begin_nonce:previous,bids:[{price:'83499',size:quoteShift?'0':'1'},{price:String(83499+quoteShift),size:'1'}],asks:[{price:'83501',size:quoteShift?'0':'1'},{price:String(83501+quoteShift),size:'1'}]}}));},500);
  }else if(message.type==='unsubscribe')clearInterval(timer);});
  socket.on('close',()=>clearInterval(timer));
 });
 try {
 await context.route('**/src/trading/foundation/lighter-quote-stream.ts*',async route=>{
  const response=await route.fetch();const body=(await response.text()).replace('wss://mainnet.zklighter.elliot.ai/stream',`ws://127.0.0.1:${address.port}`).replace('wss://api.testnet.lighter.xyz/stream',`ws://127.0.0.1:${address.port}`);
  await route.fulfill({response,body});
 });
 const owner=`0x${'1'.repeat(40)}`;
 await page.addInitScript(owner=>localStorage.setItem('iq.trading.accounts.v1',JSON.stringify({version:1,groups:[],selectedId:'lighter-a',accounts:[{id:'lighter-a',name:'Lighter scalp',mode:'read-only',environment:'mainnet',identity:{venue:'lighter',owner,accountIndex:123,apiKeyIndex:2},policy:{maxRiskCash:'100',maxGrossNotional:'100000',maxLeverage:'1'}}]})),owner);
 let reads=0;await context.route(/^https:\/\/(?:mainnet\.zklighter\.elliot\.ai|api\.testnet\.lighter\.xyz)\/api\/v1\//,async route=>{
  reads++;const url=route.request().url();let json:any;
  if(url.includes('/account?'))json={code:200,accounts:[{account_index:url.includes('testnet')?124:123,l1_address:owner,total_asset_value:'10000',available_balance:'10000',positions:[],pending_order_count:0,account_trading_mode:0}]};
  else if(url.includes('/orderBooks'))json={code:200,order_books:[{market_id:1,symbol:'BTC',market_type:'perp',status:'active',supported_size_decimals:5,supported_price_decimals:1,min_base_amount:'0.0001',min_quote_amount:'10',maker_fee:'0',taker_fee:'0'}]};
  else if(url.includes('/orderBookDetails'))json={code:200,order_book_details:[{market_id:1,symbol:'BTC',mark_price:'83500',default_initial_margin_fraction:1000}]};
  else json={code:200,bids:[{price:'83499'}],asks:[{price:'83501'}]};
  await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json});
 });
 await page.goto('/?fixture=1');await page.waitForFunction(()=>Boolean((window as any).__terminal));await page.evaluate(()=> (window as any).__terminal.addHyperliquidTrading());
 const ticket=page.locator('.hyperliquid-trading[data-view=trade]');
 await ticket.getByLabel('Trading account',{exact:true}).selectOption('lighter-a');
 await expect(ticket.locator('.hl-status')).toContainText('READ-ONLY');
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.preview.entry)).toBe('83500');
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.preview.quoteFresh)).toBe(true);
 await ticket.getByLabel('BTC order size',{exact:true}).fill('0.01');
 await expect(ticket).toContainText('No draft stop · loss risk is unbounded by this plan');
 await ticket.getByLabel('Stop loss enabled').check();
 await expect(ticket).not.toContainText('No draft stop · loss risk is unbounded by this plan');
 await ticket.getByLabel('Stop loss value',{exact:true}).fill('83000');
 await ticket.getByLabel('Take profit enabled').check();
 await ticket.getByLabel('Take profit value',{exact:true}).fill('84000');
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.preview)).toMatchObject({entry:'83500',size:'0.01',stop:'83000',target:'84000'});
 expect(await page.evaluate(()=>[...(window as any).__terminal.panels.values()].every((p:any)=>p.tradingChartOverlay.sharedAttached))).toBe(true);
 for(const panel of await page.locator('.candle-panel').all()){const close=panel.locator('.chart-objects-panel').getByRole('button',{name:'Close Object Tree',exact:true});if(await close.isVisible())await close.click();}
 const chartPanel=page.locator('.candle-panel').first();
 const point=await chartPanel.evaluate(panel=>{
  const p=(window as any).__terminal.panels.get((panel as HTMLElement).dataset.panelId!);const chart=p.engine.chart,rect=panel.querySelector('.chart-stage')!.getBoundingClientRect(),plot=chart.plotRect(0),y=chart.priceToCoordinate(83500,0);
  if(y===null||y<plot.top||y>plot.top+plot.height)throw Error('Draft entry outside chart view');
  return {x:rect.left+plot.left+plot.width*.3,y:rect.top+y};
 });
 await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x,point.y-12,{steps:4});await page.mouse.up();
 await expect(ticket.getByLabel('BTC order limit price',{exact:true})).not.toHaveValue('');
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.state.price)).not.toBe('83500');
 await ticket.locator('.hl-scroll-body').evaluate(e=>e.scrollTop=0);
 await page.screenshot({path:'artifacts/lighter-trading/draft-ticket.png'});
 await ticket.getByLabel('BTC order limit price',{exact:true}).fill('83600');
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.preview.entry)).toBe('83600');
 await ticket.getByLabel('BTC order limit price',{exact:true}).fill('');
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.preview.entry)).toBe('83500');
 quoteShift=10;
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.preview.entry)).toBe('83510');
 await page.evaluate(()=>(window as any).__terminal.trading.refresh());
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.preview.entry)).toBe('83510');
 await ticket.getByRole('tab',{name:'Market',exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.preview.entry)).toBe('83511');
 await ticket.getByRole('radio',{name:'Sell / Short',exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.preview.entry)).toBe('83509');
 await expect(ticket.getByRole('button',{name:'Execution locked',exact:true})).toBeDisabled();
 const localToken='fixture-local-read-token-never-saved-to-storage';let localRequests=0,mutations=0;
 await context.route('http://127.0.0.1:8790/**',async route=>{if(route.request().method()==='POST'){mutations++;await route.fulfill({status:403,body:'Read-only'});}else await route.fallback();});
 let accountEquity='12000',releaseInvalidation:(()=>void)|undefined;
 await context.route('http://127.0.0.1:8790/v1/account-events?*',async route=>{expect(route.request().headers().authorization).toBe(`Bearer ${localToken}`);if(!new URL(route.request().url()).searchParams.get('cursor')){await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{cursor:'fixture:0',changed:true}});return;}await new Promise<void>(resolve=>{releaseInvalidation=resolve;});try{await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{cursor:'fixture:1',changed:true}});}catch{/* Session consumer was disposed. */}});
 await context.route('http://127.0.0.1:8790/v1/accounts',async route=>{
  localRequests++;expect(route.request().headers().authorization).toBe(`Bearer ${localToken}`);
  const account=await page.evaluate(()=>JSON.parse(localStorage.getItem('iq.trading.accounts.v1')!).accounts[0]);const now=Date.now();
  await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{environment:'mainnet',executionEnabled:false,accounts:[{account,verification:{accountIndex:123,apiKeyIndex:2,verifiedAt:now,validUntil:0,marketIds:[1],series:[],allowedIps:[]},snapshot:{accountId:account.id,scope:'lighter:mainnet:123',environment:'mainnet',venue:'lighter',asOf:now,equity:accountEquity,availableMargin:'11000',grossNotional:'3340',positions:[{symbol:'BTC',nativeMarketId:1,productKind:'perp',size:'0.04',entryPrice:'83000',notional:'3340',unrealizedPnl:'20'}],orders:[{accountId:account.id,symbol:'BTC',orderId:'456',clientOrderId:'1234',nativeMarketId:1,productKind:'perp',size:'0.04',initialSize:'0.04',filledSize:'0',nativeVersion:8,price:'83490',triggerPrice:'83500',nativeType:'stop-loss-limit',triggerStatus:'mark-price',side:'sell',reduceOnly:true,status:'pending'}],fills:[{accountId:account.id,id:'18446744073709551615:buy',orderId:'456',symbol:'BTC',nativeMarketId:1,productKind:'perp',side:'buy',size:'0.01',price:'83000',fee:null,time:now}],orderHistory:[{accountId:account.id,orderId:'18446744073709551615',symbol:'BTC',nativeMarketId:1,productKind:'perp',side:'buy',size:'0',initialSize:'0.01',filledSize:'0.01',price:'83000',status:'filled',updatedAt:now}],historyCoverage:{fillsMore:true,ordersMore:true,asOf:now},ordersComplete:true,fillsComplete:false,tier:'standard',marginMode:'cross',imposedDelayMs:300,permission:'read-only'}}]}});
 });
 await page.locator('#trading-accounts').click();const accountsPanel=page.locator('.trading-foundation');
 await accountsPanel.getByText('Advanced legacy service connections',{exact:true}).click();
 await accountsPanel.getByText('Lighter authenticated account reads',{exact:true}).click();
 await accountsPanel.getByLabel('Lighter read-only service token',{exact:true}).fill(localToken);
 await accountsPanel.getByRole('button',{name:'Connect Lighter account reads',exact:true}).click();
 await expect(accountsPanel.getByText('Authenticated Lighter mainnet reads connected · ticket execution remains locked',{exact:true})).toBeVisible();
 await expect(accountsPanel.getByLabel('Lighter read-only service token',{exact:true})).toHaveValue('');
 await expect(ticket.locator('.hl-status')).toContainText('AUTHENTICATED READ-ONLY');
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.data.snapshot.equity)).toBe('12000');
 await expect.poll(()=>Boolean(releaseInvalidation)).toBe(true);const publicReadsBeforeInvalidation=reads;accountEquity='12001';releaseInvalidation!();
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.data.snapshot.equity),{timeout:10000}).toBe('12001');expect(reads).toBe(publicReadsBeforeInvalidation);
 await expect(ticket.getByRole('button',{name:'New entry',exact:true})).toBeVisible();await expect(ticket.getByLabel('BTC order size',{exact:true})).toBeDisabled();await expect(ticket.getByLabel('BTC order size',{exact:true})).toBeHidden();
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.state.entryMode)).toBe('manage');
 const ordersTab=page.locator('.dv-tab').filter({hasText:'Open orders · Lighter BTC'});await ordersTab.click();
 await expect(page.locator('.hyperliquid-trading[data-view="open-orders"]')).toContainText('#456');
 const orders=page.locator('.hyperliquid-trading[data-view="open-orders"]');
 const livePoint=await chartPanel.evaluate(panel=>{const p=(window as any).__terminal.panels.get((panel as HTMLElement).dataset.panelId!),chart=p.engine.chart,rect=panel.querySelector('.chart-stage')!.getBoundingClientRect(),plot=chart.plotRect(0),y=chart.priceToCoordinate(83500,0);if(y===null||y<plot.top||y>plot.top+plot.height)throw Error('Native stop outside view');return {x:rect.left+plot.left+plot.width*.3,y:rect.top+y};});
 await page.mouse.move(livePoint.x,livePoint.y);await page.mouse.down();await page.mouse.move(livePoint.x,livePoint.y-8,{steps:3});await page.keyboard.press('Escape');await page.mouse.up();expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.state.orderEdit)).toBeNull();
 await page.mouse.move(livePoint.x,livePoint.y);await page.mouse.down();await page.mouse.move(livePoint.x,livePoint.y-10,{steps:4});await page.mouse.up();
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.state.orderEdit?.values.triggerPrice)).not.toBe('83500');
 const proposal=await page.evaluate(()=>(window as any).__terminal.trading.draft.state.orderEdit);expect(proposal.order.triggerPrice).toBe('83500');expect(proposal.values.price).toBe('83490');
 await expect(orders.getByLabel('Trigger price for order 456',{exact:true})).toHaveValue(proposal.values.triggerPrice);
 await expect(orders.getByRole('button',{name:'Review edit',exact:true})).toBeDisabled();
 await orders.getByLabel('Trigger price for order 456',{exact:true}).fill('83490');expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.state.orderEdit.values.triggerPrice)).toBe('83490');
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.data.snapshot.orders[0].triggerPrice)).toBe('83500');
 await page.screenshot({path:'artifacts/lighter-trading/order-drag.png'});
 await orders.getByRole('button',{name:'Discard edit',exact:true}).click();expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.state.orderEdit)).toBeNull();
 await ticket.getByRole('button',{name:'New entry',exact:true}).click();await expect(ticket.getByLabel('BTC order size',{exact:true})).toBeEnabled();await expect(ticket.getByLabel('BTC order size',{exact:true})).toHaveValue('');
 await expect(ticket.getByLabel('Stop loss enabled')).not.toBeChecked();expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.data.snapshot.orders[0].orderId)).toBe('456');
 expect(mutations).toBe(0);

 await page.locator('.dv-tab').filter({hasText:'Trade history · Lighter BTC'}).click();
 await expect(page.locator('.hyperliquid-trading[data-view="trade-history"]')).toContainText('fee unavailable');
 await expect(page.locator('.hyperliquid-trading[data-view="trade-history"]')).toContainText('older history exists');
 await page.locator('.dv-tab').filter({hasText:'Order history · Lighter BTC'}).click();
 await expect(page.locator('.hyperliquid-trading[data-view="order-history"]')).toContainText('#18446744073709551615');
 expect(await page.evaluate(value=>Object.values(localStorage).some(item=>String(item).includes(value)),localToken)).toBe(false);
 await page.locator('#trading-accounts').click();
 await accountsPanel.getByRole('button',{name:'Disconnect Lighter account reads',exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.data.snapshot.ordersComplete)).toBe(false);
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.data.snapshot.orders[0].orderId)).toBe('456');
 expect(localRequests).toBeGreaterThan(0);
 const testToken='fixture-distinct-testnet-token-not-persisted';
 await context.route('http://127.0.0.1:8789/v1/accounts',async route=>{
  expect(route.request().headers().authorization).toBe(`Bearer ${testToken}`);
  const main=await page.evaluate(()=>JSON.parse(localStorage.getItem('iq.trading.accounts.v1')!).accounts[0]);const account={...main,id:'lighter-test',name:'Lighter testnet',environment:'testnet',identity:{...main.identity,accountIndex:124}},now=Date.now();
  await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{intents:[],environment:'testnet',executionEnabled:true,accounts:[{account,verification:{accountIndex:124,apiKeyIndex:2,verifiedAt:now,validUntil:0,marketIds:[1],series:[],allowedIps:[]},snapshot:{accountId:account.id,scope:'lighter:testnet:124',environment:'testnet',venue:'lighter',asOf:now,equity:'9000',availableMargin:'9000',grossNotional:'0',positions:[],orders:[],fills:[],ordersComplete:true,fillsComplete:false,tier:'standard',marginMode:'cross',imposedDelayMs:300,permission:'testnet-authorized'}}]}});
 });
 await accountsPanel.getByLabel('Lighter local service environment',{exact:true}).selectOption('testnet');
 await accountsPanel.getByLabel('Lighter read-only service token',{exact:true}).fill(testToken);
 await accountsPanel.getByRole('button',{name:'Connect Lighter account reads',exact:true}).click();
 await expect(accountsPanel.getByText('Authenticated Lighter testnet reads connected · review testnet orders in Trading',{exact:true})).toBeVisible();
 await ticket.getByLabel('Trading account',{exact:true}).focus();
 await ticket.getByLabel('Trading account',{exact:true}).selectOption('lighter-test');
 await expect(ticket.locator('.hl-status')).toContainText('TESTNET');
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.data?.snapshot.permission)).toBe('testnet-authorized');
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.preview.quoteFresh)).toBe(true);
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.data.snapshot.scope)).toBe('lighter:testnet:124');
 expect(await page.evaluate(value=>Object.values(localStorage).some(item=>String(item).includes(value)),testToken)).toBe(false);
 await expect(ticket.getByRole('button',{name:'Execution locked',exact:true})).toBeDisabled();

 await page.setViewportSize({width:720,height:860});
 await ticket.locator('.hl-scroll-body').evaluate(e=>e.scrollTop=0);
 await page.screenshot({path:'artifacts/lighter-trading/draft-ticket-narrow.png'});
 await page.setViewportSize({width:1366,height:768});
 await ticket.getByLabel('Trading account',{exact:true}).selectOption('');
 await expect(ticket.locator('.hl-toolbar strong')).toHaveText('Hyperliquid · BTC Perpetual');
 await expect(ticket.getByRole('tab',{name:'TP / SL',exact:true})).toBeVisible();
 await expect(ticket.getByRole('button',{name:'Review order',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.state.account)).toBeNull();
 await expect.poll(()=>server.clients.size).toBe(0);
 expect(reads).toBeGreaterThan(0);expect(socketSubscriptions).toBe(2);
 } finally {for(const socket of server.clients)socket.terminate();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

for(const scenario of ['ioc','edit','entry-edit','limit','post-only','plain','target-only'] as const)test(scenario==='edit'?'normal open orders reviews native edits and reconciles a lost acknowledgment':`normal ticket ${scenario} confirms one native testnet group and reconciles an uncertain attempt without resending`,async({page,context})=>{
 const unprotected=scenario==='plain'||scenario==='target-only',exerciseEdit=scenario==='edit'||scenario==='entry-edit',entryKind=exerciseEdit?'ioc':unprotected?'limit':scenario;
 test.setTimeout(60000); // Includes a deliberate stale-quote wait plus entry, cancellation and close recovery on the Pi.
 const {WebSocketServer}=createRequire(import.meta.resolve('viem'))('ws'),server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise<void>(resolve=>server.once('listening',resolve));const address=server.address();let quotesPaused=false;
 server.on('connection',(socket:any)=>{let timer:ReturnType<typeof setInterval>|undefined,nonce=10;socket.on('message',(raw:any)=>{if(JSON.parse(String(raw)).type!=='subscribe')return;socket.send(JSON.stringify({type:'subscribed/order_book',channel:'order_book:1',order_book:{code:0,nonce,begin_nonce:0,bids:[{price:'83499',size:'1'}],asks:[{price:'83501',size:'1'}]}}));timer=setInterval(()=>{if(quotesPaused)return;const previous=nonce++;socket.send(JSON.stringify({type:'update/order_book',channel:'order_book:1',order_book:{code:0,nonce,begin_nonce:previous,bids:[],asks:[]}}));},500);});socket.on('close',()=>clearInterval(timer));});
 try{
  await context.route('**/src/trading/foundation/lighter-quote-stream.ts*',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace('wss://api.testnet.lighter.xyz/stream',`ws://127.0.0.1:${address.port}`)});});
  const owner=`0x${'1'.repeat(40)}`,account={id:'test-ticket',name:'Testnet account',environment:'testnet',mode:'read-only',identity:{venue:'lighter',owner,accountIndex:124,apiKeyIndex:2},policy:{maxRiskCash:'100',maxGrossNotional:'100000',maxLeverage:'1'}},token='fixture-testnet-ticket-token-no-private-key';
  await page.addInitScript(account=>localStorage.setItem('iq.trading.accounts.v1',JSON.stringify({version:1,accounts:[account],groups:[],selectedId:account.id})),account);
  await context.route('https://api.testnet.lighter.xyz/api/v1/**',async route=>{const url=route.request().url();const json=url.includes('/account?')?{code:200,accounts:[{account_index:124,l1_address:owner,total_asset_value:'10000',available_balance:'10000',positions:[],pending_order_count:0,account_trading_mode:0}]}:url.includes('/orderBooks')?{code:200,order_books:[{market_id:1,symbol:'BTC',market_type:'perp',status:'active',supported_size_decimals:5,supported_price_decimals:1,min_base_amount:'0.0001',min_quote_amount:'10',maker_fee:'0',taker_fee:'0'}]}:url.includes('/orderBookDetails')?{code:200,order_book_details:[{market_id:1,symbol:'BTC',mark_price:'83500',default_initial_margin_fraction:1000}]}:{code:200,bids:[{price:'83499'}],asks:[{price:'83501'}]};await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json});});
  let attachedChild:any=null;let commands=0,reconciliations=0,record:any,submitted:any,workingOrder:any=null,cancelRecord:any,cancelBody:any,cancels=0,cancelChecks=0,position:any=null,closeRecord:any,closeBody:any,closes=0,closeChecks=0,edits=0,editChecks=0,editRecord:any,editBody:any;
  if(scenario==='entry-edit'){
   const plan={id:'ticket-original',version:1,base:'BTC',side:'buy',entry:'83400',stop:'83000',risk:{mode:'fixed-cash',value:'100'},stopMode:'absolute',targets:[],stopPercent:'100',slippageBps:'50',maxDriftBps:'1000',maxDelayMs:30000,createdAt:Date.now()};
   workingOrder={accountId:account.id,symbol:'BTC',orderId:'789',clientOrderId:'111',nativeVersion:8,initialSize:'0.01',filledSize:'0',nativeMarketId:1,productKind:'perp',side:'buy',size:'0.01',price:'83400',reduceOnly:false,status:'open',nativeType:'limit',nativeTimeInForce:'good-till-time'};
   attachedChild={...workingOrder,orderId:'790',clientOrderId:'222',side:'sell',size:'0',initialSize:'0',price:'82585',triggerPrice:'83000',reduceOnly:true,status:'pending',nativeType:'stop-loss-limit',triggerStatus:'parent-order'};
   record={intentId:plan.id,accountId:account.id,scope:'lighter:testnet:124',environment:'testnet',base:'BTC',nativeMarketId:1,productKind:'perp',operation:'place',status:'acknowledged',risk:'10',authorizedRisk:'100',clientOrderId:'111',planId:plan.id,entryPlan:plan,execution:{reduceOnly:false,kind:'limit',side:'buy',price:plan.entry,slippageBps:'50',protection:{stop:{clientOrderId:'222',triggerPrice:'83000',price:'82585'}}}};
  }
  await context.route('http://127.0.0.1:8789/**',async route=>{
   if(route.request().method()==='OPTIONS'){await route.fulfill({headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization,Content-Type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}});return;}
   expect(route.request().headers().authorization).toBe(`Bearer ${token}`);const path=new URL(route.request().url()).pathname,now=Date.now();
   if(path==='/v1/commands'){const body=route.request().postDataJSON();if(body.operation==='modify'){edits++;editBody=body;editRecord={intentId:body.idempotencyKey,accountId:account.id,scope:'lighter:testnet:124',environment:'testnet',nativeMarketId:1,base:'BTC',operation:'modify',orderId:body.orderId,status:'unknown',risk:null};await route.abort();return;}if(body.reduceOnly){closes++;closeBody=body;closeRecord={intentId:body.idempotencyKey,accountId:account.id,scope:'lighter:testnet:124',environment:'testnet',nativeMarketId:1,base:'BTC',operation:'place',execution:{reduceOnly:true,kind:'ioc'},status:'unknown',risk:null};await route.abort();return;}if(body.operation==='cancel'){cancels++;cancelBody=body;cancelRecord={intentId:body.idempotencyKey,accountId:account.id,scope:'lighter:testnet:124',environment:'testnet',nativeMarketId:1,base:'BTC',operation:'cancel',orderId:'456',status:'unknown',risk:null};await route.abort();return;}commands++;submitted=body;record={intentId:submitted.idempotencyKey,accountId:account.id,scope:'lighter:testnet:124',environment:'testnet',nativeMarketId:1,base:'BTC',status:'unknown',risk:unprotected?null:'10',...(unprotected?{reservationKind:'unprotected-exclusive',entryAuthorization:body.entryAuthorization,planId:body.entryAuthorization.id,operation:'place',execution:{side:body.entryAuthorization.side,price:body.entryAuthorization.entry,size:body.size,reduceOnly:false,protection:body.protection}}:{})};await route.abort();return;}
   if(path==='/v1/reconcile'){if(route.request().postDataJSON().intentId===editRecord?.intentId){editChecks++;editRecord={...editRecord,modificationObserved:true};workingOrder={...workingOrder,price:editBody.plan.entry,triggerPrice:editBody.triggerPrice,nativeVersion:9};await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:editRecord});return;}if(route.request().postDataJSON().intentId===closeRecord?.intentId){closeChecks++;closeRecord={...closeRecord,orderTerminal:true};position={...position,size:'0.01'};await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:closeRecord});return;}if(route.request().postDataJSON().intentId===cancelRecord?.intentId){cancelChecks++;cancelRecord={...cancelRecord,orderTerminal:true};workingOrder=null;await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:cancelRecord});return;}reconciliations++;record={...record,risk:null,reconciledFlat:true};await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:record});return;}
   await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{environment:'testnet',executionEnabled:true,allowUnprotectedEntries:unprotected,intents:[...(record?[record]:[]),...(cancelRecord?[cancelRecord]:[]),...(closeRecord?[closeRecord]:[]),...(editRecord?[editRecord]:[])],accounts:[{account,verification:{accountIndex:124,apiKeyIndex:2,verifiedAt:now,validUntil:0,marketIds:[1],series:[],allowedIps:[]},snapshot:{accountId:account.id,scope:'lighter:testnet:124',environment:'testnet',venue:'lighter',asOf:now,equity:'10000',availableMargin:'10000',grossNotional:'0',positions:position?[position]:[],orders:workingOrder?[workingOrder,...(attachedChild?[attachedChild]:[])]:[],fills:[],ordersComplete:true,fillsComplete:false,tier:'standard',marginMode:'cross',imposedDelayMs:300,permission:'testnet-authorized'}}]}});
  });
  await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).__terminal));await page.evaluate(()=>(window as any).__terminal.addHyperliquidTrading());
  await page.locator('#trading-accounts').click();const accounts=page.locator('.trading-foundation');await accounts.getByText('Advanced legacy service connections',{exact:true}).click();await accounts.getByText('Lighter authenticated account reads',{exact:true}).click();await accounts.getByLabel('Lighter local service environment').selectOption('testnet');await accounts.getByLabel('Lighter read-only service token').fill(token);await accounts.getByRole('button',{name:'Connect Lighter account reads',exact:true}).click();await expect(accounts.getByText('Authenticated Lighter testnet reads connected · review testnet orders in Trading',{exact:true})).toBeVisible();
  const ticket=page.locator('.hyperliquid-trading[data-view=trade]');await ticket.getByLabel('Trading account',{exact:true}).selectOption(account.id);await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.preview.quoteFresh)).toBe(true);
  const orders=page.locator('.hyperliquid-trading[data-view="open-orders"]');
  if(scenario==='entry-edit'){
   await page.locator('.dv-tab').filter({hasText:'Open orders · Lighter BTC'}).click();
   const row=orders.locator('tr[data-native-order="789"]'),editor=orders.locator('tr[data-native-order-edit="789"]');await editor.getByText('Edit order',{exact:true}).click();
   await editor.getByLabel('Limit price for order 789',{exact:true}).fill('83450');
   await editor.getByRole('button',{name:'Review edit',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Edit Lighter TESTNET order'});
   await expect(dialog).toContainText('entry BUY');await expect(dialog).toContainText('Original stop 83000');await expect(dialog).toContainText('83400 → 83450');
   await dialog.getByLabel('Type TESTNET to confirm',{exact:true}).fill('TESTNET');await dialog.getByRole('button',{name:'Confirm action'}).click();
   await expect(row).toContainText('Modification outcome unknown');await expect(editor.getByRole('button',{name:'Review edit',exact:true})).toBeDisabled();
   expect(edits).toBe(1);expect(editBody).toMatchObject({reduceOnly:false,orderId:'789',kind:'limit',reviewedPositionSize:'0',plan:{id:'ticket-original',entry:'83450',stop:'83000'}});
   await row.getByRole('button',{name:'Check edit',exact:true}).click();await expect(row).toContainText('@ 83450');expect(edits).toBe(1);expect(editChecks).toBe(1);
   expect(attachedChild.triggerPrice).toBe('83000');expect(commands).toBe(0);return;
  }
  if(!exerciseEdit){
  await ticket.getByRole('tab',{name:entryKind==='ioc'?'Market':'Limit',exact:true}).click();
  if(entryKind!=='ioc')await ticket.getByLabel('BTC order limit price',{exact:true}).fill('83400');
  if(entryKind==='post-only'){await ticket.getByText('Advanced',{exact:true}).click();await ticket.getByLabel('Post-only limit order',{exact:true}).check();}
  await ticket.getByLabel('BTC order size',{exact:true}).fill('0.01');if(!unprotected){await ticket.getByLabel('Stop loss enabled').check();await ticket.getByLabel('Stop loss value',{exact:true}).fill('83000');}if(scenario!=='plain'){await ticket.getByLabel('Take profit enabled').check();await ticket.getByLabel('Take profit value',{exact:true}).fill('85000');}
  const review=ticket.getByRole('button',{name:'Review testnet order',exact:true});await expect(review).toBeEnabled();await review.click();const dialog=page.getByRole('dialog',{name:'Submit Lighter TESTNET order'});await expect(dialog).toContainText('Account index 124');await expect(dialog).toContainText('BTC perpetual #1');await expect(dialog.getByRole('button',{name:'Confirm action'})).toBeDisabled();
  if(unprotected){await expect(dialog).toContainText('No stop loss');await expect(dialog).toContainText('account risk-cash limits do not bound');}else if(entryKind!=='ioc'){await expect(dialog).toContainText('Protection remains pending while the parent is working');await expect(dialog).toContainText(entryKind==='post-only'?'Post-only limit 83400':'Limit 83400');}
  await page.evaluate(()=>(window as any).__terminal.trading.draft.edit({size:'0.02'}));await dialog.getByLabel('Type TESTNET to confirm',{exact:true}).fill('TESTNET');await dialog.getByRole('button',{name:'Confirm action'}).click();expect(commands).toBe(0);
  await review.click();await dialog.getByLabel('Type TESTNET to confirm',{exact:true}).fill('TESTNET');await dialog.getByRole('button',{name:'Confirm action'}).click();await expect.poll(()=>commands).toBe(1);await expect(review).toBeDisabled();await expect(ticket).toContainText('Outcome unknown');if(unprotected){expect(submitted).not.toHaveProperty('plan');expect(submitted.entryAuthorization).toMatchObject({authorizationKind:'unprotected-exclusive',size:'0.02'});expect(Boolean(submitted.protection?.target)).toBe(scenario==='target-only');}else expect(submitted).toMatchObject({confirmation:'TESTNET',accountId:account.id,scope:'lighter:testnet:124',credentialScope:'lighter:testnet:124:key:2',nativeMarketId:1,productKind:'perp',kind:entryKind,size:'0.02',protection:{stop:{triggerPrice:'83000'},target:{triggerPrice:'85000'}}});
  await ticket.getByRole('button',{name:'Reconcile attempt',exact:true}).click();await expect.poll(()=>reconciliations).toBe(1);await expect(review).toBeEnabled();expect(commands).toBe(1);expect(await page.evaluate(value=>Object.values(localStorage).some(v=>String(v).includes(value)),token)).toBe(false);
  if(unprotected){expect(submitted.entryAuthorization.entry).toBe('83400');return;}if(entryKind!=='ioc'){expect(submitted.plan.entry).toBe('83400');return;}
  workingOrder={accountId:account.id,symbol:'BTC',orderId:'456',clientOrderId:'0',nativeMarketId:1,productKind:'perp',side:'buy',size:'0.01',price:'83000',reduceOnly:false,status:'open'};
  await page.evaluate(()=>(window as any).__terminal.trading.refresh());await page.locator('.dv-tab').filter({hasText:'Open orders · Lighter BTC'}).click();await expect(orders).toContainText('#456');
  quotesPaused=true;await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.preview.quoteFresh),{timeout:15000}).toBe(false);
  const cancel=orders.getByRole('button',{name:'Cancel order',exact:true});await expect(cancel).toBeEnabled();await cancel.click();const cancelDialog=page.getByRole('dialog',{name:'Cancel Lighter TESTNET order'});await expect(cancelDialog).toContainText('order 456');await cancelDialog.getByLabel('Type TESTNET to confirm',{exact:true}).fill('TESTNET');await cancelDialog.getByRole('button',{name:'Confirm action'}).click();
  await expect(orders).toContainText('Cancellation outcome unknown');expect(cancels).toBe(1);expect(cancelBody).toMatchObject({operation:'cancel',orderId:'456',nativeMarketId:1,productKind:'perp',scope:'lighter:testnet:124',credentialScope:'lighter:testnet:124:key:2'});
  await orders.getByRole('button',{name:'Check cancellation',exact:true}).click();await expect(orders).toContainText('No working orders in the authenticated snapshot');expect(cancelChecks).toBe(1);expect(cancels).toBe(1);expect(commands).toBe(1);
  }
  quotesPaused=false;position={symbol:'BTC',nativeMarketId:1,productKind:'perp',size:'0.04',entryPrice:'83000',notional:'3340',unrealizedPnl:'20'};
  workingOrder={accountId:account.id,symbol:'BTC',orderId:'789',clientOrderId:'111',nativeVersion:8,initialSize:'0.04',filledSize:'0',nativeMarketId:1,productKind:'perp',side:'sell',size:'0.04',price:'81900',triggerPrice:'82000',reduceOnly:true,status:'pending',nativeType:'stop-loss-limit',triggerStatus:'mark-price',nativeExpirySeconds:-1};
  await page.evaluate(()=>(window as any).__terminal.trading.refresh());await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.trading.draft.preview.quoteFresh)).toBe(true);
  await page.locator('.dv-tab').filter({hasText:'Positions · Lighter BTC'}).click();const positions=page.locator('.hyperliquid-trading[data-view="positions"]');
  await expect(positions.locator('.hl-position-protection summary')).toHaveText('Stop covers 100%');
  if(exerciseEdit){
  await page.locator('.dv-tab').filter({hasText:'Open orders · Lighter BTC'}).click();
  await orders.getByText('Edit order',{exact:true}).click();const editPrice=orders.getByLabel('Limit price for order 789',{exact:true});
  await editPrice.fill('82000');await orders.getByLabel('Trigger price for order 789',{exact:true}).fill('82100');
  await page.evaluate(()=>(window as any).__terminal.trading.refresh());await expect(editPrice).toHaveValue('82000');
  await orders.getByRole('button',{name:'Review edit',exact:true}).click();const editDialog=page.getByRole('dialog',{name:'Edit Lighter TESTNET order'});
  await expect(editDialog).toContainText('limit 81900 → 82000');await expect(editDialog).toContainText('trigger 82000 → 82100');
  await editDialog.getByLabel('Type TESTNET to confirm',{exact:true}).fill('TESTNET');await editDialog.getByRole('button',{name:'Confirm action'}).click();
  await expect(orders).toContainText('Modification outcome unknown');await expect(orders.getByRole('button',{name:'Review edit',exact:true})).toBeDisabled();
  expect(edits).toBe(1);expect(editBody).toMatchObject({operation:'modify',orderId:'789',kind:'stop-loss',size:'0.04',triggerPrice:'82100',reviewedPositionSize:'0.04',reviewedOrder:{nativeVersion:8,price:'81900'},plan:{entry:'82000'}});
  await expect(orders).toContainText('limit 81900');await page.screenshot({path:'artifacts/lighter-trading/order-edit.png'});
  await page.setViewportSize({width:720,height:860});await expect(orders.getByRole('button',{name:'Check edit',exact:true})).toBeVisible();await page.screenshot({path:'artifacts/lighter-trading/order-edit-narrow.png'});
  await orders.getByRole('button',{name:'Check edit',exact:true}).click();await expect(orders).toContainText('limit 82000');expect(edits).toBe(1);expect(editChecks).toBe(1);
  await expect(orders.getByRole('button',{name:'Review edit',exact:true})).toBeEnabled();await page.setViewportSize({width:1366,height:768});
  await page.locator('.dv-tab').filter({hasText:'Positions · Lighter BTC'}).click();
  return;
  }
  const custom=positions.getByLabel('BTC custom close size');await custom.fill('0.01234');await page.waitForTimeout(1100);await expect(custom).toHaveValue('0.01234');await positions.getByLabel('Close slippage · bps',{exact:true}).fill('25');expect(await page.evaluate(()=>(window as any).__terminal.trading.draft.state.slippageBps)).toBe('25');
  await positions.getByRole('button',{name:'Close 75%',exact:true}).click();const closeDialog=page.getByRole('dialog',{name:'Close Lighter TESTNET position'});await expect(closeDialog).toContainText('reduce-only SELL 0.03 BTC');await expect(closeDialog).toContainText('IQ does not change protective orders');
  await closeDialog.getByLabel('Type TESTNET to confirm',{exact:true}).fill('TESTNET');await closeDialog.getByRole('button',{name:'Confirm action'}).click();
  await expect(positions).toContainText('Close outcome unknown');await expect(positions.getByRole('button',{name:'Close 75%',exact:true})).toBeDisabled();expect(closes).toBe(1);expect(closeBody).toMatchObject({reduceOnly:true,kind:'ioc',nativeMarketId:1,size:'0.03',reviewedPositionSize:'0.04',plan:{side:'sell',slippageBps:'25'}});
  await positions.getByRole('button',{name:'Check close',exact:true}).click();await expect(positions.locator('tr[data-native-market="1"] td').nth(1)).toHaveText('0.01');await expect(positions.getByRole('button',{name:'Close 75%',exact:true})).toBeEnabled();expect(closeChecks).toBe(1);expect(closes).toBe(1);expect(cancels).toBe(1);
  workingOrder={...workingOrder,size:'0.005'};await page.evaluate(()=>(window as any).__terminal.trading.refresh());await expect(positions.locator('.hl-position-protection summary')).toHaveText('Stop covers 50%');await expect(ticket.locator('.hl-position-protection summary')).toHaveText('Stop covers 50%');
  await positions.locator('.hl-position-protection summary').click();await expect(positions.locator('.hl-position-protection')).toContainText('Largest armed stop #789');
  await page.screenshot({path:'artifacts/lighter-trading/position-close.png'});await page.setViewportSize({width:720,height:860});await expect(positions.getByRole('button',{name:'Close 75%',exact:true})).toBeVisible();await page.screenshot({path:'artifacts/lighter-trading/position-close-narrow.png'});
  workingOrder={...workingOrder,triggerStatus:'parent-order'};await page.evaluate(()=>(window as any).__terminal.trading.refresh());await expect(positions.locator('.hl-position-protection summary')).toHaveText('Stop not confirmed active');
  workingOrder=null;await page.evaluate(()=>(window as any).__terminal.trading.refresh());await expect(positions.locator('.hl-position-protection summary')).toHaveText('No confirmed stop');
  await page.evaluate(()=>(window as any).__terminal.trading.disconnectLocalRead());await expect(positions.locator('.hl-position-protection summary')).toHaveText('Protection unverified');


 }finally{for(const socket of server.clients)socket.terminate();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
