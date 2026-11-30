/** Explicit public-data qualification. No credentials, account routes or venue mutations. */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {listingId} from '../../src/market-identity.ts';
import {parseLighterTrades} from '../../src/feed/lighter-trades.ts';
const metadata=await fetch('https://mainnet.zklighter.elliot.ai/api/v1/orderBooks',{signal:AbortSignal.timeout(20000)});
assert.ok(metadata.ok);const data=await metadata.json();assert.equal(data.code,200);
const market=data.order_books.find(row=>row.market_id===0);assert.equal(market?.symbol,'ETH');assert.equal(market.market_type,'perp');assert.equal(market.status,'active');
const listing={venue:'lighter',product:'perpetual',native:String(market.market_id),base:market.symbol,quote:'USD',settlement:'USDC',name:market.symbol,status:market.status,sector:'Other'};listing.id=listingId(listing);
const socket=new WebSocket('wss://mainnet.zklighter.elliot.ai/stream'),recent=new Map();let timer,snapshot,updates=0,accepted=0,firstLive,lastLive;
try{
 await new Promise((resolve,reject)=>{
  timer=setTimeout(()=>reject(Error('Lighter public executions deadline exceeded')),45000);
  socket.onopen=()=>socket.send(JSON.stringify({type:'subscribe',channel:'trade/0'}));
  socket.onerror=()=>reject(Error('Lighter public executions transport failed'));
  socket.onclose=()=>reject(Error('Lighter public executions closed before acceptance'));
  socket.onmessage=event=>{try{
   if(typeof event.data!=='string'||event.data.length>2_000_000)throw Error('Public trade message bound exceeded');
   const message=JSON.parse(event.data);if(message.type==='ping'){socket.send(JSON.stringify({type:'pong'}));return;}
   const batch=parseLighterTrades(message,listing);if(!batch)return;
   if(batch.kind==='snapshot'){assert.equal(snapshot,undefined);snapshot={nonce:batch.nonce,observations:batch.trades.length};}else{assert.ok(snapshot,'Update before subscription snapshot');updates++;}
   for(const trade of batch.trades){const signature=JSON.stringify([trade.timeMs,trade.priceText,trade.quantityText,trade.side]);const prior=recent.get(trade.executionId);assert.ok(prior===undefined||prior===signature,'Conflicting native execution ID');if(prior!==undefined)continue;recent.set(trade.executionId,signature);if(recent.size>8192)recent.delete(recent.keys().next().value);
    if(batch.kind==='update'){accepted++;firstLive??=trade;lastLive=trade;}
   }
   if(updates>=2&&accepted>=2)resolve();
  }catch(error){reject(error);}};
 });
}finally{
 clearTimeout(timer);socket.onmessage=socket.onerror=socket.onclose=null;
 if(socket.readyState!==WebSocket.CLOSED)await new Promise((resolve,reject)=>{const deadline=setTimeout(()=>reject(Error('Public trade socket close deadline exceeded')),5000);socket.onclose=()=>{clearTimeout(deadline);resolve();};socket.close();});
}
const result={observedAt:new Date().toISOString(),node:process.version,environment:'mainnet',publicOnly:true,instrument:listing,snapshot,updates,acceptedLiveExecutions:accepted,firstLive,lastLive,completeHistory:false};
if(process.env.IQ_TRADE_EVIDENCE)await writeFile(process.env.IQ_TRADE_EVIDENCE,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({instrument:listing.id,snapshotObservations:snapshot.observations,updates,acceptedLiveExecutions:accepted,closed:true}));
