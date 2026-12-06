import {expect,it} from 'vitest';
import {executionAggregationFixture,type RangeAggregationFixture} from '../src/feed/execution-aggregation-fixture';
import {rangeFixtureFrame} from './fixtures/execution-ranges';
import {EXECUTION_FIXTURE_NOW as now} from './fixtures/execution-aggregation';
import {decodeRangeAggregation} from '../src/aggregation/range-wire-validation';
const incarnation='c'.repeat(64),first='a'.repeat(64),second='b'.repeat(64);
function fixture(){
 const url=new URL(`http://fixture/?from=${now-900000}&to=${now+5000}&wireVersion=6&detail=footprint`),old=rangeFixtureFrame(url,0,4,'footprint'),frame=rangeFixtureFrame(url,100,4,'footprint');
 const catalogue={incarnation,revision:1,activeOrigin:second,historyBefore:'pending' as const,origins:[old,frame].map((f,i)=>({id:i?second:first,firstExecution:f.origin.firstExecution!,retainedFirstExecution:f.origin.firstExecution!,throughExecution:f.source+':agg:'+f.progress.cursor})),gaps:[{left:first,right:second,state:'pending' as const}],joins:[],suspendedFormingIds:[]};
 const response:RangeAggregationFixture={version:6,catalogue,scope:{kind:'origin',incarnation,originId:second,revision:1},frame,historyFrames:[{version:6,catalogue,scope:{kind:'origin',incarnation,originId:first,revision:1},frame:old}]};
 return {url,response,frame,old};
}
it('routes explicit scoped history without substituting active financial observations',async()=>{
 const {url,response,old}=fixture();url.searchParams.set('originId',first);url.searchParams.set('beforeFirstExecution',response.frame.source+':agg:101');url.searchParams.set('historyDomain',old.identity);
 const raw=await (await executionAggregationFixture(response,url)).json(),decoded=decodeRangeAggregation(raw,{source:old.source,spec:old.aggregation,detail:'footprint',rowPrice:old.geometry.rowPrice,tickSize:old.geometry.tickSize,from:now-900000,to:now+5000,originId:first,beforeFirstExecution:response.frame.source+':agg:101',historyDomain:old.identity});
 expect(decoded.scope).toMatchObject({originId:first});expect('candles' in decoded.frame&&decoded.frame.candles.every(b=>b.closed&&Number(b.firstSequence)<101)).toBe(true);expect(raw.historyFrames).toBeUndefined();expect(response.historyFrames![0].frame).toEqual(old);
 url.searchParams.set('originId','d'.repeat(64));expect((await executionAggregationFixture(response,url)).status).toBe(404);
});
it('acknowledges only the matching origin and incarnation',async()=>{
 const {url,response,frame}=fixture();for(const [k,v] of Object.entries({afterScope:'origin',afterOrigin:second,afterIncarnation:incarnation,afterEpoch:frame.epoch,afterAnchor:String(frame.anchorFrom),afterCursor:String(frame.progress.cursor),afterPrefixRevision:frame.prefixRevision}))url.searchParams.set(k,v);
 const patch=await (await executionAggregationFixture(response,url)).json();expect(patch.frame.mode).toBe('patch');expect(patch.frame.candles).toEqual([]);
 url.searchParams.set('afterOrigin',first);const snapshot=await (await executionAggregationFixture(response,url)).json();expect(snapshot.frame.mode).toBe('snapshot');expect(snapshot.frame.candles.length).toBe(2);
 url.searchParams.set('afterOrigin',second);url.searchParams.set('afterIncarnation','d'.repeat(64));expect((await (await executionAggregationFixture(response,url)).json()).frame.mode).toBe('snapshot');
});
