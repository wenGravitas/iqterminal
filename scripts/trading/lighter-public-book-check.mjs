/** Explicit public venue probe. No account credentials or mutation routes. */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {LighterQuoteBook} from '../../src/trading/foundation/lighter-quote-book.ts';
async function observe(){
const ids=[0,1],books=new Map(ids.map(id=>[id,new LighterQuoteBook(id)])),observations=new Map();
const started=Date.now(),socket=new WebSocket('wss://mainnet.zklighter.elliot.ai/stream');
let timer;
try{
 await new Promise((resolve,reject)=>{
  timer=setTimeout(()=>reject(Error('Public book verification deadline exceeded')),45000);
  socket.onopen=()=>ids.forEach(id=>socket.send(JSON.stringify({type:'subscribe',channel:`order_book/${id}`})));
  socket.onerror=()=>reject(Error('Public Lighter WebSocket transport failed'));
  socket.onclose=()=>reject(Error('Public Lighter WebSocket closed before acceptance'));
  socket.onmessage=event=>{try{
   if(typeof event.data!=='string'||event.data.length>2_000_000)throw Error('Message bound exceeded');
   const message=JSON.parse(event.data);if(message.type==='ping'){socket.send(JSON.stringify({type:'pong'}));return;}
   const id=Number(/^order_book:(\d+)$/.exec(message.channel??'')?.[1]);if(!books.has(id))return;
   const quote=books.get(id).apply(message);if(!quote)return;
   const row=observations.get(id)??{nativeMarketId:id,first:quote,firstAt:Date.now(),updates:0};
   row.last=quote;row.lastAt=Date.now();if(message.type==='update/order_book')row.updates++;observations.set(id,row);
   if(ids.every(id=>(observations.get(id)?.updates??0)>=3))resolve();
  }catch(error){reject(error);}};
 });
 const result={observedAt:new Date().toISOString(),environment:'mainnet',publicOnly:true,node:process.version,durationMs:Date.now()-started,markets:[...observations.values()]};
 for(const row of result.markets){assert.ok(row.last.nonce>row.first.nonce);assert.ok(row.updates>=3);}
 return result;
}finally{clearTimeout(timer);socket.onmessage=socket.onclose=socket.onerror=null;
 if(socket.readyState!==WebSocket.CLOSED)await new Promise((resolve,reject)=>{
  const deadline=setTimeout(()=>reject(Error('Public socket close deadline exceeded')),5000);
  socket.onclose=()=>{clearTimeout(deadline);resolve();};socket.close();
 });
}
}
const rounds=[await observe(),await observe()];
for(const market of rounds[1].markets){const prior=rounds[0].markets.find(row=>row.nativeMarketId===market.nativeMarketId);assert.ok(market.first.nonce>=prior.last.nonce,'Reconnect snapshot must not regress relative to the closed connection');}
const result={controlledReconnect:true,rounds};
if(process.env.IQ_BOOK_EVIDENCE)await writeFile(process.env.IQ_BOOK_EVIDENCE,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
