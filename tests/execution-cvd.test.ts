import {certifiedFixtureResponse} from './fixtures/certified-aggregation';
import {expect,it} from 'vitest';
import {ExecutionCvd,EXECUTION_CVD_LIMITS} from '../src/feed/execution-cvd';
import {executionFixtureResponse,executionFixtureTrades,EXECUTION_FIXTURE_NOW as NOW} from './fixtures/execution-aggregation';
const response=()=>executionFixtureResponse({from:NOW-900000,to:NOW+5000});
const frame=(anchor:number,items:Array<[string,string,string,string]>)=>({...response(),anchorFrom:anchor,candles:items.map(([id,execution,base,quote],ordinal)=>({...response().candles[0]!,id,ordinal,lastExecution:`source:agg:${execution}`,cumulativeDelta:base,cumulativeQuoteDelta:quote}))});
it('aligns distinct prefixes through exact matching execution endpoints before converting to display numbers',()=>{
 const cvd=new ExecutionCvd();cvd.reconcile(frame(100,[['a','1','10000000000000000.00000001','20000000000000000.00000002']]));
 cvd.reconcile(frame(50,[['a','1','10000000000000001','20000000000000002'],['b','2','1.00000001','2.00000002']]));
 expect(cvd.anchor).toBe(100);expect(cvd.value('b')).toEqual({base:'2e-8',quote:'4e-8'});
 cvd.reconcile(frame(50,[['b','3','2.00000001','4.00000002']]));expect(cvd.value('b')).toEqual({base:'1.00000002',quote:'2.00000004'});
});
it('leaves disconnected history unavailable until an observed endpoint bridges its anchor',()=>{
 const cvd=new ExecutionCvd();cvd.reconcile(frame(100,[['a','1','2','20']]));
 cvd.reconcile(frame(50,[['b','2','12','120']]));expect(cvd.value('b')).toBeUndefined();
 cvd.reconcile(frame(50,[['a','1','10','100']]));expect(cvd.value('b')).toEqual({base:'4',quote:'40'});
});
it('rejects contradictory overlapping endpoints without changing any retained counter',()=>{
 const cvd=new ExecutionCvd();cvd.reconcile(frame(100,[['a','1','2','20'],['b','2','3','30']]));const before=cvd.diagnostics();
 expect(()=>cvd.reconcile(frame(50,[['a','1','10','100'],['b','2','20','200']]))).toThrow('Conflicting');
 expect(cvd.diagnostics()).toEqual(before);expect(cvd.value('b')).toEqual({base:'3',quote:'30'});
 // Late data cannot roll a counter back or reopen a confirmed candle.
 cvd.reconcile(frame(100,[['b','1','2','20']]));expect(cvd.value('b')).toEqual({base:'3',quote:'30'});
});
it('bounds retained anchor offsets and lightweight endpoints and resets scope explicitly',()=>{
 const cvd=new ExecutionCvd();cvd.reconcile(frame(100,[['bridge','1','0','0']]));
 for(let anchor=101;anchor<180;anchor++)cvd.reconcile(frame(anchor,[['bridge','1','0','0']]));
 expect(cvd.diagnostics().anchors).toBe(EXECUTION_CVD_LIMITS.anchors);
 cvd.reconcile(frame(100,Array.from({length:600},(_,i)=>[`c${i}`,String(i+2),String(i),String(i)])));
 expect(cvd.diagnostics().slots).toBe(EXECUTION_CVD_LIMITS.slots);cvd.clear();expect(cvd.anchor).toBeUndefined();expect(cvd.value('bridge')).toBeUndefined();
});

it('pending certified metadata preserves other origins and invalidates only an advanced unknown endpoint',()=>{
 const cvd=new ExecutionCvd(),initial=executionFixtureResponse({from:NOW-900000,to:NOW+5000,trades:executionFixtureTrades().slice(0,3)}),pending=certifiedFixtureResponse(),first=initial.candles[0]!,forming=initial.candles[1]!;
 cvd.reconcile(initial);const closed=cvd.value(first.id),current=cvd.value(forming.id);expect(closed).toBeDefined();expect(current).toBeDefined();cvd.reconcile(pending);expect(cvd.value(first.id)).toEqual(closed);expect(cvd.value(forming.id)).toBeUndefined();expect(cvd.anchor).toBe(initial.anchorFrom);
 cvd.reconcile(response());const latest=cvd.value(forming.id);expect(latest).toBeDefined();cvd.reconcile({...pending,candles:[{...pending.candles[1]!,lastExecution:forming.lastExecution,closed:false}]});expect(cvd.value(forming.id)).toEqual(latest);
 cvd.reconcile({...pending,candles:[]});expect(cvd.value(first.id)).toEqual(closed);expect(cvd.value(forming.id)).toEqual(latest);
});
