import type {RangeAggregationResponse} from './range-wire';

// Only the active origin is covered by this frame. Earlier disconnected runs
// and their proof joins are conveyed separately by the validated catalogue.
export function streamCoverage(message:RangeAggregationResponse){
 const f=message.frame;
 if('kind' in f)throw Error('Pending origin has no published cursor');
 const {from,to,observedThrough,sourceThrough}=f.coverage;
 const start=Math.min(to,Math.max(from,f.origin.from));
 const end=Math.min(to,observedThrough);
 const gaps=[];
 if(start>from)gaps.push({from,to:start,reason:'uncertified-prefix'});
 if(Math.max(start,end)<to)gaps.push({from:Math.max(start,end),to,reason:'unconfirmed-tail'});
 return {available:end>start?[{from:start,to:end}]:[],gaps,sourceThroughMs:sourceThrough,
  prefix:{ordinal:f.prefix.ordinal==='available'?'known':'unknown',cvd:f.prefix.cvd==='available'?'known':'unknown',
   session:'unknown'},state:f.state==='ready'&&gaps.length?'partial':f.state};
}

// Deltas may repeat the first (previously forming) bar and include unchanged
// bars on prefix promotion. They may never jump over unseen executions.
export function coversAdvance(message:RangeAggregationResponse,after:number){
 const f=message.frame;
 if('kind' in f||f.progress.cursor<after)return false;
 let cursor=after;
 for(const bar of f.candles){
  const first=Number(bar.firstExecution.split(':').at(-1)),last=Number(bar.lastExecution.split(':').at(-1));
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first>cursor+1||last-first+1!==bar.trades)return false;
  cursor=Math.max(cursor,last);
 }
 return cursor===f.progress.cursor;
}

// Hash the public range manifest rather than a private filesystem path. The
// cursor distinguishes advancing canonical publications without a catalogue.
export function pageManifest(message:RangeAggregationResponse,before:string){
 const {frame:f,scope,catalogue}=message;
 if('kind' in f||f.mode!=='snapshot'||f.candles.some(c=>!c.closed))throw Error('History requires a closed snapshot');
 const first=f.candles[0],last=f.candles.at(-1);
 return {identity:f.identity,scope,revision:catalogue?.revision??f.progress.cursor,
  sourceCut:String(f.progress.cursor),requested:{from:f.coverage.from,to:f.coverage.to,before},
  available:first&&last?[{from:first.openTimeMs,to:last.closeTimeMs+1}]:[],
  next:first?.firstExecution??null};
}
