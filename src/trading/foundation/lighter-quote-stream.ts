import type {Environment} from './domain';
import {LighterQuoteBook, type LighterBbo} from './lighter-quote-book';
export interface LighterQuoteUpdate {environment:Environment;marketId:number;quote:(LighterBbo & {asOf:number})|null;error:string|null;terminal?:boolean}
type Listener=(update:LighterQuoteUpdate)=>void;
type Socket=Pick<WebSocket,'readyState'|'send'|'close'|'onopen'|'onmessage'|'onclose'|'onerror'>;
interface Entry {book:LighterQuoteBook;listeners:Set<Listener>;latest:LighterQuoteUpdate['quote'];pending:boolean;received:number}
const endpoints={mainnet:'wss://mainnet.zklighter.elliot.ai/stream',testnet:'wss://api.testnet.lighter.xyz/stream'};
/** One worker-owned connection per environment, with bounded shared native books. */
export class LighterQuoteStream {
  private entries=new Map<number,Entry>();private socket:Socket|null=null;
  private retry:ReturnType<typeof setTimeout>|undefined;private tick:ReturnType<typeof setInterval>|undefined;
  private failures=0;private opened=0;private epoch=0;private dead=false;
  constructor(readonly environment:Environment,private readonly create:(url:string)=>Socket=url=>new WebSocket(url),private readonly now=Date.now){}
  subscribe(marketId:number,listener:Listener){
    if(this.dead)throw Error('Lighter quote stream disposed');
    if(!Number.isSafeInteger(marketId)||marketId<0)throw Error('Invalid native market ID');
    let entry=this.entries.get(marketId);
    if(!entry){
      if(this.entries.size>=8)throw Error('Lighter quote market limit reached');
      entry={book:new LighterQuoteBook(marketId),listeners:new Set(),latest:null,pending:false,received:this.now()};this.entries.set(marketId,entry);
      if(this.socket?.readyState===1)this.send({type:'subscribe',channel:`order_book/${marketId}`});
    }
    if(entry.listeners.size>=32)throw Error('Lighter quote consumer limit reached');
    entry.listeners.add(listener);
    listener({environment:this.environment,marketId,quote:entry.latest,error:entry.latest?null:'Connecting to Lighter bid/ask'});
    if(!this.socket&&!this.retry)this.connect();
    let released=false;
    return()=>{
      if(released)return;released=true;entry!.listeners.delete(listener);
      if(!entry!.listeners.size){this.entries.delete(marketId);if(this.socket?.readyState===1)this.send({type:'unsubscribe',channel:`order_book/${marketId}`});}
      if(!this.entries.size)this.stop();
    };
  }
  /** Worker-only projection: no extra subscription and no retained book presented as live. */
  depth(marketId:number,rows=100){
    const entry=this.entries.get(marketId),now=this.now();
    if(!entry?.latest||now<entry.received||now-entry.received>5000)return null;
    const depth=entry.book.depth(rows);
    return depth?{...depth,venue:'lighter' as const,environment:this.environment,epoch:this.epoch,asOf:entry.received}:null;
  }
  private send(message:object){try{this.socket?.send(JSON.stringify(message));}catch{this.fail('Lighter quote connection interrupted');}}
  private connect(){
    if(this.dead||!this.entries.size)return;
    let socket:Socket;try{socket=this.create(endpoints[this.environment]);}catch{this.fail('Lighter quote connection unavailable');return;}
    this.socket=socket;this.epoch++;this.opened=this.now();
    this.tick=setInterval(()=>this.flush(),100);
    socket.onopen=()=>{if(this.socket!==socket)return;for(const id of this.entries.keys())this.send({type:'subscribe',channel:`order_book/${id}`});};
    socket.onmessage=event=>{
      if(this.socket!==socket)return;
      try{
        if(typeof event.data!=='string'||event.data.length>2_000_000)throw Error('Lighter quote message limit exceeded');
        const message=JSON.parse(event.data);
        if(message.type==='ping'){this.send({type:'pong'});return;}
        if(message.type==='connected'||message.type==='unsubscribed/order_book')return;
        if(message.type==='error')throw Error('Lighter quote subscription rejected');
        const match=typeof message.channel==='string'&&/^order_book:(\d+)$/.exec(message.channel);
        if(!match)return;
        const marketId=Number(match[1]),entry=this.entries.get(marketId);if(!entry)return;
        const quote=entry.book.apply(message);if(!quote)return;
        const asOf=this.now();entry.latest={...quote,asOf};entry.received=asOf;entry.pending=true;
        // A valid snapshot alone must not reset repeated gap/reconnect backoff.
        if(asOf-this.opened>=30_000)this.failures=0;
      }catch(error){this.fail(error instanceof Error?error.message:'Invalid Lighter quote update');}
    };
    socket.onerror=()=>{if(this.socket===socket)this.fail('Lighter quote transport failed');};
    socket.onclose=()=>{if(this.socket===socket)this.fail('Lighter quote connection closed');};
  }
  private flush(){
    const now=this.now();
    for(const [marketId,entry] of this.entries){
      if(now-(entry.latest?entry.received:this.opened)>10_000){this.fail('Lighter bid/ask is stale; reconnecting');return;}
      if(entry.pending){entry.pending=false;this.publish(entry,{environment:this.environment,marketId,quote:entry.latest,error:null});}
    }
  }
  private publish(entry:Entry,update:LighterQuoteUpdate){for(const listener of entry.listeners)listener(update);}
  private detach(){
    clearInterval(this.tick);this.tick=undefined;
    const socket=this.socket;this.socket=null;
    if(socket){socket.onopen=socket.onmessage=socket.onclose=socket.onerror=null;try{socket.close();}catch{/* already closed */}}
  }
  private fail(error:string){
    this.detach();
    for(const [marketId,entry] of this.entries){entry.book.clear();entry.latest=null;entry.pending=false;this.publish(entry,{environment:this.environment,marketId,quote:null,error});}
    if(this.dead||!this.entries.size||this.retry)return;
    const delay=Math.min(30_000,500*2**Math.min(this.failures++,6));
    this.retry=setTimeout(()=>{this.retry=undefined;this.connect();},delay);
  }
  private stop(){this.detach();clearTimeout(this.retry);this.retry=undefined;this.failures=0;}
  dispose(){this.dead=true;this.stop();this.entries.clear();}
}
