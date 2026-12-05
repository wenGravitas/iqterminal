/** Versioned wire contract. Display mode and footprint row grouping are independent. */
export type TimeUnit = 'second'|'minute'|'hour'|'day'|'week'|'month';
export type AggregationSpec =
 | {version:1;kind:'time';period:number;unit:TimeUnit}
 | {version:1;kind:'trend-reversal';continuation:string;reversal:string;distanceUnit:'ticks'|'price'};
const factors:Record<Exclude<TimeUnit,'month'>,number>={second:1000,minute:60000,hour:3600000,day:86400000,week:604800000};
function distance(value:unknown,ticks:boolean) {
 if(typeof value!=='string'||value.length>32||!/^\d+(?:\.\d+)?$/.test(value)||!Number.isFinite(Number(value))||Number(value)<=0)throw Error('Distance must be positive');
 if(ticks&&(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))))throw Error('Tick distance must be a positive integer');
 return value.replace(/^0+(?=\d)/,'').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
}
export function aggregationSpec(value:unknown):AggregationSpec {
 if(!value||typeof value!=='object')throw Error('Invalid aggregation');
 const v=value as Record<string,unknown>;
 if(v.version!==1)throw Error('Unsupported aggregation version');
 if(v.kind==='time'){
  if(!['second','minute','hour','day','week','month'].includes(String(v.unit))||!Number.isSafeInteger(v.period)||Number(v.period)<1||Number(v.period)>1000000)throw Error('Invalid time interval');
  return {version:1,kind:'time',period:Number(v.period),unit:v.unit as TimeUnit};
 }
 if(v.kind==='trend-reversal'&&(v.distanceUnit==='ticks'||v.distanceUnit==='price'))return {version:1,kind:v.kind,continuation:distance(v.continuation,v.distanceUnit==='ticks'),reversal:distance(v.reversal,v.distanceUnit==='ticks'),distanceUnit:v.distanceUnit};
 throw Error('Unsupported aggregation type');
}
/** Equivalent fixed durations share identities. Calendar months never become fixed days. */
export function aggregationKey(value:AggregationSpec) {
 const s=aggregationSpec(value);
 return s.kind==='time'?`agg:1:time:${s.unit==='month'?`${s.period}M`:s.period*factors[s.unit]+'ms'}`:`agg:1:trev:${s.distanceUnit}:${s.continuation}:${s.reversal}`;
}
export function timeBucket(spec:Extract<AggregationSpec,{kind:'time'}>,timeMs:number):{from:number;to:number} {
 if(!Number.isSafeInteger(timeMs)||timeMs<0)throw Error('Invalid execution time');
 const s=aggregationSpec(spec) as typeof spec;
 if(s.unit==='month'){
  const date=new Date(timeMs),index=(date.getUTCFullYear()-1970)*12+date.getUTCMonth(),start=Math.floor(index/s.period)*s.period;
  const boundary=(month:number)=>{const d=new Date(0);d.setUTCFullYear(1970+Math.floor(month/12),((month%12)+12)%12,1);return d.getTime();};
  const from=boundary(start),end=start+s.period,to=boundary(end);
  if(!Number.isFinite(from)||!Number.isFinite(to))throw Error('Calendar interval outside supported date range');
  return {from,to};
 }
 const width=s.period*factors[s.unit],anchor=s.unit==='week'?4*86400000:0;
 const from=Math.floor((timeMs-anchor)/width)*width+anchor;
 return {from,to:from+width};
}
export function legacyAggregation(interval:string):AggregationSpec {
 const m=/^([1-9]\d*)(s|m|h|d|w|M)$/.exec(interval);
 if(!m)throw Error('Invalid legacy interval');
 const aliases:Record<string,TimeUnit>={s:'second',m:'minute',h:'hour',d:'day',w:'week',M:'month'};
 const unit=aliases[m[2]!]!;
 return aggregationSpec({version:1,kind:'time',period:Number(m[1]),unit});
}
export function aggregationLabel(s:AggregationSpec) {
 s=aggregationSpec(s);
 return s.kind==='trend-reversal'?`TR ${s.continuation}–${s.reversal}${s.distanceUnit==='price'?' (price)':''}`:`${s.period}${({second:'s',minute:'m',hour:'h',day:'d',week:'w',month:'M'} as const)[s.unit]}`;
}
export const TIME_PRESETS:readonly AggregationSpec[]=[...([1,5,10,15,30].map(period=>({version:1,kind:'time',period,unit:'second'} as const))),...([1,2,3,5,10,15,20,30,45].map(period=>({version:1,kind:'time',period,unit:'minute'} as const))),...([1,2,3,4,6,8,12].map(period=>({version:1,kind:'time',period,unit:'hour'} as const))),...(['day','week','month'] as const).map(unit=>({version:1,kind:'time',period:1,unit} as const))];
export const TREV_PRESETS:readonly AggregationSpec[]=[[12,8],[21,14],[32,19],[50,29],[70,42],[100,60],[150,90],[250,150],[400,250]].map(([continuation,reversal])=>({version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:String(continuation),reversal:String(reversal)}));
