/** Called inside the existing history owner after family-specific wire validation.
 * A missing source cursor remains unknown. Publication time never advances a
 * source clock, and coverage never supplies an implicit financial value. */
import type {NativeExactCvd} from '../feed/cvd-exact-native';
import type {MinuteHistoryPayload} from '../feed/recorded-minute-history';
import {RAW_OPEN_INTEREST_MAX_OBSERVATIONS} from '../feed/raw-open-interest';
import type {OiHistoryPayload} from '../feed/raw-open-interest-history';

type Range={from:number;to:number};
type Gap=Range&{reason?:string};
type Venue='binance'|'bybit'|'hyperliquid';
type Descriptor={
 product:'cvd'|'recorded-candles'|'open-interest'|'positioning'|'liquidations';
 venue:Venue;market:'spot'|'perpetual';instrument:'BTCUSDT'|'BTC';
 unitsVersion:string;granularity:string;epoch:string|null;
 clock:'event'|'observed';assurance:'exact'|'recorded-sparse'|'inferred';
 modelVersion?:string;
};
type Cut={incarnation:string|null;revision:number|null;sourceCut:string|number|null;sourceThroughMs:number|null};
export class HistoryPageFailure extends Error {
 constructor(readonly reason:'capacity'|'stale'|'corrupt'|'unsupported'){super('History page '+reason);}
}

function interval(r:Range){
 if(!Number.isSafeInteger(r.from)||!Number.isSafeInteger(r.to)||r.from<0||r.to<=r.from)throw new HistoryPageFailure('corrupt');
}
function availableRanges(requested:Range,bounds:Range|undefined,gaps:readonly Gap[]){
 if(!bounds||bounds.from===bounds.to)return [];
 interval(bounds);
 let at=Math.max(requested.from,bounds.from);
 const end=Math.min(requested.to,bounds.to),result:Range[]=[];
 for(const gap of [...gaps].sort((a,b)=>a.from-b.from)){
  interval(gap);
  if(gap.to<=at)continue;
  if(gap.from>=end)break;
  if(gap.from>at)result.push({from:at,to:gap.from});
  at=Math.max(at,gap.to);
 }
 if(at<end)result.push({from:at,to:end});
 return result;
}
export function familyPage<T>(source:Descriptor,requested:Range,cut:Cut,rows:readonly T[],
 time:(row:T)=>number,limit:number,options:{bounds?:Range;gaps?:readonly Gap[];unavailable?:boolean;ordered?:boolean}={}){
 interval(requested);
 if(rows.length>limit)throw new HistoryPageFailure('capacity');
 if(source.market==='spot'&&source.venue!=='binance'||source.instrument!==(source.venue==='hyperliquid'?'BTC':'BTCUSDT'))
  throw new HistoryPageFailure('unsupported');
 let previous=requested.from;
 for(const row of rows){
  const at=time(row);
  if(!Number.isSafeInteger(at)||at<requested.from||at>=requested.to||options.ordered!==false&&at<previous)
   throw new HistoryPageFailure('corrupt');
  previous=at;
 }
 const gaps=options.gaps??[],available=availableRanges(requested,options.bounds,gaps);
 const complete=available.length===1&&available[0]!.from===requested.from&&available[0]!.to===requested.to;
 const state=options.unavailable?'unavailable' as const:complete?'ready' as const:'partial' as const;
 return {version:1 as const,product:source.product,source,clock:source.clock,assurance:source.assurance,
  resolution:source.granularity==='minute'?{timeMs:60000}:{},...cut,rows,
  coverage:{requested:{from:requested.from,to:requested.to},available,gaps,state,
   sourceThroughMs:cut.sourceThroughMs,sourceCursor:cut.sourceCut,
   prefix:{ordinal:'unknown',cvd:'unknown',session:'unknown'} as const}};
}
export function nativeCvdPage(p:NativeExactCvd,expected:Range&{source:string}){
 if(p.source!==expected.source+':BTCUSDT'||p.from!==expected.from||p.to!==expected.to)
  throw new HistoryPageFailure('stale');
 const [venue,market]=expected.source.split(':') as ['binance'|'bybit','spot'|'perpetual'];
 return familyPage({product:'cvd',venue,market,instrument:'BTCUSDT',granularity:'minute',
  unitsVersion:'BTC/USDT-v1',epoch:null,clock:'event',assurance:'exact'},expected,
  {incarnation:p.incarnation,revision:p.revision,sourceCut:p.watermark,sourceThroughMs:p.coverage.to>p.coverage.from?p.coverage.to:null},
  p.buckets,b=>b.time,1440,{bounds:p.coverage,gaps:p.coverage.gaps,unavailable:p.status==='awaiting'});
}
export function recordedPage(p:MinuteHistoryPayload){
 const snap=p.publicationSnapshot,{venue,market,dataset}=p.request;
 return familyPage({product:dataset==='cvd'?'cvd':'recorded-candles',venue,market,instrument:'BTCUSDT',
  granularity:'minute',unitsVersion:'BTC/USDT-v1',epoch:null,clock:'event',assurance:'recorded-sparse'},p.request,
  {incarnation:snap.catalogueHead.origin,revision:snap.generation,sourceCut:snap.checkpoint,sourceThroughMs:null},
  p.bars,b=>b.timeMs,1440,{unavailable:p.coverage.state==='unavailable',
   gaps:[...p.coverage.missing,...p.coverage.partitions.flatMap(part=>part.coverage.gaps)]});
}
export function oiPages(p:OiHistoryPayload){
 const warm=p.warm,hot=p.hot;
 return p.venues.map(venue=>{
  const archive=warm.state==='publication-asof'?warm.venues.find(v=>v.venue===venue):undefined;
  const publication=archive?.publication;
  const observations=p.observations.filter(v=>v.venue===venue);
  const retry=warm.state==='unavailable'||hot.state==='unavailable'||!!archive?.failures.some(f=>f.reason==='origin');
  const page=familyPage({product:'open-interest',venue,market:'perpetual',instrument:venue==='hyperliquid'?'BTC':'BTCUSDT',
   granularity:'observation',unitsVersion:'BTC-v1',epoch:null,clock:'observed',assurance:'recorded-sparse'},p,
   {incarnation:publication?.catalogueHead.origin??null,revision:publication?.generation??null,
    sourceCut:publication?.checkpoint??null,sourceThroughMs:null},observations,v=>v.sourceTimeMs,RAW_OPEN_INTEREST_MAX_OBSERVATIONS+1,
   {ordered:false,unavailable:!observations.length&&hot.state==='unavailable'&&(!archive||archive.state==='unavailable')});
  return {...page,retry,hotAsOf:hot.state==='read'?hot.asOfMs:null,archiveMissing:archive?.missing??[]};
 });
}
