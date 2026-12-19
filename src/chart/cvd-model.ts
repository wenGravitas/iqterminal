import { cvdAnchorAt, cvdTotalsPlan, cvdIncluded, cvdUnit, cvdDisplaySourceLabel, CVD_STEP, type CvdPoint,type CvdSeries,type CvdSettings } from '../feed/cvd';
import type { Candle } from '../feed/protocol';
import {cvdAdd} from '../feed/cvd-exact-decimal';
export interface CvdLinePoint {time:number;sampleEnd?:number;axis?:number;period:number;value:number|null;partial:boolean}
export interface CvdLine {id:string;name:string;points:CvdLinePoint[];filtered:boolean;stepMs?:number}
export interface CvdNumericProjection {
  plotKey:string;title:string;unit:string;sourceScope:string;values:(number|null)[];
  resets:{fromTime:number;reason:string}[];quality:'complete'|'partial'|'stale'|'unavailable';available:boolean;
}
export function cvdLowerBound<T>(rows:readonly T[],time:number,get:(row:T)=>number){let l=0,h=rows.length;while(l<h){const m=(l+h)>>>1;if(get(rows[m]!)<time)l=m+1;else h=m;}return l;}
function cvdGroupKey(id:string){let hash=2166136261;for(const char of id)hash=Math.imul(hash^char.charCodeAt(0),16777619);return `${id.replace(/[^A-Za-z0-9]/g,'').slice(0,16)||'Group'}${(hash>>>0).toString(36)}`;}
export function cvdNumericPlotKey(id:string,unit:string){
  const suffix=unit==='BTC'?'Btc':unit==='USDT'?'Usdt':`Unit${cvdGroupKey(unit)}`;
  if(id==='total')return `cvdTotal${suffix}`;
  if(id.startsWith('group:'))return `cvdGroup${cvdGroupKey(id.slice(6))}${suffix}`;
  const venue=id==='binance:spot'?'BinanceSpot':id==='binance:perpetual'?'BinancePerpetual':id==='bybit:perpetual'?'BybitPerpetual':`Source${cvdGroupKey(id)}`;
  return `cvdVenue${venue}${suffix}`;
}
export class CvdPlotModel {
  /** Counts real derivation work; cached draw/readout lookups do not count. */
  readonly work={calculationPasses:0,pointsDerived:0};
  readonly sources=new Map<string,CvdSeries>();readonly lines=new Map<string,CvdLine>();
  private eventPrefix?:{ends:readonly number[];axes:readonly number[]|undefined;key:string;closed:number;confirmed:number};
  private first=Infinity;private times:number[]=[];private dirtyTimes=false;private key='';
  update(series:CvdSeries){
    const previous=this.sources.get(series.source);
    if(series.snapshot||!previous){this.sources.set(series.source,{...series,points:[...series.points]});this.first=-Infinity;this.dirtyTimes=true;return;}
    const rows=previous.points;
    for(const p of series.points){const i=cvdLowerBound(rows,p.time,p=>p.time);if(rows[i]?.time===p.time)rows[i]=p;else{rows.splice(i,0,p);this.dirtyTimes=true;}this.first=Math.min(this.first,p.time);}
    const start=cvdLowerBound(rows,series.removeBefore,p=>p.time);if(start){rows.splice(0,start);this.dirtyTimes=true;this.first=-Infinity;}
    if(previous.status!==series.status)this.first=-Infinity;
    this.sources.set(series.source,{...series,points:rows});
  }
  derive(settings:CvdSettings,unit:'btc'|'usdt'){
    this.eventPrefix=undefined;
    const included=cvdIncluded(settings),denomination=cvdUnit(settings,unit);
    const key=JSON.stringify([included,settings.nativeInstruments,settings.groups,settings.mode,settings.anchor,settings.origin,settings.custom,unit]);
    if(key!==this.key){this.first=-Infinity;this.key=key;this.dirtyTimes=true;}
    if(this.first===Infinity)return;
    this.work.calculationPasses++;
    if(this.dirtyTimes){this.times=[...new Set(included.flatMap(source=>this.sources.get(source)?.points.map(p=>p.time)??[]))].sort((a,b)=>a-b);this.dirtyTimes=false;}
    const wanted=['total',...(settings.mode==='venues'?included:settings.groups.map(g=>g.id))];
    for(const id of this.lines.keys())if(!wanted.includes(id))this.lines.delete(id);
    for(const id of wanted){
      let line=this.lines.get(id);if(!line){line={id,name:id==='total'?'Total':settings.groups.find(g=>g.id===id)?.name??cvdDisplaySourceLabel(id,settings),points:[],filtered:false};this.lines.set(id,line);}
      const members=id==='total'?included:included.includes(id as CvdSettings['sources'][number])?[id]:settings.groups.find(g=>g.id===id)?.markets??[];
      line.stepMs=Math.min(...members.map(source=>this.sources.get(source)?.stepMs??CVD_STEP));if(!Number.isFinite(line.stepMs))line.stepMs=CVD_STEP;
      line.points.splice(cvdLowerBound(line.points,this.first,p=>p.time));
    }
    const start=cvdLowerBound(this.times,this.first,t=>t);this.work.pointsDerived+=this.times.length-start;
    if(start===this.times.length){this.first=Infinity;return;}
    const totals=cvdTotalsPlan(included,settings.mode==='aggregations'?settings.groups:[]);
    const values=new Map<string,{value:number;text?:string;observed:boolean;partial:boolean}>();
    // Seek once at the dirty boundary and walk each sorted series alongside
    // the timeline. Uneven grids still carry only the latest eligible point.
    const cursors=included.map(id=>{
      const series=this.sources.get(id),points=series?.points??[];
      return {id,series,points,at:cvdLowerBound(points,this.times[start]!,p=>p.time)-1,
        line:settings.mode==='venues'?this.lines.get(id):undefined};
    });
    for(let index=start;index<this.times.length;index++){
      const time=this.times[index]!,period=cvdAnchorAt(time-1,settings);
      values.clear();
      let stale=false;
      for(const cursor of cursors){
        const {id,series,points,line}=cursor;
        stale||=!series||series.status!=='live'&&time>series.coverage.to;
        while(cursor.at+1<points.length&&points[cursor.at+1]!.time<=time)cursor.at++;
        const p=points[cursor.at];if(!denomination||!p||p.period!==period||!p.available)continue;
        const text=unit==='btc'?p.baseText:p.quoteText,observed=(p.observed||text!==undefined&&p.available)&&p.time===time;
        const value=unit==='btc'?p.base:p.quote;
        values.set(id,{value,text,observed,partial:p.partial});
        line?.points.push({time,period,value:observed?value:null,partial:p.partial});
      }
      const result=totals(values);
      this.lines.get('total')!.points.push({time,period,value:result.total.value,partial:result.total.partial||stale});
      if(settings.mode==='aggregations')for(const group of result.groups){
        const line=this.lines.get(group.id)!;line.name=group.name;line.filtered=group.filtered;
        line.points.push({time,period,value:group.value,partial:group.partial||stale});
      }
    }
    this.first=Infinity;
  }
  /**
   * Event candles share real timestamps, so their samples are aligned to the
   * host candles themselves and plotted on the supplied ordinal/execution axis.
   * The source-time derivation stays authoritative for time charts.
   */
  deriveEvent(settings:CvdSettings,unit:'btc'|'usdt',candles:readonly Candle[],intervalMs:number,now:number,ends?:readonly number[],axes?:readonly number[],changedFrom=-Infinity,hostFrom?:number){
    if(!Number.isSafeInteger(intervalMs)||intervalMs<=0)return;
    const included=cvdIncluded(settings),length=Math.min(candles.length,5000),offset=candles.length-length;
    const configured=[{id:'total',name:'Total',markets:[...included],filtered:false},
      ...included.map(id=>({id,name:cvdDisplaySourceLabel(id,settings),markets:[id],filtered:false})),
      ...settings.groups.map(group=>({id:`group:${group.id}`,name:group.name,markets:group.markets,filtered:group.markets.some(id=>!included.includes(id as CvdSettings['sources'][number]))}))];
    const wanted=configured.filter(line=>line.id==='total'
      ||(line.id.startsWith('group:')?settings.mode==='aggregations':settings.mode==='venues'));
    // A host suffix is attested by the merge revision. A source change uses
    // actual close times, including every member of an equal-end run.
    const key=JSON.stringify([settings,unit,intervalMs]),prior=this.eventPrefix;
    const confirmed=Math.min(...included.map(id=>{
      const s=this.sources.get(id);
      return !s?-Infinity:s.status==='live'?s.asOf:s.coverage.to;
    }));
    let start=0,closed=0;
    if(ends&&ends.length===length&&prior&&prior.ends===ends&&prior.axes===axes&&prior.key===key&&
       hostFrom!==undefined&&hostFrom>0&&hostFrom<=length&&
       wanted.every(line=>(this.lines.get(line.id)?.points.length??0)>=hostFrom)){
      start=Math.min(prior.closed,hostFrom);
      if(confirmed!==prior.confirmed)
        start=Math.min(start,cvdLowerBound(ends,Math.min(confirmed,prior.confirmed),t=>t));
      closed=start;
      for(let i=start;i<length;i++){
        if(!Number.isFinite(ends[i])||i>0&&ends[i]!<ends[i-1]!){start=0;closed=0;break;}
        if(i===closed&&candles[offset+i]!.closed)closed++;
      }
    }else if(ends&&ends.length===length&&prior&&prior.ends===ends&&prior.axes===axes&&prior.key===key&&
       Number.isFinite(changedFrom)&&wanted.every(line=>this.lines.get(line.id)?.points.length===length)){
      // An execution timestamp can map to multiple event candles. Include
      // the entire equal-end run and always revisit developing candles.
      start=Math.min(prior.closed,cvdLowerBound(ends,Math.min(changedFrom,prior.confirmed,confirmed),t=>t));
      closed=prior.closed;
    }
    this.eventPrefix=undefined;
    if(!start){
      closed=0;this.lines.clear();
      for(const line of wanted)this.lines.set(line.id,{id:line.id,name:line.name,filtered:line.filtered,points:[]});
      if(ends&&ends.length===length){
        while(closed<length&&candles[offset+closed]!.closed)closed++;
        if(ends.some((end,i)=>!Number.isFinite(end)||i>0&&end<ends[i-1]!))closed=0;
      }
    }else for(const line of wanted)this.lines.get(line.id)!.points.length=start;
    this.work.calculationPasses++;this.work.pointsDerived+=length-start;
    const totals=cvdTotalsPlan(included,settings.mode==='aggregations'?settings.groups:[]);
    for(let index=start;index<length;index++){
      const candle=candles[offset+index]!,end=ends?.length===length?ends[index]!:candle.aggregationEndMs??candle.t+intervalMs;
      const samples=new Map<string,{value:number;text?:string;period:number;partial:boolean;stale:boolean}>();let stale=false;
      for(const source of included){
        const series=this.sources.get(source),sample=series&&projectSourcePoint(series,candle,end,now,settings,unit);
        if(sample)samples.set(source,sample);
        if(series?.status==='stale')stale=true;
      }
      const values=new Map([...samples].map(([id,sample])=>[id,{value:sample.value,text:sample.text,period:sample.period,observed:true,partial:sample.partial}]));
      const result=totals(values);
      const period=cvdAnchorAt((candle.closed?end:Math.min(end,now))-1,settings),axis=axes?.[index]??candle.t;
      for(const line of wanted){
        let value:number|null=null,partial=false;
        if(line.id==='total'){const total=result.total;value=total.value;partial=total.partial;}
        else if(line.id.startsWith('group:')){const group=result.groups.find(candidate=>`group:${candidate.id}`===line.id);if(group){value=group.value;partial=group.partial;}else partial=true;}
        else{const sample=samples.get(line.id);if(sample){value=sample.value;partial=sample.partial;}else partial=true;}
        this.lines.get(line.id)!.points.push({time:candle.t,sampleEnd:candle.closed?end:Math.min(end,now),axis,period,value,partial:partial||stale});
      }
    }
    if(ends&&closed)this.eventPrefix={ends,axes,key,closed,confirmed};
    this.first=Infinity;this.times=[];this.dirtyTimes=true;this.key='';
  }

  value(id:string,time?:number){const points=this.lines.get(id)?.points??[];if(time===undefined)return points.at(-1);
    let at=cvdLowerBound(points,time,point=>point.axis??point.time);if((points[at]?.axis??points[at]?.time)!==time)at--;return points[at];}

  /** Stable native numeric outputs, projected only onto the host candle timeline. */
  projectNumericOutputs(settings:CvdSettings,candles:readonly Candle[],intervalMs:number,now:number,ends?:readonly number[]):CvdNumericProjection[]{
    if(!Number.isSafeInteger(intervalMs)||intervalMs<=0)return [];
    const included=cvdIncluded(settings);
    const host=candles.slice(-5_000);
    const configured=[{id:'total',name:'Total',markets:[...included],scope:'cvd:included-sources'},
      ...included.map(id=>({id,name:cvdDisplaySourceLabel(id,settings),markets:[id],scope:`cvd:venue:${id}`})),
      ...settings.groups.map(group=>({id:`group:${group.id}`,name:group.name,markets:group.markets,scope:`cvd:group:${group.id}`}))];
    const projections:CvdNumericProjection[]=[];
    for(const dimension of ['btc','usdt'] as const)for(const line of configured){
      const unit=cvdUnit(settings,dimension,line.markets);if(!unit)continue;
      const values:(number|null)[]=Array(host.length).fill(null),resets:{fromTime:number;reason:string}[]=[];
      let previousPeriod:number|undefined,previousPartial=false,partial=false,stale=false,available=false;
      for(let index=0;index<host.length;index++){
        const candle=host[index]!,end=ends?.length===host.length?ends[index]!:candle.aggregationEndMs??candle.t+intervalMs;
        const samples=new Map<string,{value:number;text?:string;period:number;partial:boolean;stale:boolean}>();
        for(const source of included){
          const series=this.sources.get(source),sample=series&&projectSourcePoint(series,candle,end,now,settings,dimension);
          if(sample)samples.set(source,sample);
          if(series?.status==='stale')stale=true;
        }
        let value:number|null=null,isPartial=false,period=cvdAnchorAt((candle.closed?end:Math.min(end,now))-1,settings);
        if(line.id==='total'||line.id.startsWith('group:')){
          const ids=line.markets.filter(id=>included.includes(id as CvdSettings['sources'][number]));
          let sum=0,text='0',exact=true,hasValue=false;
          for(const id of ids){const sample=samples.get(id);if(!sample){isPartial=true;continue;}
            sum+=sample.value;if(sample.text!==undefined)text=cvdAdd(text,sample.text);else exact=false;hasValue=true;isPartial||=sample.partial;period=sample.period;stale||=sample.stale;}
          if(ids.length!==line.markets.length)isPartial=true;
          if(hasValue)value=exact?Number(text):sum;
          if(line.id==='total'&&!line.markets.length)isPartial=true;
        }else{
          const sample=samples.get(line.id);
          if(sample){value=sample.value;period=sample.period;isPartial=sample.partial;stale||=sample.stale;}
          else isPartial=true;
        }
        if(index>0){const previous=host[index-1]!,previousEnd=ends?.length===host.length?ends[index-1]!:previous.aggregationEndMs??previous.t+intervalMs;
          if(candle.t>previousEnd){isPartial=true;pushReset(resets,candle.t,'Host candle timestamp gap');}}
        if(previousPeriod!==undefined&&period!==previousPeriod)pushReset(resets,candle.t,`${settings.anchor} UTC CVD reset`);
        if(isPartial&&!previousPartial)pushReset(resets,candle.t,'Incomplete or interrupted signed execution coverage');
        if(value!==null&&Number.isFinite(value)){values[index]=value;available=true;}else values[index]=null;
        partial||=isPartial;previousPeriod=period;previousPartial=isPartial;
      }
      const configuredHere=line.id==='total'||line.id.startsWith('group:')
        ? line.markets.some(id=>included.includes(id as CvdSettings['sources'][number]))
        : included.includes(line.id as CvdSettings['sources'][number]);
      projections.push({plotKey:cvdNumericPlotKey(line.id,unit),title:`CVD · ${line.name} (${unit})`,unit,sourceScope:line.scope,
        values,resets,available:available&&configuredHere,
        quality:!available||!configuredHere?'unavailable':stale?'stale':partial?'partial':'complete'});
    }
    return projections;
  }

  clear(){this.eventPrefix=undefined;this.sources.clear();this.lines.clear();this.first=-Infinity;this.times=[];this.dirtyTimes=true;this.key='';}
}

function projectSourcePoint(series:CvdSeries,candle:Candle,candleEnd:number,now:number,settings:CvdSettings,unit:'btc'|'usdt'){
  if(!candle.closed&&now<candle.t)return undefined;
  const end=candle.closed?candleEnd:Math.min(candleEnd,now);
  const sourceStep=series.stepMs??CVD_STEP;
  const upper=cvdLowerBound(series.points,end,p=>p.time);
  let at=upper;if(series.points[at]?.time!==end)at--;
  let point=series.points[at];
  // A live, not-yet-closed source minute contains an as-of-now cumulative value.
  // Its bar endpoint lies in the future, so project it only into the current host candle.
  const next=series.points[upper];
  if(!candle.closed&&next&&next.time<=candleEnd&&next.time>end
    &&next.time-(series.stepMs??CVD_STEP)<=end&&series.status==='live'&&series.asOf>=next.time-(series.stepMs??CVD_STEP))point=next;
  if(!point||!point.available)return undefined;
  const period=cvdAnchorAt(end-1,settings);if(point.period!==period)return undefined;
  const from=point.time<=end?point.time:candle.t;
  const gap=series.coverage.gaps.some(item=>item.from<end&&item.to>from);
  const coverageConfirmed=series.status==='live'?series.asOf>=end:series.coverage.to>=end;
  const liveCurrentSample=!candle.closed&&point.time>end&&point.time-sourceStep<=end&&series.status==='live'&&series.asOf>=point.time-sourceStep;
  const text=unit==='btc'?point.baseText:point.quoteText,partial=point.partial||!point.observed&&text===undefined||gap||!coverageConfirmed||end%sourceStep!==0&&!liveCurrentSample||sourceStep>end-candle.t;
  return {value:unit==='btc'?point.base:point.quote,text,period,partial,stale:series.status==='stale'};
}

function pushReset(resets:{fromTime:number;reason:string}[],fromTime:number,reason:string){
  if(resets.at(-1)?.fromTime===fromTime)return;
  resets.push({fromTime,reason});if(resets.length>128)resets.shift();
}
export function compactCvd(value:number|null|undefined){if(value==null)return '—';const abs=Math.abs(value);const sign=value<0?'−':value>0?'+':'';
  const rounded=Number(abs.toPrecision(3));
  for(const [size,suffix]of [[1e9,'B'],[1e6,'M'],[1e3,'K']]as const)if(rounded>=size)return sign+Number((abs/size).toPrecision(3))+suffix;
  return sign+Number(abs.toPrecision(3));
}
