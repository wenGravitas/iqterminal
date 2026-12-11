const fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process'),vm=require('node:vm'),crypto=require('node:crypto');
const base='http://127.0.0.1:4185/market-data/v2/history/aggregation',receipt={startedAt:new Date().toISOString(),kind:'bounded genuine source compatibility; not a benchmark',calls:[],cases:[],status:'running'};const budget=Date.now()+100000;
async function get(params,path=base){assert.ok(Date.now()<budget,'matrix deadline');const h=await(await fetch('http://127.0.0.1:18788/health')).json();assert.ok(h.aggregation.records<=250000,'materializer raw record ceiling');const url=path+'?'+new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k,v])=>[k,String(v)])));const r=await fetch(url,{signal:AbortSignal.timeout(12000)}),body=await r.json();receipt.calls.push({url,status:r.status,state:body.frame?.state??body.state,error:body.error,sha256:crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex')});return {status:r.status,body};}
(async()=>{try{
 const capPath=base+'/capabilities';const old=await get({market:'perpetual'},capPath),modern=await get({market:'perpetual',capabilityVersion:2},capPath);assert.equal(old.body.version,1);assert.equal('details' in old.body,false);assert.equal(modern.body.version,2);assert.ok(modern.body.details.includes('session-vwap'));
 const source=cp.execFileSync('git',['show','592733b:src/feed/aggregation-capability.ts'],{cwd:'/home/daz/workarea/iqterminal',encoding:'utf8'}),esbuild=require('/home/daz/workarea/iqterminal-server/node_modules/esbuild'),legacyModule={exports:{}};vm.runInNewContext(esbuild.transformSync(source,{loader:'ts',format:'cjs'}).code,{exports:legacyModule.exports,module:legacyModule,require:name=>name==='decimal.js'?require('/home/daz/workarea/iqterminal/node_modules/decimal.js'):{}});assert.equal(legacyModule.exports.decodeAggregationCapability(old.body,old.body.source).version,1);receipt.oldClientNewServer='actual pre-G01 decoder accepts default v1 response from candidate';
 for(const market of ['perpetual','spot']){const c=await get({market,capabilityVersion:2},capPath);assert.equal(c.status,200);assert.equal(c.body.version,2);receipt.cases.push({market,capabilityVersion:2,details:c.body.details});}
 const saved=JSON.parse(fs.readFileSync('/tmp/g01-staging-browser.json')),trev=JSON.parse(new URL(saved.vwapFrame.url).searchParams.get('spec')),start=Number(new URL(saved.vwapFrame.url).searchParams.get('from'));
 const bounds='10,100,1000,10000,100000,1000000';const stable=new Map();
 const sourceCut=(await(await fetch('http://127.0.0.1:18784/v1/health')).json()).watermark;receipt.synchronizedSourceCut=sourceCut;
 const warm={market:'perpetual',spec:JSON.stringify(trev),rowPrice:'0.1',from:start,to:Date.now()+1000,wireVersion:5,detail:'trade-size',tradeSizeBoundaries:bounds};
 let caught=false;for(let i=0;i<60;i++){const value=await get(warm);assert.equal(value.status,200,JSON.stringify(value.body));if(value.body.progress?.cursor>=sourceCut.id){caught=true;break;}await new Promise(r=>setTimeout(r,400));}assert.ok(caught,'classification must reach the pinned source cut before comparing views');
 const matrixTo=Date.now();receipt.fixedWindowTo=matrixTo;
 for(const version of [5,6]){
  const perDetail=[];
  for(const detail of ['candles','footprint','trade-size','session-vwap']){
   const params={market:'perpetual',spec:JSON.stringify(trev),rowPrice:'0.1',from:start,to:matrixTo,wireVersion:version,detail,...(detail==='trade-size'?{tradeSizeBoundaries:bounds}:{})};let result;
   for(let tries=0;tries<15;tries++){result=await get(params);const f=result.body.frame??result.body;if(result.status===200&&f.candles?.some(c=>c.closed))break;assert.equal(result.status,200,JSON.stringify(result.body));await new Promise(r=>setTimeout(r,400));}
   assert.equal(result.status,200);const frame=result.body.frame??result.body;assert.ok(frame.candles?.some(c=>c.closed),`v${version}/${detail} no established data`);const closed=frame.candles.filter(c=>c.closed);perDetail.push(closed);
   for(const c of closed){const known=stable.get(c.firstExecution);if(known)assert.equal(c.id,known,'overlapping detail candle identity');else stable.set(c.firstExecution,c.id);}
   if(detail==='session-vwap'){assert.ok(frame.sessionVwap);assert.equal(frame.sessionVwap.session.partial,true);assert.notEqual(frame.prefix.vwap,'available');}
   receipt.cases.push({version,detail,status:result.status,state:frame.state,source:frame.source,identity:frame.identity,candles:frame.candles.length,closedIds:closed.slice(-3).map(c=>c.id),prefix:frame.prefix});
  }
  const common=perDetail[0].filter(c=>perDetail.every(rows=>rows.some(r=>r.firstExecution===c.firstExecution)));assert.ok(common.length>0,`v${version} cross-detail overlap required`);receipt.cases.push({version,crossDetailOverlappingIds:common.length});
 }
 const from=Math.floor((Date.now()-20000)/1000)*1000,to=from+15000,spec={version:1,kind:'time',period:1,unit:'second'},ids=[];
 for(const detail of ['candles','footprint','trade-size','session-vwap']){
  let result;const params={market:'perpetual',spec:JSON.stringify(spec),rowPrice:'0.1',from,to,detail,...(detail==='trade-size'?{tradeSizeBoundaries:bounds}:{})};
  for(let tries=0;tries<15;tries++){result=await get(params);if(result.status===200&&result.body.state==='ready'&&result.body.candles?.length)break;assert.equal(result.status,200,JSON.stringify(result.body));await new Promise(r=>setTimeout(r,400));}
  assert.equal(result.body.version,4);assert.equal(result.body.state,'ready');assert.ok(result.body.candles.length);ids.push(result.body.candles.map(c=>c.id));receipt.cases.push({version:4,detail,state:result.body.state,candles:result.body.candles.length,identity:result.body.identity});
 }
 ids.forEach(v=>assert.deepEqual(v,ids[0],'canonical time IDs across details'));
 for(const version of [4,5,6]){const r=await get({market:'perpetual',spec:JSON.stringify(trev),rowPrice:'0.1',from:start,to:Date.now(),detail:'unknown',...(version===4?{}:{wireVersion:version})});assert.equal(r.status,400);}
 const original=saved.vwapFrame.body.frame;const canonical=await get({market:'perpetual',spec:JSON.stringify(trev),rowPrice:'0.1',from:start,to:Date.now(),detail:'session-vwap',wireVersion:6,originId:'canonical',beforeFirstExecution:original.candles[0].firstExecution,historyDomain:original.identity});assert.equal(canonical.status,400);assert.match(canonical.body.error,/VWAP history/);
 const missing=await get({market:'perpetual',spec:JSON.stringify(trev),rowPrice:'0.1',from:start,to:Date.now(),detail:'candles',wireVersion:6,originId:'0'.repeat(64),beforeFirstExecution:original.candles[0].firstExecution,historyDomain:original.identity});assert.ok([400,503].includes(missing.status));assert.match(missing.body.error,/origin|retained/);
 receipt.refusals={unknownDetails:'v4/v5/v6 HTTP400',canonicalVwapHistory:canonical.body.error,unknownHistoricalOrigin:missing.body.error};receipt.status='passed';
}catch(e){receipt.status='failed';receipt.failure=e.stack;process.exitCode=1;}
finally{receipt.finishedAt=new Date().toISOString();fs.writeFileSync('/tmp/g01-staging-matrix.json',JSON.stringify(receipt,null,2));console.log(JSON.stringify({status:receipt.status,cases:receipt.cases,refusals:receipt.refusals,failure:receipt.failure}));}})();
