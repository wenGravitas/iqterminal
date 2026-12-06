import { type Candle, validCandle,candleIdentity,candlePosition,isEventCandle,compareCandles } from './protocol';
export const MAX_BARS = 5000;
// History has revision=0. Live has venue event time (Binance), or trade count
// (Hyperliquid lacks an event sequence). Equal revisions use last receipt; older
// revisions cannot roll a candle backward. Closed wins over forming at equality.
export function newer(a: Candle, b: Candle): boolean {
  return a.revision > b.revision || (a.revision === b.revision && (!b.closed || a.closed));
}
export class Reconciler {
  readonly bars = new Map<number|string, Candle>();
  evicted=false;evictedIds:Array<number|string>=[];
  private ordinals=new Map<number,string>();private eventDomain:string|null=null;
  merge(candles: Candle[],retain?:(rows:Candle[])=>readonly Candle[]): Candle[] {
    this.evicted=false;this.evictedIds=[];
    const valid=candles.filter(validCandle),ordinals=new Map<number,string>(),identities=new Map<string,number>();let eventDomain=this.eventDomain;
    for(const c of valid){const event=isEventCandle(c),domain=event?(c.aggregationOrderKey===undefined?'ordinal':'execution'):'time';
      if(eventDomain!==null&&eventDomain!==domain)throw Error('Mixed candle domains require a source reset');eventDomain=domain;
      if(event){const ordinal=candlePosition(c),id=c.aggregationId!,old=this.bars.get(id),known=ordinals.get(ordinal)??this.ordinals.get(ordinal),position=identities.get(id)??(old?candlePosition(old):undefined);
        if(known!==undefined&&known!==id||position!==undefined&&position!==ordinal)throw Error('Candle identity/ordinal conflict requires reconciliation');ordinals.set(ordinal,id);identities.set(id,ordinal);}
    }
    this.eventDomain=eventDomain;
    const changed: Candle[] = [];
    for (const c of valid) {
      const key=candleIdentity(c),old = this.bars.get(key);
      if (old && !newer(c,old)) continue;
      if (old && ['o','h','l','c','v','revision','closed','aggregationCloseMs','aggregationEndMs','aggregationId','aggregationOrdinal','aggregationOrderKey','aggregationOrigin'].every(k => old[k as keyof Candle] === c[k as keyof Candle])) continue;
      this.bars.set(key,c);if(isEventCandle(c))this.ordinals.set(candlePosition(c),c.aggregationId!);changed.push(c);
    }
    if(retain&&this.bars.size>MAX_BARS){
      const rows=this.snapshot(),keep=new Set(retain(rows).map(candleIdentity));
      for(const row of rows)if(!keep.has(candleIdentity(row))){this.remove(candleIdentity(row));this.evicted=true;this.evictedIds.push(candleIdentity(row));}
    }else if (this.bars.size > MAX_BARS) {
      const rows = this.snapshot();
      for (const row of rows.slice(0,Math.max(changed.length<128?128:0,rows.length-MAX_BARS))){this.bars.delete(candleIdentity(row));if(isEventCandle(row))this.ordinals.delete(candlePosition(row));}
    }
    return (retain?changed.filter(c=>this.bars.has(candleIdentity(c))):changed).sort(compareCandles);
  }
  snapshot() { return [...this.bars.values()].sort(compareCandles); }
  remove(id:number|string){const old=this.bars.get(id);if(!old)return false;this.bars.delete(id);if(isEventCandle(old))this.ordinals.delete(candlePosition(old));return true;}
  clear(){this.bars.clear();this.ordinals.clear();this.eventDomain=null;}
}
export class PatchQueue {
  private pending = new Map<number|string,Candle>();private ordinals=new Map<number,string>();private eventDomain:string|null=null;
  overflow = false;
  get size(){return this.pending.size;}
  add(c: Candle) {
    if(!validCandle(c))return;const event=isEventCandle(c),domain=event?(c.aggregationOrderKey===undefined?'ordinal':'execution'):'time',key=candleIdentity(c),old=this.pending.get(key);
    if(this.eventDomain!==null&&this.eventDomain!==domain)throw Error('Mixed candle patch domains');
    if(event){const id=this.ordinals.get(candlePosition(c));if(id!==undefined&&id!==c.aggregationId||old&&candlePosition(old)!==candlePosition(c))throw Error('Candle patch identity/ordinal conflict');}
    if(old&&!newer(c,old))return;
    if (this.pending.size >= 512 && !this.pending.has(key)) { this.pending.clear();this.ordinals.clear(); this.overflow = true; }
    this.eventDomain=domain;this.pending.set(key,c);if(event)this.ordinals.set(candlePosition(c),c.aggregationId!);
  }
  drain() { const result = [...this.pending.values()].sort(compareCandles); this.pending.clear();this.ordinals.clear();this.eventDomain=null; return result; }
}
