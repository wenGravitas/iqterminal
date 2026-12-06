import {Decimal} from 'decimal.js';
import {expect,it} from 'vitest';
import {CandleAggregator,type AggregationOptions,type AggregationTrade} from '../src/aggregation/engine';
import {validDeltaExtrema} from '../src/aggregation/delta-extrema';
import {decodeExecutionAggregation} from '../src/aggregation/wire-validation';
import {EXECUTION_FIXTURE_NOW as NOW,EXECUTION_FIXTURE_SPEC as spec,executionFixtureResponse} from './fixtures/execution-aggregation';

const options:AggregationOptions={source:'binance:perpetual:BTCUSDT',spec:{version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'6',reversal:'4'},tickSize:'0.5',rowPrice:'1'};
const input:AggregationTrade[]=[['100','2','200','buy'],['101','5','505','sell'],['102','4','408','buy'],['103','3','309','sell']].map(([price,quantity,quoteNotional,side],i)=>({id:`execution:${i+1}`,sequence:String(i+1),timeMs:1000,price:price!,quantity:quantity!,quoteNotional:quoteNotional!,side:side as 'buy'|'sell'}));
const extremes={delta:'-2',minDelta:'-3',maxDelta:'2',quoteDelta:'-206',minQuoteDelta:'-305',maxQuoteDelta:'200'};

it('retains the observed intrabar delta path rather than deriving extrema from final totals',()=>{
 const event=new CandleAggregator(options);const results=input.map(t=>event.push(t));expect(results.at(-1)!.closed).toMatchObject({...extremes,volume:'14',quoteVolume:'1422',trades:4});
 expect(event.snapshot()).toBeNull();event.push({...input[0]!,id:'execution:5',sequence:'5',quantity:'7',quoteNotional:'721',side:'sell'});
 expect(event.snapshot()).toMatchObject({ordinal:1,delta:'-7',minDelta:'-7',maxDelta:'0',minQuoteDelta:'-721',maxQuoteDelta:'0',trades:1});
 const time=new CandleAggregator({...options,spec:{version:1,kind:'time',period:1,unit:'second'}});for(const t of input)time.push(t);
 expect(time.push({...input[0]!,id:'execution:5',sequence:'5',timeMs:2000}).closed).toMatchObject(extremes);
 expect(time.snapshot()).toMatchObject({minDelta:'0',maxDelta:'2',minQuoteDelta:'0',maxQuoteDelta:'200',trades:1});
});

it('resumes exact extrema through every checkpoint split, including a truncated duplicate window',()=>{
 const config={...options,dedupCapacity:2,spec:{...options.spec,kind:'trend-reversal' as const,version:1 as const,distanceUnit:'ticks' as const,continuation:'100',reversal:'100'}};
 const full=new CandleAggregator(config);for(const t of input)full.push(t);expect(full.snapshot()).toMatchObject(extremes);
 for(let split=0;split<=input.length;split++){
  const a=new CandleAggregator(config);for(const t of input.slice(0,split))a.push(t);
  const b=new CandleAggregator(config);b.restore(JSON.parse(JSON.stringify(a.checkpoint())));for(const t of input.slice(split))b.push(t);
  expect(b.checkpoint()).toEqual(full.checkpoint());
 }
 const before=full.checkpoint();expect(full.push(input.at(-1)!).duplicate).toBe(true);expect(full.checkpoint()).toEqual(before);
 const bad=full.checkpoint();bad.current!.minDelta='-2';expect(()=>full.restore(bad)).toThrow('execution path');expect(full.checkpoint()).toEqual(before);
});

it('checks retained execution extrema even when a false value fits final financial bounds',()=>{
 const a=new CandleAggregator({...options,spec:{...options.spec,kind:'trend-reversal',version:1,distanceUnit:'ticks',continuation:'100',reversal:'100'}});for(const t of input)a.push(t);
 for(const [name,value] of [['maxDelta','1'],['minDelta','-2'],['maxQuoteDelta','103'],['minQuoteDelta','-250']] as const){
  const bad=a.checkpoint();bad.current![name]=value;expect(()=>a.restore(bad)).toThrow('execution path');
 }
 const missing=a.checkpoint() as any;delete missing.current.minDelta;expect(()=>a.restore(missing)).toThrow('fields');
 const old=a.checkpoint() as any;old.version=1;expect(()=>a.restore(old)).toThrow('Incompatible');
});

it('preserves tiny execution quantities and zero quote notional without a fabricated extreme',()=>{
 const a=new CandleAggregator(options);a.push({...input[0]!,quantity:'0.000000000000000001',quoteNotional:'0',side:'sell'});a.push({...input[1]!,quantity:'0.000000000000000003',quoteNotional:'0',side:'buy'});
 expect(a.snapshot()).toMatchObject({delta:'2e-18',minDelta:'-1e-18',maxDelta:'2e-18',quoteDelta:'0',minQuoteDelta:'0',maxQuoteDelta:'0'});
 const b=new CandleAggregator(options);b.restore(JSON.parse(JSON.stringify(a.checkpoint())));expect(b.checkpoint()).toEqual(a.checkpoint());
});

it('rejects missing, noncanonical, out-of-bounds and jointly unreachable extrema on both wire details',()=>{
 const expected={source:options.source,spec,detail:'footprint' as const,rowPrice:'0.1',from:NOW-900000,to:NOW+5000};
 for(const detail of ['candles','footprint'] as const)for(const edit of [(b:any)=>delete b.minDelta,(b:any)=>b.maxDelta='-0.1',(b:any)=>b.minDelta='0.1',(b:any)=>b.maxDelta='0.2',(b:any)=>b.minDelta='-0.1',(b:any)=>b.maxDelta='0',(b:any)=>b.minQuoteDelta='-10',(b:any)=>b.maxQuoteDelta='21',(b:any)=>b.minDelta='-0.00',(b:any)=>b.maxQuoteDelta='1e-1000']){
  const response=executionFixtureResponse({...expected,detail});edit(response.candles[0]);expect(()=>decodeExecutionAggregation(response,{...expected,detail})).toThrow();
 }
});

it('matches reachable extrema of every unit trade path through seven executions',()=>{
 for(let count=0;count<=7;count++){
  const reachable=new Set<string>();
  for(let mask=0;mask<2**count;mask++){
   let delta=0,min=0,max=0;for(let i=0;i<count;i++){delta+=(mask>>i)&1?1:-1;min=Math.min(min,delta);max=Math.max(max,delta);}reachable.add(`${delta}:${min}:${max}`);
  }
  for(let delta=-count;delta<=count;delta+=2)for(let min=-count;min<=0;min++)for(let max=0;max<=count;max++){
   expect(validDeltaExtrema(new Decimal(count),new Decimal(delta),new Decimal(min),new Decimal(max)),`${count} trades, ${delta}:${min}:${max}`).toBe(reachable.has(`${delta}:${min}:${max}`));
  }
 }
});
