import {validListing,type Listing} from '../../market-identity.ts';
import {parseLighterTrades,type LighterTrades} from '../../feed/lighter-trades.ts';
import {parseLighterMarketStats,type LighterOpenInterestObservation} from '../../feed/lighter-market-stats.ts';
import {nativeTickerEligible} from '../../ticker/model';
import type {Environment} from './domain';
import {LighterQuoteBook, type LighterBbo} from './lighter-quote-book.ts';
export interface LighterQuoteUpdate {environment:Environment;marketId:number;quote:(LighterBbo & {asOf:number})|null;error:string|null;terminal?:boolean}
export interface LighterTradeUpdate {environment:Environment;marketId:number;epoch:number;batch:LighterTrades|null;connected:boolean;liveSince:number;error:string|null;stale?:boolean}
export interface LighterStatsUpdate {environment:Environment;marketId:number;epoch:number;observation:LighterOpenInterestObservation|null;connected:boolean;error:string|null;terminal?:boolean;stale?:boolean}
type StatsListener=(update:LighterStatsUpdate)=>void;
interface StatsEntry{listing:Listing;listeners:Map<StatsListener,number>;sequence:number;pending:{sequence:number;observation:LighterOpenInterestObservation}[];latest:LighterOpenInterestObservation|null;ready:boolean;opened:number;received:number;failure?:string}
type TradeListener=(update:LighterTradeUpdate)=>void;
interface TradeEntry {listing:Listing;listeners:Map<TradeListener,number>;recent:Map<string,string>;pending:(LighterTrades & {sequence:number})[];sequence:number;pendingCount:number;ready:boolean;liveSince:number;opened:number}
type Listener=(update:LighterQuoteUpdate)=>void;
type Socket=Pick<WebSocket,'readyState'|'send'|'close'|'onopen'|'onmessage'|'onclose'|'onerror'>;
interface Entry {book:LighterQuoteBook;listeners:Set<Listener>;latest:LighterQuoteUpdate['quote'];pending:boolean;received:number}
const endpoints={mainnet:'wss://mainnet.zklighter.elliot.ai/stream',testnet:'wss://api.testnet.lighter.xyz/stream'};
const CLOSE_DRAIN_MS=10_000;
/** One worker-owned connection per environment, with bounded shared native books. */
export class LighterQuoteStream {
  private entries=new Map<number,Entry>();private trades=new Map<number,TradeEntry>();private stats=new Map<number,StatsEntry>();private lastTraffic=0;private socket:Socket|null=null;
  private retry:ReturnType<typeof setTimeout>|undefined;private tick:ReturnType<typeof setInterval>|undefined;
  private failures=0;private opened=0;private epoch=0;private dead=false;
  private draining:Socket|null=null;private drainUntil=0;private drainTimer:ReturnType<typeof setTimeout>|undefined;private transitioning=false;
  constructor(readonly environment:Environment,private readonly create:(url:string)=>Socket=url=>new WebSocket(url),private readonly now=Date.now){}
  subscribe(marketId:number,listener:Listener){
    if(this.dead)throw Error('Lighter quote stream disposed');
    if(!Number.isSafeInteger(marketId)||marketId<0)throw Error('Invalid native market ID');
    let entry=this.entries.get(marketId);
    if(this.consumerCount(marketId)>=32)throw Error('Lighter quote consumer limit reached');
    if(!entry){
      if(!this.trades.has(marketId)&&!this.stats.has(marketId)&&this.marketCount()>=8)throw Error('Lighter quote market limit reached');
      entry={book:new LighterQuoteBook(marketId),listeners:new Set(),latest:null,pending:false,received:this.now()};this.entries.set(marketId,entry);
      if(this.socket?.readyState===1)this.send({type:'subscribe',channel:`order_book/${marketId}`});
    }
    const delivery:Listener=update=>listener(update);entry.listeners.add(delivery);
    listener({environment:this.environment,marketId,quote:entry.latest,error:entry.latest?null:'Connecting to Lighter bid/ask'});
    if(!this.socket&&!this.retry)this.connect();
    let released=false;
    return()=>{
      if(released)return;released=true;entry!.listeners.delete(delivery);
      if(!entry!.listeners.size){this.entries.delete(marketId);if(this.socket?.readyState===1)this.send({type:'unsubscribe',channel:`order_book/${marketId}`});}
      if(!this.hasInterest())this.stop();
    };
  }
  /** Metadata must already be authorized by the caller's current catalogue owner. */
  subscribeTrades(listing:Listing,listener:TradeListener){
    if(this.dead)throw Error('Lighter quote stream disposed');
    if(!validListing(listing)||listing.venue!=='lighter'||listing.status!=='active'||listing.quantityUnit==='contracts'||!/^(0|[1-9]\d*)$/.test(listing.native)||!Number.isSafeInteger(Number(listing.native)))throw Error('Invalid native Lighter trade instrument');
    const marketId=Number(listing.native);let entry=this.trades.get(marketId);
    if(entry){for(const field of ['id','product','base','quote','settlement','namespace','deployer'] as const)if(entry.listing[field]!==listing[field])throw Error('Conflicting native Lighter trade identity');}
    if(this.consumerCount(marketId)>=32)throw Error('Lighter quote consumer limit reached');
    if(!entry){
      if(!this.entries.has(marketId)&&!this.stats.has(marketId)&&this.marketCount()>=8)throw Error('Lighter quote market limit reached');
      entry={listing:{...listing},listeners:new Map(),recent:new Map(),sequence:0,pending:[],pendingCount:0,ready:false,liveSince:0,opened:this.now()};this.trades.set(marketId,entry);
      if(this.socket?.readyState===1)this.send({type:'subscribe',channel:`trade/${marketId}`});
    }
    const delivery:TradeListener=update=>listener(update);entry.listeners.set(delivery,entry.sequence);listener({environment:this.environment,marketId,epoch:this.epoch,batch:null,connected:entry.ready,liveSince:entry.liveSince,error:entry.ready?null:'Connecting to Lighter executions'});
    if(!this.socket&&!this.retry)this.connect();let released=false;
    return()=>{if(released)return;released=true;entry!.listeners.delete(delivery);if(!entry!.listeners.size){this.trades.delete(marketId);if(this.socket?.readyState===1)this.send({type:'unsubscribe',channel:`trade/${marketId}`});}if(!this.hasInterest())this.stop();};
  }
  subscribeStats(listing:Listing,listener:StatsListener){
    if(this.dead)throw Error('Lighter quote stream disposed');
    if(!nativeTickerEligible(listing)||listing.product!=='perpetual')throw Error('Unsupported Lighter market-stats profile');
    const marketId=Number(listing.native);let entry=this.stats.get(marketId);
    if(entry)for(const field of ['id','product','base','quote','settlement','namespace','deployer'] as const)if(entry.listing[field]!==listing[field])throw Error('Conflicting native Lighter stats identity');
    if(this.consumerCount(marketId)>=32)throw Error('Lighter quote consumer limit reached');
    if(!entry){
      if(!this.entries.has(marketId)&&!this.trades.has(marketId)&&this.marketCount()>=8)throw Error('Lighter quote market limit reached');
      const now=this.now();entry={listing:{...listing},listeners:new Map(),sequence:0,pending:[],latest:null,ready:false,opened:now,received:now};this.stats.set(marketId,entry);
      if(this.socket?.readyState===1)this.send({type:'subscribe',channel:`market_stats/${marketId}`});
    }
    const delivery:StatsListener=update=>listener(update);entry.listeners.set(delivery,entry.sequence);
    const current=entry.ready&&!entry.failure&&this.now()>=entry.received&&this.now()-entry.received<=75_000;
    listener({environment:this.environment,marketId,epoch:this.epoch,observation:current&&entry.latest?{...entry.latest}:null,connected:current,error:entry.failure??(current?null:entry.ready?'Lighter OI stats are stale':'Connecting to Lighter OI stats'),...(entry.failure?{terminal:true}:{}),...(entry.ready&&!current?{stale:true}:{})});
    if(!this.socket&&!this.retry)this.connect();let released=false;
    return()=>{if(released)return;released=true;entry!.listeners.delete(delivery);if(!entry!.listeners.size){this.stats.delete(marketId);if(this.socket?.readyState===1)this.send({type:'unsubscribe',channel:`market_stats/${marketId}`});}if(!this.hasInterest())this.stop();};
  }
  private acceptStats(message:unknown,entry:StatsEntry){
    if(entry.failure)return;
    const value=parseLighterMarketStats(message,entry.listing,this.epoch,this.now());if(!value)return;
    if(value.kind==='update'&&!entry.ready)throw Error('Lighter OI update before snapshot');
    if(value.kind==='snapshot'&&entry.ready)throw Error('Unexpected Lighter OI snapshot');
    if(entry.pending.length>=128)throw Error('Lighter OI delivery capacity; session gap');
    entry.ready=true;entry.latest=value.observation;entry.received=this.now();this.lastTraffic=entry.received;
    entry.pending.push({sequence:++entry.sequence,observation:value.observation});
    if(this.now()-this.opened>=30_000)this.failures=0;
  }
  private publishStats(marketId:number,entry:StatsEntry,error:string,terminal=false,stale=false){
    for(const listener of [...entry.listeners.keys()])if(entry.listeners.has(listener))listener({environment:this.environment,marketId,epoch:this.epoch,observation:null,connected:false,error,...(terminal?{terminal:true}:{}),...(stale?{stale:true}:{})});
  }
  private failStats(marketId:number,entry:StatsEntry,error:string){entry.failure=error;entry.ready=false;entry.latest=null;entry.pending=[];this.publishStats(marketId,entry,error,true);}
  private hasInterest(){return this.entries.size+this.trades.size+this.stats.size>0;}
  private consumerCount(id:number){return (this.entries.get(id)?.listeners.size??0)+(this.trades.get(id)?.listeners.size??0)+(this.stats.get(id)?.listeners.size??0);}
  private marketCount(){return new Set([...this.entries.keys(),...this.trades.keys(),...this.stats.keys()]).size;}
  private acceptTrades(message:unknown,entry:TradeEntry){
    const batch=parseLighterTrades(message,entry.listing,this.now());if(!batch)return;
    if(batch.kind==='update'&&!entry.ready)throw Error('Lighter trade update before snapshot');
    if(batch.kind==='snapshot'&&entry.ready)throw Error('Unexpected Lighter trade snapshot');
    const fresh=[];
    for(const trade of batch.trades){const signature=JSON.stringify([trade.timeMs,trade.priceText,trade.quantityText,trade.side]),prior=entry.recent.get(trade.executionId);if(prior!==undefined&&prior!==signature)throw Error('Conflicting Lighter execution identity');if(prior!==undefined)continue;entry.recent.set(trade.executionId,signature);if(entry.recent.size>8192)entry.recent.delete(entry.recent.keys().next().value!);fresh.push(trade);}
    if(entry.pendingCount+fresh.length>2048||entry.pending.length>=128)throw Error('Lighter trade delivery limit exceeded; session gap');
    if(batch.kind==='snapshot'){entry.ready=true;entry.liveSince=this.now();}
    entry.pending.push({...batch,trades:fresh,sequence:++entry.sequence});entry.pendingCount+=fresh.length;this.lastTraffic=this.now();
    if(batch.kind==='update'&&this.now()-this.opened>=30_000)this.failures=0;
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
    if(this.dead||this.socket||this.retry||this.transitioning||!this.hasInterest())return;
    if(this.draining){this.watchDrain();return;}
    let socket:Socket;try{socket=this.create(endpoints[this.environment]);}catch{this.fail('Lighter quote connection unavailable');return;}
    this.socket=socket;this.epoch++;this.opened=this.now();this.lastTraffic=this.opened;for(const entry of this.trades.values())entry.opened=this.opened;for(const entry of this.stats.values())entry.opened=this.opened;for(const entry of this.entries.values())if(!entry.latest)entry.received=this.opened;
    this.tick=setInterval(()=>this.flush(),100);
    socket.onopen=()=>{if(this.socket!==socket)return;for(const id of this.entries.keys())this.send({type:'subscribe',channel:`order_book/${id}`});for(const id of this.trades.keys())this.send({type:'subscribe',channel:`trade/${id}`});for(const id of this.stats.keys())this.send({type:'subscribe',channel:`market_stats/${id}`});};
    socket.onmessage=event=>{
      if(this.socket!==socket)return;
      try{
        if(typeof event.data!=='string'||event.data.length>2_000_000)throw Error('Lighter quote message limit exceeded');
        const message=JSON.parse(event.data);
        if(message.type==='ping'){this.lastTraffic=this.now();this.send({type:'pong'});return;}
        if(message.type==='connected'){this.lastTraffic=this.now();return;}
        if(message.type==='unsubscribed/order_book'||message.type==='unsubscribed/trade'||message.type==='unsubscribed/market_stats')return;
        if(message.type==='error')throw Error('Lighter quote subscription rejected');
        const tradeMatch=typeof message.channel==='string'&&/^trade:(\d+)$/.exec(message.channel);
        if(tradeMatch){const id=Number(tradeMatch[1]),entry=this.trades.get(id);if(entry)this.acceptTrades(message,entry);return;}
        const statsMatch=typeof message.channel==='string'&&/^market_stats:(\d+)$/.exec(message.channel);
        if(statsMatch){const id=Number(statsMatch[1]),entry=this.stats.get(id);if(entry)try{this.acceptStats(message,entry);}catch(error){this.failStats(id,entry,error instanceof Error?error.message:'Invalid native OI stats');}return;}
        const match=typeof message.channel==='string'&&/^order_book:(\d+)$/.exec(message.channel);
        if(!match)return;
        const marketId=Number(match[1]),entry=this.entries.get(marketId);if(!entry)return;
        const quote=entry.book.apply(message);if(!quote)return;
        const asOf=this.now();this.lastTraffic=asOf;entry.latest={...quote,asOf};entry.received=asOf;entry.pending=true;
        // A valid snapshot alone must not reset repeated gap/reconnect backoff.
        if(asOf-this.opened>=30_000)this.failures=0;
      }catch(error){this.fail(error instanceof Error?error.message:'Invalid Lighter quote update');}
    };
    socket.onerror=()=>{if(this.socket===socket)this.fail('Lighter quote transport failed');};
    socket.onclose=()=>{if(this.socket===socket)this.fail('Lighter quote connection closed');};
  }
  private flush(){
    const now=this.now();
    for(const [marketId,entry]of this.stats){
      if(entry.failure)continue;
      if(!entry.ready&&now-entry.opened>10_000){this.failStats(marketId,entry,'Lighter OI snapshot timed out');continue;}
      if(entry.ready&&now-entry.received>75_000){this.failStats(marketId,entry,'Lighter OI stats are stale; Retry to resubscribe');continue;}
      const pending=entry.pending.splice(0);
      for(const row of pending)for(const [listener,joined]of [...entry.listeners])if(row.sequence>joined&&entry.listeners.has(listener))listener({environment:this.environment,marketId,epoch:this.epoch,observation:{...row.observation},connected:true,error:null});
    }
    for(const [marketId,entry] of this.entries){
      if(now-entry.received>10_000){this.fail('Lighter bid/ask is stale; reconnecting');return;}
      if(entry.pending){entry.pending=false;this.publish(entry,{environment:this.environment,marketId,quote:entry.latest,error:null});}
    }
    if(this.trades.size&&now-this.lastTraffic>30_000){this.fail('Lighter public trade transport stale; session gap');return;}
    for(const [marketId,entry] of this.trades){
      if(!entry.ready&&now-entry.opened>10_000){this.fail('Lighter trade subscription snapshot timed out');return;}
      const pending=entry.pending.splice(0);entry.pendingCount=0;
      for(const {sequence,...batch} of pending)for(const [listener,joined] of entry.listeners)if(sequence>joined)listener({environment:this.environment,marketId,epoch:this.epoch,batch,connected:true,liveSince:entry.liveSince,error:null});
    }
  }
  private publish(entry:Entry,update:LighterQuoteUpdate){for(const listener of entry.listeners)listener(update);}
  private watchDrain(){
    if(!this.draining||this.dead||!this.hasInterest())return;
    const socket=this.draining;
    const report=()=>{
      if(this.draining!==socket)return;
      clearTimeout(this.drainTimer);this.drainTimer=undefined;if(this.dead)return;
      const error='Lighter connection close has not drained; waiting before reconnecting';
      for(const [marketId,entry] of this.entries)this.publish(entry,{environment:this.environment,marketId,quote:null,error});
      for(const [marketId,entry] of this.trades)for(const listener of entry.listeners.keys())listener({environment:this.environment,marketId,epoch:this.epoch,batch:null,connected:false,liveSince:0,error,stale:true});
      for(const [marketId,entry]of this.stats)this.publishStats(marketId,entry,error,false,true);
    };
    if(this.now()>=this.drainUntil)report();
    else if(!this.drainTimer)this.drainTimer=setTimeout(report,Math.min(CLOSE_DRAIN_MS,this.drainUntil-this.now()));
  }
  private detach(){
    clearInterval(this.tick);this.tick=undefined;
    const socket=this.socket;this.socket=null;
    if(!socket)return;
    socket.onopen=socket.onmessage=socket.onclose=socket.onerror=null;
    const closed=():boolean=>socket.readyState===3;
    if(closed())return;
    this.draining=socket;this.drainUntil=this.now()+CLOSE_DRAIN_MS;
    const finish=()=>{
      if(this.draining!==socket||!closed())return;
      socket.onclose=null;this.draining=null;clearTimeout(this.drainTimer);this.drainTimer=undefined;
      if(!this.dead&&!this.retry&&!this.transitioning)this.connect();
    };
    socket.onclose=finish;
    try{socket.close();}catch{/* A failed close request is not evidence of drain. */}
    if(closed())finish();else this.watchDrain();
  }
  private fail(error:string){
    if(this.transitioning||this.dead)return;this.transitioning=true;
    try{
      this.detach();
      for(const [marketId,entry] of this.entries){entry.book.clear();entry.latest=null;entry.pending=false;this.publish(entry,{environment:this.environment,marketId,quote:null,error});}
      for(const [marketId,entry] of this.trades){entry.ready=false;entry.liveSince=0;entry.pending=[];entry.pendingCount=0;for(const listener of entry.listeners.keys())listener({environment:this.environment,marketId,epoch:this.epoch,batch:null,connected:false,liveSince:0,error});}
      for(const [marketId,entry]of this.stats){entry.ready=false;entry.latest=null;entry.pending=[];entry.failure=undefined;this.publishStats(marketId,entry,error);}
    }finally{this.transitioning=false;}
    if(this.dead||!this.hasInterest()||this.retry)return;
    const delay=Math.min(30_000,500*2**Math.min(this.failures++,6));
    this.retry=setTimeout(()=>{this.retry=undefined;this.connect();},delay);
  }
  private stop(){this.detach();clearTimeout(this.retry);this.retry=undefined;clearTimeout(this.drainTimer);this.drainTimer=undefined;this.failures=0;}
  dispose(){this.dead=true;this.stop();this.entries.clear();this.trades.clear();this.stats.clear();}
}
