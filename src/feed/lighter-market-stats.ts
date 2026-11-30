import type {Listing} from '../market-identity';
import {nativeTickerEligible} from '../ticker/model';
import {cvdDecimal} from './cvd-exact-decimal';
import {RAW_OPEN_INTEREST_MAX_RANGE_MS} from './raw-open-interest';

export interface LighterOpenInterestObservation {
 instrumentId:string;profileKey:string;venue:'lighter';market:'perpetual';nativeSymbol:string;
 base:string;quote:'USD';settlement:'USDC';units:'USD';
 measurement:'reported-usd-notional';source:'lighter:market_stats:open_interest_usd';
 sourceTimeMs:number;observedAtMs:number;sourceTimeQuality:'api-frame-generation-ms';
 epoch:number;value:number;valueDecimal:string;quality:'valid';gapBefore:boolean;
}
export interface LighterMarketStats {kind:'snapshot'|'update';observation:LighterOpenInterestObservation}
export const lighterStatsProfileKey=(instrument:Listing)=>JSON.stringify([instrument.id,instrument.base,instrument.quote,instrument.settlement,instrument.quantityUnit??'base',instrument.deployer??null]);
/** Single-market full stats only. Fresh catalogue authorization belongs to the
 * caller. Do not substitute `open_interest`: its units differ between REST and
 * WebSocket. This decoder preserves the explicitly named USD-notional field;
 * it neither derives base OI nor combines venue counting conventions. */
export function parseLighterMarketStats(message:unknown,instrument:Listing,epoch:number,observedAtMs:number):LighterMarketStats|null{
 if(!nativeTickerEligible(instrument)||instrument.product!=='perpetual'||instrument.quote!=='USD'||instrument.settlement!=='USDC')throw Error('Unsupported native Lighter OI profile');
 if(!Number.isSafeInteger(epoch)||epoch<1||!Number.isSafeInteger(observedAtMs)||observedAtMs<1||observedAtMs>8640000000000000)throw Error('Invalid native OI observation clock');
 if(!message||typeof message!=='object'||Array.isArray(message))return null;
 const m=message as Record<string,any>,channel=`market_stats:${instrument.native}`;
 if(m.channel!==channel)return null;
 if(!['subscribed/market_stats','update/market_stats'].includes(m.type))throw Error('Invalid native OI message type');
 const s=m.market_stats;
 if(!s||typeof s!=='object'||Array.isArray(s)||s.market_id!==Number(instrument.native)||s.symbol!==undefined&&s.symbol!==instrument.base)throw Error('Native OI market identity mismatch');
 const time=m.timestamp;
 if(!Number.isSafeInteger(time)||time<1||time>8640000000000000||time>observedAtMs+5000||observedAtMs-time>RAW_OPEN_INTEREST_MAX_RANGE_MS)throw Error('Invalid native OI publication timestamp');
 const raw=s.open_interest_usd;
 if(typeof raw!=='string'||raw.length>40||!/^(0|[1-9]\d*)(?:\.\d+)?$/.test(raw)||!Number.isFinite(Number(raw)))throw Error('Reported native OI USD notional unavailable or invalid');
 const valueDecimal=cvdDecimal(raw),kind=m.type==='subscribed/market_stats'?'snapshot':'update';
 const profileKey=lighterStatsProfileKey(instrument);
 return {kind,observation:{instrumentId:instrument.id,profileKey,venue:'lighter',market:'perpetual',nativeSymbol:instrument.native,base:instrument.base,quote:'USD',settlement:'USDC',units:'USD',measurement:'reported-usd-notional',source:'lighter:market_stats:open_interest_usd',sourceTimeMs:time,observedAtMs,sourceTimeQuality:'api-frame-generation-ms',epoch,value:Number(valueDecimal),valueDecimal,quality:'valid',gapBefore:kind==='snapshot'}};
}
