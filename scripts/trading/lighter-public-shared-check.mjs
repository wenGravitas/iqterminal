/** Explicit real-public check of the production shared owner. No account access. */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {LighterExecutionFeed} from '../../src/feed/lighter-execution-service.ts';
import {listingId} from '../../src/market-identity.ts';
import {LighterQuoteStream} from '../../src/trading/foundation/lighter-quote-stream.ts';
const response=await fetch('https://mainnet.zklighter.elliot.ai/api/v1/orderBooks',{signal:AbortSignal.timeout(20000)});assert.ok(response.ok);const metadata=await response.json();assert.equal(metadata.code,200);const market=metadata.order_books.find(row=>row.market_id===0);assert.equal(market?.symbol,'ETH');assert.equal(market.market_type,'perp');assert.equal(market.status,'active');
const listing={venue:'lighter',product:'perpetual',native:'0',base:market.symbol,quote:'USD',settlement:'USDC',name:market.symbol,status:'active',sector:'Other'};listing.id=listingId(listing);
let sockets=0,socket,closed=false,closePromise=Promise.resolve(),check=()=>{},failure,snapshot=0,liveBatches=0,executions=0,bookUpdates=0,firstBook,lastBook,firstTrade,lastTrade;const subscriptions=[];
const stream=new LighterQuoteStream('mainnet',url=>{
 assert.equal(url,'wss://mainnet.zklighter.elliot.ai/stream');sockets++;socket=new WebSocket(url);closePromise=new Promise(resolve=>socket.addEventListener('close',()=>{closed=true;resolve();},{once:true}));const send=socket.send.bind(socket);socket.send=message=>{const value=JSON.parse(message);if(value.type==='subscribe')subscriptions.push(value.channel);send(message);};return socket;
});
const waitFor=predicate=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Shared public verification deadline exceeded')),45000);check=()=>{if(failure){clearTimeout(timer);reject(Error(failure));}else if(predicate()){clearTimeout(timer);resolve();}};check();});
let afterBookRelease,afterAdapterDispose,adapterExecutions=0;const adapter=new LighterExecutionFeed(listing,saved=>saved.id===listing.id?listing:null,stream);
adapter.subscribeExecutions('probe',(trades,status)=>{if(status.state==='failed')failure=status.message;for(const trade of trades){assert.equal(trade.instrumentId,listing.id);assert.equal(trade.base,'ETH');assert.equal(trade.quote,'USD');adapterExecutions++;}check();});
try{
 const releaseBook=stream.subscribe(0,update=>{if(update.quote){bookUpdates++;firstBook??=update.quote;lastBook=update.quote;}else if(update.error&&!update.error.startsWith('Connecting'))failure=update.error;check();});
 const releaseTrades=stream.subscribeTrades(listing,update=>{if(update.error&&!update.error.startsWith('Connecting'))failure=update.error;if(update.batch?.kind==='snapshot')snapshot++;if(update.batch?.kind==='update'&&update.batch.trades.length){liveBatches++;executions+=update.batch.trades.length;firstTrade??=update.batch.trades[0];lastTrade=update.batch.trades.at(-1);}check();});
 await waitFor(()=>bookUpdates>=3&&snapshot===1&&liveBatches>=2);assert.equal(sockets,1);assert.deepEqual(subscriptions,['order_book/0','trade/0']);assert.equal(stream.depth(0)?.nativeMarketId,0);assert.ok(lastBook.nonce>firstBook.nonce);
 const before=liveBatches;releaseBook();assert.equal(socket.readyState,WebSocket.OPEN);await waitFor(()=>liveBatches>before);afterBookRelease=liveBatches-before;assert.equal(adapterExecutions,executions,'Adapter must emit new executions only, excluding snapshot observations');adapter.dispose();assert.equal(socket.readyState,WebSocket.OPEN);const after=liveBatches;await waitFor(()=>liveBatches>after);afterAdapterDispose=liveBatches-after;releaseTrades();
}finally{
 adapter.dispose();stream.dispose();let timer;try{await Promise.race([closePromise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Shared socket did not close')),5000);})]);}finally{clearTimeout(timer);}
}
assert.ok(closed);const result={observedAt:new Date().toISOString(),node:process.version,environment:'mainnet',publicOnly:true,instrument:listing.id,sockets,subscriptions,snapshotBatches:snapshot,liveTradeBatches:liveBatches,liveExecutions:executions,bookUpdates,firstBook,lastBook,firstTrade,lastTrade,tradeBatchesAfterBookRelease:afterBookRelease,adapterExecutions,tradeBatchesAfterAdapterDispose:afterAdapterDispose,closed,completeHistory:false};
if(process.env.IQ_SHARED_EVIDENCE)await writeFile(process.env.IQ_SHARED_EVIDENCE,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({sockets,subscriptions,bookUpdates,liveTradeBatches:liveBatches,liveExecutions:executions,tradeBatchesAfterBookRelease:afterBookRelease,adapterExecutions,tradeBatchesAfterAdapterDispose:afterAdapterDispose,closed}));
