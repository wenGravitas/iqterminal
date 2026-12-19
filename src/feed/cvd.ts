import { plotLineStyle, type PlotLineStyle } from '../chart/line-style';
import { type ConnectionKey } from './protocol';
import {cvdAdd,cvdDecimal} from './cvd-exact-decimal';
import {validListing,type Listing} from '../market-identity';
import {nativeTickerEligible} from '../ticker/model';
export const CVD_ID='native.multi-venue-cvd', CVD_STEP=60000, CVD_MAX_POINTS=10082;
export const CVD_SOURCES=['binance:spot','binance:perpetual','bybit:perpetual'] as const;
export type CvdSource=typeof CVD_SOURCES[number];
export type CvdDisplaySource=CvdSource|`lighter:${string}`;
export function nativeCvdSourceId(value:unknown):value is `lighter:${string}`{return typeof value==='string'&&/^lighter:(?:spot:(?:0|[1-9]\d*):|perpetual:(?:0|[1-9]\d*):USDC)$/.test(value)&&Number.isSafeInteger(Number(value.split(':')[2]));}
/** Saved group membership is a display identity, never authorization to connect. */
export function cvdMarketMembers(value:unknown):ConnectionKey[]{return [...compatibleCvdSources(value),...(Array.isArray(value)?[...new Set(value.filter(nativeCvdSourceId))].slice(0,3):[])] as ConnectionKey[];}
export function nativeCvdInstruments(value:unknown):Listing[]{return Array.isArray(value)?value.filter((m):m is Listing=>validListing(m)&&nativeTickerEligible({...m,status:'active'})).filter((m,i,all)=>all.findIndex(other=>other.id===m.id)===i).slice(0,3).map(m=>({...m})):[];}
export type CvdAnchor='daily'|'weekly'|'continuous'|'custom';
export interface CvdGroup {id:string;name:string;markets:ConnectionKey[];revision:number}
export interface CvdSettings {
  nativeInstruments?:Listing[];
  sources:CvdSource[]; groups:CvdGroup[]; mode:'venues'|'aggregations'; hidden:string[];
  anchor:CvdAnchor; origin:number; custom:number; units:'btc'|'usdt';
  lineStyle:PlotLineStyle; lineStyles?:Record<string,PlotLineStyle>; lineWidths?:Record<string,number>; colors:Record<string,string>; totalWidth:number; componentWidth:number; paneWeight:number;
}
export function cvdIncluded(s:Pick<CvdSettings,'sources'|'nativeInstruments'>):CvdDisplaySource[]{return [...s.sources,...(s.nativeInstruments??[]).map(m=>m.id as CvdDisplaySource)];}
export function cvdUnit(s:Pick<CvdSettings,'sources'|'nativeInstruments'>,dimension:'btc'|'usdt',ids:readonly string[]=cvdIncluded(s)){
 const units=new Set(ids.map(id=>{const m=s.nativeInstruments?.find(m=>m.id===id);return m?(dimension==='btc'?m.base:m.quote):CVD_SOURCES.includes(id as CvdSource)?dimension==='btc'?'BTC':'USDT':undefined;}));
 return units.size===1?[...units][0]:undefined;
}
export function cvdDisplaySourceLabel(id:string,s:Pick<CvdSettings,'nativeInstruments'>){const m=s.nativeInstruments?.find(m=>m.id===id);return m?`LIT[${m.product==='spot'?'S':'P'}] ${m.base}/${m.quote}`:cvdSourceLabel(id);}
export const cvdSourceLabel=(id:string)=>id==='binance:spot'?'BN[S] BTCUSDT':id==='binance:perpetual'?'BN[P] BTCUSDT':id==='bybit:perpetual'?'BY[P] BTCUSDT':id;
export function compatibleCvdSources(raw:unknown):CvdSource[]{return Array.isArray(raw)?CVD_SOURCES.filter(id=>raw.includes(id)):[];}
export function cvdSettings(raw:unknown, now=Date.now()):CvdSettings {
  const v=raw&&typeof raw==='object'?raw as Record<string,any>:{};
  const time=(x:unknown,fallback:number)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=8640000000000000?x:fallback;
  const origin=time(v.origin,Math.ceil((now-7*86400000)/CVD_STEP)*CVD_STEP);
  const colors=Object.fromEntries(Object.entries(v.colors&&typeof v.colors==='object'?v.colors:{}).filter(([key,value])=>key.length<100&&typeof value==='string'&&/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)).slice(0,32)) as Record<string,string>;
  const groups:CvdGroup[]=Array.isArray(v.groups)?v.groups.slice(0,16).filter((g:any)=>g&&typeof g.id==='string'&&/^[\w-]{1,80}$/.test(g.id)&&typeof g.name==='string').map((g:any)=>({id:g.id,name:g.name.slice(0,60),markets:cvdMarketMembers(g.markets),revision:time(g.revision,1)})):[];
  return {...(Object.hasOwn(v,'nativeInstruments')?{nativeInstruments:nativeCvdInstruments(v.nativeInstruments)}:{}),sources:Object.hasOwn(v,'sources')?compatibleCvdSources(v.sources):Object.hasOwn(v,'nativeInstruments')?[]:['binance:spot','binance:perpetual'],groups,mode:v.mode==='aggregations'?'aggregations':'venues',
    hidden:Array.isArray(v.hidden)?[...new Set(v.hidden.filter((s:any)=>typeof s==='string'&&s.length<100))].slice(0,32) as string[]:[],
    anchor:['weekly','continuous','custom'].includes(v.anchor)?v.anchor:'daily',origin,custom:time(v.custom,origin),units:v.units==='usdt'?'usdt':'btc',colors,lineStyle:plotLineStyle(v.lineStyle),
    ...(v.lineStyles&&typeof v.lineStyles==='object'?{lineStyles:Object.fromEntries(Object.entries(v.lineStyles).filter(([k])=>k.length<100).slice(0,32).map(([k,s])=>[k,plotLineStyle(s)]))}:{}),
    ...(v.lineWidths&&typeof v.lineWidths==='object'?{lineWidths:Object.fromEntries(Object.entries(v.lineWidths).filter(([k,w])=>k.length<100&&typeof w==='number'&&Number.isFinite(w)&&w>=1&&w<=4).slice(0,32)) as Record<string,number>}:{}),
    totalWidth:typeof v.totalWidth==='number'&&Number.isFinite(v.totalWidth)?Math.max(2,Math.min(4,v.totalWidth)):2,componentWidth:typeof v.componentWidth==='number'&&Number.isFinite(v.componentWidth)?Math.max(1,Math.min(2,v.componentWidth)):1,paneWeight:typeof v.paneWeight==='number'&&Number.isFinite(v.paneWeight)?Math.max(.08,Math.min(3,v.paneWeight)):.28};
}
export function cvdAnchorAt(time:number,s:Pick<CvdSettings,'anchor'|'origin'|'custom'>){
  if(s.anchor==='continuous')return Math.ceil(s.origin/CVD_STEP)*CVD_STEP;
  if(s.anchor==='custom')return Math.ceil(s.custom/CVD_STEP)*CVD_STEP;
  const day=Math.floor(time/86400000)*86400000;
  return s.anchor==='daily'?day:day-((new Date(day).getUTCDay()+6)%7)*86400000;
}
export interface CvdBucket {time:number;base:number;quote:number;revision:number;baseText?:string;quoteText?:string}
export interface CvdCoverage {from:number;to:number;gaps:{from:number;to:number;reason?:string}[]}
export interface CvdPayload {version:1;source:string;stepMs:number;from:number;to:number;revision:number;snapshot:boolean;watermark:number;baseUnit:'BTC';quoteUnit:'USDT';buckets:CvdBucket[];coverage:CvdCoverage;status:'live'|'stale'|'awaiting'|'unavailable';asOf:number;message?:string}
/** Arithmetic input after source-specific validation, not an accepted-history envelope. */
export type CvdCalculationInput=Pick<CvdPayload,'from'|'to'|'buckets'|'coverage'|'snapshot'|'asOf'>;
export interface CvdPoint {time:number;period:number;base:number;quote:number;baseText?:string;quoteText?:string;observed:boolean;available:boolean;partial:boolean;reset:boolean}
export interface CvdSeries {source:CvdDisplaySource;instrument?:Listing;points:CvdPoint[];snapshot:boolean;removeBefore:number;coverage:CvdCoverage;status:CvdPayload['status'];message:string;asOf:number;stepMs?:number}
export interface CvdRequest {sources:CvdSource[];nativeInstruments?:Listing[];anchor:CvdAnchor;origin:number;custom:number}
export type CvdEvent={type:'cvd-batch';ids:string[];generation:number;batchId:number;series:CvdSeries[]};
export function validateCvdPayload(value:any, source:CvdSource):CvdPayload {
  if(value?.version!==1||value.source!==`${source}:BTCUSDT`||value.stepMs!==CVD_STEP||value.baseUnit!=='BTC'||value.quoteUnit!=='USDT'
    ||!Array.isArray(value.buckets)||value.buckets.length>CVD_MAX_POINTS||!Number.isSafeInteger(value.revision)||!Number.isSafeInteger(value.watermark)
    ||!Number.isSafeInteger(value.from)||value.from%CVD_STEP||!Number.isSafeInteger(value.to)||value.to<=value.from||value.to-value.from>(CVD_MAX_POINTS*CVD_STEP)
    ||!['live','stale','awaiting','unavailable'].includes(value.status)||typeof value.snapshot!=='boolean'||!Number.isFinite(value.asOf)
    ||!Number.isFinite(value.coverage?.from)||!Number.isFinite(value.coverage?.to)||!Array.isArray(value.coverage?.gaps)||value.coverage.gaps.length>1024)throw Error('Invalid signed execution history');
  const seen=new Set<number>();
  for(const b of value.buckets){if(!Number.isSafeInteger(b.time)||b.time%CVD_STEP||b.time<value.from||b.time>=value.to||seen.has(b.time)||![b.base,b.quote].every(Number.isFinite)||!Number.isSafeInteger(b.revision)||b.revision>value.revision)throw Error('Invalid/duplicate CVD bucket');seen.add(b.time);}
  for(const gap of value.coverage.gaps)if(![gap.from,gap.to].every(Number.isFinite)||gap.from>=gap.to)throw Error('Invalid execution coverage');
  return value;
}
/** Replacement deltas -> cumulative suffix. Prefix checkpoints survive pruning; no UI state/viewport input. */
export class CvdCalculation {
  private buckets=new Map<number,CvdBucket>();private points:CvdPoint[]=[];
  private sorted:CvdBucket[]=[];private orderDirty=false;
  private prefix?:CvdPoint;private coverageKey='';private confirmedTo=0;private request:CvdRequest;
  private undo?:Map<number,CvdBucket|undefined>;
  private readonly exact:boolean;
  constructor(request:CvdRequest,exact=false){this.request=request;this.exact=exact;}
  apply(payload:CvdPayload):CvdSeries['points'];
  apply(payload:CvdCalculationInput):CvdSeries['points'];
  apply(payload:CvdCalculationInput):CvdSeries['points'] {
    if(!this.exact)return this.applyInput(payload);
    if(!Number.isSafeInteger(payload.from)||payload.from<0||!Number.isSafeInteger(payload.to)||payload.to<=payload.from||payload.to-payload.from>CVD_MAX_POINTS*CVD_STEP
      ||!Number.isSafeInteger(payload.asOf)||payload.asOf<0||payload.buckets.length>CVD_MAX_POINTS||payload.coverage.gaps.length>1024
      ||![payload.coverage.from,payload.coverage.to].every(t=>Number.isSafeInteger(t)&&t>=0)||payload.coverage.from>payload.coverage.to)throw Error('Invalid exact CVD calculation window');
    const seen=new Set<number>();
    for(const b of payload.buckets){
      if(!Number.isSafeInteger(b.time)||b.time%CVD_STEP||b.time<payload.from||b.time>=payload.to||seen.has(b.time)||!Number.isSafeInteger(b.revision)||b.revision<0
        ||![b.base,b.quote].every(Number.isFinite)||typeof b.baseText!=='string'||typeof b.quoteText!=='string'
        ||Number(cvdDecimal(b.baseText))!==b.base||Number(cvdDecimal(b.quoteText))!==b.quote)throw Error('Invalid exact CVD contribution');
      seen.add(b.time);
    }
    for(const gap of payload.coverage.gaps)if(![gap.from,gap.to].every(t=>Number.isSafeInteger(t)&&t>=0)||gap.from>=gap.to)throw Error('Invalid exact CVD gap');
    const before={points:this.points,sorted:this.sorted,prefix:this.prefix,coverageKey:this.coverageKey,confirmedTo:this.confirmedTo,orderDirty:this.orderDirty};
    const undo=new Map<number,CvdBucket|undefined>();this.undo=undo;
    try{return this.applyInput(payload);}catch(error){
      for(const [time,bar] of undo)if(bar)this.buckets.set(time,bar);else this.buckets.delete(time);
      Object.assign(this,before);throw error;
    }finally{this.undo=undefined;}
  }
  private remember(time:number){if(this.undo&&!this.undo.has(time))this.undo.set(time,this.buckets.get(time));}
  private applyInput(payload:CvdCalculationInput):CvdSeries['points'] {
    let first=Infinity;
    if(this.prefix&&payload.from<this.prefix.time)this.prefix=undefined;
    const key=JSON.stringify([Math.ceil(payload.coverage.from/CVD_STEP)*CVD_STEP,payload.coverage.gaps]);
    if(key!==this.coverageKey){first=payload.from;this.coverageKey=key;}
    else if(payload.coverage.to!==this.confirmedTo)first=Math.floor(Math.min(this.confirmedTo||payload.coverage.to,payload.coverage.to)/CVD_STEP)*CVD_STEP;
    this.confirmedTo=payload.coverage.to;
    if(payload.snapshot){
      const incoming=new Set(payload.buckets.map(b=>b.time));
      for(const [time]of this.buckets)if(time>=payload.from&&!incoming.has(time)){this.remember(time);this.buckets.delete(time);this.orderDirty=true;first=Math.min(first,time);}
    }
    for(const b of payload.buckets){const old=this.buckets.get(b.time);if(!old||(payload.snapshot||b.revision>=old.revision)&&(b.base!==old.base||b.quote!==old.quote||b.revision!==old.revision||this.exact&&(b.baseText!==old.baseText||b.quoteText!==old.quoteText))){if(!old)this.orderDirty=true;this.remember(b.time);this.buckets.set(b.time,this.exact?{...b}:b);first=Math.min(first,b.time);}}
    for(const point of this.points)if(point.time-CVD_STEP<payload.from)this.prefix=point;
    for(const time of this.buckets.keys())if(time<payload.from){this.remember(time);this.buckets.delete(time);this.orderDirty=true;}
    this.points=this.points.filter(point=>point.time-CVD_STEP>=payload.from);
    if(first===Infinity)return [];
    if(this.orderDirty){this.sorted=[...this.buckets.values()].sort((a,b)=>a.time-b.time);this.orderDirty=false;}
    // Binary-search the corrected suffix; the unchanged cumulative prefix is reused.
    let lo=0,hi=this.points.length;while(lo<hi){const mid=(lo+hi)>>>1;if(this.points[mid]!.time-CVD_STEP<first)lo=mid+1;else hi=mid;}
    const next:CvdPoint[]=this.points.slice(0,lo);let previous=next.at(-1)??this.prefix;
    let left=0,right=this.sorted.length;while(left<right){const mid=(left+right)>>>1;if(this.sorted[mid]!.time<first)left=mid+1;else right=mid;}
    for(let index=left;index<this.sorted.length;index++) {
      const b=this.buckets.get(this.sorted[index]!.time)!;
      const anchor=cvdAnchorAt(b.time,this.request);
      if(b.time<anchor)continue;
      const same=previous?.period===anchor;
      const start=Math.max(b.time,payload.coverage.from), end=Math.min(b.time+CVD_STEP,payload.coverage.to);
      const gap=payload.coverage.gaps.some(g=>g.from<b.time+CVD_STEP&&g.to>b.time);
      const observed=start<end&&!gap;
      const full=b.time>=payload.coverage.from&&b.time+CVD_STEP<=payload.coverage.to&&!gap;
      const contiguous=same&&previous!.time===b.time;
      const reset=!same;
      // A live forming bucket is provisional, not proof of missing past flow.
      const forming=b.time<=payload.asOf&&payload.asOf<b.time+CVD_STEP;
      const partial=(same?previous!.partial:false)||(!same&&b.time!==anchor)||b.time<payload.coverage.from||gap||(!full&&!forming)||(same&&!contiguous);
      const baseText=this.exact?cvdAdd(same?previous!.baseText!:'0',b.baseText!):undefined,quoteText=this.exact?cvdAdd(same?previous!.quoteText!:'0',b.quoteText!):undefined;
      const point:CvdPoint={time:b.time+CVD_STEP,period:anchor,base:baseText===undefined?(same?previous!.base:0)+b.base:Number(baseText),quote:quoteText===undefined?(same?previous!.quote:0)+b.quote:Number(quoteText),
        observed,available:(same?previous!.available:false)||observed||b.base!==0||b.quote!==0,partial,reset,...(this.exact?{baseText,quoteText}:{})};
      next.push(point);previous=point;
    }
    this.points=next;
    return next.slice(lo);
  }
  snapshot(){return this.points;}
}
type CvdValues=ReadonlyMap<string,{value:number;text?:string;observed:boolean;partial:boolean}>;
/** Resolve membership once per projection. Never count overlapping members
 * twice or use line visibility to decide which sources contribute. */
export function cvdTotalsPlan(sources:readonly string[],groups:readonly CvdGroup[]){
  const included=new Set(sources);
  const plans=groups.map(g=>({
    id:g.id,name:g.name,filtered:g.markets.some(id=>!included.has(id)),
    members:new Set(g.markets.filter(id=>included.has(id))),
  }));
  function sum(ids:ReadonlySet<string>,values:CvdValues){
    let value=0,text='0',exact=true,available=false,partial=false;
    for(const id of ids){
      const p=values.get(id);
      if(!p){partial=true;continue;}
      value+=p.value;
      if(p.text!==undefined)text=cvdAdd(text,p.text);else exact=false;
      available=true;partial||=p.partial||!p.observed;
    }
    return {value:available?(exact?Number(text):value):null,partial};
  }
  return (values:CvdValues)=>({total:sum(included,values),groups:plans.map(g=>({
    id:g.id,name:g.name,filtered:g.filtered,...sum(g.members,values)
  }))});
}
export function cvdValues(sources:readonly string[],values:CvdValues,groups:readonly CvdGroup[]){
  return cvdTotalsPlan(sources,groups)(values);
}
export const cvdDefaultColor=(id:string)=>id==='binance:spot'?'#c39b58':id==='binance:perpetual'?'#719aca': ['#a68bc2','#72ac9a','#cc8972','#c1a5b9','#a4b575','#b5a16f'][[...id].reduce((a,c)=>(a*31+c.charCodeAt(0))%997,0)%6]!;
