import {expect,it} from 'vitest';
import {executionComponents,ExecutionComponentSelection,type ExecutionComponentPoint} from '../src/aggregation/execution-components';
import type {AggregationRangeCatalogue} from '../src/aggregation/range-wire';
const source='binance:perpetual:BTCUSDT',a='a'.repeat(64),b='b'.repeat(64);
const origin=(first:number,ordinal:number)=>({firstExecution:source+':agg:'+first,ordinal});
const p=(key:number,first:number,ordinal:number):ExecutionComponentPoint=>({id:'c'+key,key,origin:origin(first,ordinal),lastExecution:source+':agg:'+key});
function catalogue(joined=false):AggregationRangeCatalogue{return {incarnation:'c'.repeat(64),revision:1,activeOrigin:b,historyBefore:'pending',origins:[{id:a,firstExecution:source+':agg:1',retainedFirstExecution:source+':agg:1',throughExecution:source+':agg:100'},{id:b,firstExecution:source+':agg:100',retainedFirstExecution:source+':agg:100',throughExecution:source+':agg:103'}],gaps:joined?[]:[{left:a,right:b,state:'pending'}],joins:joined?[{left:a,right:b,ordinalOffset:2}]:[],suspendedFormingIds:[]};}
const points=()=>[p(1,1,0),p(3,1,1),p(100,100,0),p(103,100,1)];
it('keeps unjoined origins separate even when timestamps would be identical',()=>{const runs=executionComponents(points(),catalogue());expect(runs.map(r=>r.keys)).toEqual([[1,3],[100,103]]);expect(runs[0]!.after).toBe('pending');expect(runs[1]!.before).toBe('pending');expect(runs[1]!.active).toBe(true);expect(runs[1]!.after).toBe('none');});
it('joins only actually consecutive cached local counts using the verified source offset',()=>{expect(executionComponents(points(),catalogue(true)).map(r=>r.keys)).toEqual([[1,3,100,103]]);const missing=executionComponents(points().filter(p=>p.key!==3),catalogue(true));expect(missing.map(r=>r.keys)).toEqual([[1],[100,103]]);expect(missing[0]!.after).toBe('not-loaded');expect(missing[1]!.before).toBe('not-loaded');});
it('detects missing candles inside one origin without changing execution identity or canonical metadata',()=>{const input=[p(100,100,0),p(103,100,2)],before=structuredClone(input);expect(executionComponents(input,catalogue()).map(r=>r.keys)).toEqual([[100],[103]]);expect(input).toEqual(before);expect(input.every(p=>p.canonicalOrdinal===undefined)).toBe(true);});
it('preserves known canonical-prefix history and waits for missing cached candles before joining it',()=>{
 const input=[{id:'c1',key:1,canonicalOrdinal:0},{id:'c3',key:3,canonicalOrdinal:1},{...p(100,100,0),canonicalOrdinal:2},p(103,100,1)];expect(executionComponents(input,catalogue()).map(r=>r.keys)).toEqual([[1,3,100,103]]);expect(executionComponents(input.filter(p=>p.key!==3),catalogue()).map(r=>r.keys)).toEqual([[1],[100,103]]);
});
it('anchors joined local runs to a retained canonical candle at an origin opening',()=>{const input=[{id:'c1',key:1,canonicalOrdinal:0},p(3,1,1),p(100,100,0),p(103,100,1)];expect(executionComponents(input,catalogue(true)).map(r=>r.keys)).toEqual([[1,3,100,103]]);});
it('rejects contradictory canonical alignments and unsafe or duplicate keys',()=>{
 expect(()=>executionComponents([{...p(100,100,0),canonicalOrdinal:2},{...p(103,100,1),canonicalOrdinal:4}],catalogue())).toThrow('Conflicting');expect(()=>executionComponents([p(100,100,0),{...p(100,100,1),id:'other'}],catalogue())).toThrow('Invalid');expect(()=>executionComponents([p(99,100,0)],catalogue())).toThrow('origin');
});
it('keeps a historical component pinned as a fresh live run arrives and follows latest on request',()=>{
 const selected=new ExecutionComponentSelection(),old=executionComponents(points().slice(0,2),catalogue());selected.pin(3);expect(selected.choose(old,false)!.last).toBe(3);const next=executionComponents(points(),catalogue());expect(selected.choose(next,false)!.last).toBe(3);expect(selected.choose(next,true)!.last).toBe(103);expect(selected.choose(old,true)!.last).toBe(3);
});
it('retains cached history after its source origin is evicted without claiming a new join',()=>{const c=catalogue();c.origins.shift();c.gaps=[];c.historyBefore='unavailable';const runs=executionComponents(points(),c),selection=new ExecutionComponentSelection();selection.pin(3);expect(selection.choose(runs,false)!.keys).toEqual([1,3]);expect(runs[1]!.before).toBe('unavailable');});

it('rejects a join offset that would place its earlier source origin before canonical ordinal zero',()=>{const c=catalogue(true);c.joins[0]!.ordinalOffset=5;expect(()=>executionComponents([{...p(100,100,0),canonicalOrdinal:2}],c)).toThrow('alignment');});

it('does not use an older developing candle to close a cached run after a source join',()=>{const input=points();input[1]={...input[1]!,closed:false};expect(executionComponents(input,catalogue(true)).map(r=>r.keys)).toEqual([[1,3],[100,103]]);input[1]={...input[1]!,closed:true};expect(executionComponents(input,catalogue(true))).toHaveLength(1);});
