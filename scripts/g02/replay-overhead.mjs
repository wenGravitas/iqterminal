/** Local captured deterministic replay only; never contacts a venue or staging. */
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import {performance} from 'node:perf_hooks';
const backend=resolve(process.argv[2]??'../iqterminal-server'),base='f95cafa16577733c2bebdb79c93699e9896f563d';
const input=await readFile(new URL('../../docs/production-charting-review-r1/results/g01-evidence/g01-independent-oracle.json',import.meta.url));
const capture=JSON.parse(input),trades=[...new Map(capture.samples.flatMap(s=>s.rawExecutions).map(t=>[t.id,{id:t.executionId,sequence:String(t.id),timeMs:t.timeMs,price:t.priceDecimal,quantity:t.quantityDecimal,quoteNotional:t.quoteDecimal,side:t.side}])).values()].sort((a,b)=>Number(a.sequence)-Number(b.sequence));
if(trades.length!==47)throw Error('Captured replay changed; review bounds');
const {CandleAggregator}=await import(pathToFileURL(join(backend,'src/shared/aggregation/engine.ts'))),{historyTrace,traceAsync,traceSync}=await import(pathToFileURL(join(backend,'src/history-trace.ts')));
const options={source:'binance:perpetual:BTCUSDT',spec:{version:1,kind:'trend-reversal',continuation:'12',reversal:'8',distanceUnit:'ticks'},tickSize:'0.1',rowPrice:'1'};
const digest=value=>createHash('sha256').update(value).digest('hex');
const temp=await mkdtemp(join(backend,'.g02-replay-'));const samples={base:[],off:[],on:[]};let expected;
try{
 const paths=execFileSync('git',['ls-tree','-r','--name-only',base,'src/shared/aggregation'],{cwd:backend,encoding:'utf8'}).trim().split('\n');
 for(const path of paths){const target=join(temp,path);await mkdir(resolve(target,'..'),{recursive:true});await writeFile(target,execFileSync('git',['show',`${base}:${path}`],{cwd:backend}));}
 const {CandleAggregator:Original}=await import(pathToFileURL(join(temp,'src/shared/aggregation/engine.ts')));
 const work=Engine=>{let result;for(let i=0;i<20;i++){const reducer=new Engine(options);for(const t of trades)reducer.push(t);result=reducer.checkpoint();}return result;};
 for(let warmup=0;warmup<3;warmup++){work(Original);work(CandleAggregator);}
 let sampled;
 for(let iteration=0;iteration<24;iteration++)for(const mode of iteration%2?['on','off','base']:['base','off','on']){
  historyTrace.configure(mode==='on'?'captured-replay':null);const start=performance.now();
  const result=mode==='on'?await traceAsync('request',async()=>traceSync('reducer',()=>work(CandleAggregator)),historyTrace.context(`replay-${iteration}`)):work(mode==='base'?Original:CandleAggregator);
  samples[mode].push(performance.now()-start);const hash=digest(JSON.stringify(result));expected??=hash;if(expected!==hash)throw Error('Financial replay result changed');if(mode==='on')sampled=historyTrace.snapshot();
 }
 const stats=values=>({n:values.length,minMs:Math.min(...values),medianMs:[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)],meanMs:values.reduce((a,b)=>a+b)/values.length,maxMs:Math.max(...values)});
 const metrics=Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,stats(v)]));
 const candidateRevision=execFileSync('git',['rev-parse','HEAD'],{cwd:backend,encoding:'utf8'}).trim();const candidateSource=createHash('sha256');for(const file of ['src/shared/aggregation/engine.ts','src/shared/aggregation/trace-kernel.ts','src/history-trace.ts','src/shared/history/trace-contract.ts'])candidateSource.update(file).update('\0').update(await readFile(join(backend,file)));
 console.log(JSON.stringify({version:1,candidateBackendRevision:candidateRevision,candidateReplaySourceSha256:candidateSource.digest('hex'),kind:'captured-deterministic-replay-not-connectivity-or-platform-acceptance',baselineBackend:base,platform:process.platform,architecture:process.arch,node:process.version,captureSha256:digest(input),sourceEpoch:capture.frameEpoch,sourceCut:capture.sourceCursor,granularity:'aggregate-trade',capturedTrades:trades.length,replaysPerSample:20,alternatingSamplesPerMode:24,options,resultSha256:expected,samples,metrics,absoluteMedianOverheadPerTradeUs:{disabledVersusBase:(metrics.off.medianMs-metrics.base.medianMs)*1000/(47*20),enabledVersusDisabled:(metrics.on.medianMs-metrics.off.medianMs)*1000/(47*20)},traceBounds:{records:sampled.records.length,capacity:sampled.capacity,dropped:sampled.dropped,normalizations:sampled.records.find(r=>r.stage==='decimal-normalization')?.rows},limitations:['Small local x64 replay; no percentile or Pi claim','Same captured executions reset for each replay; not arbitrary source backfill','Subtraction of separate samples is an overhead estimate, not a phase duration']},null,2));
}finally{historyTrace.configure(null);await rm(temp,{recursive:true,force:true});}
