import type {Listing} from '../market-identity';
import {LighterQuoteStream} from '../trading/foundation/lighter-quote-stream';
import {lighterDepthColumn} from './lighter-depth-column';
import type {DepthMatrixColumn,DepthMatrixViewport} from './depth-matrix';
interface Consumer {listing:Listing;viewport:DepthMatrixViewport;width:string;release:()=>void;column:DepthMatrixColumn|null;revoked:boolean}
/** Feed-worker adapter over the existing bounded native book owner. No collector admission. */
export class LighterDepthService {
 private consumers=new Map<string,Consumer>();
 private timer:ReturnType<typeof setInterval>|undefined;private dead=false;
 private readonly stream:LighterQuoteStream;private readonly ownsStream:boolean;
 constructor(private readonly resolve:(saved:Listing)=>Listing|null,private readonly emit:(id:string,column:DepthMatrixColumn)=>void,stream?:LighterQuoteStream,private readonly now=Date.now){this.stream=stream??new LighterQuoteStream('mainnet');this.ownsStream=stream===undefined;}
 subscribe(id:string,saved:Listing,viewport:DepthMatrixViewport,width:string){
  if(this.dead)throw Error('Lighter depth service disposed');
  this.unsubscribe(id);
  if(this.consumers.size>=32)throw Error('Lighter depth consumer limit reached');
  const listing=this.resolve(saved);
  if(!listing||listing.venue!=='lighter'||!['BTC','ETH'].includes(listing.base)||listing.quantityUnit==='contracts'||!/^\d+$/.test(listing.native)||!(listing.product==='perpetual'?listing.quote==='USD'&&listing.settlement==='USDC':listing.quote==='USDC'&&listing.settlement===undefined))throw Error('Lighter depth requires current supported catalogue identity');
  const consumer:Consumer={listing:{...listing},viewport:{...viewport},width,release:()=>{},column:null,revoked:false};
  this.consumers.set(id,consumer);
  try{consumer.release=this.stream.subscribe(Number(listing.native),()=>{if(this.consumers.get(id)===consumer)this.publish(id,consumer);});if(consumer.revoked||this.dead||this.consumers.get(id)!==consumer)consumer.release();}
  catch(error){this.consumers.delete(id);throw error;}
  if(!this.dead&&this.consumers.size&&!this.timer)this.timer=setInterval(()=>{for(const [key,value] of this.consumers){if(value.column?.state==='live'&&this.now()-value.column.lastAt>5000)this.publish(key,value);}},250);
 }
 viewport(id:string,viewport:DepthMatrixViewport,width?:string){const consumer=this.consumers.get(id);if(!consumer)return;consumer.viewport={...viewport};if(width!==undefined)consumer.width=width;this.publish(id,consumer);}
 /** Call after discovery refresh to revoke changed or delisted native contracts. */
 revalidate(){for(const [id,consumer] of this.consumers)if(!this.resolve(consumer.listing)){consumer.revoked=true;consumer.release();consumer.release=()=>{};this.unavailable(id,consumer,'unavailable','Lighter market identity is unavailable; refresh and reselect the market');}}
 private publish(id:string,consumer:Consumer){
  if(consumer.revoked||!this.resolve(consumer.listing)){consumer.revoked=true;consumer.release();consumer.release=()=>{};this.unavailable(id,consumer,'unavailable','Lighter market metadata requires refresh');return;}
  const depth=this.stream.depth(Number(consumer.listing.native));
  if(!depth){this.unavailable(id,consumer,'stale','Lighter native book is connecting or stale');return;}
  try{const column=lighterDepthColumn(consumer.listing,depth,consumer.viewport,consumer.width,this.now());consumer.column=column;this.emit(id,column);}
  catch{this.unavailable(id,consumer,'unavailable','Lighter depth projection is unavailable');}
 }
 private unavailable(id:string,consumer:Consumer,state:'stale'|'unavailable',message:string){
  const old=consumer.column;
  const column:DepthMatrixColumn={source:consumer.listing.id,label:consumer.listing.name,state,message,rows:old?.rows??[],bestBid:old?.bestBid??null,bestAsk:old?.bestAsk??null,mid:old?.mid??null,quantityUnit:consumer.listing.base as 'BTC'|'ETH',notionalUnit:consumer.listing.quote as 'USD'|'USDC',lastAt:old?.lastAt??0,ageMs:old?.lastAt?Math.max(0,this.now()-old.lastAt):null,cursor:old?.cursor??0,epoch:old?.epoch??null};
  consumer.column=column;this.emit(id,column);
 }
 unsubscribe(id:string){const consumer=this.consumers.get(id);if(!consumer)return;this.consumers.delete(id);consumer.release();if(!this.consumers.size){clearInterval(this.timer);this.timer=undefined;}}
 dispose(){if(this.dead)return;this.dead=true;for(const id of [...this.consumers.keys()])this.unsubscribe(id);if(this.ownsStream)this.stream.dispose();}
}
