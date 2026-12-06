import {expect,it} from 'vitest';
import {CandleAggregator,type AggregationTrade} from '../src/aggregation/engine';
import {AGGREGATION_SESSION_LIMITS,validateCandleSessionStatistics,validateSourceTotals} from '../src/aggregation/session-statistics';
import {timeBucket} from '../src/aggregation/spec';
const midnight=Date.UTC(2026,11,5),options={source:'binance:perpetual:BTCUSDT',spec:{version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'50',reversal:'29'} as const,tickSize:'0.1',rowPrice:'1'};
function trade(id:number,price:string,quantity:string,quoteNotional:string,timeMs:number,side:'buy'|'sell'):AggregationTrade{return {id:`execution:${id}`,sequence:String(id),price,quantity,quoteNotional,timeMs,side};}
const input=[trade(1,'100','2','200',midnight-1,'buy'),trade(2,'106','1','106',midnight+1,'sell'),trade(3,'106','3','318',midnight+1,'sell'),trade(4,'112','1','112',midnight+2,'buy'),trade(5,'112','10','1120',midnight+2,'buy')];

it('keeps UTC extrema on their actual execution day when an event candle crosses midnight',()=>{
 const a=new CandleAggregator(options);a.push(input[0]!);const b=a.push(input[1]!).closed!;
 expect(b).toMatchObject({openTimeMs:midnight-1,closeTimeMs:midnight+1,delta:'1',cumulativeDelta:'1',cumulativeQuoteDelta:'94',trades:2});
 expect(b.utcDays).toEqual([
  {day:midnight-86400000,firstTimeMs:midnight-1,lastTimeMs:midnight-1,firstExecution:'execution:1',lastExecution:'execution:1',trades:1,open:'100',close:'100',volume:'2',high:'100',low:'100',highTimeMs:midnight-1,lowTimeMs:midnight-1,highExecution:'execution:1',lowExecution:'execution:1'},
  {day:midnight,firstTimeMs:midnight+1,lastTimeMs:midnight+1,firstExecution:'execution:2',lastExecution:'execution:2',trades:1,open:'106',close:'106',volume:'1',high:'106',low:'106',highTimeMs:midnight+1,lowTimeMs:midnight+1,highExecution:'execution:2',lowExecution:'execution:2'},
 ]);validateCandleSessionStatistics(b,a.checkpoint().sourceTotals);
});

it('retains first touches and timestamp ties within custom UTC time buckets spanning midnight',()=>{
 const spec={version:1,kind:'time',period:7,unit:'minute'} as const;let day=midnight;while(timeBucket(spec,day-1).to===day)day+=86400000;
 const a=new CandleAggregator({...options,spec}),rows=[trade(1,'100','2','200',day-1,'buy'),trade(2,'101','5','505',day+1,'sell'),trade(3,'103','4','412',day+1,'buy'),trade(4,'101','3','303',day+2,'sell')];for(const t of rows)a.push(t);
 const b=a.snapshot()!;expect(b.utcDays).toHaveLength(2);expect(b.utcDays[1]).toMatchObject({day,high:'103',highExecution:'execution:3',highTimeMs:day+1,low:'101',lowExecution:'execution:2',lowTimeMs:day+1,trades:3});
 expect(b).toMatchObject({delta:'-2',quoteDelta:'-196',cumulativeDelta:'-2',cumulativeQuoteDelta:'-196'});expect(b.utcDays.reduce((n,d)=>n+d.trades,0)).toBe(4);validateCandleSessionStatistics(b,a.checkpoint().sourceTotals);
});

it('carries exact observed-prefix CVD across closed candles and all warm-replay splits',()=>{
 const full=new CandleAggregator(options),expected=input.map(t=>full.push(t).closed).filter(Boolean);
 expect(expected.map(b=>[b!.cumulativeDelta,b!.cumulativeQuoteDelta])).toEqual([['1','94'],['-1','-112']]);
 expect(full.snapshot()).toMatchObject({ordinal:2,delta:'10',cumulativeDelta:'9',cumulativeQuoteDelta:'1008'});
 expect(full.checkpoint().sourceTotals).toEqual({volume:'17',quoteVolume:'1856',delta:'9',quoteDelta:'1008',trades:5});
 for(let split=0;split<=input.length;split++){
  const a=new CandleAggregator({...options,dedupCapacity:2}),bars=input.slice(0,split).map(t=>a.push(t).closed).filter(Boolean),b=new CandleAggregator({...options,dedupCapacity:2});b.restore(JSON.parse(JSON.stringify(a.checkpoint())));
  bars.push(...input.slice(split).map(t=>b.push(t).closed).filter(Boolean));expect(bars).toEqual(expected);expect(b.snapshot()).toEqual(full.snapshot());expect(b.checkpoint().sourceTotals).toEqual(full.checkpoint().sourceTotals);
 }
});

it('does not add duplicate, out-of-order or rejected observations to source totals or day statistics',()=>{
 const a=new CandleAggregator(options);a.push(input[0]!);const before=a.checkpoint();expect(a.push(input[0]!).duplicate).toBe(true);
 for(const bad of [{...input[0]!,quantity:'3'},{...input[1]!,timeMs:midnight-2}]){expect(()=>a.push(bad)).toThrow();expect(a.checkpoint()).toEqual(before);}
 const payload=a.checkpoint();payload.sourceTotals.volume='999';payload.current!.utcDays[0]!.high='999';expect(a.checkpoint()).toEqual(before);
});

it('bounds observed day parts before mutating a long-running candle and preserves truncated-window warm starts',()=>{
 const config={...options,dedupCapacity:2},a=new CandleAggregator(config);
 for(let i=0;i<AGGREGATION_SESSION_LIMITS.daysPerCandle;i++)a.push(trade(i+1,'100','1','100',1000+i*86400000,'buy'));
 const limit=AGGREGATION_SESSION_LIMITS.daysPerCandle,before=a.checkpoint();expect(before.current!.utcDays).toHaveLength(limit);expect(()=>a.push(trade(limit+1,'100','1','100',1000+limit*86400000,'buy'))).toThrow('UTC day budget');expect(a.checkpoint()).toEqual(before);
 const b=new CandleAggregator(config);b.restore(JSON.parse(JSON.stringify(before)));expect(b.checkpoint()).toEqual(before);
},15000);

it('validates UTC metadata and retained first touches rather than trusting self-consistent cached prices',()=>{
 const a=new CandleAggregator({...options,spec:{...options.spec,continuation:'1000'}});
 for(const t of [trade(1,'100','2','200',midnight-1,'buy'),trade(2,'101','5','505',midnight+1,'sell'),trade(3,'103','4','412',midnight+1,'buy'),trade(4,'101','3','303',midnight+2,'sell')])a.push(t);
 const before=a.checkpoint();const edits:Array<(c:any)=>void>=[c=>c.sourceTotals.delta='100',c=>c.sourceTotals.trades++,c=>delete c.sourceTotals,c=>c.current.cumulativeDelta='0',c=>c.current.utcDays[1].day++,c=>c.current.utcDays[1].highTimeMs=midnight-1,c=>c.current.utcDays[1].lowExecution='execution:4',c=>{c.current.utcDays[1].lowExecution='execution:4';c.current.utcDays[1].lowTimeMs=midnight+2;},c=>c.current.utcDays.reverse(),c=>c.current.utcDays.pop(),c=>c.current.utcDays[1].trades--,c=>c.current.utcDays[1].extra=true];
 for(const edit of edits){const c=structuredClone(before);edit(c);expect(()=>a.restore(c)).toThrow();expect(a.checkpoint()).toEqual(before);}
});

it('accepts zero quote observations while refusing incomplete or impossible source counters',()=>{
 const a=new CandleAggregator(options);a.push(trade(1,'100','0.00000001','0',midnight,'sell'));validateSourceTotals(a.checkpoint().sourceTotals);expect(a.checkpoint().sourceTotals).toMatchObject({delta:'-1e-8',quoteDelta:'0'});
 for(const value of [{volume:'1',quoteVolume:'0',delta:'0',quoteDelta:'0',trades:1},{volume:'0',quoteVolume:'0',delta:'0',quoteDelta:'0',trades:1},{volume:'1',quoteVolume:'100',delta:'1',quoteDelta:'101',trades:1}])expect(()=>validateSourceTotals(value)).toThrow();
});
