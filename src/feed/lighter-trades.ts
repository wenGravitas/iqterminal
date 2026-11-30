import {validListing,type Listing} from '../market-identity.ts';
import {multiplyDecimalText} from './decimal.ts';
import type {NormalizedExecution} from './footprint';
export interface LighterTrades {kind:'snapshot'|'update';nonce:number;trades:NormalizedExecution[]}
const decimal=(value:unknown):value is string=>typeof value==='string'&&value.length<=40&&/^\d+(?:\.\d+)?$/.test(value)&&Number.isFinite(Number(value))&&Number(value)>0;
function tradeIdentity(value:any):string{
 if(value.trade_id!==undefined&&(typeof value.trade_id!=='number'||!Number.isInteger(value.trade_id)||value.trade_id<=0))throw Error('Invalid Lighter numeric trade ID');
 if(typeof value.trade_id_str==='string'&&/^[1-9]\d{0,127}$/.test(value.trade_id_str)){
  if(Number.isSafeInteger(value.trade_id)&&String(value.trade_id)!==value.trade_id_str)throw Error('Conflicting Lighter trade ID');
  return value.trade_id_str;
 }
 if(value.trade_id_str!==undefined||!Number.isSafeInteger(value.trade_id)||value.trade_id<=0)throw Error('Invalid Lighter trade ID');
 return String(value.trade_id);
}
/** Official trade/{market_id}: snapshot is recent observations, never a complete history.
 * Nonce is retained, without inventing a consecutive sequence contract for trade batches.
 * Liquidations are a separate stream payload and are not counted twice as ordinary prints. */
export function parseLighterTrades(value:unknown,listing:Listing,receivedAtMs=Date.now()):LighterTrades|null{
 if(!validListing(listing)||listing.venue!=='lighter'||listing.status!=='active'||listing.quantityUnit==='contracts'||!/^(0|[1-9]\d*)$/.test(listing.native)||!Number.isSafeInteger(Number(listing.native)))throw Error('Invalid Lighter execution instrument');
 const message=value as any;
 if(message?.channel!==`trade:${listing.native}`)return null;
 if(!['subscribed/trade','update/trade'].includes(message.type)||!Number.isSafeInteger(message.nonce)||message.nonce<0||!Array.isArray(message.trades)||message.trades.length>1024||!Array.isArray(message.liquidation_trades)||message.liquidation_trades.length>1024||!Number.isSafeInteger(receivedAtMs)||receivedAtMs<=0)throw Error('Invalid Lighter trade envelope');
 const trades=message.trades.map((trade:any):NormalizedExecution=>{
  if(trade?.market_id!==Number(listing.native)||trade.type!=='trade'||typeof trade.is_maker_ask!=='boolean'||!Number.isSafeInteger(trade.timestamp)||trade.timestamp<=0||trade.timestamp>8_640_000_000_000_000||!decimal(trade.price)||!decimal(trade.size))throw Error('Invalid Lighter execution');
  const id=tradeIdentity(trade);
  return {venue:'lighter',market:listing.product,nativeSymbol:listing.native,instrumentId:listing.id,base:listing.base,quote:listing.quote,settlement:listing.settlement,granularity:'individual-trade',executionId:`${listing.id}:trade:${id}`,timeMs:trade.timestamp,eventTimeMs:trade.timestamp,receivedAtMs,price:Number(trade.price),quantity:Number(trade.size),priceText:trade.price,quantityText:trade.size,quoteNotionalText:multiplyDecimalText(trade.price,trade.size),side:trade.is_maker_ask?'buy':'sell'};
 });
 return {kind:message.type==='subscribed/trade'?'snapshot':'update',nonce:message.nonce,trades};
}
