import {Decimal} from 'decimal.js';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
export interface AggregationSizeCell {buy:string;sell:string;buyCount:number;sellCount:number}
export interface AggregationSizeProfile {version:1;boundaries:string[];cells:AggregationSizeCell[]}
/** Same seven USD-proxy groups as Trade Size; classification is independent
 * of candle geometry and price rows. Equality belongs to the higher group. */
export function aggregationSizeBoundaries(value:unknown):string[] {
 if(!Array.isArray(value)||value.length!==6)throw Error('Six increasing trade-size boundaries required');
 const bounds=value.map(raw=>{
  if(typeof raw!=='string'||! /^(?:0|[1-9]\d{0,23})(?:\.\d{1,32})?$/.test(raw))throw Error('Invalid trade-size boundary');
  const number=new Exact(raw);if(number.lte(0)||number.gt('1000000000000')||number.dp()>8)throw Error('Invalid trade-size boundary');return number.toFixed();
 });
 if(bounds.some((bound,index)=>index>0&&new Exact(bound).lte(bounds[index-1]!)))throw Error('Trade-size boundaries must increase');
 return bounds;
}
export function emptyAggregationSizes(boundaries:readonly string[]):AggregationSizeProfile {return {version:1,boundaries:[...boundaries],cells:Array.from({length:7},()=>({buy:'0',sell:'0',buyCount:0,sellCount:0}))};}
export function observeAggregationSize(profile:AggregationSizeProfile,side:'buy'|'sell',notional:Decimal){
 const group=profile.boundaries.findIndex(bound=>notional.lt(bound)),cell=profile.cells[group<0?6:group]!;
 const key=side==='buy'?'buyCount':'sellCount';if(!Number.isSafeInteger(cell[key]+1))throw Error('Aggregation size count exhausted');
 cell[side]=new Exact(cell[side]).add(notional).toString();cell[key]++;
}
function decimal(value:unknown){if(typeof value!=='string'||value.length>100)throw Error('Invalid aggregation size amount');const n=new Exact(value);if(!n.isFinite()||n.lt(0)||n.sd()>80||n.toString()!==value)throw Error('Invalid aggregation size amount');return n;}
/** Financial checks apply to both closed wire candles and warm checkpoints.
 * A retained ordered suffix is checked separately against its exact groups. */
export function validateAggregationSizes(value:unknown,boundaries:readonly string[]|undefined,candle:{quoteVolume:string;quoteDelta:string;trades:number}):asserts value is AggregationSizeProfile|undefined {
 if(!boundaries){if(value!==undefined)throw Error('Unexpected aggregation size statistics');return;}
 const p=value as AggregationSizeProfile;
 if(!p||Object.keys(p).sort().join(',')!=='boundaries,cells,version'||p.version!==1||JSON.stringify(p.boundaries)!==JSON.stringify(boundaries)||!Array.isArray(p.cells)||p.cells.length!==7)throw Error('Aggregation size classification mismatch');
 let buy=new Exact(0),sell=new Exact(0),count=0;
 for(let group=0;group<7;group++){
  const cell=p.cells[group]!;
  if(!cell||Object.keys(cell).sort().join(',')!=='buy,buyCount,sell,sellCount')throw Error('Invalid aggregation size fields');
  for(const side of ['buy','sell'] as const){
   const amount=decimal(cell[side]),n=cell[side==='buy'?'buyCount':'sellCount'];
   if(!Number.isSafeInteger(n)||n<0||n===0&&!amount.isZero()||n>0&&(group>0&&amount.lt(new Exact(boundaries[group-1]!).mul(n))||group<6&&amount.gte(new Exact(boundaries[group]!).mul(n))))throw Error('Invalid aggregation size group');
   count+=n;if(!Number.isSafeInteger(count))throw Error('Aggregation size count overflow');
   if(side==='buy')buy=buy.add(amount);else sell=sell.add(amount);
  }
 }
 if(count!==candle.trades||!buy.add(sell).eq(candle.quoteVolume)||!buy.sub(sell).eq(candle.quoteDelta))throw Error('Aggregation size totals disagree');
}
export function validateRetainedAggregationSizes(profile:AggregationSizeProfile,retained:AggregationSizeProfile,complete:boolean){
 for(let i=0;i<7;i++)for(const side of ['buy','sell'] as const){const key=side==='buy'?'buyCount':'sellCount',full=profile.cells[i]!,part=retained.cells[i]!;
  const remaining=new Exact(full[side]).sub(part[side]),count=full[key]-part[key];
  if(count<0||remaining.lt(0)||count===0&&!remaining.isZero()||complete&&(count!==0||!remaining.isZero()))throw Error('Checkpoint executions disagree with size statistics');
  if(count>0&&(i>0&&remaining.lt(new Exact(profile.boundaries[i-1]!).mul(count))||i<6&&remaining.gte(new Exact(profile.boundaries[i]!).mul(count))))throw Error('Checkpoint residual size classification mismatch');
 }
}
