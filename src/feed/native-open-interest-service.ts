import type {Listing} from '../market-identity';
import {nativeTickerEligible} from '../ticker/model';
import type {LighterQuoteStream,LighterStatsUpdate} from '../trading/foundation/lighter-quote-stream';
import {cvdDecimal} from './cvd-exact-decimal';
import {lighterStatsProfileKey,type LighterOpenInterestObservation} from './lighter-market-stats';
import {RawOpenInterestHistory,observationKey,RAW_OPEN_INTEREST_MAX_RANGE_MS,RAW_OPEN_INTEREST_MAX_AGE_MS,type RawOpenInterestObservation} from './raw-open-interest';
import type {Status} from './protocol';
export type SharedOiObservation=RawOpenInterestObservation|LighterOpenInterestObservation;
export type NativeOiConflict=Pick<LighterOpenInterestObservation,'venue'|'market'|'nativeSymbol'|'epoch'|'sourceTimeMs'|'observedAtMs'|'profileKey'>;
export interface NativeOiEvent{type:'raw-open-interest-native';ids:string[];generation:number;batchId:number;instrument:Listing;status:Status;observations:LighterOpenInterestObservation[];conflicts:NativeOiConflict[];snapshot:boolean;removeBefore:number;to:number;truncated:boolean;reset?:true}
interface Provider{current(saved:Listing):Listing|null;refresh():void}
interface Client{id:string;instrument:Listing;key?:string;generation:number;dirty:boolean;snapshot:boolean;inFlight?:number;rejection?:string;lastRetry:number}
interface Group{key:string;instrument:Listing;ids:Set<string>;status:Status;binding:number;release?:()=>void;attempts:number;retryAt:number;waitingMetadata:boolean;barrier?:string;pending:Set<string>;gapNext:boolean}
/** Native source adapter inside the incumbent OI service. It owns no transport
 * or extra history cache: all observations share the injected 2,000-row owner.
 * Only a venue-reported USD-notional level is admitted; no base conversion. */
export class NativeOpenInterestService{
 private groups=new Map<string,Group>();private clients=new Map<string,Client>();private timer?:ReturnType<typeof setInterval>;private generation=0;private batch=0;private pending=0;private nextRefresh=0;private dead=false;private enabled=true;
 constructor(private provider:Provider,private stream:Pick<LighterQuoteStream,'subscribeStats'|'environment'>,private history:RawOpenInterestHistory<SharedOiObservation>,private emit:(event:NativeOiEvent)=>void,private now=Date.now){}
 has(id:string){return this.clients.has(id);}
 subscribe(id:string,instrument:Listing){
  this.unsubscribe(id);if(this.dead)return;
  if(this.clients.size>=32){this.emit({type:'raw-open-interest-native',ids:[id],generation:++this.generation,batchId:++this.batch,instrument:{...instrument},status:{state:'failed',message:'Native OI consumer capacity reached.',lastUpdate:0},observations:[],conflicts:[],snapshot:true,removeBefore:0,to:this.now()+1,truncated:true});return;}
  const c:Client={id,instrument:{...instrument},generation:++this.generation,dirty:true,snapshot:true,lastRetry:-Infinity};this.clients.set(id,c);if(this.enabled)this.admit(c);else c.rejection='Native OI public data is disabled for explicit fixtures.';
  this.syncTimer();this.flush();
 }
 private admit(c:Client){
  const m=c.instrument;if(!nativeTickerEligible({...m,status:'active'})||m.product!=='perpetual'){c.rejection='Native OI is unavailable for this product/profile.';return;}
  const key=lighterStatsProfileKey(m);let g=this.groups.get(key);
  if(!g&&this.groups.size>=8){const idle=[...this.groups].find(([,v])=>!v.ids.size);if(idle){this.pending-=idle[1].pending.size;this.groups.delete(idle[0]);}}
  if(!g&&this.groups.size>=8){c.rejection='Native OI source capacity reached; close another source, then Retry.';return;}
  if(!g){g={key,instrument:{...m},ids:new Set(),status:{state:'loading',message:'Checking native OI metadata',lastUpdate:0},binding:0,attempts:0,retryAt:0,waitingMetadata:false,pending:new Set(),gapNext:true};this.groups.set(key,g);}
  c.key=key;c.rejection=undefined;g.ids.add(c.id);if(!g.release&&!g.barrier&&this.enabled&&g.attempts<3&&this.now()>=g.retryAt)this.bind(g);
 }
 private mark(g:Group){for(const id of g.ids){const c=this.clients.get(id);if(c)c.dirty=true;}}
 private status(g:Group,state:Status['state'],message:string,lastUpdate=g.status.lastUpdate){if(g.status.state!==state||g.status.message!==message||g.status.lastUpdate!==lastUpdate){g.status={state,message,lastUpdate};this.mark(g);}}
 private detach(g:Group){g.binding++;g.release?.();g.release=undefined;g.gapNext=true;}
 private syncTimer(){const wanted=this.enabled&&!this.dead&&[...this.groups.values()].some(g=>g.ids.size&&!g.barrier&&(g.release||g.attempts<3));if(wanted&&!this.timer)this.timer=setInterval(()=>this.tick(),1000);else if(!wanted){clearInterval(this.timer);this.timer=undefined;}}
 private fail(g:Group,message:string,barrier=false,state:Status['state']='failed'){this.detach(g);if(barrier)g.barrier=message;else{g.attempts++;g.retryAt=this.now()+30000;}this.status(g,state,message);this.syncTimer();this.flush();}
 private bind(g:Group){
  if(!this.enabled||!g.ids.size||g.barrier)return;const current=this.provider.current(g.instrument);
  if(!current||!nativeTickerEligible(current)||current.product!=='perpetual'||lighterStatsProfileKey(current)!==g.key||this.stream.environment!=='mainnet'){
   g.waitingMetadata=true;this.provider.refresh();this.fail(g,g.attempts+1<3?'Checking current native OI metadata':'Current native OI metadata unavailable; refresh catalogue and Retry.',false,g.attempts+1<3?g.status.lastUpdate?'stale':'loading':'failed');return;
  }
  g.waitingMetadata=false;const binding=++g.binding;
  try{const release=this.stream.subscribeStats(current,update=>{if(this.dead||!this.enabled||this.groups.get(g.key)!==g||g.binding!==binding||g.barrier)return;try{this.update(g,update);}catch(error){this.fail(g,error instanceof Error?error.message:'Invalid native OI observation',true);}});if(g.binding!==binding||this.dead||!g.ids.size)release();else g.release=release;}
  catch(error){this.fail(g,error instanceof Error?error.message:'Native OI subscription unavailable');}
 }
 private update(g:Group,u:LighterStatsUpdate){
  const current=this.provider.current(g.instrument);
  if(!current||lighterStatsProfileKey(current)!==g.key||current.status!=='active'){g.waitingMetadata=true;this.fail(g,'Native OI metadata changed; retained observations require review.');this.provider.refresh();return;}
  if(u.environment!=='mainnet'||u.marketId!==Number(g.instrument.native)){this.fail(g,'Native OI source identity mismatch; retained observations require review.',true);return;}
  if(!u.connected||!u.observation){g.gapNext=true;if(u.terminal)this.fail(g,u.error??'Native OI source unavailable',/identity|conflict/i.test(u.error??''));else this.status(g,u.stale?'stale':u.error?.startsWith('Connecting')?'loading':'reconnecting',u.error??'Reconnecting native OI');return;}
  const row=u.observation,now=this.now();
  if(row.venue!=='lighter'||row.market!=='perpetual'||row.instrumentId!==g.instrument.id||row.profileKey!==g.key||row.nativeSymbol!==g.instrument.native||row.base!==g.instrument.base||row.units!=='USD'||row.quote!=='USD'||row.settlement!=='USDC'||row.measurement!=='reported-usd-notional'||row.source!=='lighter:market_stats:open_interest_usd'||row.sourceTimeQuality!=='api-frame-generation-ms'||row.quality!=='valid'||!Number.isSafeInteger(row.epoch)||row.epoch<1||row.epoch!==u.epoch||!Number.isSafeInteger(row.sourceTimeMs)||row.sourceTimeMs<1||!Number.isSafeInteger(row.observedAtMs)||row.observedAtMs<1||row.observedAtMs>now+5000||!Number.isFinite(row.value)||row.value<0||row.valueDecimal.startsWith('-')||Number(cvdDecimal(row.valueDecimal))!==row.value){this.fail(g,'Native OI observation identity/economics mismatch.',true);return;}
  if(row.sourceTimeMs>now){g.gapNext=true;this.status(g,'stale','Native OI publication is ahead of the local clock; known observations retained.');return;}
  const from=Math.max(1,now-RAW_OPEN_INTEREST_MAX_RANGE_MS),to=now+1,key=observationKey(row),old=this.history.observations(['lighter'],from,to).find(v=>observationKey(v)===key);
  if(old&&old.valueDecimal!==row.valueDecimal){this.history.merge({to,observations:[],conflicts:[{venue:'lighter',market:'perpetual',nativeSymbol:row.nativeSymbol,epoch:row.epoch,sourceTimeMs:row.sourceTimeMs,observedAtMs:row.observedAtMs,profileKey:row.profileKey}]});this.fail(g,'Conflicting native OI publication; retained observations require review.',true);return;}
  if(!old){const next={...row,gapBefore:row.gapBefore||g.gapNext};this.history.merge({to,observations:[next]});if(this.pending>=2000){for(const group of this.groups.values())group.pending.clear();this.pending=0;for(const c of this.clients.values()){c.snapshot=true;c.dirty=true;}}if(!g.pending.has(key)){g.pending.add(key);this.pending++;}this.mark(g);}
  g.gapNext=false;this.status(g,now-row.sourceTimeMs>RAW_OPEN_INTEREST_MAX_AGE_MS?'stale':'live','Reported OI USD notional · session observations only; no backfill',row.observedAtMs);
 }
 private tick(){if(this.dead||!this.enabled)return;const now=this.now();if(now>=this.nextRefresh){this.nextRefresh=now+30000;this.provider.refresh();}
  for(const g of this.groups.values())if(g.ids.size&&!g.release&&!g.barrier&&g.attempts<3&&now>=g.retryAt)this.bind(g);this.flush();
 }
 flush(){const now=this.now(),from=Math.max(1,now-RAW_OPEN_INTEREST_MAX_RANGE_MS),to=now+1;
  for(const c of this.clients.values()){
   if(!c.dirty)continue;if(c.inFlight){c.snapshot=true;continue;}const g=c.key?this.groups.get(c.key):undefined,key=lighterStatsProfileKey(c.instrument);
   const rows=this.history.observations(['lighter'],from,to).filter((r):r is LighterOpenInterestObservation=>r.venue==='lighter'&&r.profileKey===key);
   const conflicts=this.history.conflicts(['lighter'],from,to).filter(r=>r.venue==='lighter'&&r.profileKey===key).map(r=>({venue:'lighter' as const,market:'perpetual' as const,nativeSymbol:r.nativeSymbol,epoch:r.epoch,sourceTimeMs:r.sourceTimeMs,observedAtMs:r.observedAtMs,profileKey:key}));
   const batchId=++this.batch;c.inFlight=batchId;c.dirty=false;const snapshot=c.snapshot;c.snapshot=false;
   this.emit({type:'raw-open-interest-native',ids:[c.id],generation:c.generation,batchId,instrument:{...c.instrument},status:g?{...g.status}:{state:'failed',message:c.rejection??'Native OI source unavailable',lastUpdate:0},observations:this.enabled?(snapshot?rows:rows.filter(r=>g?.pending.has(observationKey(r)))).map(r=>({...r})):[],conflicts:this.enabled?conflicts:[],snapshot:!this.enabled||snapshot,removeBefore:from,to,truncated:this.history.diagnostics().evictions>0,...(!this.enabled?{reset:true as const}:{})});
  }
  for(const g of this.groups.values())g.pending.clear();this.pending=0;
 }
 ack(id:string,generation:number,batchId:number){const c=this.clients.get(id);if(c?.generation===generation&&c.inFlight===batchId){c.inFlight=undefined;this.flush();}}
 retry(id:string){const c=this.clients.get(id);if(!c||this.now()-c.lastRetry<1000)return;c.lastRetry=this.now();if(!c.key){this.admit(c);c.snapshot=true;c.dirty=true;this.syncTimer();this.flush();return;}const g=this.groups.get(c.key);if(g&&!g.barrier&&g.status.state!=='live'){this.detach(g);g.attempts=0;this.bind(g);}c.snapshot=true;c.dirty=true;this.syncTimer();this.flush();}
 catalogueUpdated(){for(const g of this.groups.values())if(g.ids.size&&!g.barrier){const current=this.provider.current(g.instrument);if(g.release&&(!current||lighterStatsProfileKey(current)!==g.key)){g.waitingMetadata=true;this.fail(g,'Native OI metadata unavailable; retained observations require review.');}else if(!g.release&&g.waitingMetadata&&g.attempts<3&&current)this.bind(g);}this.flush();}
 setEnabled(value:boolean){this.enabled=value;if(!value){clearInterval(this.timer);this.timer=undefined;for(const g of this.groups.values()){this.detach(g);this.status(g,'failed','Native OI public data is disabled for explicit fixtures.');}for(const c of this.clients.values()){c.generation=++this.generation;c.inFlight=undefined;c.snapshot=true;c.dirty=true;}this.flush();}else if(this.clients.size){for(const c of this.clients.values())if(!c.key)this.admit(c);this.syncTimer();this.tick();}}
 unsubscribe(id:string){const c=this.clients.get(id);this.clients.delete(id);const g=c?.key?this.groups.get(c.key):undefined;if(g){g.ids.delete(id);if(!g.ids.size){this.detach(g);this.pending-=g.pending.size;g.pending.clear();}}this.syncTimer();}
 diagnostics(){return {clients:this.clients.size,groups:this.groups.size,pending:this.pending,history:this.history.diagnostics(),entries:[...this.groups.values()].map(g=>({key:g.key,consumers:g.ids.size,state:g.status.state,attempts:g.attempts,barrier:g.barrier}))};}
 dispose(){this.dead=true;for(const id of [...this.clients.keys()])this.unsubscribe(id);this.groups.clear();}
}
