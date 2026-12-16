import {indicatorPage} from '../history/indicator-page';
import {liquidationBars,selectedLiquidation,type LiquidationBar} from '../liquidations/engine';
import type {LiquidationEvent,LiquidationHistory,StoredLiquidation} from '../liquidations/model';
import type {LiquidationRequest} from '../liquidations/protocol';

export function chartKey(r:LiquidationRequest){
 const s=r.settings;
 return JSON.stringify([r.from,r.to,r.intervalMs,r.timeAggregation,s.units,s.minimum,s.side,s.venues]);
}

/** One pinned, paged snapshot followed by durable cursor updates. Keep only the
 * visible histogram and the same top markers as the raw report renderer. */
export class LiquidationChartHistory {
 readonly abort=new AbortController();
 readonly key:string;
 private readonly buckets=new Map<number,LiquidationBar>();
 private last?:LiquidationEvent;
 private cursor?:number;
 private waiting:StoredLiquidation[]=[];
 private pages=0;
 markers:LiquidationEvent[]=[];
 complete=false;
 constructor(readonly request:LiquidationRequest){this.key=chartKey(request);}
 get bars(){return [...this.buckets.values()].sort((a,b)=>a.time-b.time);}
 private add(events:LiquidationEvent[]){
  const r=this.request,s=r.settings;
  const visible=events.filter(e=>e.timeMs>=r.from&&e.timeMs<r.to&&selectedLiquidation(e,s));
  if(!visible.length)return;
  liquidationBars(visible,s,r.intervalMs,r.timeAggregation,this.buckets);
  if(this.buckets.size>10000)throw Error('Liquidation chart bucket capacity reached');
  this.markers=this.markers.concat(visible).sort((a,b)=>(b.quoteNotional??0)-(a.quoteNotional??0)).slice(0,500).sort((a,b)=>a.timeMs-b.timeMs);
 }
 append(data:LiquidationHistory,from:number,to:number){
  if(this.complete||++this.pages>128||data.from!==from||data.to!==to||
    this.cursor!==undefined&&data.head!==this.cursor||data.next!==null&&!data.records.length)
    throw Error('Invalid liquidation history continuation');
  for(const venue of ['binance','bybit'] as const){
   indicatorPage({product:'liquidations',venue,clock:'event',assurance:'recorded-sparse'},
    {from,to},data.records.filter(r=>r.event.venue===venue),r=>r.event.timeMs,data);
  }
  for(const {event} of data.records){
   if(this.last&&(this.last.timeMs>event.timeMs||this.last.timeMs===event.timeMs&&this.last.id>=event.id))
    throw Error('Liquidation history order changed');
   this.last=event;
  }
  this.cursor=data.head;
  this.add(data.records.map(r=>r.event));
  if(data.next===null){
   this.complete=true;
   this.live(this.waiting);
   this.waiting=[];
  }
 }
 live(records:StoredLiquidation[]){
  if(!this.complete){
   if(this.waiting.length+records.length>4096)throw Error('Liquidation catch-up capacity reached');
   this.waiting.push(...records);return;
  }
  const fresh:LiquidationEvent[]=[];
  for(const record of records){
   if(record.cursor<=this.cursor!)continue;
   fresh.push(record.event);this.cursor=record.cursor;
  }
  this.add(fresh);
 }
}
