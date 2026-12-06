import {Decimal} from 'decimal.js';
import type {AggregationUtcDay,AggregationSourceTotals} from './session-statistics';
import {sessionDecimal} from './session-statistics';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN}),DAY=86400000;
export const VWAP_SOURCES=['hlc3','hl2','close'] as const;
export type VwapSource=typeof VWAP_SOURCES[number];
export interface VwapMoment {weight:string;mean:string;m2:string}
export interface VwapClock {aboveMs:number;belowMs:number;neutralMs:number}
type Modes<T>={hlc3:T;hl2:T;close:T};
export interface VwapSegment {candleId:string;openTimeMs:number;bucketEndMs:number|null;part:AggregationUtcDay}
export interface VwapSession {day:number;partial:boolean;high:string;low:string;trades:number;firstTimeMs:number;lastTimeMs:number;firstExecution:string;lastExecution:string;moments:Modes<VwapMoment>;clock:Modes<VwapClock>}
export interface VwapEndpoint {segment:VwapSegment;session:VwapSession;supportFromMs:number;supportToMs:number}
export interface NakedSessionVwap {id:string;day:number;source:VwapSource;timeMs:number;availableAtMs:number;lastExecution:string;value:string}
export interface SessionVwapState {version:1;anchorFrom:number;session:VwapSession|null;active:VwapSegment|null;parts:VwapEndpoint[];naked:NakedSessionVwap[];nakedDropped:number}
export interface SessionVwapSnapshot {version:1;anchorFrom:number;asOfMs:number;session:VwapSession|null;latest:VwapEndpoint|null;naked:NakedSessionVwap[];nakedDropped:number}
export const SESSION_VWAP_LIMITS=Object.freeze({parts:18000,naked:512});
/** Transport object order has no financial meaning. Depth is independently
 * bounded even for direct, non-JSON checkpoint callers. */
export function sameVwapData(a:unknown,b:unknown,depth=0):boolean {if(a===b)return true;if(depth>=8||!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&sameVwapData((a as any)[key],(b as any)[key],depth+1));}
const modes=<T>(factory:()=>T):Modes<T>=>({hlc3:factory(),hl2:factory(),close:factory()});
const emptyMoment=():VwapMoment=>({weight:'0',mean:'0',m2:'0'});
const emptyClock=():VwapClock=>({aboveMs:0,belowMs:0,neutralMs:0});
export function mergeVwapMoment(state:VwapMoment,volume:string,price:string):VwapMoment {
 const v=new Exact(volume),p=new Exact(price),prior=new Exact(state.weight);if(v.isZero())return {...state};
 const weight=prior.add(v),delta=p.sub(state.mean),mean=prior.isZero()?p:new Exact(state.mean).add(v.div(weight).mul(delta));
 const m2=prior.isZero()?new Exact(0):new Exact(state.m2).add(v.mul(delta).mul(p.sub(mean)));
 return {weight:weight.toString(),mean:mean.toString(),m2:Exact.max(0,m2).toString()};
}
export function vwapSegmentPrice(part:Pick<AggregationUtcDay,'high'|'low'|'close'>,source:VwapSource){return source==='close'?part.close:source==='hl2'?new Exact(part.high).add(part.low).div(2).toString():new Exact(part.high).add(part.low).add(part.close).div(3).toString();}
function endpoint(session:VwapSession,segment:VwapSegment,anchor:number,through:number):VwapEndpoint {
 const part=segment.part,from=Math.max(anchor,part.day,segment.openTimeMs),to=Math.max(from,Math.min(through,part.day+DAY,segment.bucketEndMs??Infinity));
 const next=structuredClone(session);
 for(const source of VWAP_SOURCES){const moment=mergeVwapMoment(session.moments[source],part.volume,vwapSegmentPrice(part,source));next.moments[source]=moment;
  const delta=new Exact(part.close).sub(moment.mean),side=delta.isZero()?'neutralMs':delta.gt(0)?'aboveMs':'belowMs';next.clock[source][side]+=to-from;
 }
 return {segment:structuredClone(segment),session:next,supportFromMs:from,supportToMs:to};
}
function candidates(anchor:number,session:VwapSession):NakedSessionVwap[]{return session.partial?[]:VWAP_SOURCES.filter(source=>new Exact(session.moments[source].weight).gt(0)).map(source=>({id:JSON.stringify([anchor,session.day,source]),day:session.day,source,timeMs:session.lastTimeMs,availableAtMs:session.day+DAY,lastExecution:session.lastExecution,value:session.moments[source].mean}));}
/** Pure projection of an already validated immutable source checkpoint. It
 * adds elapsed support only through the owner's verified observation cut. */
export function projectVwapCandle(state:SessionVwapState,through:number){const result=structuredClone(state.parts);if(state.active&&state.session)result.push(endpoint(state.session,state.active,state.anchorFrom,through));return result;}
export function projectSessionVwap(state:SessionVwapState,through:number):SessionVwapSnapshot {
 const anchor=state.anchorFrom;if(!Number.isSafeInteger(through)||through<Math.max(anchor,state.session?.lastTimeMs??anchor))throw Error('Invalid session VWAP observed horizon');
 const latest=state.active&&state.session?endpoint(state.session,state.active,anchor,through):null,session=latest?.session??state.session,naked=[...state.naked];if(session&&through>=session.day+DAY)naked.push(...candidates(anchor,session));
 const dropped=Math.max(0,naked.length-SESSION_VWAP_LIMITS.naked);
 return {version:1,anchorFrom:anchor,asOfMs:through,session:session?structuredClone(session):null,latest,naked:structuredClone(naked.slice(-SESSION_VWAP_LIMITS.naked)),nakedDropped:state.nakedDropped+dropped};
}
/** Selected-candle prices clipped to actual UTC days. Committed moments and
 * the provisional segment are separate, including after current:null closure. */
export class SessionVwapReducer {
 private state:SessionVwapState;
 private nakedSorted:Array<{price:Decimal;id:string}>=[];
 constructor(readonly anchorFrom:number){if(!Number.isSafeInteger(anchorFrom)||anchorFrom<0)throw Error('Invalid session VWAP anchor');this.state={version:1,anchorFrom,session:null,active:null,parts:[],naked:[],nakedDropped:0};}
 private candidates(session:VwapSession){return candidates(this.anchorFrom,session);}
 private boundedNaked(values:NakedSessionVwap[]){if(values.length>SESSION_VWAP_LIMITS.naked){this.state.nakedDropped+=values.length-SESSION_VWAP_LIMITS.naked;values=values.slice(-SESSION_VWAP_LIMITS.naked);}return values;}
 private indexNaked(){this.nakedSorted=this.state.naked.map(level=>({price:new Exact(level.value),id:level.id})).sort((a,b)=>a.price.cmp(b.price));}
 private touch(low:string,high:string){
  const minimum=new Exact(low),maximum=new Exact(high),values=this.nakedSorted;let lo=0,hi=values.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(values[mid]!.price.lt(minimum))lo=mid+1;else hi=mid;}const first=lo;
  hi=values.length;while(lo<hi){const mid=(lo+hi)>>>1;if(values[mid]!.price.lte(maximum))lo=mid+1;else hi=mid;}
  if(lo===first)return;const ids=new Set(values.splice(first,lo-first).map(level=>level.id));this.state.naked=this.state.naked.filter(level=>!ids.has(level.id));
 }
 private commit(through:number){const {active,session}=this.state;if(!active||!session)return;
  const point=endpoint(session,active,this.anchorFrom,through);this.state.session=point.session;this.state.parts.push(point);this.state.active=null;
 }
 observe(part:AggregationUtcDay,candle:{id:string;openTimeMs:number;bucketEndMs:number|null}){
  if(part.firstTimeMs<this.anchorFrom)throw Error('Session VWAP execution predates source coverage');
  const active=this.state.active;
  if(active&&(active.candleId!==candle.id||active.part.day!==part.day))this.commit(Math.min(active.part.day+DAY,active.bucketEndMs??part.lastTimeMs,part.lastTimeMs));
  let session=this.state.session;
  if(!session||session.day!==part.day){
   if(session){this.state.naked=this.boundedNaked([...this.state.naked,...this.candidates(session)]);this.indexNaked();}
   session={day:part.day,partial:this.anchorFrom>part.day,high:part.high,low:part.low,trades:0,firstTimeMs:part.firstTimeMs,lastTimeMs:part.lastTimeMs,firstExecution:part.firstExecution,lastExecution:part.lastExecution,moments:modes(emptyMoment),clock:modes(emptyClock)};this.state.session=session;
  }
  // The received part replaces its cumulative OHLCV; source counters count only
  // newly observed records, not each repeated provisional snapshot.
  const previous=this.state.active?.part,added=part.trades-(previous?.trades??0);
  session.trades+=added;session.high=Exact.max(session.high,part.high).toString();session.low=Exact.min(session.low,part.low).toString();session.lastTimeMs=part.lastTimeMs;session.lastExecution=part.lastExecution;
  this.state.active={candleId:candle.id,openTimeMs:candle.openTimeMs,bucketEndMs:candle.bucketEndMs,part:{...part}};
  this.touch(part.low,part.high);
 }
 closeCandle(through:number){this.commit(through);this.state.parts=[];}
 candleSnapshot(through:number){return projectVwapCandle(this.state,through);}
 snapshot(through:number){return projectSessionVwap(this.state,through);}
 checkpoint(){return structuredClone(this.state);}
 restore(value:unknown,source:AggregationSourceTotals,current:VwapCurrent|null,time:number){const state=validateSessionVwapState(value,this.anchorFrom,source,current,time);this.state=structuredClone(state);this.indexNaked();}
}

function fields(value:unknown,names:string):asserts value is Record<string,any>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!==names)throw Error('Invalid session VWAP fields');}
function integer(value:unknown,min=0){if(!Number.isSafeInteger(value)||Number(value)<min)throw Error('Invalid session VWAP time/count');return Number(value);}
function id(value:unknown){if(typeof value!=='string'||!value.length||value.length>2048)throw Error('Invalid session VWAP identity');return value;}
export function validateVwapSession(value:unknown,anchor:number,source?:AggregationSourceTotals):asserts value is VwapSession {
 fields(value,'clock,day,firstExecution,firstTimeMs,high,lastExecution,lastTimeMs,low,moments,partial,trades');
 const day=integer(value.day),first=integer(value.firstTimeMs),last=integer(value.lastTimeMs),high=sessionDecimal(value.high,0),low=sessionDecimal(value.low,0);integer(value.trades,1);id(value.firstExecution);id(value.lastExecution);
 if(day%DAY||first<Math.max(day,anchor)||last<first||last>=day+DAY||low.lte(0)||high.lt(low)||value.partial!==(anchor>day))throw Error('Invalid session VWAP coverage');
 fields(value.moments,'close,hl2,hlc3');fields(value.clock,'close,hl2,hlc3');
 let weight:string|undefined;
 for(const sourceMode of VWAP_SOURCES){const moment=value.moments[sourceMode],clock=value.clock[sourceMode];fields(moment,'m2,mean,weight');fields(clock,'aboveMs,belowMs,neutralMs');
  const w=sessionDecimal(moment.weight,0),mean=sessionDecimal(moment.mean,0),m2=sessionDecimal(moment.m2,0);
  if(weight!==undefined&&weight!==moment.weight||w.isZero()&&(!mean.isZero()||!m2.isZero())||w.gt(0)&&(mean.lt(low)||mean.gt(high))||source&&w.gt(source.volume))throw Error('Invalid session VWAP moments');weight=moment.weight;
  const varianceBound=w.mul(high.sub(low).pow(2)).div(4),tolerance=Exact.max(1,varianceBound).mul('1e-60');if(m2.gt(varianceBound.add(tolerance)))throw Error('Impossible session VWAP deviation');
  const duration=integer(clock.aboveMs)+integer(clock.belowMs)+integer(clock.neutralMs);if(duration>DAY)throw Error('Invalid session VWAP duration');
 }
 if(source&&value.trades>source.trades)throw Error('Invalid session VWAP observation count');
}
export function validateVwapEndpoint(value:unknown,anchor:number,source?:AggregationSourceTotals):asserts value is VwapEndpoint {
 fields(value,'segment,session,supportFromMs,supportToMs');const segment=value.segment;fields(segment,'bucketEndMs,candleId,openTimeMs,part');id(segment.candleId);integer(segment.openTimeMs);if(segment.bucketEndMs!==null&&integer(segment.bucketEndMs,1)<=segment.openTimeMs)throw Error('Invalid VWAP candle window');
 validateVwapSession(value.session,anchor,source);const part=segment.part;
 if(!part||part.day!==value.session.day||part.lastTimeMs!==value.session.lastTimeMs||part.lastExecution!==value.session.lastExecution)throw Error('VWAP endpoint execution mismatch');
 const from=integer(value.supportFromMs),to=integer(value.supportToMs);
 if(from!==Math.max(anchor,part.day,segment.openTimeMs)||to<from||to>Math.min(part.day+DAY,segment.bucketEndMs??Infinity)||to<part.lastTimeMs)throw Error('Invalid VWAP elapsed support');
 for(const mode of VWAP_SOURCES){if(new Exact(value.session.moments[mode].weight).lt(part.volume))throw Error('VWAP prefix omits candle volume');const clock=value.session.clock[mode];if(clock.aboveMs+clock.belowMs+clock.neutralMs>to-Math.max(anchor,part.day))throw Error('VWAP clock exceeds observed support');}
}
/** Same-day continuation is defined only for the same source/aggregation/
 * canonical anchor. These moments have no CVD-style scalar-offset bridge. */
export function validateVwapContinuation(point:VwapEndpoint,previous?:VwapSession){
 const {session,segment}=point,part=segment.part,prior=previous?.day===part.day?previous:undefined;
 if(prior&&(session.firstExecution!==prior.firstExecution||session.firstTimeMs!==prior.firstTimeMs||session.trades!==prior.trades+part.trades||session.high!==Exact.max(prior.high,part.high).toString()||session.low!==Exact.min(prior.low,part.low).toString()))throw Error('VWAP session sequence mismatch');
 if(!prior&&(session.firstExecution!==part.firstExecution||session.firstTimeMs!==part.firstTimeMs||session.trades!==part.trades||session.high!==part.high||session.low!==part.low))throw Error('VWAP new session includes unknown executions');
 for(const mode of VWAP_SOURCES){const moment=mergeVwapMoment(prior?.moments[mode]??emptyMoment(),part.volume,vwapSegmentPrice(part,mode));
  if(!sameVwapData(moment,session.moments[mode]))throw Error('VWAP moment sequence mismatch');
  const clock={...(prior?.clock[mode]??emptyClock())},delta=new Exact(part.close).sub(moment.mean),side=delta.isZero()?'neutralMs':delta.gt(0)?'aboveMs':'belowMs';clock[side]+=point.supportToMs-point.supportFromMs;
  if(!sameVwapData(clock,session.clock[mode]))throw Error('VWAP elapsed sequence mismatch');
 }
}
export function validateSessionVwapSnapshot(value:unknown,anchor:number,through:number,source:AggregationSourceTotals,time:number):asserts value is SessionVwapSnapshot {
 fields(value,'anchorFrom,asOfMs,latest,naked,nakedDropped,session,version');if(value.version!==1||value.anchorFrom!==anchor||value.asOfMs!==through)throw Error('VWAP snapshot source horizon mismatch');integer(value.nakedDropped);validateNakedVwap(value.naked,anchor,through);
 if(value.session===null){if(source.trades||value.latest!==null||value.naked.length||value.nakedDropped)throw Error('Invalid empty VWAP snapshot');return;}
 validateVwapSession(value.session,anchor,source);if(value.session.lastTimeMs!==time||value.nakedDropped>source.trades*3)throw Error('VWAP snapshot cursor mismatch');
 if(value.latest!==null){validateVwapEndpoint(value.latest,anchor,source);if(!sameVwapData(value.latest.session,value.session)||value.latest.supportToMs!==Math.min(through,value.session.day+DAY,value.latest.segment.bucketEndMs??Infinity))throw Error('VWAP snapshot provisional mismatch');}
 for(const mode of VWAP_SOURCES){const weight=new Exact(value.session.moments[mode].weight),clock=value.session.clock[mode];if(weight.lte(0)||source.trades===value.session.trades&&!weight.eq(source.volume)||clock.aboveMs+clock.belowMs+clock.neutralMs>Math.min(through,value.session.day+DAY)-Math.max(anchor,value.session.day))throw Error('VWAP snapshot prefix mismatch');}
}
export function validateNakedVwap(value:unknown,anchor:number,through:number):asserts value is NakedSessionVwap[] {
 if(!Array.isArray(value)||value.length>SESSION_VWAP_LIMITS.naked)throw Error('VWAP naked level capacity');const ids=new Set<string>();let previous=-1;
 for(const level of value){fields(level,'availableAtMs,day,id,lastExecution,source,timeMs,value');integer(level.day);integer(level.timeMs);integer(level.availableAtMs);id(level.lastExecution);sessionDecimal(level.value,0);
  if(!VWAP_SOURCES.includes(level.source)||level.day%DAY||anchor>level.day||level.timeMs<level.day||level.timeMs>=level.day+DAY||level.availableAtMs!==level.day+DAY||level.availableAtMs>through||level.day<previous||level.id!==JSON.stringify([anchor,level.day,level.source])||ids.has(level.id)||new Exact(level.value).lte(0))throw Error('Invalid naked VWAP session');ids.add(level.id);previous=level.day;
 }
}
interface VwapCurrent {id:string;utcDays:AggregationUtcDay[];openTimeMs:number;bucketEndMs:number|null}
export function validateSessionVwapState(value:unknown,anchor:number,source:AggregationSourceTotals,current:VwapCurrent|null,time:number):SessionVwapState {
 fields(value,'active,anchorFrom,naked,nakedDropped,parts,session,version');if(value.version!==1||value.anchorFrom!==anchor)throw Error('Session VWAP anchor mismatch');integer(value.nakedDropped);validateNakedVwap(value.naked,anchor,Math.max(0,time));
 if(!Array.isArray(value.parts)||value.parts.length>SESSION_VWAP_LIMITS.parts)throw Error('Session VWAP part capacity');
 if(value.session===null){if(source.trades||value.active!==null||value.parts.length||value.naked.length||value.nakedDropped)throw Error('Invalid empty session VWAP state');return value as unknown as SessionVwapState;}
 validateVwapSession(value.session,anchor,source);if(value.session.lastTimeMs!==time)throw Error('Session VWAP source cursor mismatch');
 if(value.nakedDropped>source.trades*3)throw Error('Impossible naked VWAP retained scope');
 if(current){
  const parts=current.utcDays;if(value.parts.length!==parts.length-1||!value.active||value.active.candleId!==current.id||value.active.openTimeMs!==current.openTimeMs||value.active.bucketEndMs!==current.bucketEndMs||!sameVwapData(value.active.part,parts.at(-1)))throw Error('Session VWAP developing parts mismatch');
  fields(value.active,'bucketEndMs,candleId,openTimeMs,part');
  for(let i=0;i<value.parts.length;i++){const point=value.parts[i];validateVwapEndpoint(point,anchor,source);if(point.segment.candleId!==current.id||point.segment.openTimeMs!==current.openTimeMs||point.segment.bucketEndMs!==current.bucketEndMs||!sameVwapData(point.segment.part,parts[i]))throw Error('Session VWAP historical part mismatch');}
  const projected=endpoint(value.session,value.active as VwapSegment,anchor,time);validateVwapEndpoint(projected,anchor,source);
 }else if(value.active!==null||value.parts.length)throw Error('VWAP provisional state without a candle');
 const activeVolume=value.active?.part.volume??'0',activeTrades=value.active?.part.trades??0,clockEnd=value.active?Math.max(anchor,value.session.day,value.active.openTimeMs):time;
 if(value.session.trades<activeTrades)throw Error('Session VWAP segment count mismatch');
 for(const mode of VWAP_SOURCES){const moment=value.session.moments[mode],total=new Exact(moment.weight).add(activeVolume),clock=value.session.clock[mode];
  if(total.gt(source.volume)||source.trades===value.session.trades&&!total.eq(source.volume)||value.session.trades===activeTrades&&!new Exact(moment.weight).isZero()||value.session.trades>activeTrades&&new Exact(moment.weight).lte(0)||clock.aboveMs+clock.belowMs+clock.neutralMs>clockEnd-Math.max(anchor,value.session.day))throw Error('Session VWAP committed prefix mismatch');
 }
 return value as unknown as SessionVwapState;
}
