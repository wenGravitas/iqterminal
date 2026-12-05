import {NativeCandleVersions,type NativeCandleVersion} from './native-candle-state';
import {keyOf,duration,seriesAggregation,type Candle,type Command,type Event,type Series} from './protocol';
import {aggregationKey,legacyAggregation} from '../aggregation/spec';
export interface AggregationSourcePage {candles:Candle[];versions?:Map<number,NativeCandleVersion>}
interface Read {id:string;key:string;from:number;to:number;rows:Map<number,Candle>;versions:Map<number,NativeCandleVersion>;ledger:NativeCandleVersions;resolve:(page:AggregationSourcePage)=>void;reject:(error:unknown)=>void;signal:AbortSignal;cancel:()=>void}
/** Borrows native source subscriptions and their existing viewport/history
 * owner. It owns no HTTP client, exchange socket, history cache or scheduler. */
export class AggregationNativeReader {
 private reads=new Map<string,Read>();private sequence=0;private dead=false;
 constructor(private command:(command:Command)=>void){}
 read(series:Series,signal:AbortSignal,from:number,to:number):Promise<AggregationSourcePage>{
  if(this.dead||signal.aborted)return Promise.reject(new DOMException('Aborted','AbortError'));
  const step=duration[series.interval];
  if(this.reads.size>=32||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||from>=to||to>8.64e15||from%step||to%step||to-from>1000*step||aggregationKey(seriesAggregation(series))!==aggregationKey(legacyAggregation(series.interval)))return Promise.reject(Error('Invalid or excessive native aggregation history demand'));
  const id=`aggregate-history:${++this.sequence}`;
  return new Promise((resolve,reject)=>{
   const read:Read={id,key:keyOf(series),from,to,rows:new Map(),versions:new Map(),ledger:new NativeCandleVersions(),resolve,reject,signal,cancel:()=>this.finish(read,new DOMException('Aborted','AbortError'))};
   this.reads.set(id,read);signal.addEventListener('abort',read.cancel,{once:true});
   try{this.command({type:'subscribe',id,series});this.command({type:'candle-viewport',id,from,to,known:[]});}catch(error){this.finish(read,error);}
  });
 }
 consume(event:Event):Event|null {
  if(event.type!=='snapshot'&&event.type!=='patch'&&event.type!=='status')return event;
  const internal=new Set(event.ids.filter(id=>this.reads.has(id)));
  for(const id of internal){const read=this.reads.get(id);if(!read||event.key!==read.key)continue;
   if(event.type==='status'){
    const progress=event.status.nativeHistory?.viewport;
    if(!progress||progress.state==='loading')continue;
    if(progress.state==='failed')this.finish(read,Error(progress.error??'Native aggregation history unavailable'));
    else this.finish(read);
   }else{
    // Archive/presentation bytes remain provisional until native validation.
    if(event.nativeVersion?.request===0)continue;
    for(const candle of event.candles){if(candle.t<read.from||candle.t>=read.to)continue;
     const version=event.nativeVersion??{stream:0};
     if(!read.ledger.accept(candle,version,read.rows.get(candle.t)))continue;
     if(!read.rows.has(candle.t)&&read.rows.size>=1000){this.finish(read,Error('Native aggregation page capacity'));break;}
     read.rows.set(candle.t,{...candle});read.versions.set(candle.t,{...version});
    }
   }
  }
  const ids=event.ids.filter(id=>!internal.has(id));return ids.length?{...event,ids}:null;
 }
 private finish(read:Read,error?:unknown){
  if(this.reads.get(read.id)!==read)return;this.reads.delete(read.id);read.signal.removeEventListener('abort',read.cancel);
  this.command({type:'unsubscribe',id:read.id});
  if(error)read.reject(error);else read.resolve({candles:[...read.rows.values()].sort((a,b)=>a.t-b.t),versions:read.versions});
 }
 dispose(){this.dead=true;for(const read of this.reads.values())this.finish(read,new DOMException('Aborted','AbortError'));}
 diagnostics(){return {pending:this.reads.size,retainedRows:[...this.reads.values()].reduce((n,r)=>n+r.rows.size,0)};}
}
