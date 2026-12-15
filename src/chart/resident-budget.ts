/** Main-thread retained cache estimates only. A refusal drops reusable work,
 * never an authoritative candle, coverage interval or active subscription. */
export class ResidentBudget {
 private used=0;
 private highWater=0;
 private declined=0;
 private owners=0;
 constructor(readonly limit:number){
  if(!Number.isSafeInteger(limit)||limit<1)throw Error('Invalid resident capacity');
 }
 reserve(bytes:number){
  if(!Number.isSafeInteger(bytes)||bytes<1)throw Error('Invalid reservation');
  if(bytes>this.limit-this.used){this.declined++;return undefined;}
  this.used+=bytes;this.owners++;this.highWater=Math.max(this.used,this.highWater);
  let live=true;
  return {bytes,release:()=>{
   if(!live)return;
   live=false;this.used-=bytes;this.owners--;
  }};
 }
 snapshot(){return {used:this.used,highWater:this.highWater,declined:this.declined,owners:this.owners,limit:this.limit};}
}
// Eight existing 16 MiB renderer allowances shared with fixed-range results.
// Browser-native paths, DOM, GPU and worker bytes are outside this estimate.
export const chartCacheBudget=new ResidentBudget(8*16*1024**2);
