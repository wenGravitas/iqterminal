import type {ResidentBudget} from '../chart/resident-budget';
import type {CvdEvent,CvdPoint,CvdSeries} from './cvd';

const stride=5, minimum=256;
type WireSeries=Omit<CvdSeries,'points'>&{points:CvdPoint[]|Float64Array};
export type CvdPacket=Omit<CvdEvent,'series'>&{series:WireSeries[]};

/** Only fixed-shape v1 points can transfer. Exact decimal text, new evidence
 * fields and small patches stay on the ordinary structured clone path. */
export function transferCvd(event:CvdEvent,budget:ResidentBudget,send:(packet:CvdPacket,buffers:ArrayBuffer[])=>void){
 let length=0;
 for(const s of event.series){
  if(!s.snapshot||s.points.length<minimum||s.instrument)return false;
  length+=s.points.length;
 }
 if(!length)return false;
 const lease=budget.reserve(length*stride*8,'transfer','cvd');
 if(!lease)return false;
 try{
  const buffers:ArrayBuffer[]=[],series:WireSeries[]=[];
  for(const s of event.series){
   const points=new Float64Array(s.points.length*stride);
   let i=0;
   for(const p of s.points){
    if(Object.keys(p).length!==8||typeof p.time!=='number'||typeof p.period!=='number'||
       typeof p.base!=='number'||typeof p.quote!=='number'||typeof p.observed!=='boolean'||
       typeof p.available!=='boolean'||typeof p.partial!=='boolean'||typeof p.reset!=='boolean')return false;
    points[i++]=p.time;points[i++]=p.period;points[i++]=p.base;points[i++]=p.quote;
    points[i++]=+p.observed+2*(+p.available)+4*(+p.partial)+8*(+p.reset);
   }
   buffers.push(points.buffer);
   series.push({...s,points});
  }
  send({...event,series},buffers);
  return true;
 }finally{lease.release();}
}

export function unpackCvd(event:CvdPacket):CvdEvent{
 if(!(event.series[0]?.points instanceof Float64Array))return event as CvdEvent;
 const series=event.series.map(s=>{
  const v=s.points;
  if(!(v instanceof Float64Array)||v.length%stride!==0)throw Error('Invalid CVD snapshot layout');
  const points:CvdPoint[]=new Array(v.length/stride);
  for(let i=0,j=0;i<v.length;i+=stride){
   const flags=v[i+4]!;
   points[j++]={time:v[i]!,period:v[i+1]!,base:v[i+2]!,quote:v[i+3]!,
    observed:!!(flags&1),available:!!(flags&2),partial:!!(flags&4),reset:!!(flags&8)};
  }
  return {...s,points};
 });
 return {...event,series};
}
