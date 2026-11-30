import type {Command,Event} from './protocol';
import type {CatalogueService} from './catalogue';
import {depthMatrixSettings,type DepthMatrixSettings,type DepthMatrixViewport,type DepthMatrixColumn} from './depth-matrix';
import {LighterDepthService} from './lighter-depth-service';
import {projectOrderBook} from '../order-book/projection';
type DepthCommand=Extract<Command,{type:'depth-matrix-subscribe'|'depth-matrix-settings'|'depth-matrix-viewport'|'depth-matrix-unsubscribe'|'depth-matrix-retry'}>;
interface Subscription{settings:DepthMatrixSettings;viewport:DepthMatrixViewport;active:boolean;lastRetryAt:number;last?:DepthMatrixColumn}
/** Exclusive native-market route. Never forwards Lighter identifiers into hot collectors. */
export class LighterDepthRoute{
 private subscriptions=new Map<string,Subscription>();
 private owner:LighterDepthService;private refreshTimer:ReturnType<typeof setInterval>|undefined;
 constructor(private catalogue:Pick<CatalogueService,'resolve'|'load'>,private emit:(event:Extract<Event,{type:'depth-matrix-batch'}>)=>void,owner?:(resolve:CatalogueService['resolve'],publish:(id:string,column:DepthMatrixColumn)=>void)=>LighterDepthService){
  const publish=(id:string,column:DepthMatrixColumn)=>{const sub=this.subscriptions.get(id);if(!sub)return;sub.last=column;sub.active=column.state!=='unavailable';this.emit({type:'depth-matrix-batch',ids:[id],settings:sub.settings,viewport:sub.viewport,columns:[column],orderBook:projectOrderBook([column],sub.settings.sources,sub.settings.bucketWidth,sub.settings.referenceAnchor,Date.now(),sub.settings.instrument),emittedAt:Date.now()});};
  this.owner=owner?owner(saved=>this.catalogue.resolve(saved),publish):new LighterDepthService(saved=>this.catalogue.resolve(saved),publish);
 }
 has(id:string){return this.subscriptions.has(id);}
 command(command:DepthCommand){
  if(command.type==='depth-matrix-unsubscribe'){this.unsubscribe(command.id);return;}
  if(command.type==='depth-matrix-subscribe'||command.type==='depth-matrix-settings'){
   const previous=this.subscriptions.get(command.id);
   const settings=depthMatrixSettings(command.settings),viewport=command.type==='depth-matrix-settings'&&command.viewport?command.viewport:previous&&previous.settings.instrument?.id===settings.instrument?.id?previous.viewport:{low:'0',high:String(Number(settings.bucketWidth)*160)};
   if(previous?.active&&settings.instrument&&previous.settings.instrument&&previous.settings.instrument.id===settings.instrument.id&&this.catalogue.resolve(settings.instrument)&&this.catalogue.resolve(previous.settings.instrument)){previous.settings=settings;previous.viewport=viewport;this.owner.viewport(command.id,viewport,settings.bucketWidth);return;}
   this.unsubscribe(command.id);if(this.subscriptions.size>=8){this.unavailable(command.id,'Lighter book limit reached (8). Close another book, then Retry.',{settings,viewport,active:false,lastRetryAt:-Infinity});return;}
   this.subscriptions.set(command.id,{settings,viewport,active:false,lastRetryAt:-Infinity});if(!this.refreshTimer)this.refreshTimer=setInterval(()=>this.catalogue.load('lighter:all',true),10*60_000);this.activate(command.id);return;
  }
  const sub=this.subscriptions.get(command.id);if(!sub){if(command.type==='depth-matrix-retry'&&command.settings)this.command({type:'depth-matrix-settings',id:command.id,settings:command.settings,viewport:command.viewport});return;}
  if(command.type==='depth-matrix-viewport'){sub.viewport={...command.viewport};if(sub.active)this.owner.viewport(command.id,sub.viewport);return;}
  if(Date.now()-sub.lastRetryAt<1000)return;sub.lastRetryAt=Date.now();this.owner.unsubscribe(command.id);sub.active=false;this.activate(command.id);
 }
 catalogueUpdated(){
  for(const [id,sub] of this.subscriptions){if(sub.active&&sub.settings.instrument&&!this.catalogue.resolve(sub.settings.instrument)){this.owner.unsubscribe(id);sub.active=false;}if(!sub.active)this.activate(id,false);}
 }
 private activate(id:string,load=true){
  const sub=this.subscriptions.get(id);if(!sub?.settings.instrument)return this.unavailable(id,'Select an available Lighter market');
  if(!this.catalogue.resolve(sub.settings.instrument)){this.unavailable(id,'Checking Lighter market metadata; Retry if unavailable');if(load)this.catalogue.load('lighter:all');return;}
  try{sub.active=true;this.owner.subscribe(id,sub.settings.instrument,sub.viewport,sub.settings.bucketWidth);}catch(error){sub.active=false;this.unavailable(id,error instanceof Error?error.message:'Lighter book unavailable');}
 }
 private unavailable(id:string,message:string,provided?:Subscription){
  const sub=provided??this.subscriptions.get(id);if(!sub)return;const m=sub.settings.instrument;
  const columns:DepthMatrixColumn[]=sub.settings.sources.map(source=>({...sub.last,source,label:m?.name??source,state:'unavailable',message,rows:sub.last?.rows??[],bestBid:sub.last?.bestBid??null,bestAsk:sub.last?.bestAsk??null,mid:sub.last?.mid??null,quantityUnit:m?.base==='ETH'?'ETH':'BTC',notionalUnit:m?.quote==='USD'?'USD':'USDC',lastAt:sub.last?.lastAt??0,ageMs:sub.last?.lastAt?Math.max(0,Date.now()-sub.last.lastAt):null,cursor:sub.last?.cursor??0,epoch:sub.last?.epoch??null}));
  this.emit({type:'depth-matrix-batch',ids:[id],settings:sub.settings,viewport:sub.viewport,columns,orderBook:projectOrderBook(columns,sub.settings.sources,sub.settings.bucketWidth,sub.settings.referenceAnchor,Date.now(),m),emittedAt:Date.now()});
 }

 unsubscribe(id:string){this.subscriptions.delete(id);this.owner.unsubscribe(id);if(!this.subscriptions.size){clearInterval(this.refreshTimer);this.refreshTimer=undefined;}}
 dispose(){for(const id of [...this.subscriptions.keys()])this.unsubscribe(id);this.owner.dispose();}
}
