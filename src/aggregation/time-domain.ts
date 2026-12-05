import {aggregationSpec,timeBucket,type AggregationSpec} from './spec';
export type TimeSpec=Extract<AggregationSpec,{kind:'time'}>;
const widths={second:1000,minute:60000,hour:3600000,day:86400000,week:604800000} as const;
/** Calendar months deliberately have no nominal millisecond duration. */
export function fixedTimeDuration(value:AggregationSpec):number|null {
 const spec=aggregationSpec(value);return spec.kind!=='time'||spec.unit==='month'?null:spec.period*widths[spec.unit];
}
/** Move through actual aligned bucket boundaries, including leap-year months. */
export function timeAtOffset(spec:TimeSpec,timeMs:number,offset:number):number {
 if(!Number.isSafeInteger(offset)||Math.abs(offset)>1000000)throw Error('Invalid candle offset');
 const bucket=timeBucket(spec,timeMs),width=fixedTimeDuration(spec);
 if(width!==null)return bucket.from+offset*width;
 const date=new Date(bucket.from),index=date.getUTCFullYear()*12+date.getUTCMonth()+offset*spec.period,result=new Date(0);
 result.setUTCFullYear(Math.floor(index/12),((index%12)+12)%12,1);
 const at=result.getTime();if(!Number.isSafeInteger(at))throw Error('Calendar interval outside supported date range');return at;
}
/** Inverse of boundary interpolation for whitespace outside loaded bars. */
export function timeOffsetAt(spec:TimeSpec,anchorMs:number,targetMs:number):number {
 if(!Number.isFinite(targetMs)||Math.abs(targetMs)>8.64e15)throw Error('Invalid target candle time');
 const anchor=timeBucket(spec,anchorMs).from,width=fixedTimeDuration(spec);if(width!==null)return (targetMs-anchor)/width;
 const a=new Date(anchor),b=new Date(targetMs),n=Math.floor(((b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth())/spec.period);
 const from=timeAtOffset(spec,anchorMs,n),to=timeAtOffset(spec,anchorMs,n+1);return n+(targetMs-from)/(to-from);
}
/** Count target buckets without iterating a potentially huge viewport. */
export function timeBucketCount(spec:TimeSpec,from:number,to:number):number {
 if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||from>=to)throw Error('Invalid candle range');
 const first=timeBucket(spec,from),last=timeBucket(spec,to-1),width=fixedTimeDuration(spec);
 if(width!==null)return Math.round((last.from-first.from)/width)+1;
 const a=new Date(first.from),b=new Date(last.from);
 return Math.round(((b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth())/spec.period)+1;
}
/** Half-open demand for closed buckets. Fractional renderer coordinates are
 * snapped here; month/week boundaries never use epoch modulo arithmetic. */
export function closedTimeViewport(spec:TimeSpec,rawFrom:number,rawTo:number,now:number):{from:number;to:number} {
 if(![rawFrom,rawTo,now].every(Number.isFinite)||rawFrom>=rawTo||rawFrom<0||rawTo>8.64e15)throw Error('Invalid candle viewport');
 const from=Math.max(0,timeBucket(spec,Math.floor(rawFrom)).from);
 const to=Math.min(timeBucket(spec,Math.ceil(rawTo)-1).to,timeBucket(spec,Math.floor(now)).from);
 return {from:Math.min(from,to),to};
}
