import {aggregationCapabilitySource,decodeAggregationCapability,type AggregationCapability,type CapabilityEvent} from './aggregation-capability';
import {marketOf,type Series,type Command,type Event} from './protocol';
import {historyScheduler,type HistoryScheduler} from './history-scheduler';
import {readBoundedHistoryJson,HistoryResponseFailure} from './history-json';
/** Exact bounded server refusals that justify a one-time v1 fallback. The
 * transport already bounds (≤4 KiB) and validates the upstream message against
 * the public-message grammar, so only these two authored strings downgrade. */
const VERSION_REFUSAL_MESSAGES=new Set(['Invalid aggregation capability market','Unsupported aggregation capability version']);
class CapabilityVersionRefusal extends Error {}
interface Group {source:string;series:Series;ids:Set<string>;capability:AggregationCapability|null;state:CapabilityEvent['state'];abort?:AbortController;timer?:ReturnType<typeof setTimeout>}
/** Two BTC source identities, demand-owned polling, shared admission and bounded
 * metadata. No public venue connection or candle history is opened here. */
export class AggregationCapabilities {
 private groups=new Map<string,Group>();private clients=new Map<string,Group>();private dead=false;private online=true;
 constructor(private port:{emit:(event:Event)=>void;enabled:()=>boolean;request?:typeof fetch;scheduler?:HistoryScheduler}){}
 command(command:Command):boolean {
  if(command.type==='online'){this.online=command.online;for(const group of this.groups.values()){group.abort?.abort();if(group.timer)clearTimeout(group.timer);group.timer=undefined;group.capability=null;group.state='unavailable';this.emit(group);if(this.online)this.load(group);}return false;}
  if(command.type==='aggregation-capabilities-unsubscribe'){this.unsubscribe(command.id);return true;}
  if(command.type!=='aggregation-capabilities-subscribe')return false;
  this.unsubscribe(command.id);const source=aggregationCapabilitySource(command.series);
  if(!source||this.clients.size>=32||this.dead){this.port.emit({type:'aggregation-capabilities',ids:[command.id],source:source??'',capability:null,state:'unavailable'});return true;}
  let group=this.groups.get(source);if(!group){group={source,series:command.series,ids:new Set(),capability:null,state:'loading'};this.groups.set(source,group);}
  group.ids.add(command.id);this.clients.set(command.id,group);this.emit(group);if(!group.abort&&!group.timer)this.load(group);return true;
 }
 private emit(group:Group){this.port.emit({type:'aggregation-capabilities',ids:[...group.ids],source:group.source,capability:group.capability,state:group.state});}
 private unsubscribe(id:string){const group=this.clients.get(id);if(!group)return;this.clients.delete(id);group.ids.delete(id);if(!group.ids.size){group.abort?.abort();if(group.timer)clearTimeout(group.timer);this.groups.delete(group.source);}}
 forSeries(series:Series){const source=aggregationCapabilitySource(series);return source?this.groups.get(source)?.capability??null:null;}
 refresh(){for(const group of this.groups.values()){group.abort?.abort();group.abort=undefined;if(group.timer)clearTimeout(group.timer);group.timer=undefined;group.capability=null;group.state='loading';this.emit(group);this.load(group);}}
 private load(group:Group){
  if(this.dead||!this.online)return;
  const controller=new AbortController();group.abort=controller;
  const readCapability=async(signal:AbortSignal,version:1|2)=>{
   const url=`/market-data/v2/history/aggregation/capabilities?market=${marketOf(group.series)}${version===2?'&capabilityVersion=2':''}`;
   const bounded=AbortSignal.any([signal,AbortSignal.timeout(5000)]),response=await (this.port.request??fetch)(url,{signal:bounded,redirect:'error'});
   try{return await readBoundedHistoryJson(response,bounded,4096,v=>decodeAggregationCapability(v,group.source));}
   catch(error){if(version===2&&response.status===400&&error instanceof HistoryResponseFailure&&error.upstreamMessage!==undefined&&VERSION_REFUSAL_MESSAGES.has(error.upstreamMessage))throw new CapabilityVersionRefusal();throw error;}
  };
  // A v2 request is rejected by an old server (unknown `capabilityVersion` query)
  // or by a server that does not support the requested version. Only that exact
  // bounded, validated refusal falls back once to the unchanged v1 shape; any
  // other client error (401/403/other 4xx) and network/5xx failures surface as
  // unavailable rather than silently downgrading the negotiated contract.
  const versionRejection=(error:unknown)=>error instanceof CapabilityVersionRefusal;
  void (async()=>{try{
   if(!this.port.enabled())throw Error('Execution source not selected');
   const scheduler=this.port.scheduler??historyScheduler,key=`aggregation-capabilities:${group.source}`;
   let result:AggregationCapability|null;
   try{result=(await scheduler.read(key,'candles',controller.signal,signal=>readCapability(signal,2))).payload;}
   catch(error){if(controller.signal.aborted||this.groups.get(group.source)!==group)return;if(!versionRejection(error))throw error;result=(await scheduler.read(`${key}:v1`,'candles',controller.signal,signal=>readCapability(signal,1))).payload;}
   if(controller.signal.aborted||this.groups.get(group.source)!==group)return;group.capability=result;group.state=result&&result.coverage.through!==null?'ready':'unavailable';
  }catch{if(controller.signal.aborted||this.groups.get(group.source)!==group)return;group.capability=null;group.state='unavailable';}
  finally{if(group.abort===controller){group.abort=undefined;this.emit(group);if(this.groups.get(group.source)===group&&!this.dead&&this.online)group.timer=setTimeout(()=>{group.timer=undefined;this.load(group);},30000);}}
  })();
 }
 dispose(){this.dead=true;for(const id of [...this.clients.keys()])this.unsubscribe(id);}
}
