import type {ExecutionAggregationResponse} from '../aggregation/wire';
import type {CertifiedAggregationResponse} from '../aggregation/certified-wire';
import type {AggregationRangeCatalogue,AggregationRangeScope,RangeAggregationResponse} from '../aggregation/range-wire';
export interface ExecutionRangeContext {catalogue:AggregationRangeCatalogue;originId:string|null}
export interface ExecutionHistoryEvent {type:'aggregation-history';key:string;ids:string[];aggregationDomain:string;beforeFirstExecution:string;state:'loading'|'ready'|'exhausted'|'unavailable';loadedCandles:number;retryable:boolean}
export interface ExecutionRangeEvent {type:'aggregation-ranges';key:string;ids:string[];aggregationDomain:string;catalogue:AggregationRangeCatalogue|null}
const sequence=(id:string)=>Number(id.slice(id.lastIndexOf(':')+1));
export function executionInRange(context:ExecutionRangeContext|undefined,firstExecution:string){
 return executionKeyInRange(context,sequence(firstExecution));
}
export function executionKeyInRange(context:ExecutionRangeContext|undefined,key:number){
 if(!context||context.originId===null)return true;const index=context.catalogue.origins.findIndex(o=>o.id===context.originId);if(index<0)return false;const first=context.catalogue.origins[index]!,next=context.catalogue.origins[index+1];return key>=sequence(first.firstExecution)&&(!next||key<sequence(next.firstExecution));
}
/** A revoked forming observation cannot regain authority through an older page.
 * Its later verified close remains eligible, with exact original quantities. */
export function executionRangeResponse(response:ExecutionAggregationResponse|CertifiedAggregationResponse,context?:ExecutionRangeContext):ExecutionAggregationResponse|CertifiedAggregationResponse {
 if(!context?.catalogue.suspendedFormingIds.length)return response;
 const suspended=new Set(context.catalogue.suspendedFormingIds),keep=(bar:{id:string;closed:boolean})=>bar.closed||!suspended.has(bar.id);
 return response.version===5?{...response,candles:response.candles.filter(keep)}:{...response,candles:response.candles.filter(keep)};
}
/** Every disconnected cached run starts with an explicit boundary, including
 * when distinct execution ranges happen to share the same UTC timestamp. */
export function executionRangeBoundaries(catalogue:AggregationRangeCatalogue,positions:readonly number[]){
 const ordered=[...positions].sort((a,b)=>a-b),boundaries=new Set<number>();if(ordered.length)boundaries.add(ordered[0]!);const retainedFirst=catalogue.origins[0],retainedStart=retainedFirst&&ordered.find(key=>key>=sequence(retainedFirst.firstExecution));if(retainedStart!==undefined)boundaries.add(retainedStart);
 for(const gap of catalogue.gaps){const index=catalogue.origins.findIndex(o=>o.id===gap.right),origin=catalogue.origins[index],next=catalogue.origins[index+1];if(!origin)continue;const first=ordered.find(key=>key>=sequence(origin.firstExecution)&&(!next||key<sequence(next.firstExecution)));if(first!==undefined)boundaries.add(first);}
 return boundaries;
}
/** Only a forward extension of the active tail can leave an earlier closed
 * page unchanged. Retention, joins, gaps and suspended IDs remain binding. */
export function extendsPastPage(earlier:AggregationRangeCatalogue,later:AggregationRangeCatalogue,originId:string,before:string){
 const tail=earlier.origins.at(-1),latest=later.origins.at(-1);
 if(!tail||!latest||tail.id!==originId||earlier.activeOrigin!==originId||later.revision<=earlier.revision||
    sequence(before)>sequence(tail.throughExecution)||sequence(latest.throughExecution)<=sequence(tail.throughExecution))return false;
 const extended=structuredClone(earlier);
 extended.revision=later.revision;
 extended.origins.at(-1)!.throughExecution=latest.throughExecution;
 return JSON.stringify(extended)===JSON.stringify(later);
}

/** Metadata never grants financial authority. A decoded origin frame remains the
 * authority for its candles; this guard prevents stale metadata changing scope. */
export class ExecutionRanges {
 private identity?:string;private current:AggregationRangeCatalogue|null=null;private retired=new Set<string>();private liveCursor=0;
 get catalogue(){return this.current?structuredClone(this.current):null;}
 context(scope:AggregationRangeScope|null):ExecutionRangeContext|undefined{return scope&&this.current?{catalogue:structuredClone(this.current),originId:scope.kind==='origin'?scope.originId:null}:undefined;}
 accept(response:RangeAggregationResponse,live:boolean,page?:{before:string;prefixRevision:string}):{changed:boolean;reset:boolean}|null {
  const frame=response.frame;if('kind' in frame)return {changed:false,reset:false};
  const reset=this.identity!==undefined&&this.identity!==frame.identity,previous=reset?null:this.current,retired=reset?new Set<string>():this.retired,priorCursor=reset?0:this.liveCursor,next=response.catalogue;
  if(reset&&!live)return null;if(live&&frame.progress.cursor<priorCursor)return null;
  if(!live&&response.scope?.kind==='canonical'){if(next?.incarnation!==previous?.incarnation)return null;return {changed:false,reset:false};}
  if(next){
   if(retired.has(next.incarnation))return null;
   if(previous?.incarnation===next.incarnation){
    if(next.revision<previous.revision){
     // Merge only the decoded closed candles. Never adopt the older catalogue or cursor.
     if(!live&&page&&frame.progress.cursor<=priorCursor&&response.scope?.kind==='origin'&&frame.detail==='candles'&&frame.mode==='snapshot'&&
        frame.state==='ready'&&frame.prefixRevision===page.prefixRevision&&frame.candles.length&&
        frame.candles.every(c=>c.closed&&sequence(c.lastExecution)<sequence(page.before))&&
        extendsPastPage(next,previous,response.scope.originId,page.before))return {changed:false,reset:false};
     return null;
    }
    if(next.revision===previous.revision&&JSON.stringify(next)!==JSON.stringify(previous))throw Error('Conflicting range catalogue revision');
    const oldOrigins=new Map(previous.origins.map(o=>[o.id,o]));
    if(sequence(next.origins.at(-1)!.firstExecution)<sequence(previous.origins.at(-1)!.firstExecution))throw Error('Active range regressed');
    for(const origin of next.origins){const old=oldOrigins.get(origin.id);if(old&&(origin.firstExecution!==old.firstExecution||sequence(origin.retainedFirstExecution)<sequence(old.retainedFirstExecution)||sequence(origin.throughExecution)<sequence(old.throughExecution)))throw Error('Range frontier regressed');}
    const ids=new Set(next.origins.map(o=>o.id));for(const joined of previous.joins)if(ids.has(joined.left)&&ids.has(joined.right)&&!next.joins.some(j=>j.left===joined.left&&j.right===joined.right&&j.ordinalOffset===joined.ordinalOffset))throw Error('Verified range join reopened');
   }else if(previous){if(!live||frame.mode!=='snapshot')return null;if(sequence(next.origins.at(-1)!.throughExecution)<priorCursor)return null;}
   if(live&&(response.scope?.kind!=='origin'||response.scope.originId!==next.activeOrigin))throw Error('Historical scope cannot acknowledge live data');
  }else if(previous&&(!live||frame.mode!=='snapshot'||frame.origin.kind!=='canonical'))return null;
  const changed=this.identity===undefined||reset||JSON.stringify(next)!==JSON.stringify(previous);
  // Validate the entire transition before changing any retained state.
  if(reset){this.retired.clear();this.liveCursor=0;}
  if(previous&&previous.incarnation!==next?.incarnation){this.retired.add(previous.incarnation);while(this.retired.size>8)this.retired.delete(this.retired.values().next().value!);}
  this.identity=frame.identity;this.current=next?structuredClone(next):null;if(live)this.liveCursor=frame.progress.cursor;
  return {changed,reset};
 }
}
