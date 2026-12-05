import {it,expect,vi} from 'vitest';
import {AggregationMarketService} from '../src/feed/aggregation-service';
import {canonicalSeries,keyOf,footprintKeyOf,type Command,type Event,type Series,type Candle} from '../src/feed/protocol';
import {legacyAggregation} from '../src/aggregation/spec';
const series:Series={venue:'binance',market:'perpetual',interval:'1m',aggregation:legacyAggregation('7m')};
const candle=(i:number,revision=1,volume=2):Candle=>({t:i*60000,o:100+i,h:102+i,l:99+i,c:101+i,v:volume,revision,closed:true});
function harness(history?:any,now=3_600_000){const commands:Command[]=[],events:Event[]=[];const service=new AggregationMarketService({command:c=>commands.push(c),emit:e=>events.push(e),history,now:()=>now});return {commands,events,service};}
function sourceId(h:ReturnType<typeof harness>){const c=h.commands.find(c=>c.type==='subscribe');if(c?.type!=='subscribe')throw Error('No source');return c.id;}
it('preserves versioned aggregation specs across canonicalization and semantic identities',()=>{
 expect(canonicalSeries(series)?.aggregation).toEqual(series.aggregation);
 expect(keyOf(series)).toBe(keyOf({...series,interval:'5m'}));expect(keyOf({...series,aggregation:legacyAggregation('8m')})).not.toBe(keyOf(series));
 expect(keyOf({...series,aggregation:legacyAggregation('60m')})).toBe(keyOf({venue:'binance',interval:'1h'}));
 expect(footprintKeyOf(series,25)).not.toBe(footprintKeyOf({...series,aggregation:undefined},25));
 expect(footprintKeyOf({...series,aggregation:legacyAggregation('60m')},25)).toBe(footprintKeyOf({venue:'binance',interval:'1h'},25));
 expect(canonicalSeries({...series,aggregation:{version:2,kind:'time',period:7,unit:'minute'}})).toBeNull();
});
it('shares a native source for equivalent derived requests and never leaks internal recipients',()=>{
 const h=harness();expect(h.service.command({type:'subscribe',id:'a',series})).toBe(true);h.service.command({type:'subscribe',id:'b',series:{...series,interval:'5m'}});
 expect(h.commands.filter(c=>c.type==='subscribe')).toHaveLength(1);
 const event:Event={type:'snapshot',key:'native',ids:[sourceId(h),'ordinary-chart'],candles:Array.from({length:21},(_,i)=>candle(i))};
 expect(h.service.consume(event)).toMatchObject({ids:['ordinary-chart']});
 const output=h.events.find(e=>e.type==='snapshot');expect(output).toMatchObject({key:keyOf(series),ids:['a','b']});
 if(output?.type==='snapshot'){expect(output.candles).toHaveLength(3);expect(output.candles[0]).toMatchObject({t:0,v:14,aggregationEndMs:420000,aggregationCoverage:{complete:true,sourceBars:7,missingSourceBars:0}});expect(output.candles[0]!.aggregationId).toBeTruthy();}
 h.service.command({type:'unsubscribe',id:'a'});expect(h.commands.filter(c=>c.type==='unsubscribe')).toHaveLength(0);
 h.service.command({type:'unsubscribe',id:'b'});expect(h.commands.filter(c=>c.type==='unsubscribe')).toHaveLength(1);expect(h.service.diagnostics().groups).toBe(0);
});
it('handles source corrections incrementally and ignores older source revisions',()=>{
 const h=harness();h.service.command({type:'subscribe',id:'a',series});const id=sourceId(h);
 h.service.consume({type:'snapshot',key:'native',ids:[id],candles:Array.from({length:21},(_,i)=>candle(i))});h.events.length=0;
 h.service.consume({type:'patch',key:'native',ids:[id],candles:[candle(8,2,9)]});const event=h.events.filter(e=>e.type==='patch').at(-1);expect(event).toMatchObject({type:'patch'});
 if(event?.type==='patch'){expect(event.candles).toHaveLength(1);expect(event.candles[0]?.v).toBe(21);}
 const count=h.events.length;h.service.consume({type:'patch',key:'native',ids:[id],candles:[candle(8,1,1)]});expect(h.events).toHaveLength(count);
});
it('keeps native stream/read order separate from incomparable exchange and REST revision clocks',()=>{
 const h=harness();h.service.command({type:'subscribe',id:'a',series});const id=sourceId(h);
 h.service.consume({type:'snapshot',key:'native',ids:[id],nativeVersion:{stream:1,request:1},candles:[candle(0,100,2)]});
 h.service.consume({type:'patch',key:'native',ids:[id],nativeVersion:{stream:2},candles:[candle(0,2,9)]});
 const patch=h.events.filter(e=>e.type==='patch').at(-1);expect(patch).toMatchObject({candles:[{v:9}]});const count=h.events.length;
 h.service.consume({type:'snapshot',key:'native',ids:[id],nativeVersion:{stream:1,request:2},candles:[candle(0,200,99)]});expect(h.events).toHaveLength(count);
});
it('keeps per-view cancellation independent and coalesces repeated pending or ready demand',async()=>{
 const pending:Array<{signal:AbortSignal;resolve:(rows:Candle[])=>void}>=[];
 const read=vi.fn((_s:Series,signal:AbortSignal)=>new Promise<Candle[]>(resolve=>pending.push({signal,resolve})));
 const h=harness(read);h.service.command({type:'subscribe',id:'a',series});h.service.command({type:'subscribe',id:'b',series});
 const view=(id:string,from:number,to:number)=>h.service.command({type:'candle-viewport',id,from,to,known:[]});
 view('a',0,420000);view('a',0,420000);view('b',420000,840000);expect(read).toHaveBeenCalledTimes(2);expect(pending[0]!.signal.aborted).toBe(false);
 view('a',840000,1260000);expect(pending[0]!.signal.aborted).toBe(true);expect(pending[1]!.signal.aborted).toBe(false);
 pending[0]!.resolve([candle(0)]);pending[1]!.resolve(Array.from({length:7},(_,i)=>candle(i+7)));pending[2]!.resolve(Array.from({length:7},(_,i)=>candle(i+14)));await Promise.resolve();await Promise.resolve();
 expect(h.events.filter(e=>e.type==='snapshot').flatMap(e=>e.type==='snapshot'?e.candles:[]).some(c=>c.t===0)).toBe(false);
 view('b',420000,840000);expect(read).toHaveBeenCalledTimes(3);h.service.dispose();expect(h.service.diagnostics().clients).toBe(0);
});
it('accepts fractional viewport coordinates from the renderer without discarding demand',async()=>{
 const read=vi.fn(async()=>[candle(0)]),h=harness(read);h.service.command({type:'subscribe',id:'a',series});
 h.service.command({type:'candle-viewport',id:'a',from:.125,to:419999.75,known:[]});await Promise.resolve();await Promise.resolve();
 expect(read).toHaveBeenCalledTimes(1);expect(read.mock.calls[0]?.slice(2)).toEqual([0,420000]);
 h.service.dispose();
});
it('reports sparse history as partial and updates coverage when native reconciliation fills the holes',async()=>{
 const h=harness(async()=>[candle(0)]);h.service.command({type:'subscribe',id:'a',series});
 h.service.command({type:'candle-viewport',id:'a',from:0,to:420000,known:[]});await Promise.resolve();await Promise.resolve();
 expect(h.events.at(-1)).toMatchObject({type:'status',status:{nativeHistory:{viewport:{state:'partial',requestedSlots:1,loadedSlots:0,unloaded:[{from:0,to:420000,reason:'not-returned'}]}}}});
 h.service.consume({type:'snapshot',key:'native',ids:[sourceId(h)],candles:Array.from({length:7},(_,i)=>candle(i))});
 expect(h.events.at(-1)).toMatchObject({type:'status',status:{nativeHistory:{viewport:{state:'ready',requestedSlots:1,loadedSlots:1,unloaded:[]}}}});
 h.service.dispose();
});
it('bounds history work and reports source capacity instead of claiming full target coverage',async()=>{
 const end=420000*1000,read=vi.fn(async()=>[]),h=harness(read,end+420000);h.service.command({type:'subscribe',id:'a',series});
 h.service.command({type:'candle-viewport',id:'a',from:0,to:end,known:[]});
 await vi.waitFor(()=>expect(h.events.at(-1)).toMatchObject({type:'status',status:{nativeHistory:{viewport:{state:'capacity-limited',requestedSlots:1000,loadedSlots:0,capacityLimited:true}}}}));
 expect(read).toHaveBeenCalledTimes(5);h.service.dispose();
});
it('does not refetch covered native slots and preserves failed-read status until explicit retry',async()=>{
 const read=vi.fn(async()=>{throw Error('history unavailable');});const h=harness(read);h.service.command({type:'subscribe',id:'a',series});
 h.service.consume({type:'snapshot',key:'native',ids:[sourceId(h)],candles:Array.from({length:7},(_,i)=>candle(i))});
 h.service.command({type:'candle-viewport',id:'a',from:0,to:420000,known:[]});await Promise.resolve();expect(read).not.toHaveBeenCalled();
 h.service.command({type:'candle-viewport',id:'a',from:420000,to:840000,known:[]});await Promise.resolve();await Promise.resolve();
 h.service.command({type:'candle-viewport',id:'a',from:420000,to:840000,known:[]});expect(read).toHaveBeenCalledTimes(1);
 h.service.consume({type:'status',key:'native',ids:[sourceId(h)],status:{state:'live',message:'Native stream',lastUpdate:100}});expect(h.events.at(-1)).toMatchObject({type:'status',status:{state:'stale',nativeHistory:{state:'failed'}}});
 h.service.command({type:'retry',id:'a'});expect(read).toHaveBeenCalledTimes(2);h.service.dispose();
});
it('refuses execution-driven aggregation instead of silently using the legacy carrier interval',()=>{
 const h=harness();h.service.command({type:'subscribe',id:'a',series:{...series,aggregation:{version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'}}});
 expect(h.commands).toEqual([]);expect(h.events.at(-1)).toMatchObject({type:'status',status:{state:'failed',message:expect.stringContaining('Ordered execution history')}});
});
it('rejects malformed batches atomically without poisoning revision reconciliation',()=>{
 const h=harness();h.service.command({type:'subscribe',id:'a',series});const id=sourceId(h);
 h.service.consume({type:'snapshot',key:'native',ids:[id],candles:[candle(0),candle(1)]});
 h.service.consume({type:'patch',key:'native',ids:[id],candles:[candle(0,2,9),{...candle(1,99),v:-1}]});
 expect(h.events.at(-1)).toMatchObject({type:'status',status:{state:'failed'}});
 h.service.consume({type:'patch',key:'native',ids:[id],candles:[candle(0,2,9),candle(1,2,3)]});
 const output=h.events.at(-1);expect(output).toMatchObject({type:'patch'});
 if(output?.type==='patch')expect(output.candles[0]?.v).toBe(12);
});
it('bounds shared clients and releases capacity when a chart closes',()=>{
 const h=harness();for(let i=0;i<32;i++)h.service.command({type:'subscribe',id:`c${i}`,series});
 h.service.command({type:'subscribe',id:'overflow',series});expect(h.events.at(-1)).toMatchObject({type:'status',ids:['overflow'],status:{state:'failed',message:expect.stringContaining('capacity')}});
 expect(h.service.diagnostics().clients).toBe(32);
 h.service.command({type:'unsubscribe',id:'c0'});h.service.command({type:'subscribe',id:'overflow',series});expect(h.service.diagnostics().clients).toBe(32);
 h.service.dispose();expect(h.service.diagnostics().groups).toBe(0);
});
