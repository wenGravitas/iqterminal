import {LiquidationChartHistory} from '../src/feed/liquidation-history';
import {liquidationBars} from '../src/liquidations/engine';
import {afterEach,describe,it,expect,vi}from 'vitest';
import {LiquidationService,type LiquidationTransport}from '../src/feed/liquidation-service';
import {liquidationSettings}from '../src/liquidations/settings';
import {parseBybitLiquidations}from '../src/liquidations/adapters';
const at=1792931000000;
const event=(i:number,reportedSide:'Buy'|'Sell'='Buy')=>parseBybitLiquidations({topic:'allLiquidation.BTCUSDT',type:'snapshot',ts:at+i,data:[{T:at+i,s:'BTCUSDT',S:reportedSide,v:'1',p:'80000'}]},at+i).events[0]!;
const request=()=>({kind:'ticker' as const,settings:liquidationSettings({tiers:[{...liquidationSettings({}).tiers[0],minimum:0,toast:true}],burst:{count:2,minimum:100000,alerts:true}}),from:at-60000,to:at+60000,intervalMs:60000});
class Socket {onopen?:()=>void;onmessage?:(e:any)=>void;onclose?:()=>void;onerror?:()=>void;sent:any[]=[];close(){this.onclose?.();}send(text:string){this.sent.push(JSON.parse(text));}message(data:any){this.onmessage?.({data:JSON.stringify(data)});}}
function transport(){const sockets:Socket[]=[];const coverage={sources:[],head:1,retentionDays:7,semantics:'reported-events-only'};const fetcher=vi.fn(async()=>new Response(JSON.stringify({version:1,records:[{cursor:1,event:event(-10000)}],head:1,next:null,coverage,from:at-60000,to:at})));const t:LiquidationTransport={now:()=>at,url:()=> 'ws://fixture',fetch:fetcher as any,socket:()=>{const s=new Socket();sockets.push(s);return s as any;}};return {t,sockets,fetcher,coverage};}
const liveCoverage=(verifiedThrough:number)=>({sources:(['bybit','binance']as const).map(venue=>({venue,state:'live' as const,observedFrom:at-60000,verifiedThrough,lastEventAt:at,lastTrafficAt:verifiedThrough,gaps:[],message:'live',rejected:0,dropped:0,reconnects:0})),head:1,retentionDays:7,semantics:'reported-events-only' as const,asOf:verifiedThrough});
afterEach(()=>vi.useRealTimers());
describe('shared liquidation worker transport',()=>{
 it('shares one socket across consumers and preserves another consumer on unsubscribe',async()=>{vi.useFakeTimers();const {t,sockets}=transport(),events:any[]=[];const service=new LiquidationService(e=>events.push(e),true,t);service.subscribe('a',request());service.subscribe('b',request());await vi.advanceTimersByTimeAsync(10);expect(sockets).toHaveLength(1);sockets[0]!.onopen?.();for(const e of [...events])service.ack(e.ids[0],e.generation,e.batchId);service.unsubscribe('a');expect(service.diagnostics().clients).toBe(1);expect(service.diagnostics().sockets).toBe(1);service.unsubscribe('b');expect(service.diagnostics().sockets).toBe(0);service.dispose();});
 it('suppresses catch-up/replay, accepts only new live arrivals, and bounds/coalesces behind ACK',async()=>{vi.useFakeTimers();const {t,sockets,coverage}=transport(),events:any[]=[];const service=new LiquidationService(e=>events.push(e),true,t);service.subscribe('a',request());await vi.advanceTimersByTimeAsync(10);const ack=()=>{for(const e of [...events])service.ack(e.ids[0],e.generation,e.batchId);};ack();const socket=sockets[0]!;socket.onopen?.();socket.message({type:'ready',coverage,initialHead:2});socket.message({type:'liquidations',version:1,records:[{cursor:2,event:event(-10)}],cursor:2,initialHead:2,coverage});ack();expect(events.flatMap(e=>e.alerts)).toEqual([]);
  socket.message({type:'liquidations',version:1,records:[{cursor:3,event:event(0)}],cursor:3,initialHead:2,coverage});ack();expect(events.flatMap(e=>e.alerts)).toHaveLength(1);expect(events.flatMap(e=>e.burstAlerts)).toHaveLength(0); // continuing historical cluster never retriggers
  service.update('a',{...request(),replay:true});ack();service.ingest([event(1)],true);ack();expect(events.flatMap(e=>e.alerts)).toHaveLength(1);
  const n=events.length;service.ingest([event(2)],true);service.ingest([event(3)],true);expect(events.length).toBeLessThanOrEqual(n+1);expect(service.diagnostics().events).toBeLessThanOrEqual(20000);service.dispose();
 });
 it('reconnect catch-up and settings changes stay silent; an ahead-cursor reset reloads retained history',async()=>{vi.useFakeTimers();const {t,sockets,coverage,fetcher}=transport(),batches:any[]=[];const service=new LiquidationService(e=>batches.push(e),true,t);service.subscribe('a',request());await vi.advanceTimersByTimeAsync(10);const ack=()=>{for(const e of [...batches])service.ack(e.ids[0],e.generation,e.batchId);};ack();sockets[0]!.onopen?.();sockets[0]!.message({type:'ready',coverage,initialHead:1});sockets[0]!.message({type:'liquidations',records:[{cursor:2,event:event(0)}],cursor:2,initialHead:1,coverage});ack();const count=()=>batches.flatMap(e=>e.alerts).length;expect(count()).toBe(1);
  service.update('a',{...request(),settings:{...request().settings,minimum:1}});ack();expect(count()).toBe(1);sockets[0]!.close();await vi.advanceTimersByTimeAsync(1100);expect(sockets).toHaveLength(2);sockets[1]!.onopen?.();sockets[1]!.message({type:'ready',coverage,initialHead:3});sockets[1]!.message({type:'liquidations',records:[{cursor:3,event:event(1)}],cursor:3,initialHead:3,coverage});ack();expect(count()).toBe(1);
  const reads=fetcher.mock.calls.length;sockets[1]!.message({type:'reset',reason:'durable head changed'});expect(service.cache.events.size).toBe(0);await vi.advanceTimersByTimeAsync(2100);expect(fetcher.mock.calls.length).toBeGreaterThan(reads);expect(sockets).toHaveLength(3);expect(service.cache.events.has(event(-10000).id)).toBe(true);service.dispose();
 });
 it('uses the recent history response watermark, never a concurrent older viewport watermark',async()=>{vi.useFakeTimers();const {t,sockets,coverage}=transport(),batches:any[]=[];let resolveRecent!:(r:Response)=>void;let oldRead=false;
  t.fetch=vi.fn((url:any)=>{const from=Number(new URL(String(url),'http://fixture').searchParams.get('from'));if(from>at-1000000)return new Promise<Response>(resolve=>{resolveRecent=resolve;});oldRead=true;return Promise.resolve(new Response(JSON.stringify({version:1,records:[],head:11,next:null,coverage:{...coverage,head:11},from,to:at-86000000})));})as any;
  const service=new LiquidationService(e=>batches.push(e),true,t);service.subscribe('chart',{...request(),kind:'chart',from:at-86400000,to:at-86000000});await vi.advanceTimersByTimeAsync(20);expect(oldRead).toBe(true);
  resolveRecent(new Response(JSON.stringify({version:1,records:[{cursor:10,event:event(-1)}],head:10,next:null,coverage:{...coverage,head:10},from:at-900000,to:at})));await vi.advanceTimersByTimeAsync(20);expect(sockets).toHaveLength(1);sockets[0]!.onopen?.();expect(sockets[0]!.sent[0]).toEqual({type:'subscribe',version:1,after:10});
  service.subscribe('tape',request());for(const e of [...batches])service.ack(e.ids[0],e.generation,e.batchId);sockets[0]!.message({type:'liquidations',records:[{cursor:11,event:event(0)}],cursor:11,initialHead:11,coverage:{...coverage,head:11}});expect(service.cache.events.has(event(0).id)).toBe(true);expect(batches.flatMap(e=>e.alerts)).toEqual([]);service.dispose();
 });
 it('bootstrap includes the same bounded future timestamp skew accepted for live reports',async()=>{vi.useFakeTimers();const {t,coverage}=transport(),future=event(500);t.fetch=vi.fn(async(url:any)=>{const p=new URL(String(url),'http://fixture').searchParams,from=Number(p.get('from')),to=Number(p.get('to'));return new Response(JSON.stringify({version:1,head:1,next:null,records:future.timeMs>=from&&future.timeMs<to?[{cursor:1,event:future}]:[],coverage,from,to}));})as any;const service=new LiquidationService(()=>{},true,t);service.subscribe('old-chart',{...request(),kind:'chart',from:at-86400000,to:at-86000000});await vi.advanceTimersByTimeAsync(20);expect(service.cache.events.has(future.id)).toBe(true);service.dispose();});
 it('aligns bootstrap to the collector clock when the browser clock differs',async()=>{vi.useFakeTimers();const {t,coverage,sockets}=transport(),future=event(60000);t.fetch=vi.fn(async(url:any)=>{const p=new URL(String(url),'http://fixture').searchParams,from=Number(p.get('from')),to=Number(p.get('to'));return new Response(JSON.stringify({version:1,head:2,next:null,records:future.timeMs>=from&&future.timeMs<to?[{cursor:2,event:future}]:[],coverage:{...coverage,head:2,asOf:at+60000},from,to}));})as any;const service=new LiquidationService(()=>{},true,t);service.subscribe('old-chart',{...request(),kind:'chart',from:at-86400000,to:at-86000000});await vi.advanceTimersByTimeAsync(30);expect(service.cache.events.has(future.id)).toBe(true);sockets[0]!.onopen?.();expect(sockets[0]!.sent[0].after).toBe(2);service.dispose();});
 it('projects reported liquidation bars through the selected custom time buckets',async()=>{vi.useFakeTimers();const {t}=transport(),batches:any[]=[];const service=new LiquidationService(batch=>batches.push(batch),true,t),aggregation={version:1,kind:'time',period:7,unit:'minute'} as const;service.subscribe('chart',{...request(),kind:'chart',from:at,to:at+15*60000,timeAggregation:aggregation});const first=batches.at(-1)!;service.ack(first.ids[0],first.generation,first.batchId);service.ingest([event(0),event(7*60000)]);const batch=batches.at(-1)!;expect(batch.bars.map((bar:any)=>[bar.time,bar.endTime])).toEqual([[Math.floor(at/420000)*420000,Math.floor(at/420000)*420000+420000],[Math.floor(at/420000)*420000+420000,Math.floor(at/420000)*420000+840000]]);service.dispose();});
 it('completes a quiet burst on the shared cadence after healthy coverage advances',async()=>{vi.useFakeTimers();const {t,sockets}=transport(),batches:any[]=[];t.fetch=vi.fn(async(url:any)=>{const p=new URL(String(url),'http://fixture').searchParams;return new Response(JSON.stringify({version:1,records:[],head:1,next:null,coverage:liveCoverage(at+1000),from:Number(p.get('from')),to:Number(p.get('to'))}));})as any;const service=new LiquidationService(e=>batches.push(e),true,t),ack=()=>{for(const batch of [...batches])service.ack(batch.ids[0],batch.generation,batch.batchId);};service.subscribe('a',request());await vi.advanceTimersByTimeAsync(10);sockets[0]!.onopen?.();sockets[0]!.message({type:'ready',coverage:liveCoverage(at+1000),initialHead:1});service.ingest([event(0),event(1000)]);ack();expect(batches.at(-1)!.bursts[0]).toMatchObject({state:'active',count:2});sockets[0]!.message({type:'health',coverage:liveCoverage(at+13001)});ack();await vi.advanceTimersByTimeAsync(1000);ack();expect(batches.at(-1)!.bursts[0]).toMatchObject({state:'completed',quality:'complete',count:2});service.dispose();});
 it('preserves detector, hidden bursts, and alert rules across live viewport refreshes after cache eviction',async()=>{vi.useFakeTimers();const {t,sockets}=transport(),batches:any[]=[];t.fetch=vi.fn(async(url:any)=>{const p=new URL(String(url),'http://fixture').searchParams;return new Response(JSON.stringify({version:1,records:[],head:1,next:null,coverage:liveCoverage(at),from:Number(p.get('from')),to:Number(p.get('to'))}));})as any;const service=new LiquidationService(e=>batches.push(e),true,t),ack=()=>{for(let i=0;i<5;i++){const batch=batches.at(-1);if(!batch)return;const before=batches.length;service.ack(batch.ids[0],batch.generation,batch.batchId);if(batches.length===before)break;}};service.subscribe('a',request());await vi.advanceTimersByTimeAsync(10);sockets[0]!.onopen?.();sockets[0]!.message({type:'ready',coverage:liveCoverage(at),initialHead:1});ack();service.ingest(Array.from({length:600},(_,i)=>event(i)));let burst=batches.at(-1)!.bursts[0];expect(burst).toMatchObject({count:600,retainedEventCount:500});for(const row of service.cache.sorted().slice(0,100))service.cache.events.delete(row.id);const detector=(service as any).clients.get('a').detector;service.update('a',{...request(),from:at+100,to:at+200,settings:{...request().settings,showBursts:false}});burst=batches.at(-1)!.bursts[0];expect((service as any).clients.get('a').detector).toBe(detector);expect((service as any).clients.get('a').request.settings.showBursts).toBe(false);expect(burst).toMatchObject({count:600,retainedEventCount:500});ack();service.ingest([event(600)]);burst=batches.at(-1)!.bursts[0];expect(burst).toMatchObject({count:601,retainedEventCount:500});ack();service.ingest([event(700,'Sell'),event(701,'Sell')],true);const hiddenBurstBatch=batches.at(-1)!;expect(hiddenBurstBatch.bursts).toHaveLength(2);expect(hiddenBurstBatch.burstAlerts).toHaveLength(1);expect(hiddenBurstBatch.burstAlerts[0]).toMatchObject({side:'SHORT',notify:true,count:2});service.dispose();});
 it('marks a live burst uncertain when the shared connection drops before quiet can be proved',async()=>{vi.useFakeTimers();let localNow=at;const {t,sockets}=transport(),batches:any[]=[];t.now=()=>localNow;t.fetch=vi.fn(async(url:any)=>{const p=new URL(String(url),'http://fixture').searchParams;return new Response(JSON.stringify({version:1,records:[],head:1,next:null,coverage:liveCoverage(at+1000),from:Number(p.get('from')),to:Number(p.get('to'))}));})as any;const service=new LiquidationService(e=>batches.push(e),true,t),ack=()=>{for(let i=0;i<5;i++){const batch=batches.at(-1);if(!batch)return;const before=batches.length;service.ack(batch.ids[0],batch.generation,batch.batchId);if(batches.length===before)break;}};service.subscribe('a',request());await vi.advanceTimersByTimeAsync(10);sockets[0]!.onopen?.();sockets[0]!.message({type:'ready',coverage:liveCoverage(at+1000),initialHead:1});ack();service.ingest([event(0),event(1000)]);ack();service.setOnline(false);ack();localNow=at+13000;await vi.advanceTimersByTimeAsync(1000);expect(batches.at(-1)!.bursts[0]).toMatchObject({state:'uncertain',quality:'partial'});service.dispose();});
 it('completes covered bootstrap bursts before the live transport is ready',async()=>{vi.useFakeTimers();const {t,sockets}=transport(),batches:any[]=[],reports=[event(0),event(1000),event(14000),event(15000),event(28000),event(29000)],coverage={...liveCoverage(at+50000),sources:liveCoverage(at+50000).sources.map(source=>({...source,state:'disconnected' as const}))};t.fetch=vi.fn(async(url:any)=>{const p=new URL(String(url),'http://fixture').searchParams,from=Number(p.get('from')),to=Number(p.get('to'));return new Response(JSON.stringify({version:1,records:reports.filter(value=>value.timeMs>=from&&value.timeMs<to).map((value,index)=>({cursor:index+1,event:value})),head:reports.length,next:null,coverage,from,to}));})as any;const service=new LiquidationService(e=>batches.push(e),true,t),ack=()=>{for(let i=0;i<5;i++){const batch=batches.at(-1);if(!batch)return;const before=batches.length;service.ack(batch.ids[0],batch.generation,batch.batchId);if(batches.length===before)break;}};service.subscribe('a',request());await vi.advanceTimersByTimeAsync(30);ack();const batch=batches.at(-1)!;expect(sockets).toHaveLength(1);expect((service as any).transportReady).toBe(false);expect(batch.bursts).toHaveLength(3);expect(batch.bursts.map((burst:any)=>({state:burst.state,quality:burst.quality,count:burst.count}))).toEqual(Array.from({length:3},()=>({state:'completed',quality:'complete',count:2})));service.dispose();});
 it('replay completes only through asOf using historical coverage even if sources are disconnected now',async()=>{vi.useFakeTimers();const {t}=transport(),batches:any[]=[],reports=[event(0),event(1000),event(14000)],coverage={...liveCoverage(at+15000),sources:liveCoverage(at+15000).sources.map(source=>({...source,state:'disconnected' as const}))};t.fetch=vi.fn(async(url:any)=>{const p=new URL(String(url),'http://fixture').searchParams,from=Number(p.get('from')),to=Number(p.get('to'));return new Response(JSON.stringify({version:1,records:reports.filter(value=>value.timeMs>=from&&value.timeMs<to).map((value,index)=>({cursor:index+1,event:value})),head:3,next:null,coverage,from,to}));})as any;const service=new LiquidationService(e=>batches.push(e),true,t),ack=()=>{for(let i=0;i<5;i++){const batch=batches.at(-1);if(!batch)return;const before=batches.length;service.ack(batch.ids[0],batch.generation,batch.batchId);if(batches.length===before)break;}};service.subscribe('replay',{...request(),replay:true,from:at-1000,to:at+20000,asOf:at+13001});await vi.advanceTimersByTimeAsync(30);ack();const batch=batches.at(-1)!;expect(batch.events.map((value:any)=>value.id)).not.toContain(event(14000).id);expect(batch.bursts[0]).toMatchObject({state:'completed',quality:'complete',count:2});expect(batch.alerts).toEqual([]);expect(batch.burstAlerts).toEqual([]);service.dispose();});
 it('invalid/unsupported requests never enable a synthetic fallback',async()=>{vi.useFakeTimers();const {t,fetcher}=transport(),events:any[]=[];const service=new LiquidationService(e=>events.push(e),false,t);service.subscribe('a',request());await vi.advanceTimersByTimeAsync(10);expect(fetcher).not.toHaveBeenCalled();expect(events.at(-1).state).toBe('unsupported');expect(service.cache.events.size).toBe(0);service.ingest([{...event(0),venue:'unsupported'}as any],true);expect(service.metrics.rejected).toBe(1);service.dispose();});
});

describe('pinned liquidation charts',()=>{
 const r={...request(),kind:'chart' as const,from:at-86400000,to:at+86400000,intervalMs:3600000};
 const coverage={sources:[],head:22000,retentionDays:7,semantics:'reported-events-only' as const};
 function page(start:number,n:number,next:string|null){
  return {version:1 as const,from:r.from,to:r.to,coverage,next,head:22000,
   records:Array.from({length:n},(_,i)=>({cursor:start+i,event:event((start+i-11000)*1000,(start+i)%2?'Buy':'Sell')}))};
 }
 it('streams past the raw cache limit, includes post-cut events once and keeps only bounded markers',()=>{
  const chart=new LiquidationChartHistory(r);
  const rows=[];
  const delayed={cursor:22001,event:event(12000001)};
  for(let i=0;i<22;i++){
   const p=page(i*1000+1,1000,i===21?null:'more');
   if(i===2)chart.live([p.records[0]!,delayed]);
   chart.append(p,r.from,r.to);rows.push(...p.records.map(x=>x.event));
  }
  chart.live([delayed]);
  expect(chart.complete).toBe(true);
  expect(chart.bars).toEqual(liquidationBars([...rows,delayed.event],r.settings,r.intervalMs));
  expect(chart.markers).toHaveLength(500);
  expect(chart.bars.reduce((sum,b)=>sum+b.count,0)).toBe(22001);
 });
 it('rejects repeated records, mismatched cuts, and out-of-window rows',()=>{
  for(const p of [page(1,1,null),{...page(2,1,null),head:22001},page(200000,1,null)]){
   const chart=new LiquidationChartHistory(r);
   chart.append(page(1,1,'more'),r.from,r.to);
   expect(()=>chart.append(p,r.from,r.to)).toThrow();
   expect(chart.complete).toBe(false);
  }
 });
});

describe('liquidation chart navigation',()=>{
 const minute=60000,end=Math.floor(at/minute)*minute;
 const r={...request(),kind:'chart' as const,from:end-10*minute,to:end+minute};
 it('keeps verified overlapping bars through a paged pan and applies each live cursor once',async()=>{
  vi.useFakeTimers();
  const {t,sockets,coverage}=transport(),batches:any[]=[];
  const old=event(end-5*minute-at),earlier=event(end-11*minute-at),live=event(0);
  let finish!:()=>void;
  const gate=new Promise<void>(resolve=>{finish=resolve;});
  let pages=0;
  t.fetch=vi.fn(async input=>{
   const p=new URL(String(input),'http://fixture').searchParams,from=Number(p.get('from')),to=Number(p.get('to'));
   const reply=(records:any[],next:string|null=null)=>Response.json({version:1,head:2,coverage,from,to,records,next});
   if(from===r.from)return reply([{cursor:2,event:old}]);
   if(from===r.from-2*minute){
    pages++;
    if(!p.has('after'))return reply([{cursor:1,event:earlier}],'more');
    await gate;return reply([{cursor:2,event:old}]);
   }
   return reply([]);
  }) as typeof fetch;
  const service=new LiquidationService(batch=>batches.push(structuredClone(batch)),true,t);
  const ack=()=>{const b=batches.at(-1);service.ack('chart',b.generation,b.batchId);};
  try{
   service.subscribe('chart',r);ack();await vi.advanceTimersByTimeAsync(30);ack();
   expect(batches.at(-1).bars).toEqual(liquidationBars([old],r.settings,minute));
   service.update('chart',{...r,from:r.from-2*minute});ack();
   await vi.advanceTimersByTimeAsync(30);expect(pages).toBe(2);
   expect(batches.at(-1).bars).toEqual(liquidationBars([old],r.settings,minute));
   sockets[0]!.message({type:'liquidations',records:[{cursor:3,event:live}],cursor:3,initialHead:2,coverage});
   ack();expect(batches.at(-1).bars).toEqual(liquidationBars([old,live],r.settings,minute));
   finish();await vi.advanceTimersByTimeAsync(30);ack();
   expect(batches.at(-1).bars).toEqual(liquidationBars([earlier,old,live],r.settings,minute));
   expect(batches.at(-1).truncated).toBe(false);
   const count=vi.mocked(t.fetch).mock.calls.length;
   service.update('chart',r);ack();
   expect(vi.mocked(t.fetch)).toHaveBeenCalledTimes(count);
   expect(batches.at(-1).bars).toEqual(liquidationBars([old,live],r.settings,minute));
   service.update('chart',{...r,settings:{...r.settings,units:'BTC'}});
   expect(batches.at(-1).bars).toEqual(liquidationBars([live],{...r.settings,units:'BTC'},minute));
  }finally{finish();service.dispose();}
 });
 it('requires matching filters and whole intervals for reuse and reranks markers on zoom',()=>{
  const chart=new LiquidationChartHistory(r);
  chart.append({version:1,head:1,next:null,records:[],coverage:liveCoverage(at),from:r.from,to:r.to},r.from,r.to);
  const zoom={...r,from:r.from+minute};
  expect(chart.covers(zoom)).toBe(true);
  expect(chart.covers({...zoom,from:zoom.from+1})).toBe(false);
  expect(chart.covers({...zoom,settings:{...r.settings,markers:true}})).toBe(false);
  expect(chart.overlaps({...zoom,intervalMs:minute*5})).toBe(false);
  expect(chart.overlaps({...zoom,settings:{...r.settings,venues:['binance']}})).toBe(false);
  expect(chart.overlaps({...zoom,from:r.to,to:r.to+minute})).toBe(false);
 });
});
