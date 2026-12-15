import {EXECUTION_AGGREGATION_LIMITS} from '../aggregation/wire';

interface Pin {incarnation:string;revision:number;sourceCursor:string;sourceCut:string}
type Accept=(payload:unknown,to:number,delta:boolean,cursor:number,coverage:unknown)=>void;
interface Subscription {disconnect:(code:number)=>void;start:()=>void;receive:(frame:any)=>void;stop:(failed:boolean)=>void}
interface Connection {socket:WebSocket;subscriptions:Map<number,Subscription>}
const limit=EXECUTION_AGGREGATION_LIMITS.responseBytes+16384;

// Each market has one transport. An ACK is emitted only after the synchronous
// financial decoder and consumer have both returned successfully.
export class ProductStreams {
 private connections=new Map<string,Connection>();
 private generation=0;
 constructor(private connect=(market:string)=>new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/market-data/v2/history/aggregation/stream?market='+market)){}
 private connection(market:string){
  const current=this.connections.get(market);
  if(current)return current;
  const socket=this.connect(market),subscriptions=new Map<number,Subscription>();
  const connection={socket,subscriptions};
  this.connections.set(market,connection);
  socket.onopen=()=>{for(const sub of subscriptions.values())sub.start();};
  socket.onmessage=event=>{
   try{
    if(typeof event.data!=='string'||event.data.length>limit||new TextEncoder().encode(event.data).length>limit)throw Error();
    const message=JSON.parse(event.data);
    subscriptions.get(message.generation)?.receive(message);
   }catch{socket.close(4000,'invalid frame');}
  };
  socket.onclose=event=>{
   if(this.connections.get(market)===connection)this.connections.delete(market);
   for(const sub of subscriptions.values())sub.disconnect(event?.code);
  };
  return connection;
 }
 subscribe(market:string,grant:string,accept:Accept,failed:()=>void){
  if(!/^[a-f0-9]{64}\.[a-f0-9-]{36}$/.test(grant))throw Error('Invalid live grant');
  const [product,ticket]=grant.split('.'),generation=++this.generation;
  let {socket,subscriptions}=this.connection(market);
  let pin:Pin|undefined,last='',timer:ReturnType<typeof setTimeout>;
  const send=(type:string,data:object={})=>socket.send(JSON.stringify({type,generation,product,...data}));
  const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>stop(true),15000);};
  const stop=(notify:boolean)=>{
   if(!subscriptions.delete(generation))return;
   clearTimeout(timer);clearTimeout(retry);
   if(socket.readyState===1)send('unsubscribe');
   if(!subscriptions.size){
    if(this.connections.get(market)?.socket===socket)this.connections.delete(market);
    if(socket.readyState<2)socket.close();
   }
   if(notify)failed();
  };
  const receive=(m:any)=>{
   try{
    const {incarnation,revision,sourceCursor,sourceCut}=m;
    const delta=m.type==='delta';
    if(m.product!==product||!['snapshot','delta'].includes(m.type)||typeof incarnation!=='string'||!/^[a-f0-9-]{36}$/.test(incarnation)||
       !Number.isSafeInteger(revision)||typeof sourceCursor!=='string'||!/^(0|[1-9]\d*)$/.test(sourceCursor)||
       sourceCut!==sourceCursor||!Number.isSafeInteger(Number(sourceCursor))||!Number.isSafeInteger(m.to))throw Error();
    const text=JSON.stringify(m);
    if(pin&&text===last){send('ack',pin);arm();return;}
    if(revision!==(pin?.revision??0)+1||pin&&(incarnation!==pin.incarnation||Number(sourceCursor)<Number(pin.sourceCursor)))throw Error();
    if(delta&&(!pin||m.fromRevision!==pin.revision||m.toRevision!==revision||m.sourceAfter!==pin.sourceCursor||
      m.sourceThrough!==sourceCursor||!Array.isArray(m.removedIds)||m.removedIds.length))throw Error();
    const rows=delta?m.upserts:m.rows;
    if(!Array.isArray(rows)||rows.length>EXECUTION_AGGREGATION_LIMITS.candles||new Set(rows.map(r=>r.id)).size!==rows.length||
      m.payload.frame.mode!==(delta?'patch':'snapshot')||m.payload.frame.progress.cursor!==Number(sourceCursor))throw Error();
    accept({...m.payload,frame:{...m.payload.frame,candles:rows}},m.to,delta,Number(sourceCursor),m.coverage);
    pin={incarnation,revision,sourceCursor,sourceCut};last=text;resuming=false;send('ack',pin);arm();
   }catch{stop(true);}
  };
  let retry:ReturnType<typeof setTimeout>|undefined,resuming=false;
  const start=()=>send('subscribe',resuming?{resume:pin}:{ticket});
  let fastResumeAfter=0;
  const disconnect=(code:number)=>{
   if(!pin||resuming){stop(true);return;}
   resuming=true;
   // Give one abrupt transport loss a short path back to the accepted pin.
   // Preserve the longer delay for server-directed closes and repeated loss.
   const now=performance.now(),fast=code===1006&&now>=fastResumeAfter;
   fastResumeAfter=now+5000;
   retry=setTimeout(()=>{
    if(!subscriptions.has(generation))return;
    try{
     const next=this.connection(market);
     subscriptions.delete(generation);
     socket=next.socket;subscriptions=next.subscriptions;
     subscriptions.set(generation,sub);arm();
     if(socket.readyState===1)start();
    }catch{stop(true);}
   },fast?20:250);
  };
  const sub={start,receive,stop,disconnect};
  subscriptions.set(generation,sub);arm();
  if(socket.readyState===1)start();
  return ()=>stop(false);
 }
}
