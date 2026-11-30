import {it,expect} from 'vitest';
import {CvdCalculation,validateCvdPayload,type CvdCalculationInput,type CvdBucket} from '../src/feed/cvd';
const request={sources:[],anchor:'continuous' as const,origin:0,custom:0};
const bucket=(time:number,baseText:string,quoteText='0',revision=1):CvdBucket=>({time,base:Number(baseText),quote:Number(quoteText),baseText,quoteText,revision});
const input=(buckets:CvdBucket[],snapshot=true):CvdCalculationInput=>({from:0,to:180000,buckets,snapshot,asOf:180000,coverage:{from:0,to:180000,gaps:[]}});
it('uses exact signed contributions without requiring a fictitious BTC history envelope',()=>{
 const calc=new CvdCalculation(request,true);calc.apply(input([bucket(0,'0.10000000000000000001','1.00000000000000000001'),bucket(60000,'0.20000000000000000002','-0.00000000000000000001')]));
 expect(calc.snapshot().at(-1)).toMatchObject({base:.3,baseText:'0.30000000000000000003',quote:1,quoteText:'1',partial:false});
});
it('recomputes exact correction suffixes, ignores older revisions and preserves pruning carry-in',()=>{
 const calc=new CvdCalculation(request,true);calc.apply(input([bucket(0,'0.1'),bucket(60000,'0.2')]));calc.apply(input([bucket(0,'0.3','0',2)],false));expect(calc.snapshot().at(-1)?.baseText).toBe('0.5');
 calc.apply(input([bucket(0,'9','0',1)],false));expect(calc.snapshot().at(-1)?.baseText).toBe('0.5');
 calc.apply({...input([bucket(120000,'0.4')],false),from:60000});expect(calc.snapshot().at(-1)?.baseText).toBe('0.9');
});
it('notices exact corrections that share a Float64 representation',()=>{
 const calc=new CvdCalculation(request,true);calc.apply(input([bucket(0,'1.00000000000000000001')]));calc.apply(input([bucket(0,'1.00000000000000000002','0',2)],false));expect(calc.snapshot()[0].baseText).toBe('1.00000000000000000002');
});
it('owns exact bucket values independently of the caller',()=>{
 const calc=new CvdCalculation(request,true),row=bucket(0,'1');calc.apply(input([row]));row.base=99;row.baseText='99';calc.apply(input([bucket(60000,'2')],false));expect(calc.snapshot().at(-1)?.baseText).toBe('3');
});
it('rejects missing, inconsistent and duplicate exact inputs without altering retained values',()=>{
 const calc=new CvdCalculation(request,true);calc.apply(input([bucket(0,'1')]));const before=structuredClone(calc.snapshot());
 for(const bad of [[{...bucket(60000,'1'),baseText:undefined}],[{...bucket(60000,'1'),base:2}],[bucket(60000,'1'),bucket(60000,'1')]]){expect(()=>calc.apply(input(bad,false))).toThrow();expect(calc.snapshot()).toEqual(before);}
});
it('rolls back touched buckets and checkpoints if exact cumulative capacity is exceeded',()=>{
 const calc=new CvdCalculation(request,true),huge='9'.repeat(192);calc.apply(input([bucket(0,huge)]));const before=structuredClone(calc.snapshot());expect(()=>calc.apply(input([bucket(60000,huge)],false))).toThrow('capacity');expect(calc.snapshot()).toEqual(before);
 calc.apply(input([bucket(0,'1','0',3)],false));expect(calc.snapshot().map(p=>p.baseText)).toEqual(['1']);
});
it('preserves default legacy arithmetic and the strict legacy source/unit validator',()=>{
 const calc=new CvdCalculation(request);calc.apply(input([bucket(0,'0.1'),bucket(60000,'0.2')]));expect(calc.snapshot().at(-1)?.base).toBe(.1+.2);expect(calc.snapshot().at(-1)?.baseText).toBeUndefined();
 expect(()=>validateCvdPayload({...input([]),version:1,source:'lighter:perpetual:0:USDC',baseUnit:'ETH',quoteUnit:'USD'},'binance:perpetual')).toThrow('Invalid signed execution history');
});
