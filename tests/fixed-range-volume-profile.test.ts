import { expect, test } from 'vitest';
import { fixedProfile } from '../src/chart/fixed-range-volume-profile';
const bars = [{ time: 10, open: 100, high: 102, low: 100, close: 101, volume: 30 }, { time: 20, open: 101, high: 101, low: 101, close: 101, volume: 20 }];
test('fixed chart buckets conserve volume, include range endpoints and grow value area from POC', () => {
  const p = fixedProfile(bars, 20, 10, 1);
  expect(p.rows.map(r => r.volume)).toEqual([10, 30, 10]);
  expect(p.total).toBe(50); expect(p.rows.reduce((n, r) => n + r.volume, 0)).toBe(50);
  expect([p.poc, p.val, p.vah]).toEqual([1, 0, 1]);
  expect(p.partial).toBe(false);
  expect(fixedProfile(bars, 10, 10, 1).total).toBe(30);
});
test('price rows stay on chart ticks, with decimal-boundary tolerance and changing price steps', () => {
  const sample = [{ ...bars[0]!, low: .3, high: .5, volume: 30 }];
  const p = fixedProfile(sample, 10, 10, .1);
  expect(p.rows).toHaveLength(3);
  expect(p.rows.map(r => r.volume)).toEqual([10, 10, 10]);
  expect(fixedProfile(sample, 10, 10, .01).rows).toHaveLength(21);
});
test('missing history and volume stay explicit, and oversized tick ranges remain bounded', () => {
  expect(fixedProfile(bars, 0, 30, 1).partial).toBe(true);
  expect(fixedProfile([{ ...bars[0]!, volume: undefined }], 10, 10, 1).status).toContain('No volume');
  expect(fixedProfile(bars, 10, 20, .000001).status).toContain('100,000');
  expect(fixedProfile([], 10, 20, .1).rows).toEqual([]);
});
test('forming candle and historical corrections replace the volume estimate', () => {
  expect(fixedProfile([{ ...bars[0]!, volume: 60 }, bars[1]!], 10, 20, 1).total).toBe(80);
  expect(fixedProfile(bars, 10, 20, 0).rows).toEqual([]);
});
test('a managed drawing reads no bars on cache hits and catches an interior repair',async()=>{
 const {cachedProfile,invalidateProfiles}=await import('../src/chart/fixed-range-volume-profile');
 const layer={} as import('openalgo-charts').DataLayer;
 const rows=Array.from({length:5000},(_,i)=>({...bars[0]!,time:i}));
 let reads=0;
 const draw=()=>cachedProfile(layer,'range',()=>{reads++;return rows;},100,4500,1,70);
 invalidateProfiles(layer);
 const first=draw();
 for(let i=0;i<100;i++)expect(draw()).toBe(first);
 invalidateProfiles(layer,4999);expect(draw()).toBe(first);expect(reads).toBe(1);
 rows[3000]!.volume+=10;
 invalidateProfiles(layer,3000);expect(draw().total).toBe(first.total+10);expect(reads).toBe(2);
 invalidateProfiles(layer);draw();expect(reads).toBe(3);invalidateProfiles(layer);
});
test('resident admission is bounded and invalidation releases the last profile reservation',async()=>{
 const {ResidentBudget,chartCacheBudget}=await import('../src/chart/resident-budget');
 const local=new ResidentBudget(10),lease=local.reserve(8)!;
 expect(local.reserve(3)).toBeUndefined();lease.release();lease.release();
 expect(local.snapshot()).toMatchObject({used:0,owners:0,declined:1,highWater:8});
 const {cachedProfile,invalidateProfiles}=await import('../src/chart/fixed-range-volume-profile');
 const layer={} as import('openalgo-charts').DataLayer,initial=chartCacheBudget.snapshot().used;
 invalidateProfiles(layer);
 for(let i=0;i<10;i++)cachedProfile(layer,String(i),()=>bars,10,20,1,70);
 expect(chartCacheBudget.snapshot().used).toBeGreaterThan(initial);
 invalidateProfiles(layer);expect(chartCacheBudget.snapshot().used).toBe(initial);
});
test('compact profile projection matches the original first maximum and pixel bounds',async()=>{
 const {profileBins,profilePixels}=await import('../src/chart/fixed-range-volume-profile');
 const source=Array.from({length:500},(_,i)=>({...bars[0]!,time:i,low:100+i%37,high:150+i%49,volume:0.31+i%20}));
 const model=profileBins(source,0,500,.001),full=fixedProfile(source,0,500,.001);
 for(const scale of [.001,.035,1,7,-.02]){
  const y=(price:number)=>Math.round(75-(price-155)*scale*1000);
  const expected=new Map<number,{volume:number;area:boolean;height:number}>();
  for(const [i,row] of full.rows.entries()){
   const yy=y(row.high),height=Math.max(1,y(row.low)-yy);
   if(yy+height<0||yy>150)continue;
   if(!expected.has(yy)||row.volume>expected.get(yy)!.volume)
    expected.set(yy,{volume:row.volume,height,area:i>=full.val&&i<=full.vah});
  }
  expect([...profilePixels(model,y,150)]).toEqual([...expected]);
 }
});
