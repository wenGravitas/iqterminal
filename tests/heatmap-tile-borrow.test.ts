import {expect,test,vi} from 'vitest';
import {mapViewLimit,MAP_CACHE_BASE,OI_OVERVIEW_LIMIT} from '../src/liquidation-map/tile-resident';
vi.mock('../src/history/budget',async importOriginal=>({
 ...await importOriginal<typeof import('../src/history/budget')>(),sharedDemand:true
}));
import {mapBudget} from '../src/history/budget';
import {HeatmapTileClient} from '../src/liquidation-map/tile-client';
import type {CachedTile} from '../src/liquidation-map/tile-cache';

test('OI detail can use the shared budget while overview and other models keep their limits',()=>{
 expect(mapViewLimit(500,true)).toBe(OI_OVERVIEW_LIMIT);
 expect(mapViewLimit(500,false)).toBe(MAP_CACHE_BASE);
 expect(mapViewLimit(100,true)).toBe(mapBudget.limit);
 expect(mapViewLimit(25,true)).toBe(MAP_CACHE_BASE);
 expect(mapViewLimit(100,false)).toBe(MAP_CACHE_BASE);
});
test('a second model reclaims borrowed cache space without displacing its own tiles',()=>{
 const oi=new HeatmapTileClient(fetch,'oi'),other=new HeatmapTileClient(fetch);
 const MiB=1024**2;
 // Test synchronous LRU accounting independently of transport decoding.
 const insert=(client:HeatmapTileClient,n:number)=>{
  const tile={hash:String(n),buffer:new ArrayBuffer(4*MiB)} as CachedTile;
  client.cache['admit'](tile);
  expect(mapBudget.diagnostics().residentBytes).toBeLessThanOrEqual(64*MiB);
 };
 try{
  for(let i=0;i<16;i++)insert(oi,i);
  expect(oi.cache.diagnostics().residentBytes).toBe(64*MiB);
  for(let i=0;i<8;i++)insert(other,i);
  insert(oi,16);
  for(const client of [oi,other])expect(client.cache.diagnostics().residentBytes).toBe(32*MiB);
  other.close();
  insert(oi,17);
  expect(oi.cache.diagnostics().residentBytes).toBe(36*MiB);
 }finally{other.close();oi.close();}
 expect(mapBudget.diagnostics().residentBytes).toBe(0);
});
