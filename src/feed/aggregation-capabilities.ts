import {aggregationCapabilitySource,decodeAggregationCapability,type AggregationCapability,type CapabilityEvent} from './aggregation-capability';
import {marketOf,type Series,type Command,type Event} from './protocol';
import {historyScheduler,type HistoryScheduler} from './history-scheduler';
import {readBoundedHistoryJson} from './history-json';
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
  void (async()=>{try{
   if(!this.port.enabled())throw Error('Execution source not selected');
   const result=await (this.port.scheduler??historyScheduler).read(`aggregation-capabilities:${group.source}`,'candles',controller.signal,async signal=>{
    const bounded=AbortSignal.any([signal,AbortSignal.timeout(5000)]),response=await (this.port.request??fetch)(`/market-data/v2/history/aggregation/capabilities?market=${marketOf(group.series)}`,{signal:bounded,redirect:'error'});return readBoundedHistoryJson(response,bounded,4096,v=>decodeAggregationCapability(v,group.source));
   });if(controller.signal.aborted||this.groups.get(group.source)!==group)return;group.capability=result.payload;group.state=result.payload&&result.payload.coverage.through!==null?'ready':'unavailable';
  }catch{if(controller.signal.aborted||this.groups.get(group.source)!==group)return;group.capability=null;group.state='unavailable';}
  finally{if(group.abort===controller){group.abort=undefined;this.emit(group);if(this.groups.get(group.source)===group&&!this.dead&&this.online)group.timer=setTimeout(()=>{group.timer=undefined;this.load(group);},30000);}}
  })();
 }
 dispose(){this.dead=true;for(const id of [...this.clients.keys()])this.unsubscribe(id);}
}
