import {afterEach,expect,it,vi} from 'vitest';
import {previewConflict,closedPreview,reloadKey,reloadRows,restorePreviews,savePreviews} from '../src/native-reload';
const step=300000,now=1800000000000;
const series={venue:'binance',market:'perpetual',interval:'5m'} as const;
const key=reloadKey(series)!;
const bars=Array.from({length:97},(_,i)=>({t:now-(96-i)*step,o:5,h:8,l:4,c:6,v:1,revision:1,closed:i<96}));
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('limits presentation to the contiguous closed tail and preserves market identity',()=>{
 expect(key).toBeTruthy();
 expect(reloadKey({...series,market:'spot'})).not.toBe(key);
 expect(reloadKey({...series,venue:'bybit'})).toBeUndefined();
 const snap=closedPreview(key,step,bars,now)!;
 expect(snap.rows).toHaveLength(96);
 expect(snap.rows.at(-1)).toEqual([now-step,5,8,4,6]);
 for(const change of [{closed:false},{h:4},{l:7},{c:NaN},{t:now-2*step}]){
  const modified=bars.slice();modified[95]={...bars[95],...change};
  expect(closedPreview(key,step,modified,now)).toBeUndefined();
 }
 expect(closedPreview(key,step,bars,now+step)).toBeUndefined();
});
it('consumes once on reload and rejects stale, mismatched and malformed tab state',()=>{
 vi.useFakeTimers();vi.setSystemTime(now);
 const storage=new Map<string,string>();
 vi.stubGlobal('sessionStorage',{getItem:storage.get.bind(storage),setItem:storage.set.bind(storage),removeItem:storage.delete.bind(storage)});
 let type='navigate';
 vi.stubGlobal('performance',{getEntriesByType:()=>[{type}]});
 const snap=closedPreview(key,step,bars,now)!;
 savePreviews([snap]);restorePreviews();expect(reloadRows(key,step)).toBeUndefined();
 type='reload';
 savePreviews([snap,snap]);restorePreviews();
 expect(storage.size).toBe(0);
 expect(previewConflict(key,bars.slice(-2))).toBe(false);
 expect(previewConflict(key,[{...bars[95],c:7}])).toBe(true);
 expect(reloadRows(key,step)).toEqual(snap.rows);
 expect(reloadRows(key,60000)).toBeUndefined();
 expect(reloadRows('other',step)).toBeUndefined();
 vi.setSystemTime(now+6000);expect(reloadRows(key,step)).toBeUndefined();
 savePreviews([snap]);vi.setSystemTime(now+70000);restorePreviews();
 expect(reloadRows(key,step)).toBeUndefined();
 snap.rows[0][1]=-1;
 savePreviews([snap]);restorePreviews();expect(reloadRows(key,step)).toBeUndefined();
});
