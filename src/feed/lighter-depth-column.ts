import {validListing,listingLabel,type Listing} from '../market-identity';
import {DepthMatrixBook,type DepthMatrixColumn,type DepthMatrixViewport} from './depth-matrix';
import type {LighterQuoteStream} from '../trading/foundation/lighter-quote-stream';
type NativeDepth=NonNullable<ReturnType<LighterQuoteStream['depth']>>;
/** No venue substitution or quote conversion. Only validated mainnet native books enter rows. */
export function lighterDepthColumn(listing:Listing,depth:NativeDepth,viewport:DepthMatrixViewport,width:string,now=Date.now()):DepthMatrixColumn{
 if(!validListing(listing)||listing.venue!=='lighter'||!['BTC','ETH'].includes(listing.base)||!(listing.product==='perpetual'?listing.quote==='USD'&&listing.settlement==='USDC':listing.quote==='USDC'&&listing.settlement===undefined)||listing.status!=='active'||listing.quantityUnit==='contracts'||!/^\d+$/.test(listing.native)||Number(listing.native)!==depth.nativeMarketId||depth.venue!=='lighter'||depth.environment!=='mainnet'||now<depth.asOf||now-depth.asOf>5000)throw Error('Lighter depth instrument or freshness mismatch');
 const book=new DepthMatrixBook();
 const accepted=book.apply({kind:'snapshot',epoch:depth.epoch,cursor:depth.nonce,at:depth.asOf,bids:depth.bids.map(row=>[row.price,row.size] as const),asks:depth.asks.map(row=>[row.price,row.size] as const),bookScope:{bidComplete:false,askComplete:false,bidTruncated:true,askTruncated:true}});
 if(!accepted||book.state!=='live')throw Error('Invalid native Lighter depth projection');
 const quote=book.quote;
 return {source:listing.id,label:listingLabel(listing),state:book.state,message:'Live native depth · bounded levels; deeper coverage unknown',rows:book.project(viewport.low,viewport.high,width),bestBid:quote.bestBid,bestAsk:quote.bestAsk,mid:quote.mid===null?null:String(quote.mid),quantityUnit:listing.base as 'BTC'|'ETH',notionalUnit:listing.quote as 'USD'|'USDC',lastAt:depth.asOf,ageMs:now-depth.asOf,cursor:depth.nonce,epoch:depth.epoch};
}
