import {nativeTickerEligible} from '../ticker/model';
import {validListing,type Listing} from '../market-identity';
import type {LighterQuoteStream} from '../trading/foundation/lighter-quote-stream';
import type {CatalogueService} from './catalogue';
import {LighterExecutionFeed} from './lighter-execution-service';
import type {ExecutionFeed} from './bybit-service';
interface Entry {feed:LighterExecutionFeed;wrapper:ExecutionFeed}
/** Bounded worker cache of exact native execution profiles. The worker owns the
 * injected socket; idle cache entries perform no discovery or subscription work. */
export class LighterExecutionPool {
 private entries=new Map<string,Entry>();private timer:ReturnType<typeof setInterval>|undefined;private dead=false;
 constructor(private catalogue:Pick<CatalogueService,'resolve'|'load'>,private stream:LighterQuoteStream){}
 current(saved:Listing){return this.catalogue.resolve(saved);}
 get(saved:Listing):{feed:ExecutionFeed;instrument:Listing}|undefined{
  if(this.dead||!validListing(saved)||saved.venue!=='lighter'||!nativeTickerEligible({...saved,status:'active'}))return;
  const key=JSON.stringify([saved.id,saved.base,saved.quote,saved.quantityUnit??'base',saved.deployer]);let entry=this.entries.get(key);
  if(!entry){
   if(this.entries.size>=8){const idle=[...this.entries].find(([,value])=>!value.feed.consumerCount);if(!idle)return;idle[1].feed.dispose();this.entries.delete(idle[0]);}
   const feed=new LighterExecutionFeed(saved,value=>this.catalogue.resolve(value),this.stream);
   const wrapper:ExecutionFeed={subscribeExecutions:(id,callback)=>{const release=feed.subscribeExecutions(id,callback);this.sync();let released=false;return()=>{if(released)return;released=true;release();this.sync();};}};
   entry={feed,wrapper};this.entries.set(key,entry);
  }
  return {feed:entry.wrapper,instrument:this.current(saved)??{...saved}};
 }
 revalidate(){for(const value of this.entries.values())value.feed.revalidate();}
 private sync(){
  const wanted=!this.dead&&[...this.entries.values()].some(value=>value.feed.consumerCount>0);
  if(wanted&&!this.timer){this.timer=setInterval(()=>this.catalogue.load('lighter:all',true),30000);this.catalogue.load('lighter:all',true);}
  else if(!wanted){clearInterval(this.timer);this.timer=undefined;}
 }
 dispose(){this.dead=true;clearInterval(this.timer);this.timer=undefined;for(const value of this.entries.values())value.feed.dispose();this.entries.clear();}
}
