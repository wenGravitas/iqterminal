import {describe,it,expect} from 'vitest';
import {CandleAggregator,type AggregationOptions,type AggregationTrade} from '../src/aggregation/engine';
const options:AggregationOptions={source:'binance:perpetual:BTCUSDT',spec:{version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'12',reversal:'8'},tickSize:'0.5',rowPrice:'1'};
const trade=(id:number,price:string,timeMs=1000):AggregationTrade=>({id:`execution:${id}`,sequence:String(id),timeMs,price,quantity:'0.1',quoteNotional:'10',side:id%2?'buy':'sell'});
function developing(){const a=new CandleAggregator(options);a.push(trade(1,'100'));a.push(trade(2,'101'));return a;}
describe('untrusted aggregation checkpoints',()=>{
 it('round trips decoded empty, developing and threshold-closed checkpoints without aliases',()=>{
  const a=new CandleAggregator(options);
  for(const input of [null,trade(1,'100'),trade(2,'106')]){
   if(input)a.push(input);
   const checkpoint=JSON.parse(JSON.stringify(a.checkpoint())),restored=new CandleAggregator(options);restored.restore(checkpoint);
   expect(restored.checkpoint()).toEqual(a.checkpoint());checkpoint.direction=-1;
   expect(restored.checkpoint()).toEqual(a.checkpoint());
  }
 });
 it('rejects malformed fields, cursors, identities and ordering without modifying live state',()=>{
  const a=developing(),original=a.checkpoint();
  const changes:Array<(c:any)=>void>=[c=>c.version=1,c=>c.extra=true,c=>c.key+='other',c=>c.ordinal=0,c=>c.time=-1,c=>c.sequence='-1',c=>c.dedup=null,c=>c.dedup=[],c=>c.dedup.push(c.dedup[0]),c=>c.dedup.reverse(),c=>c.dedup[0][1]='invalid',c=>c.current.id='other',c=>c.current.lastExecution='other',c=>c.current.firstExecution='other',c=>c.current.closeTimeMs++,c=>c.current.ordinal++,c=>c.current.closed=true,c=>c.current.bucketEndMs=2000];
  for(const change of changes){const c=structuredClone(original);change(c);expect(()=>a.restore(c)).toThrow();expect(a.checkpoint()).toEqual(original);}
  for(const c of [null,[],{},undefined]){expect(()=>a.restore(c)).toThrow();expect(a.checkpoint()).toEqual(original);}
 });
 it('reconciles OHLC, every footprint total and the retained execution window',()=>{
  const a=developing(),original=a.checkpoint();
  const changes:Array<(c:any)=>void>=[c=>c.current.volume='0.3',c=>c.current.quoteVolume='21',c=>c.current.delta='0.1',c=>c.current.quoteDelta='1',c=>c.current.trades++,c=>c.current.high='100',c=>c.current.low='102',c=>c.current.open='100.1',c=>c.current.close='102',c=>c.current.cells.reverse(),c=>c.current.cells[0].price='99',c=>c.current.cells[0].buy='-1',c=>c.current.cells[0].trades=0,c=>c.current.cells[0].buyNotional='11',c=>{c.current.cells[0].buy='0.05';c.current.cells[1].buy='0.05';}];
  for(const change of changes){const c=structuredClone(original);change(c);expect(()=>a.restore(c)).toThrow();expect(a.checkpoint()).toEqual(original);}
 });
 it('rejects a developing event candle that already crossed an exact threshold',()=>{
  const a=developing(),checkpoint=a.checkpoint();checkpoint.current!.open='95';checkpoint.current!.low='95';
  expect(()=>new CandleAggregator(options).restore(checkpoint)).toThrow('threshold');
 });
 it('validates UTC time boundaries, including a week beginning before the Unix epoch',()=>{
  for(const unit of ['second','week','month'] as const){
   const config={...options,spec:{version:1,kind:'time',period:1,unit} as const},a=new CandleAggregator(config);a.push(trade(1,'100',0));
   const b=new CandleAggregator(config);b.restore(JSON.parse(JSON.stringify(a.checkpoint())));expect(b.checkpoint()).toEqual(a.checkpoint());
   const bad=a.checkpoint();bad.current!.bucketEndMs!++;expect(()=>b.restore(bad)).toThrow('boundary');
   const invalid=a.checkpoint();invalid.direction=1;expect(()=>b.restore(invalid)).toThrow();
  }
 });
 it('resumes after the beginning of a developing candle has left the bounded dedup window',()=>{
  const config={...options,dedupCapacity:2},a=new CandleAggregator(config);
  for(let i=1;i<=6;i++)a.push(trade(i,i%2?'100':'101'));
  const b=new CandleAggregator(config);b.restore(JSON.parse(JSON.stringify(a.checkpoint())));
  expect(b.push(trade(7,'106'))).toEqual(a.push(trade(7,'106')));expect(b.checkpoint()).toEqual(a.checkpoint());
 });
 it('accepts canonical scientific decimals, zero-valued footprint price rows and detached snapshots',()=>{
  const config={...options,tickSize:'0.00000001',rowPrice:'1'},a=new CandleAggregator(config);a.push({...trade(1,'0.00000001'),quantity:'0.00000001',quoteNotional:'0.0000000000000001'});
  const b=new CandleAggregator(config),payload=JSON.parse(JSON.stringify(a.checkpoint()));b.restore(payload);expect(b.checkpoint()).toEqual(a.checkpoint());
  payload.current.cells[0].buy='0';expect(b.checkpoint()).toEqual(a.checkpoint());
 });
 it('matches uninterrupted replay at every possible checkpoint split with repeated timestamps and gaps',()=>{
  const input=['100','101','106','106','105','102','102','96','120','120','114','114','110'].map((price,i)=>trade(i+1,price,i<6?1000:9000));
  const expected=new CandleAggregator(options),bars=input.map(t=>expected.push(t).closed).filter(Boolean);
  for(let split=0;split<=input.length;split++){
   const a=new CandleAggregator(options),actual=input.slice(0,split).map(t=>a.push(t).closed).filter(Boolean),b=new CandleAggregator(options);b.restore(JSON.parse(JSON.stringify(a.checkpoint())));
   actual.push(...input.slice(split).map(t=>b.push(t).closed).filter(Boolean));expect(actual).toEqual(bars);expect(b.checkpoint()).toEqual(expected.checkpoint());
  }
 });
});
