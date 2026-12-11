import {Decimal} from 'decimal.js';
import {instrumentOf,instrumentKey,marketOf,type Series} from './protocol';
import type {AggregationDetail} from '../aggregation/wire';
export interface AggregationCapability {version:1|2;reducerVersion:4;enabled:true;wireVersions?:[4,5]|[4,5,6];details?:AggregationDetail[];source:string;epoch:string;tickSize:string;kinds:['time','trend-reversal'];coverage:{from:number;through:number|null;gaps:number};limits:{requestWindowMs:number;candles:number}}
export type CapabilityCommand={type:'aggregation-capabilities-subscribe';id:string;series:Series}|{type:'aggregation-capabilities-unsubscribe';id:string};
export interface CapabilityEvent {type:'aggregation-capabilities';ids:string[];source:string;capability:AggregationCapability|null;state:'loading'|'ready'|'unavailable'}
export function aggregationCapabilitySource(series:Series){const market=marketOf(series),info=instrumentOf(series);return series.venue==='binance'&&instrumentKey(series)===`binance:${market}`&&info.native==='BTCUSDT'&&info.base==='BTC'&&info.quote==='USDT'&&(!series.instrument||series.instrument.status==='active'&&series.instrument.quantityUnit!=='contracts')?`binance:${market}:BTCUSDT`:null;}
export function decodeAggregationCapability(value:unknown,source:string):AggregationCapability|null {
 const v=value as any;if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid aggregation capability');
 if(v.version===1&&v.enabled===false&&Object.keys(v).sort().join(',')==='enabled,version')return null;
 // v1 keeps its exact byte-shape so older clients never observe a new field;
 // v2 is requested explicitly and adds the negotiated detail list.
 const optional=v.version===2?['wireVersions','details']:['wireVersions'];
 if(Object.keys(v).filter(k=>!optional.includes(k)).sort().join(',')!=='coverage,enabled,epoch,kinds,limits,reducerVersion,source,tickSize,version'||(v.version!==1&&v.version!==2)||v.reducerVersion!==4||v.enabled!==true||v.source!==source||! /^[a-f0-9]{64}$/.test(v.epoch)||JSON.stringify(v.kinds)!=='["time","trend-reversal"]'||typeof v.tickSize!=='string'||! /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v.tickSize)||v.tickSize.length>64)throw Error('Invalid aggregation capability identity');
 if(v.wireVersions!==undefined&&!['[4,5]','[4,5,6]'].includes(JSON.stringify(v.wireVersions)))throw Error('Invalid aggregation wire capability');
 if(v.version===2){if(!Array.isArray(v.details)||!v.details.length||v.details.some((detail:unknown)=>!['candles','footprint','trade-size','session-vwap'].includes(detail as string))||new Set(v.details).size!==v.details.length)throw Error('Invalid aggregation detail capability');}
 const tick=new Decimal(v.tickSize);if(tick.lte(0)||tick.gt(1000000)||tick.decimalPlaces()>18||tick.toFixed()!==v.tickSize)throw Error('Invalid aggregation capability tick');
 for(const [part,keys]of [[v.coverage,'from,gaps,through'],[v.limits,'candles,requestWindowMs']] as const)if(!part||typeof part!=='object'||Array.isArray(part)||Object.keys(part).sort().join(',')!==keys)throw Error('Invalid aggregation capability bounds');
 if(!Number.isSafeInteger(v.coverage.from)||v.coverage.from<0||!Number.isSafeInteger(v.coverage.gaps)||v.coverage.gaps<0||v.coverage.through!==null&&(!Number.isSafeInteger(v.coverage.through)||v.coverage.through<v.coverage.from)||!Number.isSafeInteger(v.limits.requestWindowMs)||v.limits.requestWindowMs<1||v.limits.requestWindowMs>604800000||!Number.isSafeInteger(v.limits.candles)||v.limits.candles<1||v.limits.candles>500)throw Error('Invalid aggregation capability coverage');return v;
}
