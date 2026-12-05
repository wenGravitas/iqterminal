import {expect,it,vi} from 'vitest';
import {AggregationNativeReader} from '../src/feed/aggregation-native-reader';
import {AggregationMarketService} from '../src/feed/aggregation-service';
import {StagingFeedService} from '../src/feed/staging-service';
import {legacyAggregation} from '../src/aggregation/spec';
import {keyOf,type Candle,type Command,type Event,type Series} from '../src/feed/protocol';
const series:Series={venue:'binance',market:'perpetual',interval:'1m'},key=keyOf(series);
const candle=(v=2,revision=100):Candle=>({t:0,o:100,h:101,l:99,c:100,v,revision,closed:true});
const status=(id:string,state:'ready'|'partial'|'failed'='ready'):Event=>({type:'status',key,ids:[id],status:{state:'live',message:'Native',lastUpdate:1,nativeHistory:{state:'ready',loadedBars:1,viewport:{from:0,to:420000,requestedSlots:7,loadedSlots:1,state,capacityLimited:false,retryable:state!=='ready',unloaded:[],unloadedTruncated:false,...(state==='failed'?{error:'source failed'}:{})}}}});
function harness(){const commands:Command[]=[],reader=new AggregationNativeReader(c=>commands.push(c));return {commands,reader};}
it('borrows the native history owner, preserves versions and strips internal recipients after completion',async()=>{
 const h=harness(),promise=h.reader.read(series,new AbortController().signal,0,420000),id=(h.commands[0] as Extract<Command,{type:'subscribe'}>).id;
 expect(h.commands).toMatchObject([{type:'subscribe',series},{type:'candle-viewport',from:0,to:420000}]);
 expect(h.reader.consume({type:'snapshot',key,ids:[id,'public-chart'],nativeVersion:{stream:3,request:2},candles:[candle()]})).toMatchObject({ids:['public-chart']});
 h.reader.consume({type:'patch',key,ids:[id],nativeVersion:{stream:4},candles:[candle(5,1)]});
 h.reader.consume({type:'snapshot',key,ids:[id],nativeVersion:{stream:2,request:3},candles:[candle(99,999)]});
 expect(h.reader.consume(status(id))).toBeNull();const page=await promise;
 expect(page.candles).toEqual([candle(5,1)]);expect(page.versions?.get(0)).toEqual({stream:4});
 expect(h.commands.at(-1)).toEqual({type:'unsubscribe',id});expect(h.reader.diagnostics()).toEqual({pending:0,retainedRows:0});
});
it('keeps presentation provisional and returns sparse source coverage without manufacturing empty rows',async()=>{
 const h=harness(),promise=h.reader.read(series,new AbortController().signal,0,420000),id=(h.commands[0] as any).id;
 h.reader.consume({type:'snapshot',key,ids:[id],nativeVersion:{stream:0,request:0},candles:[candle()]});
 h.reader.consume(status(id,'partial'));expect((await promise).candles).toEqual([]);
});
it('cancels only its own native consumer and propagates authoritative read failure',async()=>{
 const h=harness(),abort=new AbortController(),a=h.reader.read(series,abort.signal,0,420000),b=h.reader.read(series,new AbortController().signal,420000,840000);
 const rejection=expect(a).rejects.toThrow(/Aborted/);abort.abort();await rejection;expect(h.reader.diagnostics().pending).toBe(1);
 const id=h.commands.filter(c=>c.type==='subscribe').at(-1)!.id,failed=expect(b).rejects.toThrow('source failed');h.reader.consume(status(id,'failed'));await failed;
 expect(h.reader.diagnostics().pending).toBe(0);h.reader.dispose();
});
it('shares the staged native feed and incumbent viewport cache across composed and ordinary charts',async()=>{
 vi.stubEnv('VITE_HISTORY_TILES','1');const now=Date.UTC(2026,0,5,12),events:Event[]=[],urls:string[]=[];let sockets=0;
 let reader:AggregationNativeReader|undefined,aggregation:AggregationMarketService|undefined;
 const staged=new StagingFeedService(event=>{const rest=reader?reader.consume(event):event;if(rest){const publicEvent=aggregation?aggregation.consume(rest):rest;if(publicEvent)events.push(publicEvent);}},async url=>{
  urls.push(String(url));const start=Number(new URL(String(url),'http://test').searchParams.get('from')??now-1000*60000);
  return new Response(JSON.stringify({source:'binance-native-kline',market:'perpetual',instrument:'binance:perpetual:BTCUSDT',candles:Array.from({length:1000},(_,i)=>({...candle(),t:start+i*60000}))}));
 },()=>now,()=>{sockets++;return {readyState:1,send:()=>{},close:()=>{}} as unknown as WebSocket;});
 reader=new AggregationNativeReader(c=>staged.command(c));
 aggregation=new AggregationMarketService({command:c=>staged.command(c),emit:e=>events.push(e),history:(s,signal,from,to)=>reader!.read(s,signal,from,to),now:()=>now});
 try{
  aggregation.command({type:'subscribe',id:'derived',series:{...series,aggregation:legacyAggregation('7m')}});
  await vi.waitFor(()=>expect(events.some(e=>e.type==='snapshot'&&e.ids.includes('derived'))).toBe(true));
  staged.command({type:'subscribe',id:'ordinary',series});expect(staged.diagnostics()).toMatchObject({groups:1,subscriptions:2});expect(sockets).toBe(1);expect(urls).toHaveLength(1);
  aggregation.command({type:'candle-viewport',id:'derived',from:now-1100*60000,to:now-1080*60000,known:[]});
  await vi.waitFor(()=>expect(events.some(e=>e.type==='status'&&e.ids.includes('derived')&&e.status.nativeHistory?.viewport?.state==='ready')).toBe(true));
  expect(reader.diagnostics().pending).toBe(0);expect(staged.diagnostics()).toMatchObject({groups:1,subscriptions:2});expect(sockets).toBe(1);expect(urls).toHaveLength(2);
  expect(events.some(e=>'ids' in e&&e.ids.some(id=>id.startsWith('aggregate-')))).toBe(false);
 }finally{aggregation.dispose();reader.dispose();staged.dispose();vi.unstubAllEnvs();}
});
