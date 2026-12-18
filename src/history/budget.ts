import {numericalMapLimit} from '../chart/resident-budget';
import {sha256} from '@noble/hashes/sha2.js';
import {CapacityError,DemandOwner} from './demand-owner';
export const sharedDemand=import.meta.env.VITE_SHARED_DEMAND==='1';
const MiB=1024**2;
export const browserOwner=new DemandOwner({slots:3,family:2,serialGroup:['positioning','liquidation-chart','open-interest','cvd-history'],queue:64,products:32,leases:256,encoded:512*MiB,decoded:2048*MiB});
export const readLimits={encodedBytes:8*MiB,decodedBytes:32*MiB,rows:65536,deadlineMs:60000};
export function productId(scope:string,product:string){
 const bytes=sha256(new TextEncoder().encode(JSON.stringify([scope,product])));
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
export function windowFor(key:string){
 const query=new URLSearchParams(key.split('?')[1]?.split('#')[0]??'');
 const from=Number(query.get('from')),to=Number(query.get('to'));
 return Number.isSafeInteger(from)&&Number.isSafeInteger(to)&&to>from?{from,to}:{from:0,to:0};
}
export function productFor(layer:string,key:string){
 if(!key.includes('?'))return layer;
 const url=new URL(key,'http://local');
 for(const field of ['keys','from','to','beforeOrdinal','beforeFirstExecution','afterCursor','afterOrdinal','consumer','viewId'])url.searchParams.delete(field);
 url.searchParams.sort();
 return JSON.stringify([layer,url.origin,url.pathname,url.search]);
}

// Reserve members before dispatch so partially overlapping windows can join
// the original validated batch without splitting it into one HTTP call per tile.
export class SegmentBatches<T>{
 private groups=new Map<string,T[]>();
 private users=new WeakMap<T[],number>();
 reserve(items:T[],key:(item:T)=>string,size:number){
  const groups=new Set<T[]>(),missing:T[]=[];
  for(const item of items){
   const existing=this.groups.get(key(item));
   if(existing)groups.add(existing);else missing.push(item);
  }
  if(missing.length+this.groups.size>4096)throw new CapacityError('segment queue');
  for(let i=0;i<missing.length;i+=size){
   const batch=missing.slice(i,i+size);groups.add(batch);
   for(const item of batch)this.groups.set(key(item),batch);
  }
  for(const batch of groups)this.users.set(batch,(this.users.get(batch)??0)+1);
  return [...groups];
 }
 release(batch:T[],key:(item:T)=>string){
  const left=(this.users.get(batch)??1)-1;
  if(left){this.users.set(batch,left);return;}
  this.users.delete(batch);
  for(const item of batch)if(this.groups.get(key(item))===batch)this.groups.delete(key(item));
 }
}

// Two numerical caches share 64 MiB. OI can borrow unused space above its 32 MiB share.
export class ResidentBudget {
 private used=0;
 private owners=new Map<string,number>();
 constructor(readonly limit:number){}
 replace(owner:string,bytes:number){
  const next=this.used-(this.owners.get(owner)??0)+bytes;
  if(!Number.isSafeInteger(bytes)||bytes<0||next>this.limit)throw new CapacityError('resident bytes');
  this.used=next;
  if(bytes)this.owners.set(owner,bytes);else this.owners.delete(owner);
 }
 diagnostics(){return {residentBytes:this.used,residentLimit:this.limit};}
}
export const mapBudget=new ResidentBudget(numericalMapLimit);
