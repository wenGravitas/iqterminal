import {expect,it} from 'vitest';
import {fixedTimeDuration,timeAtOffset,timeOffsetAt,timeBucketCount,closedTimeViewport,type TimeSpec} from '../src/aggregation/time-domain';
import {legacyAggregation} from '../src/aggregation/spec';
import {timeBucket} from '../src/aggregation/spec';
const t=(s:string)=>legacyAggregation(s) as TimeSpec;
it('retains exact fixed widths and refuses to invent a calendar month duration',()=>{
 expect(fixedTimeDuration(t('7m'))).toBe(420000);expect(fixedTimeDuration(t('1M'))).toBeNull();
 expect(fixedTimeDuration({version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'})).toBeNull();
});
it('navigates leap-year, multi-month and Monday weekly boundaries without fixed month arithmetic',()=>{
 expect(timeAtOffset(t('1M'),Date.UTC(2024,0,20),1)).toBe(Date.UTC(2024,1,1));
 expect(timeAtOffset(t('1M'),Date.UTC(2024,1,20),1)).toBe(Date.UTC(2024,2,1));
 expect(timeAtOffset(t('1M'),Date.UTC(2024,1,20),-1)).toBe(Date.UTC(2024,0,1));
 expect(timeAtOffset(t('3M'),Date.UTC(2024,1,20),1)).toBe(Date.UTC(2024,3,1));
 expect(timeAtOffset(t('1w'),Date.UTC(2024,1,28),1)).toBe(Date.UTC(2024,2,4));
 expect(timeBucketCount(t('1M'),Date.UTC(2024,0,1),Date.UTC(2024,3,1))).toBe(3);
 expect(timeBucketCount(t('7m'),0,1260000)).toBe(3);
 expect(timeBucket(t('7M'),Date.UTC(2024,1,20))).toEqual({from:Date.UTC(2023,8,1),to:Date.UTC(2024,3,1)});
 expect(timeBucket(t('1000000M'),Date.UTC(2024,1,20)).from).toBe(0);
});
it('snaps fractional time coordinates and excludes forming calendar/fixed buckets',()=>{
 expect(closedTimeViewport(t('7m'),420000.25,1260000.5,1500000)).toEqual({from:420000,to:1260000});
 expect(closedTimeViewport(t('1M'),Date.UTC(2024,0,10)+.2,Date.UTC(2024,3,20),Date.UTC(2024,2,15))).toEqual({from:Date.UTC(2024,0,1),to:Date.UTC(2024,2,1)});
 expect(()=>closedTimeViewport(t('1m'),-1,100,1000)).toThrow();
 expect(()=>timeAtOffset(t('1M'),Date.UTC(2024,0,1),Infinity)).toThrow();
});
it('inverts fixed and calendar whitespace navigation with fractional candle offsets',()=>{
 for(const label of ['7m','1h','1w','1M','7M']){
  const spec=t(label),anchor=Date.UTC(2024,1,20);
  for(const offset of [-4.25,-1,0,.5,2.75,8]){const n=Math.floor(offset),a=timeAtOffset(spec,anchor,n),b=timeAtOffset(spec,anchor,n+1);expect(timeOffsetAt(spec,anchor,a+(b-a)*(offset-n))).toBeCloseTo(offset,8);}
 }
});
