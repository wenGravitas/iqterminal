import type {Decimal} from 'decimal.js';

/** Zero is part of every candle's cumulative aggressor-delta path. Extrema
 * must fit the actual buy/sell totals and be reachable in either visit order.
 * Quantity and observed quote notional use the same constraints independently.
 */
export function validDeltaExtrema(volume:Decimal,delta:Decimal,min:Decimal,max:Decimal):boolean {
 const buy=volume.add(delta).div(2),sell=volume.sub(delta).div(2);
 return (volume.isZero()||max.gt(min))&&buy.gte(0)&&sell.gte(0)&&min.lte(0)&&max.gte(0)&&min.lte(delta)&&max.gte(delta)
  &&min.gte(sell.neg())&&max.lte(buy)&&max.sub(min).lte(buy.gt(sell)?buy:sell);
}
