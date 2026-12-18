import {validCandle,candleIdentity,isEventCandle,type Candle} from '../feed/protocol';
export type CandleDomainKind='time'|'event';
export type EventPositionKind='ordinal'|'execution';
import {executionPosition} from './execution-key';
export {executionPosition,EVENT_POSITION_MAX} from './execution-key';
const lower=(values:readonly number[],value:number)=>{let lo=0,hi=values.length;while(lo<hi){const mid=(lo+hi)>>>1;if(values[mid]!<value)lo=mid+1;else hi=mid;}return lo;};
function sourceCursor(candle:Candle){const id=candle.aggregationLastExecution;if(typeof id!=='string')return null;const text=id.slice(id.lastIndexOf(':')+1),value=Number(text);return /^[1-9]\d{0,15}$/.test(text)&&Number.isSafeInteger(value)?value:null;}
/** Renderer-only numeric axis coordinates. Event keys are not UTC timestamps.
 * An execution-key domain does not use canonical ordinal counts
 * as coordinates. Every public time read passes back through this mapping.
 * No bars or time values are fabricated to disambiguate repeated timestamps.
 */
export class CandleDomain {
 private byAxis=new Map<number,Candle>();private byId=new Map<number|string,number>();private axis:number[]=[];
 constructor(readonly kind:CandleDomainKind,readonly limit=5000,readonly eventPosition:EventPositionKind='ordinal'){if(!Number.isSafeInteger(limit)||limit<1||limit>5000)throw Error('Invalid candle domain bound');if(!['ordinal','execution'].includes(eventPosition)||kind==='time'&&eventPosition!=='ordinal')throw Error('Invalid candle position domain');}
 coordinate(candle:Candle){return this.kind==='event'?(this.eventPosition==='execution'?executionPosition(candle.aggregationFirstExecution):candle.aggregationOrdinal!+1):candle.t/1000;}
 private validate(candle:Candle){if(!validCandle(candle)||isEventCandle(candle)!==(this.kind==='event')||this.kind==='event'&&this.eventPosition==='ordinal'&&candle.aggregationOrdinal===undefined)throw Error('Invalid candle domain input');}
 setSnapshot(candles:readonly Candle[]){
  if(candles.length>5000)throw Error('Candle domain snapshot capacity');
  const axis=new Map<number,Candle>(),ids=new Map<number|string,number>();let previous=-Infinity,previousClose=-Infinity;
  for(const candle of candles){this.validate(candle);const at=this.coordinate(candle),id=candleIdentity(candle);
   if(at<=previous||ids.has(id))throw Error('Candle identities and positions must be unique and ordered');
   if(this.kind==='event'&&candle.t<previousClose)throw Error('Event candle observations are out of order');
   // Native identity is already encoded by the ordered time coordinate.
   axis.set(at,{...candle});if(this.kind==='event')ids.set(id,at);previous=at;previousClose=candle.aggregationCloseMs??candle.t;
  }
  const keys=[...axis.keys()];for(const at of keys.slice(0,Math.max(0,keys.length-this.limit))){ids.delete(candleIdentity(axis.get(at)!));axis.delete(at);}
  this.byAxis=axis;this.byId=ids;this.axis=keys.length>this.limit?keys.slice(-this.limit):keys;
 }
 patch(candles:readonly Candle[]){
  if(candles.length>5000)throw Error('Candle domain patch capacity');
  // Validate the entire batch before mutating any identity/position mapping.
  const proposed=new Map<number,Candle>(),ids=new Map<number|string,number>();
  for(const candle of candles){this.validate(candle);const at=this.coordinate(candle),id=candleIdentity(candle),old=proposed.get(at)??this.byAxis.get(at),position=ids.get(id)??this.byId.get(id);
   if(old&&candleIdentity(old)!==id||position!==undefined&&position!==at)throw Error('Candle identity/ordinal conflict requires source reconciliation');
   const incoming=sourceCursor(candle),known=old&&sourceCursor(old);
   if(old&&incoming!==null&&known!==null&&known!==undefined&&(incoming<known||incoming===known&&old.closed&&!candle.closed)){if(candle.aggregationOrdinal!==undefined&&old.aggregationOrdinal!==candle.aggregationOrdinal)proposed.set(at,{...old,aggregationOrdinal:candle.aggregationOrdinal});ids.set(id,at);continue;}
   proposed.set(at,old&&candle.aggregationOrdinal===undefined&&old.aggregationOrdinal!==undefined?{...candle,aggregationOrdinal:old.aggregationOrdinal}:candle);ids.set(id,at);
  }
  if(this.kind==='event'){
   const keys=[...proposed.keys()].sort((a,b)=>a-b);
   for(let i=0;i<keys.length;i++){
    const at=keys[i]!,candle=proposed.get(at)!,index=lower(this.axis,at),after=this.axis[index]===at?index+1:index;
    const previous=Math.max(this.axis[index-1]??-Infinity,keys[i-1]??-Infinity),next=Math.min(this.axis[after]??Infinity,keys[i+1]??Infinity);
    const before=proposed.get(previous)??this.byAxis.get(previous),following=proposed.get(next)??this.byAxis.get(next);
    if(before&&before.aggregationCloseMs!>candle.t||following&&candle.aggregationCloseMs!>following.t)throw Error('Event candle observations are out of order');
   }
  }
  for(const [at,candle]of proposed){if(!this.byAxis.has(at))this.axis.splice(lower(this.axis,at),0,at);this.byAxis.set(at,{...candle});if(this.kind==='event')this.byId.set(candleIdentity(candle),at);}
  const remove=this.axis.splice(0,Math.max(0,this.axis.length-this.limit));for(const at of remove){this.byId.delete(candleIdentity(this.byAxis.get(at)!));this.byAxis.delete(at);}
 }
 at(coordinate:number):Candle|null {const candle=this.byAxis.get(coordinate);return candle?{...candle}:null;}
 forIdentity(id:number|string):Candle|null {
  if(this.kind==='time'){
   const candle=typeof id==='number'?this.at(id/1000):null;
   return candle?.t===id?candle:null;
  }
  const at=this.byId.get(id);return at===undefined?null:this.at(at);}
 /** Crosshairs snap to the actual selected candle, never interpolated wall time. */
 realTime(coordinate:number,edge:'open'|'close'='open'):number|null {
  if(this.kind==='time')return Number.isFinite(coordinate)?coordinate*1000:null;
  const candle=this.byAxis.get(Math.round(coordinate));return candle?(edge==='close'?candle.aggregationCloseMs!:candle.t):null;
 }
 /** Map a real timestamp to a known logical coordinate. Timestamp ties can be
  * selected explicitly; drawings should retain candle IDs when unambiguous
  * reconstruction from a timestamp alone is impossible.
  */
 atTime(timeMs:number,tie:'first'|'last'='last'):number|null {
  if(!Number.isFinite(timeMs))return null;if(this.kind==='time')return timeMs/1000;
  const keys=this.axis;let lo=0,hi=keys.length;
  while(lo<hi){const mid=(lo+hi)>>>1,candle=this.byAxis.get(keys[mid]!)!;if(candle.t<timeMs||tie==='last'&&candle.t===timeMs)lo=mid+1;else hi=mid;}
  if(tie==='first'&&lo<keys.length&&this.byAxis.get(keys[lo]!)!.t===timeMs)return keys[lo]!;
  const at=keys[lo-1];if(at===undefined)return null;const candle=this.byAxis.get(at)!;
  return timeMs<=candle.aggregationCloseMs!?at:null;
 }
 /** Inclusive observation envelope of loaded visible candles, not a guessed
  * event duration. A one-millisecond query envelope includes timestamp ties.
  */
 observedRange(fromCoordinate:number,toCoordinate:number):{from:number;to:number}|null {
  if(!this.axis.length||!Number.isFinite(fromCoordinate)||!Number.isFinite(toCoordinate)||fromCoordinate>toCoordinate)return null;
  const lo=Math.max(0,Math.min(this.axis.length-1,lower(this.axis,Math.floor(fromCoordinate)))),hi=Math.max(lo,Math.min(this.axis.length-1,lower(this.axis,Math.ceil(toCoordinate))));
  const first=this.byAxis.get(this.axis[lo]!)!,last=this.byAxis.get(this.axis[hi]!)!;
  return {from:first.t,to:(last.aggregationCloseMs??last.t)+1};
 }
 observedExecutions(fromCoordinate:number,toCoordinate:number):{fromFirstExecution:string;toLastExecution:string}|null {
  if(this.kind!=='event'||!this.axis.length||!Number.isFinite(fromCoordinate)||!Number.isFinite(toCoordinate)||fromCoordinate>toCoordinate)return null;
  const lo=Math.max(0,Math.min(this.axis.length-1,lower(this.axis,Math.floor(fromCoordinate)))),hi=Math.max(lo,Math.min(this.axis.length-1,lower(this.axis,Math.ceil(toCoordinate)))),first=this.byAxis.get(this.axis[lo]!)!,last=this.byAxis.get(this.axis[hi]!)!;
  return first.aggregationFirstExecution&&last.aggregationLastExecution?{fromFirstExecution:first.aggregationFirstExecution,toLastExecution:last.aggregationLastExecution}:null;
 }
 snapshot(){return this.axis.map(at=>({...this.byAxis.get(at)!}));}
 get first(){return this.at(this.axis[0]??NaN);}
 get last(){return this.at(this.axis.at(-1)??NaN);}
 get size(){return this.axis.length;}
 clear(){this.byAxis.clear();this.byId.clear();this.axis=[];}
}
