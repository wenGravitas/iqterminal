import type {Listing} from '../market-identity';
import {nativeTickerEligible} from '../ticker/model';
import {CVD_MAX_POINTS,CVD_STEP,type CvdBucket,type CvdCalculationInput} from './cvd';
import {cvdAdd,cvdDecimal} from './cvd-exact-decimal';
import {multiplyDecimalText} from './decimal';
import {footprintExecutionMatches,type NormalizedExecution} from './footprint';

const MAX_BATCH=2048,MAX_RECENT=8192,MAX_GAPS=512;
const plainPositive=(value:unknown):value is string=>typeof value==='string'&&value.length<=40&&/^(0|[1-9]\d*)(?:\.\d+)?$/.test(value)&&Number(value)>0&&Number.isFinite(Number(value));
/** Session observations, not accepted/durable history. The caller owns the
 * shared execution subscription and fresh catalogue authorization. No IO here. */
export class NativeCvdObservations {
 private readonly instrument:Listing;
 private rows=new Map<number,CvdBucket>();private recent=new Map<string,string>();
 private gaps:CvdCalculationInput['coverage']['gaps']=[];private revision=0;
 private retiredId=0n;
 private floor=0;private first:number;private end:number;private barrier?:string;
 constructor(instrument:Listing,started:number){
  if(!nativeTickerEligible({...instrument,status:'active'})||!Number.isSafeInteger(started)||started<0)throw Error('Invalid native CVD profile');
  this.instrument={...instrument};this.first=started;this.end=started;
 }
 get failure(){return this.barrier;}
 /** Validate a whole batch before committing any financial contribution or ID.
  * Repeated IDs with different economics establish a sticky integrity barrier. */
 ingest(trades:readonly NormalizedExecution[],now:number):CvdBucket[]{
  if(this.barrier)throw Error(this.barrier);
  try{
   if(!Number.isSafeInteger(now)||now<0||trades.length>MAX_BATCH)throw Error('Native CVD observation capacity');
   const changed=new Map<number,CvdBucket>(),ids=new Map<string,string>(),revision=this.revision+1;
   if(!Number.isSafeInteger(revision))throw Error('Native CVD revision capacity');
   const latest=Math.max(now,this.end-1,...trades.map(t=>Number.isSafeInteger(t.timeMs)&&t.timeMs<=now+5000?t.timeMs:now));
   const floor=Math.max(this.floor,Math.max(0,Math.floor(latest/CVD_STEP)-(CVD_MAX_POINTS-1))*CVD_STEP);
   let first=this.first,end=this.end,lateFrom=Infinity,lateTo=0,retiredFrom=Infinity,retiredTo=0;
   for(const t of trades){
    if(!footprintExecutionMatches(this.instrument,t)||!Number.isSafeInteger(t.timeMs)||t.timeMs<0||t.timeMs>now+5000
      ||!Number.isSafeInteger(t.eventTimeMs)||t.eventTimeMs<0||!['buy','sell'].includes(t.side)
      ||!plainPositive(t.priceText)||!plainPositive(t.quantityText)||Number(t.priceText)!==t.price||Number(t.quantityText)!==t.quantity
      ||typeof t.quoteNotionalText!=='string'||cvdDecimal(t.quoteNotionalText)!==multiplyDecimalText(t.priceText,t.quantityText))throw Error('Invalid native CVD execution identity or economics');
    const signature=JSON.stringify([t.timeMs,cvdDecimal(t.priceText),cvdDecimal(t.quantityText),cvdDecimal(t.quoteNotionalText),t.side]);
    const prior=ids.get(t.executionId)??this.recent.get(t.executionId);
    if(prior!==undefined){if(prior!==signature)throw Error('Conflicting native CVD execution identity; retained observations require review');continue;}
    const time=Math.floor(t.timeMs/CVD_STEP)*CVD_STEP;
    // IDs need not arrive in order. Once an ID has left the bounded ledger,
    // do not guess whether an older ID is a replay or an unseen late trade.
    // Excluding it with explicit coverage loss cannot duplicate accepted flow.
    if(BigInt(t.executionId.slice(`${this.instrument.id}:trade:`.length))<=this.retiredId){retiredFrom=Math.min(retiredFrom,time);retiredTo=Math.max(retiredTo,time+CVD_STEP);continue;}
    ids.set(t.executionId,signature);
    if(time<floor){lateFrom=Math.min(lateFrom,time);lateTo=Math.max(lateTo,time+CVD_STEP);continue;}
    const old=changed.get(time)??this.rows.get(time),sign=t.side==='sell'?'-':'';
    const baseText=cvdAdd(old?.baseText??'0',sign+t.quantityText),quoteText=cvdAdd(old?.quoteText??'0',sign+t.quoteNotionalText);
    const base=Number(baseText),quote=Number(quoteText);
    if(!Number.isFinite(base)||!Number.isFinite(quote))throw Error('Native CVD numeric capacity');
    changed.set(time,{time,base,quote,baseText,quoteText,revision});
    first=Math.min(first,t.timeMs);end=Math.max(end,t.timeMs+1);
   }
   for(const [time,row]of changed)this.rows.set(time,row);
   for(const [id,signature]of ids)this.recent.set(id,signature);
   while(this.recent.size>MAX_RECENT){const id=this.recent.keys().next().value!,native=BigInt(id.slice(`${this.instrument.id}:trade:`.length));if(native>this.retiredId)this.retiredId=native;this.recent.delete(id);}
   for(const time of this.rows.keys())if(time<floor)this.rows.delete(time);
   this.floor=floor;this.first=first;this.end=end;this.revision=revision;
   // Old observations cannot repair retired coverage or change its carry-in.
   if(lateTo)this.markGap(lateFrom,lateTo,'Execution outside retained observation window');
   if(retiredTo)this.markGap(retiredFrom,retiredTo,'Execution outside retained identity window');
   return [...changed.values()].map(row=>({...row}));
  }catch(error){this.barrier=error instanceof Error?error.message:'Invalid native CVD observations';throw error;}
 }
 markGap(from:number,to:number,reason='Unrepaired native execution gap'){
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||from>=to)throw Error('Invalid native CVD gap');
  const sorted=[...this.gaps,{from,to,reason}].sort((a,b)=>a.from-b.from),merged:typeof this.gaps=[];
  for(const gap of sorted){const last=merged.at(-1);if(last&&gap.from<=last.to){last.to=Math.max(last.to,gap.to);last.reason='Unrepaired native execution gap';}else merged.push({...gap});}
  // Compact, never discard a known gap to imply continuity at the capacity cap.
  while(merged.length>MAX_GAPS){const a=merged.shift()!,b=merged[0]!;b.from=a.from;b.reason='Compacted native execution gaps';}
  this.gaps=merged;
 }
 input(now:number,snapshot=true,buckets?:CvdBucket[]):CvdCalculationInput{
  const to=Math.max(this.floor+CVD_STEP,Math.ceil(Math.max(now+1,this.end)/CVD_STEP)*CVD_STEP);
  const from=Math.max(this.floor,to-CVD_MAX_POINTS*CVD_STEP);
  return {from,to,asOf:now,snapshot,buckets:(buckets??[...this.rows.values()]).filter(b=>b.time>=from&&b.time<to).map(b=>({...b})),
   coverage:{from:Math.max(from,this.first),to:Math.max(from,this.end),gaps:this.gaps.map(g=>({...g}))}};
 }
 diagnostics(){return {buckets:this.rows.size,recent:this.recent.size,gaps:this.gaps.length,revision:this.revision,barrier:this.barrier};}
}
