import {intervals,type Interval} from '../feed/protocol';
import {aggregationSpec,legacyAggregation,type AggregationSpec,type TimeUnit} from '../aggregation/spec';
import {fixedTimeDuration} from '../aggregation/time-domain';
export const TIMEFRAME_FAMILIES=['seconds','minutes','hours','days','weeks','months'] as const;
export type TimeframeFamily=typeof TIMEFRAME_FAMILIES[number];
export interface TimeframeRange {enabled:boolean;min:number;max:number}
export interface TimeframeVisibility {version:2;groups:Record<TimeframeFamily,TimeframeRange>;trendReversal:boolean}
export type VisibilityInterval=string|AggregationSpec;
export const TIMEFRAME_VALUES:Record<TimeframeFamily,readonly number[]>={seconds:[1,5,10,15,30],minutes:[1,2,3,5,10,15,20,30,45],hours:[1,2,3,4,6,8,12],days:[1],weeks:[1],months:[1]};
const familyFor:Record<TimeUnit,TimeframeFamily>={second:'seconds',minute:'minutes',hour:'hours',day:'days',week:'weeks',month:'months'};
const MAX_PERIOD=1000000;
export function allTimeframes():TimeframeVisibility{return {version:2,groups:Object.fromEntries(TIMEFRAME_FAMILIES.map(f=>[f,{enabled:true,min:1,max:MAX_PERIOD}])) as TimeframeVisibility['groups'],trendReversal:true};}
const validRange=(v:any):v is TimeframeRange=>!!v&&typeof v==='object'&&typeof v.enabled==='boolean'&&Number.isSafeInteger(v.min)&&Number.isSafeInteger(v.max)&&v.min>=1&&v.max<=MAX_PERIOD&&v.min<=v.max;
export function parseTimeframeVisibility(value:unknown):TimeframeVisibility {
 if(!value||typeof value!=='object')throw Error('Unsupported timeframe visibility version.');
 const v=value as any,result=allTimeframes();
 if(v.version===1){
  if(!v.groups||Object.keys(v.groups).sort().join(',')!=='hours,minutes')throw Error('Unsupported timeframe family.');
  for(const [family,values] of [['minutes',[1,5,15]],['hours',[1,4]]] as const){const r=v.groups[family];if(!validRange(r)||!(values as readonly number[]).includes(r.min)||!(values as readonly number[]).includes(r.max))throw Error(`Invalid ${family} timeframe range.`);}
  // Old full-range defaults meant all supported intervals. Preserve that intent
  // as the selector gains families. Explicit restrictions stay restricted.
  const unrestricted=v.groups.minutes.enabled&&v.groups.minutes.min===1&&v.groups.minutes.max===15&&v.groups.hours.enabled&&v.groups.hours.min===1&&v.groups.hours.max===4;
  if(unrestricted)return result;
  for(const f of TIMEFRAME_FAMILIES)result.groups[f].enabled=false;
  for(const f of ['minutes','hours'] as const){const r=v.groups[f];result.groups[f]={enabled:r.enabled,min:r.min,max:r.max};}result.trendReversal=false;return result;
 }
 if(v.version!==2)throw Error('Unsupported timeframe visibility version.');
 if(!v.groups||Object.keys(v.groups).sort().join(',')!==[...TIMEFRAME_FAMILIES].sort().join(',')||typeof v.trendReversal!=='boolean')throw Error('Unsupported timeframe family.');
 for(const f of TIMEFRAME_FAMILIES){if(!validRange(v.groups[f]))throw Error(`Invalid ${f} timeframe range.`);result.groups[f]={enabled:v.groups[f].enabled,min:v.groups[f].min,max:v.groups[f].max};}
 result.trendReversal=v.trendReversal;return result;
}
function specOf(value:VisibilityInterval){return typeof value==='string'?legacyAggregation(value):aggregationSpec(value);}
export function timeframeAllowed(value:TimeframeVisibility|undefined,interval:VisibilityInterval):boolean {
 if(!value)return true;
 try{const model=value.version===2?value:parseTimeframeVisibility(value),spec=specOf(interval);if(spec.kind==='trend-reversal')return model.trendReversal;const range=model.groups[familyFor[spec.unit]];return range.enabled&&spec.period>=range.min&&spec.period<=range.max;}catch{return false;}
}
export function legacyTimeframes(range?:{from?:string;to?:string}|null):TimeframeVisibility {
 const result=allTimeframes();if(!range||!range.from&&!range.to)return result;
 const lower=range.from?intervals.indexOf(range.from as Interval):0,upper=range.to?intervals.indexOf(range.to as Interval):intervals.length-1;
 for(const f of TIMEFRAME_FAMILIES)result.groups[f].enabled=false;result.trendReversal=false;
 if(lower<0||upper<lower)return result;
 for(const interval of intervals.slice(lower,upper+1)){const s=legacyAggregation(interval);if(s.kind!=='time')continue;const r=result.groups[familyFor[s.unit]];if(!r.enabled){r.enabled=true;r.min=s.period;r.max=s.period;}else{r.min=Math.min(r.min,s.period);r.max=Math.max(r.max,s.period);}}
 return result;
}
export type TimeframeShortcut='all'|'current'|'lower'|'higher'|'intraday';
export function timeframeShortcut(action:TimeframeShortcut,current:VisibilityInterval):TimeframeVisibility {
 const result=allTimeframes();if(action==='all')return result;
 if(action==='intraday'){for(const f of ['days','weeks','months'] as const)result.groups[f].enabled=false;result.trendReversal=false;return result;}
 const spec=specOf(current);
 for(const f of TIMEFRAME_FAMILIES)result.groups[f].enabled=false;result.trendReversal=false;
 if(spec.kind==='trend-reversal'){result.trendReversal=true;return result;}
 if(action==='current'){result.groups[familyFor[spec.unit]]={enabled:true,min:spec.period,max:spec.period};return result;}
 // Compare fixed periods by duration, including aliases such as 60m/1h.
 // Calendar months compare only with months; they have no universal duration.
 const width=fixedTimeDuration(spec),factors={seconds:1000,minutes:60000,hours:3600000,days:86400000,weeks:604800000};
 if(width===null){result.groups.months={enabled:true,min:action==='higher'?spec.period:1,max:action==='lower'?spec.period:MAX_PERIOD};return result;}
 for(const [family,factor] of Object.entries(factors)){const r=result.groups[family as keyof typeof factors];if(action==='lower'){r.max=Math.min(MAX_PERIOD,Math.floor(width/factor));r.enabled=r.max>=1;if(!r.enabled)r.max=1;}else{r.min=Math.ceil(width/factor);r.enabled=r.min<=MAX_PERIOD;if(!r.enabled)r.min=MAX_PERIOD;}}
 return result;
}
export function drawingTimeframes(props:Record<string,unknown>|undefined,range?:{from?:string;to?:string}):TimeframeVisibility{return props?.iqterminalTimeframes==null?legacyTimeframes(range):parseTimeframeVisibility(props.iqterminalTimeframes);}
