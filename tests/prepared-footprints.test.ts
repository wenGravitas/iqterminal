import {test,expect,vi} from 'vitest';
import {PreparedFootprints} from '../src/feed/prepared-footprints';
class Cache {values=new Map<string,any>();async getMany(keys:string[]){return new Map(keys.filter(k=>this.values.has(k)).map(k=>[k,this.values.get(k)]));}async putMany(entries:{key:string;value:any}[]){for(const x of entries)this.values.set(x.key,x.value);}}
const feed='binance:perpetual:BTCUSDT:aggregate-trade';
test('closed footprint revisions replace rather than add and a correction can remove an empty bar',async()=>{const cache=new Cache();let revision=1,bar:any={time:900};const request:any=async()=>new Response(JSON.stringify({version:1,feed,state:'ready',tiles:[{from:900000,revision,bar}]}));const client=new PreparedFootprints(request,cache),signal=new AbortController().signal,events:any[]=[];await client.load(900000,1200000,'5m',10,signal,(bars,complete,validated)=>events.push({bars,complete,validated}));expect(events.at(-1)).toEqual({bars:[{time:900,revision:1}],complete:true,validated:true});revision=2;bar=null;events.length=0;await client.load(900000,1200000,'5m',10,signal,(bars,complete,validated)=>events.push({bars,complete,validated}));expect(events[0].validated).toBe(false);expect(events.at(-1)).toEqual({bars:[],complete:true,validated:true});});
test('unavailable materialization produces an explicit error rather than permanent loading',async()=>{const client=new PreparedFootprints((async()=>new Response(JSON.stringify({version:1,feed,state:'unavailable',tiles:[]}))) as any,new Cache());await expect(client.load(900000,1200000,'5m',10,new AbortController().signal,()=>{})).rejects.toThrow('unavailable');});
test('ready visible footprints keep polling a building delta-flip reference without rereading visible cells',async()=>{
 vi.useFakeTimers();
 const calls:number[]=[],events:any[]=[],cache=new Cache();let warmupReads=0,settled=false;
 const tile=(from:number)=>({from,revision:1,bar:{time:from/1000,delta:20,quoteDelta:200,source:'binance-usdm-aggtrade',granularity:'aggregate-trade',coverage:'observed',gapBefore:false},coverage:{from,to:from+300000,complete:true,gaps:[]}});
 const request:typeof fetch=async(input)=>{
  const from=Number(new URL(String(input),'http://localhost').searchParams.get('from'));calls.push(from);
  if(from===600000&&++warmupReads===1)return Response.json({version:1,feed,state:'building',tiles:[]});
  return Response.json({version:1,feed,state:'ready',tiles:[tile(from)]});
 };
 const abort=new AbortController(),client=new PreparedFootprints(request,cache);
 const work=client.load(900000,1200000,'5m',25,abort.signal,(bars,complete,validated,analysis)=>events.push({bars,complete,validated,analysis}),'perpetual',600000).then(()=>{settled=true;});
 try{
  await vi.advanceTimersByTimeAsync(0);
  expect(events.at(-1)).toMatchObject({complete:true,validated:true,bars:[{time:900}]});
  expect(calls).toEqual([900000,600000]);expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);await work;
  expect(calls).toEqual([900000,600000,600000]);expect(events.every(event=>event.complete)).toBe(true);
  expect(events.at(-1).analysis.summaries).toHaveLength(2);
  expect(events.at(-1).analysis.summaries.find((summary:any)=>summary.time===600)).toMatchObject({coverageEvidence:{validated:true}});
  expect(cache.values.size).toBe(1);
 }finally{abort.abort();await work.catch(()=>{});client.dispose();vi.useRealTimers();}
});
test('cancelled instrument generations cannot publish a late historical response',async()=>{let resolve!:(r:Response)=>void;const request:any=()=>new Promise<Response>(r=>resolve=r);const client=new PreparedFootprints(request,new Cache()),abort=new AbortController(),published:any[]=[];const work=client.load(900000,1200000,'5m',10,abort.signal,(...x)=>published.push(x));await new Promise(r=>setTimeout(r,0));abort.abort();await expect(work).rejects.toMatchObject({name:'AbortError'});resolve(new Response(JSON.stringify({version:1,feed,state:'ready',tiles:[]})));await new Promise(r=>setTimeout(r,0));expect(published).toEqual([]);});

for(const end of ['unavailable','cancelled'] as const)test(`delta-flip warmup stops when ${end} and preserves ready visible footprints`,async()=>{
 vi.useFakeTimers();const calls:number[]=[],events:any[]=[],abort=new AbortController();
 const request:typeof fetch=async(input)=>{
  const from=Number(new URL(String(input),'http://localhost').searchParams.get('from'));calls.push(from);
  return Response.json({version:1,feed,state:from===900000?'ready':end==='unavailable'?'unavailable':'building',tiles:from===900000?[{from,revision:1,bar:{time:900}}]:[]});
 };
 const client=new PreparedFootprints(request,new Cache());
 const work=client.load(900000,1200000,'5m',25,abort.signal,(bars,complete)=>events.push({bars,complete}),'perpetual',600000);
 const result=work.then(()=>undefined,error=>error);
 try{
  await vi.advanceTimersByTimeAsync(0);
  expect(events.at(-1)).toMatchObject({complete:true,bars:[{time:900}]});
  if(end==='cancelled'){abort.abort();expect(await result).toMatchObject({name:'AbortError'});}
  else expect(await result).toBeUndefined();
  const count=events.length;await vi.advanceTimersByTimeAsync(2000);
  expect(calls).toEqual([900000,600000]);expect(events).toHaveLength(count);
 }finally{abort.abort();await result;client.dispose();vi.useRealTimers();}
});

test('Spot footprint history selects the Spot feed and keeps its tiles in a separate cache namespace',async()=>{
 const calls:string[]=[],cache=new Cache(),spotFeed='binance:spot:BTCUSDT:aggregate-trade';
 const request:any=async(url:string)=>{calls.push(url);return new Response(JSON.stringify({version:1,feed:spotFeed,state:'ready',tiles:[{from:900000,revision:1,bar:{time:900,revision:1,source:'binance-spot-aggtrade'}}]}));};
 const client=new PreparedFootprints(request,cache),signal=new AbortController().signal;
 await client.load(900000,1200000,'5m',10,signal,()=>{},'spot');
 expect(new URL(calls[0]!, 'http://localhost').searchParams.get('market')).toBe('spot');
 expect([...cache.values.keys()].some(key=>key.startsWith('footprint:binance:spot:BTCUSDT:aggregate-trade:'))).toBe(true);
});

test('5m lookback warmup covers more than four hours in lower-priority summary-only chunks',async()=>{
 const step=300_000,epoch=1_800_000_000_000,visibleFrom=epoch+26*3_600_000,visibleTo=epoch+30*3_600_000;
 const candidateFrom=epoch+25*3_600_000,analysisFrom=candidateFrom-51*step;
 const calls:Array<{from:number;to:number;known:string}> = [],cache=new Cache(),published:any[]=[];
 const request:any=async(url:string)=>{
  if(new URL(url,'http://localhost').pathname.endsWith('/footprints-batch')) return new Response('',{status:404});
  const query=new URL(url,'http://localhost').searchParams,from=Number(query.get('from')),to=Number(query.get('to'));
  calls.push({from,to,known:query.get('known')??''});
  const tiles=[];
  for(let at=from;at<to;at+=step){
   const time=at/1000;
   tiles.push({from:at,revision:1,bar:{time,revision:1,delta:20,quoteDelta:200,source:'binance-usdm-aggtrade',granularity:'aggregate-trade',coverage:'observed',gapBefore:false},
     coverage:{from:at,to:at+step,complete:true,gaps:[]}});
  }
  return new Response(JSON.stringify({version:1,feed,state:'ready',tiles}));
 };
 const client=new PreparedFootprints(request,cache);
 await client.load(visibleFrom,visibleTo,'5m',25,new AbortController().signal,
  (bars,complete,validated,analysis)=>published.push({bars,complete,validated,analysis}),'perpetual',analysisFrom);
 expect(calls.every(call=>call.to-call.from<=3_600_000)).toBe(true);
 const visibleCalls=calls.filter(call=>call.from>=visibleFrom).sort((a,b)=>a.from-b.from);
 expect(visibleCalls).toHaveLength(4);
 expect(visibleCalls[0]!.from).toBe(visibleFrom);expect(visibleCalls.at(-1)!.to).toBe(visibleTo);
 const warmup=calls.filter(call=>call.from<visibleFrom);
 expect(warmup[0]!.from).toBe(analysisFrom);expect(warmup.at(-1)!.to).toBe(visibleFrom);
 for(let i=1;i<warmup.length;i++) expect(warmup[i]!.from).toBe(warmup[i-1]!.to);
 expect(published.at(-1).analysis.summaries).toHaveLength(111);
 expect(Math.min(...published.at(-1).analysis.summaries.map((summary:any)=>summary.time))).toBe(analysisFrom/1000);
 expect(published.at(-1).analysis.summaries.find((summary:any)=>summary.time===analysisFrom/1000)).toMatchObject({revisionSource:'prepared-content-hash',coverageEvidence:{validated:true}});
 expect(cache.values.size).toBe(48); // Full dense tiles are retained only for the four-hour visible request.
});

test('24h of hourly tiles remains partial until every chunk validates, nearest history first', async () => {
 const hour=3600000,from=1800000000000,to=from+24*hour,requests:Array<{from:number;to:number}>=[],events:any[]=[];
 let release!:()=>void; const held=new Promise<void>(resolve=>release=resolve);
 const request:any=async(url:string)=>{
  if(url.endsWith('/footprints-batch'))return new Response(null,{status:405});
  const q=new URL(url,'http://localhost').searchParams,start=Number(q.get('from')),end=Number(q.get('to'));
  requests.push({from:start,to:end}); if(start===from)await held;
  const tiles=[];for(let at=start;at<end;at+=hour)tiles.push({from:at,revision:1,bar:{time:at/1000},coverage:{from:at,to:at+hour,complete:true,gaps:[]}});
  return new Response(JSON.stringify({version:1,feed,state:'ready',tiles}));
 };
 const client=new PreparedFootprints(request,new Cache());
 const work=client.load(from,to,'1h',25,new AbortController().signal,(bars,complete,validated,_analysis,progress)=>events.push({bars,complete,validated,progress}));
 await new Promise(resolve=>setTimeout(resolve,30));
 expect(requests[0]).toEqual({from:to-4*hour,to});expect(requests.every(r=>r.to-r.from<=4*hour)).toBe(true);
 expect(events.some(e=>e.bars.length>0)).toBe(true);expect(events.every(e=>!e.complete)).toBe(true);
 release();await work;
 expect(events.at(-1).bars).toHaveLength(24);expect(events.at(-1).complete).toBe(true);
 expect(events.at(-1).progress).toMatchObject({requestedSlots:24,loadedSlots:24,validatedSlots:24});
});

test('known empty, source gaps and failed sibling chunks retain precise independent coverage',async()=>{
 const hour=3600000,from=1800000000000,to=from+8*hour,events:any[]=[];
 const request:any=async(url:string)=>{
  if(url.endsWith('/footprints-batch'))return new Response(null,{status:405});
  const q=new URL(url,'http://localhost').searchParams,start=Number(q.get('from'));
  if(start===from)return new Response(JSON.stringify({error:'retryable source read'}),{status:503});
  return new Response(JSON.stringify({version:1,feed,state:'ready',tiles:Array.from({length:4},(_,i)=>({from:start+i*hour,revision:1,bar:i===0?null:{time:(start+i*hour)/1000},coverage:{from:start+i*hour,to:start+(i+1)*hour,complete:i!==1,gaps:i===1?[{from:start+hour,to:start+hour+1000,reason:'not recorded'}]:[]}}))}));
 };
 const client=new PreparedFootprints(request,new Cache());
 await expect(client.load(from,to,'1h',25,new AbortController().signal,(bars,complete,_validated,_analysis,progress)=>events.push({bars,complete,progress}))).rejects.toThrow('retryable source read');
 expect(events.at(-1).bars).toHaveLength(3);expect(events.every(e=>!e.complete)).toBe(true);
 expect(events.at(-1).progress.slots.filter((s:any)=>s.state==='empty')).toHaveLength(1);
 expect(events.at(-1).progress.slots.filter((s:any)=>s.state==='gapped')).toHaveLength(1);
 expect(events.at(-1).progress.validatedSlots).toBe(4);
});


test('warm revision validation preserves a known-empty covered slot without requiring a bar summary',async()=>{
 const cache=new Cache(),events:any[]=[];let warm=false;
 const request:any=async()=>new Response(JSON.stringify({version:1,feed,state:'ready',tiles:[{from:900000,revision:1,...(warm?{}:{bar:null,coverage:{from:900000,to:1200000,complete:true,gaps:[]}})}]}));
 const client=new PreparedFootprints(request,cache),signal=new AbortController().signal;
 await client.load(900000,1200000,'5m',25,signal,()=>{});warm=true;
 await client.load(900000,1200000,'5m',25,signal,(bars,complete,validated,_analysis,progress)=>events.push({bars,complete,validated,progress}));
 expect(events.at(-1)).toMatchObject({bars:[],complete:true,validated:true,progress:{validatedSlots:1,slots:[{state:'empty',validated:true}]}});
});

test('a pending canonical revision retains painted bars but invalidates only affected slots and analysis',async()=>{
 const from=1800000000000,step=3600000,events:any[]=[];let call=0;
 const tiles=(revision:number)=>[0,1].map(i=>({from:from+i*step,revision,bar:{time:(from+i*step)/1000,delta:revision,quoteDelta:revision*80000,source:'binance-usdm-aggtrade',granularity:'aggregate-trade',coverage:'observed',gapBefore:false},coverage:{from:from+i*step,to:from+(i+1)*step,complete:true,gaps:[]}}));
 const client=new PreparedFootprints((async()=>{call++;return new Response(JSON.stringify({version:1,feed,state:call===1?'building':'ready',revisionState:call===1?'pending':'ready',revisionRanges:call===1?[{from,to:from+step,state:'building'}]:[],tiles:tiles(call)}));}) as any,new Cache());
 await client.load(from,from+2*step,'1h',25,new AbortController().signal,(bars,complete,_validated,analysis,progress)=>events.push({bars,complete,analysis,progress}));
 const pending=events[0];expect(pending.bars).toHaveLength(2);expect(pending.complete).toBe(false);expect(pending.progress.validatedSlots).toBe(1);
 expect(pending.progress.slots).toMatchObject([{state:'building',validated:false},{state:'ready',validated:true}]);
 expect(pending.analysis.summaries.map((s:any)=>s.coverageEvidence.validated)).toEqual([false,true]);
 expect(events.at(-1)).toMatchObject({complete:true,progress:{validatedSlots:2}});expect(events.at(-1).bars.map((b:any)=>b.delta)).toEqual([2,2]);
});

test('failed canonical revision retains cached good bars with unavailable unvalidated coverage',async()=>{
 const from=1800000000000,step=3600000,cache=new Cache();let failed=false;const events:any[]=[];
 const request:any=async()=>new Response(JSON.stringify({version:1,feed,state:failed?'unavailable':'ready',revisionState:failed?'unavailable':'ready',revisionRanges:failed?[{from,to:from+step,state:'unavailable'}]:[],error:failed?'repair source unavailable':undefined,tiles:[{from,revision:1,bar:{time:from/1000},coverage:{from,to:from+step,complete:true,gaps:[]}}]}));
 const client=new PreparedFootprints(request,cache),signal=new AbortController().signal;
 await client.load(from,from+step,'1h',25,signal,()=>{});failed=true;
 await expect(client.load(from,from+step,'1h',25,signal,(bars,complete,_validated,_analysis,progress)=>events.push({bars,complete,progress}))).rejects.toThrow('repair source unavailable');
 expect(events.at(-1)).toMatchObject({bars:[{time:from/1000,revision:1}],complete:false,progress:{loadedSlots:1,validatedSlots:0,slots:[{state:'unavailable',validated:false}]}});
});

test('a failed revision range does not revoke a separately validated sibling tile',async()=>{
 const from=1800000000000,step=3600000,events:any[]=[];
 const request:any=async()=>Response.json({version:1,feed,state:'unavailable',revisionState:'unavailable',revisionRanges:[{from,to:from+step,state:'unavailable'}],error:'One expired source interval',tiles:[0,1].map(i=>({from:from+i*step,revision:1,bar:{time:(from+i*step)/1000},coverage:{from:from+i*step,to:from+(i+1)*step,complete:true,gaps:[]}}))});
 await expect(new PreparedFootprints(request,new Cache()).load(from,from+2*step,'1h',25,new AbortController().signal,(bars,complete,_validated,_analysis,progress)=>events.push({bars,complete,progress}))).rejects.toThrow('One expired source interval');
 expect(events.at(-1).bars).toHaveLength(2);expect(events.at(-1).progress).toMatchObject({validatedSlots:1,slots:[{state:'unavailable',validated:false},{state:'ready',validated:true}]});
});

test('Spot native cent widths never share cached cells, summaries or known-revision hints',async()=>{
 const cache=new Cache(),spot='binance:spot:BTCUSDT:aggregate-trade',calls:URL[]=[];let release!:(response:Response)=>void;
 const response=(width:number)=>new Response(JSON.stringify({version:1,feed:spot,state:'ready',tiles:[{from:900000,revision:1,bar:{time:900,rowSize:width,delta:-3,quoteDelta:-300.02,source:'binance-spot-aggtrade',granularity:'aggregate-trade',coverage:'observed',gapBefore:false,cells:width===.01?[{price:100,bidVol:1,askVol:0,bidNotional:100,askNotional:0},{price:100.01,bidVol:2,askVol:0,bidNotional:200.02,askNotional:0}]:[{price:100,bidVol:3,askVol:0,bidNotional:300.02,askNotional:0}]},coverage:{from:900000,to:1200000,complete:true,gaps:[]}}]}));
 const request:any=async(url:string)=>{const u=new URL(url,'http://localhost');calls.push(u);return calls.length===1?response(.01):new Promise<Response>(resolve=>{release=resolve;});};
 const client=new PreparedFootprints(request,cache),signal=new AbortController().signal,first:any[]=[],second:any[]=[];
 await client.load(900000,1200000,'5m',.01,signal,(bars,complete)=>first.push({bars,complete}),'spot');expect(first.at(-1).bars[0].cells).toHaveLength(2);
 const work=client.load(900000,1200000,'5m',.02,signal,(bars,complete)=>second.push({bars,complete}),'spot');await new Promise(resolve=>setTimeout(resolve,0));
 expect(second).toEqual([]);expect(calls[1]!.searchParams.get('known')).toBe('');release(response(.02));await work;
 expect(second.at(-1).bars[0]).toMatchObject({rowSize:.02,delta:-3,quoteDelta:-300.02,cells:[{price:100,bidVol:3,bidNotional:300.02}]});expect(cache.values.size).toBe(2);
});

test('malformed chunk identities cannot partially replace good cached financial data',async()=>{
 const from=1800000000000,step=3600000,cache=new Cache();let mode='valid';
 const request:any=async()=>Response.json({version:1,feed,state:'ready',tiles:[0,1].map(i=>({from:from+(mode==='duplicate'?0:i)*step,revision:mode==='valid'?1:99,bar:{time:(from+(mode==='foreign-time'?i+1:i)*step)/1000,delta:mode==='valid'?2:999},coverage:{from:from+i*step,to:from+(i+1)*step,complete:true,gaps:[]}}))});
 const client=new PreparedFootprints(request,cache),signal=new AbortController().signal;
 await client.load(from,from+2*step,'1h',25,signal,()=>{});
 for(const invalid of ['duplicate','foreign-time']){
  mode=invalid;const events:any[]=[];
  await expect(client.load(from,from+2*step,'1h',25,signal,(bars,complete,_valid,_analysis,progress)=>events.push({bars,complete,progress}))).rejects.toThrow('tile identity');
  expect(events.at(-1).bars.map((b:any)=>[b.revision,b.delta])).toEqual([[1,2],[1,2]]);expect(events.at(-1).progress.validatedSlots).toBe(0);expect(events.at(-1).progress.slots.every((s:any)=>s.state==='unavailable')).toBe(true);expect(events.every(e=>!e.complete)).toBe(true);
 }
});

test('a summary-only warmup revision cannot suppress full cells when that candle becomes visible',async()=>{
 const cache=new Cache(),calls:URL[]=[],tile=(from:number)=>({from,revision:7,bar:{time:from/1000,delta:20,quoteDelta:200,source:'binance-usdm-aggtrade',granularity:'aggregate-trade',coverage:'observed',gapBefore:false},coverage:{from,to:from+300000,complete:true,gaps:[]}});
 const request:typeof fetch=async input=>{const url=new URL(String(input),'http://localhost');calls.push(url);const from=Number(url.searchParams.get('from')),known=url.searchParams.get('known')??'';return Response.json({version:1,feed,state:'ready',tiles:[known.split(',').includes(`${from}:7`)?{from,revision:7,coverage:tile(from).coverage}:tile(from)]});};
 const client=new PreparedFootprints(request,cache),signal=new AbortController().signal;
 await client.load(900000,1200000,'5m',25,signal,()=>{},'perpetual',600000);
 const events:any[]=[];await client.load(600000,900000,'5m',25,signal,(bars,complete,validated)=>events.push({bars,complete,validated}));
 expect(calls.at(-1)!.searchParams.get('known')).toBe('');expect(events.at(-1)).toMatchObject({bars:[{time:600}],complete:true,validated:true});
});

test('evicted visible cells are fetched again even when their validated analysis summary remains',async()=>{
 const cache=new Cache(),calls:URL[]=[],tile={from:900000,revision:8,bar:{time:900,delta:20,quoteDelta:200,source:'binance-usdm-aggtrade',granularity:'aggregate-trade',coverage:'observed',gapBefore:false},coverage:{from:900000,to:1200000,complete:true,gaps:[]}};
 const request:typeof fetch=async input=>{const u=new URL(String(input),'http://localhost');calls.push(u);return Response.json({version:1,feed,state:'ready',tiles:[u.searchParams.get('known')?.includes('900000:8')?{from:900000,revision:8,coverage:tile.coverage}:tile]});};
 const client=new PreparedFootprints(request,cache),signal=new AbortController().signal;
 await client.load(900000,1200000,'5m',25,signal,()=>{});cache.values.clear();let result:any[]=[];
 await client.load(900000,1200000,'5m',25,signal,bars=>result=bars);expect(calls.at(-1)!.searchParams.get('known')).toBe('');expect(result).toHaveLength(1);
});

test('rapid replacements preview cached rows immediately and validate only the surviving viewport at the original deadline', async () => {
  vi.useFakeTimers();
  const clock = {};
  let reads = 0;
  const client = new PreparedFootprints(async () => Response.json({
    version: 1, feed, state: 'ready',
    tiles: [{from: 900000, revision: ++reads, bar: reads === 1 ? {time: 900} : null}],
  }), new Cache());
  const events: unknown[] = [];
  const load = (abort: AbortController, retry = false) => client.load(
    900000, 1200000, '5m', 10, abort.signal,
    (bars, complete, validated) => events.push({bars, complete, validated}),
    'perpetual', 900000, retry, clock,
  );
  try {
    await load(new AbortController());
    expect(reads).toBe(1);
    const stale = new AbortController();
    const cancelled = expect(load(stale)).rejects.toMatchObject({name:'AbortError'});
    await vi.advanceTimersByTimeAsync(60);
    expect(events.at(-1)).toEqual({bars:[{time:900,revision:1}],complete:false,validated:false});
    stale.abort();
    await cancelled;
    const final = load(new AbortController());
    await vi.advanceTimersByTimeAsync(64);
    expect(reads).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await final;
    expect(reads).toBe(2);
    expect(events.at(-1)).toEqual({bars:[],complete:true,validated:true});
    await load(new AbortController(), true);
    expect(reads).toBe(3);
  } finally { vi.useRealTimers(); }
});
