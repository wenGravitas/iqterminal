/** Explicit bounded public-data check. No account routes, credentials or mutations.
 * Correlate prior resting public orders with later executions. Retain no owners
 * or raw order IDs; this is supporting observation, not exhaustive venue proof. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {listingId} from '../../src/market-identity.ts';
import {parseLighterTrades} from '../../src/feed/lighter-trades.ts';
import {FootprintAccumulator} from '../../src/feed/footprint.ts';
const lifetime=new AbortController();
const read=async path=>{const r=await fetch(`https://mainnet.zklighter.elliot.ai/api/v1/${path}`,{signal:AbortSignal.any([lifetime.signal,AbortSignal.timeout(8000)])});assert.ok(r.ok,`HTTP ${r.status}`);const data=await r.json();assert.equal(data.code,200);return data;};
const metadata=await read('orderBooks'),market=metadata.order_books.find(m=>m.market_id===0);assert.equal(market?.symbol,'ETH');assert.equal(market.market_type,'perp');assert.equal(market.status,'active');
const instrument={venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other',tickSize:10**-market.supported_price_decimals};instrument.id=listingId(instrument);
const accumulator=new FootprintAccumulator('1m',instrument.tickSize,Math.round(1/instrument.tickSize),{},instrument);
const orders=new Map(),seen=new Map(),counts={makerAskTrue:0,makerBidFalse:0,contradictions:0,ambiguous:0},samples=[];
const decimalKey=text=>{assert.match(text,/^\d+(?:\.\d+)?$/);const [whole,fraction='']=text.split('.');return `${BigInt(whole)}.${fraction.replace(/0+$/,'')}`;};
let pending,bookReads=0,snapshot=false,liveRecords=0,pollError,timer,deadline,socket,qualificationError;
function poll(){if(pending)return pending;pending=(async()=>{try{
 const data=await read('orderBookOrders?market_id=0&limit=50');const at=Date.now();bookReads++;
 for(const [side,rows] of [['ask',data.asks],['bid',data.bids]]){assert.ok(Array.isArray(rows)&&rows.length<=50);for(const row of rows){assert.equal(typeof row.order_id,'string');assert.match(row.order_id,/^[1-9]\d{0,127}$/);assert.equal(typeof row.price,'string');const key=row.order_id;orders.set(key,{side,at,price:decimalKey(row.price)});}}
 while(orders.size>4096)orders.delete(orders.keys().next().value);
 }catch(error){if(!lifetime.signal.aborted)pollError=error.message;}finally{pending=undefined;}})();return pending;}
try{
 await poll();assert.ok(bookReads,'No resting book received');timer=setInterval(poll,2000);
 socket=new WebSocket('wss://mainnet.zklighter.elliot.ai/stream');
 await new Promise((resolve,reject)=>{
  deadline=setTimeout(()=>reject(Error('Resting-order side evidence deadline exceeded')),35000);
  socket.onopen=()=>socket.send(JSON.stringify({type:'subscribe',channel:'trade/0'}));socket.onerror=()=>reject(Error('Public trade transport failed'));
  socket.onmessage=event=>{try{
   assert.ok(typeof event.data==='string'&&event.data.length<=2_000_000);const message=JSON.parse(event.data);if(message.type==='ping'){socket.send(JSON.stringify({type:'pong'}));return;}
   const batch=parseLighterTrades(message,instrument);if(!batch)return;if(batch.kind==='snapshot'){assert.equal(snapshot,false);snapshot=true;return;}assert.ok(snapshot,'Update before snapshot');
   for(let i=0;i<batch.trades.length;i++){
    const execution=batch.trades[i],raw=message.trades[i],id=execution.executionId;const signature=JSON.stringify([execution.timeMs,execution.priceText,execution.quantityText,execution.side]);if(seen.has(id)){assert.equal(seen.get(id),signature,'Conflicting execution identity');continue;}seen.set(id,signature);if(seen.size>8192)seen.delete(seen.keys().next().value);liveRecords++;assert.equal(accumulator.ingest(execution),'applied');
    const prior=(orderId)=>{const row=orders.get(String(orderId));return row&&row.at<raw.timestamp&&raw.timestamp-row.at<10000&&row.price===decimalKey(raw.price)?row:undefined;};
    const ask=prior(raw.ask_id_str??raw.ask_id),bid=prior(raw.bid_id_str??raw.bid_id);if(ask&&bid){counts.ambiguous++;continue;}
    const maker=ask?.side==='ask'?ask:bid?.side==='bid'?bid:null;if(!maker)continue;
    const expected=maker.side==='ask';assert.equal(execution.side,expected?'buy':'sell');if(raw.is_maker_ask!==expected)counts.contradictions++;else if(expected)counts.makerAskTrue++;else counts.makerBidFalse++;
    if(samples.length<8)samples.push({tradeId:id,restingSide:maker.side,isMakerAsk:raw.is_maker_ask,normalizedSide:execution.side,price:raw.price,observedAt:maker.at,tradeAt:raw.timestamp,orderIdSha256:createHash('sha256').update(String(expected?(raw.ask_id_str??raw.ask_id):(raw.bid_id_str??raw.bid_id))).digest('hex')});
   }
   if(counts.makerAskTrue>=2&&counts.makerBidFalse>=2)resolve();
  }catch(error){reject(error);}};
 });
 assert.equal(counts.contradictions,0,'Maker-side contradiction; do not infer classified delta');
}catch(error){qualificationError=error.message;}finally{
 clearInterval(timer);clearTimeout(deadline);lifetime.abort();await pending;
 if(socket&&socket.readyState!==WebSocket.CLOSED)await new Promise((resolve,reject)=>{const stop=setTimeout(()=>reject(Error('Public socket did not close')),5000);socket.onmessage=socket.onerror=null;socket.onclose=()=>{clearTimeout(stop);resolve();};socket.close();});
}
const result={observedAt:new Date().toISOString(),node:process.version,publicOnly:true,instrument,bookReads,counts,samples,liveRecords,footprint:accumulator.snapshot(),completeHistory:false,scope:'ordinary session trades only; excludes liquidation payloads',pollError,qualificationError};
if(process.env.IQ_SIDE_EVIDENCE)await writeFile(process.env.IQ_SIDE_EVIDENCE,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({instrument:instrument.id,bookReads,counts,liveRecords,source:result.footprint[0]?.source,closed:true,qualificationError}));

if(qualificationError)throw Error(qualificationError);
