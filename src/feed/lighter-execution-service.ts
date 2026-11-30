import {listingLabel,type Listing} from '../market-identity.ts';
import type {LighterQuoteStream,LighterTradeUpdate} from '../trading/foundation/lighter-quote-stream';
import type {ExecutionConsumer,ExecutionFeed} from './bybit-service';
import type {Status} from './protocol';
interface Consumer {callback:ExecutionConsumer;release:()=>void;revoked:boolean;startedAt:number;lastUpdate:number}
/** Native session-only executions over a worker-owned shared stream. Snapshot prints
 * establish subscription readiness, never live observations or reconstructed history. */
export class LighterExecutionFeed implements ExecutionFeed {
 private consumers=new Map<string,Consumer>();private timer:ReturnType<typeof setInterval>|undefined;private dead=false;
 constructor(private readonly saved:Listing,private readonly resolve:(saved:Listing)=>Listing|null,private readonly stream:LighterQuoteStream,private readonly now=Date.now){this.saved={...saved};}
 get consumerCount(){return this.consumers.size;}
 subscribeExecutions(id:string,callback:ExecutionConsumer){
  if(this.dead)throw Error('Lighter execution feed disposed');
  this.unsubscribe(id);
  if(this.consumers.size>=32){callback([],{state:'failed',message:`${listingLabel(this.saved)} · execution consumer limit reached`,lastUpdate:0},0);return()=>{};}
  const consumer:Consumer={callback,release:()=>{},revoked:false,startedAt:this.now(),lastUpdate:0};this.consumers.set(id,consumer);
  const listing=this.resolve(this.saved);
  if(!listing||listing.id!==this.saved.id||this.stream.environment!=='mainnet')this.revoke(consumer,'Current mainnet market metadata is unavailable; refresh catalogue and Retry');
  else try{
   consumer.release=this.stream.subscribeTrades(listing,update=>{if(this.consumers.get(id)===consumer)this.publish(consumer,update);});
   if(consumer.revoked||this.consumers.get(id)!==consumer)consumer.release();
  }catch(error){this.revoke(consumer,error instanceof Error?error.message:'Native execution subscription unavailable');}
  this.syncTimer();
  return()=>{if(this.consumers.get(id)===consumer)this.unsubscribe(id);else consumer.release();};
 }
 private publish(consumer:Consumer,update:LighterTradeUpdate){
  if(consumer.revoked)return;
  if(!this.resolve(this.saved)){this.revoke(consumer,'Market identity is unavailable or changed; refresh catalogue and Retry');return;}
  const connected=update.connected,connecting=update.error?.startsWith('Connecting')??false;
  const state:Status['state']=connected?'live':update.stale?'stale':connecting?'loading':'reconnecting';
  if(connected)consumer.lastUpdate=this.now();
  const status:Status={state,lastUpdate:consumer.lastUpdate,message:`${listingLabel(this.saved)} · ${connected?'live session prints only · no backfill':update.error??'Connecting native executions'}`};
  consumer.callback(connected&&update.batch?.kind==='update'?update.batch.trades:[],status,connected?Math.max(consumer.startedAt,update.liveSince):0);
 }
 revalidate(){for(const consumer of this.consumers.values())if(!consumer.revoked&&!this.resolve(this.saved))this.revoke(consumer,'Market metadata requires refresh; Retry after catalogue recovery');}
 private revoke(consumer:Consumer,message:string){consumer.revoked=true;consumer.release();consumer.release=()=>{};consumer.callback([],{state:'failed',message:`${listingLabel(this.saved)} · ${message}`,lastUpdate:consumer.lastUpdate},0);this.syncTimer();}
 private syncTimer(){const active=[...this.consumers.values()].some(consumer=>!consumer.revoked);if(active&&!this.timer)this.timer=setInterval(()=>this.revalidate(),1000);else if(!active){clearInterval(this.timer);this.timer=undefined;}}
 private unsubscribe(id:string){const consumer=this.consumers.get(id);if(!consumer)return;this.consumers.delete(id);consumer.release();this.syncTimer();}
 dispose(){this.dead=true;for(const id of [...this.consumers.keys()])this.unsubscribe(id);}
}
