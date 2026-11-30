import {createRequire} from 'node:module';
import {test,expect} from '@playwright/test';
import {addWidget} from './footer-actions';

// Explicit isolated fixture transport: run against Vite so only this test's
// served worker module endpoint is rewritten. Never a production fallback.
test('native Lighter ticker uses ETH/USD units, excludes snapshot prints and restores its market',async({page,context})=>{
 test.setTimeout(60000);
 const {WebSocketServer}=createRequire(import.meta.resolve('viem'))('ws');const server=new WebSocketServer({host:'127.0.0.1',port:0});await new Promise<void>(resolve=>server.once('listening',resolve));const port=server.address().port;let next=1,connections=0;
 server.on('connection',(socket:any)=>{connections++;let timer:ReturnType<typeof setInterval>|undefined;socket.on('message',(raw:any)=>{const message=JSON.parse(String(raw));if(message.type==='subscribe'&&message.channel==='trade/0'){
  const send=(snapshot:boolean)=>socket.send(JSON.stringify({type:snapshot?'subscribed/trade':'update/trade',channel:'trade:0',nonce:next,trades:[{trade_id:next++,market_id:0,type:'trade',price:'100.01',size:'2.5',is_maker_ask:true,timestamp:Date.now()}],liquidation_trades:[]}));send(true);timer=setInterval(()=>send(false),500);
 }else if(message.type==='unsubscribe')clearInterval(timer);});socket.on('close',()=>clearInterval(timer));});
 try{
 await context.route('**/src/trading/foundation/lighter-quote-stream.ts*',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace('wss://mainnet.zklighter.elliot.ai/stream',`ws://127.0.0.1:${port}`)});});
 await context.route('**/market-data/v1/public-markets/**',async route=>{if(route.request().url().includes('/lighter/api/v1/orderBooks'))await route.fulfill({json:{code:200,order_books:[{market_id:0,symbol:'ETH',market_type:'perp',status:'active',supported_size_decimals:4,supported_price_decimals:2}]}});else await route.fulfill({status:503,body:'Isolated fixture: source not selected'});});
 await page.goto('/');await addWidget(page,'Trade Ticker');const ticker=page.locator('.trade-ticker');await ticker.getByRole('button',{name:'Select Lighter ticker market',exact:true}).click();const picker=page.getByRole('dialog',{name:'Ticker market',exact:true});await picker.getByRole('combobox',{name:'Search chart markets'}).fill('ETH');await picker.locator('[data-market-id="lighter:perpetual:0:USDC"] .chart-market-pick').click();
 const rows=ticker.locator('.ticker-row');await expect(rows.first()).toContainText('2.5 ETH');await expect(rows.first()).toContainText('250.025 USD');await expect(ticker.locator('th[data-column=price]')).toHaveText('Price USD');await expect(rows.locator('img').first()).toHaveAttribute('src','/venues/lighter.png');await expect(ticker.locator('[data-execution-id="lighter:perpetual:0:USDC:trade:1"]')).toHaveCount(0);expect(connections).toBe(1);await ticker.screenshot({path:'artifacts/lighter-ticker-native-eth.png'});
 await page.setViewportSize({width:720,height:860});await expect(ticker.getByRole('button',{name:'Select BTC ticker sources'})).toBeVisible();await page.waitForTimeout(500);await page.reload();await page.waitForFunction(()=>Boolean((window as any).__terminal));await expect(page.locator('.trade-ticker .ticker-row').first()).toContainText('ETH');await expect(page.locator('.trade-ticker th[data-column=price]')).toHaveText('Price USD');
 }finally{for(const socket of server.clients)socket.terminate();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
