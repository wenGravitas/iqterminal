import test from 'node:test';
import assert from 'node:assert/strict';
import {report,summarize} from './overnight.mjs';

function run(){
 const first={'chart-perf-2.liq':900,'chart-perf-3.oi':710,'chart-perf-4.net':912,'chart-perf-7.cvd':511};
 return [{release:'pinned'},{panReadyMs:350},...['open','settle','backfill','reload','live'].map(phase=>({
  phase,panels:Array(8).fill({visible:true,ready:true}),stats:{first:{...first},heapMB:45},errors:[]
 }))];
}
test('records both refusal and later recovery without counting another window or reload',()=>{
 const rows=run();
 rows[2].errors.push(['open','/market-data/v1/raw-open-interest',503]);
 rows.push({failure:{phase:'open',path:'/market-data/v1/raw-open-interest'}},
  {refusal:{route:'raw-open-interest',kind:'query'}},
  {read:{path:'/market-data/v1/raw-open-interest',key:1,phase:'open',status:503,end:10}},
  {read:{key:2,phase:'settle',status:200,start:11,end:13}},
  {read:{key:1,phase:'reload',status:200,start:20,end:40}});
 const before=summarize(rows,'pinned');
 assert.deepEqual(before.issues,[]);
 assert.equal(before.refusals[0].kind,'query');
 assert.equal(before.retries[0].successAfterMs,null);
 rows.push({read:{key:1,phase:'settle',status:200,start:1010,end:1060}});
 const after=summarize(rows,'pinned');
 assert.equal(after.retries[0].successAfterMs,1050);
 assert.match(report([{at:'now',result:after}],'pinned','Finished'),/1 market HTTP 503/);
});
test('does not silently pass gaps, timeouts, missing studies or release drift',()=>{
 const rows=run();
 assert.throws(()=>summarize(rows,'other'),/release/);
 rows[2].panels.pop();rows[3].timedOut=true;
 delete rows.at(-1).stats.first['chart-perf-3.oi'];
 rows[1]={};
 const result=summarize(rows,'pinned');
 assert.deepEqual(result.issues,['open readiness','missing pan','settle timeout','live missing raw-open-interest']);
 assert.match(report([{at:'now',error:'timeout'}],'pinned','Stopped'),/Completed 0 of 1/);
});

test('recognizes collector refusal evidence even when the worker probe misses native bootstrap',()=>{
 const rows=run(),path='/market-data/v1/native-candles';
 rows[2].errors.push(['open',path,503],['open',path,503]);
 rows.push({failure:{phase:'open',path},capacity:true},{failure:{phase:'open',path},unreadable:true});
 const result=summarize(rows,'pinned');
 assert.deepEqual(result.refusals.map(r=>r.kind),['query','unknown']);
});
