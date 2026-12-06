import {expect,it} from 'vitest';
import {ExecutionRanges,executionInRange,executionRangeBoundaries} from '../src/feed/execution-ranges';
import {certifiedFixtureResponse} from './fixtures/certified-aggregation';
import type {RangeAggregationResponse} from '../src/aggregation/range-wire';
const first='a'.repeat(64),second='b'.repeat(64),incarnation='c'.repeat(64),source='binance:perpetual:BTCUSDT';
function fixture(revision=0):RangeAggregationResponse {const frame=certifiedFixtureResponse();return {version:6,frame,scope:{kind:'origin',incarnation,originId:first,revision},catalogue:{incarnation,revision,activeOrigin:first,historyBefore:'pending',origins:[{id:first,firstExecution:frame.origin.firstExecution!,retainedFirstExecution:frame.origin.firstExecution!,throughExecution:source+':agg:'+frame.progress.cursor}],gaps:[],joins:[],suspendedFormingIds:[]}};}
function fresh(revision=1){const value=fixture(revision);value.catalogue!.origins.push({id:second,firstExecution:source+':agg:100',retainedFirstExecution:source+':agg:100',throughExecution:source+':agg:110'});value.catalogue!.activeOrigin=second;value.catalogue!.gaps=[{left:first,right:second,state:'pending'}];value.scope={kind:'origin',incarnation,originId:second,revision};if('candles' in value.frame)value.frame.progress.cursor=110;return value;}
it('rejects stale catalogue responses and confines execution membership to an origin',()=>{
 const ranges=new ExecutionRanges();expect(ranges.accept(fixture(),true)).not.toBeNull();const newest=fresh();expect(ranges.accept(newest,true)?.changed).toBe(true);expect(ranges.accept(fixture(),true)).toBeNull();expect(ranges.catalogue).toEqual(newest.catalogue);
 const context=ranges.context({kind:'origin',incarnation,originId:first,revision:1});expect(executionInRange(context,source+':agg:99')).toBe(true);expect(executionInRange(context,source+':agg:100')).toBe(false);expect(executionInRange(ranges.context(newest.scope),source+':agg:110')).toBe(true);
});
it('cannot reopen a proved join or change metadata at the same revision',()=>{
 const ranges=new ExecutionRanges(),joined=fresh(2);joined.catalogue!.gaps=[];joined.catalogue!.joins=[{left:first,right:second,ordinalOffset:2}];ranges.accept(joined,true);const prior=ranges.catalogue;
 expect(()=>ranges.accept(fresh(2),true)).toThrow('Conflicting');expect(()=>ranges.accept(fresh(3),true)).toThrow('reopened');expect(ranges.catalogue).toEqual(prior);
});
it('historical origins cannot acknowledge the live cursor or move active metadata backwards',()=>{
 const ranges=new ExecutionRanges(),value=fresh();ranges.accept(value,true);const history=structuredClone(value);history.scope={kind:'origin',incarnation,originId:first,revision:1};if('candles' in history.frame)history.frame.progress.cursor=4;expect(ranges.accept(history,true)).toBeNull();expect(ranges.accept(history,false)).not.toBeNull();
 const rollback=fixture(2);expect(ranges.accept(rollback,true)).toBeNull();expect(ranges.catalogue!.activeOrigin).toBe(second);
});
it('recovery adopts a new incarnation once and rejects retired incarnations',()=>{
 const ranges=new ExecutionRanges();ranges.accept(fixture(),true);const next=fixture();next.catalogue!.incarnation='d'.repeat(64);next.scope={kind:'origin',incarnation:'d'.repeat(64),originId:first,revision:0};expect(ranges.accept(next,true)).not.toBeNull();expect(ranges.accept(fixture(),false)).toBeNull();
 const copy=ranges.catalogue!;copy.activeOrigin='changed';expect(ranges.catalogue!.activeOrigin).toBe(first);
});

it('retained range starts remain explicit when older cached candles outlive catalogue eviction',()=>{
 const value=fresh(),catalogue=value.catalogue!;catalogue.origins.shift();catalogue.gaps=[];expect([...executionRangeBoundaries(catalogue,[1,3,100,103])]).toEqual([1,100]);
 const ranges=new ExecutionRanges();ranges.accept(fixture(),true);const recovery=fixture();recovery.catalogue!.incarnation='d'.repeat(64);recovery.scope={kind:'origin',incarnation:'d'.repeat(64),originId:first,revision:0};expect(ranges.accept(recovery,false)).toBeNull();expect(ranges.catalogue!.incarnation).toBe(incarnation);
});
