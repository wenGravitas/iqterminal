import type {Listing} from '../market-identity';
import {nativeTickerEligible} from '../ticker/model';
import type {ExecutionFeed} from './bybit-service';
import type {Status} from './protocol';
import {CvdCalculation,type CvdRequest,type CvdSeries,type CvdDisplaySource} from './cvd';
import {NativeCvdObservations} from './native-cvd-observations';

interface Provider{current(saved:Listing):Listing|null;get(saved:Listing):{feed:ExecutionFeed;instrument:Listing}|undefined;refresh?():void}
export type NativeCvdFrame=CvdSeries&{instrument:Listing};
interface Consumer{id:string;callback:(frame:NativeCvdFrame)=>void;key:string}
interface Calculation{calc:CvdCalculation;request:CvdRequest;ids:Set<string>;pending?:NativeCvdFrame}
interface Source{instrument:Listing;observations:NativeCvdObservations;calculations:Map<string,Calculation>;consumers:Map<string,Consumer>;release?:()=>void;binding:number;status:Status;lastRetry:number;interrupted:number;blocked?:string}
const identity=(m:Listing)=>JSON.stringify([m.id,m.venue,m.product,m.native,m.base,m.quote,m.settlement,m.namespace,m.quantityUnit??'base',m.deployer]);
/** Source adapter shared by incumbent CVD coordinators. The execution pool owns
 * all transport; this owner only retains bounded session observations/calculations.
 * Legacy accepted-history readers and authority are deliberately not involved. */
export class NativeCvdSourcePool{
 private sources=new Map<string,Source>();private timer?:ReturnType<typeof setInterval>;private dead=false;
 constructor(private provider:Provider,private now=Date.now){}
 get activeSources(){return [...this.sources.values()].filter(s=>s.consumers.size).length;}
 hasSource(id:string){return !!this.sources.get(id)?.consumers.size;}
 trimIdle(maximum:number){for(const [id,s]of this.sources)if(this.sources.size>maximum&&!s.consumers.size)this.sources.delete(id);}
 has(id:string,instrumentId:string){return !!this.sources.get(instrumentId)?.consumers.has(id);}
 snapshot(id:string,instrumentId:string){const s=this.sources.get(instrumentId),c=s?.consumers.get(id),g=c&&s?.calculations.get(c.key);return s&&g?this.frame(s,g,true):undefined;}
 acquire(id:string,instrument:Listing,request:CvdRequest,callback:(frame:NativeCvdFrame)=>void){
  const rejected=(message:string)=>{callback({source:instrument.id as CvdDisplaySource,instrument:{...instrument},points:[],snapshot:true,removeBefore:0,coverage:{from:0,to:0,gaps:[]},status:'unavailable',message,asOf:0});return ()=>{};};
  if(this.dead||!nativeTickerEligible({...instrument,status:'active'}))return rejected('Native CVD source unavailable.');
  if(!['daily','weekly','continuous','custom'].includes(request.anchor)||![request.origin,request.custom].every(t=>Number.isSafeInteger(t)&&t>=0))return rejected('Invalid native CVD anchor.');
  const key=JSON.stringify([request.anchor,request.origin,request.custom]);
  let s=this.sources.get(instrument.id);
  if(s&&identity(s.instrument)!==identity(instrument))return rejected('Native CVD source profile changed; retained observations require review.');
  if(!s&&this.sources.size>=3){const idle=[...this.sources].find(([,source])=>!source.consumers.size);if(idle)this.sources.delete(idle[0]);}
  if(!s&&this.sources.size>=3)return rejected('CVD source capacity reached; close another source, then Retry.');
  if(!s){const started=this.now();s={instrument:{...instrument},observations:new NativeCvdObservations(instrument,started),calculations:new Map(),consumers:new Map(),binding:0,status:{state:'loading',message:'Connecting native CVD',lastUpdate:0},lastRetry:-Infinity,interrupted:started};this.sources.set(instrument.id,s);}
  if(s.consumers.has(id)||s.consumers.size>=8)return rejected('Native CVD consumer capacity reached.');
  let group=s.calculations.get(key);
  if(!group&&s.calculations.size>=8){const idle=[...s.calculations].find(([,g])=>!g.ids.size);if(idle)s.calculations.delete(idle[0]);}
  if(!group&&s.calculations.size>=8)return rejected('Native CVD calculation capacity reached.');
  if(!group){group={calc:new CvdCalculation({...request,sources:[]},true),request:{...request,sources:[]},ids:new Set()};group.calc.apply(s.observations.input(this.now()));s.calculations.set(key,group);}
  const consumer={id,callback,key};group.ids.add(id);s.consumers.set(id,consumer);
  group.pending=this.frame(s,group,true);
  if(!s.release&&!s.blocked)this.bind(s);
  if(!this.timer)this.timer=setInterval(()=>this.flush(),250);
  this.flush();let released=false;const source=s;
  return ()=>{if(released)return;released=true;if(source.consumers.get(id)!==consumer)return;source.consumers.delete(id);source.calculations.get(key)?.ids.delete(id);
   if(!source.consumers.size){source.binding++;source.release?.();source.release=undefined;source.interrupted=this.now();for(const g of source.calculations.values())g.pending=undefined;}
   if(![...this.sources.values()].some(v=>v.consumers.size)){clearInterval(this.timer);this.timer=undefined;}
  };
 }
 private frame(s:Source,g:Calculation,snapshot:boolean,points=g.calc.snapshot()):NativeCvdFrame{
  const input=s.observations.input(this.now(),false,[]);
  return {source:s.instrument.id as CvdDisplaySource,instrument:{...s.instrument},points:points.map(p=>({...p})),snapshot,removeBefore:input.from+60000,coverage:input.coverage,status:s.blocked?'unavailable':s.status.state==='live'?'live':g.calc.snapshot().length?'stale':s.status.state==='failed'?'unavailable':'awaiting',
   message:s.blocked??`${s.status.message} · ordinary session trades only; no historical backfill`,asOf:this.now(),stepMs:60000};
 }
 private bind(s:Source){
  const binding=++s.binding;
  const current=this.provider.current(s.instrument),resolved=this.provider.get(s.instrument);
  if(!current||current.status!=='active'||identity(current)!==identity(s.instrument)||!resolved||identity(resolved.instrument)!==identity(s.instrument)){this.provider.refresh?.();s.status={...s.status,state:'failed',message:'Current native CVD metadata unavailable; refresh catalogue and Retry.'};this.queue(s);return;}
  try{const release=resolved.feed.subscribeExecutions(`native-cvd:${s.instrument.id}`,(trades,status)=>{
   if(this.dead||this.sources.get(s.instrument.id)!==s||s.binding!==binding||s.blocked)return;
   const current=this.provider.current(s.instrument);
   if(!current||current.status!=='active'||identity(current)!==identity(s.instrument)){s.interrupted=this.now();s.binding++;s.release?.();s.release=undefined;s.status={...status,state:'failed',message:'Native CVD metadata changed; retained observations require review.'};this.queue(s);return;}
   const now=this.now();
   if(status.state!=='live'&&s.status.state==='live')s.interrupted=now;
   if(status.state==='live'&&s.interrupted){if(now>s.interrupted)s.observations.markGap(s.interrupted,now);s.interrupted=0;}
   s.status=status;
   try{
    const changed=s.observations.ingest(trades,now);
    for(const g of s.calculations.values()){
     const points=g.calc.apply(s.observations.input(now,false,changed));
     if(g.ids.size)g.pending=this.frame(s,g,!!g.pending,g.pending?g.calc.snapshot():points);
    }
   }catch(error){s.blocked=error instanceof Error?error.message:'Invalid native CVD observations';s.binding++;s.release?.();s.release=undefined;this.queue(s);}
  });
  if(s.binding!==binding||this.dead||!s.consumers.size)release();else s.release=release;
  }catch(error){s.status={...s.status,state:'failed',message:error instanceof Error?error.message:'Native CVD subscription unavailable'};this.queue(s);}
 }
 private queue(s:Source){for(const g of s.calculations.values())if(g.ids.size)g.pending=this.frame(s,g,true);}
 flush(){for(const s of this.sources.values())for(const g of s.calculations.values())if(g.pending){const frame=g.pending;g.pending=undefined;for(const id of g.ids){const c=s.consumers.get(id);if(c)c.callback({...frame,instrument:{...frame.instrument},points:frame.points.map(p=>({...p})),coverage:structuredClone(frame.coverage)});}}}
 retry(id:string){for(const s of this.sources.values())if(s.consumers.has(id)&&this.now()-s.lastRetry>=1000){s.lastRetry=this.now();if(!s.blocked&&s.status.state!=='live'){s.binding++;s.release?.();s.release=undefined;this.bind(s);}this.queue(s);}this.flush();}
 catalogueUpdated(){for(const s of this.sources.values()){
  if(!s.consumers.size||s.blocked)continue;const current=this.provider.current(s.instrument);
  if(!current||current.status!=='active'||identity(current)!==identity(s.instrument)){
   if(s.release){s.interrupted=this.now();s.binding++;s.release();s.release=undefined;}
   s.status={...s.status,state:'failed',message:'Current native CVD metadata unavailable; refresh catalogue and Retry.'};this.queue(s);
  }else if(!s.release)this.retry(s.consumers.keys().next().value!);
 }this.flush();}
 diagnostics(){return {sources:this.sources.size,consumers:[...this.sources.values()].reduce((n,s)=>n+s.consumers.size,0),entries:[...this.sources.values()].map(s=>({source:s.instrument.id,calculations:s.calculations.size,...s.observations.diagnostics()}))};}
 dispose(){this.dead=true;clearInterval(this.timer);this.timer=undefined;for(const s of this.sources.values()){s.binding++;s.release?.();s.release=undefined;}this.sources.clear();}
}
