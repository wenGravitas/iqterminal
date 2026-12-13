/** Offline verification of the December pair. No access to live storage or chart endpoints. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {preflight} from './preflight.mjs';
const root=new URL('../../docs/production-charting-review-r1/results/g02-evidence/staging-20261213/',import.meta.url);
const read=name=>readFileSync(new URL(name,root));
const index=JSON.parse(read('index.json'));
for(const [name,digest] of Object.entries(index.artifacts)){
 assert.equal(createHash('sha256').update(read(name)).digest('hex'),digest,name);
 if(name.endsWith('.json.gz'))JSON.parse(gunzipSync(read(name)));
}
const load=name=>JSON.parse(gunzipSync(read(name+'.json.gz')));
const sum=(rows,key)=>rows.reduce((n,row)=>n+(row[key]??0),0);
const cases={};
let product;
for(const kind of ['cold','warm']){
 const {manifest:m,snapshot}=load(kind+'-preflight');
 const gate=preflight(m,snapshot);
 assert.ok(gate.eligible&&preflight(m,load(kind+'-planning')).eligible);
 assert.equal(gate.classification,kind==='cold'?'absent-derivative':'empty-client-prepared-server');
 product??=m.target.productId;
 assert.equal(m.target.productId,product);
 const r=load(kind+'-receipt'),e=r.evidence,w=e.workerTrace.records,metrics=e.workerMetrics;
 assert.deepEqual(r.manifest,m);
 assert.ok(r.presented&&!r.overBudget&&!r.compositorTrace.traceTruncated&&r.measurement.elapsedMs<=60000);
 assert.ok(load(kind+'-compositor-trace').traceEvents.length);
 const requests=r.totalMarketDataRequests+m.planningMetadataRequests;
 assert.ok(requests<=64);
 const post=load(kind+'-postflight').snapshot;
 assert.equal(post.inventory.sourceEpoch,m.pins.sourceEpoch);
 assert.deepEqual(post.inventory.products.map(p=>p.productId),[product]);
 const transport=w.filter(x=>x.stage==='transport'),aggregation=transport.filter(x=>x.productId);
 assert.equal(sum(transport,'decodedBytes'),sum(w.filter(x=>x.stage==='json-decode'),'decodedBytes'));
 assert.equal(sum(aggregation,'decodedBytes'),metrics.bytes);
 assert.equal(sum(w,'rows'),metrics.candleUpdates);
 assert.equal(aggregation.length+metrics.cancelled,metrics.requests);
 const matched=transport.filter(x=>r.responses.some(y=>y.requestId===x.requestId&&y.encodedBytes===x.encodedBytes));
 assert.equal(matched.length,aggregation.length);
 for(const x of aggregation)assert.ok(matched.includes(x));
 const capabilities=r.responses.filter(x=>x.path.endsWith('/capabilities'));
 assert.deepEqual(transport.filter(x=>!x.productId).map(x=>x.encodedBytes),capabilities.map(x=>x.encodedBytes));
 assert.equal(e.workerTrace.dropped+e.workerTrace.evicted,0);
 assert.equal(post.trace.histograms.filter(h=>['financial-validation','manifest','file-write','fsync'].includes(h.stage)).reduce((n,h)=>n+h.failed,0),0);
 const marks=e.diagnostics.readiness[0].marks;
 assert.ok(marks['first-current'].current&&!marks['first-current'].stale&&marks['first-history'].ids.length);
 for(const mark of Object.values(marks))assert.ok(index.artifacts[kind+'-presented-'+mark.evidenceSha256+'.png']===mark.evidenceSha256);
 if(kind==='warm')assert.ok(w.some(x=>x.sourceCut===gate.preparedOrigin.sourceCut));
 const stages=[e.diagnostics.trace,e.workerTrace,post.trace,load(kind+'-gateway-trace').snapshot];
 const seen=new Set(stages.flatMap(t=>t.histograms.map(h=>h.stage)));
 cases[kind]={requests,measurementMs:r.measurement.elapsedMs,firstHistoryMs:marks['first-history'].elapsedMs,firstCurrentMs:marks['first-current'].elapsedMs,coverage:marks['first-current'].coverage,viewportComplete:!!marks['viewport-complete'],decodedAggregationBytes:metrics.bytes,candleUpdates:metrics.candleUpdates,transportRecords:transport.length,encodedLengthMatches:matched.length,cancelled:metrics.cancelled,observedStages:[...seen],unavailable:e.workerTrace.unavailable.filter(stage=>!seen.has(stage))};
}
console.log(JSON.stringify({product,cases},null,2));
