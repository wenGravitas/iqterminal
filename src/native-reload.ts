import {duration,keyOf,marketOf,seriesAggregation,supportsDepth,type Candle,type Series} from './feed/protocol';
import {aggregationKey,legacyAggregation} from './aggregation/spec';

// Only the loading layer consumes these values. They have no volume, revision,
// stream cursor or coverage and must never be merged into a price series.
type Row=[number,number,number,number,number];
type Preview={key:string;step:number;rows:Row[]};
const storageKey='jacktar.native-reload.v1',limit=96,ttl=60_000;
const previews=new Map<string,Preview>();
let expires=0;

export function reloadKey(series:Series){
 if(!supportsDepth(series)||!['perpetual','spot'].includes(marketOf(series))||
    aggregationKey(seriesAggregation(series))!==aggregationKey(legacyAggregation(series.interval)))return;
 return keyOf(series);
}

function valid(rows:Row[],step:number,now:number){
 if(!Array.isArray(rows)||rows.length!==limit||!Object.values(duration).includes(step))return false;
 const end=Math.floor(now/step)*step;
 return rows.every((r,i)=>Array.isArray(r)&&r.length===5&&r[0]===end-(limit-i)*step&&
  r.every(Number.isFinite)&&r[3]>0&&r[3]<=Math.min(r[1],r[4])&&r[2]>=Math.max(r[1],r[4]));
}

export function closedPreview(key:string,step:number,candles:readonly Candle[],now:number):Preview|undefined{
 const end=Math.floor(now/step)*step;
 const rows:Row[]=[];
 for(let i=candles.length-1;i>=0&&rows.length<limit;i--){
  const bar=candles[i];
  if(bar.t>=end)continue;
  if(bar.closed!==true)return;
  rows.push([bar.t,bar.o,bar.h,bar.l,bar.c]);
 }
 rows.reverse();
 if(valid(rows,step,now))return {key,step,rows};
}

export function savePreviews(values:Iterable<Preview|undefined>){
 try{
  const entries=new Map<string,Preview>();
  for(const item of values)if(item&&entries.size<8)entries.set(item.key,item);
  const text=JSON.stringify({at:Date.now(),items:[...entries.values()]});
  if(entries.size&&text.length<=96*1024)sessionStorage.setItem(storageKey,text);
  else sessionStorage.removeItem(storageKey);
 }catch{/* Storage is optional and cannot delay shutdown. */}
}

export function restorePreviews(){
 previews.clear();
 try{
  const text=sessionStorage.getItem(storageKey);
  if(!text)return;
  sessionStorage.removeItem(storageKey);
  if(text.length>96*1024||(performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type!=='reload')return;
  const {at,items}=JSON.parse(text),now=Date.now();
  if(!Number.isSafeInteger(at)||at>now||now-at>ttl||!Array.isArray(items)||items.length>8)return;
  expires=Math.min(at+ttl,now+5000);
  for(const item of items)if(typeof item?.key==='string'&&valid(item.rows,item.step,now))previews.set(item.key,item);
 }catch{/* Ignore unavailable storage and malformed tab state. */}
}

export function previewLifetime(){
 return Math.max(0,expires-Date.now());
}

export function previewConflict(key:string,candles:readonly Candle[]){
 const cached=previews.get(key);
 if(!cached||!previewLifetime())return true;
 const {step,rows}=cached;
 if(Math.floor(Date.now()/step)*step!==rows.at(-1)![0]+step)return true;
 return candles.some(bar=>{
  const row=rows[(bar.t-rows[0][0])/step];
  return row&&(!bar.closed||bar.o!==row[1]||bar.h!==row[2]||bar.l!==row[3]||bar.c!==row[4]);
 });
}

export function reloadRows(key:string,step:number){
 if(Date.now()>=expires){previews.clear();return;}
 const item=previews.get(key);
 if(item?.step===step&&valid(item.rows,step,Date.now()))return item.rows;
}

/** Inset, explicitly dated and unscaled against the interactive axes. */
export function drawPreview(rows:Row[],step:number){
 const box=document.createElement('div');
 box.className='native-reload';
 const high=Math.max(...rows.map(r=>r[2])),low=Math.min(...rows.map(r=>r[3]));
 const y=(v:number)=>high===low?50:Math.round(4+92*(high-v)/(high-low));
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 576 100');
 svg.setAttribute('aria-hidden','true');
 for(const up of [true,false]){
  const path=document.createElementNS(svg.namespaceURI,'path');
  let d='';
  rows.forEach(([,o,h,l,c],i)=>{
   if((c>=o)!==up)return;
   const x=i*6+3;
   d+='M'+x+' '+y(h)+'V'+y(l)+'M'+(x-1)+' '+y(o)+'H'+(x+1)+'V'+y(c)+'H'+(x-1)+'Z';
  });
  const color=up?'var(--up)':'var(--down)';
  path.setAttribute('stroke',color);path.setAttribute('fill',color);path.setAttribute('d',d);svg.append(path);
 }
 const last=rows.at(-1)!;
 box.append('Cached through '+new Date(last[0]+step).toISOString().slice(5,16).replace('T',' ')+' UTC',svg,'Last close '+last[4]+' · Refreshing…');
 return box;
}
