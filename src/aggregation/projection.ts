import {Decimal} from 'decimal.js';
import {CandleAggregator,type AggregatedCandle,type AggregatedCell,type AggregationCheckpoint,type AggregationOptions,type AggregationTrade} from './engine';
import {FormationKernel,type Assignment,type FormationCandle,type FormationCheckpoint,type FormationOptions} from './formation';
import {AGGREGATION_SESSION_LIMITS,observeUtcDay,type AggregationUtcDay} from './session-statistics';
import {aggregationSizeBoundaries,emptyAggregationSizes,observeAggregationSize,type AggregationSizeProfile} from './size-statistics';
import {SessionVwapReducer} from './session-vwap';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
export type ProjectionOptions=Pick<AggregationOptions,'rowPrice'|'tradeSizeBoundaries'|'sessionVwap'|'maxCells'>;
export function sizeUnion(profile:AggregationSizeProfile,requested:readonly string[]){
 const bounds=aggregationSizeBoundaries(profile.boundaries);
 if(requested.length>6)return null;
 const cuts=requested.map(v=>bounds.indexOf(v));
 if(cuts.some((cut,i)=>cut<0||i>0&&cut<=cuts[i-1]!))return null;
 let from=0;
 return [...cuts,6].map(end=>{
  const result={buy:'0',sell:'0',buyCount:0,sellCount:0};
  for(;from<=end;from++){
   const cell=profile.cells[from]!;
   result.buy=new Exact(result.buy).add(cell.buy).toString();
   result.sell=new Exact(result.sell).add(cell.sell).toString();
   result.buyCount+=cell.buyCount;result.sellCount+=cell.sellCount;
  }
  return result;
 });
}

/** An adapter consumes assignments only. It never evaluates a price threshold.
 * A failed adapter invalidates its scratch page, including its cursor. */
export class Projection {
 readonly key:string;
 readonly legacy:CandleAggregator;
 private readonly width:Decimal;
 private readonly limit:number;
 private readonly bounds?:string[];
 private readonly vwap?:SessionVwapReducer;
 private cells=new Map<string,AggregatedCell>();
 private days=new Map<number,AggregationUtcDay>();
 private sizes?:AggregationSizeProfile;
 constructor(options:FormationOptions,settings:ProjectionOptions,formation:string){
  if(Object.keys(settings).some(k=>!['rowPrice','tradeSizeBoundaries','sessionVwap','maxCells'].includes(k))||
   settings.sessionVwap&&Object.keys(settings.sessionVwap).join(',')!=='anchorFrom')throw Error('Invalid projection parameters');
  this.legacy=new CandleAggregator({...options,...settings});
  this.width=new Exact(settings.rowPrice);this.limit=settings.maxCells??18000;
  if(settings.tradeSizeBoundaries)this.bounds=aggregationSizeBoundaries(settings.tradeSizeBoundaries);
  if(settings.sessionVwap)this.vwap=new SessionVwapReducer(settings.sessionVwap.anchorFrom);
  this.key=JSON.stringify(['projection:1',formation,this.width.toString(),this.bounds??null,this.vwap?.anchorFrom??null]);
 }
 private snapshot(b:FormationCandle,through:number):AggregatedCandle{
  const {trades,firstExecution,lastExecution,closed,...base}=b;
  return {...base,utcDays:Array.from(this.days.values(),p=>({...p})),trades,firstExecution,lastExecution,closed,
   cells:Array.from(this.cells.values(),c=>({...c})).sort((a,b)=>new Exact(a.price).cmp(b.price)),
   ...(this.sizes?{tradeSizes:structuredClone(this.sizes)}:{}),...(this.vwap?{sessionVwap:this.vwap.candleSnapshot(through)}:{})};
 }
 private finish(b:FormationCandle){
  const through=b.bucketEndMs??b.closeTimeMs,result=this.snapshot(b,through);
  this.vwap?.closeCandle(through);this.cells.clear();this.days.clear();this.sizes=undefined;
  return result;
 }
 observe(trade:AggregationTrade,a:Extract<Assignment,{duplicate:false}>){
  const {closed,member,price,qty,quote}=a;
  // Time closes the previous bucket before assignment. TRev closes after it.
  const prior=closed&&closed.ordinal!==member.ordinal?this.finish(closed):null;
  const day=Math.floor(trade.timeMs/AGGREGATION_SESSION_LIMITS.dayMs)*AGGREGATION_SESSION_LIMITS.dayMs;
  if(!this.days.has(day)&&this.days.size>=AGGREGATION_SESSION_LIMITS.daysPerCandle)throw Error('Aggregation UTC day budget exceeded');
  if(this.vwap&&trade.timeMs<this.vwap.anchorFrom)throw Error('Execution predates session VWAP coverage');
  observeUtcDay(this.days,{id:trade.id,timeMs:trade.timeMs,price,quantity:qty});
  this.vwap?.observe(this.days.get(day)!,member);
  if(this.bounds)observeAggregationSize(this.sizes??=emptyAggregationSizes(this.bounds),trade.side,quote);
  const key=price.div(this.width).floor().mul(this.width).toString();
  if(!this.cells.has(key)&&this.cells.size>=this.limit)throw Error('Footprint cell budget exceeded');
  const cell=this.cells.get(key)??{price:key,buy:'0',sell:'0',buyNotional:'0',sellNotional:'0',trades:0};
  const side=trade.side,notional=side==='buy'?'buyNotional':'sellNotional';
  cell[side]=new Exact(cell[side]).add(qty).toString();
  cell[notional]=new Exact(cell[notional]).add(quote).toString();
  cell.trades++;this.cells.set(key,cell);
  return prior??(closed?this.finish(closed):null);
 }
 checkpoint(c:FormationCheckpoint):AggregationCheckpoint{
  return {...c,sourceTotals:{...c.sourceTotals},dedup:c.dedup.map(([id,fp])=>[id,fp]),version:4,key:this.legacy.key,current:c.current?this.snapshot(c.current,c.time):null,
   ...(this.vwap?{sessionVwap:this.vwap.checkpoint()}:{})};
 }
 restore(value:AggregationCheckpoint){
  this.legacy.restore(value);
  const c=this.legacy.checkpoint();
  this.vwap?.restore(c.sessionVwap,c.sourceTotals,c.current,c.time);
  this.cells=new Map(c.current?.cells.map(cell=>[cell.price,cell]));
  this.days=new Map(c.current?.utcDays.map(part=>[part.day,part]));
  this.sizes=c.current?.tradeSizes;
  const {sessionVwap,...rest}=c;
  if(!rest.current)return {...rest,current:null};
  const {cells,utcDays,tradeSizes,sessionVwap:points,...bar}=rest.current;
  return {...rest,current:bar};
 }
}
export interface ProjectionCheckpoint {version:1;key:string;revision:number;cursor:string|null;payload:AggregationCheckpoint}
export interface FormationPage {formation:FormationCheckpoint;revision:number;projections:ProjectionCheckpoint[]}

/** Page-local scratch. Publish only the returned value. A projection change
 * mid-candle needs independently replayed sufficient input at this cursor. */
export function formPage(options:FormationOptions,settings:ProjectionOptions[],trades:readonly AggregationTrade[],previous?:FormationPage){
 if(!Array.isArray(settings)||settings.length>16||!Array.isArray(trades)||trades.length>2000)throw Error('Formation page capacity');
 const kernel=new FormationKernel(options),views=settings.map(s=>new Projection(options,s,kernel.key));
 if(new Set(views.map(v=>v.key)).size!==views.length)throw Error('Repeated projection');
 if(previous){
  if(!Array.isArray(previous.projections)||previous.projections.length>16||new Set(previous.projections.map(p=>p.key)).size!==previous.projections.length)throw Error('Invalid projection set');
  if(!Number.isSafeInteger(previous.revision)||previous.revision<0||previous.revision>=Number.MAX_SAFE_INTEGER)throw Error('Invalid formation revision');
  kernel.restore(previous.formation);
  const checkpoint=kernel.checkpoint();
  for(const view of views){
   const p=previous.projections.find(p=>p.key===view.key);
   if(!p||p.version!==1||p.revision!==previous.revision||p.cursor!==checkpoint.sequence)throw Error('Projection replay required');
   const adapted=view.restore(p.payload);
   if(JSON.stringify({...adapted,version:1,key:kernel.key})!==JSON.stringify(checkpoint))throw Error('Projection membership mismatch');
  }
 }
 const closed:FormationCandle[]=[],projected=views.map(():AggregatedCandle[]=>[]);
 for(const trade of trades){
  const a=kernel.push(trade);if(a.duplicate===true)continue;
  if(a.closed)closed.push(a.closed);
  views.forEach((v,i)=>{const result=v.observe(trade,a);if(result)projected[i]!.push(result);});
 }
 const formation=kernel.checkpoint(),revision=(previous?.revision??0)+1;
 const projections=views.map((view):ProjectionCheckpoint=>({version:1,key:view.key,revision,cursor:formation.sequence,payload:view.checkpoint(formation)}));
 return {closed,projected,checkpoint:{formation,revision,projections}};
}

/** One disposable legacy build page. Callers discard the entire reducer
 * on error and publish only after the existing page and wire checks pass. */
export function resumeProjectedPage(options:FormationOptions,settings:ProjectionOptions,previous:AggregationCheckpoint){
 const kernel=new FormationKernel(options),view=new Projection(options,settings,kernel.key);
 const adapted=view.restore(previous);
 kernel.restore({...adapted,version:1,key:kernel.key});
 let failed=false;
 return {
  push(trade:AggregationTrade){
   if(failed)throw Error('Discard failed formation page');
   try{
    const a=kernel.push(trade);
    if(a.duplicate===true)return {closed:null,duplicate:true};
    return {closed:view.observe(trade,a),duplicate:false};
   }catch(error){failed=true;throw error;}
  },
  checkpoint(){
   if(failed)throw Error('Discard failed formation page');
   return view.checkpoint(kernel.checkpoint());
  }
 };
}

/** Addition at a clean boundary requires no older membership for cells and
 * size bands. VWAP still needs its session prefix. Never seed a partial bar. */
export function attachAtBoundary(options:FormationOptions,settings:ProjectionOptions,previous:FormationPage):FormationPage{
 const kernel=new FormationKernel(options);
 kernel.restore(previous.formation);
 const c=kernel.checkpoint(),view=new Projection(options,settings,kernel.key);
 if(c.current||settings.sessionVwap&&c.sequence!==null)throw Error('Projection replay required');
 if(previous.projections.length>=16||previous.projections.some(p=>p.key===view.key))throw Error('Invalid projection admission');
 const payload=view.checkpoint(c);
 view.legacy.restore(payload);
 return {...previous,projections:[...previous.projections,{version:1,key:view.key,revision:previous.revision,cursor:c.sequence,payload}]};
}
