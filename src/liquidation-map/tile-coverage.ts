import type {HeatmapManifestView} from './tile-client';
/** Recorded stock coverage is independent from whether a selected price range
 * contains located exposure. Missing time is never inferred to be zero. */
export function heatmapCoverage(manifest:HeatmapManifestView,from:number,to:number){
 let end=from,covered=0;const gaps:Array<{from:number;to:number}>=[];
 for(const c of manifest.coverage){const start=Math.max(from,c.from),stop=Math.min(to,c.to);if(stop<=start)continue;
  if(start>end)gaps.push({from:end,to:start});covered+=Math.max(0,stop-Math.max(start,end));end=Math.max(end,stop);
 }
 if(end<to)gaps.push({from:end,to});return{covered,gaps,complete:gaps.length===0};
}
