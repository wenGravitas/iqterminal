export type ResidentKind='encoded'|'decoded'|'transfer'|'model'|'geometry'|'raster';
export interface ResidentReservation {
 readonly bytes:number;
 release():void;
 pin():void;
 unpin():void;
 touch():void;
}
interface Entry {
 bytes:number;kind:ResidentKind;owner:string;pinned:boolean;evict?:()=>void;
}
/** Estimates of owned allocations, never a measurement of JS heap or GPU memory.
 * A reservation with no eviction callback is live until explicitly released. */
export class ResidentBudget {
 private used=0;
 private highWater=0;
 private declined=0;
 private evictions=0;
 private entries=new Set<Entry>();
 constructor(readonly limit:number){
  if(!Number.isSafeInteger(limit)||limit<1)throw Error('Invalid resident capacity');
 }
 reserve(bytes:number,kind:ResidentKind='raster',owner='map',evict?:()=>void):ResidentReservation|undefined{
  if(!Number.isSafeInteger(bytes)||bytes<1)throw Error('Invalid reservation');
  if(bytes<=this.limit&&bytes>this.limit-this.used){
   for(const candidate of [...this.entries]){
    if(candidate.pinned||!candidate.evict||!this.entries.delete(candidate))continue;
    this.used-=candidate.bytes;this.evictions++;candidate.evict();
    if(bytes<=this.limit-this.used)break;
   }
  }
  if(bytes>this.limit-this.used){this.declined++;return undefined;}
  const entry={bytes,owner,kind,pinned:!evict,evict};
  this.entries.add(entry);this.used+=bytes;this.highWater=Math.max(this.used,this.highWater);
  return {bytes,release:()=>{if(this.entries.delete(entry))this.used-=bytes;},
   pin:()=>{entry.pinned=true;},unpin:()=>{entry.pinned=false;},
   touch:()=>{if(this.entries.delete(entry))this.entries.add(entry);}};
 }
 snapshot(){
  const kinds:Record<ResidentKind,number>={encoded:0,decoded:0,transfer:0,model:0,geometry:0,raster:0};
  let pinned=0;
  for(const entry of this.entries){kinds[entry.kind]+=entry.bytes;if(entry.pinned)pinned+=entry.bytes;}
  return {used:this.used,highWater:this.highWater,declined:this.declined,owners:this.entries.size,
   limit:this.limit,evictions:this.evictions,kinds,pinned,untrackedNativeBytes:null};
 }
}
const MiB=1024**2;
// Disjoint quotas across the main thread and its single dedicated feed worker.
// No asynchronous byte credits can be spent twice. Preserve the existing
// renderer and numerical map allowances, even when other families are full.
export const chartCacheBudget=new ResidentBudget(128*MiB);
export const chartModelBudget=new ResidentBudget(64*MiB);
export const workerReadBudget=new ResidentBudget(128*MiB);
export const transferBudget=new ResidentBudget(64*MiB);
export const numericalMapLimit=64*MiB;
export const residentLimit=chartCacheBudget.limit+chartModelBudget.limit+workerReadBudget.limit+transferBudget.limit+numericalMapLimit;
export function mainResidency(){
 return {limit:residentLimit,cache:chartCacheBudget.snapshot(),models:chartModelBudget.snapshot()};
}
export function feedResidency(){
 return {reads:workerReadBudget.snapshot(),transfer:transferBudget.snapshot()};
}
