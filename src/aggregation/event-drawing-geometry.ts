import {CandleDomain,EVENT_POSITION_MAX} from './candle-domain';
export interface LogicalAxisTransform {toLogical(coordinate:number):number;toCoordinate(index:number):number}
export interface ExecutionDrawingAnchor {id:string;execution:string;openTimeMs:number;offset:number}
/** Native logical transforms are authoritative for fractional/future geometry.
 * Execution ID distances are never interpreted as candle counts. */
export class EventDrawingGeometry {
 constructor(private readonly domain:CandleDomain,private readonly axis:LogicalAxisTransform){if(domain.kind!=='event'||domain.eventPosition!=='execution')throw Error('Execution drawing domain required');}
 private index(coordinate:number){const index=this.axis.toLogical(coordinate);if(!Number.isFinite(index))throw Error('Drawing axis unavailable');return index;}
 private coordinate(index:number){const coordinate=this.axis.toCoordinate(index);if(!Number.isFinite(coordinate)||Math.abs(coordinate)>EVENT_POSITION_MAX)throw Error('Drawing axis precision exhausted');const back=this.index(coordinate);if(Math.abs(back-index)>1/2048)throw Error('Drawing axis precision exhausted');return coordinate;}
 capture(coordinate:number):ExecutionDrawingAnchor {
  if(!Number.isFinite(coordinate))throw Error('Invalid drawing coordinate');
  const rows=this.domain.snapshot();if(!rows.length)throw Error('Wait for observed candles before drawing');
  let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>>1;if(this.domain.coordinate(rows[mid]!)<=coordinate)lo=mid+1;else hi=mid;}
  const candle=rows[Math.max(0,lo-1)]!,index=this.index(coordinate),offset=index-this.index(this.domain.coordinate(candle));
  if(Math.abs(offset)>1_000_000)throw Error('Drawing offset exceeds the supported candle range');
  this.coordinate(index);
  return {id:candle.aggregationId!,execution:candle.aggregationFirstExecution!,openTimeMs:candle.t,offset};
 }
 resolve(anchor:ExecutionDrawingAnchor):number|null {
  if(!Number.isFinite(anchor.offset)||Math.abs(anchor.offset)>1_000_000)return null;
  const candle=this.domain.forIdentity(anchor.id);if(!candle||candle.t!==anchor.openTimeMs||candle.aggregationFirstExecution!==anchor.execution)return null;
  try{return this.coordinate(this.index(this.domain.coordinate(candle))+anchor.offset);}catch{return null;}
 }
 /** V1 offsets count ordinal coordinates. Require every intervening candle;
  * missing history leaves the original anchor unresolved and intact. */
 resolveLegacy(anchor:ExecutionDrawingAnchor,ordinal:number):number|null {
  const rows=this.domain.snapshot(),base=rows.findIndex(c=>c.aggregationId===anchor.id&&c.aggregationFirstExecution===anchor.execution&&c.t===anchor.openTimeMs&&c.aggregationOrdinal===ordinal);
  if(base<0||!Number.isFinite(anchor.offset)||Math.abs(anchor.offset)>1_000_000)return null;
  const target=base+anchor.offset,start=Math.max(0,Math.floor(Math.min(base,target))),end=Math.min(rows.length-1,Math.ceil(Math.max(base,target)));
  for(let i=start;i<=end;i++)if(rows[i]!.aggregationOrdinal!==ordinal+i-base)return null;
  return this.resolve(anchor);
 }
}
