export type StagingAggregationCacheMode='cold'|'warm';

interface AggregationCacheDescriptor {rowPrice?:string}
interface AggregationCacheInventory {
 matchingSpecJobs:readonly AggregationCacheDescriptor[];
 matchingIdentityJobs:readonly AggregationCacheDescriptor[];
}

export function stagingAggregationCacheModeBlockReason(
 mode:StagingAggregationCacheMode,
 presetLabel:string,
 rowPrice:string,
 cache:AggregationCacheInventory,
):string|null {
 if(mode==='cold'&&cache.matchingSpecJobs.length>0){
  const rowPrices=[...new Set(cache.matchingSpecJobs.map(job=>job.rowPrice??'unknown'))].sort().join(', ');
  return `TRev cache preflight found ${cache.matchingSpecJobs.length} persisted ${presetLabel} descriptor(s) at row price(s) ${rowPrices}; refusing to call the preset cold`;
 }
 if(mode==='warm'&&cache.matchingIdentityJobs.length===0){
  return `TRev cache preflight found no persisted ${presetLabel} descriptor at row price ${rowPrice}; refusing to call the run descriptor-existing`;
 }
 return null;
}
