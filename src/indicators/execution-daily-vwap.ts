import type {SessionVwapBatch,ExecutionVwapBar} from '../feed/execution-vwap';
import type {SessionVwapSnapshot,VwapSource,VwapEndpoint} from '../aggregation/session-vwap';
import {CandleDomain} from '../aggregation/candle-domain';
import {executionCursor,executionVersionOlder} from '../feed/execution-footprints';
import type {VwapPoint,NakedVwapGap,VwapTimeSplit} from './daily-vwap';
export interface ProjectedVwapPoint extends VwapPoint {actualTimeMs:number;candleId:string}
export interface ProjectedVwapGap extends NakedVwapGap {id:string;actualTimeMs:number;availableAtMs:number}
export interface ProjectedSessionVwap {points:ProjectedVwapPoint[];nakedGaps:ProjectedVwapGap[];split:VwapTimeSplit|null;scope:{anchorFrom:number|null;nakedDropped:number;waiting:boolean}}
const empty=(waiting=true):ProjectedSessionVwap=>({points:[],nakedGaps:[],split:null,scope:{anchorFrom:null,nakedDropped:0,waiting}});
/** Main-thread projection of bounded, validated worker summaries. Financial
 * accumulation and elapsed session counters remain in the source reducer. */
export class ExecutionDailyVwapModel {
 private bars=new Map<string,ExecutionVwapBar>();private domain='';private state:SessionVwapSnapshot|null=null;
 private numbers=new WeakMap<ExecutionVwapBar,Partial<Record<VwapSource,Array<{value:number|null;deviation:number}>>>>();
 revision=0;
 clear(){this.bars.clear();this.domain='';this.state=null;this.numbers=new WeakMap();this.revision++;}
 apply(batch:SessionVwapBatch){
  if(batch.bars.length>512)throw Error('VWAP chart summary capacity');
  const reset=batch.snapshot||batch.domain!==this.domain,next=reset?new Map<string,ExecutionVwapBar>():new Map(this.bars),key=(bar:ExecutionVwapBar)=>bar.orderKey??bar.ordinal,positions=new Map([...next.values()].filter(bar=>key(bar)!==undefined).map(bar=>[key(bar),bar.id]));
  for(const bar of batch.bars){const old=next.get(bar.id),known=key(bar)===undefined?undefined:positions.get(key(bar));
   if(!bar.id||!Number.isSafeInteger(bar.openTimeMs)||!Number.isSafeInteger(bar.closeTimeMs)||bar.closeTimeMs<bar.openTimeMs||!Array.isArray(bar.points)||!bar.points.length||bar.points.length>18000||known!==undefined&&known!==bar.id||old&&key(old)!==key(bar))throw Error('VWAP chart identity conflict');
   if(executionVersionOlder({lastExecution:bar.lastExecution,closed:bar.closed},old?.lastExecution,old?.closed))continue;
   next.set(bar.id,bar);if(key(bar)!==undefined)positions.set(key(bar),bar.id);
  }
  let parts=0;for(const bar of next.values())parts+=bar.points.length;
  if(next.size>512||parts>18000){const ordered=[...next.values()].sort((a,b)=>(key(a)??a.openTimeMs)-(key(b)??b.openTimeMs));let i=0;while(next.size>512||parts>18000){const first=ordered[i++]!;next.delete(first.id);parts-=first.points.length;}}
  this.bars=next;this.domain=batch.domain;this.state=batch.state;this.revision++;
 }
 private values(bar:ExecutionVwapBar,source:VwapSource){const all=this.numbers.get(bar)??{},cached=all[source];if(cached)return cached;
  const values=bar.points.map(point=>{const moment=point.session.moments[source],weight=Number(moment.weight);return {value:weight>0?Number(moment.mean):null,deviation:weight>0?Math.sqrt(Math.max(0,Number(moment.m2)/weight)):0};});all[source]=values;this.numbers.set(bar,all);return values;
 }
 project(domain:CandleDomain,source:VwapSource,expectedDomain:string):ProjectedSessionVwap {
  if(!domain.size||domain.kind==='event'&&this.domain!==expectedDomain)return empty();
  const key=(bar:ExecutionVwapBar)=>bar.orderKey??bar.ordinal,output=empty(false),ordered=[...this.bars.values()].sort((a,b)=>(key(a)??a.openTimeMs)-(key(b)??b.openTimeMs));
  const coordinate=(bar:ExecutionVwapBar)=>{
   const candle=domain.kind==='event'?domain.forIdentity(bar.id):domain.at(bar.openTimeMs/1000);if(!candle||domain.kind==='event'&&(candle.aggregationOrdinal!==bar.ordinal||bar.orderKey!==undefined&&candle.aggregationOrderKey!==bar.orderKey||candle.aggregationLastExecution&&executionCursor(bar.lastExecution)>executionCursor(candle.aggregationLastExecution)))return null;
   return domain.coordinate(candle);
  };
  let previousBar:ExecutionVwapBar|undefined,previousPoint:VwapEndpoint|undefined,lastPoint:VwapEndpoint|undefined;
  for(const bar of ordered){const time=coordinate(bar);if(time===null)continue;const values=this.values(bar,source);
   for(let i=0;i<bar.points.length;i++){const point=bar.points[i]!,value=values[i]!,sameDay=previousPoint?.session.day===point.session.day;
    const adjacent=previousBar===bar||previousBar&&(domain.kind==='event'?(bar.orderKey!==undefined||previousBar.orderKey!==undefined||bar.ordinal===previousBar.ordinal!+1):previousBar.points.at(-1)!.segment.bucketEndMs===bar.openTimeMs);
    const samePrefix=previousBar?.anchorFrom===bar.anchorFrom||!previousPoint?.session.partial&&!point.session.partial;
    output.points.push({time,day:point.session.day/1000,...value,partial:point.session.partial,breakBefore:!sameDay||!adjacent||!samePrefix,actualTimeMs:point.segment.part.lastTimeMs,candleId:bar.id});
    previousPoint=point;previousBar=bar;lastPoint=point;
   }
  }
  if(lastPoint){const clock=lastPoint.session.clock[source],observed=clock.aboveMs+clock.belowMs+clock.neutralMs;
   output.split={time:lastPoint.segment.part.lastTimeMs/1000,day:lastPoint.session.day/1000,aboveSeconds:clock.aboveMs/1000,belowSeconds:clock.belowMs/1000,neutralSeconds:clock.neutralMs/1000,observedSeconds:observed/1000,abovePercent:observed?clock.aboveMs/observed*100:0,belowPercent:observed?clock.belowMs/observed*100:0,partial:lastPoint.session.partial};
  }
  const loaded=domain.snapshot(),first=loaded[0]!;
  for(const level of this.state?.naked??[]){if(level.source!==source)continue;
   let origin:number|null=null;const owner=ordered.find(bar=>bar.points.some(point=>point.session.day===level.day&&point.session.lastExecution===level.lastExecution));if(owner)origin=coordinate(owner);
   if(origin===null&&level.timeMs<first.t)origin=domain.coordinate(first);if(origin===null)continue;
   const available=domain.kind==='time'?level.availableAtMs/1000:loaded.find(candle=>(candle.aggregationCloseMs??candle.t)>=level.availableAtMs);
   if(available===undefined)continue;const availableAt=typeof available==='number'?available:domain.coordinate(available);
   output.nakedGaps.push({id:level.id,time:origin,availableAt,value:Number(level.value),actualTimeMs:level.timeMs,availableAtMs:level.availableAtMs});
  }
  output.scope={anchorFrom:this.state?.anchorFrom??null,nakedDropped:this.state?.nakedDropped??0,waiting:this.bars.size>0&&!output.points.length};return output;
 }
 diagnostics(){return {domain:this.domain,bars:this.bars.size,revision:this.revision,anchorFrom:this.state?.anchorFrom??null,nakedDropped:this.state?.nakedDropped??0};}
}
