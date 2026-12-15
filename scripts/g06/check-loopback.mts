// Explicit synthetic benchmark. Invoke with the server checkout's Node + tsx
// and a loopback Vite server running the corresponding frontend checkout.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {rangeFixtureFrame} from '../../tests/fixtures/execution-ranges.ts';
import {EXECUTION_FIXTURE_NOW as now,EXECUTION_FIXTURE_SPEC as spec} from '../../tests/fixtures/execution-aggregation.ts';
import type {RangeAggregationResponse} from '../../src/aggregation/range-wire.ts';
const vite=process.argv[2];assert.match(vite,/^http:\/\/127\.0\.0\.1:\d+$/);
const {liveStream}=await import(resolve('src/products/live-stream.ts'));
const incarnation='c'.repeat(64),originId='b'.repeat(64),source='binance:perpetual:BTCUSDT';
const url=new URL('http://localhost/aggregation?from='+(now-900000)+'&to='+(now+5000));
function fixture(count:number):RangeAggregationResponse{
 const frame=rangeFixtureFrame(url,0,count);
 if(count===4)frame.mode='patch';
 return {version:6,scope:{kind:'origin',originId,incarnation,revision:count},
  catalogue:{incarnation,revision:count,activeOrigin:originId,historyBefore:'pending',gaps:[],joins:[],suspendedFormingIds:[],
   origins:[{id:originId,firstExecution:source+':agg:1',retainedFirstExecution:source+':agg:1',throughExecution:source+':agg:'+count}]},frame};
}
const server=createServer();
const stream=liveStream(server,'perpetual','/dev/null',async(query:URL)=>{
 if(!query.searchParams.has('afterCursor')){queueMicrotask(()=>stream.publish());return fixture(3);}
 assert.equal(query.searchParams.get('afterCursor'),'3');return fixture(4);
},10000,()=>now);
server.listen(0,'127.0.0.1');await once(server,'listening');
const address=server.address();assert.ok(address&&typeof address!=='string');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
try{
 const page=await browser.newPage();
 await page.goto(vite+'/src/feed/product-stream.ts');
 const samples=await page.evaluate(async({port,grants,spec,source,now})=>{
  const {ProductStreams}=await import('/src/feed/product-stream.ts');
  const {decodeRangeAggregation}=await import('/src/aggregation/range-wire-validation.ts');
  const {streamCoverage,coversAdvance}=await import('/src/aggregation/stream-coverage.ts');
  const lane=new ProductStreams(()=>new WebSocket('ws://127.0.0.1:'+port+'/v2/history/aggregation/stream?market=perpetual'));
  const samples:number[]=[];
  for(const grant of grants)await new Promise<void>((done,fail)=>{
   const start=performance.now();
   let after:any;
   const stop=lane.subscribe('perpetual',grant,(value:unknown,to:number,delta:boolean,cursor:number,coverage:unknown)=>{
    const data=decodeRangeAggregation(value,{source,spec,detail:'candles',tickSize:'0.1',rowPrice:'0.1',from:now-900000,to,after});
    if(JSON.stringify(coverage)!==JSON.stringify(streamCoverage(data))||!coversAdvance(data,after?.cursor??0))throw Error('Coverage mismatch');
    if(!delta){
     if(cursor!==3||after)throw Error('Bad initial pin');
     samples.push(performance.now()-start);
     after={epoch:data.frame.epoch,anchorFrom:data.frame.anchorFrom,cursor,scope:data.scope,prefixRevision:data.frame.prefixRevision};
    }else{
     if(cursor!==4||!after||data.frame.origin.totals.trades!==4)throw Error('Bad delta');
     queueMicrotask(()=>{stop();done();});
    }
   },()=>fail(Error('Transport or financial validation failed')));
  });
  return samples;
 },{port:address.port,grants:Array.from({length:30},()=>stream.grant(url,fixture(3))),spec,source,now});
 assert.equal(samples.length,30);
 console.log(JSON.stringify({samples,nearestRankP95Ms:[...samples].sort((a,b)=>a-b)[28]}));
}finally{await browser.close();stream.close();server.close();}
