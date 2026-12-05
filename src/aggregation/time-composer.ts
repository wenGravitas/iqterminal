import {composeTimeCandles,compatibleCandleSource,type TimeAggregation,type SourceCandle,type ComposedTimeCandle} from './source-plan';
import {timeBucket} from './spec';
/** Incremental projection over an explicitly bounded native candle window.
 * Incoming native candles are cumulative replacements, never volume increments. */
export class IncrementalTimeComposer {
 private sources=new Map<number,SourceCandle>();
 private groups=new Map<number,Map<number,SourceCandle>>();
 private output=new Map<number,ComposedTimeCandle>();
 private ranges:Array<{from:number;to:number}>=[];
 readonly metrics={sourceUpdates:0,targetRecomputations:0,evictions:0};
 constructor(readonly source:TimeAggregation,readonly target:TimeAggregation,readonly capacity=5000){
  if(!compatibleCandleSource(source,target)||!Number.isSafeInteger(capacity)||capacity<2||capacity>5000)throw Error('Invalid incremental candle source or budget');
 }
 setVisibleRange(from:number,to:number){this.setVisibleRanges([{from,to}]);}
 setVisibleRanges(ranges:readonly {from:number;to:number}[]){if(ranges.length>32||ranges.some(r=>!Number.isFinite(r.from)||!Number.isFinite(r.to)||r.from>=r.to))throw Error('Invalid aggregation viewport');this.ranges=ranges.map(r=>({...r}));}
 apply(candles:readonly SourceCandle[]):{changed:ComposedTimeCandle[];removed:number[];evictedSources:number[]}{
  if(candles.length>5000)throw Error('Candle composition capacity');
  // Validate before changing any state. The caller owns revision reconciliation.
  const seen=new Set<number>();
  for(const c of candles){
   if(seen.has(c.timeMs))throw Error('Duplicate source candle in batch');seen.add(c.timeMs);
   composeTimeCandles([c],this.source,this.target,1);
  }
  const affected=new Set<number>(),removed:number[]=[],evictedSources:number[]=[];
  for(const c of candles){
   const old=this.sources.get(c.timeMs);
   if(old&&(['open','high','low','close','volume','closed'] as const).every(k=>old[k]===c[k]))continue;
   const copy={...c},at=timeBucket(this.target,c.timeMs).from;
   this.sources.set(c.timeMs,copy);let group=this.groups.get(at);if(!group){group=new Map();this.groups.set(at,group);}group.set(c.timeMs,copy);affected.add(at);this.metrics.sourceUpdates++;
  }
  if(this.sources.size>this.capacity){
   const ordered=[...this.sources.keys()].sort((a,b)=>a-b),keep=new Set<number>();
   const latestBuckets=[...new Set(ordered.map(at=>timeBucket(this.target,at).from))].slice(-2);
   // Preserve full live target buckets, not merely two lower-level bars.
   for(let i=ordered.length-1;i>=0&&keep.size<this.capacity;i--){const at=ordered[i]!;if(latestBuckets.includes(timeBucket(this.target,at).from))keep.add(at);}
   // Keep the live edge and visible past, matching the incumbent chart policy.
   if(this.ranges.length)for(let i=ordered.length-1;i>=0&&keep.size<this.capacity;i--){const at=ordered[i]!;if(this.ranges.some(r=>at>=r.from&&at<r.to))keep.add(at);}
   for(let i=ordered.length-1;i>=0&&keep.size<this.capacity;i--)keep.add(ordered[i]!);
   for(const at of ordered)if(!keep.has(at)){
    this.sources.delete(at);evictedSources.push(at);const bucket=timeBucket(this.target,at).from;this.groups.get(bucket)?.delete(at);affected.add(bucket);this.metrics.evictions++;
   }
  }
  const changed:ComposedTimeCandle[]=[];
  for(const at of affected){
   const group=this.groups.get(at);
   if(!group?.size){this.groups.delete(at);if(this.output.delete(at))removed.push(at);continue;}
   const next=composeTimeCandles([...group.values()].sort((a,b)=>a.timeMs-b.timeMs),this.source,this.target,1)[0]!;
   this.output.set(at,next);changed.push({...next});this.metrics.targetRecomputations++;
  }
  return {changed:changed.sort((a,b)=>a.timeMs-b.timeMs),removed,evictedSources};
 }
 snapshot(){return [...this.output.values()].sort((a,b)=>a.timeMs-b.timeMs).map(c=>({...c}));}
 targetCount(){return this.output.size;}
 sourceCount(){return this.sources.size;}
 clear(){this.sources.clear();this.groups.clear();this.output.clear();}
}
