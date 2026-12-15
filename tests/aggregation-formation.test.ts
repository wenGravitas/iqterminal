import {expect,it} from 'vitest';
import {CandleAggregator,type AggregatedCandle,type AggregationTrade} from '../src/aggregation/engine';
import {FormationKernel,type FormationOptions} from '../src/aggregation/formation';
import {attachAtBoundary,formPage,resumeProjectedPage,sizeUnion} from '../src/aggregation/projection';

const source='binance:perpetual:BTCUSDT',anchor=86400000-3000;
const input:FormationOptions={source,epoch:'a'.repeat(64),tickSize:'0.1',anchorFrom:anchor,origin:'canonical',orderVersion:1,
 unitsVersion:1,granularity:'aggregate-trade',clock:'event',spec:{kind:'trend-reversal',continuation:'15',reversal:'11',distanceUnit:'ticks',version:1}};
const rows:AggregationTrade[]=['100','101.5','102','100.9','100.99','98','101','102.5','103','103.01'].map((price,i)=>({
 id:source+':agg:'+(i+1),sequence:String(i+1),timeMs:anchor+Math.floor(i/2)*1000,price,quantity:'1',quoteNotional:price,side:i%2?'sell':'buy'
}));
const bounds=['50','100','101','102','103','104'];
const views=[{rowPrice:'0.1'},{rowPrice:'1',tradeSizeBoundaries:bounds},{rowPrice:'0.5',sessionVwap:{anchorFrom:anchor}}];
const thin=({cells,utcDays,tradeSizes,sessionVwap,...b}:AggregatedCandle)=>b;
for(const options of [input,{...input,spec:{version:1,kind:'time',unit:'second',period:2}},
 {...input,origin:'certified',certifiedStart:{firstExecution:rows[0]!.id,open:'100',direction:-1}}] as FormationOptions[]){
 it('matches every checkpoint split for '+options.origin+' '+options.spec.kind,()=>{
  const expected=views.map(view=>{
   const legacy=new CandleAggregator({...options,...view});
   const closed=rows.flatMap(row=>{const b=legacy.push(row).closed;return b?[b]:[];});
   return {closed,checkpoint:legacy.checkpoint()};
  });
  for(let i=0;i<=rows.length;i++){
   const a=formPage(options,views,rows.slice(0,i));
   const b=formPage(options,views,rows.slice(i),structuredClone(a.checkpoint));
   expect([...a.closed,...b.closed]).toEqual(expected[0]!.closed.map(thin));
   expect(b.checkpoint.formation).toEqual(formPage(options,[],rows).checkpoint.formation);
   expected.forEach((v,j)=>{
    expect([...a.projected[j]!,...b.projected[j]!]).toEqual(v.closed);
    expect(b.checkpoint.projections[j]!.payload).toEqual(v.checkpoint);
   });
  }
 });
}
it('refuses partial pages, invalid checkpoints and projections from a different source cut',()=>{
 const first=formPage(input,views,rows.slice(0,1)).checkpoint,copy=structuredClone(first);
 const dupe=formPage(input,views,[rows[0]!],first);
 expect(dupe.checkpoint.formation).toEqual(first.formation);
 for(const bad of [{...rows[0]!,quantity:'2'},{...rows[2]!,price:'NaN'},{...rows[2]!,timeMs:anchor-1}]){
  expect(()=>formPage(input,views,[rows[1]!,bad],first)).toThrow();
  expect(first).toEqual(copy);
 }
 const stale=structuredClone(first);stale.projections[0]!.revision++;
 expect(()=>formPage(input,views,[],stale)).toThrow(/replay/);
 const invalid=structuredClone(first);invalid.formation.current!.volume='10';
 expect(()=>formPage(input,[],[],invalid)).toThrow();
 expect(()=>formPage({...input,epoch:'b'.repeat(64)},[],[],first)).toThrow();
 expect(()=>formPage(input,[{rowPrice:'2'}],[],first)).toThrow(/replay/);
 expect(formPage(input,[],rows.slice(1),first).checkpoint.formation).toEqual(formPage(input,[],rows).checkpoint.formation);
 const view={rowPrice:'0.1',maxCells:1},legacy=new CandleAggregator({...input,...view});
 const page=resumeProjectedPage(input,view,legacy.checkpoint());
 page.push(rows[0]!);expect(()=>page.push(rows[1]!)).toThrow(/cell budget/);
 expect(()=>page.checkpoint()).toThrow(/Discard/);
});
it('unions whole size bands and refuses a cut inside a band',()=>{
 const profile=formPage(input,views,rows).projected[1]![0]!.tradeSizes!;
 expect(sizeUnion(profile,['101'])!.map(c=>c.buyCount+c.sellCount)).toEqual([1,1]);
 expect(sizeUnion(profile,['100.5'])).toBeNull();
});

it('adds a profile after a closed bar without replay and refuses missing VWAP history',()=>{
 const first=formPage(input,[],rows.slice(0,2)).checkpoint;
 const joined=attachAtBoundary(input,views[0]!,first);
 expect(formPage(input,[views[0]!],rows.slice(2),joined).projected[0]).toEqual(formPage(input,[views[0]!],rows).projected[0]!.slice(1));
 expect(()=>attachAtBoundary(input,views[2]!,first)).toThrow(/replay/);
 expect(()=>attachAtBoundary(input,views[0]!,formPage(input,[],rows.slice(0,1)).checkpoint)).toThrow(/replay/);
});
